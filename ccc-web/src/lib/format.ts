export type Tone = "good" | "watch" | "act" | "none" | null | undefined;

const n0 = new Intl.NumberFormat("en-KE", { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat("en-KE", { maximumFractionDigits: 1 });

export const F = {
  kes: (v?: number | null) => (v == null ? "—" : `KES ${n0.format(v)}`),
  kesk: (v?: number | null) => {
    if (v == null) return "—";
    const a = Math.abs(v), s = v < 0 ? "−" : "";
    if (a >= 1e6) return `${s}KES ${n1.format(a / 1e6)}M`;
    if (a >= 1e3) return `${s}KES ${n1.format(a / 1e3)}K`;
    return `${s}KES ${n0.format(a)}`;
  },
  short: (v?: number | null) => {
    if (v == null) return "—";
    const a = Math.abs(v);
    return a >= 1e6 ? `${n1.format(v / 1e6)}M` : a >= 1e3 ? `${n1.format(v / 1e3)}K` : n0.format(v);
  },
  pct: (v?: number | null) => (v == null ? "—" : `${n1.format(v * 100)}%`),
  pct0: (v?: number | null) => (v == null ? "—" : `${n0.format(v * 100)}%`),
  dec1: (v?: number | null) => (v == null ? "—" : n1.format(v)),
  int: (v?: number | null) => (v == null ? "—" : n0.format(v)),
  cases: (v?: number | null) => (v == null ? "—" : n1.format(v)),
};

export const clock = (hhmm?: string | null) => {
  if (!hhmm) return "—";
  const [h, m] = hhmm.slice(0, 5).split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export const toMin = (hhmm: string) => {
  const [h, m] = hhmm.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
};
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const nowMin = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};
export const toneClass = (t: Tone) => (t && t !== "none" ? `t-${t}` : "");
export const initials = (name: string) =>
  name.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
export const longDate = (iso: string) =>
  new Date(iso + "T00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
export const shortDate = (iso: string) =>
  new Date(iso + "T00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
