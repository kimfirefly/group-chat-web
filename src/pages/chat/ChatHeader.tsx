import { BRAND } from "@/lib/branding";
import { VIEWER_STORAGE_KEY, type Identity } from "@/lib/identities";

export interface ChatHeaderProps {
  viewerName: string;
  identities: Identity[];
  mentionCount: number;
  onPickViewer: (name: string) => void;
  onOpenBoard: () => void;
  onOpenSettings: () => void;
  onOpenStatus: () => void;
  onRequestNotify: () => void;
}

export function ChatHeader({
  viewerName,
  identities,
  mentionCount,
  onPickViewer,
  onOpenBoard,
  onOpenSettings,
  onOpenStatus,
  onRequestNotify,
}: ChatHeaderProps) {
  const pickViewer = (name: string) => {
    onPickViewer(name);
    try {
      localStorage.setItem(VIEWER_STORAGE_KEY, name);
    } catch {
      /* localStorage 不可用时忽略 */
    }
  };

  return (
    <header className="flex items-center justify-between gap-3 px-5 py-3 border-b border-cyan-900/40 bg-slate-950/60 backdrop-blur">
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-2xl">🌊</span>
        <div className="min-w-0">
          <h1 className="text-lg font-bold tracking-wide">{BRAND.name}</h1>
          <p className="text-xs text-slate-400 truncate">{BRAND.subtitle}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {/* 我在看（已读归属） */}
        <div
          className="flex rounded-xl border border-slate-600 overflow-hidden text-[11px] font-semibold"
          title="已读状态以这个身份记录"
        >
          {identities.map((v) => (
            <button
              key={v.name}
              onClick={() => pickViewer(v.name)}
              className={`px-2 py-1.5 transition ${
                viewerName === v.name
                  ? "bg-cyan-600/80 text-white"
                  : "bg-slate-800/80 text-slate-400 hover:bg-slate-700"
              }`}
            >
              {v.emoji} {v.name}
            </button>
          ))}
        </div>
        <button
          onClick={onOpenBoard}
          className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border border-slate-600 bg-slate-800/80 text-slate-400 hover:bg-slate-700"
          title="共享白板：浏览/追加 共享资料区 的协作便签（与 AI 的 #工具 互通）"
        >
          📝 白板
        </button>
        <button
          onClick={onOpenSettings}
          className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border border-slate-600 bg-slate-800/80 text-slate-400 hover:bg-slate-700"
          title="值班名单 / 巡群间隔 / 自动留档参数（需 v3 服务端生效）"
        >
          ⚙️ 设置
        </button>
        <button
          onClick={onOpenStatus}
          className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border border-slate-600 bg-slate-800/80 text-slate-400 hover:bg-slate-700"
          title="系统状态：服务/信箱/巡群/值班/存档/备份/提醒（每 10 秒刷新）"
        >
          🩺 状态
        </button>
        <button
          onClick={onRequestNotify}
          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition ${
            mentionCount > 0
              ? "border-rose-500/70 bg-rose-600/20 text-rose-300"
              : "border-slate-600 bg-slate-800/80 text-slate-400 hover:bg-slate-700"
          }`}
          title="点按开启/请求 @点名 系统通知权限"
        >
          {mentionCount > 0 ? `🔔 @我 ${mentionCount}` : "🔔 提醒"}
        </button>
      </div>
    </header>
  );
}
