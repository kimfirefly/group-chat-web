import { memo } from "react";
import { REACT_EMOJIS } from "@/lib/chat-format";
import { highlight } from "@/lib/highlight";
import type { Member, Message } from "@/types";

export interface MessageItemProps {
  msg: Message;
  member: Member;
  members: Member[];
  read: Record<string, number>;
  isSelf: boolean;
  editable: boolean;
  editing: boolean;
  draft: string;
  reactOpen: boolean;
  viewerName: string;
  windowLeftMin: number;
  /** 内容指纹：内容没变就不重绘。 */
  signature: string;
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

function MessageItemImpl({
  msg,
  member,
  members,
  read,
  isSelf,
  editable,
  editing,
  draft,
  reactOpen,
  viewerName,
  windowLeftMin,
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
}: MessageItemProps) {
  const m = member;
  return (
    <div id={`msg-${msg.id}`} className={`flex gap-3 ${isSelf ? "flex-row-reverse" : ""}`}>
      <div
        className="w-10 h-10 rounded-full flex items-center justify-center text-xl shrink-0 border"
        style={{ borderColor: m.color + "55", backgroundColor: m.color + "14" }}
      >
        {m.emoji}
      </div>
      <div className={`max-w-[70%] ${isSelf ? "text-right" : ""}`}>
        <div className={`flex items-baseline gap-2 ${isSelf ? "justify-end" : ""}`}>
          <span className="text-sm font-semibold" style={{ color: m.color }}>
            {m.name}
          </span>
          <span className="text-[10px] text-slate-500">
            #{msg.id} · {msg.time}
            {msg.edited && (
              <span className="text-amber-400/90"> · 已编辑×{msg.edited.count}</span>
            )}
            {msg.pin && (
              <span
                className="text-amber-300/90"
                title={`📌 收藏 by ${msg.pin.by} @ ${msg.pin.at}`}
              >
                {" "}
                · 📌 {msg.pin.by}
              </span>
            )}
          </span>
          {editable && !editing && (
            <span className="flex gap-1">
              <button
                onClick={() => onStartEdit(msg)}
                className="text-[10px] text-cyan-400/80 hover:text-cyan-300"
                title={`编辑（剩 ${windowLeftMin} 分钟窗口）`}
              >
                ✏️
              </button>
              <button
                onClick={() => onRecall(msg)}
                className="text-[10px] text-rose-400/80 hover:text-rose-300"
                title={`撤回（剩 ${windowLeftMin} 分钟窗口）`}
              >
                🫥
              </button>
            </span>
          )}
        </div>
        <div
          className={`mt-1 px-4 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap text-left inline-block ${
            msg.recalled
              ? "bg-slate-900/60 border border-slate-800 text-slate-500 italic"
              : isSelf
                ? "bg-amber-400/10 border border-amber-300/30"
                : "bg-slate-800/70 border border-slate-700/60"
          }`}
        >
          {editing ? (
            <span className="block text-left">
              <textarea
                autoFocus
                value={draft}
                onChange={(e) => onDraftChange(e.target.value)}
                rows={3}
                className="w-72 bg-slate-900/80 border border-cyan-600 rounded-lg p-2 text-sm outline-none"
              />
              <span className="flex gap-2 mt-1.5 justify-end">
                <button
                  onClick={onCancelEdit}
                  className="text-[11px] text-slate-400 hover:text-slate-200"
                >
                  取消
                </button>
                <button
                  onClick={() => onSaveEdit(msg)}
                  className="text-[11px] text-cyan-300 hover:text-cyan-200"
                >
                  保存修改
                </button>
              </span>
            </span>
          ) : msg.recalled ? (
            "（消息已撤回 🫥）"
          ) : (
            highlight(msg.body)
          )}
        </div>
        {!msg.recalled && (
          <div
            className={`mt-0.5 flex gap-1.5 items-center flex-wrap ${
              isSelf ? "justify-end" : ""
            }`}
            title="每个成员的已读状态：✓=已读 ·=未读（中继=扫描过 readId；owner=网页浏览游标）"
          >
            {members
              .filter((x) => x.name !== msg.from)
              .map((x) => {
                const seen = (read[x.key] ?? 0) >= msg.id;
                return (
                  <span
                    key={x.key}
                    className={`text-[9px] leading-none ${
                      seen ? "text-emerald-400/80" : "text-slate-600"
                    }`}
                    title={`${x.name}：${seen ? "已读 ✓" : "未读 ·"}`}
                  >
                    {x.emoji}
                    {seen ? "✓" : "·"}
                  </span>
                );
              })}
            {msg.edited && (
              <span
                className="text-[9px] text-amber-400/70"
                title={`编辑过 ${msg.edited.count} 次`}
              >
                ✎×{msg.edited.count}
              </span>
            )}
          </div>
        )}
        {msg.recalled && (
          <div className={`mt-0.5 flex items-center ${isSelf ? "justify-end" : ""}`}>
            <span className="text-[9px] text-slate-600">撤回留痕 · 编号保留</span>
          </div>
        )}
        {!msg.recalled && (
          <div
            className={`mt-1 flex gap-1 items-center flex-wrap ${isSelf ? "justify-end" : ""}`}
          >
            {Object.entries(msg.reactions || {}).map(([em, who]) => {
              const mine = who.includes(viewerName);
              return (
                <button
                  key={em}
                  onClick={() => onToggleReaction(msg, em)}
                  className={`text-[11px] px-1.5 py-0.5 rounded-full border transition ${
                    mine
                      ? "border-cyan-500/70 bg-cyan-600/25 text-cyan-200"
                      : "border-slate-700 bg-slate-900/70 text-slate-300 hover:border-cyan-600/60"
                  }`}
                  title={`${em}：${who.join("、")}${mine ? "（你已点，再点取消）" : ""}`}
                >
                  {em} {who.length}
                </button>
              );
            })}
            <button
              onClick={() => onToggleReactPicker(msg)}
              className="text-[11px] w-5 h-5 rounded-full border border-slate-700 bg-slate-900/70 text-slate-400 hover:text-cyan-300 leading-none"
              title="加个表情回应"
            >
              🎨
            </button>
            {reactOpen && (
              <span className="flex gap-1 items-center">
                {REACT_EMOJIS.map((em) => (
                  <button
                    key={em}
                    onClick={() => onToggleReaction(msg, em)}
                    className="text-base leading-none hover:scale-125 transition"
                    title={`回应 ${em}`}
                  >
                    {em}
                  </button>
                ))}
              </span>
            )}
          </div>
        )}
        {!msg.recalled && (
          <div
            className={`mt-1 flex gap-1.5 items-center flex-wrap ${isSelf ? "justify-end" : ""}`}
          >
            <button
              onClick={() => onTogglePin(msg)}
              className={`text-[10px] px-1.5 py-0.5 rounded-full border transition ${
                msg.pin
                  ? "border-amber-500/70 bg-amber-500/15 text-amber-300"
                  : "text-slate-500 hover:text-amber-300 border-transparent hover:border-slate-700"
              }`}
              title={msg.pin ? `📌 已收藏 by ${msg.pin.by}（再点取消）` : "收藏这条消息（钉起来）"}
            >
              {msg.pin ? "★ 已收藏" : "☆ 收藏"}
            </button>
            <button
              onClick={() => onCopy(msg.body, `已复制 #${msg.id} 正文`)}
              className="text-[10px] text-slate-500 hover:text-cyan-300"
              title="复制这条消息的正文"
            >
              📋 复制
            </button>
            <button
              onClick={() => onQuote(msg)}
              className="text-[10px] text-slate-500 hover:text-cyan-300"
              title="引用这条消息回复（输入框会带上前文）"
            >
              ↩️ 引用
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 只有内容真的变了才重绘。
 * 轮询每 3 秒回来一次，但没新消息时整条列表不该跟着抖。
 */
export const MessageItem = memo(MessageItemImpl, (a, b) =>
  a.signature === b.signature &&
  a.editing === b.editing &&
  a.draft === b.draft &&
  a.reactOpen === b.reactOpen &&
  a.editable === b.editable &&
  a.isSelf === b.isSelf &&
  a.viewerName === b.viewerName &&
  a.windowLeftMin === b.windowLeftMin &&
  a.member.key === b.member.key &&
  a.member.emoji === b.member.emoji &&
  a.member.color === b.member.color,
);
