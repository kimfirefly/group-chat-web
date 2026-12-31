// HTTP 小工具：JSON 响应、请求体读取（含上限）、输出脱敏。
// 脱敏规则：日志与错误信息里不允许出现本机绝对路径，只保留可读的结构化描述。
export function json(res, code, obj) {
  const buf = Buffer.from(JSON.stringify(obj), "utf8");
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(buf);
}

// 请求体读取：超过上限直接断开（防止超大 POST 顶满内存）。
// 日志里只打路径，不打 query（query 可能带密钥）。
//
// 注意：必须先按 Buffer 拼完、再一次性 toString("utf8") 解码。
// 若边收边 body += d（隐式按每块单独解码），一个 UTF-8 多字节字符正好被
// TCP 分块切断时就会解成替换字符（中文变「�」）。实测能复现。
export function readBody(req, cb, maxBytes = 2 * 1024 * 1024) {
  const chunks = [];
  let size = 0, over = false;
  req.on("data", d => {
    if (over) return;
    size += d.length;
    if (size > maxBytes) {
      over = true;
      console.log(`[限流] 请求体超过 ${maxBytes} 字节，已断开（${req.method} ${String(req.url).split("?")[0]}）`);
      try { req.destroy(); } catch { /* 已断开 */ }
      cb(null);
      return;
    }
    chunks.push(d);
  });
  req.on("end", () => {
    if (over) return;
    let body = "";
    try { body = Buffer.concat(chunks).toString("utf8"); } catch { cb(null); return; }
    try { cb(JSON.parse(body || "{}")); } catch { cb(null); }
  });
}

// 脱敏器：把已知目录换成占位符，再兜底抹掉残留的绝对路径。
export function makeRedactor(replacements) {
  const subs = (replacements || []).filter(r => r && r[0]);
  return function redact(input) {
    let out = String(input ?? "");
    for (const [from, to] of subs) {
      out = out.split(from).join(to);
      out = out.split(from.replace(/\\/g, "/")).join(to);
    }
    // 盘符绝对路径（前面不能是字母数字，避免误伤 http:// 之类）
    out = out.replace(/(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|]*/g, "<path>");
    // POSIX 家目录路径
    out = out.replace(/\/(?:Users|home)\/[^\s"'<>|]*/g, "<path>");
    return out;
  };
}
