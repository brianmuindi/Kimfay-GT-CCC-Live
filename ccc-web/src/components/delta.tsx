"use client";

import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import clsx from "clsx";
import { F } from "@/lib/format";

type Kind = "kes" | "pct" | "dec1" | "int";

/** Change from the previous day: arrow, signed amount, and relative change for money. Green when better. */
export function Delta({ now, then, kind = "kes", small, lowerIsBetter }: { now: number | null | undefined; then: number | null | undefined; kind?: Kind; small?: boolean; lowerIsBetter?: boolean }) {
  if (now == null || then == null) return <span className="text-[11.5px] text-muted">no comparison</span>;
  const d = now - then;
  const flat = kind === "kes" ? Math.abs(d) < 500 : kind === "pct" ? Math.abs(d) < 0.01 : Math.abs(d) < 0.05;
  const good = lowerIsBetter ? d < 0 : d > 0;
  const tone = flat ? "text-muted" : good ? "t-good" : "t-act";
  const Icon = flat ? ArrowRight : d > 0 ? ArrowUpRight : ArrowDownRight;
  const sign = d > 0 ? "+" : d < 0 ? "−" : "";
  const abs = Math.abs(d);
  const txt = kind === "kes" ? F.kesk(abs).replace("KES ", "KES ") : kind === "pct" ? `${Math.round(abs * 100)} pts` : kind === "dec1" ? F.dec1(abs) : F.int(abs);
  const rel = kind === "kes" && then > 0 ? ` (${sign}${Math.round((abs / then) * 100)}%)` : "";
  return (
    <span className={clsx("inline-flex items-center gap-0.5 whitespace-nowrap font-medium", small ? "text-[11.5px]" : "text-[12.5px]", tone)}>
      <Icon className={small ? "size-3" : "size-3.5"} />{flat ? "same" : `${sign}${txt}${rel}`}
    </span>
  );
}
