"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { Monitor, Moon, Sun } from "lucide-react";

/** Light, Dark, or Auto (follow the phone / computer). Saved on this device; applied before paint by the root layout. */
export type ThemeChoice = "light" | "dark" | "system";
const KEY = "kf:theme";

export function readTheme(): ThemeChoice {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

export function applyTheme(t: ThemeChoice) {
  try {
    if (t === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch { /* storage blocked: still applies for this visit */ }
  const el = document.documentElement;
  if (t === "system") delete el.dataset.theme;
  else el.dataset.theme = t;
  window.dispatchEvent(new Event("kf:theme"));
}

const OPTIONS: [ThemeChoice, string, typeof Sun][] = [["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "Auto", Monitor]];

/** A three-way switch. `tone="side"` suits the dark/blue dashboard sidebar; default suits light panels. */
export function ThemeSwitch({ tone = "panel" }: { tone?: "panel" | "side" }) {
  const [t, setT] = useState<ThemeChoice>("system");
  useEffect(() => {
    setT(readTheme());
    const on = () => setT(readTheme());
    window.addEventListener("kf:theme", on);
    window.addEventListener("storage", on);
    return () => { window.removeEventListener("kf:theme", on); window.removeEventListener("storage", on); };
  }, []);
  return (
    <div role="radiogroup" aria-label="Theme" className={clsx("grid grid-cols-3 gap-1 rounded-xl p-1", tone === "side" ? "bg-white/10" : "bg-line")}>
      {OPTIONS.map(([v, label, Icon]) => {
        const on = t === v;
        return (
          <button key={v} type="button" role="radio" aria-checked={on} onClick={() => { applyTheme(v); setT(v); }}
            className={clsx("flex items-center justify-center gap-1.5 rounded-lg py-2 text-[12.5px] font-semibold transition",
              tone === "side" ? (on ? "bg-white text-[#0058B8]" : "text-white/80 hover:text-white") : (on ? "bg-panel text-accent shadow-sm" : "text-muted"))}>
            <Icon className="size-4" />{label}
          </button>
        );
      })}
    </div>
  );
}
