// 配置解析：群目录、端口、Node 运行时、密钥来源。
// 优先级：命令行参数 > 环境变量 > 安全默认值。
// 默认群目录永远是仓库内的 demo/（合成样例），绝不指向任何真实群目录。
// 所有派生路径都挂在群目录下，不再使用指向群目录之外的 ".." 相对路径。
import { resolve, join, dirname, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SERVER_DIR, "..");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--group" || a === "--group-dir") out.group = argv[++i];
    else if (a.startsWith("--group=")) out.group = a.slice("--group=".length);
    else if (a === "--port") out.port = argv[++i];
    else if (a.startsWith("--port=")) out.port = a.slice("--port=".length);
  }
  return out;
}

// 相对 --group：先按当前工作目录解析；当前目录没有但仓库里有同名目录时，回退到仓库内目录。
function resolveGroupDir(raw, cwd) {
  if (!raw) return join(REPO_ROOT, "demo");
  if (isAbsolute(raw)) return resolve(raw);
  const fromCwd = resolve(cwd, raw);
  if (existsSync(fromCwd)) return fromCwd;
  const fromRepo = resolve(REPO_ROOT, raw);
  if (existsSync(fromRepo)) return fromRepo;
  return fromCwd;
}

export function loadConfig({ argv = process.argv.slice(2), env = process.env, cwd = process.cwd() } = {}) {
  const args = parseArgs(argv);
  const groupDir = resolveGroupDir(String(args.group || env.GROUP_CHAT_GROUP_DIR || ""), cwd);
  const homeDir = env.USERPROFILE || env.HOME || "";

  // 接口密钥：只认环境变量。不再内置任何默认密钥文件路径（旧的 （旧的默认密钥路径已移除） 默认值已移除）。
  // GROUP_CHAT_KEY_FILE 是运维显式指定的密钥文件路径（可选）。
  const apiKeyFile = String(env.GROUP_CHAT_KEY_FILE || "");
  let apiKey = String(env.GROUP_CHAT_API_KEY || "").trim();
  if (!apiKey && apiKeyFile) {
    try { apiKey = readFileSync(apiKeyFile, "utf8").trim(); } catch { apiKey = ""; }
  }

  return {
    repoRoot: REPO_ROOT,
    groupDir,
    homeDir,
    // Node 运行时：环境变量优先，否则用当前进程自带的 node
    nodeBin: String(env.GROUP_CHAT_NODE || env.KIMI_DESKTOP_RUNTIME_NODE || process.execPath),
    port: Number(args.port || env.PORT || 8791),
    apiKey,
    apiKeyFile,
    // fail-closed：没配密钥时写操作默认拒绝，除非显式放行
    allowNoAuth: env.GROUP_CHAT_ALLOW_NO_AUTH === "1",
    editWindowMin: Math.max(1, Number(env.EDIT_WINDOW_MIN || 30)),
    maxBodyBytes: Number(env.GROUP_CHAT_MAX_BODY || 2 * 1024 * 1024),
    autoStartDaemon: env.GROUP_CHAT_AUTOSTART_DAEMON !== "0",
    autoStartBrowser: env.GROUP_CHAT_AUTOSTART_BROWSER !== "0",
    daemonUrl: String(env.GROUP_CHAT_DAEMON_URL || "http://127.0.0.1:8795/status"),
    mcodeCli: String(env.MCODE_CLI || ""),
    mcodeConfigDir: String(env.MCODE_CONFIG_DIR || join(groupDir, ".mcode")),
    kimiCli: String(env.KIMI_IM_CLI || (homeDir ? join(homeDir, ".local", "bin", "kimiim-cli.exe") : "")),
    edgeBin: String(env.GROUP_CHAT_EDGE_BIN || ""),
    paths: {
      inbox: join(groupDir, "inbox.md"),
      metaFile: join(groupDir, ".chat-meta.json"),
      settingsFile: join(groupDir, ".chat-settings.json"),
      remindersFile: join(groupDir, ".reminders.json"),
      membersFile: join(groupDir, "members.json"),
      statsFile: join(groupDir, ".relay-stats.jsonl"),
      relayScript: join(groupDir, "中继-pi.mjs"),
      archiveScript: join(groupDir, "留档.mjs"),
      daemonScript: join(groupDir, "dsh常驻.mjs"),
      kimiBridgeScript: join(groupDir, "kimi桥.mjs"),
      // 归档 / 导出 / 资料区一律在群目录内部
      archiveRoot: join(groupDir, "archive"),
      exportDir: join(groupDir, "导出"),
      notesDir: join(groupDir, "共享资料区"),
      sandboxDir: join(groupDir, "agent沙盒"),
      lockDir: join(groupDir, ".inbox.lock"),
      browserProfileDir: join(groupDir, "浏览器档案"),
      logFile: join(REPO_ROOT, "server.log"),
    },
  };
}

// 群目录与信箱骨架：目录不存在就建，inbox.md 缺失就补一个空头。
export function ensureGroupDir(config) {
  if (!existsSync(config.groupDir)) mkdirSync(config.groupDir, { recursive: true });
  if (!existsSync(config.paths.inbox)) writeFileSync(config.paths.inbox, "# Inbox\n\n", "utf8");
  return config.groupDir;
}
