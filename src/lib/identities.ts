import type { Member } from "@/types";

export interface Identity {
  name: string;
  emoji: string;
}

/**
 * 服务端没就绪时的通用兜底身份。
 *
 * 三个位置与数量都和旧版一致（群主 + 两个 AI 成员），
 * 但名字是通用占位名，不含任何真实人名。
 */
export const FALLBACK_IDENTITIES: Identity[] = [
  { name: "owner", emoji: "👑" },
  { name: "agent-a", emoji: "🌙" },
  { name: "agent-b", emoji: "🫧" },
];

/** 顶栏「我在看」与输入区「发送身份」最多显示几个（旧版是 3 个）。 */
export const MAX_IDENTITIES = 3;

/**
 * 身份表优先用服务端返回的名册，这样已读打点 / @点名 才对得上；
 * 服务端没起来时才退回通用兜底名。
 *
 * 群主（members.json 里 owner:true）排在最前面，
 * 「我在看」的默认落点与旧版一致。
 */
export function pickIdentities(members: Member[]): Identity[] {
  const usable = members.filter((m) => !!m.name);
  if (!usable.length) return FALLBACK_IDENTITIES;
  const owner = usable.find((m) => m.owner);
  const ordered = owner ? [owner, ...usable.filter((m) => m !== owner)] : usable;
  return ordered
    .slice(0, MAX_IDENTITIES)
    .map((m) => ({ name: m.name, emoji: m.emoji || "🫧" }));
}

/** 身份位 0/1/2 的说明文案（与旧版三条固定提示一一对应）。 */
export function identityHint(name: string, index: number): string {
  if (index <= 0) return `以 ${name} 身份喊话`;
  if (index === 1) return `以 ${name} 身份代发：把外部助手的回复贴进群里`;
  return `以 ${name} 身份冒泡：仅在被召唤在场时使用`;
}

/** 输入框占位文案。 */
export function identityPlaceholder(name: string, index: number): string {
  if (index <= 0) {
    return `以「${name}」身份向全员喊话……（Enter 发送，@名字 可点名提醒；↩️ 引用可带前文）`;
  }
  if (index === 1) {
    return `以「${name}」身份代发：把外部助手的回复贴到这里…（Enter 发送）`;
  }
  return `以「${name}」身份冒泡……（Enter 发送；仅在被召唤在场时使用）`;
}

/** 发送成功后的提示；群主自己发言保持安静（旧版行为）。 */
export function identitySentNotice(name: string, index: number): string | null {
  if (index <= 0) return null;
  if (index === 1) {
    return `${name} 已发言入群 ✓ 点下方「喊回话」按钮，其他成员就能看到并接话`;
  }
  return `${name} 冒泡打卡成功 🫧 被召唤在场时，${name} 会在 GUI 里看到并回话`;
}

/** localStorage 里记住「我在看」哪个身份的键。 */
export const VIEWER_STORAGE_KEY = "groupchat-viewer";
