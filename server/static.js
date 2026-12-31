// 静态资源与导出包下载。
import { existsSync, statSync, readFileSync } from "node:fs";
import { join, resolve, extname, basename } from "node:path";

export const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon",
  ".json": "application/json", ".woff2": "font/woff2", ".zip": "application/zip" };

export function serveStatic(app, res, urlPath) {
  const dist = join(app.config.repoRoot, "dist");
  if (!existsSync(dist)) return false;
  let p = resolve(dist, "." + decodeURIComponent(urlPath));
  if (!p.startsWith(dist)) return false;
  if (!existsSync(p) || statSync(p).isDirectory()) p = join(dist, "index.html");
  if (!existsSync(p)) return false;
  // 给单页应用注入调用密钥（同源页面才读得到这段 HTML；跨源页面受同源策略保护读不到）
  if (basename(p) === "index.html" && app.auth.apiKey) {
    const K = app.auth.apiKey;
    const boot = "<script>window.__GROUP_CHAT_KEY__=" + JSON.stringify(K) + ";"
      + "(function(){var K=window.__GROUP_CHAT_KEY__;"
      + "function need(s){s=String(s||'');return s.indexOf('/api/')>=0||s.indexOf('/plugin/')>=0;}"
      + "var f=window.fetch;window.fetch=function(u,o){try{var s=(typeof u==='string')?u:((u&&u.url)||'');"
      + "if(need(s)){o=o||{};var h=new Headers(o.headers||{});h.set('X-Group-Chat-Key',K);o.headers=h;}}catch(e){}return f.call(this,u,o);};"
      + "var so=XMLHttpRequest.prototype.open,ss=XMLHttpRequest.prototype.send;"
      + "XMLHttpRequest.prototype.open=function(m,u){this.__dsu=u;return so.apply(this,arguments);};"
      + "XMLHttpRequest.prototype.send=function(){try{if(need(this.__dsu))this.setRequestHeader('X-Group-Chat-Key',K);}catch(e){}return ss.apply(this,arguments);};"
      + "})();</script>";
    const html = readFileSync(p, "utf8").replace("</head>", boot + "</head>");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(html);
    return true;
  }
  res.writeHead(200, { "Content-Type": MIME[extname(p)] || "application/octet-stream" });
  res.end(readFileSync(p));
  return true;
}

// 导出包文件（限定在导出目录内，防路径穿越）
export function serveExportFile(app, res, relPath) {
  const exportDir = app.config.paths.exportDir;
  const cleaned = decodeURIComponent(relPath).replace(/^[/\\]+/, "");
  const target = resolve(exportDir, cleaned);
  // 路径分隔符：Windows 是 \，POSIX 是 /，两种都要认，否则非 Windows 上导出会 404
  if (!target.startsWith(exportDir + "\\") && !target.startsWith(exportDir + "/") && target !== exportDir) return false;
  if (!existsSync(target) || statSync(target).isDirectory()) return false;
  res.writeHead(200, {
    "Content-Type": MIME[extname(target)] || "application/octet-stream",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(basename(target))}`,
  });
  res.end(readFileSync(target));
  return true;
}
