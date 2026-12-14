#!/usr/bin/env python3
"""FoxBridge MCP server (stdio, JSON-RPC 2.0).

Exposes Camofox-like tools backed by the local bridge (bridge/server.py)
and your real Firefox profile via the FoxBridge extension.
Env: FOXBRIDGE_BRIDGE_URL (default http://127.0.0.1:9379)
"""
import json, os, sys, urllib.request, urllib.error

BRIDGE = (os.environ.get("FOXBRIDGE_BRIDGE_URL") or os.environ.get("CAMOFIREFOX_BRIDGE_URL") or "http://127.0.0.1:9379").rstrip("/")

def bridge(path, body=None, method="POST"):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BRIDGE + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read().decode() or "{}")

def cmd(action, tabId=None, params=None):
    return bridge("/command", {"action": action, "tabId": tabId, "params": params or {}})

TOOLS = [
    ("server_status", "Check bridge + extension health (real Firefox via FoxBridge).", {}),
    ("activate_tab", "Bring a tab to front (needed before screenshot). Params: tabId.", {"tabId": "string"}),
    ("open_popup", "Open the FoxBridge manager popup in Firefox (icon GUI).", {}),
    ("ocr_screenshot", "Screenshot the tab and OCR it locally (tesseract via bridge). Params: tabId.", {"tabId": "string"}),
    ("ai_assist", "Ask AI about a tab (Ollama / FOXBRIDGE_AI_URL, else extractive summary). Params: tabId, prompt.", {"tabId": "string", "prompt": "string"}),
    ("list_tabs", "List open Firefox tabs.", {}),
    ("create_tab", "Open a new tab. Params: url, active.", {"url": "string", "active": "boolean"}),
    ("close_tab", "Close a tab. Params: tabId.", {"tabId": "string"}),
    ("navigate", "Navigate a tab to a URL. Params: tabId, url.", {"tabId": "string", "url": "string"}),
    ("snapshot", "Accessibility-style snapshot with refs (e1..). Params: tabId, offset.", {"tabId": "string", "offset": "integer"}),
    ("click", "Click element by ref (from snapshot) or CSS selector. Params: tabId, ref, selector.", {"tabId": "string", "ref": "string", "selector": "string"}),
    ("type_text", "Type text into a field by ref or selector. Params: tabId, ref, selector, text.", {"tabId": "string", "ref": "string", "selector": "string", "text": "string"}),
    ("fill_form", "Fill multiple fields. Params: tabId, fields[{ref,selector,text}], submit{ref,selector}.", {"tabId": "string", "fields": "array", "submit": "object"}),
    ("press_key", "Press a keyboard key on the focused element. Params: tabId, key.", {"tabId": "string", "key": "string"}),
    ("scroll", "Scroll page up/down. Params: tabId, direction(up|down), amount.", {"tabId": "string", "direction": "string", "amount": "integer"}),
    ("screenshot", "PNG screenshot of the tab's visible area (base64 image content). Params: tabId.", {"tabId": "string"}),
    ("evaluate_js", "Evaluate JS in the page (main world). Params: tabId, expression.", {"tabId": "string", "expression": "string"}),
    ("get_links", "List hyperlinks. Params: tabId, scope, extension.", {"tabId": "string", "scope": "string", "extension": "string"}),
    ("list_downloads", "List downloads from the real Firefox profile.", {}),
    ("cookies_export", "Export cookies (all, or for a url). Params: url.", {"url": "string"}),
    ("cookies_import", "Import cookies JSON. Params: cookies (JSON string or array).", {"cookies": "string"}),
    ("save_profile", "Save current cookies as a named profile in extension storage. Params: profileId, description.", {"profileId": "string", "description": "string"}),
    ("load_profile", "Load a saved profile's cookies. Params: profileId.", {"profileId": "string"}),
    ("list_profiles", "List saved cookie profiles.", {}),
]

def tool_defs():
    out = []
    for name, desc, props in TOOLS:
        schema = {"type": "object", "properties": {}, "required": []}
        for k, t in props.items():
            schema["properties"][k] = {"type": t}
        if props:
            first = list(props.keys())[0]
            if name not in ("server_status", "list_tabs", "list_downloads", "list_profiles"):
                schema["required"] = [first]
        out.append({"name": name, "description": desc, "inputSchema": schema})
    return out

def call_tool(name, args):
    args = args or {}
    tid = args.get("tabId")
    if isinstance(tid, str) and tid.isdigit():
        tid = int(tid)
    if name == "server_status":
        return bridge("/health", None, "GET")
    if name == "activate_tab":
        return cmd("activate_tab", tid)
    if name == "open_popup":
        return cmd("open_popup")
    if name == "ocr_screenshot":
        shot = cmd("screenshot", tid)
        return bridge("/ocr", {"imageBase64": shot.get("dataUrl", "")})
    if name == "ai_assist":
        ctx = cmd("evaluate_js", tid, {"expression": "JSON.stringify({url:location.href,title:document.title,text:(document.body.innerText||'').slice(0,8000)})"})
        raw = ctx.get("result") if isinstance(ctx, dict) else None
        try:
            context = json.loads(raw) if isinstance(raw, str) else {}
        except Exception:
            context = {}
        return bridge("/ai", {"prompt": args.get("prompt", ""), "context": context})
    if name == "list_tabs":
        return cmd("list_tabs")
    if name == "list_downloads":
        return cmd("list_downloads")
    if name == "list_profiles":
        return cmd("list_profiles")
    if name == "create_tab":
        return cmd("create_tab", None, {"url": args.get("url", "about:blank"), "active": args.get("active", True)})
    if name == "close_tab":
        return cmd("close_tab", tid)
    if name == "navigate":
        return cmd("navigate", tid, {"url": args.get("url", "")})
    if name == "snapshot":
        return cmd("snapshot", tid, {"offset": args.get("offset", 0)})
    if name == "click":
        return cmd("click", tid, {"ref": args.get("ref"), "selector": args.get("selector")})
    if name == "type_text":
        return cmd("type_text", tid, {"ref": args.get("ref"), "selector": args.get("selector"), "text": args.get("text", "")})
    if name == "fill_form":
        return cmd("fill_form", tid, {"fields": args.get("fields", []), "submit": args.get("submit")})
    if name == "press_key":
        return cmd("press_key", tid, {"key": args.get("key", "Enter")})
    if name == "scroll":
        return cmd("scroll", tid, {"direction": args.get("direction", "down"), "amount": args.get("amount", 500)})
    if name == "screenshot":
        return cmd("screenshot", tid)
    if name == "evaluate_js":
        return cmd("evaluate_js", tid, {"expression": args.get("expression", "")})
    if name == "get_links":
        return cmd("get_links", tid, {"scope": args.get("scope"), "extension": args.get("extension")})
    if name == "cookies_export":
        return cmd("cookies_export", None, {"url": args.get("url")})
    if name == "cookies_import":
        return cmd("cookies_import", None, {"cookies": args.get("cookies")})
    if name == "save_profile":
        return cmd("save_profile", tid, {"profileId": args.get("profileId", "default"), "description": args.get("description", "")})
    if name == "load_profile":
        return cmd("load_profile", tid, {"profileId": args.get("profileId", "default")})
    raise ValueError("unknown tool " + name)

def result_content(name, res):
    if name == "screenshot" and isinstance(res, dict) and res.get("dataUrl"):
        b64 = res["dataUrl"].split(",", 1)[-1]
        return [
            {"type": "image", "data": b64, "mimeType": "image/png"},
            {"type": "text", "text": json.dumps({"ok": True})},
        ]
    text = res.get("snapshot") if isinstance(res, dict) and "snapshot" in res else json.dumps(res)
    return [{"type": "text", "text": text if isinstance(text, str) else json.dumps(text)}]

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            continue
        mid = req.get("id")
        method = req.get("method", "")
        params = req.get("params") or {}
        try:
            if method == "initialize":
                send({"jsonrpc": "2.0", "id": mid, "result": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "foxbridge", "version": "0.1.0"},
                }})
            elif method in ("notifications/initialized", "notifications/cancelled"):
                continue
            elif method == "ping":
                send({"jsonrpc": "2.0", "id": mid, "result": {}})
            elif method == "tools/list":
                send({"jsonrpc": "2.0", "id": mid, "result": {"tools": tool_defs()}})
            elif method == "tools/call":
                tname = params.get("name")
                targs = params.get("arguments") or {}
                try:
                    res = call_tool(tname, targs)
                    send({"jsonrpc": "2.0", "id": mid, "result": {"content": result_content(tname, res), "isError": False}})
                except Exception as e:
                    send({"jsonrpc": "2.0", "id": mid, "result": {"content": [{"type": "text", "text": f"error: {e}"}], "isError": True}})
            else:
                send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"method not found: {method}"}})
        except BrokenPipeError:
            break

if __name__ == "__main__":
    main()
