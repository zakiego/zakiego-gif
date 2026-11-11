import type { Clip, TweetResponse } from "../src/lib/types"

// X media paths and the host each one lives on. The browser only ever sees
// /api/media/<path>, never the X host itself
const MEDIA_ROUTES: Array<[prefix: string, host: string]> = [
  ["/tweet_video/", "video.twimg.com"],
  ["/ext_tw_video/", "video.twimg.com"],
  ["/amplify_video/", "video.twimg.com"],
  ["/tweet_video_thumb/", "pbs.twimg.com"],
  ["/ext_tw_video_thumb/", "pbs.twimg.com"],
  ["/amplify_video_thumb/", "pbs.twimg.com"],
  ["/media/", "pbs.twimg.com"],
]
const MEDIA_PREFIX = "/api/media"
const MEDIA_TYPES = ["video/mp4", "image/jpeg", "image/png", "image/webp"]

type Variant = { content_type: string; url: string; bitrate?: number }
type MediaDetail = {
  type: string
  media_url_https: string
  original_info?: { width: number; height: number }
  video_info?: { variants: Variant[] }
}
type TweetResult = {
  __typename?: string
  id_str?: string
  text?: string
  user?: { name: string; screen_name: string }
  mediaDetails?: MediaDetail[]
}

function json(body: unknown, status = 200, cache = "no-store") {
  return Response.json(body, {
    status,
    headers: { "cache-control": cache },
  })
}

// Pull the numeric status ID out of any x.com / twitter.com style link
export function parseTweetId(input: string): string | null {
  const trimmed = input.trim()
  if (/^\d{5,25}$/.test(trimmed)) return trimmed
  const match = trimmed.match(/status(?:es)?\/(\d{5,25})/)
  return match ? match[1] : null
}

// The token the public embed widget sends along with the syndication request
function syndicationToken(id: string) {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "")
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

function bestMp4(variants: Variant[]) {
  return variants
    .filter((v) => v.content_type === "video/mp4")
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0]?.url
}

async function getTweet(url: URL) {
  const id = parseTweetId(url.searchParams.get("url") ?? "")
  if (!id) return json({ error: "That doesn't look like a post link" }, 400)

  let upstream: Response
  try {
    upstream = await fetch(
      `https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${syndicationToken(id)}`,
      { headers: { "user-agent": "Mozilla/5.0" }, cf: { cacheTtl: 3600 } }
    )
  } catch {
    return json({ error: "X didn't answer, try again" }, 502)
  }
  if (upstream.status === 404) return json({ error: "Post not found" }, 404)
  if (!upstream.ok) return json({ error: "X didn't answer, try again" }, 502)

  const tweet = (await upstream.json().catch(() => null)) as TweetResult | null
  if (!tweet || tweet.__typename === "TweetTombstone") {
    return json({ error: "This post is private or deleted" }, 404)
  }

  const clips: Clip[] = []
  for (const media of tweet.mediaDetails ?? []) {
    if (media.type !== "animated_gif" && media.type !== "video") continue
    const mp4 = toProxyPath(bestMp4(media.video_info?.variants ?? []) ?? "")
    if (!mp4) continue
    clips.push({
      kind: media.type === "animated_gif" ? "gif" : "video",
      poster: toProxyPath(media.media_url_https) ?? "",
      mp4,
      width: media.original_info?.width ?? 0,
      height: media.original_info?.height ?? 0,
    })
  }
  if (clips.length === 0) return json({ error: "No GIF or video in this post" }, 404)

  const body: TweetResponse = {
    id,
    author: tweet.user?.name ?? "",
    handle: tweet.user?.screen_name ?? "",
    clips,
  }
  return json(body, 200, "public, max-age=300")
}

// Same-origin proxy so the browser can name the download and read the frames
async function getMedia(url: URL, request: Request) {
  const path = url.pathname.slice(MEDIA_PREFIX.length)
  const route = MEDIA_ROUTES.find(([prefix]) => path.startsWith(prefix))
  if (!route || path.includes("..")) return json({ error: "Not found" }, 404)

  const target = new URL(`https://${route[1]}${path}`)
  for (const [key, value] of url.searchParams) {
    if (key !== "download" && key !== "name") target.searchParams.set(key, value)
  }

  // Forward Range so Safari can stream the video
  const range = request.headers.get("range")
  let upstream: Response
  try {
    upstream = await fetch(target, {
      headers: range ? { range } : {},
      cf: { cacheTtl: 86400 },
    })
  } catch {
    return json({ error: "Couldn't fetch the file" }, 502)
  }
  if (!upstream.ok || !upstream.body) {
    return json({ error: "Couldn't fetch the file" }, 502)
  }
  const type = upstream.headers.get("content-type")?.split(";")[0] ?? ""
  if (!MEDIA_TYPES.includes(type)) return json({ error: "Unsupported file" }, 415)

  const name = (url.searchParams.get("name") ?? "x-media.mp4").replace(/[^\w.-]/g, "")
  const headers = new Headers({
    "content-type": type,
    "cache-control": "public, max-age=86400",
    "accept-ranges": "bytes",
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox",
  })
  for (const key of ["content-length", "content-range"]) {
    const value = upstream.headers.get(key)
    if (value) headers.set(key, value)
  }
  if (url.searchParams.has("download")) {
    headers.set("content-disposition", `attachment; filename="${name}"`)
  }
  return new Response(upstream.body, { status: upstream.status, headers })
}

export default {
  async fetch(request) {
    const url = new URL(request.url)
    if (request.method !== "GET") return json({ error: "Method not allowed" }, 405)
    if (url.pathname === "/api/tweet") return getTweet(url)
    if (url.pathname.startsWith(`${MEDIA_PREFIX}/`)) return getMedia(url, request)
    return json({ error: "Not found" }, 404)
  },
} satisfies ExportedHandler
