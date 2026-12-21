# Hooli Search

Lightweight, zero-dependency local search engine and AI Mode for any browser, powered by [Parallel](https://parallel.ai)'s MCP server (anonymous by default) and a local [Pi](https://github.com/badlogic/pi-mono) harness.

Runs on loopback (`127.0.0.1`) with ~36 MB RAM, zero `node_modules`, no API keys, and no disk query logs. Anonymous mode uses no cookies.

![Hooli Search preview](assets/preview.png)

## Features

- **Anonymous by default** (`https://mcp.parallel.ai/mcp`): cookie-free (`credentials: "omit"`), fresh `Mcp-Session-Id` per call, never reads `PARALLEL_API_KEY` or `~/.parallel`.
- **Google-style SERP**: favicons, site names, `og:image` thumbnails (SSRF-blocked media proxy), bolded query terms, inline **Read more**, and on-demand domain-excluding pagination with RAM caching.
- **Inline AI Overview**: 2-column Gemini-style synthesis on page 1 with inline favicon citation pills, right-hand bordered sources panel (`Show all`), Copy/Share actions, and an inline **Ask anything** box that hands off seamlessly into AI Mode.
- **AI Mode**: streaming conversational search with right-aligned message bubbles, per-turn bordered source panels, inline Parallel image search results, GFM Markdown tables, model picker, and a recent-threads sidebar (last 10 threads stored locally in browser `localStorage`).
- **Image, PDF, Doc & File Attachments**: attach images, PDFs (macOS `PDFKit` extraction), Word/RTF docs (macOS `textutil`), or text/code/CSV/JSON/Markdown files via the `+` picker, paste, or drag-and-drop.
- **Masonry Image Search** uses two batches in anonymous mode. Signed-in searches request up to 20 in one batch. Duplicate URLs and broken images are removed, so counts vary. Use **Show more images** for additional batches (up to five total) and the arrow keys to browse previews.
- **Outbound Fallbacks**: quick links to DuckDuckGo, Startpage, and Brave in the hamburger menu.

## Requirements

- **Node.js 20+** (zero npm dependencies)
- **Optional (for AI Overview & AI Mode):** [`pi`](https://github.com/badlogic/pi-mono) CLI installed and configured with your preferred model provider (runs with `--no-builtin-tools --no-mcp --no-session` so your coding sessions and local files are never touched).

## Quick Start

```bash
git clone git@github.com:thinktars/hooli-search.git
cd hooli-search
node server.mjs
```

Open `http://127.0.0.1:4789` (or `http://hooli.localhost:4789` on macOS).

### Optional Parallel sign-in

Open [local Hooli](http://127.0.0.1:4789/), select **Sign in with Parallel**, then **Continue to Parallel**. Approve the connection on Parallel’s site. Use the same loopback address and browser profile for searches. Custom domains link to the local sign-in page.

[Parallel MCP](https://docs.parallel.ai/integrations/mcp/quickstart) offers higher rate limits with OAuth. Signed-in search and AI Mode web tools use your Parallel account and can incur charges after included usage. Select **Parallel account** → **Sign out** to return to anonymous search and request revocation of the refresh token.

Hooli registers a public client on first use and stores only the client ID in a gitignored file. [OAuth with PKCE](https://docs.parallel.ai/integrations/oauth-provider) uses a local callback and an HTTP-only session cookie. On macOS, the refresh token is stored in Keychain for the browser profile and loopback address you used. Hooli saves each replacement token when Parallel renews access. Access tokens stay in memory and Pi receives only a temporary local bridge ID.

The session survives restarts on macOS. Parallel expires the refresh token after 30 days without renewal. Clearing the browser cookie or revoking access also requires a new sign-in. Sign out before clearing cookies to remove the Keychain entry and request revocation. On other systems, sessions stay in memory and end when the server stops.

### Run automatically at login (macOS LaunchAgent)

```bash
./install-agent.sh
```

To stop and remove:

```bash
./uninstall-agent.sh
```

### Optional: Port-free, locally trusted `https://hooli.com` (macOS)

Remove `:4789` and browser "Not Secure" warnings using `/etc/hosts`, a loopback-only `pf` rule (`80 → 4789`, `443 → 4790`), and a locally generated certificate trusted in your macOS System Keychain:

```bash
sudo ./setup-domain.sh
```

To undo completely:

```bash
sudo ./remove-domain.sh
```

## Browser Setup

Works as a custom search engine in any browser (Chrome, Brave, Arc, Safari/Search Browser, Firefox, Orion, Vivaldi):

- **Default:** `http://127.0.0.1:4789/search?q=%s`
- **With `setup-domain.sh`:** `https://hooli.com/search?q=%s`

## Customization

### Fonts

Hooli serves Google Sans and Roboto locally. The Latin variable fonts come from [Google Fonts](https://fonts.google.com/) under the SIL Open Font License. The license files are included alongside the fonts.

To use **PP Neue Montreal** for personal use, download it directly from Pangram Pangram:
- **[PP Neue Montreal — Pangram Pangram](https://pangrampangram.com/products/neue-montreal)**

Install the `.otf` files into `~/Library/Fonts/` (macOS) **or** drop them into the gitignored `./fonts/` directory (see `fonts/README.md`). To activate a custom typeface, edit `--font` in `styles.css`.

### Model & Harness

- Pick any model from your Pi catalog directly in the AI Mode dropdown (persisted in `localStorage`), or override the default via `HOOLI_AI_MODEL`:
  ```bash
  HOOLI_AI_MODEL="google-vertex/gemini-3.5-flash-lite" node server.mjs
  ```
- Override the Pi binary path with `HOOLI_PI_BIN`, port with `AI_SEARCH_BROWSER_PORT`, or HTTPS port with `HOOLI_HTTPS_PORT`.
- Add alternative AI harnesses by implementing `{ name, listModels, pickDefaultModel, streamTurn }` under `harnesses/` and registering it in `harnesses/index.mjs` (`HOOLI_HARNESS=<name>`).

### Branding

Replace `assets/hooli.png` (header wordmark) and `assets/favicon.png` (tab favicon) with your own graphics, and customize colors/spacing via CSS variables at the top of `styles.css`.

## Privacy & Security

- Binds strictly to loopback (`127.0.0.1`).
- Sends a bearer token to Parallel MCP only for signed-in requests. Never forwards cookies or reads a Parallel API key.
- Strips `PARALLEL_API_KEY` from the Pi child process environment and disables Pi's built-in file/shell/MCP tools.
- Blocks private/loopback/link-local IPs in `/api/meta` and `/api/media` to prevent SSRF.
- Stores zero query logs on disk; recent AI threads live solely in browser `localStorage` (wiped in private browsing).

## License

[MIT](./LICENSE)
