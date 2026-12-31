// 入站鉴权：分层设计（原实现的行为保持不变，只把密钥来源换成环境变量）。
//   ① 跨源浏览器请求一律拒：Origin 不在白名单 → 403（挡 CSRF / 跨源探测）
//   ② /plugin/*（数据出口）全部要密钥
//   ③ /api/* 的写操作（非 GET）要密钥；GET 只读接口保持开放，靠 ① 兜底
//   ④ 密钥只从环境变量来（GROUP_CHAT_API_KEY / GROUP_CHAT_KEY_FILE），没有默认密钥文件路径；
//      未配置密钥时 fail-closed（503），要裸跑必须显式设 GROUP_CHAT_ALLOW_NO_AUTH=1
export function createAuth(config) {
  const allowedOrigins = new Set([`http://127.0.0.1:${config.port}`, `http://localhost:${config.port}`]);

  function checkAuth(req, url, path) {
    const origin = String(req.headers.origin || "");
    if (origin && !allowedOrigins.has(origin)) return { ok: false, code: 403, why: `跨源请求被拒（Origin: ${origin}）` };
    if (String(req.headers["sec-fetch-site"] || "") === "cross-site") return { ok: false, code: 403, why: "跨站请求被拒（sec-fetch-site: cross-site）" };
    const needKey = path.startsWith("/plugin/") || req.method !== "GET";
    if (!needKey) return { ok: true };
    if (!config.apiKey) {
      if (config.allowNoAuth) return { ok: true };
      return { ok: false, code: 503, why: "接口密钥不可用（未配置 GROUP_CHAT_API_KEY）→ 按 fail-closed 拒绝；确要裸跑请显式设 GROUP_CHAT_ALLOW_NO_AUTH=1" };
    }
    const got = String(req.headers["x-group-chat-key"] || "").trim()
      || String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim()
      || String(url.searchParams.get("key") || "").trim();
    if (got && got === config.apiKey) return { ok: true };
    return { ok: false, code: 401, why: "缺少或错误的接口密钥（头 X-Group-Chat-Key / Authorization: Bearer / ?key=）" };
  }

  return { checkAuth, allowedOrigins, apiKey: config.apiKey };
}
