"use client";

import clsx from "clsx";
import type { ReactNode } from "react";
import { initials, toneClass, type Tone } from "@/lib/format";

export function Card({ title, note, right, children, className }: { title?: ReactNode; note?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx("rise min-w-0 rounded-2xl border border-line bg-panel p-5 shadow-[0_1px_2px_rgba(15,27,45,.04),0_8px_24px_rgba(15,27,45,.04)]", className)}>
      {(title || right) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            {title && <h3 className="text-[15px] font-semibold text-ink">{title}</h3>}
            {note && <p className="mt-0.5 text-[13px] text-muted">{note}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHead({ title, sub, right }: { title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        {sub && <p className="mt-1 max-w-3xl text-sm text-muted">{sub}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

export function Kpi({ label, value, tone, sub, foot, icon }: { label: string; value: ReactNode; tone?: Tone; sub?: ReactNode; foot?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="rise flex min-w-0 flex-col rounded-2xl border border-line bg-panel p-4 shadow-[0_1px_2px_rgba(15,27,45,.04)]">
      <div className="flex items-center justify-between gap-2 text-[12px] font-medium uppercase tracking-wide text-muted">
        <span>{label}</span>
        {icon && <span className="text-muted/70">{icon}</span>}
      </div>
      <div className={clsx("num mt-1.5 text-[30px] font-semibold leading-none", toneClass(tone))}>{value}</div>
      {sub && <div className="mt-2 text-[12.5px] leading-snug text-muted">{sub}</div>}
      {foot && <div className="mt-3 border-t border-line pt-2.5 text-[12px]">{foot}</div>}
    </div>
  );
}

const CHIP: Record<string, string> = {
  good: "bg-good-bg text-good",
  watch: "bg-watch-bg text-watch",
  act: "bg-act-bg text-act",
};
export function Chip({ children, tone }: { children: ReactNode; tone?: Tone }) {
  return (
    <span className={clsx("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-medium",
      tone && tone !== "none" ? CHIP[tone] : "bg-panel-2 text-muted ring-1 ring-line")}>{children}</span>
  );
}

export function StateDot({ tone }: { tone?: Tone }) {
  const c = tone === "good" ? "bg-good" : tone === "watch" ? "bg-watch" : tone === "act" ? "bg-act" : "bg-muted";
  return (
    <span className="relative inline-flex size-2.5">
      {tone === "good" && <span className={clsx("absolute inline-flex size-full animate-ping rounded-full opacity-50", c)} />}
      <span className={clsx("relative inline-flex size-2.5 rounded-full", c)} />
    </span>
  );
}

export function Avatar({ name, color }: { name: string; color: string }) {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full text-[12px] font-semibold text-white" style={{ background: color }}>
      {initials(name)}
    </span>
  );
}

/** Progress against target with a tick where pace says it should be. */
export function Progress({ value, pace, color, height = 6 }: { value: number | null | undefined; pace?: number; color?: string; height?: number }) {
  return (
    <div className="relative w-full overflow-hidden rounded-full bg-grid" style={{ height }}>
      <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(0, (value ?? 0) * 100))}%`, background: color ?? "var(--accent)" }} />
      {pace != null && <div className="absolute -inset-y-0.5 w-0.5 bg-ink" style={{ left: `${Math.min(100, pace * 100)}%` }} title="Where pace says sales should be now" />}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-lg border border-line bg-panel p-0.5">
      {options.map(([v, t]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}
          className={clsx("shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors", v === value ? "bg-ink text-panel" : "text-muted hover:text-ink")}>{t}</button>
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-panel px-6 py-14 text-center">
      <p className="text-lg font-semibold">{title}</p>
      <div className="mx-auto mt-2 max-w-md text-sm text-muted">{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-xl bg-grid", className)} />;
}

export function LoadingPage() {
  return (
    <div className="flex flex-col gap-5">
      <Skeleton className="h-9 w-72" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-32" />)}</div>
      <Skeleton className="h-80" />
    </div>
  );
}

export const T = {
  table: "w-full border-collapse text-[13px]",
  th: "sticky top-0 z-10 whitespace-nowrap border-b border-line bg-panel px-3 py-2.5 text-left text-[11.5px] font-medium uppercase tracking-wide text-muted",
  td: "border-b border-line px-3 py-2.5 align-middle",
  n: "text-right whitespace-nowrap",
};

export const btn = {
  primary: "inline-flex items-center gap-2 rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:opacity-90 disabled:opacity-50",
  ghost: "inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-3.5 py-2 text-sm font-medium text-ink hover:bg-panel-2",
};
// 16px text on phones so iOS does not zoom in when a field is tapped
export const input = "min-h-9 rounded-lg border border-line bg-panel-2 px-3 py-1.5 text-base text-ink sm:text-sm";

export function NoAccess() {
  return <Empty title="This page is for CCC admins">Your role can see the Overview, Rep tracker, Focus lines and Issues for your own area.</Empty>;
}
