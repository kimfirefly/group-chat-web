import { useEffect, useMemo, useRef } from "react";
import type { Message } from "@/types";

/** 被 @ 点名时的提示音。 */
function beep() {
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    o.type = "sine";
    o.frequency.value = 1320;
    g.gain.setValueAtTime(0.05, ctx.currentTime);
    o.start();
    o.stop(ctx.currentTime + 0.15);
    o.onended = () => {
      void ctx.close();
    };
  } catch {
    /* 无音频设备时静默 */
  }
}

export interface ChatNotify {
  /** 被 @ 到过的消息号集合。 */
  mentionIds: Set<number>;
  /** 还没读到的 @ 数量。 */
  mentionCount: number;
  requestNotify: () => Promise<void>;
}

export function useChatNotify(opts: {
  messages: Message[];
  viewerName: string;
  viewerRead: number;
  setNotice: (v: string) => void;
}): ChatNotify {
  const { messages, viewerName, viewerRead, setNotice } = opts;
  const seenMentionId = useRef(0);
  const lastNotifyId = useRef(0);

  const mentionIds = useMemo(() => {
    const set = new Set<number>();
    for (const m of messages) {
      if (
        m.from !== viewerName &&
        (m.mentions?.includes(viewerName) || m.body.includes("@" + viewerName))
      ) {
        set.add(m.id);
      }
    }
    return set;
  }, [messages, viewerName]);

  const mentionCount = useMemo(
    () => [...mentionIds].filter((id) => id > viewerRead).length,
    [mentionIds, viewerRead],
  );

  // 被 @ 点名唤醒：前台 = 提示条 + 提示音；后台 = 系统通知。
  useEffect(() => {
    if (mentionIds.size === 0) return;
    const top = mentionIds.size ? Math.max(...mentionIds) : 0;
    if (top <= seenMentionId.current) return;
    seenMentionId.current = top;
    const fresh = messages.find((m) => m.id === top);
    if (!fresh || fresh.from === viewerName) return;
    setNotice(
      `🔔 ${fresh.from} 在群里 @了你（#${top}）：${fresh.body.replace(/\n/g, " ").slice(0, 60)}`,
    );
    beep();
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification(`🌊 ${fresh.from} @${viewerName}`, { body: fresh.body.slice(0, 80) });
      } catch {
        /* 通知失败不阻塞 */
      }
    }
  }, [mentionIds, messages, viewerName, setNotice]);

  // 页面在后台时，别人发的新消息也弹系统通知。
  useEffect(() => {
    if (!messages.length) return;
    const max = messages.reduce((m, x) => (x.id > m ? x.id : m), 0);
    if (typeof Notification === "undefined" || Notification.permission !== "granted") {
      lastNotifyId.current = max;
      return;
    }
    const hidden = typeof document !== "undefined" && document.visibilityState !== "visible";
    if (hidden) {
      const fresh = messages.filter(
        (m) => m.id > lastNotifyId.current && m.from !== viewerName && m.from !== "系统" && !m.recalled,
      );
      if (fresh.length) {
        const top = fresh[fresh.length - 1];
        try {
          new Notification(`🌊 新消息 #${top.id} ${top.from}`, {
            body: (top.body || "").replace(/\n/g, " ").slice(0, 80),
          });
        } catch {
          /* 忽略 */
        }
      }
    }
    lastNotifyId.current = max;
  }, [messages, viewerName]);

  const requestNotify = async () => {
    if (typeof Notification === "undefined") {
      setNotice("此浏览器不支持系统通知");
      return;
    }
    const p = await Notification.requestPermission();
    setNotice(p === "granted" ? "🔔 被 @ 点名时会弹通知啦" : "通知权限未开启");
  };

  return { mentionIds, mentionCount, requestNotify };
}
