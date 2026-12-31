// 运行时副作用：中继调用、自动巡群、定时提醒、值班表、自动留档、日报、常驻守护、群浏览器、群桥。
// 这些逻辑会 spawn 子进程或改文件系统，全部按 config.paths（群目录内）定位脚本。
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";

const WEEK_CN = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// 值班名单：巡群只呼叫在岗中继；空数组 = 全员休息（人类值守模式）
export function relayActiveKeys(app) {
  const { settings, members } = app.store.state;
  const keys = members.filter(m => m.relay).map(m => (m.key && m.key.trim()) ? m.key.trim() : String(m.name || "").toLowerCase());
  if (!Array.isArray(settings.activeRelays)) return keys.slice();
  return keys.filter(k => settings.activeRelays.includes(k));
}

export function dutyStatus(app) {
  const { settings } = app.store.state;
  const now = new Date();
  const wd = String(now.getDay());
  return {
    plan: settings.dutyPlan,
    applyHour: Number(settings.dutyApplyHour ?? 6),
    appliedDate: settings.dutyAppliedDate || null,
    todayWeekday: WEEK_CN[now.getDay()],
    todayPlan: (settings.dutyPlan && settings.dutyPlan[wd] !== undefined) ? settings.dutyPlan[wd] : null,
  };
}

// 定时值班表：每天 dutyApplyHour 点自动切班（当天只切一次）
export function applyScheduledDuty(app) {
  const { settings, members } = app.store.state;
  try {
    if (!settings.dutyPlan) return;
    const now = new Date();
    const wd = String(now.getDay());
    const plan = settings.dutyPlan[wd];
    if (!Array.isArray(plan)) return;
    if (now.getHours() < Number(settings.dutyApplyHour ?? 6)) return;
    const today = todayStr(now);
    if (settings.dutyAppliedDate === today) return;
    const valid = members.filter(m => m.relay).map(m => m.key || String(m.name || ""));
    const cleaned = [...new Set(plan.filter(k => valid.includes(k)))];
    settings.activeRelays = cleaned;
    settings.dutyAppliedDate = today;
    app.store.saveSettings();
    console.log(`[值班表] ${today}（${WEEK_CN[now.getDay()]}）已按排班切班 → ${cleaned.length ? cleaned.join("、") : "（全员休息，人类值守）"}`);
  } catch (e) {
    console.log("[值班表] 出错: " + (e && e.message || e));
  }
}

// ===== 中继执行 =====
const relayBusy = new Set();
let anyRelayRunning = false;

export function isRelayBusy(key) { return relayBusy.has(key); }

export function runRelay(app, key) {
  if (anyRelayRunning || relayBusy.has(key)) {
    return Promise.resolve({ ok: false, error: "中继正在忙，稍后再试" });
  }
  const script = app.config.paths.relayScript;
  if (!existsSync(script)) {
    return Promise.resolve({ ok: false, error: "群目录里没有中继脚本" });
  }
  relayBusy.add(key);
  anyRelayRunning = true;
  return new Promise(resolve => {
    const p = spawn(app.config.nodeBin, [script, key], { cwd: app.config.groupDir });
    let out = "", err = "";
    const kill = setTimeout(() => { try { p.kill(); } catch { /* 已退出 */ } }, 240000);
    p.stdout.on("data", d => out += d);
    p.stderr.on("data", d => err += d);
    p.on("error", e => {
      clearTimeout(kill);
      relayBusy.delete(key);
      anyRelayRunning = false;
      resolve({ ok: false, error: String(e && e.message || e) });
    });
    p.on("close", code => {
      clearTimeout(kill);
      relayBusy.delete(key);
      anyRelayRunning = false;
      resolve({ ok: code === 0, output: (out + err).slice(-600) });
    });
  });
}

// ===== 自动巡群 =====
export function pendingFor(app, key, name) {
  const msgs = app.store.parseInbox();
  const lastId = app.store.relayLastId(key);
  return msgs.filter(x =>
    x.id > lastId &&
    x.from !== name &&
    !x.from.includes(name) &&
    (x.to.includes("全员") || x.body.includes("@" + name)));
}

// 末尾连续「AI → 全员」消息数；到顶休会
export function aiChainLength(app) {
  const names = app.store.members.filter(m => m.relay).map(m => m.name);
  const msgs = app.store.parseInbox();
  let chain = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (names.includes(m.from) && m.to.includes("全员")) chain++;
    else break;
  }
  return chain;
}

// 自动留档：inbox 条数超阈值时把旧消息搬进历史存档（脚本在群目录内）
export async function maybeAutoArchive(app) {
  const { settings, state } = app.store;
  try {
    const msgs = app.store.parseInbox();
    const at = Number(settings.autoArchiveAt), keep = Number(settings.autoArchiveKeep);
    if (!(msgs.length >= at)) return;
    if (msgs.length <= keep) return;
    if (Date.now() - state.lastArchiveAt < 60000) return;
    const script = app.config.paths.archiveScript;
    if (!existsSync(script)) {
      console.log("[自动留档] 群目录里没有留档脚本，跳过");
      return;
    }
    state.lastArchiveAt = Date.now();
    console.log(`[自动留档] inbox ${msgs.length} 条 ≥ ${at}，自动留档（保留 ${keep} 条活消息）…`);
    await new Promise(resolve => {
      const p = spawn(app.config.nodeBin, [script, "--keep", String(keep)], { cwd: app.config.groupDir });
      let out = "";
      const t = setTimeout(() => { try { p.kill(); } catch { /* 已退出 */ } }, 30000);
      p.stdout.on("data", d => out += d);
      p.stderr.on("data", d => out += d);
      p.on("error", () => { clearTimeout(t); resolve(); });
      p.on("close", code => {
        clearTimeout(t);
        console.log(`[自动留档] 完成（退出码 ${code}）: ${(out.trim().split("\n").slice(-2).join(" | "))}`);
        resolve();
      });
    });
  } catch (e) {
    console.log("[自动留档] 出错: " + (e && e.message || e));
  }
}

let patrolTimer = null;

export function schedulePatrol(app) {
  if (patrolTimer) clearInterval(patrolTimer);
  patrolTimer = null;
  const { settings } = app.store.state;
  if (!settings.autoPatrol) return;
  patrolTimer = setInterval(() => { patrolTick(app).catch(() => {}); }, Math.max(15, Number(settings.patrolIntervalSec) || 90) * 1000);
  patrolTimer.unref();
}

let patrolRunning = false;

// 巡群一轮：定时器（manual=false）与「一键巡群」（manual=true，强制跑完一圈）共用
export async function patrolTick(app, manual = false) {
  if (patrolRunning) return { ok: false, error: "巡群进行中，稍后再点" };
  patrolRunning = true;
  const summary = { ok: true, manual: !!manual, called: [], busySkipped: [], none: [] };
  try {
    await maybeAutoArchive(app);
    const { settings, state } = app.store;
    const chainHit = aiChainLength(app) >= Number(settings.maxAiChain);
    const members = app.store.members;
    const humanSide = [...members.filter(m => !m.relay || m.humanSide).map(m => m.name), "系统"];
    // 待回消息分两堆：人类侧留言或 @点名 = 值得真回；AI 广播 = 只需推进游标
    const scanKeys = relayActiveKeys(app);
    let actionable = false, skippable = false;
    for (const m of members.filter(x => x.relay && scanKeys.includes(x.key))) {
      for (const x of pendingFor(app, x.key, m.name)) {
        if (humanSide.includes(x.from) || x.body.includes("@" + m.name)) actionable = true;
        else skippable = true;
      }
    }
    if (chainHit && !actionable && !skippable) {
      if (!manual) {
        if (!state.patrolPaused) console.log("[巡群] AI 圆桌已达链长上限，休会等人类发话");
        state.patrolPaused = true;
        return { ...summary, paused: true };
      }
      state.patrolPaused = false;
    } else if (chainHit && !actionable && skippable) {
      console.log("[巡群] 链长虽触顶，但只剩可跳过的 AI 广播 → 呼叫一轮推进游标（不调 LLM）");
      state.patrolPaused = false;
    } else if (chainHit && actionable) {
      console.log("[巡群] 链长虽已触顶，但队列里有人类/@点名待回 → 继续呼叫");
      state.patrolPaused = false;
    }
    if (state.patrolPaused) console.log("[巡群] 检测到人类发话，圆桌复会");
    state.patrolPaused = false;
    const activeKeys = relayActiveKeys(app);
    for (const m of members.filter(x => x.relay && activeKeys.includes(x.key))) {
      if (relayBusy.has(m.key)) { summary.busySkipped.push(m.name); continue; }
      if (pendingFor(app, m.key, m.name).length > 0) {
        console.log(`[巡群] 检测到 ${m.name} 有待回消息，自动呼叫中继…`);
        summary.called.push(m.name);
        const r = await runRelay(app, m.key);
        console.log(`[巡群] ${m.name} 中继结果: ok=${r.ok}${r.output ? " | " + r.output.split("\n").filter(Boolean).slice(-1)[0] : ""}`);
      } else {
        summary.none.push(m.name);
      }
    }
    return summary;
  } finally {
    patrolRunning = false;
  }
}

// ===== 定时提醒 =====
export async function checkReminders(app) {
  const { reminders, state } = app.store;
  try {
    const nowMs = Date.now();
    const keep = [];
    for (const r of reminders.list) {
      if (nowMs < r.dueAtMs) { keep.push(r); continue; }
      if (nowMs - r.dueAtMs > 12 * 60000) { console.log(`[定时提醒] 过期跳过 #${r.id}`); continue; }
      const msg = `⏰ 提醒（${r.by} 设定${r.daily ? "·每天" : ""}）：${r.text}`;
      try {
        await app.store.appendMessage("系统", r.to, msg);
        console.log(`[定时提醒] 🔔 已播报 #${r.id} → ${r.to}「${r.text}」`);
      } catch (e) {
        keep.push(r);
        console.log(`[定时提醒] 播报失败 #${r.id}: ${e && e.message || e}`);
        continue;
      }
      if (r.daily) { r.dueAtMs = app.store.nextDueAtMs(r.hour, r.minute, Date.now() + 60000); keep.push(r); }
    }
    reminders.list = keep;
    app.store.saveReminders();
  } catch (e) { console.log("[定时提醒] 调度出错: " + (e && e.message || e)); }
}

// ===== 日报 =====
export async function buildDailyReport(app, day = todayStr()) {
  const store = app.store;
  const msgs = store.parseInbox();
  const dayStart = new Date(`${day}T00:00:00`).getTime();
  const dayMsgs = msgs.filter(m => (store.tsOf(m.id, m.time) || 0) >= dayStart);
  const bySender = {};
  for (const m of dayMsgs) bySender[m.from] = (bySender[m.from] || 0) + 1;
  const { members: statMembers, totals: statTotals } = store.readStatsSince(dayStart);
  const pins = Object.keys(store.meta.pins || {}).length;
  let archCount = 0, backups = 0;
  try {
    if (existsSync(app.config.paths.archiveRoot)) archCount = readdirSync(app.config.paths.archiveRoot).filter(f => f.endsWith(".md")).length;
  } catch { /* ignore */ }
  try { backups = store.listAutoBackups().length; } catch { /* ignore */ }
  let daemon = { alive: false };
  try {
    const r = await fetch(app.config.daemonUrl, { signal: AbortSignal.timeout(1500) });
    if (r.ok) daemon = { alive: true, ...(await r.json()) };
  } catch { /* 守护未起 */ }
  const piFiles = [];
  try {
    const d = join(app.config.groupDir, "pi会话");
    if (existsSync(d)) {
      for (const f of readdirSync(d)) if (f.endsWith(".jsonl")) piFiles.push([f.replace(/^.*_/, "").replace(/\.jsonl$/, ""), statSync(join(d, f)).size]);
    }
  } catch { /* ignore */ }
  const senderLine = Object.entries(bySender).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ") || "（无）";
  const memberLines = Object.values(statMembers).map(s =>
    `- ${s.name}：回话 ${s.replies} · 跳过广播 ${s.skipped} · 运行 ${s.runs} 轮 · 休会 ${s.guard}`
  ).join("\n") || "- （今日暂无巡群记录）";
  const recent = dayMsgs.slice(-5).map(m => `- #${m.id} ${m.time} ${m.from}→${m.to}：${String(m.body).replace(/\s+/g, " ").slice(0, 80)}`).join("\n") || "- （今日无消息）";
  const text = `# 🌊 Group Chat 日报 · ${day}

> 自动生成：群聊服务日报器｜数据：inbox + 巡群记账 + 会话/存档/备份状态

## 一、消息
- 今日消息 **${dayMsgs.length}** 条（信箱现存 ${msgs.length} 条，最新 #${msgs.length ? msgs[msgs.length - 1].id : 0}）
- 发言分布：${senderLine}

## 二、巡群
- 合计：运行 ${statTotals.runs} 轮 · 真回话 **${statTotals.replies}** 次 · 跳过 AI 广播 ${statTotals.skipped} 条 · 休会 ${statTotals.guard} 次
${memberLines}

## 三、Token 量（字符口径，中文≈1.5 字符/token）
- 提示字符 ≈ ${statTotals.promptChars}（≈ ${Math.round(statTotals.promptChars / 1.5)} tokens）
- 回话字符 ≈ ${statTotals.replyChars}（≈ ${Math.round(statTotals.replyChars / 1.5)} tokens）

## 四、系统状态
- 常驻会话：ACP 守护 ${daemon.alive ? `运行中（PID ${daemon.pid}）` : "未运行"}；成员会话 ${daemon.sessions ? Object.keys(daemon.sessions).join("、") || "无" : "无"}
- pi 持久会话：${piFiles.length ? piFiles.map(([n, b]) => `${n} ${(b / 1024).toFixed(1)}KB`).join("、") : "无"}
- 历史存档 ${archCount} 份 · 自动备份 ${backups} 份 · 收藏置顶 ${pins} 条 · 待播报提醒 ${reminders.list.length} 条

## 五、今日掠影（最后 5 条）
${recent}

---
*本日报由值班调度器自动生成；要改时间或关掉：设置里 dailyReportHour / dailyReport。*
`;
  const dir = join(app.config.paths.notesDir, "日报");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `日报-${day}.md`);
  writeFileSync(file, text, "utf8");
  const rel = `共享资料区\\日报\\日报-${day}.md`;
  console.log(`[日报] 已生成 ${rel}（今日消息 ${dayMsgs.length} 条 · 回话 ${statTotals.replies} 次 · 跳过 ${statTotals.skipped} 条）`);
  return { file, rel, summary: `📰 Group Chat 日报已生成：${rel}｜今日消息 ${dayMsgs.length} 条 · 真回话 ${statTotals.replies} 次 · 跳过广播 ${statTotals.skipped} 条 · 休会 ${statTotals.guard} 次` };
}

export async function checkDailyReport(app) {
  const { settings } = app.store.state;
  try {
    if (!settings.dailyReport) return;
    const now = new Date();
    const today = todayStr(now);
    if (settings.dailyReportLastDate === today) return;
    if (now.getHours() < Number(settings.dailyReportHour ?? 22)) return;
    const { rel, summary } = await buildDailyReport(app, today);
    settings.dailyReportLastDate = today;
    app.store.saveSettings();
    const owner = app.store.members.find(m => m && m.owner);
    await app.store.appendMessage("系统", owner ? owner.name : "owner", summary);
    console.log(`[日报] 已播报：${rel}`);
  } catch (e) {
    console.log("[日报] 出错: " + (e && e.message || e));
  }
}

// ===== 常驻会话守护 =====
export async function ensureDshDaemon(app) {
  try {
    const r = await fetch(app.config.daemonUrl, { signal: AbortSignal.timeout(1500) });
    if (r.ok) { console.log("[常驻] 常驻会话守护进程已在运行"); return true; }
  } catch { /* 没起就拉起来 */ }
  if (!app.config.autoStartDaemon) return false;
  const script = app.config.paths.daemonScript;
  if (!existsSync(script)) { console.log("[常驻] 群目录里没有守护脚本，跳过拉起"); return false; }
  try {
    const p = spawn(app.config.nodeBin, [script], { cwd: app.config.groupDir, detached: true, stdio: "ignore" });
    p.unref();
    console.log("[常驻] 已拉起常驻会话守护进程");
    return true;
  } catch (e) {
    console.log("[常驻] 拉起失败: " + (e && e.message || e));
    return false;
  }
}

// ===== 群专属浏览器 =====
export function resolveEdgeBin(app) {
  if (app.config.edgeBin && existsSync(app.config.edgeBin)) return app.config.edgeBin;
  const candidates = [];
  if (process.env.PROGRAMFILES) candidates.push(join(process.env.PROGRAMFILES, "Microsoft", "Edge", "Application", "msedge.exe"));
  if (process.env["PROGRAMFILES(X86)"]) candidates.push(join(process.env["PROGRAMFILES(X86)"], "Microsoft", "Edge", "Application", "msedge.exe"));
  if (process.env.LOCALAPPDATA) candidates.push(join(process.env.LOCALAPPDATA, "Microsoft", "Edge", "Application", "msedge.exe"));
  for (const c of candidates) if (existsSync(c)) return c;
  return "";
}

async function cdpAlive(base) {
  try {
    const v = await (await fetch(base + "/json/version", { signal: AbortSignal.timeout(1200) })).json();
    return !!(v && v.webSocketDebuggerUrl);
  } catch { return false; }
}

export async function ensureGroupBrowser(app) {
  if (await cdpAlive("http://127.0.0.1:9223")) { console.log("[浏览器] 群专属浏览器在线（9223）"); return true; }
  if (await cdpAlive("http://127.0.0.1:9222")) { console.log("[浏览器] 群专属未起，暂用共用浏览器（9222）"); return true; }
  if (!app.config.autoStartBrowser) return false;
  const bin = resolveEdgeBin(app);
  if (!bin) { console.log("[浏览器] 没找到可用浏览器可执行文件，跳过拉起"); return false; }
  try {
    const profile = app.config.paths.browserProfileDir;
    mkdirSync(profile, { recursive: true });
    const p = spawn(bin, [
      "--remote-debugging-port=9223", `--user-data-dir=${profile}`,
      "--no-first-run", "--no-default-browser-check", "--new-window", `http://127.0.0.1:${app.config.port}/`,
    ], { detached: true, stdio: "ignore" });
    p.unref();
    console.log("[浏览器] 已拉起群专属浏览器（127.0.0.1:9223）");
    return true;
  } catch (e) {
    console.log("[浏览器] 拉起失败: " + (e && e.message || e));
    return false;
  }
}

// ===== 外部软件侧群桥 =====
export function kimiBridgeAlive(app) {
  try {
    const pid = Number(readFileSync(join(app.config.groupDir, ".kimi桥.pid"), "utf8").trim());
    if (!pid) return false;
    process.kill(pid, 0); // 只探活
    return true;
  } catch { return false; }
}

export function startKimiBridge(app, force = false) {
  const pidFile = join(app.config.groupDir, ".kimi桥.pid");
  if (!existsSync(join(app.config.groupDir, ".kimi通道.json"))) {
    console.log("[群桥] 未配置 .kimi通道.json，跳过");
    return false;
  }
  if (kimiBridgeAlive(app)) {
    if (!force) { console.log("[群桥] 已在运行"); return true; }
    try { process.kill(Number(readFileSync(pidFile, "utf8").trim())); } catch { /* 已经不在了 */ }
    try { rmSync(pidFile, { force: true }); } catch { /* 忽略 */ }
  }
  const script = app.config.paths.kimiBridgeScript;
  if (!existsSync(script)) { console.log("[群桥] 群目录里没有群桥脚本，跳过"); return false; }
  try {
    const p = spawn(process.execPath, [script], { cwd: app.config.groupDir, detached: true, stdio: "ignore" });
    p.unref();
    writeFileSync(pidFile, String(p.pid), "utf8");
    console.log(`[群桥] 已拉起（pid ${p.pid}）：外部软件群 ⇄ inbox`);
    return true;
  } catch (e) {
    console.log("[群桥] 拉起失败: " + (e && e.message || e));
    return false;
  }
}
