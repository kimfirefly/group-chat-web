// 数据层：信箱协议（inbox.md）解析与写入、元数据、成员名册、设置、提醒、归档、导出、搜索、巡群记账。
// 约定：所有落盘路径都来自 config.paths（群目录内部），不再出现任何指向群目录之外的 ".." 相对路径。
import {
  readFileSync, writeFileSync, appendFileSync, existsSync, statSync,
  readdirSync, mkdirSync, copyFileSync, rmSync,
} from "node:fs";
import { join, basename, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { withInboxLock } from "./lock.js";

export const nowStamp = () => new Date().toLocaleString("zh-CN", { hour12: false });

// 内置兜底名册：通用占位名，不含任何真实人名。
// 名册优先读群目录里的 members.json，读不到才用这份兜底。
export const DEFAULT_MEMBERS = [
  { key: "agent-a", name: "agent-a", role: "implementer" },
  { key: "agent-b", name: "agent-b", role: "implementer" },
  { key: "owner", name: "owner", role: "project owner", owner: true },
];

export const DEFAULT_SETTINGS = {
  autoPatrol: true, patrolIntervalSec: 90, maxAiChain: 6,
  autoArchiveKeep: 40, autoArchiveAt: 150, activeRelays: null,
  dutyPlan: null, dutyApplyHour: 6, dutyAppliedDate: "",
  dailyReport: true, dailyReportHour: 22, dailyReportLastDate: "",
  browserCdp: null,
};

const BACKUP_PREFIX = ".backup-auto-";
const NOTE_NAME_RE = /^[\w\-\u4e00-\u9fa5（）() ]{1,40}\.(md|txt)$/i;

function readJson(file, fallback) {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch { return fallback; }
}

// ===== 名册 =====
export function slug(s) {
  return String(s || "").trim().toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "member";
}

// 成员 key：名册里写了 key 就用 key，没写就由 name 派生（兼容最小 schema）。
export function memberKey(m) {
  if (m && typeof m.key === "string" && m.key.trim()) return m.key.trim();
  return slug((m && m.name) || "");
}
export function isRelayMember(m) { return !!(m && m.relay); }
export function isHumanSide(m) {
  if (!m) return false;
  if (m.humanSide !== undefined) return !!m.humanSide;
  return !isRelayMember(m);
}
export function loadMembers(file) {
  try {
    const cfg = JSON.parse(readFileSync(file, "utf8"));
    if (Array.isArray(cfg.members) && cfg.members.length) return cfg.members;
  } catch { /* 名册缺失或坏掉 → 用内置兜底 */ }
  return DEFAULT_MEMBERS.map(m => ({ ...m }));
}
export function relayKeys(members) { return members.filter(isRelayMember).map(memberKey); }
export function humanSideNames(members) { return [...members.filter(isHumanSide).map(m => m.name), "系统"]; }
export function ownerName(members) {
  const o = members.find(m => m && m.owner);
  return o ? o.name : "owner";
}
export function mentionNames(members, body) {
  if (!body) return [];
  return members.map(m => m.name).filter(n => body.includes("@" + n));
}

// 谁能改/撤：本人；群主（members.json 里 owner:true）可代管其他人类侧成员的消息。
export function canManage(members, msg, byName) {
  if (!msg || !byName) return false;
  if (msg.from === byName) return true;
  const owner = members.find(m => m && m.name === byName && m.owner);
  if (!owner) return false;
  const from = members.find(m => m && m.name === msg.from);
  return !!from && isHumanSide(from);
}

// ===== 信箱协议 =====
// 消息头格式：## #编号 | 显示时间 | 发言人 → 收件人
export function parseMsgs(text) {
  const msgs = [];
  const re = /^## #(\d+) \| ([^|]+) \| (.+?) → (.+)$/gm;
  let m;
  while ((m = re.exec(text))) {
    const bodyStart = m.index + m[0].length;
    const next = text.indexOf("\n## #", bodyStart);
    const body = text.slice(bodyStart, next === -1 ? undefined : next).trim();
    msgs.push({ id: +m[1], time: m[2].trim(), from: m[3].trim(), to: m[4].trim(), body });
  }
  return msgs;
}
export function nextId(msgs) { return msgs.length ? Math.max(...msgs.map(x => x.id)) + 1 : 1; }

// 防呆：不让正文注入新的消息头破坏协议
export function sanitizeBody(text) {
  return String(text || "").split("\n").map(line =>
    /^#{1,6}\s/.test(line) ? "> " + line : line
  ).join("\n").trim();
}
export function parseDisplayTime(s) {
  const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{1,2}):(\d{1,2})$/.exec(String(s));
  if (!m) return Date.now();
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

export function createStore(config) {
  const P = config.paths;

  const state = {
    members: loadMembers(P.membersFile),
    meta: readJson(P.metaFile, {}),
    settings: { ...DEFAULT_SETTINGS, ...readJson(P.settingsFile, {}) },
    reminders: (() => {
      const r = readJson(P.remindersFile, {});
      return { list: Array.isArray(r.list) ? r.list : [], seq: Number(r.seq) || 0 };
    })(),
    patrolPaused: false,
    lastArchiveAt: 0,
  };

  function saveMeta() {
    try { writeFileSync(P.metaFile, JSON.stringify(state.meta, null, 2), "utf8"); } catch { /* 只读环境静默 */ }
  }
  function saveSettings() {
    try { writeFileSync(P.settingsFile, JSON.stringify(state.settings, null, 2), "utf8"); } catch { /* 只读环境静默 */ }
  }
  function saveReminders() {
    try { writeFileSync(P.remindersFile, JSON.stringify(state.reminders, null, 2), "utf8"); } catch { /* 只读环境静默 */ }
  }

  // 消息发出时刻：优先用发送时登记的 ts，缺省回填自显示时间
  function tsOf(id, timeStr) {
    if (!state.meta.ts) state.meta.ts = {};
    if (state.meta.ts[id]) return state.meta.ts[id];
    state.meta.ts[id] = parseDisplayTime(timeStr);
    saveMeta();
    return state.meta.ts[id];
  }

  function parseInbox() {
    try { return parseMsgs(readFileSync(P.inbox, "utf8")); } catch { return []; }
  }

  // 追加消息：落盘走跨进程写锁——锁内重读最新 inbox 再追加，杜绝并发互相覆写
  async function appendMessage(from, to, text) {
    return withInboxLock(P.lockDir, () => {
      const current = readFileSync(P.inbox, "utf8");
      const id = nextId(parseMsgs(current));
      const block = `\n## #${id} | ${nowStamp()} | ${from} → ${to}\n${String(text).trim()}\n`;
      writeFileSync(P.inbox, current + block, "utf8");
      if (!state.meta.ts) state.meta.ts = {};
      state.meta.ts[id] = Date.now();
      saveMeta();
      return id;
    });
  }

  // 按 id 重写正文（撤回/编辑共用）；锁内重读定位，防止与并发追加交错
  async function rewriteBlockBody(id, newBody) {
    return withInboxLock(P.lockDir, () => {
      const inbox = readFileSync(P.inbox, "utf8");
      const re = new RegExp(`^## #${id} \\| [^|]+ \\| .+? → .+$`, "m");
      const hm = re.exec(inbox);
      if (!hm) return false;
      const bodyStart = hm.index + hm[0].length;
      const next = inbox.indexOf("\n## #", bodyStart);
      const bodyEnd = next === -1 ? inbox.length : next;
      const newText = inbox.slice(0, hm.index) + hm[0] + "\n" + sanitizeBody(newBody) + "\n" + inbox.slice(bodyEnd);
      writeFileSync(P.inbox, newText, "utf8");
      return true;
    });
  }

  // ===== 已读状态 =====
  // 中继成员的已读 = 各自 .relay-state-<key>.json 的 readId（留档校准过 lastId 时取大）
  function relayStatePath(key) { return join(config.groupDir, `.relay-state-${key}.json`); }
  function relayReadId(key) {
    try {
      const s = JSON.parse(readFileSync(relayStatePath(key), "utf8"));
      return Math.max(Number(s.readId) || 0, Number(s.lastId) || 0);
    } catch { return 0; }
  }
  function relayLastId(key) {
    try { return Number(JSON.parse(readFileSync(relayStatePath(key), "utf8")).lastId) || 0; } catch { return 0; }
  }
  function readMap() {
    const map = {};
    for (const m of state.members) {
      const k = memberKey(m);
      map[k] = isRelayMember(m) ? relayReadId(k) : Number(state.meta.read && state.meta.read[k]) || 0;
    }
    return map;
  }

  // ===== 定时提醒 =====
  function nextDueAtMs(hh, mm, fromMs) {
    const d = new Date(fromMs);
    d.setHours(hh, mm, 0, 0);
    if (d.getTime() <= fromMs) d.setDate(d.getDate() + 1); // 已过点 → 顺延一天
    return d.getTime();
  }
  // 语法：(每天)?HH:MM/点/时 提醒(我|大家|全群)?：内容
  function addRemindersFromText(text, by) {
    if (!text) return 0;
    const re = /(每天)?\s*(\d{1,2})\s*[:点时]\s*(\d{1,2})?\s*分?\s*提醒\s*([我大家全群]+)?[：:，,]?\s*([^\n]*)/g;
    let m, added = 0;
    while ((m = re.exec(text))) {
      const hh = +m[2], mm = +(m[3] || 0);
      if (!(hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59)) continue;
      const daily = !!m[1];
      const targetRaw = m[4] || "";
      const to = (targetRaw.includes("大") || targetRaw.includes("全")) ? "全员" : by;
      const content = (m[5] || "").trim().replace(/[。！!？?，,\s]+$/, "");
      state.reminders.seq += 1;
      state.reminders.list.push({
        id: state.reminders.seq, hour: hh, minute: mm,
        dueAtMs: nextDueAtMs(hh, mm, Date.now()),
        text: content || "（定时提醒）", to, by, daily: !!daily,
      });
      added++;
      console.log(`[定时提醒] 已登记 #${state.reminders.seq}：${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")} ${daily ? "每天 " : ""}→${to}「${content || "（定时提醒）"}」(by ${by})`);
    }
    if (added) saveReminders();
    return added;
  }

  // ===== 共享资料区（便签）=====
  function noteResolve(name) {
    const n = String(name || "");
    if (!NOTE_NAME_RE.test(n)) return null;
    const p = resolve(P.notesDir, n);
    if (p !== P.notesDir && !p.startsWith(P.notesDir + "\\") && !p.startsWith(P.notesDir + "/")) return null;
    return p;
  }
  async function appendNote(name, by, text) {
    return withInboxLock(P.lockDir, () => {
      mkdirSync(P.notesDir, { recursive: true });
      const p = noteResolve(name);
      const block = `\n\n---\n\n### ✍️ ${by} · ${nowStamp()}\n${text}\n`;
      appendFileSync(p, block, "utf8");
      return { name: basename(p), content: readFileSync(p, "utf8").slice(0, 200 * 1024) };
    });
  }

  // ===== 自动备份 =====
  function listAutoBackups() {
    try { return readdirSync(config.groupDir).filter(f => f.startsWith(BACKUP_PREFIX)).sort(); } catch { return []; }
  }
  async function makeAutoBackup(reason) {
    try {
      const p2 = n => String(n).padStart(2, "0");
      const d = new Date();
      const name = `${BACKUP_PREFIX}${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
      const dir = join(config.groupDir, name);
      mkdirSync(dir, { recursive: true });
      // inbox 在写锁内整体快照，避免抄到半截消息
      await withInboxLock(P.lockDir, () => {
        writeFileSync(join(dir, "inbox.md"), readFileSync(P.inbox, "utf8"), "utf8");
      });
      for (const f of [P.metaFile, P.settingsFile, P.membersFile]) {
        try { if (existsSync(f)) copyFileSync(f, join(dir, basename(f))); } catch { /* 单个文件失败不影响整体 */ }
      }
      for (const f of readdirSync(config.groupDir)) {
        if (f.startsWith(".relay-state") && f.endsWith(".json")) {
          try { copyFileSync(join(config.groupDir, f), join(dir, f)); } catch { /* 同上 */ }
        }
      }
      const all = listAutoBackups();
      while (all.length > 7) {
        const old = join(config.groupDir, all.shift());
        try { rmSync(old, { recursive: true, force: true }); } catch { /* 删除失败忽略 */ }
      }
      console.log(`[自动备份] ${reason} -> ${name}（当前保留 ${Math.min(all.length, 7)} 份，最多 7 份）`);
      return name;
    } catch (e) {
      console.log("[自动备份] 失败: " + (e && e.message || e));
      return null;
    }
  }

  // ===== 搜索（活信箱 + 历史存档）=====
  function scanFileForQuery(filePath, sourceLabel, q) {
    let text;
    try { text = readFileSync(filePath, "utf8"); } catch { return []; }
    const out = [];
    const re = /^## #(\d+) \| ([^|]+) \| (.+?) → (.+)$/gm;
    let m;
    while ((m = re.exec(text))) {
      const bodyStart = m.index + m[0].length;
      const next = text.indexOf("\n## #", bodyStart);
      const body = text.slice(bodyStart, next === -1 ? undefined : next).trim();
      const hay = (m[3] + " " + m[4] + " " + body).toLowerCase();
      if (hay.includes(q)) out.push({
        source: sourceLabel, id: +m[1], time: m[2].trim(), from: m[3].trim(), to: m[4].trim(), body,
      });
    }
    return out;
  }
  function previewOf(body, needle) {
    const idx = body.toLowerCase().indexOf(needle);
    if (idx < 0) return body.slice(0, 160);
    const start = Math.max(0, idx - 40);
    return (start > 0 ? "…" : "") + body.slice(start, idx + needle.length + 80) + "…";
  }
  function searchAll(q, limit) {
    const needle = String(q).trim().toLowerCase();
    if (!needle) return [];
    const hits = [];
    const live = scanFileForQuery(P.inbox, "信箱（活）", needle);
    for (const h of live) { h.preview = previewOf(h.body, needle); hits.push(h); }
    try {
      if (existsSync(P.archiveRoot)) {
        for (const f of readdirSync(P.archiveRoot).sort()) {
          if (!f.endsWith(".md")) continue;
          for (const h of scanFileForQuery(join(P.archiveRoot, f), `存档:${f}`, needle)) {
            h.preview = previewOf(h.body, needle);
            hits.push(h);
          }
        }
      }
    } catch { /* 存档不可读则只搜活信箱 */ }
    hits.sort((a, b) => b.id - a.id);
    return hits.slice(0, Math.max(1, Number(limit) || 300));
  }

  // ===== 批量导出（信箱 + 全档 + 资料目录 → zip）=====
  // 安全加固：导出/复制目录时跳过敏感文件——点开头（状态/备份/锁目录）、*.local、members.json
  function isSensitiveEntry(name) {
    return name.startsWith(".") || /\.local$/i.test(name) || name === "members.json";
  }
  function copyDirRecursive(src, dest) {
    if (!existsSync(src)) return 0;
    mkdirSync(dest, { recursive: true });
    let n = 0;
    for (const entry of readdirSync(src, { withFileTypes: true })) {
      if (isSensitiveEntry(entry.name)) continue;
      const s = join(src, entry.name), d = join(dest, entry.name);
      if (entry.isDirectory()) n += copyDirRecursive(s, d);
      else { copyFileSync(s, d); n++; }
    }
    return n;
  }
  function buildExport() {
    const now = new Date();
    const p2 = n => String(n).padStart(2, "0");
    const name = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}${p2(now.getSeconds())}-group-chat-导出`;
    const dir = join(P.exportDir, name);
    mkdirSync(dir, { recursive: true });
    const info = [];
    // 1) 活信箱原文
    copyFileSync(P.inbox, join(dir, "1-信箱-inbox.md")); info.push("1-信箱-inbox.md（活消息原文）");
    // 2) 全部记录（活 + 历史存档按序拼接）
    let all = "# 🌊 Group Chat · 全部聊天记录导出\n\n> 导出时间: " + nowStamp() + " · 生成: 群聊网页版 /api/export\n\n";
    all += "## 一、活信箱（inbox.md）\n\n" + readFileSync(P.inbox, "utf8") + "\n";
    let archCount = 0;
    try {
      if (existsSync(P.archiveRoot)) {
        for (const f of readdirSync(P.archiveRoot).sort()) {
          if (!f.endsWith(".md")) continue;
          all += `\n## 二、历史存档 · ${f}\n\n${readFileSync(join(P.archiveRoot, f), "utf8")}\n`;
          archCount++;
        }
      }
    } catch { /* 忽略 */ }
    writeFileSync(join(dir, "2-全部聊天记录.md"), all, "utf8"); info.push(`2-全部聊天记录.md（活+${archCount} 份存档）`);
    // 3) 结构化 jsonl（含编辑/撤回/提及/已读元数据）
    const lines = [];
    const read = readMap();
    for (const x of parseInbox()) {
      lines.push(JSON.stringify({
        id: x.id, time: x.time, from: x.from, to: x.to, body: x.body,
        ts: tsOf(x.id, x.time),
        edited: state.meta.edits && state.meta.edits[x.id] ? state.meta.edits[x.id] : null,
        recalled: !!(state.meta.recalled && state.meta.recalled[x.id]),
        mentions: mentionNames(state.members, x.body),
        reactions: (state.meta.reactions && state.meta.reactions[x.id]) || {},
        pin: (state.meta.pins && state.meta.pins[x.id]) || null,
        readBy: Object.entries(read).filter(([, v]) => v >= x.id).map(([k]) => k),
      }));
    }
    writeFileSync(join(dir, "3-消息记录.jsonl"), lines.join("\n") + "\n", "utf8");
    info.push(`3-消息记录.jsonl（${lines.length} 条结构化消息）`);
    // 4) 共享资料与沙盒
    for (const sub of [basename(P.notesDir), basename(P.sandboxDir)]) {
      const n = copyDirRecursive(join(config.groupDir, sub), join(dir, sub));
      info.push(`${sub}/（${n} 个文件）`);
    }
    writeFileSync(join(dir, "README-导出说明.txt"),
      "Group Chat 导出包\n" +
      "==============\n" +
      "生成时间: " + nowStamp() + "\n\n内容清单:\n- " + info.join("\n- ") +
      "\n\n已读口径: 中继成员=扫描到该消息（readId），其余成员=网页端浏览游标。\n" +
      "撤回消息在 inbox 中保留编号，正文替换为（消息已撤回）。\n",
      "utf8");
    // 5) 打包 zip（系统 powershell）
    let zipName = null;
    try {
      const z = dir + ".zip";
      const r = spawnSync("powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command",
          `Compress-Archive -Force -LiteralPath '${dir}' -DestinationPath '${z}'`],
        { timeout: 120000, encoding: "utf8" });
      if (r.status === 0 && existsSync(z)) zipName = basename(z);
    } catch { /* zip 失败仍可手取文件夹 */ }
    return { dir: `导出/${name}`, zip: zipName ? `导出/${zipName}` : null };
  }
  function pruneOldExports() {
    try {
      if (!existsSync(P.exportDir)) return;
      const all = readdirSync(P.exportDir).filter(f => f.endsWith(".zip"));
      all.sort();
      while (all.length > 20) { rmSync(join(P.exportDir, all.shift()), { force: true }); }
    } catch { /* 忽略 */ }
  }

  // ===== 巡群记账 =====
  function readStatsSince(sinceMs) {
    const members = {};
    const totals = { runs: 0, replies: 0, skipped: 0, guard: 0, idle: 0, promptChars: 0, replyChars: 0 };
    try {
      if (existsSync(P.statsFile)) {
        for (const line of readFileSync(P.statsFile, "utf8").split(/\r?\n/)) {
          if (!line.trim()) continue;
          let r; try { r = JSON.parse(line); } catch { continue; }
          if (r.ts < sinceMs) continue;
          const s = members[r.member] || (members[r.member] = { name: r.name || r.member, runs: 0, replies: 0, skipped: 0, guard: 0, idle: 0, promptChars: 0, replyChars: 0 });
          s.runs++; s.replies += r.replies || 0; s.skipped += r.skipped || 0;
          s.promptChars += r.promptChars || 0; s.replyChars += r.replyChars || 0;
          if (r.kind === "guard") s.guard++;
          if (r.kind === "idle") s.idle++;
          totals.runs++; totals.replies += r.replies || 0; totals.skipped += r.skipped || 0;
          totals.promptChars += r.promptChars || 0; totals.replyChars += r.replyChars || 0;
          if (r.kind === "guard") totals.guard++;
          if (r.kind === "idle") totals.idle++;
        }
      }
    } catch { /* 无记账文件 */ }
    return { members, totals };
  }

  return {
    state,
    get members() { return state.members; },
    get meta() { return state.meta; },
    get settings() { return state.settings; },
    get reminders() { return state.reminders; },
    get patrolPaused() { return state.patrolPaused; },
    set patrolPaused(v) { state.patrolPaused = !!v; },
    get lastArchiveAt() { return state.lastArchiveAt; },
    set lastArchiveAt(v) { state.lastArchiveAt = v; },
    saveMeta, saveSettings, saveReminders, tsOf, parseInbox,
    appendMessage, rewriteBlockBody,
    relayStatePath, relayReadId, relayLastId, readMap,
    nextDueAtMs, addRemindersFromText,
    noteResolve, appendNote,
    listAutoBackups, makeAutoBackup,
    searchAll, scanFileForQuery, previewOf,
    isSensitiveEntry, copyDirRecursive, buildExport, pruneOldExports,
    readStatsSince,
  };
}
