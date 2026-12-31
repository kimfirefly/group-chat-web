#!/usr/bin/env node
/**
 * extract-routes.mjs — 从服务端源码里抽出真实存在的 HTTP 路由表（零依赖）
 *
 * 供 scripts/gen-api-doc.mjs 生成 docs/api.md、供 test/run-tests.mjs 校验
 * 「文档不许和代码漂移」使用。抽出来的每一行都能在源码里定位到行号。
 *
 * 识别的写法：
 *   if (path === "/api/x" && req.method === "GET")
 *   if (path === "/api/x" && (req.method === "GET" || req.method === "POST"))
 *   const m = path.match(/^\/api\/relay\/([A-Za-z0-9_-]+)$/); if (m && req.method === "POST")
 *   router.get("/api/x", handler)
 *   router.get(/^\/files\/(.+)$/, handler)
 *
 * 做法：按括号配平抽出每个 if 条件，再从条件里取路径与 HTTP 方法，
 * 因此不会出现「上一个路由的方法被算到下一个路由头上」这种串味。
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = resolve(fileURLToPath(import.meta.url), "..");
export const REPO_ROOT = resolve(SCRIPT_DIR, "..");

// 捕获组统一叫 :param，再按语义改回可读参数名（文档面向人看）
const PATH_ALIAS = {
  "/api/relay/:param": "/api/relay/:key",
  "/files/:param": "/files/:name",
};

function normalizePath(p) {
  return PATH_ALIAS[p] || p;
}

function collectSources(root) {
  const files = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (["node_modules", ".git", "dist"].includes(e.name)) continue;
        walk(full);
      } else if (e.isFile() && /\.(mjs|js|cjs)$/.test(e.name)) {
        files.push(full);
      }
    }
  };
  const main = join(root, "server.mjs");
  if (existsSync(main)) files.push(main);
  const serverDir = join(root, "server");
  if (existsSync(serverDir) && statSync(serverDir).isDirectory()) walk(serverDir);
  return files;
}

// 把正则源码转成路径模板：^\/api\/relay\/([A-Za-z0-9_-]+)$ → /api/relay/:param
export function regexToPath(src) {
  let s = String(src).replace(/\\\//g, "/");
  s = s.replace(/^\^/, "").replace(/\$$/, "");
  s = s.replace(/\((?:\?:)?([^)]*)\)/g, ":param");
  s = s.replace(/\[[^\]]*\]/g, "");
  if (!s.startsWith("/")) s = "/" + s;
  return s.replace(/\/{2,}/g, "/");
}

const METHOD_RE = /req\.method\s*===\s*"([A-Z]+)"/g;
const LITERAL_RE = /path\s*===\s*"([^"]+)"/g;
const MATCHER_RE = /path\.match\(\s*\/((?:[^/\\]|\\.)*)\/\s*\)/g;

function balancedCondition(text, from) {
  // from 指向 "if (" 里的 "(" 之后，返回配平后的条件文本
  let depth = 1;
  let i = from;
  while (i < text.length && depth > 0) {
    const ch = text[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    i++;
  }
  return text.slice(from, i - 1);
}

function addRoute(map, method, path, file, line) {
  const key = method + " " + path;
  if (map.has(key)) return;
  map.set(key, { method, path, file, line });
}

export function extractRoutes(root = REPO_ROOT) {
  const files = collectSources(root);
  const routes = new Map();
  const lineOf = (text, index) => text.slice(0, index).split("\n").length;

  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const rel = relative(root, file).split(sep).join("/");

    // 预扫：const NAME = path.match(/正则/) 这种「先赋值、后判断」的写法
    const matchVars = new Map();
    const assignRe = /(?:const|let|var)\s+(\w+)\s*=\s*path\.match\(\s*\/((?:[^/\\]|\\.)*)\/\s*\)/g;
    let asg;
    while ((asg = assignRe.exec(text)) !== null) {
      matchVars.set(asg[1], regexToPath(asg[2]));
    }

    // 逐个 if 条件
    const ifRe = /\bif\s*\(/g;
    let m;
    while ((m = ifRe.exec(text)) !== null) {
      const cond = balancedCondition(text, m.index + m[0].length);
      const paths = [];
      let lit;
      LITERAL_RE.lastIndex = 0;
      while ((lit = LITERAL_RE.exec(cond)) !== null) paths.push(lit[1]);
      let mtc;
      MATCHER_RE.lastIndex = 0;
      while ((mtc = MATCHER_RE.exec(cond)) !== null) paths.push(regexToPath(mtc[1]));
      // 条件里出现的变量名如果指向 path.match(...) 的结果，也算一条路径
      for (const [name, p] of matchVars) {
        if (new RegExp(`\\b${name}\\b`).test(cond)) paths.push(p);
      }
      if (!paths.length) continue;
      const methods = new Set();
      METHOD_RE.lastIndex = 0;
      let mm;
      while ((mm = METHOD_RE.exec(cond)) !== null) methods.add(mm[1]);
      if (!methods.size) continue;
      for (const p of paths) {
        if (!p.startsWith("/api/") && !p.startsWith("/plugin/") && !p.startsWith("/files/")) continue;
        for (const method of methods) {
          addRoute(routes, method, normalizePath(p), rel, lineOf(text, m.index));
        }
      }
    }

    // router.get("/api/x", ...) 这类写法
    const router = /\.(get|post|put|delete|patch)\(\s*["']([^"']+)["']/gi;
    while ((m = router.exec(text)) !== null) {
      const p = normalizePath(m[2]);
      if (!p.startsWith("/api/") && !p.startsWith("/plugin/") && !p.startsWith("/files/")) continue;
      addRoute(routes, m[1].toUpperCase(), p, rel, lineOf(text, m.index));
    }

    // router.get(/^\/files\/(.+)$/, ...) 这类「正则当路径」的写法
    const routerRe = /\.(get|post|put|delete|patch)\(\s*\/((?:[^/\\]|\\.)*)\/\s*[,)]/gi;
    while ((m = routerRe.exec(text)) !== null) {
      const p = normalizePath(regexToPath(m[2]));
      if (!p.startsWith("/api/") && !p.startsWith("/plugin/") && !p.startsWith("/files/")) continue;
      addRoute(routes, m[1].toUpperCase(), p, rel, lineOf(text, m.index));
    }
  }

  return [...routes.values()].sort((a, b) =>
    a.path === b.path ? a.method.localeCompare(b.method) : a.path.localeCompare(b.path)
  );
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  process.stdout.write(JSON.stringify(extractRoutes(), null, 2) + "\n");
}
