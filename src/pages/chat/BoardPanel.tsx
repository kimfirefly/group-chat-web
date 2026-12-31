import { Modal } from "@/pages/chat/Modal";
import type { NoteInfo } from "@/types";

export interface BoardPanelProps {
  open: boolean;
  onClose: () => void;
  notes: NoteInfo[];
  current: string;
  content: string;
  draft: string;
  onDraftChange: (v: string) => void;
  newName: string;
  onNewNameChange: (v: string) => void;
  busy: boolean;
  onRefresh: () => void;
  onSelect: (name: string) => void;
  onAppend: () => void;
}

export function BoardPanel({
  open,
  onClose,
  notes,
  current,
  content,
  draft,
  onDraftChange,
  newName,
  onNewNameChange,
  busy,
  onRefresh,
  onSelect,
  onAppend,
}: BoardPanelProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      panelClassName="w-full max-w-3xl h-[82vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-950/95 shadow-2xl p-5"
    >
      <div className="flex items-center justify-between mb-3 shrink-0">
        <h2 className="text-base font-bold text-cyan-300">
          📝 共享白板 · 共享资料区（{notes.length} 份）
        </h2>
        <div className="flex gap-2">
          <button
            onClick={onRefresh}
            className="text-[11px] text-slate-400 hover:text-cyan-300"
          >
            🔄 刷新
          </button>
          <button onClick={onClose} className="text-slate-500 hover:text-white">
            ✕ 关闭
          </button>
        </div>
      </div>
      <div className="flex flex-col sm:flex-row gap-3 min-h-0 flex-1">
        {/* 便签列表 */}
        <div className="sm:w-48 shrink-0 border border-slate-800 rounded-xl overflow-y-auto max-h-40 sm:max-h-none">
          {notes.length === 0 && (
            <div className="p-3 text-xs text-slate-500">共享资料区还没有 .md/.txt 便签</div>
          )}
          {notes.map((n) => (
            <button
              key={n.name}
              onClick={() => onSelect(n.name)}
              className={`block w-full text-left px-3 py-2 text-xs border-b border-slate-800/60 last:border-0 transition ${
                current === n.name
                  ? "bg-cyan-600/20 text-cyan-200"
                  : "text-slate-300 hover:bg-slate-800/70"
              }`}
              title={`${(n.bytes / 1024).toFixed(1)} KB · ${new Date(n.mtime).toLocaleString(
                "zh-CN",
                { hour12: false },
              )}`}
            >
              📄 {n.name}
            </button>
          ))}
        </div>
        {/* 内容 + 追加 */}
        <div className="flex-1 flex flex-col min-h-0 gap-2">
          <div className="flex-1 min-h-0 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-300 whitespace-pre-wrap">
            {current ? content || "（空便签）" : "← 在左边选一份便签，或填新名字直接写"}
          </div>
          <div className="shrink-0">
            {!current && (
              <input
                value={newName}
                onChange={(e) => onNewNameChange(e.target.value)}
                placeholder="新便签名，如 会议纪要.md（留空 = 写到当前便签）"
                className="w-full mb-2 px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-xs outline-none focus:border-cyan-500 placeholder:text-slate-500"
              />
            )}
            {current && (
              <input
                value={newName}
                onChange={(e) => onNewNameChange(e.target.value)}
                placeholder={`追加到「${current}」；想开新便签就填个新名字`}
                className="w-full mb-2 px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-xs outline-none focus:border-cyan-500 placeholder:text-slate-500"
              />
            )}
            <div className="flex gap-2">
              <textarea
                value={draft}
                onChange={(e) => onDraftChange(e.target.value)}
                rows={3}
                placeholder="写点东西，点「✍️ 追加」就会以你的身份（时间戳）写进便签；AI 的 #工具 也读得到这份文件～"
                className="flex-1 px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-xs outline-none focus:border-cyan-500 placeholder:text-slate-500 resize-none"
              />
              <button
                onClick={onAppend}
                disabled={busy}
                className="shrink-0 px-4 rounded-xl text-xs font-bold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50"
              >
                {busy ? "…" : "✍️ 追加"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
