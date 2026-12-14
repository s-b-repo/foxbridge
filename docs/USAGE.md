# FoxBridge usage

## Manager GUI (toolbar icon)
Clicking the **FoxBridge icon** opens the manager popup:

- **Connection** — bridge health pill (connected / bridge only /
  disconnected), refresh, link to `http://127.0.0.1:9379/health`, and the
  exact command to start the bridge if it's down.
- **Tabs** — live list of open tabs (title, host); *Open* activates,
  *✕* closes.
- **Cookie profiles** — name and save the current profile's cookies,
  load a saved profile into the browser, or delete it.
- **AI & Captcha Assist**
  - *AI Assist*: optional question + button. Sends the active tab's
    title/URL/text to the bridge `/ai` endpoint (Ollama →
    `FOXBRIDGE_AI_URL` → extractive summary fallback) and shows the
    answer in the box below.
  - *OCR screen*: screenshots the active tab and OCRs it locally
    (Tesseract via bridge `/ocr`); text appears in the box.
  - *Fill captcha field*: inserts the OCR text (whitespace-stripped)
    into the first matching captcha/code input on the page. Always
    review the filled value and submit it yourself.
- **Quick actions** — screenshot tab (PNG download), export cookies
  JSON, reload active tab, open a test page.
- **Daily ad** — one local house ad per calendar day (dismissible;
  stored by date in extension storage; no external requests).
- **Recent downloads** — latest downloads from this profile.

Agents can also open the popup programmatically with `open_popup`.

## MCP tools (24)
| Tool | What it does |
|---|---|
| `server_status` | Bridge + extension health |
| `activate_tab` | Bring a tab to front (do this before `screenshot`) |
| `open_popup` | Open the manager GUI in Firefox |
| `ocr_screenshot` | Screenshot a tab and OCR it (Tesseract) |
| `ai_assist` | Ask about a tab (Ollama / configured endpoint / extractive) |
| `list_tabs` | List tabs (tabId, url, title, active) — note: `tabId` is returned as a number; pass it back as a string, both are accepted |
| `create_tab` | Open a new tab (`url`, `active`) |
| `close_tab` | Close a tab |
| `navigate` | Navigate a tab to a URL |
| `snapshot` | DOM/accessibility-style snapshot with refs `e1…` (re-snapshot after navigation; there is a short content-script injection race right after `navigate`) |
| `click` | Click by snapshot ref or CSS selector |
| `type_text` | Set a field's value (React-safe native setter) by ref/selector |
| `fill_form` | Fill several fields, optionally submit |
| `press_key` | Dispatch a key (Enter, Tab, Escape, arrows…) on the focused element |
| `scroll` | Scroll page up/down by pixels |
| `screenshot` | PNG of the tab's visible area (image content) |
| `evaluate_js` | Run JS in the page main world (returns the completion value) |
| `get_links` | All hyperlinks (optionally scoped/filtered) |
| `list_downloads` | Recent downloads in this profile |
| `cookies_export` | Export cookies (all, or for one URL) as JSON |
| `cookies_import` | Import a cookies JSON array/string |
| `save_profile` / `load_profile` / `list_profiles` | Named cookie profiles in extension storage |

## Typical agent workflow
1. `server_status` — confirm `extensionConnected: true`.
2. `list_tabs` → pick a tab, `navigate`, wait a moment, `snapshot`.
3. Act by ref (`click`, `type_text`, `fill_form`, `press_key`).
4. Verify with `snapshot` / `evaluate_js`; capture proof with
   `screenshot` (activate the tab first).
5. Persist logins with `save_profile`; restore with `load_profile`
   (then reload the tab).

## Examples
- "Open example.com, click Learn more, screenshot it."
- "On this login page, fill email/password from my files and submit —
  never print the password."
- "OCR the captcha on screen and fill it; I'll review and submit."
- "Export this site's cookies, save them as profile `work`."
