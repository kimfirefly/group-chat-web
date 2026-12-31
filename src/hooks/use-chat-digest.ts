import { useCallback, useState } from "react";
import { appendNote, fetchPinDigest } from "@/lib/api";

export interface ChatDigest {
  open: boolean;
  setOpen: (v: boolean) => void;
  text: string;
  count: number;
  busy: boolean;
  generate: () => Promise<void>;
  save: () => Promise<void>;
}

/** ★ 收藏 → markdown 纪要。 */
export function useChatDigest(setNotice: (v: string) => void, by: string): ChatDigest {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);

  const generate = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { count: n, digest } = await fetchPinDigest();
      setCount(n);
      setText(digest || "（没有已收藏的消息）");
      setOpen(true);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "生成纪要失败");
    } finally {
      setBusy(false);
    }
  }, [busy, setNotice]);

  const save = useCallback(async () => {
    if (!text || busy) return;
    const d = new Date();
    const p2 = (n: number) => String(n).padStart(2, "0");
    const name = `收藏纪要-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}.md`;
    setBusy(true);
    try {
      await appendNote(name, by, text);
      setOpen(false);
      setNotice(`📌 纪要已存进共享资料区\`${name}\`（可在「📝 白板」查看）`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "保存纪要失败");
    } finally {
      setBusy(false);
    }
  }, [busy, by, setNotice, text]);

  return { open, setOpen, text, count, busy, generate, save };
}
