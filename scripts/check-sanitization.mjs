#!/usr/bin/env node
/**
 * check-sanitization.mjs — 公开前的脱敏自检（零依赖，只用 Node 内置模块）
 *
 * 用法：
 *   node scripts/check-sanitization.mjs [选项]
 *
 *   --root <dir>        要扫描的目录（默认：脚本所在仓库根）
 *   --allow <词>        临时豁免某个词（可重复）
 *   --allowlist <file>  豁免清单（默认 scripts/sanitization-allowlist.json）
 *   --no-allowlist      不加载豁免清单
 *   --json              输出机器可读 JSON
 *   --quiet             只输出摘要，不逐条打印
 *   --terms             打印内置词表后退出
 *   --help              显示本帮助
 *
 * 退出码：
 *   0  没有命中（或全部命中已被豁免）
 *   1  有命中
 *   2  用法或配置错误（例如豁免条目没写理由）
 *
 * 命中行格式：  <相对路径>:<行号>:<命中的词>
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SCRIPT_DIR = resolve(SCRIPT_PATH, "..");
const DEFAULT_ROOT = resolve(SCRIPT_DIR, "..");
const DEFAULT_ALLOWLIST = join(SCRIPT_DIR, "sanitization-allowlist.json");

const SKIP_DIRS = new Set([
  "node_modules", "dist", "dist-ssr", ".git", ".vite", "coverage", ".next", ".cache", ".turbo",
]);
const SKIP_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".svgz", ".mp4", ".mov", ".avi", ".mkv",
  ".zip", ".7z", ".tar", ".gz", ".pdf", ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".exe", ".dll", ".so", ".dylib", ".sqlite", ".sqlite3", ".db", ".pyc", ".wasm",
]);
const MAX_BYTES = 1500000;

// ---------------------------------------------------------------- 词表

// 内置词表**刻意是空的**。
//
// 原因：这个扫描器本身要进公开仓库，所以它里面不能出现任何真实的
// 人名、路由键、内部专名或本机路径——否则等于把要屏蔽的东西公开出去。
// 而且本文件会被 isSelfFile() 跳过扫描，自己「查自己」天然查不出问题。
//
// 正确用法：把真实词表放在**仓库之外**（或仓库内但被 .gitignore 排除的
// *.local.json），用 --terms-file 指过去：
//
//   node scripts/check-sanitization.mjs --terms-file ../my-terms.local.json
//
// 词表格式：[{ "word": "...", "kind": "...", "note": "...", "ignoreCase": true }]
//
// 下面的 PATTERNS（绝对路径、私钥块、sk- 形态等）是**与具体环境无关**的
// 通用规则，内置有效；只有「具体词表」需要外部提供。
const TERMS = [
  // 刻意留空。见上方说明：真实词表请用 --terms-file 从仓库外加载。
];

const PATTERNS = [
  { id: "win-abs-path", kind: "pattern", note: "Windows 绝对路径", re: /[A-Za-z]:\\[^\s"'`<>|]{2,}/g },
  { id: "unix-home-path", kind: "pattern", note: "POSIX 用户目录绝对路径", re: /\/(?:home|Users)\/[A-Za-z0-9_.-]+\/[^\s"'`<>|]*/g },
  { id: "sk-key", kind: "pattern", note: "疑似 sk- 密钥", re: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { id: "cs-sk-key", kind: "pattern", note: "疑似 cs-sk- 密钥", re: /\bcs-sk-[A-Za-z0-9_-]{8,}\b/g },
  { id: "private-key", kind: "pattern", note: "私钥块", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  {
    id: "hex-blob",
    kind: "pattern",
    note: "长十六进制串（哈希/摘要），仅当同行出现凭据关键词才上报",
    re: /(?<![A-Za-z0-9])[A-Fa-f0-9]{32,}(?![A-Za-z0-9])/g,
    requireContext: true,
  },
  {
    id: "base64-blob",
    kind: "pattern",
    note: "长 base64 串，仅当同行出现凭据关键词才上报",
    re: /(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{40,}={0,2}(?![A-Za-z0-9+/=])/g,
    filter: (m) => /[0-9]/.test(m) && /[A-Z]/.test(m) && /[a-z]/.test(m),
    requireContext: true,
  },
];

// 长串启发式容易把 package-lock.json 的 npm integrity 串误判成密钥，
// 所以只在同一行出现凭据关键词时才上报，避免噪声淹没真命中。
const CREDENTIAL_CONTEXT = /(?:\b(?:key|keys|secret|secrets|token|tokens|passwd|password|credential|credentials|auth|bearer)\b|api[_-]?key|密钥|私钥)/i;

const ASCII_ONLY = /^[A-Za-z0-9_.\-]+$/;

// ---------------------------------------------------------------- 参数

function parseArgs(argv) {
  const opts = {
    root: DEFAULT_ROOT,
    allow: [],
    allowlist: DEFAULT_ALLOWLIST,
    useAllowlist: true,
    json: false,
    quiet: false,
    terms: false,
    termsFile: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const need = (name) => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`选项 ${name} 缺少参数`);
      return v;
    };
    if (a === "--root") opts.root = resolve(need("--root"));
    else if (a === "--allow") opts.allow.push(need("--allow"));
    else if (a === "--allowlist") opts.allowlist = resolve(need("--allowlist"));
    else if (a === "--terms-file") opts.termsFile = resolve(need("--terms-file"));
    else if (a === "--no-allowlist") opts.useAllowlist = false;
    else if (a === "--json") opts.json = true;
    else if (a === "--quiet") opts.quiet = true;
    else if (a === "--terms") opts.terms = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else throw new Error(`未知选项：${a}`);
  }
  return opts;
}

// ---------------------------------------------------------------- 豁免清单

function loadAllowlist(file) {
  let raw;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return { entries: [], missing: true, file };
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    throw new Error(`豁免清单不是合法 JSON：${file}（${e.message}）`);
  }
  const entries = Array.isArray(data) ? data : data.entries || [];
  if (!Array.isArray(entries)) throw new Error(`豁免清单格式错误：${file}`);
  for (const [i, e] of entries.entries()) {
    if (!e || typeof e !== "object") throw new Error(`豁免清单第 ${i + 1} 条不是对象：${file}`);
    if (!e.word && !e.pattern) throw new Error(`豁免清单第 ${i + 1} 条缺少 word/pattern：${file}`);
    if (typeof e.reason !== "string" || !e.reason.trim()) {
      throw new Error(`豁免清单第 ${i + 1} 条缺少 reason（豁免必须写明理由）：${file}`);
    }
  }
  return { entries, missing: false, file };
}

function globToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^$()|{}\[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, "i");
}

function allowlistMatches(entry, hit, relPaths) {
  if (entry.word) {
    const a = entry.word;
    const b = hit.term;
    if (entry.ignoreCase) {
      if (a.toLowerCase() !== b.toLowerCase()) return false;
    } else if (a !== b) return false;
  } else if (entry.pattern) {
    if (hit.patternId !== entry.pattern) return false;
  } else {
    return false;
  }
  if (entry.kind && entry.kind !== hit.kind) return false;
  if (entry.files && entry.files.length) {
    // 候选路径 = 相对扫描根 + 相对仓库根，两种都试，扫子目录时也能命中
    const ok = entry.files.some((p) =>
      relPaths.some((rp) => rp === p || globToRegExp(p).test(rp))
    );
    if (!ok) return false;
  }
  if (typeof entry.line === "number" && entry.line !== hit.line) return false;
  return true;
}

// ---------------------------------------------------------------- 扫描

// 极简 .gitignore 匹配：只处理常见忽略规则（目录、*.ext、根锚定、**），
// 目的是「扫出来的东西 = git 真会发布的东西」。遇到否定规则（!）一律不忽略（宁可多报）。
function loadGitignore(root) {
  const file = join(root, ".gitignore");
  const rules = [];
  try {
    for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("!")) continue;
      const dirOnly = line.endsWith("/");
      const rule = line.replace(/\/$/, "");
      if (!rule) continue;
      rules.push({ rule, dirOnly });
    }
  } catch { /* 没有 .gitignore 就按没忽略处理 */ }
  return rules;
}

function globToRegExpBody(rule) {
  return rule
    .replace(/[.+^$()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "\u0000")
    .replace(/\*/g, "[^/]*")
    .replace(/\u0000/g, ".*");
}

function ignoredBy(rules, relPath, isDir) {
  const base = relPath.split("/").pop() || "";
  for (const { rule, dirOnly } of rules) {
    if (dirOnly && !isDir) {
      const prefix = rule.replace(/\/$/, "") + "/";
      if (relPath.includes(prefix)) return true;
      continue;
    }
    const anchored = rule.startsWith("/");
    const body = globToRegExpBody(anchored ? rule.slice(1) : rule);
    if (anchored) {
      if (new RegExp("^" + body + "$").test(relPath)) return true;
    } else {
      if (new RegExp("(^|/)" + body + "$").test(relPath)) return true;
      if (new RegExp("^" + body + "$").test(base)) return true;
    }
  }
  return false;
}

function walk(root) {
  const files = [];
  const skipped = [];
  const gitignore = loadGitignore(root);
  // --root 也可以直接指向单个文件
  try {
    const st = statSync(root);
    if (st.isFile()) {
      return { files: [{ full: root, rel: basename(root), size: st.size }], skipped };
    }
  } catch { /* 当目录处理 */ }
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      skipped.push({ path: relative(root, dir) || ".", reason: `读取失败：${e.message}` });
      continue;
    }
    for (const ent of entries) {
      const full = join(dir, ent.name);
      const relAll = relative(root, full).split(sep).join("/");
      if (ent.isDirectory()) {
        if (SKIP_DIRS.has(ent.name)) {
          skipped.push({ path: relAll, reason: "排除目录" });
          continue;
        }
        if (gitignore.length && ignoredBy(gitignore, relAll, true)) {
          skipped.push({ path: relAll, reason: ".gitignore 命中" });
          continue;
        }
        stack.push(full);
        continue;
      }
      if (!ent.isFile()) continue;
      const rel = relAll;
      const dot = rel.lastIndexOf(".");
      const ext = dot === -1 ? "" : rel.slice(dot).toLowerCase();
      if (SKIP_EXT.has(ext)) {
        skipped.push({ path: rel, reason: "二进制/资源文件" });
        continue;
      }
      if (gitignore.length && ignoredBy(gitignore, rel, false)) {
        skipped.push({ path: rel, reason: ".gitignore 命中" });
        continue;
      }
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.size > MAX_BYTES) {
        skipped.push({ path: rel, reason: `超过 ${MAX_BYTES} 字节` });
        continue;
      }
      files.push({ full, rel, size: st.size });
    }
  }
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return { files, skipped };
}

function isSelfFile(rel) {
  return rel === "scripts/check-sanitization.mjs" || rel === "scripts/sanitization-allowlist.json";
}

function scanText(rel, text, cliAllow, terms = TERMS) {
  const hits = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    for (const t of terms) {
      let found = false;
      if (t.ignoreCase) {
        found = line.toLowerCase().includes(t.word.toLowerCase());
      } else if (ASCII_ONLY.test(t.word)) {
        const esc = t.word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        found = new RegExp(`(?<![A-Za-z0-9])${esc}(?![A-Za-z0-9])`).test(line);
      } else {
        found = line.includes(t.word);
      }
      if (found) {
        hits.push({
          file: rel,
          line: i + 1,
          kind: t.kind,
          term: t.word,
          patternId: null,
          note: t.note,
          text: line.trim().slice(0, 200),
        });
      }
    }
    for (const p of PATTERNS) {
      p.re.lastIndex = 0;
      let m;
      while ((m = p.re.exec(line)) !== null) {
        if (m[0] === "") { p.re.lastIndex++; continue; }
        if (p.filter && !p.filter(m[0])) continue;
        if (p.requireContext && !CREDENTIAL_CONTEXT.test(line)) continue;
        hits.push({
          file: rel,
          line: i + 1,
          kind: p.kind,
          term: m[0],
          patternId: p.id,
          note: p.note,
          text: line.trim().slice(0, 200),
        });
      }
    }
  }
  // 命令行 --allow 直接放行（不分文件）
  const out = [];
  for (const h of hits) {
    if (cliAllow.some((w) => h.term.toLowerCase() === w.toLowerCase())) {
      h.allowlisted = true;
      h.allowReason = "命令行 --allow " + h.term;
    }
    out.push(h);
  }
  return out;
}

// ---------------------------------------------------------------- 主流程

function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    process.stderr.write(`参数错误：${e.message}\n`);
    return 2;
  }
  if (opts.help) {
    process.stdout.write(readFileSync(SCRIPT_PATH, "utf8").split("\n").slice(1, 22).map((l) => l.replace(/^ \* ?/, "").replace(/^\/\*\*?/, "")).join("\n"));
    return 0;
  }
  if (opts.terms) {
    process.stdout.write(JSON.stringify({ terms: TERMS, patterns: PATTERNS.map((p) => ({ id: p.id, kind: p.kind, note: p.note })) }, null, 2) + "\n");
    return 0;
  }

  let allowData = { entries: [], missing: true, file: opts.allowlist };
  if (opts.useAllowlist) {
    try {
      allowData = loadAllowlist(opts.allowlist);
    } catch (e) {
      process.stderr.write(`豁免清单错误：${e.message}\n`);
      return 2;
    }
  }

  // 外部词表（可选）：格式 [{word, kind?, note?, ignoreCase?}]
  let terms = TERMS;
  if (opts.termsFile) {
    let raw;
    try {
      raw = readFileSync(opts.termsFile, "utf8");
    } catch (e) {
      process.stderr.write(`读取词表失败：${opts.termsFile}（${e.message}）\n`);
      return 2;
    }
    let extra;
    try {
      extra = JSON.parse(raw);
    } catch (e) {
      process.stderr.write(`词表不是合法 JSON：${opts.termsFile}（${e.message}）\n`);
      return 2;
    }
    const list = Array.isArray(extra) ? extra : extra.terms || [];
    if (!Array.isArray(list) || list.length === 0) {
      process.stderr.write(`词表为空或格式错误：${opts.termsFile}\n`);
      return 2;
    }
    for (const [i, t] of list.entries()) {
      if (!t || typeof t !== "object" || !t.word || typeof t.word !== "string") {
        process.stderr.write(`词表第 ${i + 1} 条缺少 word 字符串：${opts.termsFile}\n`);
        return 2;
      }
    }
    terms = TERMS.concat(list.map(t => ({ kind: "custom", note: "外部词表", ...t })));
  }

  const { files, skipped } = walk(opts.root);
  const hits = [];
  let scannedLines = 0;
  let scannedFiles = 0;
  const allowAbs = opts.useAllowlist ? resolve(opts.allowlist) : null;
  for (const f of files) {
    if (isSelfFile(f.rel)) continue;
    // 豁免清单本身不参与扫描（它是豁免台账，不是被审对象）
    if (allowAbs && resolve(f.full) === allowAbs) continue;
    let buf;
    try {
      buf = readFileSync(f.full);
    } catch {
      continue;
    }
    if (buf.includes(0)) continue; // 二进制
    const text = buf.toString("utf8");
    if (text.includes("\uFFFD")) continue; // 不是合法 UTF-8
    scannedFiles++;
    scannedLines += text.split(/\r?\n/).length;
    // 候选相对路径：相对扫描根 + 相对仓库根
    const repoRel = resolve(f.full).startsWith(resolve(DEFAULT_ROOT) + sep)
      ? relative(resolve(DEFAULT_ROOT), f.full).split(sep).join("/")
      : null;
    const candidates = repoRel && repoRel !== f.rel ? [f.rel, repoRel] : [f.rel];
    for (const h of scanText(f.rel, text, opts.allow, terms)) {
      const allow = allowData.entries.find((e) => allowlistMatches(e, h, candidates));
      if (allow) {
        h.allowlisted = true;
        h.allowReason = allow.reason;
      }
      hits.push(h);
    }
  }

  const real = hits.filter((h) => !h.allowlisted);
  const allowed = hits.filter((h) => h.allowlisted);
  const byKind = {};
  for (const h of real) byKind[h.kind] = (byKind[h.kind] || 0) + 1;

  if (opts.json) {
    process.stdout.write(
      JSON.stringify(
        {
          root: opts.root,
          ok: real.length === 0,
          scannedFiles,
          scannedLines,
          skippedFiles: skipped.length,
          hitCount: real.length,
          allowedCount: allowed.length,
          countsByKind: byKind,
          hits: real.map((h) => ({ file: h.file, line: h.line, kind: h.kind, term: h.term, patternId: h.patternId, note: h.note, text: h.text })),
          allowed: allowed.map((h) => ({ file: h.file, line: h.line, kind: h.kind, term: h.term, reason: h.allowReason })),
          allowlist: { file: allowData.file, missing: allowData.missing, entries: allowData.entries.length },
        },
        null,
        2
      ) + "\n"
    );
    return real.length ? 1 : 0;
  }

  if (!opts.quiet) {
    for (const h of real) {
      process.stdout.write(`${h.file}:${h.line}:${h.term}\n`);
    }
  }
  const parts = [
    `扫描 ${scannedFiles} 个文件 / ${scannedLines} 行`,
    `命中 ${real.length} 处`,
  ];
  if (allowed.length) parts.push(`豁免 ${allowed.length} 处`);
  if (skipped.length) parts.push(`跳过 ${skipped.length} 个文件`);
  process.stdout.write(parts.join(" · ") + "\n");
  if (real.length) {
    process.stderr.write(
      `\n发现 ${real.length} 处未脱敏命中（分文件统计：${JSON.stringify(byKind)}\n` +
        `豁免清单：${allowData.file}${allowData.missing ? "（文件不存在）" : ""}\n`
    );
  }
  return real.length ? 1 : 0;
}

process.exit(main(process.argv.slice(2)));
