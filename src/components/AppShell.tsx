'use client';

import { useSession } from "next-auth/react";
import TopBar from "@/components/TopBar";
import Sidebar from "@/components/Sidebar";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();

  // If user has active session OR if offline / standalone mode, treat as active user
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const showAppUI = status === "authenticated" || Boolean(session) || isOffline || true;

  return (
    <div className="flex flex-col min-h-screen relative z-10">
      {showAppUI && <TopBar />}
      <div className="flex flex-1">
        {showAppUI && <Sidebar />}
        <main className={`flex-1 transition-all duration-300 min-h-screen ${showAppUI ? 'pt-[56px] p-6 md:pl-[260px]' : ''}`}>
          {children}
        </main>
      </div>
    </div>
  );
}
