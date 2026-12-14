#!/usr/bin/env python3
"""FoxBridge bridge: stdlib HTTP long-poll broker between MCP/tools and the Firefox extension.

Binds 127.0.0.1:9379 only. Endpoints:
  GET  /health
  POST /register {client} -> {sessionId}
  GET  /poll?session=<id>&timeout=25 -> {command} | {command:null}
  POST /result {sessionId,id,result|error}
  POST /command {action,tabId?,params} -> result (blocks until extension replies, max 35s)
"""
import base64, json, os, re, subprocess, tempfile, threading, urllib.request, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

PORT = 9379
cond = threading.Condition()
state = {
    "sessionId": None,
    "client": None,
    "pending": {},   # id -> {command, claimed, event, result}
}

def new_session(client):
    sid = uuid.uuid4().hex
    with cond:
        state["sessionId"] = sid
        state["client"] = client
        state["pending"] = {}
        cond.notify_all()
    return sid

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b"{}"
        try:
            return json.loads(raw or b"{}")
        except Exception:
            return {}

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        qs = parse_qs(u.query)
        if u.path == "/health":
            with cond:
                return self._json({
                    "ok": True,
                    "extensionConnected": bool(state["sessionId"]),
                    "sessionId": state["sessionId"],
                    "client": state["client"],
                    "pending": len(state["pending"]),
                })
        if u.path == "/poll":
            sid = (qs.get("session") or [""])[0]
            timeout = float((qs.get("timeout") or ["25"])[0])
            with cond:
                if sid != state["sessionId"]:
                    return self._json({"error": "stale session", "command": None}, 409)
                # claim oldest unclaimed command, waiting up to timeout
                deadline = None
                import time
                deadline = time.time() + timeout
                while True:
                    nxt = None
                    for cid, item in state["pending"].items():
                        if not item["claimed"]:
                            nxt = (cid, item)
                            break
                    if nxt:
                        cid, item = nxt
                        item["claimed"] = True
                        return self._json({"command": item["command"]})
                    remaining = deadline - time.time()
                    if remaining <= 0:
                        return self._json({"command": None})
                    cond.wait(timeout=min(remaining, 5))
        return self._json({"error": "not found"}, 404)

    def _ocr(self, body):
        b64 = body.get("imageBase64") or ""
        if "," in b64:
            b64 = b64.split(",", 1)[1]
        try:
            raw = base64.b64decode(b64)
        except Exception:
            return self._json({"error": "invalid base64 image"}, 400)
        path = None
        try:
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as f:
                f.write(raw)
                path = f.name
            def run(psm):
                r = subprocess.run(["tesseract", path, "stdout", "--psm", str(psm)],
                                   capture_output=True, text=True, timeout=30)
                return (r.stdout or "").strip()
            text = run(6)
            if len(text) < 3:
                text2 = run(11)
                if len(text2) > len(text):
                    text = text2
            return self._json({"ok": True, "engine": "tesseract", "text": text})
        except FileNotFoundError:
            return self._json({"error": "tesseract not installed (apt install tesseract-ocr)"}, 503)
        except Exception as e:
            return self._json({"error": str(e)[:200]}, 500)
        finally:
            if path:
                try:
                    os.unlink(path)
                except Exception:
                    pass

    def _ai(self, body):
        prompt = (body.get("prompt") or "Summarize this page in 3 bullet points.").strip()
        ctx = body.get("context") or {}
        text = (ctx.get("text") or "")[:8000]
        full = f"URL: {ctx.get('url','')}\nTitle: {ctx.get('title','')}\n\nPage content:\n{text}\n\nQuestion: {prompt}\nAnswer concisely based only on the page content above. If it does not answer the question, say so."
        # 1) OpenAI-compatible endpoint if configured
        ai_url = os.environ.get("FOXBRIDGE_AI_URL")
        if ai_url:
            try:
                payload = {"model": os.environ.get("FOXBRIDGE_AI_MODEL", "default"),
                           "messages": [{"role": "user", "content": full}]}
                req = urllib.request.Request(ai_url, data=json.dumps(payload).encode(), method="POST",
                                             headers={"Content-Type": "application/json"})
                with urllib.request.urlopen(req, timeout=30) as r:
                    d = json.loads(r.read().decode() or "{}")
                out = d["choices"][0]["message"]["content"]
                return self._json({"ok": True, "mode": "openai-compatible", "text": out})
            except Exception:
                pass
        # 2) Local Ollama if running
        try:
            payload = {"model": os.environ.get("FOXBRIDGE_AI_MODEL", "llama3.2"), "prompt": full, "stream": False}
            req = urllib.request.Request("http://127.0.0.1:11434/api/generate",
                                         data=json.dumps(payload).encode(), method="POST",
                                         headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=25) as r:
                d = json.loads(r.read().decode() or "{}")
            if d.get("response"):
                return self._json({"ok": True, "mode": "ollama", "text": d["response"]})
        except Exception:
            pass
        # 3) Extractive local fallback (no AI backend configured)
        words = {w for w in re.findall(r"[a-z0-9]{4,}", prompt.lower())}
        lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines()]
        lines = [ln for ln in lines if len(ln) >= 40]
        def score(ln):
            low = ln.lower()
            return sum(1 for w in words if w in low)
        ranked = sorted(lines, key=score, reverse=True)[:3] if words else lines[:3]
        picked = []
        for ln in lines:
            if ln in ranked and ln not in picked:
                picked.append(ln)
        summary = "\n".join(picked[:3]) or text[:500]
        return self._json({
            "ok": True,
            "mode": "extractive-local (no AI backend configured — set FOXBRIDGE_AI_URL or run Ollama)",
            "text": f"{ctx.get('title','Page')}\n{summary}",
        })

    def do_POST(self):
        u = urlparse(self.path)
        body = self._body()
        if u.path == "/ocr":
            return self._ocr(body)
        if u.path == "/ai":
            return self._ai(body)
        if u.path == "/register":
            sid = new_session(body.get("client", "extension"))
            return self._json({"sessionId": sid})
        if u.path == "/result":
            sid = body.get("sessionId")
            cid = body.get("id")
            with cond:
                if sid != state["sessionId"]:
                    return self._json({"error": "stale session"}, 409)
                item = state["pending"].get(cid)
                if item:
                    item["result"] = body.get("result")
                    item["error"] = body.get("error")
                    item["event"].set()
                    cond.notify_all()
            return self._json({"ok": True})
        if u.path == "/command":
            if not state["sessionId"]:
                return self._json({"error": "extension not connected"}, 503)
            cid = uuid.uuid4().hex
            cmd = {
                "id": cid,
                "action": body.get("action"),
                "tabId": body.get("tabId"),
                "params": body.get("params") or {},
            }
            evt = threading.Event()
            with cond:
                state["pending"][cid] = {"command": cmd, "claimed": False, "event": evt, "result": None, "error": None}
                cond.notify_all()
            if not evt.wait(timeout=35):
                with cond:
                    state["pending"].pop(cid, None)
                return self._json({"error": "extension timeout"}, 504)
            with cond:
                item = state["pending"].pop(cid, {})
            if item.get("error"):
                return self._json({"error": item["error"]}, 500)
            return self._json(item.get("result") or {})
        return self._json({"error": "not found"}, 404)

if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"foxbridge bridge on http://127.0.0.1:{PORT} (localhost only)")
    srv.serve_forever()
