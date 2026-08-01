// Production-grade IndexedDB engine for GymOS Pro

const DB_NAME = 'gymos_offline_db';
const DB_VERSION = 1;

export interface SyncQueueItem {
  id: string;
  entityType: 'members' | 'plans' | 'attendance' | 'payments' | 'settings';
  action: 'create' | 'update' | 'delete';
  entityId: string;
  payload: any;
  timestamp: string;
  retries: number;
  lastError?: string;
}

export type SyncStatus = 'synced' | 'pending_create' | 'pending_update' | 'pending_delete';

export interface BaseOfflineEntity {
  id: string;
  _syncStatus?: SyncStatus;
  _lastModified?: string;
}

let dbInstance: IDBDatabase | null = null;

export function openGymDatabase(): Promise<IDBDatabase> {
  if (dbInstance) return Promise.resolve(dbInstance);

  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB is not supported in this environment'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      // Members Store
      if (!db.objectStoreNames.contains('members')) {
        const store = db.createObjectStore('members', { keyPath: 'id' });
        store.createIndex('gymId', 'gymId', { unique: false });
        store.createIndex('memberId', 'memberId', { unique: false });
        store.createIndex('_syncStatus', '_syncStatus', { unique: false });
      }

      // Plans Store
      if (!db.objectStoreNames.contains('plans')) {
        const store = db.createObjectStore('plans', { keyPath: 'id' });
        store.createIndex('gymId', 'gymId', { unique: false });
        store.createIndex('_syncStatus', '_syncStatus', { unique: false });

        // Seed default offline plans
        store.transaction.oncomplete = () => {
          const planStore = db.transaction('plans', 'readwrite').objectStore('plans');
          planStore.put({
            id: 'plan_monthly',
            name: 'Monthly Membership',
            duration: 30,
            price: 1500,
            isActive: true,
            gymId: 'default_gym',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            _syncStatus: 'synced',
          });
          planStore.put({
            id: 'plan_quarterly',
            name: 'Quarterly Membership',
            duration: 90,
            price: 3800,
            isActive: true,
            gymId: 'default_gym',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            _syncStatus: 'synced',
          });
          planStore.put({
            id: 'plan_annual',
            name: 'Annual VIP Pass',
            duration: 365,
            price: 12000,
            isActive: true,
            gymId: 'default_gym',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            _syncStatus: 'synced',
          });
        };
      }

      // Attendance Store
      if (!db.objectStoreNames.contains('attendance')) {
        const store = db.createObjectStore('attendance', { keyPath: 'id' });
        store.createIndex('memberId', 'memberId', { unique: false });
        store.createIndex('_syncStatus', '_syncStatus', { unique: false });
      }

      // Payments Store
      if (!db.objectStoreNames.contains('payments')) {
        const store = db.createObjectStore('payments', { keyPath: 'id' });
        store.createIndex('memberId', 'memberId', { unique: false });
        store.createIndex('_syncStatus', '_syncStatus', { unique: false });
      }

      // Settings Store
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'id' });
      }

      // Sync Queue Store
      if (!db.objectStoreNames.contains('syncQueue')) {
        const queueStore = db.createObjectStore('syncQueue', { keyPath: 'id' });
        queueStore.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };

    request.onsuccess = (event) => {
      dbInstance = (event.target as IDBOpenDBRequest).result;
      
      // Auto-reconnect handling
      dbInstance.onclose = () => {
        dbInstance = null;
      };
      
      resolve(dbInstance);
    };

    request.onerror = (event) => {
      reject((event.target as IDBOpenDBRequest).error);
    };
  });
}

// Low-level helper functions for IndexedDB operations
export async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openGymDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const request = store.getAll();

    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}

export async function getByIdFromStore<T>(storeName: string, id: string): Promise<T | null> {
  const db = await openGymDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const request = store.get(id);

    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

export async function putToStore<T extends BaseOfflineEntity>(storeName: string, data: T): Promise<T> {
  const db = await openGymDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const request = store.put(data);

    request.onsuccess = () => resolve(data);
    request.onerror = () => reject(request.error);
  });
}

export async function bulkPutToStore<T extends BaseOfflineEntity>(storeName: string, items: T[]): Promise<void> {
  if (!items || items.length === 0) return;
  const db = await openGymDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);

    items.forEach((item) => store.put(item));

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeFromStore(storeName: string, id: string): Promise<void> {
  const db = await openGymDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const request = store.delete(id);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function clearStore(storeName: string): Promise<void> {
  const db = await openGymDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const request = store.clear();

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
