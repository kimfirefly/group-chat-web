import { highlight } from "@/lib/highlight";
import type { SearchHit } from "@/types";

export interface ChatSearchBarProps {
  query: string;
  busy: boolean;
  open: boolean;
  results: SearchHit[];
  onInput: (q: string) => void;
  onOpen: (v: boolean) => void;
  onJump: (hit: SearchHit) => void;
}

export function ChatSearchBar({
  query,
  busy,
  open,
  results,
  onInput,
  onOpen,
  onJump,
}: ChatSearchBarProps) {
  return (
    <div className="relative px-5 pt-2.5">
      <div className="relative">
        <input
          value={query}
          onChange={(e) => onInput(e.target.value)}
          onFocus={() => query.trim() && onOpen(true)}
          placeholder="🔍 搜索聊天记录（活信箱 + 历史存档）…"
          className="w-full px-4 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-sm outline-none focus:border-cyan-500 placeholder:text-slate-500"
        />
        {open && (
          <div className="absolute inset-x-0 top-full mt-1 z-20 rounded-xl border border-slate-700 bg-slate-900/95 backdrop-blur max-h-72 overflow-y-auto shadow-2xl">
            {busy && <div className="px-4 py-3 text-xs text-slate-400">搜索中…</div>}
            {!busy && results.length === 0 && query.trim() && (
              <div className="px-4 py-3 text-xs text-slate-500">
                没有匹配 🫧（存档只覆盖到最近一次留档）
              </div>
            )}
            {results.slice(0, 60).map((hit) => (
              <button
                key={`${hit.source}-${hit.id}`}
                onClick={() => onJump(hit)}
                className="block w-full text-left px-4 py-2.5 hover:bg-slate-800/80 border-b border-slate-800/60 last:border-0"
              >
                <div className="text-[10px] text-cyan-500/80">
                  {hit.source} · #{hit.id} · {hit.from} → {hit.to} · {hit.time}
                </div>
                <div className="text-xs text-slate-300 line-clamp-2 whitespace-pre-wrap">
                  {highlight(hit.preview || hit.body)}
                </div>
              </button>
            ))}
            {!busy && results.length > 60 && (
              <div className="px-4 py-2 text-[10px] text-slate-500">
                仅显示前 60 条，共 {results.length} 条
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
