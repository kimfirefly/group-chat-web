import type { Member, Message } from "@/types";

/** 表情回应预设。 */
export const REACT_EMOJIS = ["👍", "❤️", "😂", "🌊", "🫧", "✨", "🔥", "💡"];

/** 把秒数格式化成「3时12分」这种人类可读的样子。 */
export function fmtUptime(sec?: number) {
  if (typeof sec !== "number") return "—";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}时${m}分`;
  if (m > 0) return `${m}分${s}秒`;
  return `${s}秒`;
}

/** 认不出归属成员时的兜底卡片。 */
export const UNKNOWN_MEMBER = {
  key: "unknown",
  role: "访客",
  emoji: "🫧",
  color: "#94a3b8",
} as const;

/**
 * 从成员表里找出「这条消息是谁发的」。
 *
 * 原始语义是子串包含匹配（消息 from 可能带后缀），
 * 这里用缓存把同一批消息的重复查找压到 O(1)。
 */
export function createMemberResolver(members: Member[]): (name: string) => Member {
  const cache = new Map<string, Member>();
  return (name: string) => {
    const hit = cache.get(name);
    if (hit) return hit;
    const found =
      members.find((m) => name.includes(m.name)) ??
      ({ ...UNKNOWN_MEMBER, name } as Member);
    cache.set(name, found);
    return found;
  };
}

/** 单条消息的渲染指纹：内容没变就不该重绘。 */
export function messageSignature(
  msg: Message,
  members: Member[],
  read: Record<string, number>,
): string {
  const parts: string[] = [
    String(msg.id),
    msg.time,
    msg.from,
    msg.to,
    msg.body,
    String(msg.ts ?? 0),
    msg.recalled ? "1" : "0",
    String(msg.edited?.count ?? 0),
    msg.edited?.at ?? "",
    msg.pin?.at ?? "",
    msg.pin?.by ?? "",
    (msg.mentions ?? []).join(","),
    JSON.stringify(msg.reactions ?? {}),
  ];
  for (const m of members) {
    if (m.name === msg.from) continue;
    parts.push(`${m.key}:${(read[m.key] ?? 0) >= msg.id ? 1 : 0}`);
  }
  return parts.join("\u0001");
}
