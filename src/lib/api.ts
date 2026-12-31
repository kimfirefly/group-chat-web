import type { ChatSettings, ExportResult, MessagesResponse, NoteInfo, SearchHit, ServerStatus, SessionsInfo, StatsInfo } from "@/types";

export async function fetchMessages(): Promise<MessagesResponse> {
  const r = await fetch("/api/messages");
  if (!r.ok) throw new Error("读取信箱失败");
  return r.json();
}

export async function fetchStatus(): Promise<ServerStatus> {
  const r = await fetch("/api/status");
  if (!r.ok) throw new Error("读取系统状态失败");
  return r.json();
}

// v4.2：常驻会话状态（ACP 守护 + pi 持久会话）
export async function fetchSessions(): Promise<SessionsInfo> {
  const r = await fetch("/api/sessions");
  if (!r.ok) throw new Error("读取会话状态失败");
  return r.json();
}

// v4.4：巡群报表
export async function fetchStats(days = 1): Promise<StatsInfo> {
  const r = await fetch(`/api/stats?days=${days}`);
  if (!r.ok) throw new Error("读取巡群报表失败");
  return r.json();
}

export async function sendMessage(text: string, from = "owner"): Promise<void> {
  const r = await fetch("/api/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, from }),
  });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.error || "发送失败");
}

export async function callRelay(key: string): Promise<string> {
  const r = await fetch(`/api/relay/${key}`, { method: "POST" });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "中继调用失败");
  return data.output || "";
}

export async function callArchive(): Promise<string> {
  const r = await fetch("/api/archive", { method: "POST" });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "留档失败");
  return data.output || "";
}

export async function fetchSettings(): Promise<ChatSettings> {
  const r = await fetch("/api/settings");
  if (!r.ok) throw new Error("读取设置失败");
  return r.json();
}

export async function updateSettings(patch: Partial<ChatSettings>): Promise<ChatSettings> {
  const r = await fetch("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.error || "保存设置失败");
  return data;
}

export async function editMessage(id: number, text: string, by: string): Promise<void> {
  const r = await fetch("/api/edit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, text, by }),
  });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.error || "编辑失败");
}

export async function recallMessage(id: number, by: string): Promise<void> {
  const r = await fetch("/api/recall", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, by }),
  });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.error || "撤回失败");
}

export async function markRead(reader: string, id: number): Promise<void> {
  try {
    await fetch("/api/markread", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reader, id }),
    });
  } catch {
    /* 已读打点失败不阻塞 */
  }
}

export async function reactMessage(id: number, emoji: string, by: string): Promise<Record<string, string[]>> {
  const r = await fetch("/api/react", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, emoji, by }),
  });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.error || "回应失败");
  return data.reactions || {};
}

export async function pinMessage(id: number, by: string): Promise<{ at: string; by: string } | null> {
  const r = await fetch("/api/pin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, by }),
  });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.error || "收藏失败");
  return data.pin || null;
}

// v3.6：收藏纪要
export async function fetchPinDigest(): Promise<{ count: number; digest: string }> {
  const r = await fetch("/api/pindigest");
  const d = await r.json();
  if (!r.ok || !d.ok) throw new Error(d.error || "生成纪要失败");
  return { count: d.count || 0, digest: d.digest || "" };
}

// —— v3.4：共享白板 ——
export async function listNotes(): Promise<NoteInfo[]> {
  const r = await fetch("/api/notes");
  const d = await r.json();
  if (!r.ok || !d.ok) throw new Error(d.error || "读取白板列表失败");
  return d.notes || [];
}
export async function readNote(name: string): Promise<string> {
  const r = await fetch(`/api/note?name=${encodeURIComponent(name)}`);
  const d = await r.json();
  if (!r.ok || !d.ok) throw new Error(d.error || "读取便签失败");
  return d.content || "";
}
export async function appendNote(name: string, by: string, append: string): Promise<string> {
  const r = await fetch("/api/note", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, by, append }),
  });
  const d = await r.json();
  if (!r.ok || !d.ok) throw new Error(d.error || "追加失败");
  return d.content || "";
}

export async function searchMessages(q: string): Promise<SearchHit[]> {
  const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error("搜索失败");
  const data = await r.json();
  return data.results || [];
}

export async function exportChat(): Promise<ExportResult> {
  const r = await fetch("/api/export");
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.error || "导出失败");
  return data;
}

export async function triggerExportDownload(): Promise<string | null> {
  const data = await exportChat();
  if (data.ok && data.zip) {
    window.open(`/files/${encodeURIComponent(data.zip.split("/").pop() || "")}`, "_blank");
    return data.zip;
  }
  return null;
}

export interface PatrolSummary {
  ok: boolean;
  manual?: boolean;
  paused?: boolean;
  called: string[];
  busySkipped: string[];
  none: string[];
  error?: string;
}

export async function patrolNow(): Promise<PatrolSummary> {
  const r = await fetch("/api/patrol", { method: "POST" });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.error || "一键巡群失败");
  return data;
}
