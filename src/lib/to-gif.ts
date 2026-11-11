import { applyPalette, GIFEncoder, quantize } from "gifenc"
import {
  createFile,
  DataStream,
  Endianness,
  MP4BoxBuffer,
  type Sample,
  type VisualSampleEntry,
} from "mp4box"

export const MAX_SECONDS = 60
const STEP_TIMEOUT = 10_000

type Progress = (ratio: number) => void

function aborted() {
  return new DOMException("Aborted", "AbortError")
}

// Draws frames onto a canvas and writes each one as a GIF frame
function createWriter(duration: number) {
  const long = duration > 15
  const fps = long ? 10 : 15
  const maxEdge = long ? 360 : 480
  const gif = GIFEncoder()
  let ctx: CanvasRenderingContext2D | null = null
  let width = 0
  let height = 0

  return {
    fps,
    add(source: CanvasImageSource, sourceWidth: number, sourceHeight: number, delay = 1000 / fps) {
      if (!ctx) {
        const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight))
        width = Math.max(1, Math.round(sourceWidth * scale))
        height = Math.max(1, Math.round(sourceHeight * scale))
        const canvas = document.createElement("canvas")
        canvas.width = width
        canvas.height = height
        ctx = canvas.getContext("2d", { willReadFrequently: true })
        if (!ctx) throw new Error("Canvas isn't available")
      }
      ctx.drawImage(source, 0, 0, width, height)
      const { data } = ctx.getImageData(0, 0, width, height)
      const palette = quantize(data, 256)
      const index = applyPalette(data, palette)
      gif.writeFrame(index, width, height, { palette, delay: Math.round(delay) })
    },
    finish() {
      gif.finish()
      return new Blob([gif.bytes() as BlobPart], { type: "image/gif" })
    },
  }
}

type Demuxed = {
  config: VideoDecoderConfig
  samples: Sample[]
  timescale: number
  duration: number
}

// Split the MP4 into encoded frames plus the decoder config
function demux(buffer: ArrayBuffer): Demuxed {
  const file = createFile()
  const samples: Sample[] = []
  let result: Omit<Demuxed, "samples"> | undefined
  let failure: string | undefined

  file.onError = (_module, message) => {
    failure = message
  }
  file.onReady = (info) => {
    const track = info.videoTracks[0]
    if (!track) return
    const entry = file.getTrackById(track.id).mdia.minf.stbl.stsd
      .entries[0] as VisualSampleEntry
    const box = entry.avcC ?? entry.hvcC ?? entry.vpcC ?? entry.av1C
    let description: Uint8Array | undefined
    if (box) {
      const stream = new DataStream(undefined, 0, Endianness.BIG_ENDIAN)
      box.write(stream as never)
      // Skip the 8-byte box header, the decoder wants the payload only
      description = new Uint8Array(stream.buffer, 8)
    }
    result = {
      config: {
        codec: track.codec.startsWith("vp08") ? "vp8" : track.codec,
        codedWidth: track.video?.width ?? track.track_width,
        codedHeight: track.video?.height ?? track.track_height,
        description,
      },
      timescale: track.timescale,
      duration: info.duration / info.timescale,
    }
    file.onSamples = (_id, _user, batch) => {
      for (const sample of batch) samples.push(sample)
    }
    file.setExtractionOptions(track.id, undefined, { nbSamples: 1000 })
    file.start()
  }

  file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buffer, 0))
  file.flush()

  if (!result || samples.length === 0) throw new Error(failure ?? "No video track")
  return { ...result, samples }
}

async function withWebCodecs(mp4: Blob, onProgress: Progress, signal: AbortSignal) {
  const { config, samples, timescale, duration } = demux(await mp4.arrayBuffer())
  const support = await VideoDecoder.isConfigSupported(config)
  if (!support.supported) throw new Error("Codec not supported")

  const clipped = Math.min(duration, MAX_SECONDS)
  const writer = createWriter(clipped)
  const step = 1_000_000 / writer.fps
  const limit = clipped * 1_000_000
  let start: number | undefined
  let next = 0
  let failure: unknown

  const decoder = new VideoDecoder({
    output(frame) {
      try {
        start ??= frame.timestamp
        const time = frame.timestamp - start
        if (time >= next - step / 2 && time < limit) {
          // Keep the source pace when it's slower than our frame rate
          const delay = Math.max(step, frame.duration ?? step) / 1000
          writer.add(frame, frame.displayWidth, frame.displayHeight, delay)
          while (next <= time) next += step
          onProgress(Math.min(1, time / Math.max(limit, 1)))
        }
      } catch (error) {
        failure = error
      } finally {
        frame.close()
      }
    },
    error(error) {
      failure = error
    },
  })

  try {
    decoder.configure(config)
    for (const sample of samples) {
      if (signal.aborted) throw aborted()
      if (failure) throw failure
      if (!sample.data) continue
      decoder.decode(
        new EncodedVideoChunk({
          type: sample.is_sync ? "key" : "delta",
          timestamp: (sample.cts * 1_000_000) / timescale,
          duration: (sample.duration * 1_000_000) / timescale,
          data: sample.data,
        })
      )
      // Let the decoder catch up so a phone doesn't hold every frame at once
      if (decoder.decodeQueueSize > 8) {
        await new Promise((resolve) =>
          decoder.addEventListener("dequeue", resolve, { once: true })
        )
      }
    }
    await decoder.flush()
    if (failure) throw failure
    onProgress(1)
    return writer.finish()
  } finally {
    if (decoder.state !== "closed") decoder.close()
  }
}

function waitFor(
  video: HTMLVideoElement,
  event: "loadeddata" | "seeked",
  signal: AbortSignal
) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer)
      video.removeEventListener(event, done)
      video.removeEventListener("error", fail)
      signal.removeEventListener("abort", abort)
    }
    const done = () => {
      cleanup()
      resolve()
    }
    const fail = () => {
      cleanup()
      reject(new Error("Couldn't read the video"))
    }
    const abort = () => {
      cleanup()
      reject(aborted())
    }
    const timer = window.setTimeout(fail, STEP_TIMEOUT)
    video.addEventListener(event, done)
    video.addEventListener("error", fail)
    signal.addEventListener("abort", abort)
  })
}

// Fallback for browsers without WebCodecs: seek a video element frame by frame
async function withVideoElement(mp4: Blob, onProgress: Progress, signal: AbortSignal) {
  const src = URL.createObjectURL(mp4)
  const video = document.createElement("video")
  video.muted = true
  video.defaultMuted = true
  video.playsInline = true
  video.setAttribute("muted", "")
  video.setAttribute("playsinline", "")
  video.preload = "auto"
  // WebKit only loads media that's in the page
  video.style.cssText =
    "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none"
  document.body.append(video)

  try {
    const loaded = waitFor(video, "loadeddata", signal)
    video.src = src
    // A muted play() unlocks loading on phones that ignore preload
    await video.play().catch(() => undefined)
    video.pause()
    if (video.readyState < 2) await loaded
    else loaded.catch(() => undefined)

    const duration = Math.min(video.duration || 0, MAX_SECONDS)
    const writer = createWriter(duration)
    const total = Math.max(1, Math.floor(duration * writer.fps))

    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw aborted()
      const time = i / writer.fps
      if (Math.abs(video.currentTime - time) > 0.001) {
        const seeked = waitFor(video, "seeked", signal)
        video.currentTime = time
        await seeked
      }
      writer.add(video, video.videoWidth, video.videoHeight)
      onProgress((i + 1) / total)
    }
    return writer.finish()
  } finally {
    video.remove()
    video.removeAttribute("src")
    video.load()
    URL.revokeObjectURL(src)
  }
}

async function convert(mp4: Blob, onProgress: Progress, signal: AbortSignal) {
  if (signal.aborted) throw aborted()
  if (typeof VideoDecoder !== "undefined") {
    try {
      return await withWebCodecs(mp4, onProgress, signal)
    } catch (error) {
      if (signal.aborted) throw aborted()
      console.warn("WebCodecs failed, falling back to seeking", error)
      onProgress(0)
    }
  }
  return withVideoElement(mp4, onProgress, signal)
}

// Only one conversion runs at a time, so multi-clip posts don't choke a phone
let queue: Promise<unknown> = Promise.resolve()

export function mp4ToGif(
  mp4: Blob,
  onProgress: Progress,
  signal: AbortSignal
): Promise<Blob> {
  const run = queue.then(() => convert(mp4, onProgress, signal))
  queue = run.catch(() => undefined)
  return run
}
