import { memo, useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import { MessageItem } from "@/pages/chat/MessageItem";
import type { FilterMode, Member, Message } from "@/types";

/** 时间相关文案（编辑窗口剩余分钟）的刷新心跳。 */
const HEARTBEAT_MS = 30000;

export interface MessageListProps {
  visible: Message[];
  view: FilterMode;
  members: Member[];
  read: Record<string, number>;
  viewerName: string;
  viewerKey: string;
  editWindowMin: number;
  editingId: number | null;
  draft: string;
  reactOpenFor: number | null;
  signatures: Map<number, string>;
  listRef: RefObject<HTMLDivElement | null>;
  onStartEdit: (msg: Message) => void;
  onDraftChange: (value: string) => void;
  onSaveEdit: (msg: Message) => void;
  onCancelEdit: () => void;
  onRecall: (msg: Message) => void;
  onToggleReaction: (msg: Message, emoji: string) => void;
  onToggleReactPicker: (msg: Message) => void;
  onTogglePin: (msg: Message) => void;
  onCopy: (text: string, label?: string) => void;
  onQuote: (msg: Message) => void;
}

function MessageListImpl({
  visible,
  view,
  members,
  read,
  viewerName,
  viewerKey,
  editWindowMin,
  editingId,
  draft,
  reactOpenFor,
  signatures,
  listRef,
  onStartEdit,
  onDraftChange,
  onSaveEdit,
  onCancelEdit,
  onRecall,
  onToggleReaction,
  onToggleReactPicker,
  onTogglePin,
  onCopy,
  onQuote,
}: MessageListProps) {
  // 心跳：编辑窗口剩余分钟这类随时间变化的文案需要定期刷新，
  // 但没必要跟着 3 秒轮询一起抖。
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), HEARTBEAT_MS);
    return () => clearInterval(t);
  }, []);

  // 与服务端 canManage 同一套规则：
  // 本人可管自己的消息；群主（名册里 owner:true）可代管其他人类侧成员的消息。
  const canManage = useCallback(
    (msg: Message) => {
      if (msg.recalled) return false;
      let allowed = msg.from === viewerName;
      if (!allowed) {
        const owner = members.find((m) => m.name === viewerName && m.owner);
        const from = members.find((m) => m.name === msg.from);
        if (owner && from) {
          const humanSide = from.humanSide !== undefined ? from.humanSide : !from.relay;
          allowed = humanSide;
        }
      }
      if (!allowed) return false;
      const ts = msg.ts ?? Date.now();
      return Date.now() - ts <= editWindowMin * 60000;
    },
    [editWindowMin, members, viewerName],
  );

  const windowLeftMin = useCallback(
    (msg: Message) => {
      const ts = msg.ts ?? Date.now();
      return Math.max(0, Math.ceil((editWindowMin * 60000 - (Date.now() - ts)) / 60000));
    },
    [editWindowMin],
  );

  const memberIndex = useMemo(() => {
    const map = new Map<string, Member>();
    for (const mem of members) map.set(mem.name, mem);
    return map;
  }, [members]);

  const resolve = useCallback(
    (from: string): Member =>
      memberIndex.get(from) ??
      members.find((mem) => from.includes(mem.name)) ?? {
        key: "unknown",
        name: from,
        role: "访客",
        emoji: "🫧",
        color: "#94a3b8",
      },
    [memberIndex, members],
  );

  return (
    <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
      {visible.map((msg) => {
        const m = resolve(msg.from);
        return (
          <MessageItem
            key={msg.id}
            msg={msg}
            member={m}
            members={members}
            read={read}
            isSelf={m.key === viewerKey}
            editable={canManage(msg)}
            editing={editingId === msg.id}
            draft={editingId === msg.id ? draft : ""}
            reactOpen={reactOpenFor === msg.id}
            viewerName={viewerName}
            windowLeftMin={windowLeftMin(msg)}
            signature={signatures.get(msg.id) ?? ""}
            onStartEdit={onStartEdit}
            onDraftChange={onDraftChange}
            onSaveEdit={onSaveEdit}
            onCancelEdit={onCancelEdit}
            onRecall={onRecall}
            onToggleReaction={onToggleReaction}
            onToggleReactPicker={onToggleReactPicker}
            onTogglePin={onTogglePin}
            onCopy={onCopy}
            onQuote={onQuote}
          />
        );
      })}
      {visible.length === 0 && (
        <div className="text-center text-slate-500 mt-16">
          <div className="text-4xl mb-3">🫧</div>
          {view === "unread"
            ? "没有未读消息，大家都看过了～"
            : view === "mention"
              ? "没有人 @ 你，清净得很"
              : view === "starred"
                ? "还没有收藏——点消息下的 ☆ 把重要的钉起来"
                : "信箱空空如也……等第一条消息冒泡"}
        </div>
      )}
    </div>
  );
}

export const MessageList = memo(MessageListImpl);
