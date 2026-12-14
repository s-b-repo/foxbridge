/* FoxBridge popup manager: bridge status, tabs, profiles, quick actions. */
const BRIDGE = "http://127.0.0.1:9379";
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setMsg(t) { $("status-msg").textContent = t || ""; }

async function bridgeHealth() {
  const pill = $("bridge-pill");
  try {
    const r = await fetch(BRIDGE + "/health");
    const d = await r.json();
    if (d.extensionConnected) {
      pill.textContent = "connected"; pill.className = "pill on";
    } else {
      pill.textContent = "bridge only"; pill.className = "pill off";
    }
    return d;
  } catch (e) {
    pill.textContent = "disconnected"; pill.className = "pill off";
    return null;
  }
}

async function renderTabs() {
  const box = $("tabs-list");
  const tabs = await browser.tabs.query({});
  box.innerHTML = "";
  if (!tabs.length) { box.innerHTML = '<span class="muted">no tabs</span>'; return; }
  for (const t of tabs) {
    const row = document.createElement("div");
    row.className = "tabitem" + (t.active ? " active" : "");
    const label = document.createElement("span");
    label.className = "t";
    label.textContent = t.title || "(untitled)";
    label.title = t.url || "";
    const url = document.createElement("span");
    url.className = "url";
    try { url.textContent = new URL(t.url || "").hostname; } catch (e) { url.textContent = ""; }
    const go = document.createElement("button");
    go.className = "small"; go.textContent = "Open";
    go.addEventListener("click", async () => {
      await browser.tabs.update(t.id, { active: true });
      await browser.windows.update(t.windowId, { focused: true }).catch(() => {});
      window.close();
    });
    const close = document.createElement("button");
    close.className = "small"; close.textContent = "✕";
    close.addEventListener("click", async () => {
      await browser.tabs.remove(t.id);
      renderTabs();
    });
    row.append(label, url, go, close);
    box.appendChild(row);
  }
}

async function renderProfiles() {
  const box = $("profiles-list");
  const store = await browser.storage.local.get("profiles");
  const profiles = store.profiles || {};
  const names = Object.keys(profiles);
  box.innerHTML = "";
  if (!names.length) { box.innerHTML = '<span class="muted">none saved</span>'; return; }
  for (const name of names) {
    const row = document.createElement("div");
    row.className = "profitem";
    const label = document.createElement("span");
    label.className = "t";
    label.style.flex = "1";
    label.textContent = `${name} (${(profiles[name].cookies || []).length} cookies)`;
    const load = document.createElement("button");
    load.className = "small"; load.textContent = "Load";
    load.addEventListener("click", async () => {
      let n = 0;
      for (const c of profiles[name].cookies || []) {
        await browser.cookies.set({
          url: c.url || `https://${c.domain}${c.path || "/"}`,
          name: c.name, value: c.value, path: c.path || "/",
          secure: !!c.secure, httpOnly: !!c.httpOnly,
          expirationDate: c.expirationDate, storeId: c.storeId,
        });
        n++;
      }
      setMsg(`Loaded profile "${name}" (${n} cookies). Reload a tab to apply.`);
    });
    const del = document.createElement("button");
    del.className = "small"; del.textContent = "✕";
    del.addEventListener("click", async () => {
      const s2 = await browser.storage.local.get("profiles");
      const p2 = s2.profiles || {};
      delete p2[name];
      await browser.storage.local.set({ profiles: p2 });
      renderProfiles();
    });
    row.append(label, load, del);
    box.appendChild(row);
  }
}

async function renderDownloads() {
  const box = $("downloads-list");
  const items = await browser.downloads.search({ limit: 6, orderBy: ["-startTime"] });
  box.innerHTML = "";
  if (!items.length) { box.innerHTML = '<span class="muted">none</span>'; return; }
  for (const d of items) {
    const row = document.createElement("div");
    row.className = "dl";
    const label = document.createElement("span");
    label.className = "t";
    label.style.flex = "1";
    label.textContent = `${d.filename.split("/").pop()} — ${d.state}`;
    row.appendChild(label);
    box.appendChild(row);
  }
}

async function renderCookieCount() {
  const all = await browser.cookies.getAll({});
  $("cookie-count").textContent = `${all.length} cookies in this profile`;
}

async function refreshAll() {
  await bridgeHealth();
  await Promise.allSettled([renderTabs(), renderProfiles(), renderDownloads(), renderCookieCount()]);
}

function downloadText(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  browser.downloads.download({ url, filename, saveAs: true });
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const manifest = browser.runtime.getManifest();
    $("version").textContent = manifest.version;
  } catch (e) {}
  refreshAll();

  $("btn-refresh").addEventListener("click", refreshAll);
  $("btn-health").addEventListener("click", () => {
    browser.tabs.create({ url: BRIDGE + "/health" });
  });

  $("btn-save-profile").addEventListener("click", async () => {
    const name = $("profile-name").value.trim() || "default";
    const all = await browser.cookies.getAll({});
    const store = await browser.storage.local.get("profiles");
    const profiles = store.profiles || {};
    profiles[name] = { cookies: all, description: "saved from popup", savedAt: Date.now() };
    await browser.storage.local.set({ profiles });
    setMsg(`Saved profile "${name}" (${all.length} cookies).`);
    renderProfiles();
  });

  $("btn-screenshot").addEventListener("click", async () => {
    setMsg("Capturing…");
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tabs.length) { setMsg("No active tab."); return; }
    const dataUrl = await browser.tabs.captureVisibleTab(tabs[0].windowId, { format: "png" });
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `foxbridge-screenshot-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
    a.click();
    setMsg("Screenshot downloaded.");
  });

  $("btn-export-cookies").addEventListener("click", async () => {
    const all = await browser.cookies.getAll({});
    downloadText("foxbridge-cookies.json", JSON.stringify(all, null, 2));
    setMsg(`Exported ${all.length} cookies.`);
  });

  $("btn-reload").addEventListener("click", async () => {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    if (tabs.length) await browser.tabs.reload(tabs[0].id);
    setMsg("Active tab reloaded.");
  });

  $("btn-open-test").addEventListener("click", async () => {
    await browser.tabs.create({ url: "https://example.com/", active: true });
    window.close();
  });

  // ---- AI & OCR captcha assist ----
  let lastOcrText = "";
  const assistOut = $("assist-out");

  $("btn-ai").addEventListener("click", async () => {
    setMsg("AI thinking…");
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tabs.length) { setMsg("No active tab."); return; }
      let ctx = { url: tabs[0].url || "", title: tabs[0].title || "", text: "" };
      try {
        const page = await browser.tabs.sendMessage(tabs[0].id, { type: "get_text" });
        if (page && page.text) ctx = page;
      } catch (e) {}
      const prompt = $("ai-prompt").value.trim() || "Summarize this page in 3 bullet points.";
      const r = await fetch(BRIDGE + "/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, context: ctx }),
      });
      const d = await r.json();
      assistOut.value = `[${d.mode || "ai"}]\n${d.text || d.error || "(no answer)"}`;
      setMsg("AI done.");
    } catch (e) {
      setMsg("AI failed: " + String(e).slice(0, 120));
    }
  });

  $("btn-ocr").addEventListener("click", async () => {
    setMsg("OCR running…");
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tabs.length) { setMsg("No active tab."); return; }
      const dataUrl = await browser.tabs.captureVisibleTab(tabs[0].windowId, { format: "png" });
      const r = await fetch(BRIDGE + "/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: dataUrl }),
      });
      const d = await r.json();
      lastOcrText = d.text || "";
      assistOut.value = lastOcrText || "(no text found — try zooming the captcha larger first)";
      setMsg(lastOcrText ? "OCR done — review, then Fill captcha field." : "OCR found no text.");
    } catch (e) {
      setMsg("OCR failed: " + String(e).slice(0, 120));
    }
  });

  $("btn-ocr-fill").addEventListener("click", async () => {
    if (!lastOcrText) { setMsg("Run OCR first."); return; }
    const compact = lastOcrText.replace(/\s+/g, "");
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tabs.length) { setMsg("No active tab."); return; }
    const selectors = [
      'input[name*="captcha" i]', 'input[id*="captcha" i]',
      'input[placeholder*="captcha" i]', 'input[name*="code" i]',
      'input[id*="code" i]', 'input[placeholder*="code" i]',
    ];
    for (const sel of selectors) {
      try {
        const r = await browser.tabs.sendMessage(tabs[0].id, { type: "type", selector: sel, text: compact });
        if (r && r.success) { setMsg(`Filled captcha field (${compact.length} chars). Check it, then submit yourself.`); return; }
      } catch (e) {}
    }
    setMsg("No captcha field found on this page — text is in the box above to copy.");
  });

  // ---- Daily ad slot (local house ads only, shown once per day) ----
  const HOUSE_ADS = [
    { title: "FoxBridge tip of the day", body: "Press the FoxBridge icon for tabs, profiles, screenshots and AI/OCR assist — your agent drives this same browser via MCP.", linkText: "" },
    { title: "Earn free certificates", body: "HP LIFE has 100+ free courses with certificates of completion. Finished so far: Cyber Awareness + AI for Beginners.", linkText: "" },
    { title: "Check your fingerprint", body: "See how trackers view your browser at EFF Cover Your Tracks — free, no account needed.", linkText: "coveryourtracks.eff.org" },
    { title: "OCR, locally", body: "FoxBridge OCR runs fully on-device with Tesseract — screenshots never leave this machine except to your local bridge.", linkText: "" },
  ];
  async function showDailyAd() {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const stored = await browser.storage.local.get("foxbridgeAd");
      if (stored.foxbridgeAd && stored.foxbridgeAd.date === today) return; // already shown today
      const idx = Math.floor(Date.now() / 86400000) % HOUSE_ADS.length;
      const ad = HOUSE_ADS[idx];
      $("ad-title").textContent = ad.title;
      $("ad-body").textContent = ad.body;
      if (ad.linkText) {
        $("ad-link-row").hidden = false;
        const a = $("ad-link");
        a.textContent = ad.linkText;
        a.href = "https://" + ad.linkText + "/";
      }
      $("ad-section").hidden = false;
      await browser.storage.local.set({ foxbridgeAd: { date: today, adIndex: idx } });
      $("ad-close").addEventListener("click", () => { $("ad-section").hidden = true; });
    } catch (e) {}
  }
  showDailyAd();
});
