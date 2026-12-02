"use client";

import { useEffect, useMemo, useState } from "react";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { AppState } from "@/lib/state";
import { AuthGate } from "@/lib/auth";
import type { User } from "@/lib/api";
import { Reminders } from "@/components/reminders";
import { BrandSplash } from "@/components/splash";

/** One query cache per signed-in user, kept on this device, so nobody opens another person's figures. */
function UserData({ user, children }: { user: User; children: React.ReactNode }) {
  const client = useMemo(() => new QueryClient({
    defaultOptions: { queries: { gcTime: 1000 * 60 * 60 * 24, refetchOnWindowFocus: true, retry: 1 } },
  }), []);
  const persister = useMemo(() => createSyncStoragePersister({ storage: window.localStorage, key: `ccc:cache:${user.id}`, throttleTime: 2000 }), [user.id]);
  return (
    <PersistQueryClientProvider client={client} persistOptions={{ persister, maxAge: 1000 * 60 * 60 * 24, buster: `v3:${user.role}:${user.regions.join("|")}:${user.subregions.join("|")}` }}>
      <AppState>
        {children}
        {user.can.upload && <Reminders />}
      </AppState>
    </PersistQueryClientProvider>
  );
}

export default function Providers({ children }: { children: React.ReactNode }) {
  // Browser-only render: the app opens from this device's cached copy, so there is no server HTML to disagree with.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  if (!ready) {
    return <BrandSplash />;
  }
  return <AuthGate>{(user) => <UserData key={user.id} user={user}>{children}</UserData>}</AuthGate>;
}
