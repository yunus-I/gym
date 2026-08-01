import { syncQueueRepository, membersRepository, plansRepository, attendanceRepository, paymentsRepository, settingsRepository } from '../db/repositories';

export type SyncState = 'online' | 'offline' | 'syncing' | 'synced';

export interface SyncStatusInfo {
  state: SyncState;
  isOnline: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  error: string | null;
}

type SyncListener = (status: SyncStatusInfo) => void;

class SyncEngine {
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private state: SyncState = 'online';
  private pendingCount: number = 0;
  private lastSyncedAt: string | null = null;
  private error: string | null = null;
  private listeners: Set<SyncListener> = new Set();
  private syncIntervalId: any = null;
  private isSyncingInProgress: boolean = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.isOnline = navigator.onLine;
      this.state = this.isOnline ? 'online' : 'offline';

      window.addEventListener('online', () => this.handleOnlineStateChange(true));
      window.addEventListener('offline', () => this.handleOnlineStateChange(false));

      // Initial check and auto-sync start
      setTimeout(() => {
        this.updatePendingCount();
        if (this.isOnline) {
          this.triggerSync();
        }
        this.startAutoSync();
      }, 1000);
    }
  }

  public getStatus(): SyncStatusInfo {
    return {
      state: this.state,
      isOnline: this.isOnline,
      pendingCount: this.pendingCount,
      lastSyncedAt: this.lastSyncedAt,
      error: this.error,
    };
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const status = this.getStatus();
    this.listeners.forEach((listener) => {
      try {
        listener(status);
      } catch (err) {
        console.error('Error in sync listener:', err);
      }
    });
  }

  private handleOnlineStateChange(online: boolean) {
    this.isOnline = online;
    if (online) {
      this.state = 'online';
      this.notify();
      this.triggerSync();
    } else {
      this.state = 'offline';
      this.notify();
    }
  }

  public async updatePendingCount(): Promise<number> {
    try {
      const items = await syncQueueRepository.getPending();
      this.pendingCount = items.length;
      this.notify();
      return this.pendingCount;
    } catch {
      return 0;
    }
  }

  public async triggerSync(): Promise<void> {
    if (!this.isOnline) {
      this.state = 'offline';
      this.notify();
      return;
    }

    if (this.isSyncingInProgress) return;
    this.isSyncingInProgress = true;

    try {
      this.state = 'syncing';
      this.error = null;
      this.notify();

      const pendingItems = await syncQueueRepository.getPending();
      this.pendingCount = pendingItems.length;

      let res;
      if (pendingItems.length > 0) {
        // Push pending offline mutations
        res = await fetch('/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: pendingItems }),
        });
      } else {
        // Pull latest state from Supabase / Prisma
        res = await fetch('/api/sync', { method: 'GET' });
      }

      if (!res.ok) {
        throw new Error(`Sync HTTP error ${res.status}`);
      }

      const data = await res.json();

      if (data.processedIds && Array.isArray(data.processedIds)) {
        // Dequeue processed items
        for (const id of data.processedIds) {
          await syncQueueRepository.dequeue(id);
        }
      }

      const remoteData = data.remoteData || data;

      // Update local IndexedDB with latest server records
      if (remoteData.members) {
        await membersRepository.saveFromRemote(remoteData.members);
      }
      if (remoteData.plans) {
        await plansRepository.saveFromRemote(remoteData.plans);
      }
      if (remoteData.attendance) {
        await attendanceRepository.saveFromRemote(remoteData.attendance);
      }
      if (remoteData.payments) {
        await paymentsRepository.saveFromRemote(remoteData.payments);
      }
      if (remoteData.settings) {
        await settingsRepository.saveFromRemote(remoteData.settings);
      }

      const remainingPending = await syncQueueRepository.getPending();
      this.pendingCount = remainingPending.length;
      this.lastSyncedAt = new Date().toISOString();
      this.state = 'synced';
      this.notify();

      // Reset to 'online' state after 2 seconds
      setTimeout(() => {
        if (this.state === 'synced') {
          this.state = 'online';
          this.notify();
        }
      }, 2500);

    } catch (err: any) {
      console.warn('[SyncEngine] Sync attempt failed, will retry:', err?.message || err);
      this.error = err?.message || 'Sync failed';
      this.state = this.isOnline ? 'online' : 'offline';
      this.notify();
    } finally {
      this.isSyncingInProgress = false;
    }
  }

  private startAutoSync() {
    if (this.syncIntervalId) clearInterval(this.syncIntervalId);
    this.syncIntervalId = setInterval(() => {
      if (this.isOnline) {
        this.triggerSync();
      }
    }, 30000);
  }
}

// Global Singleton Export
export const syncEngine = new SyncEngine();
