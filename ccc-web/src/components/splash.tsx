"use client";

import { usePathname } from "next/navigation";

/**
 * Branded loading screen: the Kim-Fay logo on a white card, on Kim-Fay blue, with the app name and a spinner.
 * MyGTApp (/my) shows "MyGTApp"; the CCC dashboard shows "KIMFAY GT CCC". Works in the server-rendered first paint too.
 */
export function BrandSplash({ note }: { note?: string }) {
  const path = usePathname() ?? "";
  const my = path.startsWith("/my");
  return (
    <div role="status" aria-label={my ? "Opening MyGTApp" : "Opening the control room"}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3.5 bg-[#0058B8] px-6 text-center text-white">
      <div className="rounded-[18px] bg-white px-4 py-2.5 shadow-lg shadow-black/10">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/kimfay-logo.png" alt="Kim-Fay" width={610} height={157} className="block h-[54px] w-auto" />
      </div>
      <div className="text-[22px] font-bold leading-tight">{my ? "MyGTApp" : "KIMFAY GT CCC"}</div>
      <div className="text-[13px] text-[#CFE1F7]">{my ? "KIMFAY GT CCC" : "Commercial Control Centre"}</div>
      <span className="mt-5 size-7 animate-spin rounded-full border-[3px] border-white/30 border-t-white" />
      {note && <div className="text-[12.5px] text-[#CFE1F7]">{note}</div>}
    </div>
  );
}
