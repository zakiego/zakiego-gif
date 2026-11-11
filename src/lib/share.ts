// Phones that can share files get one Share button: the sheet has WhatsApp,
// Copy and Save Image in one place. Pasting the copied GIF into a WhatsApp
// chat offers to send it as a sticker
export function canShareFiles() {
  if (!window.matchMedia("(pointer: coarse)").matches) return false
  const probe = new File([""], "clip.gif", { type: "image/gif" })
  return navigator.canShare?.({ files: [probe] }) ?? false
}
