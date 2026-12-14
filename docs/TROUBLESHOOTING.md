# Troubleshooting

**Bridge health shows `extensionConnected: false`**
- Is the bridge running? `curl -s http://127.0.0.1:9379/health`
- Is the add-on loaded in *this* Firefox profile? `about:debugging` →
  This Firefox should list FoxBridge. Temporary add-ons vanish on
  restart — reload them.
- Check the add-on's background console in about:debugging (Inspect).
  Common cause: script error at startup (see below).

**Add-on won't load / "failed to install"**
- Release Firefox rejects unsigned add-ons. Use Developer Edition/
  Nightly for the `.xpi`, a temporary add-on via about:debugging, or the
  profile-directory method with `xpinstall.signatures.required=false`
  in that profile's `user.js` (accept the security trade-off consciously).
- Validate the manifest: `python3 -m json.tool extension/manifest.json`.

**Commands time out (bridge 504)**
- The extension handles one command at a time (long-poll loop). A hung
  page (heavy snapshot, modal dialogs) delays the queue. Check the tab
  is loaded, then retry. Bridge command timeout is 35s.

**Snapshot: "Receiving end does not exist" right after navigate**
- Content scripts inject at `document_idle`; snapshotting immediately
  after `navigate` races injection. Wait ~1–3s (or call `evaluate_js`
  on `document.readyState`) and snapshot again.
- Privileged pages (`about:*`, `moz-extension://`, Web Store) have no
  content script by design.

**tabId errors**
- `list_tabs` returns numeric ids; MCP schemas declare `tabId` as a
  string. Pass it back as a string (`"3"`) — both the MCP server and the
  extension background coerce digit strings to integers.
- `TAB_NOT_FOUND`-style errors mean the tab closed or Firefox restarted
  — re-list tabs.

**Screenshot is blank / wrong tab**
- `captureVisibleTab` captures the *active* tab of the window. Call
  `activate_tab` first, and make sure the Firefox window isn't minimized.

**OCR returns garbage/no text**
- Zoom the captcha region larger, then OCR again. `/ocr` tries
  Tesseract `--psm 6`, then `--psm 11`. Non-Latin scripts need the
  matching `tesseract-ocr-<lang>` language pack.
- `tesseract` binary must be on the bridge's PATH (`apt install tesseract-ocr`).

**AI Assist says "extractive-local"**
- No AI backend answered: start Ollama (`ollama serve`, pull a model),
  or restart the bridge with `FOXBRIDGE_AI_URL` pointing at an
  OpenAI-compatible endpoint (and optionally `FOXBRIDGE_AI_MODEL`).

**Port 9379 already in use**
- Another bridge instance is running — reuse it (`/health`), or kill it:
  find it via `ss -tlnp | grep 9379`. To change ports you must change
  all three places together: `bridge/server.py` (`PORT`),
  `extension/background.js` + `extension/popup.js` (`BRIDGE` const),
  and `FOXBRIDGE_BRIDGE_URL` in your MCP client env.

**Popup opens blank / buttons do nothing**
- Open the popup's console (right-click popup → Inspect, or
  about:debugging → Inspect on the add-on). The popup uses only
  extension APIs + `fetch` to the bridge; check `/health` from the
  popup's own Connection section.

**Extension loaded but page shows old version**
- Directory-installed add-ons are read at Firefox startup. Restart
  Firefox (or reload the temporary add-on) after copying new files.
