import { WEEK_CN } from "@/hooks/use-chat-duty";
import { Modal } from "@/pages/chat/Modal";
import type { DutyPlanDay, Member } from "@/types";

export interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
  relayMembers: Member[];
  dutySel: string[];
  onToggleDuty: (key: string) => void;
  plan: Record<string, DutyPlanDay>;
  onTogglePlanDay: (day: string) => void;
  onTogglePlanRelay: (day: string, key: string) => void;
  intervalText: string;
  onIntervalText: (v: string) => void;
  keepText: string;
  onKeepText: (v: string) => void;
  atText: string;
  onAtText: (v: string) => void;
  applyHourText: string;
  onApplyHourText: (v: string) => void;
  saving: boolean;
  onSave: () => void;
}

export function SettingsPanel({
  open,
  onClose,
  relayMembers,
  dutySel,
  onToggleDuty,
  plan,
  onTogglePlanDay,
  onTogglePlanRelay,
  intervalText,
  onIntervalText,
  keepText,
  onKeepText,
  atText,
  onAtText,
  applyHourText,
  onApplyHourText,
  saving,
  onSave,
}: SettingsPanelProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      panelClassName="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-950/95 shadow-2xl p-5"
    >
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-base font-bold text-cyan-300">⚙️ 值班与自动化设置</h2>
        <button onClick={onClose} className="text-slate-500 hover:text-white">
          ✕ 关闭
        </button>
      </div>

      <div className="text-xs text-slate-300 mb-2 font-semibold">
        值班名单（巡群只呼叫在岗中继 · 空=全员休息）
      </div>
      <div className="grid grid-cols-1 gap-1.5 mb-4">
        {relayMembers.map((m) => {
          const on = dutySel.includes(m.key);
          return (
            <label
              key={m.key}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 cursor-pointer transition ${
                on
                  ? "border-cyan-600/60 bg-cyan-900/20"
                  : "border-slate-800 bg-slate-900/40 opacity-60"
              }`}
            >
              <input
                type="checkbox"
                checked={on}
                onChange={() => onToggleDuty(m.key)}
                className="accent-cyan-500"
              />
              <span className="text-sm">
                {m.emoji} {m.name}
              </span>
              <span className="text-[10px] text-slate-500 ml-auto">{m.relayName ?? m.key}</span>
            </label>
          );
        })}
      </div>

      <div className="text-xs text-slate-300 mb-2 font-semibold">自动化参数</div>
      <div className="grid grid-cols-3 gap-2 mb-4">
        <label className="block">
          <span className="text-[10px] text-slate-500">巡群间隔（秒）</span>
          <input
            type="number"
            value={intervalText}
            onChange={(e) => onIntervalText(e.target.value)}
            className="w-full mt-1 px-2 py-1.5 rounded-lg bg-slate-900/80 border border-slate-700 text-xs outline-none focus:border-cyan-500"
          />
        </label>
        <label className="block">
          <span className="text-[10px] text-slate-500">留档保留（条）</span>
          <input
            type="number"
            value={keepText}
            onChange={(e) => onKeepText(e.target.value)}
            className="w-full mt-1 px-2 py-1.5 rounded-lg bg-slate-900/80 border border-slate-700 text-xs outline-none focus:border-cyan-500"
          />
        </label>
        <label className="block">
          <span className="text-[10px] text-slate-500">留档触发（条）</span>
          <input
            type="number"
            value={atText}
            onChange={(e) => onAtText(e.target.value)}
            className="w-full mt-1 px-2 py-1.5 rounded-lg bg-slate-900/80 border border-slate-700 text-xs outline-none focus:border-cyan-500"
          />
        </label>
      </div>

      <div className="text-xs text-slate-300 mb-1.5 font-semibold">
        📅 定时值班表（每天到点自动切班）
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-2 mb-3 space-y-1.5 max-h-56 overflow-y-auto">
        {WEEK_CN.map((wd, i) => {
          const day = String(i);
          const p = plan[day] || { enabled: false, relays: [] };
          return (
            <div
              key={day}
              className={`flex items-center gap-2 rounded-lg px-2 py-1 ${
                p.enabled ? "bg-cyan-900/15" : "opacity-55"
              }`}
            >
              <button
                onClick={() => onTogglePlanDay(day)}
                className={`w-11 shrink-0 text-left text-[11px] font-semibold ${
                  p.enabled ? "text-cyan-300" : "text-slate-500"
                }`}
                title={p.enabled ? "点击停用这天的自动排班" : "点击启用这天的自动排班"}
              >
                {p.enabled ? "☑" : "☐"} {wd}
              </button>
              <div className="flex gap-1 flex-wrap">
                {relayMembers.map((m) => {
                  const on = p.relays.includes(m.key);
                  return (
                    <button
                      key={m.key}
                      disabled={!p.enabled}
                      onClick={() => onTogglePlanRelay(day, m.key)}
                      className={`px-1.5 py-0.5 rounded-full text-[10px] border transition disabled:opacity-40 ${
                        on
                          ? "border-emerald-500/60 bg-emerald-600/20 text-emerald-300"
                          : "border-slate-700 text-slate-500"
                      }`}
                      title={
                        p.enabled
                          ? `${wd} 排班：${m.name} ${on ? "在岗" : "休息"}`
                          : "先启用这天"
                      }
                    >
                      {m.emoji}
                      {m.name}
                    </button>
                  );
                })}
                {p.enabled && p.relays.length === 0 && (
                  <span className="text-[10px] text-slate-500 self-center">
                    （全员休息，人类值守）
                  </span>
                )}
              </div>
            </div>
          );
        })}
        <div className="flex items-center gap-2 pt-1 border-t border-slate-800">
          <span className="text-[10px] text-slate-500">每天切班时刻：</span>
          <input
            type="number"
            min={0}
            max={23}
            value={applyHourText}
            onChange={(e) => onApplyHourText(e.target.value)}
            className="w-16 px-2 py-1 rounded-lg bg-slate-900/80 border border-slate-700 text-xs outline-none focus:border-cyan-500"
          />
          <span className="text-[10px] text-slate-500">
            点（0-23）；到点自动把值班中继切成当天排班，一天只切一次
          </span>
        </div>
      </div>

      <p className="text-[10px] text-slate-500 mb-3">
        点名 @名字 / 「喊回话」按钮不受值班限制（点名即召唤）。若服务端仍是旧版，值班保存不生效——请先重启服务到 v3。
      </p>

      <div className="flex justify-end gap-2">
        <button
          onClick={onClose}
          className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white border border-slate-700"
        >
          取消
        </button>
        <button
          onClick={onSave}
          disabled={saving}
          className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50"
        >
          {saving ? "保存中…" : "保存设置"}
        </button>
      </div>
    </Modal>
  );
}
