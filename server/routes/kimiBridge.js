// 外部软件侧群桥路由：状态 / 启停 / 配置
import { json } from "../http.js";
import { readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { kimiBridgeAlive, startKimiBridge } from "../runtime.js";

export function register(router, app) {
  const store = app.store;

  const channel = () => {
    try {
      const c = JSON.parse(readFileSync(join(app.config.groupDir, ".kimi通道.json"), "utf8"));
      if (c && c.chatId) return c;
    } catch { /* 未配置通道 */ }
    return { chatId: "", name: "" };
  };

  const run = async payload => {
    const action = String(payload.action || "status");
    if (action === "start") startKimiBridge(app, true);
    if (action === "config") {
      const f = join(app.config.groupDir, ".kimi桥.json");
      let cur = {};
      try { cur = JSON.parse(readFileSync(f, "utf8")); } catch { /* 首次配置 */ }
      for (const k of ["autoImport", "mirrorMaster", "mirrorAi", "wakeOnImport"]) {
        if (payload[k] !== undefined) cur[k] = !!payload[k];
      }
      if (payload.intervalSec !== undefined) cur.intervalSec = Math.max(5, Number(payload.intervalSec) || 15);
      writeFileSync(f, JSON.stringify(cur, null, 2), "utf8");
      startKimiBridge(app, true);
      return json(res, 200, { ok: true, plugin: "kimi-bridge", action, config: cur, alive: kimiBridgeAlive(app) });
    }
    if (action === "stop") {
      try {
        const pid = Number(readFileSync(join(app.config.groupDir, ".kimi桥.pid"), "utf8").trim());
        if (pid) process.kill(pid);
        console.log("[群桥] 已停止");
      } catch { /* 已经不在跑 */ }
    }
    const tail = (() => {
      try {
        const f = join(app.config.groupDir, ".kimi桥.log");
        return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").slice(-8) : [];
      } catch { return []; }
    })();
    const ch = channel();
    return json(res, 200, {
      ok: true, plugin: "kimi-bridge", action,
      alive: kimiBridgeAlive(app), channel: { chatId: ch.chatId || null, name: ch.name || null },
      log: tail,
    });
  };

  router.get("/api/kimi-bridge", ({ res }) => run({ action: "status" }));
  router.post("/api/kimi-bridge", ({ req, res }) => app.readBody(req, body => run(body || {})));
}
