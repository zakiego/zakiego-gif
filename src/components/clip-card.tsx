import { CheckIcon, CopyIcon, DownloadIcon, ImageDownIcon, ShareIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { copyClip } from "@/lib/copy"
import { saveFile } from "@/lib/save"
import { MAX_SECONDS, mp4ToGif } from "@/lib/to-gif"
import type { Clip } from "@/lib/types"

type Props = {
  clip: Clip
  name: string
}

type GifState =
  | { status: "working"; progress: number; mp4?: Blob }
  | { status: "ready"; mp4: Blob; gif: Blob }
  | { status: "failed"; mp4?: Blob }

function formatSize(bytes: number) {
  return bytes > 1_000_000
    ? `${(bytes / 1_000_000).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1000))} KB`
}

// Phones that can share files get one Share button: the sheet has WhatsApp,
// Copy and Save Image in one place
function canShareFiles() {
  if (!window.matchMedia("(pointer: coarse)").matches) return false
  const probe = new File([""], "clip.gif", { type: "image/gif" })
  return navigator.canShare?.({ files: [probe] }) ?? false
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

export function ClipCard({ clip, name }: Props) {
  const [state, setState] = useState<GifState>({ status: "working", progress: 0 })
  const [preview, setPreview] = useState<string>()
  const [duration, setDuration] = useState(0)
  const [reduced] = useState(prefersReducedMotion)
  const [share] = useState(canShareFiles)
  const fileUrl = `/api/file?src=${encodeURIComponent(clip.mp4)}`

  useEffect(() => {
    const controller = new AbortController()
    let mp4: Blob | undefined
    let objectUrl: string | undefined

    async function run() {
      const res = await fetch(fileUrl, { signal: controller.signal })
      if (!res.ok) throw new Error("download failed")
      const blob = await res.blob()
      mp4 = blob
      // Reuse the downloaded file for the preview, so nothing loads twice
      objectUrl = URL.createObjectURL(blob)
      setPreview(objectUrl)
      setState({ status: "working", progress: 0, mp4: blob })
      const gif = await mp4ToGif(
        blob,
        (progress) => setState({ status: "working", progress, mp4: blob }),
        controller.signal
      )
      setState({ status: "ready", mp4: blob, gif })
    }

    run().catch(() => {
      if (!controller.signal.aborted) setState({ status: "failed", mp4 })
    })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [fileUrl])

  const ratio = clip.width && clip.height ? `${clip.width} / ${clip.height}` : "1 / 1"
  const failed = state.status === "failed"
  const mp4Name = `${name}.mp4`

  return (
    <Card className="gap-0 py-0 duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2">
      <CardContent className="px-0">
        <video
          className="block max-h-[60svh] w-full bg-black object-contain"
          style={{ aspectRatio: ratio }}
          src={preview}
          poster={clip.poster}
          autoPlay={!reduced}
          controls={reduced}
          loop
          muted
          playsInline
          onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
          onClick={(event) => {
            const video = event.currentTarget
            if (video.paused) void video.play()
            else video.pause()
          }}
          aria-label={`${clip.kind === "gif" ? "GIF" : "Video"} preview`}
        />
      </CardContent>
      <CardFooter className="flex-col items-stretch gap-2 border-t p-3">
        {failed && <p role="status" className="text-sm text-muted-foreground">GIF didn't work</p>}
        {!failed && duration > MAX_SECONDS && (
          <p className="text-sm text-muted-foreground">GIF uses the first {MAX_SECONDS}s</p>
        )}
        <div className="flex gap-2">
          {!failed && <GifButton state={state} name={name} share={share} />}
          {!share && (
            <CopyButton
              gif={state.status === "ready" ? state.gif : undefined}
              link={clip.mp4}
              disabled={state.status === "working"}
            />
          )}
          {state.mp4 ? (
            <Button
              variant={failed ? "default" : "outline"}
              size="lg"
              className={failed ? "flex-1" : undefined}
              onClick={() => state.mp4 && saveFile(state.mp4, mp4Name)}
            >
              <DownloadIcon data-icon="inline-start" />
              {failed ? "Save MP4" : "MP4"}
            </Button>
          ) : (
            <Button
              variant={failed ? "default" : "outline"}
              size="lg"
              className={failed ? "flex-1" : undefined}
              nativeButton={false}
              render={<a href={`${fileUrl}&download&name=${mp4Name}`} download={mp4Name} />}
            >
              <DownloadIcon data-icon="inline-start" />
              {failed ? "Save MP4" : "MP4"}
            </Button>
          )}
        </div>
      </CardFooter>
    </Card>
  )
}

function GifButton({ state, name, share }: { state: GifState; name: string; share: boolean }) {
  if (state.status !== "ready") {
    const progress = state.status === "working" ? state.progress : 0
    return (
      <Button size="lg" className="flex-1 tabular-nums" disabled>
        <Spinner data-icon="inline-start" />
        Making GIF {Math.round(progress * 100)}%
      </Button>
    )
  }
  return (
    <Button size="lg" className="flex-1" onClick={() => saveFile(state.gif, `${name}.gif`)}>
      {share ? <ShareIcon data-icon="inline-start" /> : <ImageDownIcon data-icon="inline-start" />}
      {share ? "Share GIF" : "Save GIF"}
      <span className="font-normal opacity-60 tabular-nums">{formatSize(state.gif.size)}</span>
    </Button>
  )
}

function CopyButton({ gif, link, disabled }: { gif?: Blob; link: string; disabled: boolean }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  async function copy() {
    try {
      const result = await copyClip(gif, link)
      // The share sheet confirms its own copy, so only flag clipboard writes
      if (result !== "gif" && result !== "link") return
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Button variant="outline" size="lg" onClick={copy} disabled={disabled}>
      {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </Button>
  )
}
