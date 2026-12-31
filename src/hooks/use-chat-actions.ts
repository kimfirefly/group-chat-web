import { useCallback, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import {
  callArchive,
  callRelay,
  editMessage,
  patrolNow,
  pinMessage,
  reactMessage,
  recallMessage,
  sendMessage,
  triggerExportDownload,
  updateSettings,
} from "@/lib/api";
import { identitySentNotice } from "@/lib/identities";
import type { ChatSettings, FilterMode, Message } from "@/types";

export interface ChatActionsDeps {
  viewerName: string;
  sender: string;
  senderIndex: number;
  input: string;
  draft: string;
  settings: ChatSettings | null;
  inputRef: RefObject<HTMLInputElement | null>;
  setInput: Dispatch<SetStateAction<string>>;
  setNotice: Dispatch<SetStateAction<string>>;
  setView: Dispatch<SetStateAction<FilterMode>>;
  setEditingId: Dispatch<SetStateAction<number | null>>;
  setDraft: Dispatch<SetStateAction<string>>;
  setReactOpenFor: Dispatch<SetStateAction<number | null>>;
  setSettings: (s: ChatSettings) => void;
  refresh: () => Promise<void>;
}

export interface ChatActions {
  sending: boolean;
  relayBusy: string | null;
  handleSend: () => Promise<void>;
  handleRelay: (key: string) => Promise<void>;
  handleArchive: () => Promise<void>;
  handleExport: () => Promise<void>;
  handlePatrolNow: () => Promise<void>;
  handleTogglePatrol: () => Promise<void>;
  startEdit: (msg: Message) => void;
  saveEdit: (msg: Message) => Promise<void>;
  cancelEdit: () => void;
  handleRecall: (msg: Message) => Promise<void>;
  toggleReaction: (msg: Message, emoji: string) => Promise<void>;
  toggleReactPicker: (msg: Message) => void;
  togglePin: (msg: Message) => Promise<void>;
  copyText: (text: string, label?: string) => Promise<void>;
  startQuote: (msg: Message) => void;
}

/** 所有会改动服务端状态的动作集中在这里，页面组件只负责编排。 */
export function useChatActions(deps: ChatActionsDeps): ChatActions {
  const {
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
  } = deps;

  const [sending, setSending] = useState(false);
  const [relayBusy, setRelayBusy] = useState<string | null>(null);

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      await sendMessage(text, sender);
      setInput("");
      const sent = identitySentNotice(sender, senderIndex);
      if (sent) setNotice(sent);
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "发送失败");
    } finally {
      setSending(false);
    }
  }, [input, refresh, sender, senderIndex, sending, setInput, setNotice]);

  const handleRelay = useCallback(
    async (key: string) => {
      if (relayBusy) return;
      setRelayBusy(key);
      setNotice("中继已出发，正在等 AI 回话…");
      try {
        const out = await callRelay(key);
        setNotice(out.split("\n").filter(Boolean).slice(-1)[0] || "中继完成");
        await refresh();
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "中继失败");
      } finally {
        setRelayBusy(null);
      }
    },
    [refresh, relayBusy, setNotice],
  );

  const handleArchive = useCallback(async () => {
    if (relayBusy) return;
    setRelayBusy("archive");
    setNotice("正在整理聊天记录…");
    try {
      const out = await callArchive();
      setNotice(out.split("\n").filter(Boolean).slice(-1)[0] || "留档完成");
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "留档失败");
    } finally {
      setRelayBusy(null);
    }
  }, [refresh, relayBusy, setNotice]);

  const handleExport = useCallback(async () => {
    if (relayBusy) return;
    setRelayBusy("export");
    setNotice("正在打包导出…（信箱+全档+资料目录）");
    try {
      const zip = await triggerExportDownload();
      setNotice(zip ? `导出完成 📦 ${zip}` : "导出完成（文件夹已生成，无 zip）");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "导出失败");
    } finally {
      setRelayBusy(null);
    }
  }, [relayBusy, setNotice]);

  const handlePatrolNow = useCallback(async () => {
    if (relayBusy) return;
    setRelayBusy("patrol");
    setNotice("⚡ 一键巡群中：正在扫描全体成员的信箱…");
    try {
      const s = await patrolNow();
      const parts: string[] = [];
      if (s.paused) parts.push("圆桌本在休会（已强制复位）");
      if (s.called.length) parts.push(`已叫醒：${s.called.join("、")}`);
      if (s.none.length) parts.push(`无待回：${s.none.join("、")}`);
      if (s.busySkipped.length) parts.push(`忙跳过：${s.busySkipped.join("、")}`);
      setNotice(`⚡ 一键巡群完成 ✓ ${parts.join(" · ") || "全员已扫过，都干净"}`);
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "一键巡群失败");
    } finally {
      setRelayBusy(null);
    }
  }, [refresh, relayBusy, setNotice]);

  const handleTogglePatrol = useCallback(async () => {
    if (!settings) return;
    try {
      const s = await updateSettings({ autoPatrol: !settings.autoPatrol });
      setSettings(s);
      setNotice(
        s.autoPatrol
          ? `自动巡群已开 🔄 每 ${s.patrolIntervalSec} 秒扫一次信箱，有待回消息 AI 自动接话`
          : "自动巡群已关，回到手动点「喊回话」模式",
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "保存设置失败");
    }
  }, [setNotice, setSettings, settings]);

  const startEdit = useCallback(
    (msg: Message) => {
      setEditingId(msg.id);
      setDraft(msg.body);
    },
    [setDraft, setEditingId],
  );

  const saveEdit = useCallback(
    async (msg: Message) => {
      const text = draft.trim();
      if (!text) return;
      try {
        await editMessage(msg.id, text, viewerName);
        setEditingId(null);
        await refresh();
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "编辑失败");
      }
    },
    [draft, refresh, setEditingId, setNotice, viewerName],
  );

  const cancelEdit = useCallback(() => setEditingId(null), [setEditingId]);

  const handleRecall = useCallback(
    async (msg: Message) => {
      if (!window.confirm(`确认撤回 #${msg.id} 这条消息？（30 分钟窗口内可反悔前随时改）`)) return;
      try {
        await recallMessage(msg.id, viewerName);
        await refresh();
        setNotice(`#${msg.id} 已撤回 🫥`);
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "撤回失败");
      }
    },
    [refresh, setNotice, viewerName],
  );

  const toggleReaction = useCallback(
    async (msg: Message, emoji: string) => {
      try {
        await reactMessage(msg.id, emoji, viewerName);
        await refresh();
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "回应失败");
      }
    },
    [refresh, setNotice, viewerName],
  );

  const toggleReactPicker = useCallback(
    (msg: Message) => setReactOpenFor((prev) => (prev === msg.id ? null : msg.id)),
    [setReactOpenFor],
  );

  const togglePin = useCallback(
    async (msg: Message) => {
      try {
        const pin = await pinMessage(msg.id, viewerName);
        setNotice(
          pin ? `📌 已收藏 #${msg.id}（可在「★ 收藏」视图查看）` : `已取消收藏 #${msg.id}`,
        );
        await refresh();
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "收藏失败");
      }
    },
    [refresh, setNotice, viewerName],
  );

  const copyText = useCallback(
    async (text: string, label = "已复制到剪贴板") => {
      try {
        await navigator.clipboard.writeText(text);
        setNotice(label);
      } catch {
        try {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          document.body.removeChild(ta);
          setNotice(label);
        } catch {
          setNotice("复制失败：请手动选中复制");
        }
      }
    },
    [setNotice],
  );

  const startQuote = useCallback(
    (msg: Message) => {
      const first = ((msg.body || "").split("\n").find((l) => l.trim()) || "").trim();
      const summary = first.length > 60 ? first.slice(0, 60) + "…" : first;
      setInput(`> [引用 #${msg.id} ${msg.from}]：${summary}\n\n`);
      setView("all");
      setNotice(`已带上引用 #${msg.id}（${msg.from}），接着写你的话即可 ↩️`);
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.scrollIntoView({ block: "nearest" });
      }, 80);
    },
    [inputRef, setInput, setNotice, setView],
  );

  return {
    sending,
    relayBusy,
    handleSend,
    handleRelay,
    handleArchive,
    handleExport,
    handlePatrolNow,
    handleTogglePatrol,
    startEdit,
    saveEdit,
    cancelEdit,
    handleRecall,
    toggleReaction,
    toggleReactPicker,
    togglePin,
    copyText,
    startQuote,
  };
}
