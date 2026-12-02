"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Area, type Dashboard } from "./api";

interface Filters { day: string | null; region: string | null; subregion: string | null }
interface Ctx {
  filters: Filters;
  setFilters: (f: Partial<Filters>) => void;
  toast: (msg: string) => void;
  repKey: string | null;
  openRep: (key: string | null) => void;
}

const C = createContext<Ctx | null>(null);

function readStored(): Filters {
  try {
    const v = JSON.parse(localStorage.getItem("ccc:filters") || "{}");
    return { day: null, region: v.region ?? null, subregion: v.subregion ?? null };
  } catch {
    return { day: null, region: null, subregion: null };
  }
}

export function AppState({ children }: { children: React.ReactNode }) {
  const [filters, set] = useState<Filters>({ day: null, region: null, subregion: null });
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([]);
  const [repKey, setRepKey] = useState<string | null>(null);
  useEffect(() => set(readStored()), []);
  const setFilters = useCallback((f: Partial<Filters>) => {
    set((cur) => {
      const next = { ...cur, ...f };
      try { localStorage.setItem("ccc:filters", JSON.stringify({ region: next.region, subregion: next.subregion })); } catch { /* storage blocked */ }
      return next;
    });
  }, []);
  const toast = useCallback((msg: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);
  const value = useMemo(() => ({ filters, setFilters, toast, repKey, openRep: setRepKey }), [filters, setFilters, toast, repKey]);
  return (
    <C.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[80] flex flex-col items-center gap-2 px-4" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="rise pointer-events-auto rounded-lg bg-ink px-4 py-2.5 text-sm font-medium text-panel shadow-lg">{t.msg}</div>
        ))}
      </div>
    </C.Provider>
  );
}

export const useApp = () => {
  const c = useContext(C);
  if (!c) throw new Error("AppState missing");
  return c;
};

/** The day's dashboard for the chosen filters. Cached in memory and on the device; refreshed in the background. */
export function useDashboard() {
  const { filters } = useApp();
  const q = useQuery({
    queryKey: ["dashboard", filters.day, filters.region, filters.subregion],
    queryFn: () => api.dashboard(filters),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  return q;
}

export function usePrefetchRegion() {
  const qc = useQueryClient();
  const { filters } = useApp();
  return (region: string) =>
    qc.prefetchQuery({ queryKey: ["dashboard", filters.day, region, null], queryFn: () => api.dashboard({ day: filters.day, region }), staleTime: 30_000 });
}

export const scopeArea = (d: Dashboard): Area | undefined => d.areas.find((a) => a.area === (d.subregion || d.region));
// A region with no CCC grouping (e.g. Coast) has one subregion of the same name: it shows as the region alone, not twice.
export const subAreas = (d: Dashboard) => d.areas.filter((a) => a.level === "subregion" && a.area !== d.region && (!d.subregion || a.area === d.subregion));
export const subColor = (d: Dashboard, name: string) => {
  const i = d.subregions.indexOf(name);
  return i >= 0 ? `var(--s${(i % 4) + 1})` : "var(--ink)";
};
