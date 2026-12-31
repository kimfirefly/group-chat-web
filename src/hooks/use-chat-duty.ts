import { useCallback, useMemo, useState } from "react";
import { updateSettings } from "@/lib/api";
import type { ChatSettings, DutyPlanDay, Member } from "@/types";

/** 值班表星期（index = Date.getDay()）。 */
export const WEEK_CN = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export interface ChatDuty {
  open: boolean;
  setOpen: (v: boolean) => void;
  relayMembers: Member[];
  dutySel: string[];
  toggleDuty: (key: string) => void;
  plan: Record<string, DutyPlanDay>;
  togglePlanDay: (day: string) => void;
  togglePlanRelay: (day: string, key: string) => void;
  intervalText: string;
  setIntervalText: (v: string) => void;
  keepText: string;
  setKeepText: (v: string) => void;
  atText: string;
  setAtText: (v: string) => void;
  applyHourText: string;
  setApplyHourText: (v: string) => void;
  saving: boolean;
  openPanel: () => void;
  save: () => Promise<void>;
}

export function useChatDuty(opts: {
  members: Member[];
  settings: ChatSettings | null;
  setSettings: (s: ChatSettings) => void;
  setNotice: (v: string) => void;
  refresh: () => Promise<void>;
}): ChatDuty {
  const { members, settings, setSettings, setNotice, refresh } = opts;

  const [open, setOpen] = useState(false);
  const [dutySel, setDutySel] = useState<string[]>([]);
  const [intervalText, setIntervalText] = useState("90");
  const [keepText, setKeepText] = useState("40");
  const [atText, setAtText] = useState("150");
  const [applyHourText, setApplyHourText] = useState("6");
  const [saving, setSaving] = useState(false);
  const [plan, setPlan] = useState<Record<string, DutyPlanDay>>({});

  const relayMembers = useMemo(() => members.filter((m) => m.relay), [members]);

  const openPanel = useCallback(() => {
    const relayKeys = relayMembers.map((m) => m.key);
    const cur: string[] = settings?.onDuty ?? settings?.activeRelays ?? relayKeys;
    setDutySel(relayKeys.filter((k) => cur.includes(k)));
    setIntervalText(String(settings?.patrolIntervalSec ?? 90));
    setKeepText(String(settings?.autoArchiveKeep ?? 40));
    setAtText(String(settings?.autoArchiveAt ?? 150));
    // 值班表：有 key 就算这天排过班
    const raw = settings?.dutyPlan ?? {};
    const next: Record<string, DutyPlanDay> = {};
    for (let d = 0; d <= 6; d++) {
      const key = String(d);
      next[key] = Object.prototype.hasOwnProperty.call(raw, key)
        ? { enabled: true, relays: raw[key] || [] }
        : { enabled: false, relays: [] };
    }
    setPlan(next);
    setApplyHourText(String(settings?.dutyApplyHour ?? 6));
    setOpen(true);
  }, [relayMembers, settings]);

  const toggleDuty = useCallback((key: string) => {
    setDutySel((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }, []);

  const togglePlanDay = useCallback((day: string) => {
    setPlan((prev) => {
      const p = prev[day] || { enabled: false, relays: [] };
      return { ...prev, [day]: { ...p, enabled: !p.enabled } };
    });
  }, []);

  const togglePlanRelay = useCallback((day: string, key: string) => {
    setPlan((prev) => {
      const p = prev[day] || { enabled: true, relays: [] };
      const has = p.relays.includes(key);
      return {
        ...prev,
        [day]: {
          ...p,
          enabled: true,
          relays: has ? p.relays.filter((k) => k !== key) : [...p.relays, key],
        },
      };
    });
  }, []);

  const save = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const patch: Partial<ChatSettings> = {
        patrolIntervalSec: Math.min(3600, Math.max(15, Math.round(Number(intervalText) || 90))),
        autoArchiveKeep: Math.min(200, Math.max(10, Math.round(Number(keepText) || 40))),
        autoArchiveAt: Math.min(2000, Math.max(30, Math.round(Number(atText) || 150))),
        activeRelays: dutySel,
        // 值班表：有启用的日子才发对象，全部没启用 = 关闭值班表
        dutyPlan: (() => {
          const enabled = Object.entries(plan).filter(([, v]) => v.enabled);
          if (!enabled.length) return null;
          const obj: Record<string, string[]> = {};
          for (const [d, v] of enabled) obj[d] = v.relays;
          return obj;
        })(),
        dutyApplyHour: Math.min(23, Math.max(0, Math.round(Number(applyHourText) || 6))),
      };
      const s = await updateSettings(patch);
      setSettings(s);
      setOpen(false);
      const dutyNames = relayMembers.filter((m) => dutySel.includes(m.key)).map((m) => m.name);
      setNotice(
        `已保存 ✓ 值班中继：${dutyNames.join("、") || "全员休息"} · 值班表：${patch.dutyPlan ? "已排班" : "未启用"}`,
      );
      await refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "保存设置失败");
    } finally {
      setSaving(false);
    }
  }, [applyHourText, atText, dutySel, intervalText, keepText, plan, refresh, relayMembers, saving, setNotice, setSettings]);

  return {
    open,
    setOpen,
    relayMembers,
    dutySel,
    toggleDuty,
    plan,
    togglePlanDay,
    togglePlanRelay,
    intervalText,
    setIntervalText,
    keepText,
    setKeepText,
    atText,
    setAtText,
    applyHourText,
    setApplyHourText,
    saving,
    openPanel,
    save,
  };
}
