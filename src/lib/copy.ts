type Copied = "gif" | "link" | "shared"

function canCopyGif() {
  return (
    typeof ClipboardItem !== "undefined" &&
    "supports" in ClipboardItem &&
    (ClipboardItem as unknown as { supports(type: string): boolean }).supports("image/gif")
  )
}

// Phones can't put a GIF on the clipboard from a web page, but their share
// sheet has a Copy action that keeps the animation
function shareableGif(gif: Blob | undefined) {
  if (!gif || !window.matchMedia("(pointer: coarse)").matches) return null
  const file = new File([gif], "clip.gif", { type: "image/gif" })
  return navigator.canShare?.({ files: [file] }) ? file : null
}

export async function copyClip(gif: Blob | undefined, link: string): Promise<Copied | null> {
  // Share first, before any await, so the tap still counts as a user gesture
  const file = shareableGif(gif)
  if (file) {
    try {
      await navigator.share({ files: [file] })
      return "shared"
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return null
    }
  }
  if (gif && canCopyGif()) {
    await navigator.clipboard.write([new ClipboardItem({ "image/gif": gif })])
    return "gif"
  }
  await navigator.clipboard.writeText(link)
  return "link"
}
