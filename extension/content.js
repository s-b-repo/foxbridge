/* FoxBridge content script: accessibility-ish snapshot + interactions.
   Mirrors Camofox snapshot format loosely: "- role \"name\" [eN]:" lines. */
(function () {
  // Stealth: no markers on the (isolated) window object, no DOM writes.
  // Firefox injects this script once per document; a closure-local flag
  // in a previous injection cannot persist, and none is needed.

  let refs = new Map(); // ref -> element
  let refCounter = 0;

  function isVisible(el) {
    const r = el.getClientRects();
    if (!r || r.length === 0) return false;
    const cs = window.getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
  }

  function roleOf(el) {
    const explicit = el.getAttribute && el.getAttribute("role");
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === "a") return el.hasAttribute("href") ? "link" : "generic";
    if (tag === "button") return "button";
    if (tag === "input") {
      const t = (el.getAttribute("type") || "text").toLowerCase();
      if (t === "button" || t === "submit" || t === "reset") return "button";
      if (t === "checkbox") return "checkbox";
      if (t === "radio") return "radio";
      if (t === "search") return "searchbox";
      if (t === "range") return "slider";
      return "textbox";
    }
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "img") return "img";
    if (tag === "p") return "paragraph";
    if (tag === "li") return "listitem";
    if (tag === "ul" || tag === "ol") return "list";
    if (tag === "nav") return "navigation";
    if (tag === "main") return "main";
    if (tag === "form") return "form";
    if (tag === "table") return "table";
    if (tag === "tr") return "row";
    if (tag === "td") return "cell";
    if (tag === "th") return "columnheader";
    return null; // generic containers without own semantics
  }

  function nameOf(el) {
    const aria =
      el.getAttribute("aria-label") ||
      el.getAttribute("aria-labelledby") ||
      el.getAttribute("title") ||
      el.getAttribute("placeholder") ||
      el.getAttribute("alt") ||
      "";
    if (aria) return aria.trim().replace(/\s+/g, " ").slice(0, 120);
    const labelText =
      (el.labels && el.labels[0] && el.labels[0].innerText) || "";
    if (labelText) return labelText.trim().replace(/\s+/g, " ").slice(0, 120);
    // Leaf text only (avoid repeating descendant text at every level).
    let t = "";
    el.childNodes.forEach((n) => {
      if (n.nodeType === 3) t += n.textContent + " ";
    });
    t = t.trim().replace(/\s+/g, " ");
    if (t) return t.slice(0, 120);
    return (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 120);
  }

  function isInteractive(el, role) {
    return (
      ["link", "button", "textbox", "searchbox", "checkbox", "radio", "combobox", "slider"].includes(role) ||
      el.hasAttribute("tabindex") ||
      el.getAttribute("contenteditable") === "true"
    );
  }

  function buildSnapshot() {
    refs = new Map();
    refCounter = 0;
    const lines = [];
    const MAX = 30000;

    function walk(el, depth) {
      if (lines.join("\n").length > MAX) return;
      for (const child of el.children) {
        const tag = child.tagName.toLowerCase();
        if (["script", "style", "noscript", "svg"].includes(tag)) continue;
        if (!isVisible(child)) continue;
        const role = roleOf(child);
        const indent = "  ".repeat(depth);
        if (role) {
          const name = nameOf(child);
          let ref = "";
          if (isInteractive(child, role) || role === "link" || role === "heading") {
            refCounter += 1;
            ref = ` [e${refCounter}]`;
            refs.set(`e${refCounter}`, child);
          }
          let extra = "";
          if (role === "link" && child.href) extra = `\n${indent}  - /url: ${child.href}`;
          if (role === "heading" && /^h[1-6]$/.test(tag)) extra = ` [level=${tag[1]}]`;
          if ((child.disabled || child.getAttribute("aria-disabled") === "true")) extra += " [disabled]";
          if (child.checked) extra += " [checked]";
          lines.push(`${indent}- ${role}${name ? ` "${name.replace(/"/g, "'")}"` : ""}${ref}:${extra}`);
          if (role === "heading" || role === "paragraph" || role === "cell" || role === "columnheader") {
            walk(child, depth + 1);
          } else if (role === "combobox" && tag === "select") {
            // options listed as children below
            walk(child, depth + 1);
          } else {
            walk(child, depth + 1);
          }
        } else {
          // Generic container: include its direct text, then descend.
          let directText = "";
          child.childNodes.forEach((n) => {
            if (n.nodeType === 3) directText += n.textContent + " ";
          });
          directText = directText.trim().replace(/\s+/g, " ");
          if (directText && child.children.length === 0) {
            lines.push(`${indent}- text: ${directText.slice(0, 300)}`);
          }
          walk(child, depth);
        }
      }
    }

    walk(document.body, 0);
    return {
      url: location.href.split("?")[0] === location.href ? location.href : location.href,
      snapshot: lines.join("\n"),
      refsCount: refs.size,
    };
  }

  function resolve(ref, selector) {
    if (selector) return document.querySelector(selector);
    if (ref) return refs.get(ref) || null;
    return null;
  }

  function setValue(el, text) {
    if (el.isContentEditable) {
      el.focus();
      document.execCommand("selectAll", false, null);
      document.execCommand("insertText", false, text);
      el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text }));
      return;
    }
    el.focus();
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, text);
    else el.value = text;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function keyEvent(el, type, key) {
    const codeMap = { Enter: "Enter", Escape: "Escape", Tab: "Tab", " ": "Space", Backspace: "Backspace" };
    el.dispatchEvent(
      new KeyboardEvent(type, {
        key,
        code: codeMap[key] || key,
        bubbles: true,
        cancelable: true,
      })
    );
  }

  browser.runtime.onMessage.addListener((msg) => {
    try {
      switch (msg.type) {
        case "snapshot": {
          const out = buildSnapshot();
          let text = out.snapshot;
          if (msg.offset) text = text.slice(msg.offset);
          return Promise.resolve({ url: out.url, snapshot: text.slice(0, 30000), refsCount: out.refsCount });
        }
        case "click": {
          const el = resolve(msg.ref, msg.selector);
          if (!el) return Promise.resolve({ ok: false, error: "element not found" });
          el.scrollIntoView({ block: "center" });
          el.click();
          return Promise.resolve({ success: true, navigated: false });
        }
        case "type": {
          const el = resolve(msg.ref, msg.selector);
          if (!el) return Promise.resolve({ ok: false, error: "element not found" });
          setValue(el, msg.text || "");
          return Promise.resolve({ success: true });
        }
        case "fill_form": {
          let okCount = 0;
          for (const f of msg.fields || []) {
            const el = resolve(f.ref, f.selector);
            if (el) { setValue(el, f.text || ""); okCount++; }
          }
          if (msg.submit) {
            const s = resolve(msg.submit.ref, msg.submit.selector);
            if (s) s.click();
          }
          return Promise.resolve({ success: true, filled: okCount });
        }
        case "press_key": {
          const el = document.activeElement || document.body;
          keyEvent(el, "keydown", msg.key);
          keyEvent(el, "keypress", msg.key);
          keyEvent(el, "keyup", msg.key);
          if (msg.key === "Enter" && el.form) {
            // Let native form behaviour happen if unhandled.
            try { el.form.requestSubmit(); } catch (e) {}
          }
          return Promise.resolve({ success: true });
        }
        case "scroll": {
          const amt = msg.amount || 500;
          window.scrollBy(0, msg.direction === "up" ? -amt : amt);
          return Promise.resolve({ success: true });
        }
        case "get_text": {
          return Promise.resolve({
            success: true,
            url: location.href,
            title: document.title,
            text: (document.body.innerText || "").slice(0, 8000),
          });
        }
        case "get_links": {
          let scopeEl = document;
          if (msg.scope) scopeEl = document.querySelector(msg.scope) || document;
          const links = [...scopeEl.querySelectorAll("a[href]")]
            .map((a) => ({ text: (a.innerText || "").trim().replace(/\s+/g, " ").slice(0, 120), url: a.href }))
            .filter((l) => !msg.extension || l.url.toLowerCase().includes("." + msg.extension));
          return Promise.resolve({ links: links.slice(0, 300), count: links.length });
        }
        default:
          return Promise.resolve({ ok: false, error: "unknown content message: " + msg.type });
      }
    } catch (e) {
      return Promise.resolve({ ok: false, error: String((e && e.message) || e) });
    }
  });
})();
