// 成员模型路由：查看/切换成员的模型与 provider（写回群目录 members.json）
import { json } from "../http.js";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, basename } from "node:path";

export function register(router, app) {
  const store = app.store;
  const membersFile = app.config.paths.membersFile;

  const readCfg = () => JSON.parse(readFileSync(membersFile, "utf8"));
  const brief = m => ({
    key: m.key, name: m.name, engine: m.engine || null, model: m.model,
    provider: m.provider || null, extension: m.extension || null, tools: !!m.tools,
  });

  router.get("/api/member-model", ({ res, url }) => {
    try {
      const key = String(url.searchParams.get("key") || "");
      const cfg = readCfg();
      const list = key ? cfg.members.filter(x => x.key === key) : cfg.members;
      if (!list.length) return json(res, 404, { ok: false, error: "没这个成员" });
      return json(res, 200, { ok: true, members: list.map(brief) });
    } catch (e) {
      return json(res, 500, { ok: false, error: app.redact(String(e && e.message || e)) });
    }
  });

  router.post("/api/member-model", ({ req, res }) => {
    return app.readBody(req, body => {
      try {
        if (!body || !body.key) return json(res, 400, { ok: false, error: "缺 key" });
        const cfg = readCfg();
        const m = cfg.members.find(x => x.key === body.key);
        if (!m) return json(res, 404, { ok: false, error: "没这个成员" });
        const bak = join(app.config.groupDir, `.backup-members-${Date.now()}.json`);
        try { writeFileSync(bak, readFileSync(membersFile, "utf8"), "utf8"); } catch { /* 备份失败不阻断 */ }
        if (typeof body.model === "string" && body.model.trim()) m.model = body.model.trim();
        if (body.provider === null) delete m.provider;
        else if (typeof body.provider === "string" && body.provider.trim()) m.provider = body.provider.trim();
        if (body.extension === null) delete m.extension;
        else if (typeof body.extension === "string" && body.extension.trim()) m.extension = body.extension.trim();
        writeFileSync(membersFile, JSON.stringify(cfg, null, 2), "utf8");
        console.log(`[模型路由] ${m.name} → model=${m.model}${m.provider ? " · provider=" + m.provider : ""}（下次回话生效；已备份 ${basename(bak)}）`);
        return json(res, 200, { ok: true, member: brief(m), backup: basename(bak) });
      } catch (e) {
        return json(res, 500, { ok: false, error: app.redact(String(e && e.message || e)) });
      }
    });
  });
}
