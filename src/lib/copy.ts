type Copied = "gif" | "link"

function canCopyGif() {
  return (
    typeof ClipboardItem !== "undefined" &&
    "supports" in ClipboardItem &&
    (ClipboardItem as unknown as { supports(type: string): boolean }).supports("image/gif")
  )
}

// Copy the GIF itself where the browser allows it, else the direct video link,
// which chat apps like Messages play inline when pasted
export async function copyClip(gif: Blob | undefined, link: string): Promise<Copied> {
  if (gif && canCopyGif()) {
    await navigator.clipboard.write([new ClipboardItem({ "image/gif": gif })])
    return "gif"
  }
  await navigator.clipboard.writeText(link)
  return "link"
}
