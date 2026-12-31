import { BRAND } from "@/lib/branding";
import { fmtUptime } from "@/lib/chat-format";
import { Modal } from "@/pages/chat/Modal";
import { StatCard, StatRow } from "@/pages/chat/StatCard";
import type { ServerStatus, SessionsInfo, StatsInfo } from "@/types";

export interface StatusPanelProps {
  open: boolean;
  onClose: () => void;
  status: ServerStatus | null;
  statusBusy: boolean;
  sessions: SessionsInfo | null;
  stats: StatsInfo | null;
}

export function StatusPanel({
  open,
  onClose,
  status,
  statusBusy,
  sessions,
  stats,
}: StatusPanelProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      panelClassName="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950/95 shadow-2xl p-5"
    >
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-base font-bold text-cyan-300">
          🩺 {BRAND.name} · 系统状态{statusBusy ? "（刷新中…）" : ""}
        </h2>
        <button onClick={onClose} className="text-slate-500 hover:text-white">
          ✕ 关闭
        </button>
      </div>
      {!status ? (
        <div className="text-sm text-slate-400 py-8 text-center">
          {statusBusy ? "读取中…" : "读取状态失败（服务未就绪？请先启动服务）"}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <StatCard title="服务">
            <StatRow k="端口" v={`127.0.0.1:${status.server?.port ?? 8791}`} />
            <StatRow
              k="进程"
              v={`PID ${status.server?.pid ?? "?"} · 已运行 ${fmtUptime(status.server?.uptimeSec)}`}
            />
          </StatCard>
          <StatCard title="信箱">
            <StatRow
              k="活消息"
              v={`${status.inbox?.count ?? 0} 条（最新 #${status.inbox?.lastId ?? 0}）`}
            />
            <StatRow k="体积" v={`${(((status.inbox?.bytes ?? 0)) / 1024).toFixed(0)} KB`} />
          </StatCard>
          <StatCard title="巡群 / 值班">
            <StatRow
              k="自动巡群"
              v={status.patrol?.autoPatrol ? `开（每 ${status.patrol?.intervalSec ?? 90}s）` : "关"}
            />
            <StatRow
              k="圆桌"
              v={
                status.patrol?.paused
                  ? `休会中（链长 ${status.patrol?.aiChain ?? 0}）`
                  : `活跃（链长 ${status.patrol?.aiChain ?? 0}）`
              }
            />
            <StatRow
              k="值班中继"
              v={
                status.patrol?.onDuty && status.patrol.onDuty.length
                  ? status.patrol.onDuty.join("、")
                  : "—（需 v3 服务）"
              }
            />
          </StatCard>
          <StatCard title={`📊 巡群报表（近 ${stats?.days ?? 1} 天）`}>
            {Object.entries(stats?.members || {}).length === 0 && (
              <div className="text-slate-500">暂无记录（中继跑一轮就会记账）</div>
            )}
            {Object.entries(stats?.members || {}).map(([k, m]) => (
              <StatRow
                key={k}
                k={`${m.name}`}
                v={`回 ${m.replies} · 跳 ${m.skipped} · 轮 ${m.runs}${m.guard ? ` · 休会 ${m.guard}` : ""}`}
              />
            ))}
            {stats?.totals && (
              <StatRow
                k="合计"
                v={`回 ${stats.totals.replies} · 跳 ${stats.totals.skipped} · 轮 ${stats.totals.runs} · 休会 ${stats.totals.guard}`}
              />
            )}
          </StatCard>
          <StatCard title="🐋 常驻会话（v4.0+）">
            <StatRow
              k="ACP 守护"
              v={
                sessions?.daemon?.alive
                  ? `运行中 · PID ${sessions.daemon.pid} · ${fmtUptime(sessions.daemon.uptimeSec)}`
                  : "未运行（群里会自动回退一次性 headless）"
              }
            />
            <StatRow
              k="ACP 连接"
              v={sessions?.daemon?.acpAlive ? "已连接（持久会话）" : "未连接"}
            />
            {Object.entries(sessions?.daemon?.sessions || {}).map(([m, sid]) => (
              <StatRow key={m} k={`成员会话 ${m}`} v={`${String(sid).slice(0, 8)}…`} />
            ))}
            {(sessions?.pi || []).map((p) => (
              <StatRow
                key={p.file}
                k={`pi 会话 ${p.file.replace(/^.*_/, "").replace(/\.jsonl$/, "")}`}
                v={`${(p.bytes / 1024).toFixed(1)} KB · 持久`}
              />
            ))}
            <StatRow
              k="老式一次性会话"
              v={`${sessions?.legacyOneShotSessions ?? "—"} 个（修复后不再增长）`}
            />
          </StatCard>
          <StatCard title="中继游标">
            {Object.entries(status.relays ?? {}).length === 0 && (
              <div className="text-slate-500">无数据</div>
            )}
            {Object.entries(status.relays ?? {}).map(([k, r]) => (
              <StatRow key={k} k={`${r.name}`} v={`已读 #${r.readId} · 待回 ${r.pending}`} />
            ))}
          </StatCard>
          <StatCard title="自动留档">
            <StatRow
              k="触发"
              v={`积到 ${status.autoArchive?.triggerAt ?? 150} 条自动搬档`}
            />
            <StatRow k="保留" v={`${status.autoArchive?.keep ?? 40} 条活消息`} />
          </StatCard>
          <StatCard title="存档 / 备份">
            <StatRow k="历史存档" v={`${status.archive?.fileCount ?? 0} 份`} />
            <StatRow k="最新" v={status.archive?.latest || "—"} />
            <StatRow
              k="自动备份"
              v={`${status.backups?.count ?? 0} 份（最多 7 份轮换）`}
            />
          </StatCard>
          {status.reminders && (
            <StatCard title={`定时提醒（${status.reminders.count ?? 0} 条）`} wide>
              {(status.reminders.upcoming ?? []).length === 0 ? (
                <div className="text-slate-500">暂无待播报提醒</div>
              ) : (
                (status.reminders.upcoming ?? []).map((r) => (
                  <StatRow
                    key={r.id}
                    k={`${String(r.hour).padStart(2, "0")}:${String(r.minute).padStart(2, "0")}${
                      r.daily ? " 每天" : ""
                    } → ${r.to}`}
                    v={r.text}
                  />
                ))
              )}
            </StatCard>
          )}
        </div>
      )}
    </Modal>
  );
}
