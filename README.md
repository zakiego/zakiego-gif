# zakiego-gif

Paste an X post link and save its GIF (built in the browser) or MP4. Live at https://gif.zakiego.com

- `pnpm dev` runs the Vite app and the Worker together
- `pnpm deploy` builds and ships to Cloudflare (Zakiego Lab)

The Worker reads post media from X's public syndication endpoint (`/api/tweet`) and proxies all X media through its own `/api/media/<path>` route so the browser can read frames and name downloads.
