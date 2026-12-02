"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BellRing, X } from "lucide-react";
import { api, type ScheduleItem } from "@/lib/api";
import { nowMin, toMin, todayISO } from "@/lib/format";

const KEY = "ccc:reminders";
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };

export const remindersOn = () => get(KEY) === "1";

function beep() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.3].forEach((t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; g.gain.value = 0.07; o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.18);
    });
  } catch { /* sound not available */ }
}

export function notify(title: string, body: string, tag: string) {
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      const n = new Notification(title, { body, tag, requireInteraction: true });
      n.onclick = () => { window.focus(); window.location.href = "/data"; n.close(); };
    } catch { /* ignored */ }
  }
  window.dispatchEvent(new CustomEvent("ccc:banner", { detail: { title, body, kind: tag.includes("late") ? "act" : "watch" } }));
  beep();
}

export async function setReminders(on: boolean) {
  if (on && "Notification" in window && Notification.permission === "default") {
    try { await Notification.requestPermission(); } catch { /* ignored */ }
  }
  put(KEY, on ? "1" : "0");
  window.dispatchEvent(new Event("ccc:reminders"));
}

/** Watches today's checkpoints: a reminder N minutes before each, and a warning if the time passes with no upload. */
export function Reminders() {
  const [banner, setBanner] = useState<{ title: string; body: string; kind: string } | null>(null);
  const tick = useCallback(async () => {
    if (!remindersOn()) return;
    let sched: { lead: number; checkpoints: ScheduleItem[] };
    try { sched = await api.schedule(todayISO()); } catch { return; }
    const n = nowMin(), day = todayISO();
    for (const c of sched.checkpoints) {
      const at = toMin(c.notify_at), due = toMin(c.time);
      const sent = `ccc:sent:${day}:${c.time}`, late = `ccc:late:${day}:${c.time}`;
      if (n >= at && n < due + 30 && !c.uploaded && !get(sent)) {
        put(sent, "1");
        notify(`${c.label} report in ${sched.lead} minutes`, `Pull sales by reps and export master from the SFA and upload them. Focus: ${c.focus}`, `ccc-${c.time}`);
      }
      if (n >= due + 5 && n < due + 60 && !c.uploaded && !get(late)) {
        put(late, "1");
        notify(`${c.label} data not uploaded`, "The checkpoint has passed. Upload sales by reps and export master now.", `ccc-late-${c.time}`);
      }
    }
  }, []);
  useEffect(() => {
    const onBanner = (e: Event) => setBanner((e as CustomEvent).detail);
    window.addEventListener("ccc:banner", onBanner);
    window.addEventListener("ccc:reminders", tick);
    tick();
    const t = setInterval(tick, 30_000);
    return () => { clearInterval(t); window.removeEventListener("ccc:banner", onBanner); window.removeEventListener("ccc:reminders", tick); };
  }, [tick]);
  if (!banner) return null;
  return (
    <div role="alert" className={`rise fixed right-4 top-4 z-[90] w-[min(420px,calc(100vw-2rem))] rounded-xl border p-4 shadow-2xl ${banner.kind === "act" ? "border-act bg-act-bg" : "border-watch bg-watch-bg"}`}>
      <div className="flex items-start gap-3">
        <BellRing className={`mt-0.5 size-5 shrink-0 ${banner.kind === "act" ? "text-act" : "text-watch"}`} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{banner.title}</p>
          <p className="mt-1 text-sm text-muted">{banner.body}</p>
          <Link href="/data" onClick={() => setBanner(null)} className="mt-3 inline-flex rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white">Upload now</Link>
        </div>
        <button type="button" aria-label="Dismiss" onClick={() => setBanner(null)} className="rounded p-1 text-muted hover:bg-panel"><X className="size-4" /></button>
      </div>
    </div>
  );
}
