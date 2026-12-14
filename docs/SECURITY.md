# Security, privacy & stealth

## Local-only by design
- The bridge binds **127.0.0.1:9379** and has **no authentication**:
  any local process running as your user can command the browser while
  it runs. That's the intended trust boundary — never port-forward,
  tunnel, or proxy 9379 off-host.
- The extension only talks to that loopback bridge (plus whatever pages
  you navigate to). The daily-ad slot is local content: no external
  requests, no tracking pixels, no third-party scripts.
- OCR runs locally (Tesseract). AI Assist sends page text to wherever
  *you* configure: a local Ollama, your `FOXBRIDGE_AI_URL` endpoint, or
  nowhere (extractive fallback is fully local). Check your endpoint's
  privacy policy before pointing it at sensitive pages.

## Secrets handling
- Passwords for sites FoxBridge logs into should live in files outside
  this repo (e.g. chmod-600 files under `/tmp/opencode/certs/`), be read
  programmatically (REST `type` calls), and never be printed to chat,
  logs, or screenshots.
- Cookie export/profile files are credential-equivalent — treat
  `cookies_export` output and saved profiles like passwords.
- `.gitignore` excludes `__pycache__` and logs; audit with
  `git status` before pushing anywhere new.

## Stealth / detection posture
What a web page can (and cannot) see:
- ✅ **Cannot see the extension**: no `web_accessible_resources`,
  content scripts run in Firefox's isolated world (page JS cannot read
  content-script globals), no DOM nodes/attributes added by FoxBridge,
  no wrapper functions on page prototypes.
- ✅ **`navigator.webdriver` is `false`** in a normally-launched Firefox
  profile (no Marionette/CDP automation flags involved).
- ✅ **No extra network chatter from the page's perspective**: bridge
  polling happens in the extension background page; OCR/AI calls go
  from the popup/background to loopback only.
- ⚠️ **What it does not do**: FoxBridge is *not* Camoufox. It does not
  spoof canvas/WebGL/font/audio fingerprints, timezone, or locale —
  your real Firefox fingerprint is your real fingerprint (sites like
  EFF Cover Your Tracks will show it as a unique-but-normal Firefox).
  If a site's bot defence demands a spoofed, internally-consistent
  fingerprint, use Camofox; if it demands a trusted logged-in human
  browser (SSO, MFA, captchas, third-party video-stats), FoxBridge is
  the right tool.

## Permissions rationale (`<all_urls>` etc.)
- `tabs` / `<all_urls>` — required to snapshot/click/eval arbitrary pages.
- `cookies` — profile save/load/export features.
- `downloads` — screenshot/cookie export downloads, download listing.
- `storage` — saved cookie profiles, daily-ad date.
Remove FoxBridge and these go away with it; no other component persists
data (bridge state is in-memory only).
