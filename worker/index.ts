import { MEDIA_PREFIX, MEDIA_ROUTES } from "../src/lib/media-routes"

const MEDIA_TYPES = ["video/mp4", "image/jpeg", "image/png", "image/webp"]

function json(body: unknown, status: number) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  })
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
    if (url.pathname.startsWith(`${MEDIA_PREFIX}/`)) return getMedia(url, request)
    return json({ error: "Not found" }, 404)
  },
} satisfies ExportedHandler
