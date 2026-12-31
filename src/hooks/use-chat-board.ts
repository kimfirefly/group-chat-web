import { useCallback, useState } from "react";
import { appendNote, listNotes, readNote } from "@/lib/api";
import type { NoteInfo } from "@/types";

export interface ChatBoard {
  open: boolean;
  setOpen: (v: boolean) => void;
  notes: NoteInfo[];
  current: string;
  content: string;
  draft: string;
  setDraft: (v: string) => void;
  newName: string;
  setNewName: (v: string) => void;
  busy: boolean;
  refreshNotes: (select?: string) => Promise<void>;
  selectNote: (name: string) => Promise<void>;
  appendToNote: () => Promise<void>;
}

/** 共享白板：浏览 / 追加便签。 */
export function useChatBoard(setNotice: (v: string) => void, by: string): ChatBoard {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<NoteInfo[]>([]);
  const [current, setCurrent] = useState("");
  const [content, setContent] = useState("");
  const [draft, setDraft] = useState("");
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const refreshNotes = useCallback(
    async (select?: string) => {
      try {
        const list = await listNotes();
        setNotes(list);
        const name = select ?? current ?? (list.length ? list[0].name : "");
        if (name) {
          setCurrent(name);
          setContent(await readNote(name));
        } else {
          setCurrent("");
          setContent("");
        }
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "读取白板失败");
      }
    },
    [current, setNotice],
  );

  const selectNote = useCallback(
    async (name: string) => {
      if (busy) return;
      setBusy(true);
      try {
        await refreshNotes(name);
      } finally {
        setBusy(false);
      }
    },
    [busy, refreshNotes],
  );

  const appendToNote = useCallback(async () => {
    const text = draft.trim();
    const name = newName.trim() || current;
    if (!text) {
      setNotice("先写点内容再追加～");
      return;
    }
    if (!name) {
      setNotice("选一个便签，或填个新便签名");
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const c = await appendNote(name, by, text);
      setCurrent(name);
      setContent(c);
      setDraft("");
      setNewName("");
      await refreshNotes(name);
      setNotice(`✍️ 已追加到 ${name}`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "追加失败");
    } finally {
      setBusy(false);
    }
  }, [busy, by, current, draft, newName, refreshNotes, setNotice]);

  return {
    open,
    setOpen,
    notes,
    current,
    content,
    draft,
    setDraft,
    newName,
    setNewName,
    busy,
    refreshNotes,
    selectNote,
    appendToNote,
  };
}
