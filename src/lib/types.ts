export type Clip = {
  kind: "gif" | "video"
  poster: string
  mp4: string
  width: number
  height: number
}

export type TweetResponse = {
  id: string
  author: string
  handle: string
  clips: Clip[]
}
