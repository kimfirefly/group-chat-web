export interface Member {
  key: string;
  name: string;
  role: string;
  emoji: string;
  color: string;
  relay?: boolean;
  relayName?: string;
  /** 群主：可以代管其他人类侧成员的消息（与服务端 canManage 同规则）。 */
  owner?: boolean;
  /** 人类侧成员；不写时按「非中继」判定（与服务端 isHumanSide 同规则）。 */
  humanSide?: boolean;
}

export interface ChatSettings {
  autoPatrol: boolean;
  patrolIntervalSec: number;
  maxAiChain: number;
  patrolPaused?: boolean;
  aiChain?: number;
  editWindowMin?: number;
  // v2.1
  autoArchiveKeep?: number;
  autoArchiveAt?: number;
  // v3：值班名单（key 数组；null = 全员在岗）
  activeRelays?: string[] | null;
  onDuty?: string[];
  // v3.5：定时值班表（键 0-6 = 周日至周六；null = 未启用）与每日切班时刻
  dutyPlan?: Record<string, string[]> | null;
  dutyApplyHour?: number;
  dutyAppliedDate?: string;
}

/**
 * 身份名。
 *
 * 正常来自服务端 members[].name（合成样例是 Alice / Bob / Carol，
 * 内置兜底名册是 agent-a / agent-b / owner）；
 * 服务端没就绪时前端用通用名兜底。前端不硬编码任何真实人名。
 */
export type IdentityName = string;

/** 发送身份（与 IdentityName 同集合，单独留别名方便阅读）。 */
export type SenderName = IdentityName;

/** 消息列表的过滤模式。 */
export type FilterMode = "all" | "unread" | "mention" | "starred";

/** 定时值班表里一天的状态。 */
export interface DutyPlanDay {
  enabled: boolean;
  relays: string[];
}

// v4.4：巡群报表
export interface RelayStat {
  name: string;
  runs: number;
  replies: number;
  skipped: number;
  guard: number;
  idle: number;
  skipRuns: number;
  lastAt: number;
}

export interface StatsInfo {
  ok?: boolean;
  days?: number;
  members?: Record<string, RelayStat>;
  totals?: { runs: number; replies: number; skipped: number; guard: number; idle: number; skipRuns: number };
}

// v4.2：会话状态（常驻 ACP 守护 + pi 持久会话 + 老式一次性会话计数）
export interface SessionsInfo {
  ok?: boolean;
  daemon?: {
    alive?: boolean;
    pid?: number;
    acpAlive?: boolean;
    uptimeSec?: number;
    sessions?: Record<string, string>;
  };
  pi?: { file: string; bytes: number; mtime: number }[];
  legacyOneShotSessions?: number;
}

// v3.4：共享资料区 便签（共享白板）
export interface NoteInfo {
  name: string;
  bytes: number;
  mtime: number;
}

export interface RelayStatus {
  name: string;
  engine?: string | null;
  model?: string | null;
  lastId: number;
  readId: number;
  pending: number;
}

export interface ReminderUpcoming {
  id: number;
  hour: number;
  minute: number;
  text: string;
  to: string;
  by: string;
  daily: boolean;
  dueAtMs: number;
}

// /api/status 响应（字段随服务端版本可选，旧版服务可能缺 v3 字段）
export interface ServerStatus {
  ok?: boolean;
  server?: { pid?: number; uptimeSec?: number; port?: number; editWindowMin?: number };
  inbox?: { count?: number; lastId?: number; bytes?: number };
  patrol?: { autoPatrol?: boolean; intervalSec?: number; aiChain?: number; paused?: boolean; onDuty?: string[] };
  autoArchive?: { keep?: number; triggerAt?: number; lastRunAt?: number };
  members?: { key: string; name: string; role?: string; relay?: boolean; read?: number }[];
  relays?: Record<string, RelayStatus>;
  archive?: { fileCount?: number; latest?: string | null };
  backups?: { count?: number; dirs?: string[] };
  reminders?: { count?: number; upcoming?: ReminderUpcoming[] };
  now?: string;
}

export interface MessageEditInfo {
  count: number;
  at: string;
  by?: string;
}

export interface Message {
  id: number;
  time: string;
  from: string;
  to: string;
  body: string;
  ts?: number;
  edited?: MessageEditInfo | null;
  recalled?: boolean;
  mentions?: string[];
  // v3.2：表情回应 { 表情: [谁点的] }
  reactions?: Record<string, string[]>;
  // v3.3：收藏/置顶（谁、何时；无则 null）
  pin?: { at: string; by: string } | null;
}

export interface MessagesResponse {
  messages: Message[];
  members: Member[];
  read: Record<string, number>;
  editWindowMin: number;
}

export interface SearchHit {
  source: string;
  id: number;
  time: string;
  from: string;
  to: string;
  body: string;
  preview?: string;
}

export interface ExportResult {
  ok: boolean;
  dir?: string;
  zip?: string | null;
  error?: string;
}
