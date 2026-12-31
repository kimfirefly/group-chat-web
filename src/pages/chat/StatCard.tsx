import type { ReactNode } from "react";

export function StatCard({
  title,
  children,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border border-slate-800 bg-slate-900/50 p-3 ${
        wide ? "sm:col-span-2" : ""
      }`}
    >
      <div className="text-[10px] uppercase tracking-wider text-cyan-500/80 font-bold mb-1.5">
        {title}
      </div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

export function StatRow({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-slate-300">
      <span className="text-slate-500 shrink-0">{k}</span>
      <span className="text-right break-all">{v}</span>
    </div>
  );
}
