// X media paths and the host each one lives on. The browser only ever sees
// /api/media/<path>, never the X host itself
export const MEDIA_ROUTES: Array<[prefix: string, host: string]> = [
  ["/tweet_video/", "video.twimg.com"],
  ["/ext_tw_video/", "video.twimg.com"],
  ["/amplify_video/", "video.twimg.com"],
  ["/tweet_video_thumb/", "pbs.twimg.com"],
  ["/ext_tw_video_thumb/", "pbs.twimg.com"],
  ["/amplify_video_thumb/", "pbs.twimg.com"],
  ["/media/", "pbs.twimg.com"],
]
export const MEDIA_PREFIX = "/api/media"
