// 共享资料区（便签）路由：列表 / 读取 / 追加
import { json } from "../http.js";
import { existsSync, readdirSync, statSync, readFileSync } from "node:fs";
import { join, basename } from "node:path";

export function register(router, app) {
  const store = app.store;

  router.get("/api/notes", ({ res }) => {
    try {
      const dir = app.config.paths.notesDir;
      const list = existsSync(dir)
        ? readdirSync(dir, { withFileTypes: true })
          .filter(e => e.isFile() && /\.(md|txt)$/i.test(e.name) && !store.isSensitiveEntry(e.name))
          .map(e => {
            const st = statSync(join(dir, e.name));
            return { name: e.name, bytes: st.size, mtime: st.mtimeMs };
          })
          .sort((a, b) => b.mtime - a.mtime)
        : [];
      return json(res, 200, { ok: true, notes: list });
    } catch (e) {
      return json(res, 500, { ok: false, error: app.redact(String(e && e.message || e)) });
    }
  });

  router.get("/api/note", ({ req, res, url }) => {
    const p = store.noteResolve(String(url.searchParams.get("name") || ""));
    if (!p) return json(res, 400, { ok: false, error: "文件名不合法（限 .md/.txt，40 字符内）" });
    if (!existsSync(p)) return json(res, 404, { ok: false, error: "便签不存在" });
    try {
      return json(res, 200, { ok: true, name: basename(p), content: readFileSync(p, "utf8").slice(0, 200 * 1024) });
    } catch (e) {
      return json(res, 500, { ok: false, error: app.redact(String(e && e.message || e)) });
    }
  });

  router.post("/api/note", ({ req, res }) => {
    return app.readBody(req, async body => {
      if (!body) return json(res, 400, { ok: false, error: "请求格式错误" });
      const p = store.noteResolve(String(body.name || ""));
      if (!p) return json(res, 400, { ok: false, error: "文件名不合法（限 .md/.txt，40 字符内）" });
      const by = String(body.by || "");
      if (!store.members.some(m => m.name === by)) return json(res, 404, { ok: false, error: "未知身份" });
      const text = String(body.append || "").trim();
      if (!text) return json(res, 400, { ok: false, error: "内容不能为空" });
      try {
        const result = await store.appendNote(String(body.name || ""), by, text);
        return json(res, 200, { ok: true, ...result });
      } catch (e) {
        return json(res, 500, { ok: false, error: app.redact(String(e && e.message || e)) });
      }
    });
  });
}
