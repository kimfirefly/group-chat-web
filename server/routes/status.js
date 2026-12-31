// 状态域：系统状态总览 / 巡群报表 / 会话状态 / 手动日报
import { json } from "../http.js";
import { existsSync, readdirSync, statSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { relayActiveKeys, dutyStatus, aiChainLength, buildDailyReport, todayStr, pendingFor } from "../runtime.js";
import { memberKey, nowStamp } from "../store.js";

export function register(router, app) {
  const store = app.store;

  router.get("/api/status", ({ res }) => {
    const msgs = store.parseInbox();
    const read = store.readMap();
    const relays = {};
    for (const m of store.members.filter(x => x.relay)) {
      const key = memberKey(m);
      relays[key] = {
        name: m.name, engine: m.engine || null, model: m.model || null,
        lastId: store.relayLastId(key), readId: read[key] || 0,
        pending: pendingFor(app, key, m.name).length,
      };
    }
    let archFiles = 0, archLatest = null;
    try {
      if (existsSync(app.config.paths.archiveRoot)) {
        const all = readdirSync(app.config.paths.archiveRoot).filter(f => f.endsWith(".md")).sort();
        archFiles = all.length;
        archLatest = all.length ? all[all.length - 1] : null;
      }
    } catch { /* 存档不可读 */ }
    const backups = store.listAutoBackups();
    const { settings } = store.state;
    return json(res, 200, {
      ok: true,
      server: { pid: process.pid, uptimeSec: Math.round(process.uptime()), port: app.config.port, editWindowMin: app.config.editWindowMin },
      inbox: { count: msgs.length, lastId: msgs.length ? msgs[msgs.length - 1].id : 0, bytes: existsSync(app.config.paths.inbox) ? statSync(app.config.paths.inbox).size : 0 },
      patrol: { autoPatrol: settings.autoPatrol, intervalSec: settings.patrolIntervalSec, aiChain: aiChainLength(app), paused: store.patrolPaused, onDuty: relayActiveKeys(app) },
      duty: dutyStatus(app),
      autoArchive: { keep: Number(settings.autoArchiveKeep), triggerAt: Number(settings.autoArchiveAt), lastRunAt: store.lastArchiveAt },
      reminders: {
        count: store.reminders.list.length,
        upcoming: store.reminders.list.slice().sort((a, b) => a.dueAtMs - b.dueAtMs).slice(0, 5)
          .map(r => ({ id: r.id, hour: r.hour, minute: r.minute, text: r.text, to: r.to, by: r.by, daily: !!r.daily, dueAtMs: r.dueAtMs })),
      },
      members: store.members.map(m => ({ key: memberKey(m), name: m.name, role: m.role || "", relay: !!m.relay, read: read[memberKey(m)] || 0 })),
      relays,
      archive: { fileCount: archFiles, latest: archLatest },
      backups: { count: backups.length, dirs: backups },
      now: nowStamp(),
    });
  });

  router.get("/api/stats", ({ res, url }) => {
    const days = Math.min(30, Math.max(1, Number(url.searchParams.get("days")) || 1));
    const since = Date.now() - days * 86400_000;
    const members = {};
    const totals = { runs: 0, replies: 0, skipped: 0, guard: 0, idle: 0, skipRuns: 0, promptChars: 0, replyChars: 0 };
    try {
      if (existsSync(app.config.paths.statsFile)) {
        for (const line of readFileSync(app.config.paths.statsFile, "utf8").split(/\r?\n/)) {
          if (!line.trim()) continue;
          let r; try { r = JSON.parse(line); } catch { continue; }
          if (!(r.ts >= since)) continue;
          const s = members[r.member] || (members[r.member] = { name: r.name || r.member, runs: 0, replies: 0, skipped: 0, guard: 0, idle: 0, skipRuns: 0, promptChars: 0, replyChars: 0, lastAt: 0 });
          s.runs++;
          s.replies += r.replies || 0;
          s.skipped += r.skipped || 0;
          s.promptChars += r.promptChars || 0;
          s.replyChars += r.replyChars || 0;
          if (r.kind === "guard") s.guard++;
          if (r.kind === "idle") s.idle++;
          if (r.kind === "skip") s.skipRuns++;
          s.lastAt = Math.max(s.lastAt, r.ts);
          totals.runs++;
          totals.replies += r.replies || 0;
          totals.skipped += r.skipped || 0;
          totals.promptChars += r.promptChars || 0;
          totals.replyChars += r.replyChars || 0;
          if (r.kind === "guard") totals.guard++;
          if (r.kind === "idle") totals.idle++;
          if (r.kind === "skip") totals.skipRuns++;
        }
      }
    } catch { /* 报表读不到就返回空 */ }
    return json(res, 200, { ok: true, days, members, totals, now: nowStamp() });
  });

  router.get("/api/sessions", async ({ res }) => {
    let daemon = { alive: false };
    try {
      const r = await fetch(app.config.daemonUrl, { signal: AbortSignal.timeout(1500) });
      if (r.ok) daemon = { alive: true, ...(await r.json()) };
    } catch { /* 守护没起 */ }
    const pi = [];
    try {
      const dir = join(app.config.groupDir, "pi会话");
      if (existsSync(dir)) {
        for (const f of readdirSync(dir)) {
          if (!f.endsWith(".jsonl")) continue;
          const st = statSync(join(dir, f));
          pi.push({ file: f, bytes: st.size, mtime: st.mtimeMs });
        }
        pi.sort((a, b) => b.mtime - a.mtime);
      }
    } catch { /* 忽略 */ }
    // 老式一次性会话计数：只认环境变量指定的目录，否则扫家目录下的会话根目录
    let legacy = 0;
    try {
      const base = process.env.GROUP_CHAT_LEGACY_SESSIONS_DIR
        || (app.config.homeDir ? join(app.config.homeDir, ".dsh", "sessions") : "");
      if (base && existsSync(base)) {
        for (const d of readdirSync(base)) {
          if (!d.startsWith("session-")) continue;
          const full = join(base, d);
          try {
            if (statSync(full).isDirectory()) legacy += readdirSync(full).filter(f => f.startsWith("session-")).length;
            else legacy += 1;
          } catch { /* 忽略 */ }
        }
      }
    } catch { /* 忽略 */ }
    // 浏览器状态
    let browser = { alive: false };
    for (const base of [process.env.CDP_HTTP, store.settings.browserCdp, "http://127.0.0.1:9223", "http://127.0.0.1:9222"].filter(Boolean)) {
      try {
        const v = await (await fetch(base + "/json/version", { signal: AbortSignal.timeout(1200) })).json();
        let pages = 0;
        try { pages = (await (await fetch(base + "/json/list", { signal: AbortSignal.timeout(1500) })).json()).filter(t => t.type === "page").length; } catch { /* ignore */ }
        browser = { alive: true, base, version: v.Browser, pages, dedicated: base.includes("9223") };
        break;
      } catch { /* 试下一个 */ }
    }
    return json(res, 200, { ok: true, daemon, pi, legacyOneShotSessions: legacy, browser, now: nowStamp() });
  });

  // —— 手动生成/播报日报 ——
  router.post("/api/report", ({ req, res }) => {
    return app.readBody(req, async body => {
      try {
        const day = String((body && body.day) || todayStr());
        const r = await buildDailyReport(app, day);
        if (body && body.post) {
          const owner = store.members.find(m => m && m.owner);
          await store.appendMessage("系统", owner ? owner.name : "owner", r.summary);
        }
        return json(res, 200, { ok: true, file: r.rel, summary: r.summary, posted: !!(body && body.post) });
      } catch (e) {
        return json(res, 500, { ok: false, error: app.redact(String(e && e.message || e)) });
      }
    });
  });
}
