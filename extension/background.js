/* FoxBridge background: long-polls the local bridge (127.0.0.1:9379)
   and executes agent commands against the REAL Firefox profile. */
const BRIDGE = "http://127.0.0.1:9379";
let sessionId = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function register() {
  const r = await fetch(BRIDGE + "/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client: "foxbridge-extension" }),
  });
  const d = await r.json();
  sessionId = d.sessionId;
}

async function postResult(id, payload) {
  await fetch(BRIDGE + "/result", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(Object.assign({ sessionId, id }, payload)),
  });
}

async function content(tabId, msg) {
  return browser.tabs.sendMessage(tabId, msg);
}

function serializable(v) {
  try {
    return JSON.parse(JSON.stringify(v));
  } catch (e) {
    return String(v);
  }
}

async function handle(cmd) {
  const { action, params } = cmd;
  const tabId = cmd.tabId != null ? Number(cmd.tabId) : null;
  const p = params || {};
  try {
    switch (action) {
      case "list_tabs": {
        const tabs = await browser.tabs.query({});
        return {
          tabs: tabs.map((t) => ({
            tabId: t.id,
            url: (t.url || "").split("?")[0],
            title: t.title || "",
            active: !!t.active,
            windowId: t.windowId,
          })),
        };
      }
      case "create_tab": {
        const t = await browser.tabs.create({
          url: p.url || "about:blank",
          active: p.active !== false,
        });
        return { tabId: t.id, url: t.url || p.url || "" };
      }
      case "close_tab": {
        await browser.tabs.remove(tabId);
        return { success: true };
      }
      case "activate_tab": {
        await browser.tabs.update(tabId, { active: true });
        return { success: true };
      }
      case "open_popup": {
        await browser.browserAction.openPopup();
        return { success: true };
      }
      case "navigate": {
        await browser.tabs.update(tabId, { url: p.url });
        return { success: true, url: p.url };
      }
      case "reload": {
        await browser.tabs.reload(tabId);
        return { success: true };
      }
      case "snapshot":
        return await content(tabId, { type: "snapshot", offset: p.offset || 0 });
      case "click":
        return await content(tabId, { type: "click", ref: p.ref, selector: p.selector });
      case "type_text":
        return await content(tabId, { type: "type", ref: p.ref, selector: p.selector, text: p.text });
      case "fill_form":
        return await content(tabId, { type: "fill_form", fields: p.fields, submit: p.submit });
      case "press_key":
        return await content(tabId, { type: "press_key", key: p.key });
      case "scroll":
        return await content(tabId, { type: "scroll", direction: p.direction, amount: p.amount });
      case "get_links":
        return await content(tabId, { type: "get_links", scope: p.scope, extension: p.extension });
      case "evaluate_js": {
        // Page main-world evaluation (MV2 tabs.executeScript).
        const res = await browser.tabs.executeScript(tabId, { code: p.expression });
        return { ok: true, result: serializable(res && res[0]), resultType: typeof (res && res[0]) };
      }
      case "screenshot": {
        const tab = await browser.tabs.get(tabId);
        const dataUrl = await browser.tabs.captureVisibleTab(tab.windowId, { format: "png" });
        return { dataUrl };
      }
      case "cookies_export": {
        const all = await browser.cookies.getAll(p.url ? { url: p.url } : {});
        return { cookies: all, json: JSON.stringify(all) };
      }
      case "cookies_import": {
        const arr = typeof p.cookies === "string" ? JSON.parse(p.cookies) : p.cookies;
        let n = 0;
        for (const c of arr || []) {
          const details = {
            url: c.url || `https://${c.domain}${c.path || "/"}`,
            name: c.name,
            value: c.value,
            path: c.path || "/",
            secure: !!c.secure,
            httpOnly: !!c.httpOnly,
            expirationDate: c.expirationDate,
            storeId: c.storeId,
          };
          await browser.cookies.set(details);
          n++;
        }
        return { imported: n };
      }
      case "save_profile": {
        const all = await browser.cookies.getAll({});
        const store = await browser.storage.local.get("profiles");
        const profiles = store.profiles || {};
        profiles[p.profileId] = { cookies: all, description: p.description || "", savedAt: Date.now() };
        await browser.storage.local.set({ profiles });
        return { profileId: p.profileId, cookieCount: all.length };
      }
      case "load_profile": {
        const store = await browser.storage.local.get("profiles");
        const prof = (store.profiles || {})[p.profileId];
        if (!prof) throw new Error("profile not found: " + p.profileId);
        let n = 0;
        for (const c of prof.cookies) {
          await browser.cookies.set({
            url: c.url || `https://${c.domain}${c.path || "/"}`,
            name: c.name, value: c.value, path: c.path || "/",
            secure: !!c.secure, httpOnly: !!c.httpOnly,
            expirationDate: c.expirationDate, storeId: c.storeId,
          });
          n++;
        }
        return { profileId: p.profileId, imported: n };
      }
      case "list_profiles": {
        const store = await browser.storage.local.get("profiles");
        const profiles = store.profiles || {};
        return {
          profiles: Object.keys(profiles).map((k) => ({
            profileId: k,
            cookieCount: (profiles[k].cookies || []).length,
            description: profiles[k].description || "",
            savedAt: profiles[k].savedAt || null,
          })),
        };
      }
      case "list_downloads": {
        const items = await browser.downloads.search({});
        return {
          downloads: items.slice(0, 50).map((d) => ({
            id: d.id, filename: d.filename, url: (d.url || "").split("?")[0],
            state: d.state, mimeType: d.mimeType, fileSize: d.fileSize,
          })),
        };
      }
      default:
        throw new Error("unknown action: " + action);
    }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

async function pollLoop() {
  while (true) {
    try {
      const r = await fetch(`${BRIDGE}/poll?session=${sessionId}&timeout=25`);
      const data = await r.json();
      if (data.command) {
        const result = await handle(data.command);
        await postResult(data.command.id, { result });
      }
    } catch (e) {
      console.warn("[foxbridge] poll error, re-registering:", String(e));
      await sleep(2000);
      try { await register(); } catch (_) { await sleep(3000); }
    }
  }
}

(async () => {
  while (true) {
    try { await register(); break; } catch (e) { await sleep(3000); }
  }
  pollLoop();
})();
