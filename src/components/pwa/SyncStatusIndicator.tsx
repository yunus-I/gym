'use client';

import { useState, useEffect } from 'react';
import { syncEngine, SyncStatusInfo } from '@/lib/sync/syncEngine';
import { Wifi, WifiOff, RefreshCw, CheckCircle2, Loader2, Database } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

export default function SyncStatusIndicator() {
  const [status, setStatus] = useState<SyncStatusInfo>(syncEngine.getStatus());
  const [isManualSyncing, setIsManualSyncing] = useState(false);

  useEffect(() => {
    const unsubscribe = syncEngine.subscribe((newStatus) => {
      setStatus(newStatus);
    });
    return unsubscribe;
  }, []);

  const handleManualSync = async () => {
    setIsManualSyncing(true);
    await syncEngine.triggerSync();
    setTimeout(() => setIsManualSyncing(false), 800);
  };

  const isSyncing = status.state === 'syncing' || isManualSyncing;

  return (
    <div className="flex items-center gap-2.5 bg-white/[0.04] border border-white/10 px-3 py-1.5 rounded-xl backdrop-blur-sm text-xs font-medium">
      {/* Online / Offline status pill */}
      <div className="flex items-center gap-1.5">
        {status.isOnline ? (
          <span className="flex items-center gap-1.5 text-zinc-300">
            <span className="w-2 h-2 rounded-full bg-[#00FF88] animate-pulse" />
            <span className="hidden sm:inline text-[11px] font-bold uppercase tracking-wider text-zinc-300">Online</span>
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-amber-400">
            <WifiOff className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">Offline</span>
          </span>
        )}
      </div>

      <div className="h-3.5 w-[1px] bg-white/10 hidden sm:block" />

      {/* Sync state & action */}
      <div className="flex items-center gap-2">
        {isSyncing ? (
          <div className="flex items-center gap-1.5 text-[#FF6B00]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FF6B00]" />
            <span className="text-[10px] font-black uppercase tracking-wider">Syncing...</span>
          </div>
        ) : status.state === 'synced' ? (
          <div className="flex items-center gap-1.5 text-[#00FF88]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline text-[10px] font-bold uppercase tracking-wider">Synced</span>
          </div>
        ) : (
          <button
            onClick={handleManualSync}
            disabled={!status.isOnline || isSyncing}
            title={status.lastSyncedAt ? `Last synced ${formatDistanceToNow(new Date(status.lastSyncedAt))} ago` : 'Click to sync now'}
            className="flex items-center gap-1.5 text-zinc-400 hover:text-white transition-colors cursor-pointer bg-transparent border-none p-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-[#FF6B00]' : ''}`} />
            <span className="hidden lg:inline text-[10px] font-medium text-zinc-400">
              {status.lastSyncedAt ? formatDistanceToNow(new Date(status.lastSyncedAt), { addSuffix: true }) : 'Sync Now'}
            </span>
          </button>
        )}

        {/* Unsynced mutations badge */}
        {status.pendingCount > 0 && (
          <span
            className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black bg-[#FF6B00] text-black tracking-wider uppercase shadow-md shadow-[#FF6B00]/20 animate-bounce"
            title={`${status.pendingCount} pending offline changes queued for sync`}
          >
            <Database className="w-2.5 h-2.5" />
            {status.pendingCount}
          </span>
        )}
      </div>
    </div>
  );
}
