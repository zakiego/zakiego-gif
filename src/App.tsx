import { ArrowRightIcon, ClipboardPasteIcon, LinkIcon, TriangleAlertIcon, XIcon } from "lucide-react"
import { useRef, useState, type FormEvent } from "react"

import { ClipCard } from "@/components/clip-card"
import { StickerSteps } from "@/components/sticker-steps"
import { Alert, AlertTitle } from "@/components/ui/alert"
import { Card } from "@/components/ui/card"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { canShareFiles } from "@/lib/share"
import type { TweetResponse } from "@/lib/types"

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; tweet: TweetResponse }

const LINK_PATTERN = /status(?:es)?\/\d{5,25}/

export function App() {
  const [link, setLink] = useState("")
  const [state, setState] = useState<State>({ status: "idle" })
  const request = useRef<AbortController>(undefined)
  const [share] = useState(canShareFiles)
  const input = useRef<HTMLInputElement>(null)

  function clear() {
    request.current?.abort()
    setLink("")
    setState({ status: "idle" })
    input.current?.focus()
  }

  async function load(value: string) {
    const url = value.trim()
    if (!url) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setState({ status: "loading" })
    try {
      const res = await fetch(`/api/tweet?url=${encodeURIComponent(url)}`, {
        signal: controller.signal,
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? "Couldn't reach the server. Try again")
      setState({ status: "done", tweet: body as TweetResponse })
    } catch (error) {
      if (controller.signal.aborted) return
      setState({
        status: "error",
        message:
          error instanceof Error && !(error instanceof TypeError)
            ? error.message
            : "Couldn't reach the server. Try again",
      })
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    void load(link)
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText()
      setLink(text)
      if (LINK_PATTERN.test(text)) void load(text)
    } catch {
      // Clipboard access denied, the field still accepts a normal paste
    }
  }

  const loading = state.status === "loading"

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col gap-6 px-4 pt-[max(4rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <h1 className="text-2xl font-semibold tracking-tight text-balance">
        Paste an X link, get the GIF
      </h1>

      {share && <StickerSteps />}

      <form onSubmit={onSubmit}>
        <InputGroup className="h-11">
          <InputGroupAddon>
            <LinkIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="text"
            inputMode="url"
            enterKeyHint="go"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            ref={input}
            name="url"
            aria-label="Post link"
            placeholder="x.com/…/status/…"
            autoComplete="off"
            value={link}
            onChange={(event) => setLink(event.target.value)}
            onPaste={(event) => {
              const text = event.clipboardData.getData("text")
              if (LINK_PATTERN.test(text)) {
                event.preventDefault()
                setLink(text)
                void load(text)
              }
            }}
            className="text-base sm:text-sm"
          />
          <InputGroupAddon align="inline-end">
            {link && (
              <InputGroupButton type="button" size="icon-sm" aria-label="Clear link" onClick={clear}>
                <XIcon />
              </InputGroupButton>
            )}
            {link ? (
              <InputGroupButton
                type="submit"
                size="icon-sm"
                variant="default"
                aria-label="Get GIF"
                disabled={loading}
              >
                {loading ? <Spinner /> : <ArrowRightIcon />}
              </InputGroupButton>
            ) : (
              <InputGroupButton type="button" size="sm" onClick={pasteFromClipboard}>
                <ClipboardPasteIcon />
                Paste
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>

      {state.status === "loading" && (
        <Card className="py-0" aria-busy>
          <Skeleton className="aspect-square w-full rounded-none" />
        </Card>
      )}

      {state.status === "error" && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertTitle>{state.message}</AlertTitle>
        </Alert>
      )}

      {state.status === "done" &&
        state.tweet.clips.map((clip, index) => (
          <ClipCard
            key={`${state.tweet.id}-${index}`}
            clip={clip}
            name={`x-${state.tweet.id}${state.tweet.clips.length > 1 ? `-${index + 1}` : ""}`}
          />
        ))}
    </main>
  )
}

export default App
