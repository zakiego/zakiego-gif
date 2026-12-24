import { MEDIA_PREFIX, MEDIA_ROUTES } from "@/lib/media-routes"
import type { Clip, TweetResponse } from "@/lib/types"

type Format = { container?: string; codec?: string; url: string; bitrate?: number }
type StatusMedia = {
  type: string
  thumbnail_url?: string
  width?: number
  height?: number
  formats?: Format[]
}
type StatusResult = {
  status?: {
    author?: { name: string; screen_name: string }
    media?: { all?: StatusMedia[] }
  }
}

// Pull the numeric status ID out of any x.com / twitter.com style link
function parseTweetId(input: string): string | null {
  const trimmed = input.trim()
  if (/^\d{5,25}$/.test(trimmed)) return trimmed
  const match = trimmed.match(/status(?:es)?\/(\d{5,25})/)
  return match ? match[1] : null
}

// Turn an X media URL into our own same-origin path
function toProxyPath(src: string): string | null {
  let url: URL
  try {
    url = new URL(src)
  } catch {
    return null
  }
  const route = MEDIA_ROUTES.find(
    ([prefix, host]) => url.hostname === host && url.pathname.startsWith(prefix)
  )
  return route ? `${MEDIA_PREFIX}${url.pathname}${url.search}` : null
}

// H.264 only, since not every browser can decode the HEVC copies
function bestMp4(formats: Format[]) {
  return formats
    .filter((f) => f.container === "mp4" && (f.codec ?? "h264") === "h264")
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0]?.url
}

// Read the post through FxTwitter's public API, straight from the browser. Its
// rate limit is per IP, and Workers share their outgoing IPs with other sites,
// so the same call from our Worker gets 429s caused by other people's traffic.
// Docs: https://docs.fxembed.com/api/introduction
export async function fetchTweet(input: string, signal: AbortSignal): Promise<TweetResponse> {
  const id = parseTweetId(input)
  if (!id) throw new Error("That doesn't look like a post link")

  const res = await fetch(`https://api.fxtwitter.com/2/status/${id}`, {
    signal,
    referrerPolicy: "no-referrer",
  })
  if (res.status === 401) throw new Error("This post is private")
  if (res.status === 404) throw new Error("Post not found")
  if (res.status === 429) throw new Error("Too many requests, try again in a minute")

  const result = res.ok ? ((await res.json().catch(() => null)) as StatusResult | null) : null
  const tweet = result?.status
  if (!tweet) throw new Error("Couldn't load the post, try again")

  const clips: Clip[] = []
  for (const media of tweet.media?.all ?? []) {
    if (media.type !== "gif" && media.type !== "video") continue
    const mp4 = toProxyPath(bestMp4(media.formats ?? []) ?? "")
    if (!mp4) continue
    clips.push({
      kind: media.type,
      poster: toProxyPath(media.thumbnail_url ?? "") ?? "",
      mp4,
      width: media.width ?? 0,
      height: media.height ?? 0,
    })
  }
  if (clips.length === 0) throw new Error("No GIF or video in this post")

  return {
    id,
    author: tweet.author?.name ?? "",
    handle: tweet.author?.screen_name ?? "",
    clips,
  }
}
