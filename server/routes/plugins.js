// 插件网关路由：免费公开 API + 外部软件侧 CLI 的统一出口（供群成员与网页端调用）。
// 密钥面：Cherry 网关密钥只从环境变量 CHERRY_API_KEY 读，不再读任何 .local 文件。
// 浏览器/CLI 路径全部来自环境变量或运行时探测，不含写死的本机绝对路径。
import { json } from "../http.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { resolveEdgeBin } from "../runtime.js";

export function register(router, app) {
  const store = app.store;
  const normQ = (s, max = 200) => String(s || "").trim().slice(0, max);

  async function gatewayFetch(url) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "GroupChatPlugin/1.0 (local)" } });
      if (!r.ok) throw new Error("上游 HTTP " + r.status);
      return await r.text();
    } finally { clearTimeout(t); }
  }

  router.get("/plugin/help", ({ res }) => {
    return json(res, 200, {
      ok: true, plugins: [
        { name: "pubmed", desc: "PubMed 文献检索（免费 eutils）", usage: "/plugin/pubmed?q=关键词&n=1-8" },
        { name: "arxiv", desc: "arXiv 论文检索", usage: "/plugin/arxiv?q=关键词&n=1-8" },
        { name: "wiki", desc: "中文百科词条速查", usage: "/plugin/wiki?q=词条" },
        { name: "fx", desc: "主流货币汇率（免费 open.er-api）", usage: "/plugin/fx?from=USD&to=CNY" },
        { name: "browse", desc: "打开网页读正文（本机浏览器，CDP 或 Puppeteer）", usage: "/plugin/browse?url=https://…&max=4000&engine=puppeteer" },
        { name: "screenshot", desc: "网页截图存共享资料区/截图/", usage: "/plugin/screenshot?url=https://…&engine=puppeteer&full=1" },
        { name: "act", desc: "Puppeteer 真交互：点击/输入/等待/截图（POST，最多 10 步）", usage: "POST /plugin/act {url, steps:[{action:'click',selector:'…'}]}" },
        { name: "pdf", desc: "网页存成 PDF（无头浏览器）", usage: "/plugin/pdf?url=https://…&landscape=1" },
        { name: "models", desc: "本地模型网关可用模型", usage: "/plugin/models?provider=deepseek" },
        { name: "ask", desc: "借本地模型网关跑任意模型对话", usage: "/plugin/ask?model=deepseek:deepseek-v4-flash&q=…" },
        { name: "mcp", desc: "本地网关的 MCP 服务器（方法有白名单）", usage: "/plugin/mcp?server=@fetch/fetch&method=tools/list" },
        { name: "kb", desc: "本地模型网关知识库检索", usage: "/plugin/kb?q=检索词&n=5" },
        { name: "kimi", desc: "外部软件侧群通道（CLI）：读群/成员/消息，机器人发言、通知群主", usage: "/plugin/kimi?action=messages&limit=10　|　POST /plugin/kimi {action:'send',content:'…'}" },
        { name: "mcode", desc: "连接器工具：清单与调用、素材取链、临时上传", usage: "/plugin/mcode?action=tools　|　POST /plugin/mcode {action:'call',name:'connector__…',args:{}}" },
      ],
    });
  });

  router.get("/plugin/pubmed", ({ res, url }) => {
    return (async () => {
      const q = normQ(url.searchParams.get("q"));
      const n = Math.min(8, Math.max(1, Number(url.searchParams.get("n")) || 3));
      if (!q) return json(res, 400, { ok: false, error: "缺关键词 q" });
      try {
        const term = encodeURIComponent(q);
        const es = JSON.parse(await gatewayFetch(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=${n}&term=${term}`));
        const ids = (es && es.esearchresult && es.esearchresult.idlist) || [];
        let results = [];
        if (ids.length) {
          const su = await gatewayFetch(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(",")}`);
          const docs = (JSON.parse(su).result || {});
          results = ids.map(id => {
            const d = docs[id] || {};
            return {
              id: "PMID " + id,
              title: (d.title || "").replace(/\s+/g, " ").trim(),
              detail: `${d.fulljournalname || d.source || ""} · ${d.pubdate || ""}${(d.authors || []).length ? " · " + d.authors.slice(0, 3).map(a => a.name).join(", ") : ""}`,
            };
          });
        }
        return json(res, 200, { ok: true, plugin: "pubmed", query: q, count: results.length, results });
      } catch (e) {
        return json(res, 502, { ok: false, plugin: "pubmed", error: app.redact(String(e && e.message || e)) });
      }
    })();
  });

  router.get("/plugin/arxiv", ({ res, url }) => {
    return (async () => {
      const q = normQ(url.searchParams.get("q"));
      const n = Math.min(8, Math.max(1, Number(url.searchParams.get("n")) || 3));
      if (!q) return json(res, 400, { ok: false, error: "缺关键词 q" });
      try {
        const xml = await gatewayFetch(`https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(q)}&start=0&max_results=${n}`);
        const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, n).map(m => m[1]);
        const pick = (s, tag) => { const mm = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(s); return mm ? mm[1].trim() : ""; };
        const strip = s => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        const results = entries.map(e => ({
          id: pick(e, "id"),
          title: strip(pick(e, "title")).slice(0, 300),
          detail: (strip(pick(e, "summary")) || "").slice(0, 260),
        }));
        return json(res, 200, { ok: true, plugin: "arxiv", query: q, count: results.length, results });
      } catch (e) {
        return json(res, 502, { ok: false, plugin: "arxiv", error: app.redact(String(e && e.message || e)) });
      }
    })();
  });

  router.get("/plugin/wiki", ({ res, url }) => {
    return (async () => {
      const q = normQ(url.searchParams.get("q"));
      if (!q) return json(res, 400, { ok: false, error: "缺关键词 q" });
      try {
        const api = `https://baike.baidu.com/api/openapi/BaikeLemmaCardApi?scope=103&format=json&appid=379020&bk_key=${encodeURIComponent(q)}`;
        const j = JSON.parse(await gatewayFetch(api));
        const title = j && j.title;
        if (!title || j.errno !== undefined && j.errno !== 0) {
          return json(res, 200, { ok: true, plugin: "wiki", query: q, count: 0, results: [], note: "百科没有这个词条" });
        }
        const clean = s => String(s || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 300);
        const cards = Array.isArray(j.card) ? j.card.slice(0, 4).map(c => `${c.name}：${clean((Array.isArray(c.value) ? c.value : [c.value])[0])}`).filter(x => x.length > 4) : [];
        const detail = [clean(j.desc), ...cards].filter(Boolean).join(" | ").slice(0, 800);
        return json(res, 200, {
          ok: true, plugin: "wiki", query: q, count: 1,
          results: [{ id: "百科:" + title, title, detail: detail || "（无摘要）", link: `https://baike.baidu.com/item/${encodeURIComponent(title)}` }],
          note: "来源：百科 openapi（维基在部分网络不可达）",
        });
      } catch (e) {
        return json(res, 502, { ok: false, plugin: "wiki", error: app.redact(String(e && e.message || e)) });
      }
    })();
  });

  router.get("/plugin/fx", ({ res, url }) => {
    return (async () => {
      const from = normQ(url.searchParams.get("from") || "USD", 8).toUpperCase();
      const to = normQ(url.searchParams.get("to") || "CNY", 8).toUpperCase();
      if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) return json(res, 400, { ok: false, error: "货币代码须为 3 位大写字母（如 USD/CNY/EUR）" });
      try {
        const j = JSON.parse(await gatewayFetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`));
        if (j.result !== "success") throw new Error("上游未返回成功: " + (j["error-type"] || "?"));
        const rates = j.rates || {};
        if (!(to in rates)) return json(res, 404, { ok: false, error: `没有 ${to} 的汇率` });
        const rate = Number(rates[to]);
        const at = (j.time_last_update_utc || "").toString();
        return json(res, 200, {
          ok: true, plugin: "fx", pair: `${from}/${to}`, rate,
          desc: `1 ${from} = ${rate.toFixed(4)} ${to}（反向 ${(1 / rate).toFixed(4)}）`,
          note: "来源 open.er-api.com（免费）· 更新 " + at,
          results: [{ id: `${from}/${to}`, title: `${from} → ${to}`, detail: `1 ${from} = ${rate.toFixed(4)} ${to}` }],
        });
      } catch (e) {
        return json(res, 502, { ok: false, plugin: "fx", error: app.redact(String(e && e.message || e)) });
      }
    })();
  });

  // ===== 浏览器：CDP + Puppeteer =====
  const CDP_CANDIDATES = () => [process.env.CDP_HTTP, store.settings.browserCdp, "http://127.0.0.1:9223", "http://127.0.0.1:9222"].filter(Boolean);
  const BROWSE_TIMEOUT_MS = 35000;
  let browseBusy = 0;
  let cdpPicked = null, cdpPickedAt = 0;

  async function pickCdp() {
    if (cdpPicked && Date.now() - cdpPickedAt < 60000) return cdpPicked;
    for (const base of CDP_CANDIDATES()) {
      try {
        const v = await (await fetch(base + "/json/version", { signal: AbortSignal.timeout(1200) })).json();
        if (v && v.webSocketDebuggerUrl) { cdpPicked = base; cdpPickedAt = Date.now(); return base; }
      } catch { /* 试下一个 */ }
    }
    throw new Error("没有可用的浏览器调试口（9223 专属 / 9222 共用都连不上）");
  }

  async function withCdp(fn) {
    const base = await pickCdp();
    const ver = await (await fetch(`${base}/json/version`, { signal: AbortSignal.timeout(3000) })).json();
    const ws = new WebSocket(ver.webSocketDebuggerUrl);
    let seq = 0;
    const pending = new Map();
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
      setTimeout(() => {
        if (pending.has(id)) { pending.delete(id); reject(new Error("CDP 超时 " + method)); }
      }, BROWSE_TIMEOUT_MS);
    });
    ws.addEventListener("message", ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      }
    });
    await new Promise((res, rej) => {
      ws.addEventListener("open", res);
      ws.addEventListener("error", () => rej(new Error("无法连接 CDP（浏览器没开？）")));
    });
    try { return await fn(send, ver); } finally { try { ws.close(); } catch { /* ignore */ } }
  }

  async function cdpVisit(url, opts = {}) {
    if (!/^https?:\/\//i.test(url)) throw new Error("只允许 http/https 网址");
    return withCdp(async (send) => {
      const created = await send("Target.createTarget", { url: "about:blank" });
      const targetId = created.targetId;
      try {
        const attached = await send("Target.attachToTarget", { targetId, flatten: true });
        const sid = attached.sessionId;
        await send("Page.enable", {}, sid);
        await send("Page.navigate", { url }, sid);
        for (let i = 0; i < 40; i++) {
          await new Promise(r => setTimeout(r, 500));
          try {
            const r = await send("Runtime.evaluate", { expression: "document.readyState", returnByValue: true }, sid);
            if (r.result && r.result.value === "complete") break;
          } catch { /* 导航中 */ }
        }
        const expr = opts.screenshot
          ? "JSON.stringify({title:document.title,url:location.href})"
          : "JSON.stringify({title:document.title,url:location.href,text:(document.body?document.body.innerText:'').slice(0," + (opts.maxText || 4000) + "),html:(document.documentElement?document.documentElement.outerHTML.length:0)})";
        const info = await send("Runtime.evaluate", { expression: expr, returnByValue: true }, sid);
        const data = JSON.parse(info.result.value || "{}");
        if (opts.screenshot) {
          const shot = await send("Page.captureScreenshot", { format: "png" }, sid);
          data.pngBase64 = shot.data;
        }
        return data;
      } finally {
        try { await send("Target.closeTarget", { targetId }); } catch { /* ignore */ }
      }
    });
  }

  // ===== Puppeteer 客户端 =====
  let pupMod = null;
  async function getPuppeteer() {
    if (!pupMod) pupMod = await import("puppeteer-core");
    return pupMod.default || pupMod;
  }
  async function withPuppeteer(fn, opts = {}) {
    const puppeteer = await getPuppeteer();
    let browser = null, own = false;
    try {
      if (!opts.forceOwn) {
        try {
          browser = await puppeteer.connect({ browserURL: await pickCdp(), defaultViewport: null });
        } catch { browser = null; }
      }
      if (!browser) {
        const bin = resolveEdgeBin(app);
        if (!bin) throw new Error("没找到可用浏览器可执行文件");
        browser = await puppeteer.launch({
          executablePath: bin, headless: "new",
          args: ["--no-first-run", "--no-default-browser-check", "--disable-gpu"],
        });
        own = true;
      }
      return await fn(browser, own);
    } finally {
      if (browser) { try { own ? await browser.close() : await browser.disconnect(); } catch { /* ignore */ } }
    }
  }
  async function puppeteerVisit(url, o = {}) {
    if (!/^https?:\/\//i.test(url)) throw new Error("只允许 http/https 网址");
    return withPuppeteer(async (browser) => {
      const page = await browser.newPage();
      try {
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
        try { await page.waitForNetworkIdle({ idleTime: 800, timeout: 8000 }); } catch { /* 有些页面一直有连接 */ }
        const title = await page.title();
        const text = await page.evaluate(() => (document.body ? document.body.innerText : ""));
        const out = { title, url: page.url(), chars: text.length, text: text.slice(0, o.maxText || 4000) };
        if (o.screenshot) out.pngBase64 = await page.screenshot({ fullPage: !!o.fullPage, encoding: "base64" });
        if (o.pdf) out.pdfBuffer = await page.pdf({ format: "A4", printBackground: true, landscape: !!o.landscape });
        return out;
      } finally { try { await page.close(); } catch { /* ignore */ } }
    }, { forceOwn: !!o.pdf });
  }
  function saveShot(b64, prefix) {
    const dir = join(app.config.paths.notesDir, "截图");
    mkdirSync(dir, { recursive: true });
    const name = `${prefix}-${Date.now()}.png`;
    writeFileSync(join(dir, name), Buffer.from(b64 || "", "base64"));
    return { file: `共享资料区\\截图\\${name}`, bytes: statSync(join(dir, name)).size };
  }

  router.get("/plugin/browse", ({ res, url }) => {
    return (async () => {
      const target = normQ(url.searchParams.get("url"), 500);
      if (!target) return json(res, 400, { ok: false, error: "缺 url 参数" });
      if (browseBusy >= 2) return json(res, 429, { ok: false, error: "浏览器正忙（同时最多 2 个）" });
      browseBusy++;
      try {
        const maxText = Math.min(8000, Number(url.searchParams.get("max")) || 4000);
        const engine = (url.searchParams.get("engine") || "").toLowerCase();
        const d = engine === "puppeteer"
          ? await puppeteerVisit(target, { maxText })
          : await cdpVisit(target, { maxText });
        return json(res, 200, { ok: true, plugin: "browse", engine: engine || "cdp", title: d.title, url: d.url, chars: (d.text || "").length, htmlChars: d.html || 0, text: d.text });
      } catch (e) {
        return json(res, 502, { ok: false, plugin: "browse", error: app.redact(String(e && e.message || e)) });
      } finally { browseBusy--; }
    })();
  });

  router.get("/plugin/screenshot", ({ res, url }) => {
    return (async () => {
      const target = normQ(url.searchParams.get("url"), 500);
      if (!target) return json(res, 400, { ok: false, error: "缺 url 参数" });
      if (browseBusy >= 2) return json(res, 429, { ok: false, error: "浏览器正忙（同时最多 2 个）" });
      browseBusy++;
      try {
        const engine = (url.searchParams.get("engine") || "").toLowerCase();
        const fullPage = url.searchParams.get("full") === "1";
        if (engine === "puppeteer") {
          const d = await puppeteerVisit(target, { screenshot: true, fullPage });
          const saved = saveShot(d.pngBase64, "浏览器截图");
          return json(res, 200, { ok: true, plugin: "screenshot", engine: "puppeteer", title: d.title, url: d.url, ...saved });
        }
        const d = await cdpVisit(target, { screenshot: true });
        const dir = join(app.config.paths.notesDir, "截图");
        mkdirSync(dir, { recursive: true });
        const name = `浏览截图-${Date.now()}.png`;
        const file = join(dir, name);
        writeFileSync(file, Buffer.from(d.pngBase64 || "", "base64"));
        return json(res, 200, { ok: true, plugin: "screenshot", title: d.title, url: d.url, file: `共享资料区\\截图\\${name}`, bytes: statSync(file).size });
      } catch (e) {
        return json(res, 502, { ok: false, plugin: "screenshot", error: app.redact(String(e && e.message || e)) });
      } finally { browseBusy--; }
    })();
  });

  // —— 浏览器交互：/plugin/act（POST，有限动作白名单）——
  router.post("/plugin/act", ({ req, res }) => {
    return app.readBody(req, async body => {
      if (!body) return json(res, 400, { ok: false, error: "请求格式错误" });
      const target = String(body.url || "");
      const steps = Array.isArray(body.steps) ? body.steps.slice(0, 10) : [];
      if (!/^https?:\/\//i.test(target)) return json(res, 400, { ok: false, error: "url 必须是 http/https" });
      if (!steps.length) return json(res, 400, { ok: false, error: "steps 不能为空（最多 10 步）" });
      if (browseBusy >= 2) return json(res, 429, { ok: false, error: "浏览器正忙（同时最多 2 个）" });
      browseBusy++;
      try {
        const result = await withPuppeteer(async (browser) => {
          const page = await browser.newPage();
          const log = [], shots = [];
          try {
            await page.goto(target, { waitUntil: "domcontentloaded", timeout: 30000 });
            for (const st of steps) {
              const action = String(st.action || "");
              if (action === "click") {
                await page.waitForSelector(st.selector, { timeout: 10000 });
                await page.click(st.selector);
                log.push(`click ${st.selector} ✓`);
              } else if (action === "type") {
                await page.waitForSelector(st.selector, { timeout: 10000 });
                await page.type(st.selector, String(st.text || ""), { delay: 20 });
                if (st.enter) await page.keyboard.press("Enter");
                log.push(`type ${st.selector} = ${String(st.text || "").slice(0, 40)} ✓`);
              } else if (action === "press") {
                await page.keyboard.press(String(st.key || "Enter"));
                log.push(`press ${st.key} ✓`);
              } else if (action === "wait") {
                const ms = Math.min(10000, Math.max(0, Number(st.ms) || 1000));
                await new Promise(r => setTimeout(r, ms));
                log.push(`wait ${ms}ms ✓`);
              } else if (action === "waitFor") {
                await page.waitForSelector(st.selector, { timeout: Math.min(30000, Number(st.timeout) || 15000) });
                log.push(`waitFor ${st.selector} ✓`);
              } else if (action === "goto") {
                await page.goto(String(st.url), { waitUntil: "domcontentloaded", timeout: 30000 });
                log.push(`goto ${st.url} ✓`);
              } else if (action === "screenshot") {
                const b64 = await page.screenshot({ fullPage: !!st.fullPage, encoding: "base64" });
                shots.push(saveShot(b64, "act"));
                log.push("screenshot ✓");
              } else {
                log.push(`跳过未知动作 ${action}`);
              }
            }
            const text = await page.evaluate(() => (document.body ? document.body.innerText : ""));
            return { title: await page.title(), url: page.url(), log, shots, text: text.slice(0, 3000) };
          } finally { try { await page.close(); } catch { /* ignore */ } }
        });
        return json(res, 200, { ok: true, plugin: "act", ...result });
      } catch (e) {
        return json(res, 502, { ok: false, plugin: "act", error: app.redact(String(e && e.message || e)) });
      } finally { browseBusy--; }
    });
  });

  // —— 网页存 PDF ——
  router.get("/plugin/pdf", ({ res, url }) => {
    return (async () => {
      const target = normQ(url.searchParams.get("url"), 500);
      if (!target) return json(res, 400, { ok: false, error: "缺 url 参数" });
      if (browseBusy >= 2) return json(res, 429, { ok: false, error: "浏览器正忙（同时最多 2 个）" });
      browseBusy++;
      try {
        const d = await puppeteerVisit(target, { pdf: true, landscape: url.searchParams.get("landscape") === "1" });
        const dir = join(app.config.paths.notesDir, "导出");
        mkdirSync(dir, { recursive: true });
        const name = `网页PDF-${Date.now()}.pdf`;
        writeFileSync(join(dir, name), d.pdfBuffer);
        return json(res, 200, { ok: true, plugin: "pdf", title: d.title, url: d.url, file: `共享资料区\\导出\\${name}`, bytes: statSync(join(dir, name)).size });
      } catch (e) {
        return json(res, 502, { ok: false, plugin: "pdf", error: app.redact(String(e && e.message || e)) });
      } finally { browseBusy--; }
    })();
  });

  // ===== 本地模型网关 =====
  const CHERRY_DEFAULT = "http://127.0.0.1:23333";
  function cherryBase() { return String(store.settings.cherryBase || CHERRY_DEFAULT).replace(/\/+$/, ""); }
  // 密钥只从环境变量读，不读任何 .local 文件
  function cherryKey() { return String(process.env.CHERRY_API_KEY || "").trim(); }
  async function cherryCall(path, { method = "GET", body = null, timeoutMs = 60000, accept = "application/json", rawText = false } = {}) {
    const key = cherryKey();
    if (!key) throw new Error("没找到本地网关密钥（环境变量 CHERRY_API_KEY）");
    const headers = { Authorization: "Bearer " + key, Accept: accept };
    if (body !== null) headers["Content-Type"] = "application/json";
    const r = await fetch(cherryBase() + path, {
      method, headers, body: body === null ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`本地网关 ${r.status}: ${text.slice(0, 200)}`);
    if (rawText) return text;
    try { return JSON.parse(text); } catch { return { raw: text.slice(0, 20000) }; }
  }
  // MCP Proxy 返回 SSE（event: message / data: {...}），这里剥出 JSON
  function parseSse(text) {
    const out = [];
    for (const line of String(text).split(/\r?\n/)) {
      const t = line.trim();
      if (t.startsWith("data:")) { try { out.push(JSON.parse(t.slice(5).trim())); } catch { /* 跳过 */ } }
    }
    if (out.length) return out.length === 1 ? out[0] : out;
    try { return JSON.parse(text); } catch { return { raw: String(text).slice(0, 4000) }; }
  }

  router.get("/plugin/models", ({ res, url }) => {
    return (async () => {
      try {
        const d = await cherryCall("/v1/models");
        const list = (d.data || []).map(m => m.id);
        const filter = normQ(url.searchParams.get("provider"), 40);
        const models = filter ? list.filter(x => x.startsWith(filter + ":") || x.includes(filter)) : list;
        return json(res, 200, { ok: true, plugin: "models", gateway: cherryBase(), count: models.length, total: list.length, models: models.slice(0, 200) });
      } catch (e) { return json(res, 502, { ok: false, plugin: "models", error: app.redact(String(e && e.message || e)) }); }
    })();
  });

  router.get("/plugin/ask", ({ res, url }) => {
    const run = async payload => {
      const model = String(payload.model || "deepseek:deepseek-v4-flash");
      const q = String(payload.q || payload.text || "");
      if (!q.trim()) return json(res, 400, { ok: false, error: "缺 q（要问的话）" });
      try {
        const d = await cherryCall("/v1/chat/completions", {
          method: "POST",
          body: {
            model,
            messages: Array.isArray(payload.messages) ? payload.messages : [{ role: "user", content: q }],
            stream: false,
          },
          timeoutMs: Math.min(180000, Number(payload.timeoutMs) || 90000),
        });
        const choice = (d.choices || [])[0] || {};
        return json(res, 200, {
          ok: true, plugin: "ask", model: d.model || model,
          content: (choice.message && choice.message.content) || "",
          finishReason: choice.finish_reason || null, usage: d.usage || null,
        });
      } catch (e) { return json(res, 502, { ok: false, plugin: "ask", error: app.redact(String(e && e.message || e)) }); }
    };
    return run({ model: url.searchParams.get("model"), q: url.searchParams.get("q"), timeoutMs: url.searchParams.get("timeoutMs") });
  });

  router.post("/plugin/ask", ({ req, res }) => {
    const run = async payload => {
      const model = String(payload.model || "deepseek:deepseek-v4-flash");
      const q = String(payload.q || payload.text || "");
      if (!q.trim()) return json(res, 400, { ok: false, error: "缺 q（要问的话）" });
      try {
        const d = await cherryCall("/v1/chat/completions", {
          method: "POST",
          body: {
            model,
            messages: Array.isArray(payload.messages) ? payload.messages : [{ role: "user", content: q }],
            stream: false,
          },
          timeoutMs: Math.min(180000, Number(payload.timeoutMs) || 90000),
        });
        const choice = (d.choices || [])[0] || {};
        return json(res, 200, {
          ok: true, plugin: "ask", model: d.model || model,
          content: (choice.message && choice.message.content) || "",
          finishReason: choice.finish_reason || null, usage: d.usage || null,
        });
      } catch (e) { return json(res, 502, { ok: false, plugin: "ask", error: app.redact(String(e && e.message || e)) }); }
    };
    return app.readBody(req, body => body ? run(body) : json(res, 400, { ok: false, error: "请求格式错误" }));
  });

  const mcpRun = async (payload, res) => {
    try {
      const want = String(payload.server || "").trim();
      const servers = (await cherryCall("/v1/mcps/")).servers || [];
      if (!want) {
        return json(res, 200, { ok: true, plugin: "mcp", count: servers.length, servers: servers.map(s => ({ id: s.id, name: s.name, type: s.type })) });
      }
      const hit = servers.find(s => s.id === want || s.name === want || s.name.includes(want));
      if (!hit) return json(res, 404, { ok: false, plugin: "mcp", error: `没找到 MCP 服务器「${want}」`, servers: servers.map(s => s.name) });
      // method 白名单：避免把「能读写文件、能执行代码」的方法暴露出去
      const MCP_METHODS = new Set(["tools/list", "tools/call", "resources/list", "resources/read", "prompts/list", "prompts/get"]);
      const method = String(payload.method || "tools/list");
      if (!MCP_METHODS.has(method)) {
        return json(res, 403, { ok: false, plugin: "mcp", method, error: `方法不在白名单（只放 ${[...MCP_METHODS].join(", ")}）` });
      }
      const params = payload.params && typeof payload.params === "object" ? payload.params : {};
      const rpc = { jsonrpc: "2.0", id: Number(payload.id) || 1, method, params };
      if (method === "tools/call") console.log(`[MCP] ${hit.name} → ${String((params && params.name) || "?")}`);
      const d = await cherryCall(`/v1/mcps/${hit.id}/mcp`, {
        method: "POST", body: rpc, timeoutMs: Math.min(180000, Number(payload.timeoutMs) || 90000),
        accept: "application/json, text/event-stream", rawText: true,
      });
      const parsed = parseSse(d);
      const unwrapped = (parsed && typeof parsed === "object" && ("result" in parsed || "error" in parsed)) ? parsed : { result: parsed };
      return json(res, 200, {
        ok: !unwrapped.error, plugin: "mcp", server: hit.name, method, id: unwrapped.id ?? null,
        result: unwrapped.result ?? null, error: unwrapped.error ? JSON.stringify(unwrapped.error).slice(0, 300) : undefined,
      });
    } catch (e) { return json(res, 502, { ok: false, plugin: "mcp", error: app.redact(String(e && e.message || e)) }); }
  };

  router.get("/plugin/mcp", ({ res, url }) => {
    return mcpRun({
      server: url.searchParams.get("server"),
      method: url.searchParams.get("method"),
      params: url.searchParams.get("params") ? (() => { try { return JSON.parse(url.searchParams.get("params")); } catch { return {}; } })() : {},
    }, res);
  });
  router.post("/plugin/mcp", ({ req, res }) => {
    return app.readBody(req, body => body ? mcpRun(body, res) : json(res, 400, { ok: false, error: "请求格式错误" }));
  });

  router.get("/plugin/kb", ({ res, url }) => {
    return (async () => {
      const q = normQ(url.searchParams.get("q"), 1000);
      if (!q) return json(res, 400, { ok: false, error: "缺 q（检索词）" });
      try {
        const kbIds = url.searchParams.get("kb") ? String(url.searchParams.get("kb")).split(",").map(s => s.trim()).filter(Boolean) : undefined;
        const n = Math.min(20, Math.max(1, Number(url.searchParams.get("n")) || 5));
        const d = await cherryCall("/v1/knowledge-bases/search", { method: "POST", body: { query: q, ...(kbIds ? { knowledge_base_ids: kbIds } : {}), document_count: n } });
        return json(res, 200, { ok: true, plugin: "kb", query: q, ...d });
      } catch (e) { return json(res, 502, { ok: false, plugin: "kb", error: app.redact(String(e && e.message || e)) });
      }
    })();
  });

  // ===== 外部软件侧通道（各家桌面软件自带 CLI）=====
  function runCli(cmd, args, opt = {}) {
    return new Promise(done => {
      let p;
      try {
        p = spawn(cmd, args, {
          cwd: opt.cwd || app.config.groupDir,
          windowsHide: true,
          env: { ...process.env, HOME: process.env.HOME || app.config.homeDir, ...(opt.env || {}) },
        });
      } catch (e) { return done({ code: -1, out: "", err: String(e && e.message || e) }); }
      let out = "", err = "";
      const t = setTimeout(() => { try { p.kill(); } catch { /* 已退出 */ } }, Math.min(240000, Number(opt.timeoutMs) || 60000));
      p.stdout.on("data", d => { out += d; if (out.length > 500000) out = out.slice(-500000); });
      p.stderr.on("data", d => { err += d; if (err.length > 80000) err = err.slice(-80000); });
      p.on("error", e => { clearTimeout(t); done({ code: -1, out: out.trim(), err: String(e && e.message || e) }); });
      p.on("close", code => { clearTimeout(t); done({ code, out: out.trim(), err: err.trim() }); });
    });
  }
  const tryJson = (s) => { try { return JSON.parse(s); } catch { return null; } };
  const kimiField = (block, key) => {
    // 只能用 [ \t]* 收尾，用 \s* 会跨行把下一行吞进来
    const m = String(block).match(new RegExp("^" + key + ":[ \\t]*(.*)$", "m"));
    return m ? m[1].trim() : "";
  };
  function parseKimiMessages(text) {
    return String(text || "").split(/\n-{3,}\n/).map(block => {
      const id = kimiField(block, "ID");
      if (!id) return null;
      const ci = block.indexOf("Content:");
      return {
        id, sender: kimiField(block, "Sender"), status: kimiField(block, "Status"),
        hasThread: kimiField(block, "HasThread") === "true", time: kimiField(block, "CreateTime"),
        content: ci >= 0 ? block.slice(ci + 8).trim().replace(/\n-{3,}\s*$/, "").trim() : "",
      };
    }).filter(Boolean);
  }
  function parseKimiMembers(text) {
    return String(text || "").split(/\n-{3,}\n/).map(block => {
      const id = kimiField(block, "Short ID");
      if (!id) return null;
      return { shortId: id, name: kimiField(block, "Name"), type: kimiField(block, "Type"), online: kimiField(block, "Online") === "true" };
    }).filter(Boolean);
  }

  const kimiRun = async (payload, res) => {
    if (!app.config.kimiCli) {
      return json(res, 400, { ok: false, plugin: "kimi", error: "未配置 KIMI_IM_CLI（外部软件侧 CLI 路径）" });
    }
    const ch = (() => {
      try {
        const c = JSON.parse(readFileSync(join(app.config.groupDir, ".kimi通道.json"), "utf8"));
        if (c && c.chatId) return c;
      } catch { /* 未配置通道 */ }
      return { chatId: "", name: "" };
    })();
    const action = String(payload.action || (payload.content ? "send" : "group")).trim();
    const chatId = String(payload.chatId || payload.chat || ch.chatId || "").trim();
    if (["group", "members", "messages", "files", "send"].includes(action) && !chatId) {
      return json(res, 400, { ok: false, plugin: "kimi", error: "缺 chatId（默认值写在群目录的 .kimi通道.json）" });
    }
    let r;
    if (action === "me") r = await runCli(app.config.kimiCli, ["me"], { timeoutMs: 20000 });
    else if (action === "group") r = await runCli(app.config.kimiCli, ["get-group", chatId], { timeoutMs: 20000 });
    else if (action === "members") r = await runCli(app.config.kimiCli, ["list-members", chatId], { timeoutMs: 20000 });
    else if (action === "files") r = await runCli(app.config.kimiCli, ["list-files", chatId], { timeoutMs: 30000 });
    else if (action === "messages") {
      const args = ["list-messages", chatId, "-l", String(Math.min(100, Math.max(1, Number(payload.limit) || 20)))];
      if (payload.startId) args.push("--start-id", String(payload.startId));
      if (payload.direction) args.push("--direction", String(payload.direction));
      r = await runCli(app.config.kimiCli, args, { timeoutMs: 30000 });
    } else if (action === "notify") {
      const content = String(payload.content || payload.text || "").trim();
      if (!content) return json(res, 400, { ok: false, plugin: "kimi", error: "缺 content" });
      r = await runCli(app.config.kimiCli, ["notify-owner", "--content", content], { timeoutMs: 30000 });
    } else if (action === "send") {
      const content = String(payload.content || payload.text || "").trim();
      const files = [].concat(payload.file || payload.files || []).filter(Boolean).map(String);
      if (!content && !files.length) return json(res, 400, { ok: false, plugin: "kimi", error: "缺 content 或 file" });
      const args = ["send-message", chatId];
      if (content) args.push(content);
      for (const f of files) args.push("--file", f);
      r = await runCli(app.config.kimiCli, args, { timeoutMs: 60000 });
    } else {
      return json(res, 400, { ok: false, plugin: "kimi", error: `未知 action「${action}」（可用 me/group/members/messages/files/send/notify）` });
    }
    const ok = r.code === 0 && !/^error\b/i.test(r.out || "");
    const out = { ok, plugin: "kimi", action, chatId: chatId || null, exitCode: r.code, raw: (r.out || "").slice(0, 20000) };
    if (!ok) out.error = (r.err || r.out || "调用失败").slice(0, 600);
    if (ok && action === "messages") { out.messages = parseKimiMessages(r.out); out.count = out.messages.length; }
    if (ok && action === "members") { out.members = parseKimiMembers(r.out); out.count = out.members.length; }
    if (ok && action === "send") {
      out.messageId = (r.out.match(/[0-9a-f]{8}-[0-9a-f-]{20,}/i) || [])[0] || r.out.slice(0, 80);
      try {
        const bf = join(app.config.groupDir, ".kimi桥.json");
        let st = {};
        try { st = JSON.parse(readFileSync(bf, "utf8")); } catch { /* 首次 */ }
        st.botIds = [...new Set([...(st.botIds || []), out.messageId])].slice(-300);
        writeFileSync(bf, JSON.stringify(st, null, 2), "utf8");
      } catch (e) { console.log("[群桥] 记名册失败: " + (e && e.message || e)); }
    }
    return json(res, ok ? 200 : 502, out);
  };

  router.get("/plugin/kimi", ({ res, url }) => {
    const sp = url.searchParams;
    return kimiRun({
      action: sp.get("action"), chatId: sp.get("chatId") || sp.get("chat"),
      content: sp.get("content") || sp.get("q"), limit: sp.get("limit"),
      startId: sp.get("startId"), direction: sp.get("direction"),
    }, res);
  });
  router.post("/plugin/kimi", ({ req, res }) => {
    return app.readBody(req, body => body ? kimiRun(body, res) : json(res, 400, { ok: false, error: "请求格式错误" }));
  });

  const mcodeRun = async (payload, res) => {
    if (!app.config.mcodeCli) {
      return json(res, 400, { ok: false, plugin: "mcode", error: "未配置 MCODE_CLI（连接器 CLI 路径）" });
    }
    const action = String(payload.action || (payload.name ? "tool" : "tools")).trim();
    const env = { MCODE_CONFIG_DIR: app.config.mcodeConfigDir };
    const opt = {
      env,
      cwd: existsSync(app.config.mcodeConfigDir) ? app.config.mcodeConfigDir : app.config.groupDir,
      timeoutMs: Math.min(240000, Number(payload.timeoutMs) || 90000),
    };
    const base = [app.config.mcodeCli, "connector"];
    if (action === "tools") {
      const args = [...base, "tools"];
      if (payload.keyword) args.push("--keyword", String(payload.keyword));
      const r = await runCli(process.execPath, args, opt);
      const j = tryJson(r.out);
      const tools = (j && j.tools) || [];
      return json(res, r.code === 0 ? 200 : 502, {
        ok: r.code === 0, plugin: "mcode", action, count: tools.length,
        partial: j ? !!j.partial : undefined,
        tools: payload.full ? tools : tools.map(t => ({ name: t.tool_name, desc: String(t.description || "").slice(0, 140) })),
        error: r.code === 0 ? undefined : (r.err || r.out).slice(0, 600),
      });
    }
    let r, args;
    if (action === "tool") {
      const name = String(payload.name || payload.tool || "").trim();
      if (!name) return json(res, 400, { ok: false, plugin: "mcode", error: "缺 name（工具名）" });
      args = [...base, "tool", name];
    } else if (action === "call") {
      const name = String(payload.name || payload.tool || "").trim();
      if (!name) return json(res, 400, { ok: false, plugin: "mcode", error: "缺 name（工具名）" });
      const argsJson = typeof payload.args === "string" ? payload.args : JSON.stringify(payload.args || {});
      args = [...base, "call", name, "--args", argsJson];
      if (payload.raw) args.push("--raw");
    } else if (action === "asset") {
      const id = String(payload.nodeId || payload.node_id || "").trim();
      if (!id) return json(res, 400, { ok: false, plugin: "mcode", error: "缺 nodeId（素材节点 id）" });
      args = [app.config.mcodeCli, "get-asset-url", id];
    } else if (action === "upload") {
      const f = String(payload.path || payload.file || "").trim();
      if (!f) return json(res, 400, { ok: false, plugin: "mcode", error: "缺 path（本地文件路径）" });
      args = [app.config.mcodeCli, "upload-temp-url", f];
    } else if (action === "auth") {
      args = [app.config.mcodeCli, "auth", "status"];
    } else {
      return json(res, 400, { ok: false, plugin: "mcode", error: `未知 action「${action}」（可用 tools/tool/call/asset/upload/auth）` });
    }
    r = await runCli(process.execPath, args, opt);
    const parsed = tryJson(r.out);
    const ok = r.code === 0;
    return json(res, ok ? 200 : 502, {
      ok, plugin: "mcode", action,
      name: String(payload.name || payload.tool || payload.nodeId || payload.path || "") || null,
      result: parsed !== null ? parsed : (r.out || "").slice(0, 20000),
      error: ok ? undefined : (r.err || r.out).slice(0, 600),
    });
  };

  router.get("/plugin/mcode", ({ res, url }) => {
    const sp = url.searchParams;
    return mcodeRun({
      action: sp.get("action"), name: sp.get("name") || sp.get("tool"), keyword: sp.get("keyword"),
      nodeId: sp.get("nodeId") || sp.get("node_id"), path: sp.get("path"),
      args: sp.get("args"), full: sp.get("full") === "1" || sp.get("full") === "true",
    }, res);
  });
  router.post("/plugin/mcode", ({ req, res }) => {
    return app.readBody(req, body => body ? mcodeRun(body, res) : json(res, 400, { ok: false, error: "请求格式错误" }));
  });
}
