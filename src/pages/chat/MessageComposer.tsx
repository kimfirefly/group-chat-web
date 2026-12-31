import { identityHint, identityPlaceholder, type Identity } from "@/lib/identities";
import type { ChatSettings, Member } from "@/types";
import type { RefObject } from "react";

export interface MessageComposerProps {
  relayMembers: Member[];
  relayBusy: string | null;
  sending: boolean;
  sender: string;
  senderIndex: number;
  identities: Identity[];
  input: string;
  inputRef: RefObject<HTMLInputElement | null>;
  settings: ChatSettings | null;
  membersCount: number;
  viewer: Member;
  viewerName: string;
  editWindowMin: number;
  onInput: (value: string) => void;
  onSend: () => void;
  onRelay: (key: string) => void;
  onTogglePatrol: () => void;
  onPatrolNow: () => void;
  onArchive: () => void;
  onExport: () => void;
  onPickSender: (name: string, index: number) => void;
}

export function MessageComposer({
  relayMembers,
  relayBusy,
  sending,
  sender,
  senderIndex,
  identities,
  input,
  inputRef,
  settings,
  membersCount,
  viewer,
  viewerName,
  editWindowMin,
  onInput,
  onSend,
  onRelay,
  onTogglePatrol,
  onPatrolNow,
  onArchive,
  onExport,
  onPickSender,
}: MessageComposerProps) {
  return (
    <footer className="px-4 py-3 border-t border-cyan-900/40 bg-slate-950/70 backdrop-blur">
      <div className="flex items-center gap-2">
        {relayMembers.map((m) => (
          <button
            key={m.key}
            disabled={!!relayBusy}
            onClick={() => onRelay(m.key)}
            className="shrink-0 px-3 py-2.5 rounded-xl text-xs font-semibold border border-slate-600 bg-slate-800/80 hover:bg-slate-700 disabled:opacity-40 transition"
            title={`调用${m.relayName}收信回话`}
          >
            {relayBusy === m.key ? "⏳ 回话中…" : `📣 喊${m.name}回话`}
          </button>
        ))}
        <button
          onClick={onTogglePatrol}
          className={`shrink-0 px-3 py-2.5 rounded-xl text-xs font-semibold border transition ${
            settings?.autoPatrol
              ? "border-emerald-500/60 bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30"
              : "border-slate-600 bg-slate-800/80 text-slate-400 hover:bg-slate-700"
          }`}
          title="自动巡群：定时扫描信箱，有待回消息自动呼叫 AI 中继；AI 连聊达上限自动休会"
        >
          {settings?.patrolPaused
            ? "⏸ 圆桌休会中"
            : settings?.autoPatrol
              ? `🔄 巡群·${settings.patrolIntervalSec}s`
              : "🔄 巡群关"}
        </button>
        <button
          onClick={onPatrolNow}
          disabled={!!relayBusy}
          className="shrink-0 px-3 py-2.5 rounded-xl text-xs font-bold border border-cyan-600/70 bg-cyan-600/20 text-cyan-200 hover:bg-cyan-600/35 disabled:opacity-40 transition"
          title="一键巡群：立刻把所有 AI 成员完整扫一轮（不等 90 秒定时器，休会也强制唤醒）"
        >
          {relayBusy === "patrol" ? "⏳ 巡群中…" : "⚡ 一键巡群"}
        </button>
        <button
          onClick={onArchive}
          disabled={!!relayBusy}
          className="shrink-0 px-3 py-2.5 rounded-xl text-xs font-semibold border border-slate-600 bg-slate-800/80 hover:bg-slate-700 disabled:opacity-40 transition"
          title="把老消息搬进 历史存档\留档\"
        >
          {relayBusy === "archive" ? "⏳ 整理中…" : "📦 留档"}
        </button>
        <button
          onClick={onExport}
          disabled={!!relayBusy}
          className="shrink-0 px-3 py-2.5 rounded-xl text-xs font-semibold border border-slate-700/60 bg-cyan-900/30 hover:bg-cyan-800/40 disabled:opacity-40 transition"
          title="打包导出：信箱+全部历史+共享资料区+agent沙盒 → zip"
        >
          {relayBusy === "export" ? "⏳ 打包中…" : "📚 导出"}
        </button>
        <div className="shrink-0 flex rounded-xl border border-slate-600 overflow-hidden text-xs font-semibold">
          {identities.map((s, i) => (
            <button
              key={s.name}
              onClick={() => onPickSender(s.name, i)}
              className={`px-2.5 py-2.5 transition ${
                sender === s.name
                  ? "bg-cyan-600/80 text-white"
                  : "bg-slate-800/80 text-slate-400 hover:bg-slate-700"
              }`}
              title={identityHint(s.name, i)}
            >
              {s.emoji} {s.name}
            </button>
          ))}
        </div>
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => onInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onSend()}
          placeholder={identityPlaceholder(sender, senderIndex)}
          className="flex-1 px-4 py-2.5 rounded-xl bg-slate-800/80 border border-slate-600 text-sm outline-none focus:border-cyan-500 placeholder:text-slate-500"
        />
        <button
          onClick={onSend}
          disabled={sending || !input.trim()}
          className="shrink-0 px-5 py-2.5 rounded-xl text-sm font-bold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 transition"
        >
          {sending ? "…" : "发送 🫧"}
        </button>
      </div>
      <p className="mt-1.5 text-[10px] text-slate-500">
        成员 {membersCount} 人 · 我在看「{viewer.emoji}
        {viewerName}」（已读以此记录）· 编辑/撤回窗口 {editWindowMin} 分钟 ·
        消息轮询 3 秒 · 自动巡群（AI 连聊 {settings?.maxAiChain ?? 6} 条休会）· 数据存于服务端消息库
      </p>
    </footer>
  );
}
