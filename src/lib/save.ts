// On phones, the share sheet is the only way to land a GIF in Photos
export async function saveFile(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type })
  const coarse = window.matchMedia("(pointer: coarse)").matches
  if (coarse && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return
    }
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
