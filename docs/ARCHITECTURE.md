# FoxBridge architecture

FoxBridge gives an MCP client the same control surface as Camofox, but
inside your **real Firefox profile** instead of a separate automation
browser. Three local components, no cloud:

```
MCP client ──stdio──► mcp/server.py ──HTTP──► bridge/server.py (:9379, 127.0.0.1 only)
                                                  ▲  register / long-poll / result
                                                  │
                              extension/background.js (MV2 persistent page)
                                                  │ browser.tabs / cookies / downloads / storage
                                                  │ tabs.sendMessage
                                          extension/content.js (snapshot, click, type…)
                                                  │
                                          your real Firefox tabs
                                    popup.html/js (manager GUI, icon click)
```

## Components

### Extension (`extension/`)
- **Manifest V2**, permissions: `tabs, cookies, downloads, storage, <all_urls>`.
  No `web_accessible_resources` — web pages cannot probe for the extension.
- **background.js** — long-polls the bridge (`/register`, then `/poll`
  with a 25s hold), executes commands with `browser.*` APIs, posts results
  back. Page JS evaluation uses MV2 `tabs.executeScript` (main world).
  Screenshots use `tabs.captureVisibleTab` (active tab of the window).
- **content.js** — injected at `document_idle` into the isolated world.
  Builds an accessibility-style snapshot by walking visible DOM
  (role inference from tag/ARIA, name from aria-label/label/leaf text),
  assigns refs (`e1…`) stored in a per-page map, and performs
  click/type/fill/press/scroll/get_links/text extraction.
  It writes nothing to the DOM and sets no window markers.
- **popup.html/js** — the manager GUI opened by clicking the toolbar icon
  (see USAGE.md). Runs entirely on extension APIs + bridge HTTP calls.

### Bridge (`bridge/server.py`)
Stdlib-only `ThreadingHTTPServer` on **127.0.0.1:9379**:

| Endpoint | Purpose |
|---|---|
| `GET /health` | `{extensionConnected, sessionId, client, pending}` |
| `POST /register` | Extension session registration (latest wins) |
| `GET /poll?session=&timeout=25` | Long-poll for the next command |
| `POST /result` | Extension returns a command result |
| `POST /command` | Agent side: enqueue `{action, tabId, params}`, blocks ≤35s for the result |
| `POST /ocr` | `{imageBase64}` → local Tesseract text (`--psm 6`, fallback `--psm 11`) |
| `POST /ai` | `{prompt, context{url,title,text}}` → Ollama → `FOXBRIDGE_AI_URL` → extractive summary |

### MCP server (`mcp/server.py`)
Stdio JSON-RPC MCP server (protocol 2024-11-05). Every tool is a thin
translation to a bridge `/command` (screenshot/OCR/AI compose commands +
bridge endpoints). The `tabId` argument is accepted as string or integer
from clients and coerced before reaching `browser.tabs.*`.

## Data flow for a typical tool call
1. Agent calls e.g. `snapshot {tabId:"3"}` on the MCP server.
2. MCP server `POST /command {action:"snapshot", tabId:3}` to the bridge.
3. Extension long-poll receives it, `tabs.sendMessage` → content script
   returns `{url, snapshot, refsCount}`.
4. Background posts `/result`; bridge unblocks `/command`; MCP returns
   the snapshot text to the agent.

## Design choices
- **Long-poll HTTP instead of native messaging/WebSocket**: stdlib-only
  bridge, no native-host manifest registration, works everywhere Firefox runs.
- **MV2 persistent background**: reliable long-lived polling loop
  (MV3 event pages would be suspended mid-poll).
- **Real profile by design**: logins, 2FA device trust, captchas,
  third-party video-stats beacons behave like a human's browser,
  because it is one.
