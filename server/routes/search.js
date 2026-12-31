// 聊天记录搜索（活信箱 + 历史存档）
import { json } from "../http.js";

export function register(router, app) {
  router.get("/api/search", ({ res, url }) => {
    const q = url.searchParams.get("q") || "";
    return json(res, 200, { query: q, results: app.store.searchAll(q, url.searchParams.get("limit")) });
  });
}
