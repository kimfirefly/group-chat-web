// 中继域：手动叫中继 / 一键巡群 / 手动留档
import { json } from "../http.js";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { runRelay, patrolTick } from "../runtime.js";
import { memberKey } from "../store.js";

export function register(router, app) {
  const store = app.store;

  router.post("/api/relay/:key", async ({ res, params }) => {
    const key = params.key;
    const keys = store.members.filter(m => m.relay).map(m => memberKey(m));
    if (!keys.includes(key)) return json(res, 404, { ok: false, error: "未知中继成员" });
    const r = await runRelay(app, key);
    return json(res, r.error ? 409 : 200, r);
  });

  // —— 一键巡群：立刻完整跑一轮，不等定时器，休会也能强制唤醒 ——
  router.post("/api/patrol", async ({ res }) => {
    const s = await patrolTick(app, true);
    return json(res, s.ok === false ? 409 : 200, { ...s, patrolPaused: app.store.patrolPaused });
  });

  // —— 手动留档（脚本在群目录内）——
  router.post("/api/archive", ({ res }) => {
    const script = app.config.paths.archiveScript;
    if (!existsSync(script)) {
      return json(res, 200, { ok: false, output: "群目录里没有留档脚本" });
    }
    const p = spawn(app.config.nodeBin, [script], { cwd: app.config.groupDir });
    let out = "", err = "";
    const killT = setTimeout(() => { try { p.kill(); } catch { /* 已退出 */ } }, 30000);
    p.stdout.on("data", d => out += d);
    p.stderr.on("data", d => err += d);
    p.on("error", e => {
      clearTimeout(killT);
      json(res, 200, { ok: false, output: app.redact(String(e && e.message || e)) });
    });
    p.on("close", code => {
      clearTimeout(killT);
      json(res, 200, { ok: code === 0, output: (out + err).slice(-400) });
    });
    return;
  });
}
