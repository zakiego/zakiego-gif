const STEPS = [
  "Share to WhatsApp",
  "Send to someone",
  "Copy the GIF",
  "Paste in the chat",
  "Send as sticker",
]

// No shadcn component covers a short numbered how-to, so this is a plain list
export function StickerSteps() {
  return (
    <section aria-labelledby="sticker-steps" className="flex flex-col gap-1.5 text-sm">
      <h2 id="sticker-steps" className="font-medium">
        Make a WhatsApp sticker
      </h2>
      <ol className="flex flex-col gap-1 text-muted-foreground">
        {STEPS.map((step, index) => (
          <li key={step} className="flex gap-2">
            <span className="tabular-nums">{index + 1}.</span>
            {step}
          </li>
        ))}
      </ol>
    </section>
  )
}
