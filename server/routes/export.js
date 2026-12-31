// 批量导出路由：生成导出包 / 列出导出包 / 下载导出包文件
import { json } from "../http.js";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { serveExportFile } from "../static.js";

export function register(router, app) {
  router.get("/api/export", ({ res }) => {
    try {
      const out = app.store.buildExport();
      app.store.pruneOldExports();
      return json(res, 200, { ok: true, ...out });
    } catch (e) {
      return json(res, 500, { ok: false, error: app.redact(String(e && e.message || e)) });
    }
  });

  router.get("/api/exports", ({ res }) => {
    try {
      const dir = app.config.paths.exportDir;
      const list = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith(".zip")).sort().reverse() : [];
      return json(res, 200, { ok: true, files: list });
    } catch { return json(res, 200, { ok: true, files: [] }); }
  });

  router.get("/files/:name", ({ res, params }) => {
    if (serveExportFile(app, res, params.name || "")) return;
    return json(res, 404, { ok: false, error: "文件不存在" });
  });
}
