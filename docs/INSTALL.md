# Installing FoxBridge

## 1. Start the bridge
```bash
python3 ~/Documents/foxbridge/bridge/server.py
# camofirefox bridge on http://127.0.0.1:9379 (prints foxbridge on startup)
curl -s http://127.0.0.1:9379/health
# {"ok": true, "extensionConnected": false, ...} until the extension loads
```
The bridge binds **127.0.0.1 only** and has no authentication — any local
process can command your browser through it. Treat it like a local-only
service; never forward port 9379.

Optional AI backend env vars (set them on the bridge process):
- `FOXBRIDGE_AI_URL` — OpenAI-compatible chat endpoint URL
- `FOXBRIDGE_AI_MODEL` — model name (Ollama default `llama3.2`)
Without either, `/ai` returns a local extractive summary (labelled as such).

Optional OCR: `apt install tesseract-ocr` (used by `/ocr` and the popup's
OCR Captcha Assist).

## 2. Load the extension in Firefox
Easiest (temporary, lost on Firefox restart):
1. Go to `about:debugging` → **This Firefox** → **Load Temporary Add-on…**
2. Select `extension/manifest.json`.
3. Confirm via `curl -s http://127.0.0.1:9379/health` →
   `extensionConnected: true, client: "foxbridge-extension"`.

Permanent options:
- **Firefox Developer Edition / Nightly**: install the unsigned
  `foxbridge.xpi` from this repo directly.
- **Release/ESR via profile directory** (used for the bundled test/main
  profile installs): copy `extension/` into
  `<profile>/extensions/foxbridge@local/` and add
  `user_pref("xpinstall.signatures.required", false);` to the profile's
  `user.js`. ⚠️ That pref disables signature checks for *all* add-ons in
  that profile — only do this in a profile you control.

Isolated agent profile (recommended for automation, leaves your daily
profile untouched):
```bash
firefox-esr --profile /tmp/opencode/firefox-camofirefox-profile about:blank
# with extension/ copied to <profile>/extensions/foxbridge@local/ as above
```

## 3. Register the MCP server in your client

### OpenCode (`~/.config/opencode/opencode.json`)
```json
{
  "mcp": {
    "servers": {
      "foxbridge": {
        "type": "local",
        "command": ["python3", "/home/kali/Documents/foxbridge/mcp/server.py"],
        "environment": { "FOXBRIDGE_BRIDGE_URL": "http://127.0.0.1:9379" }
      }
    }
  }
}
```
Restart/reload your MCP client after adding. Verify with the client's
tool list — you should see 24 `foxbridge_*` tools.

### Claude Desktop (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "foxbridge": {
      "command": "python3",
      "args": ["/home/kali/Documents/foxbridge/mcp/server.py"],
      "env": { "FOXBRIDGE_BRIDGE_URL": "http://127.0.0.1:9379" }
    }
  }
}
```

### VS Code (`.vscode/mcp.json`)
```json
{ "servers": { "foxbridge": {
  "type": "stdio",
  "command": "python3",
  "args": ["/home/kali/Documents/foxbridge/mcp/server.py"],
  "env": { "FOXBRIDGE_BRIDGE_URL": "http://127.0.0.1:9379" }
} } }
```

## 4. Registering with the MCP Registry (manual final step)
A ready-to-publish manifest is in this repo root: `server.json`
(name `io.github.s-b-repo/foxbridge`). Publishing to
registry.modelcontextprotocol.io additionally requires:
1. A distributable package for the server (npm / PyPI / Docker / .mcpb) —
   add it to `server.json` → `packages` before publishing.
2. Interactive publisher login:
   ```bash
   mcp-publisher login github
   mcp-publisher publish
   ```
   (device-code flow in your browser; cannot be done headlessly by an agent.)

The OpenCode registration above is already active on the machine this
repo was developed on.
