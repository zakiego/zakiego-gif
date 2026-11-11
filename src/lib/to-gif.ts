import { applyPalette, GIFEncoder, quantize } from "gifenc"

export const MAX_SECONDS = 60

const STEP_TIMEOUT = 10_000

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
      reject(new DOMException("Aborted", "AbortError"))
    }
    const timer = window.setTimeout(fail, STEP_TIMEOUT)
    video.addEventListener(event, done)
    video.addEventListener("error", fail)
    signal.addEventListener("abort", abort)
  })
}

async function seek(video: HTMLVideoElement, time: number, signal: AbortSignal) {
  if (Math.abs(video.currentTime - time) < 0.001 && video.readyState >= 2) return
  const seeked = waitFor(video, "seeked", signal)
  video.currentTime = time
  await seeked
}

// Only one conversion runs at a time, so multi-clip posts don't choke a phone
let queue: Promise<unknown> = Promise.resolve()

export function mp4ToGif(
  mp4: Blob,
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<Blob> {
  const run = queue.then(() => convert(mp4, onProgress, signal))
  queue = run.catch(() => undefined)
  return run
}

// Turn an MP4 into a looping GIF by sampling frames onto a canvas
async function convert(
  mp4: Blob,
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<Blob> {
  const src = URL.createObjectURL(mp4)
  const video = document.createElement("video")
  video.muted = true
  video.playsInline = true
  video.preload = "auto"

  try {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError")
    const loaded = waitFor(video, "loadeddata", signal)
    video.src = src
    await loaded

    const duration = Math.min(video.duration || 0, MAX_SECONDS)
    const long = duration > 15
    const fps = long ? 10 : 15
    const maxEdge = long ? 360 : 480
    const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight))
    const width = Math.max(1, Math.round(video.videoWidth * scale))
    const height = Math.max(1, Math.round(video.videoHeight * scale))

    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) throw new Error("Canvas isn't available")

    const total = Math.max(1, Math.floor(duration * fps))
    const delay = Math.round(1000 / fps)
    const gif = GIFEncoder()

    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError")
      await seek(video, i / fps, signal)
      ctx.drawImage(video, 0, 0, width, height)
      const { data } = ctx.getImageData(0, 0, width, height)
      const palette = quantize(data, 256)
      const index = applyPalette(data, palette)
      gif.writeFrame(index, width, height, { palette, delay })
      onProgress((i + 1) / total)
    }

    gif.finish()
    return new Blob([gif.bytes() as BlobPart], { type: "image/gif" })
  } finally {
    video.removeAttribute("src")
    video.load()
    URL.revokeObjectURL(src)
  }
}
