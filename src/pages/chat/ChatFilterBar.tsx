import type { FilterMode, Member } from "@/types";

export interface ChatFilterBarProps {
  view: FilterMode;
  unreadCount: number;
  mentionCount: number;
  starredCount: number;
  members: Member[];
  unreadOf: (key: string, name: string) => number;
  onSelect: (mode: FilterMode) => void;
}

export function ChatFilterBar({
  view,
  unreadCount,
  mentionCount,
  starredCount,
  members,
  unreadOf,
  onSelect,
}: ChatFilterBarProps) {
  const filters: [FilterMode, string][] = [
    ["all", "全部"],
    ["unread", `未读 ${unreadCount}`],
    ["mention", `@我 ${mentionCount}`],
    ["starred", `★ 收藏 ${starredCount}`],
  ];
  return (
    <div className="flex items-center gap-2 px-5 pt-2.5 flex-wrap">
      <div className="flex rounded-lg border border-slate-700 overflow-hidden text-[11px] font-semibold">
        {filters.map(([mode, label]) => (
          <button
            key={mode}
            onClick={() => onSelect(mode)}
            className={`px-2.5 py-1 transition ${
              view === mode ? "bg-cyan-600/70 text-white" : "bg-slate-800/70 text-slate-400 hover:bg-slate-700"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 flex-wrap">
        {members.map((m) => {
          const n = unreadOf(m.key, m.name);
          return (
            <span
              key={m.key}
              className="flex items-center gap-1 text-[10px] text-slate-400 border border-slate-800 rounded-full px-2 py-0.5 bg-slate-900/50"
            >
              {m.emoji} {m.name}
              {n > 0 ? (
                <span className="text-rose-400 font-bold">·{n} 未读</span>
              ) : (
                <span className="text-emerald-500/80">✓ 已读</span>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}
