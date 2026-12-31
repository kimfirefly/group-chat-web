import { useEffect, useState } from "react";
import { fetchSessions, fetchStats, fetchStatus } from "@/lib/api";
import type { ServerStatus, SessionsInfo, StatsInfo } from "@/types";

/** 状态面板刷新间隔（毫秒）。 */
export const STATUS_POLL_MS = 10000;

export interface ChatStatus {
  status: ServerStatus | null;
  statusBusy: boolean;
  sessions: SessionsInfo | null;
  stats: StatsInfo | null;
}

/** 面板打开时才轮询；关掉就不再打请求。 */
export function useChatStatus(open: boolean): ChatStatus {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [sessions, setSessions] = useState<SessionsInfo | null>(null);
  const [stats, setStats] = useState<StatsInfo | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const load = async () => {
      setStatusBusy(true);
      try {
        const s = await fetchStatus();
        if (alive) setStatus(s);
      } catch {
        if (alive) setStatus(null);
      }
      try {
        const ses = await fetchSessions();
        if (alive) setSessions(ses);
      } catch {
        if (alive) setSessions(null);
      }
      try {
        const st = await fetchStats(1);
        if (alive) setStats(st);
      } catch {
        if (alive) setStats(null);
      }
      if (alive) setStatusBusy(false);
    };
    void load();
    const t = setInterval(() => void load(), STATUS_POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [open]);

  return { status, statusBusy, sessions, stats };
}
