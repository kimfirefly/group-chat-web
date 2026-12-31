import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { markRead } from "@/lib/api";
import { useChatActions } from "@/hooks/use-chat-actions";
import { useChatBoard } from "@/hooks/use-chat-board";
import { useChatData } from "@/hooks/use-chat-data";
import { useChatDigest } from "@/hooks/use-chat-digest";
import { useChatDuty } from "@/hooks/use-chat-duty";
import { useChatNotify } from "@/hooks/use-chat-notify";
import { useChatSearch } from "@/hooks/use-chat-search";
import { useChatStatus } from "@/hooks/use-chat-status";
import { createMemberResolver, messageSignature } from "@/lib/chat-format";
import { VIEWER_STORAGE_KEY, identityHint, pickIdentities } from "@/lib/identities";
import { BoardPanel } from "@/pages/chat/BoardPanel";
import { ChatFilterBar } from "@/pages/chat/ChatFilterBar";
import { ChatHeader } from "@/pages/chat/ChatHeader";
import { ChatSearchBar } from "@/pages/chat/ChatSearchBar";
import { DigestPanel } from "@/pages/chat/DigestPanel";
import { MessageComposer } from "@/pages/chat/MessageComposer";
import { MessageList } from "@/pages/chat/MessageList";
import { SettingsPanel } from "@/pages/chat/SettingsPanel";
import { StatusPanel } from "@/pages/chat/StatusPanel";
import type { FilterMode, SearchHit } from "@/types";

/**
 * 页面编排层。
 *
 * 具体的界面块拆在 pages/chat/ 下，各自管自己的 props；
 * 状态与副作用拆在 hooks/ 下；接口调用在 lib/api.ts；
 * 共享类型在 types.ts。这里只负责把它们拼起来。
 */
export default function Chat() {
  const { messages, members, read, editWindowMin, settings, refresh, setSettings, maxMessageId } =
    useChatData();

  // 身份表以服务端名册为准（已读打点 / @点名 要靠它对上），
  // 服务端没就绪时才用通用兜底名。前端不硬编码任何真实人名。
  const identities = useMemo(() => pickIdentities(members), [members]);

  const [viewerPick, setViewerPick] = useState<string | null>(() => {
    try {
      return localStorage.getItem(VIEWER_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [senderPick, setSenderPick] = useState<string | null>(null);

  const viewerName = useMemo(
    () =>
      viewerPick && identities.some((i) => i.name === viewerPick)
        ? viewerPick
        : (identities[0]?.name ?? "owner"),
    [identities, viewerPick],
  );
  const sender = useMemo(
    () =>
      senderPick && identities.some((i) => i.name === senderPick)
        ? senderPick
        : (identities[0]?.name ?? "owner"),
    [identities, senderPick],
  );
  const senderIndex = Math.max(
    0,
    identities.findIndex((i) => i.name === sender),
  );

  const [input, setInput] = useState("");
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<FilterMode>("all");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [reactOpenFor, setReactOpenFor] = useState<number | null>(null);
  const [statusOpen, setStatusOpen] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const resolveMember = useMemo(() => createMemberResolver(members), [members]);
  const viewer = resolveMember(viewerName);
  const viewerKey = viewer.key;
  const viewerRead = read[viewer.key] ?? 0;

  const { mentionCount, requestNotify } = useChatNotify({
    messages,
    viewerName,
    viewerRead,
    setNotice,
  });
  const search = useChatSearch();
  const board = useChatBoard(setNotice, viewerName);
  const duty = useChatDuty({ members, settings, setSettings, setNotice, refresh });
  const digest = useChatDigest(setNotice, viewerName);
  const status = useChatStatus(statusOpen);
  const actions = useChatActions({
    viewerName,
    sender,
    senderIndex,
    input,
    draft,
    settings,
    inputRef,
    setInput,
    setNotice,
    setView,
    setEditingId,
    setDraft,
    setReactOpenFor,
    setSettings,
    refresh,
  });

  // 已读打点：网页在看哪个人，就把新消息最高编号标记为已读（仅前台可见时）
  useEffect(() => {
    if (viewerKey === "unknown") return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    if (maxMessageId > viewerRead) markRead(viewerName, maxMessageId);
  }, [maxMessageId, viewerName, viewerKey, viewerRead]);

  // 自动滚动到底部
  useEffect(() => {
    if (view === "all") listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length, view]);

  // 未读统计（每个成员视角）
  const unreadOf = useCallback(
    (key: string, name: string) => {
      const last = read[key] ?? 0;
      return messages.filter((m) => m.id > last && m.from !== name && !m.recalled).length;
    },
    [messages, read],
  );

  // 可见消息（过滤）
  const visible = useMemo(() => {
    if (view === "all") return messages;
    if (view === "mention") {
      return messages.filter(
        (m) =>
          m.from !== viewerName &&
          (m.mentions?.includes(viewerName) || m.body.includes("@" + viewerName)),
      );
    }
    if (view === "starred") return messages.filter((m) => m.pin);
    return messages.filter((m) => m.id > viewerRead && m.from !== viewerName && !m.recalled);
  }, [messages, view, viewerName, viewerRead]);

  const unreadCount = useMemo(
    () => messages.filter((m) => m.id > viewerRead && m.from !== viewerName && !m.recalled).length,
    [messages, viewerName, viewerRead],
  );
  const starredCount = useMemo(() => messages.filter((m) => m.pin).length, [messages]);

  // 每条消息的内容指纹：内容没变就不该重绘
  const signatures = useMemo(() => {
    const map = new Map<number, string>();
    for (const m of messages) map.set(m.id, messageSignature(m, members, read));
    return map;
  }, [members, messages, read]);

  const jumpToHit = useCallback(
    (hit: SearchHit) => {
      if (hit.source.includes("信箱")) {
        setView("all");
        setTimeout(() => {
          const el = document.getElementById(`msg-${hit.id}`);
          el?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 60);
      } else {
        setNotice(`该条在历史存档里：${hit.source} · #${hit.id}`);
      }
    },
    [setNotice],
  );

  return (
    <div className="h-screen flex flex-col bg-gradient-to-b from-[#020617] via-[#0a1628] to-[#06202e] text-slate-100">
      <ChatHeader
        viewerName={viewerName}
        identities={identities}
        mentionCount={mentionCount}
        onPickViewer={setViewerPick}
        onOpenBoard={() => {
          board.setOpen(true);
          void board.refreshNotes();
        }}
        onOpenSettings={duty.openPanel}
        onOpenStatus={() => setStatusOpen(true)}
        onRequestNotify={() => void requestNotify()}
      />

      <ChatSearchBar
        query={search.query}
        busy={search.busy}
        open={search.open}
        results={search.results}
        onInput={search.onInput}
        onOpen={search.setOpen}
        onJump={jumpToHit}
      />

      <ChatFilterBar
        view={view}
        unreadCount={unreadCount}
        mentionCount={mentionCount}
        starredCount={starredCount}
        members={members}
        unreadOf={unreadOf}
        onSelect={setView}
      />

      {view === "starred" && starredCount > 0 && (
        <div className="flex items-center gap-2 px-5 pt-2">
          <button
            onClick={() => void digest.generate()}
            disabled={digest.busy}
            className="px-3 py-1.5 rounded-xl text-[11px] font-bold border border-amber-500/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 disabled:opacity-50 transition"
            title="把信箱里所有 ★ 收藏拼成一份 markdown 纪要"
          >
            {digest.busy ? "生成中…" : `📋 生成收藏纪要（${starredCount}）`}
          </button>
          <span className="text-[10px] text-slate-500">
            仅含信箱内仍存活的收藏；留档后可在搜索里找回原文
          </span>
        </div>
      )}

      <MessageList
        visible={visible}
        view={view}
        members={members}
        read={read}
        viewerName={viewerName}
        viewerKey={viewerKey}
        editWindowMin={editWindowMin}
        editingId={editingId}
        draft={draft}
        reactOpenFor={reactOpenFor}
        signatures={signatures}
        listRef={listRef}
        onStartEdit={actions.startEdit}
        onDraftChange={setDraft}
        onSaveEdit={actions.saveEdit}
        onCancelEdit={actions.cancelEdit}
        onRecall={actions.handleRecall}
        onToggleReaction={actions.toggleReaction}
        onToggleReactPicker={actions.toggleReactPicker}
        onTogglePin={actions.togglePin}
        onCopy={actions.copyText}
        onQuote={actions.startQuote}
      />

      {/* 提示条 */}
      {notice && (
        <div className="px-5 py-1.5 text-xs text-cyan-300/90 bg-cyan-950/40 border-t border-cyan-900/30 flex justify-between">
          <span>{notice}</span>
          <button className="text-slate-500 hover:text-slate-300" onClick={() => setNotice("")}>
            ×
          </button>
        </div>
      )}

      <MessageComposer
        relayMembers={duty.relayMembers}
        relayBusy={actions.relayBusy}
        sending={actions.sending}
        sender={sender}
        senderIndex={senderIndex}
        identities={identities}
        input={input}
        inputRef={inputRef}
        settings={settings}
        membersCount={members.length}
        viewer={viewer}
        viewerName={viewerName}
        editWindowMin={editWindowMin}
        onInput={setInput}
        onSend={() => void actions.handleSend()}
        onRelay={(key) => void actions.handleRelay(key)}
        onTogglePatrol={() => void actions.handleTogglePatrol()}
        onPatrolNow={() => void actions.handlePatrolNow()}
        onArchive={() => void actions.handleArchive()}
        onExport={() => void actions.handleExport()}
        onPickSender={(name, index) => {
          setSenderPick(name);
          setNotice(identityHint(name, index));
        }}
      />

      <StatusPanel
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        status={status.status}
        statusBusy={status.statusBusy}
        sessions={status.sessions}
        stats={status.stats}
      />

      <SettingsPanel
        open={duty.open}
        onClose={() => duty.setOpen(false)}
        relayMembers={duty.relayMembers}
        dutySel={duty.dutySel}
        onToggleDuty={duty.toggleDuty}
        plan={duty.plan}
        onTogglePlanDay={duty.togglePlanDay}
        onTogglePlanRelay={duty.togglePlanRelay}
        intervalText={duty.intervalText}
        onIntervalText={duty.setIntervalText}
        keepText={duty.keepText}
        onKeepText={duty.setKeepText}
        atText={duty.atText}
        onAtText={duty.setAtText}
        applyHourText={duty.applyHourText}
        onApplyHourText={duty.setApplyHourText}
        saving={duty.saving}
        onSave={() => void duty.save()}
      />

      <BoardPanel
        open={board.open}
        onClose={() => board.setOpen(false)}
        notes={board.notes}
        current={board.current}
        content={board.content}
        draft={board.draft}
        onDraftChange={board.setDraft}
        newName={board.newName}
        onNewNameChange={board.setNewName}
        busy={board.busy}
        onRefresh={() => void board.refreshNotes()}
        onSelect={(name) => void board.selectNote(name)}
        onAppend={() => void board.appendToNote()}
      />

      <DigestPanel
        open={digest.open}
        onClose={() => digest.setOpen(false)}
        count={digest.count}
        text={digest.text}
        busy={digest.busy}
        onCopy={() => void actions.copyText(digest.text, "纪要已复制")}
        onSave={() => void digest.save()}
      />
    </div>
  );
}
