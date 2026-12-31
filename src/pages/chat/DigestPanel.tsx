import { Modal } from "@/pages/chat/Modal";

export interface DigestPanelProps {
  open: boolean;
  onClose: () => void;
  count: number;
  text: string;
  busy: boolean;
  onCopy: () => void;
  onSave: () => void;
}

export function DigestPanel({
  open,
  onClose,
  count,
  text,
  busy,
  onCopy,
  onSave,
}: DigestPanelProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      panelClassName="w-full max-w-2xl h-[80vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-950/95 shadow-2xl p-5"
    >
      <div className="flex items-center justify-between mb-3 shrink-0">
        <h2 className="text-base font-bold text-amber-300">📋 收藏纪要预览（{count} 条）</h2>
        <div className="flex gap-2">
          <button
            onClick={onCopy}
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-600 text-slate-300 hover:border-cyan-500"
          >
            📋 复制
          </button>
          <button
            onClick={onSave}
            disabled={busy || !text}
            className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-cyan-600/70 bg-cyan-600/20 text-cyan-200 hover:bg-cyan-600/35 disabled:opacity-50"
          >
            {busy ? "保存中…" : "🗂 存进共享资料区"}
          </button>
          <button onClick={onClose} className="text-slate-500 hover:text-white">
            ✕ 关闭
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs text-slate-300 whitespace-pre-wrap font-mono">
        {text || "（生成中…）"}
      </div>
      <p className="text-[10px] text-slate-500 mt-2 shrink-0">
        「存进共享资料区」会保存为 <code>共享资料区\收藏纪要-YYYYMMDD.md</code>
        ，之后可在 📝 白板 / AI #工具 里继续使用。
      </p>
    </Modal>
  );
}
