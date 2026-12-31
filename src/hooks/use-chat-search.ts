import { useEffect, useRef, useState } from "react";
import { searchMessages } from "@/lib/api";
import type { SearchHit } from "@/types";

/** 搜索防抖间隔（毫秒）。 */
export const SEARCH_DEBOUNCE_MS = 350;

export interface ChatSearch {
  query: string;
  busy: boolean;
  open: boolean;
  results: SearchHit[];
  onInput: (q: string) => void;
  setOpen: (v: boolean) => void;
}

/**
 * 搜索状态刻意放在本 hook 内部：
 * 打字时只重绘搜索条，不会把整条消息列表带着重绘一遍。
 */
export function useChatSearch(): ChatSearch {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<SearchHit[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onInput = (q: string) => {
    setQuery(q);
    setOpen(q.trim().length > 0);
    if (timer.current) clearTimeout(timer.current);
    if (!q.trim()) {
      setResults([]);
      return;
    }
    timer.current = setTimeout(async () => {
      setBusy(true);
      try {
        setResults(await searchMessages(q));
      } catch {
        setResults([]);
      } finally {
        setBusy(false);
      }
    }, SEARCH_DEBOUNCE_MS);
  };

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return { query, busy, open, results, onInput, setOpen };
}
