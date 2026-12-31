import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchMessages, fetchSettings } from "@/lib/api";
import type { ChatSettings, Member, Message } from "@/types";

/** 消息轮询间隔（毫秒）。 */
export const MESSAGE_POLL_MS = 3000;
/**
 * 设置轮询间隔（毫秒）。
 *
 * 设置项绝大多数时间不变，却和消息共用 3 秒频率 —— 白白多打 5 倍请求。
 * 单独放慢到 10 秒，任何可能改动服务端设置的操作之后又会立刻补拉一次。
 */
export const SETTINGS_POLL_MS = 10000;

/** 名册里可能缺 emoji/color（内置兜底名册就没有），补齐免得样式炸掉。 */
function normalizeMembers(list: Member[]): Member[] {
  return list.map((m) => ({ ...m, color: m.color || "#94a3b8", emoji: m.emoji || "🫧" }));
}

function sameMessages(a: Message[], b: Message[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.time !== y.time ||
      x.from !== y.from ||
      x.to !== y.to ||
      x.body !== y.body ||
      x.ts !== y.ts ||
      x.recalled !== y.recalled ||
      (x.edited?.count ?? 0) !== (y.edited?.count ?? 0) ||
      (x.edited?.at ?? "") !== (y.edited?.at ?? "") ||
      (x.pin?.at ?? "") !== (y.pin?.at ?? "") ||
      (x.pin?.by ?? "") !== (y.pin?.by ?? "") ||
      (x.mentions ?? []).join(",") !== (y.mentions ?? []).join(",") ||
      JSON.stringify(x.reactions ?? {}) !== JSON.stringify(y.reactions ?? {})
    ) {
      return false;
    }
  }
  return true;
}

function sameMembers(a: Member[], b: Member[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.key !== y.key ||
      x.name !== y.name ||
      x.role !== y.role ||
      x.emoji !== y.emoji ||
      x.color !== y.color ||
      !!x.relay !== !!y.relay ||
      (x.relayName ?? "") !== (y.relayName ?? "")
    ) {
      return false;
    }
  }
  return true;
}

function sameRead(a: Record<string, number>, b: Record<string, number>): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

export interface ChatData {
  messages: Message[];
  members: Member[];
  read: Record<string, number>;
  editWindowMin: number;
  settings: ChatSettings | null;
  /** 拉一次消息 + 一次设置（任何改动服务端状态的动作之后调用）。 */
  refresh: () => Promise<void>;
  setSettings: (settings: ChatSettings) => void;
  maxMessageId: number;
}

export function useChatData(): ChatData {
  const [messages, setMessages] = useState<Message[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [read, setRead] = useState<Record<string, number>>({});
  const [editWindowMin, setEditWindowMin] = useState(30);
  const [settings, setSettingsState] = useState<ChatSettings | null>(null);

  // 用 ref 存上一份数据，好处是比对后再决定要不要 setState：
  // 内容没变就保持同一个数组引用，memo 化的子组件才不会被白白重绘。
  const last = useRef<{ messages: Message[]; members: Member[]; read: Record<string, number> }>({
    messages: [],
    members: [],
    read: {},
  });

  const refreshMessages = useCallback(async () => {
    try {
      const data = await fetchMessages();
      if (!sameMessages(last.current.messages, data.messages)) {
        last.current.messages = data.messages;
        setMessages(data.messages);
      }
      const nextMembers = normalizeMembers(data.members);
      if (!sameMembers(last.current.members, nextMembers)) {
        last.current.members = nextMembers;
        setMembers(nextMembers);
      }
      const nextRead = data.read || {};
      if (!sameRead(last.current.read, nextRead)) {
        last.current.read = nextRead;
        setRead(nextRead);
      }
      setEditWindowMin(data.editWindowMin || 30);
    } catch {
      /* 服务器还没起时静默 */
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const next = await fetchSettings();
      setSettingsState((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch {
      /* 设置读不到就保持现状 */
    }
  }, []);

  const refresh = useCallback(async () => {
    await Promise.all([refreshMessages(), refreshSettings()]);
  }, [refreshMessages, refreshSettings]);

  // 首次拉取放到下一个 tick 执行：effect body 里不直接同步 setState，
  // 避免一次多余的级联渲染（行为不变，只是晚一个 tick）。
  useEffect(() => {
    const first = setTimeout(() => void refreshMessages(), 0);
    const t = setInterval(() => void refreshMessages(), MESSAGE_POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [refreshMessages]);

  useEffect(() => {
    const first = setTimeout(() => void refreshSettings(), 0);
    const t = setInterval(() => void refreshSettings(), SETTINGS_POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [refreshSettings]);

  // 最大消息号：用 reduce 而不是 Math.max(...arr)，长列表下不会爆调用栈。
  const maxMessageId = useMemo(
    () => messages.reduce((max, m) => (m.id > max ? m.id : max), 0),
    [messages],
  );

  const setSettings = useCallback((next: ChatSettings) => {
    setSettingsState(next);
  }, []);

  return {
    messages,
    members,
    read,
    editWindowMin,
    settings,
    refresh,
    setSettings,
    maxMessageId,
  };
}
