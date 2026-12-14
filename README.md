# FoxBridge — drive your real Firefox like Camofox

A Firefox WebExtension + local bridge + MCP server that lets an AI agent
(OpenCode / Claude / any MCP client) drive **your real Firefox profile**:
tabs, snapshot, click/type, JS evaluation, screenshots, downloads, cookies,
saved profiles — the same tool surface as Camofox MCP, but in the browser
you already use (real logins, real cookies, headed window by default,
captchas behave like a human because it *is* your browser).

```
MCP client ──stdio──► mcp/server.py ──HTTP──► bridge/server.py (:9379, localhost)
                                                  ▲ long-poll / register / result
                                                  │
                              extension/background.js (MV2, persistent)
                                                  │ tabs.sendMessage / browser.*
                                          extension/content.js (snapshot, click, type…)
                                                  │
                                          your real Firefox tabs
```

## Honest limitations vs Camofox
- **No engine-level fingerprint spoofing.** Camoufox modifies the Firefox
  binary (canvas/WebGL/fonts/navigator/timezone at C++ level). An extension
  cannot replicate that; content-script JS overrides are detectable. If a
  site needs anti-bot fingerprinting, keep using Camofox.
- **Snapshot is an approximation.** Camofox uses the real accessibility
  tree; this extension walks the DOM and infers roles/names. Good enough
  for most pages/forms; exotic shadow-DOM/canvas UIs may snapshot poorly
  (same blind spots as any DOM walker — Wistia shadow players, for
  example, need shadow-root aware code in the page context).
- **Keyboard events are synthetic** (dispatchEvent from content script) —
  most sites accept them; a few hardened forms check `isTrusted`.
- **JS evaluation** uses MV2 `tabs.executeScript` (page main world).
- Temporary add-ons are lost on Firefox restart. For a permanent install
  use Firefox Developer Edition / Nightly (unsigned XPI allowed) or a
  signed XPI.

Where this wins over Camofox: your real profile (Google/Microsoft SSO
sessions, 2FA device trust, saved passwords), captchas, third-party
video-stats beacons (Wistia etc. work because it's a normal browser),
and course progress that depends on real-browser behaviour.

## Install (extension)
1. Start the bridge: `python3 bridge/server.py` (leave running; binds 127.0.0.1:9379 only).
2. In Firefox: `about:debugging` → **This Firefox** → **Load Temporary Add-on…** → select `extension/manifest.json`.
3. Background console should log `[foxbridge] registered session …` (about:debugging → Inspect).

## Run the MCP server (OpenCode example)
```json
{
  "mcp": {
    "foxbridge": {
      "type": "local",
      "command": ["python3", "/home/kali/Documents/foxbridge/mcp/server.py"],
      "environment": { "FOXBRIDGE_BRIDGE_URL": "http://127.0.0.1:9379" }
    }
  }
}
```
Restart your MCP client after adding. Tools: `server_status, activate_tab,
open_popup, ocr_screenshot, ai_assist, list_tabs,
create_tab, close_tab, navigate, snapshot, click, type_text, fill_form,
press_key, scroll, screenshot, evaluate_js, get_links, list_downloads,
cookies_export, cookies_import, save_profile, load_profile, list_profiles`.

## Manager GUI (click the FoxBridge toolbar icon)
The browser-action popup is a local manager for the agent browser:
bridge health pill, live tab list (open/close), cookie profiles
(save/load/delete), screenshot + cookies-export quick actions, recent
downloads — plus:
- **AI Assist**: asks about the active tab (page text is sent to the
  bridge `/ai` endpoint: Ollama at 127.0.0.1:11434 if running, else
  `FOXBRIDGE_AI_URL` OpenAI-compatible endpoint if set on the bridge,
  else a local extractive summary — clearly labelled).
- **OCR Captcha Assist**: screenshots the active tab, OCRs it locally
  via Tesseract (`/ocr` on the bridge), shows the text, and can fill a
  detected captcha/code field (review before submitting yourself).
- **Daily ad slot**: one local house ad per day (rotates daily, stored
  with the date in extension storage, dismissible; no external requests
  or tracking).

## Smoke test (no Firefox needed for the servers)
```bash
python3 bridge/server.py &            # terminal 1
curl -s localhost:9379/health         # extensionConnected:false until Firefox loads the addon
printf '%s\n' \
 '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' \
 '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
 | python3 mcp/server.py | head -c 600
```

## Live-verified (2026-12-14, isolated test profile)
Extension loaded into a separate Firefox profile (`--profile /tmp/opencode/firefox-foxbridge-profile`,
unsigned allowed via `xpinstall.signatures.required=false` in that profile's prefs.js — your main
Firefox profile is untouched). Verified end-to-end against a local test page: server_status,
list/create/close/activate tabs, navigate, snapshot refs, type, checkbox + button clicks,
fill_form+submit, press_key, scroll, get_links, evaluate_js (main world), screenshot
(1280×856 PNGs in `screenshots/`), download complete, cookie set/export, save/load/list profiles.

## Documentation
- [Architecture](docs/ARCHITECTURE.md) — components, bridge protocol, data flow
- [Install](docs/INSTALL.md) — extension (temporary / permanent / profile-dir), bridge, MCP registration for OpenCode/Claude/VS Code, MCP Registry notes
- [Usage](docs/USAGE.md) — full tool reference, popup manager GUI, AI/OCR assist, daily ad, workflows
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Security & stealth](docs/SECURITY.md) — localhost trust boundary, secrets handling, detection posture vs Camofox
- `server.json` — MCP Registry manifest (publish after adding a package — see Install docs)

## Files
- `extension/manifest.json` — MV2 manifest (tabs, cookies, downloads, storage, <all_urls>)
- `extension/background.js` — long-poll client + command dispatch via `browser.*` APIs
- `extension/content.js` — snapshot generator + click/type/press/scroll/get_links
- `bridge/server.py` — stdlib-only HTTP long-poll broker (register/poll/result/command)
- `mcp/server.py` — stdio MCP server exposing Camofox-like tools over the bridge
