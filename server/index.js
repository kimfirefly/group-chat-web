// 装配层：创建 HTTP 服务、注册路由、装静态资源、拉起定时任务。
// 本文件只做装配，不放业务逻辑；业务分散在 server/ 下的模块与 server/routes/ 的路由域里。
import { createServer } from "node:http";
import { existsSync, appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { loadConfig, ensureGroupDir } from "./config.js";
import { createStore } from "./store.js";
import { createAuth } from "./auth.js";
import { json, readBody, makeRedactor } from "./http.js";
import { serveStatic } from "./static.js";
import {
  schedulePatrol, checkReminders, applyScheduledDuty, checkDailyReport,
  ensureDshDaemon, ensureGroupBrowser, startKimiBridge, maybeAutoArchive,
  relayActiveKeys,
} from "./runtime.js";

import { register as registerMessages } from "./routes/messages.js";
import { register as registerNotes } from "./routes/notes.js";
import { register as registerSearch } from "./routes/search.js";
import { register as registerExport } from "./routes/export.js";
import { register as registerRelay } from "./routes/relay.js";
import { register as registerSettings } from "./routes/settings.js";
import { register as registerStatus } from "./routes/status.js";
import { register as registerMemberModel } from "./routes/memberModel.js";
import { register as registerKimiBridge } from "./routes/kimiBridge.js";
import { register as registerPlugins } from "./routes/plugins.js";

// 极简路由表：按注册顺序匹配，字符串全等 / 正则捕获。
function createRouter() {
  const routes = [];
  const add = (method, match, handler) => routes.push({ method, match, handler });
  return {
    get: (m, h) => add("GET", m, h),
    post: (m, h) => add("POST", m, h),
    async handle(ctx) {
      for (const r of routes) {
        if (r.method !== ctx.req.method) continue;
        if (typeof r.match === "string") {
          // 路径模板："/api/xxx/:name" 里的 :name 捕获一段（不含 /）
          if (!r.match.includes(":")) {
            if (r.match !== ctx.path) continue;
            return { matched: true, value: await r.handler(ctx) };
          }
          const names = [];
          const pattern = r.match.split("/").map(seg => {
            if (seg.startsWith(":")) { names.push(seg.slice(1)); return "([^/]+)"; }
            return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          }).join("/");
          const m = new RegExp("^" + pattern + "$").exec(ctx.path);
          if (!m) continue;
          const params = {};
          names.forEach((n, i) => { params[n] = decodeURIComponent(m[i + 1]); });
          return { matched: true, value: await r.handler({ ...ctx, params }) };
        }
        const m = r.match.exec(ctx.path);
        if (!m) continue;
        return { matched: true, value: await r.handler({ ...ctx, params: m.slice(1) }) };
      }
      return { matched: false, value: undefined };
    },
  };
}

// 控制台日志同步落盘 server.log；日志内容统一脱敏（不出现本机绝对路径）。
function installConsoleLogTee(config, redact) {
  // 防 EPIPE 崩溃：stdout/stderr 的管道可能在父进程退出后被关闭
  try {
    process.stdout.on("error", () => {});
    process.stderr.on("error", () => {});
  } catch { /* 极老环境无 stream 也忽略 */ }
  const logFile = config.paths.logFile;
  try {
    writeFileSync(logFile, "\uFEFF" + "[" + new Date().toLocaleString("zh-CN", { hour12: false }) + "] Group Chat 服务日志（UTF-8）启动\n", "utf8");
  } catch { /* 日志盘不可写不影响服务 */ }
  const fmt = args => args.map(a => typeof a === "string" ? a : (a && a.stack) || JSON.stringify(a)).join(" ");
  for (const t of ["log", "info", "warn", "error"]) {
    const orig = console[t].bind(console);
    console[t] = (...args) => {
      try { orig(...args); } catch { /* 输出端已关不影响服务 */ }
      try {
        appendFileSync(logFile, "[" + new Date().toLocaleString("zh-CN", { hour12: false }) + "] " + redact(fmt(args)) + "\n", "utf8");
      } catch { /* 日志盘写失败不影响服务 */ }
    };
  }
}

export function startServer(options = {}) {
  const config = loadConfig(options);
  const redact = makeRedactor([
    [config.groupDir, "<group-dir>"],
    [config.repoRoot, "<app-dir>"],
    [config.homeDir, "<home>"],
  ]);
  installConsoleLogTee(config, redact);
  ensureGroupDir(config);

  const store = createStore(config);
  const auth = createAuth(config);
  const app = {
    config, store, auth, redact,
    readBody: (req, cb) => readBody(req, cb, config.maxBodyBytes),
  };

  const router = createRouter();
  registerMessages(router, app);
  registerNotes(router, app);
  registerSearch(router, app);
  registerExport(router, app);
  registerRelay(router, app);
  registerSettings(router, app);
  registerStatus(router, app);
  registerMemberModel(router, app);
  registerKimiBridge(router, app);
  registerPlugins(router, app);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${config.port}`);
    const path = url.pathname;

    // 入站鉴权闸门（静态资源不拦；/plugin/* 与非 GET 的 /api/* 过闸；跨源一律拒）
    if (path.startsWith("/api/") || path.startsWith("/plugin/")) {
      const a = auth.checkAuth(req, url, path);
      if (!a.ok) {
        console.log(`[鉴权] 拒 ${req.method} ${path} ← ${a.why}`);
        return json(res, a.code, { ok: false, error: redact(a.why) });
      }
    } else {
      const origin = String(req.headers.origin || "");
      if ((origin && !auth.allowedOrigins.has(origin)) || String(req.headers["sec-fetch-site"] || "") === "cross-site") {
        return json(res, 403, { ok: false, error: "跨源请求被拒" });
      }
    }

    const r = await router.handle({ req, res, url, path, app });
    if (r.matched) {
      if (r.value !== undefined && !res.writableEnded) json(res, r.value.status || 200, r.value.body);
      return;
    }

    if (req.method === "GET" && serveStatic(app, res, path)) return;
    if (path.startsWith("/api/")) return json(res, 404, { ok: false, error: "未知接口" });
    if (!serveStatic(app, res, path)) json(res, 404, { ok: false, error: "未找到（开发模式请走 vite 端口）" });
  });

  server.listen(config.port, "127.0.0.1", () => {
    const s = store.settings;
    console.log(`[Group Chat] API 服务器就绪: http://127.0.0.1:${config.port}`);
    console.log("[Group Chat] 群目录: <group-dir>（信箱 inbox.md）");
    console.log(`[Group Chat] 编辑/撤回窗口: ${config.editWindowMin} 分钟`);
    console.log(`[Group Chat] 自动巡群: ${s.autoPatrol ? `开（每 ${s.patrolIntervalSec} 秒，圆桌链长上限 ${s.maxAiChain}）` : "关"}`);
    console.log(`[Group Chat] 自动留档: inbox ≥ ${s.autoArchiveAt} 条时触发，保留 ${s.autoArchiveKeep} 条`);
    console.log(`[Group Chat] 值班中继: ${relayActiveKeys(app).length ? relayActiveKeys(app).join("、") : "（全员休息，人类值守）"}`);
    console.log(`[Group Chat] 定时提醒: ${store.reminders.list.length} 条待播报`);
    if (!config.apiKey) {
      console.log("[Group Chat] ⚠ 未配置接口密钥：写操作按 fail-closed 拒绝（503）；裸跑请显式设 GROUP_CHAT_ALLOW_NO_AUTH=1");
    }
    setTimeout(() => { store.makeAutoBackup("服务启动"); }, 2000);
    setTimeout(() => { maybeAutoArchive(app).catch(() => {}); }, 8000);
    const reminderTimer = setInterval(() => { checkReminders(app).catch(() => {}); }, 15000);
    reminderTimer.unref();
    const dutyTimer = setInterval(() => { applyScheduledDuty(app); }, 60000);
    dutyTimer.unref();
    setTimeout(() => applyScheduledDuty(app), 5000);
    setTimeout(() => { ensureDshDaemon(app).catch(() => {}); }, 2500);
    setTimeout(() => { ensureGroupBrowser(app).catch(() => {}); }, 3500);
    setTimeout(() => startKimiBridge(app), 4000);
    const reportTimer = setInterval(() => { checkDailyReport(app).catch(() => {}); }, 60000);
    reportTimer.unref();
    setTimeout(() => { checkDailyReport(app).catch(() => {}); }, 6000);
    schedulePatrol(app);
    // 生产模式（直接运行 server.mjs）下自动打开浏览器；dev 模式走 vite 则不需要
    if (!process.env.PORT && existsSync(join(config.repoRoot, "dist"))) {
      spawn("cmd", ["/c", "start", "", `http://127.0.0.1:${config.port}/`], { detached: true, stdio: "ignore" }).unref();
    }
  });

  return { server, app, config };
}
