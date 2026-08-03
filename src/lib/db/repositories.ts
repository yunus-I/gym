import {
  getAllFromStore,
  getByIdFromStore,
  putToStore,
  removeFromStore,
  bulkPutToStore,
  SyncQueueItem,
  SyncStatus,
  BaseOfflineEntity,
} from './idb';

// Generates unique client-side IDs for offline creation (UUID v4 format)
export function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'off_' + Date.now() + '_' + Math.random().toString(36).substring(2, 11);
}

// -------------------------------------------------------------
// SYNC QUEUE REPOSITORY
// -------------------------------------------------------------
export const syncQueueRepository = {
  async getPending(): Promise<SyncQueueItem[]> {
    return getAllFromStore<SyncQueueItem>('syncQueue');
  },

  async enqueue(item: Omit<SyncQueueItem, 'id' | 'timestamp' | 'retries'>): Promise<SyncQueueItem> {
    const queueItem: SyncQueueItem = {
      ...item,
      id: generateClientUuid(),
      timestamp: new Date().toISOString(),
      retries: 0,
    };
    await putToStore('syncQueue', queueItem as any);
    return queueItem;
  },

  async dequeue(id: string): Promise<void> {
    await removeFromStore('syncQueue', id);
  },

  async updateItem(item: SyncQueueItem): Promise<void> {
    await putToStore('syncQueue', item as any);
  },
};

// -------------------------------------------------------------
// MEMBERS REPOSITORY
// -------------------------------------------------------------
export interface OfflineMember extends BaseOfflineEntity {
  id: string;
  memberId: number;
  fullName: string;
  phoneNumber?: string | null;
  photoUrl?: string | null;
  age?: number | null;
  gender?: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  registrationDate: string;
  gymId: string;
  currentPlanId?: string | null;
  currentPlan?: {
    id: string;
    name: string;
    price: number;
  } | null;
  expiryDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const membersRepository = {
  async getAll(): Promise<OfflineMember[]> {
    const all = await getAllFromStore<OfflineMember>('members');
    return all.filter((m) => m._syncStatus !== 'pending_delete');
  },

  async getById(id: string): Promise<OfflineMember | null> {
    const member = await getByIdFromStore<OfflineMember>('members', id);
    if (!member || member._syncStatus === 'pending_delete') return null;
    return member;
  },

  async search(query: string): Promise<OfflineMember[]> {
    const all = await this.getAll();
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return all;

    return all.filter((m) => {
      const nameMatch = m.fullName.toLowerCase().includes(trimmed);
      const idMatch = m.memberId.toString().includes(trimmed);
      const phoneMatch = m.phoneNumber ? m.phoneNumber.includes(trimmed) : false;
      return nameMatch || idMatch || phoneMatch;
    });
  },

  async saveFromRemote(remoteMembers: OfflineMember[]): Promise<void> {
    const localQueue = await syncQueueRepository.getPending();
    const pendingIds = new Set(localQueue.map((item) => item.entityId));

    // Only update items that do NOT have pending local modifications
    const toSave = remoteMembers
      .filter((rm) => !pendingIds.has(rm.id))
      .map((rm) => ({
        ...rm,
        _syncStatus: 'synced' as SyncStatus,
        _lastModified: new Date().toISOString(),
      }));

    await bulkPutToStore('members', toSave);
  },

  async create(data: Omit<OfflineMember, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<OfflineMember> {
    const now = new Date().toISOString();
    const id = data.id || generateClientUuid();

    const newMember: OfflineMember = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
      _syncStatus: 'pending_create',
      _lastModified: now,
    };

    await putToStore('members', newMember);

    await syncQueueRepository.enqueue({
      entityType: 'members',
      action: 'create',
      entityId: id,
      payload: newMember,
    });

    return newMember;
  },

  async update(id: string, updates: Partial<OfflineMember>): Promise<OfflineMember> {
    const existing = await getByIdFromStore<OfflineMember>('members', id);
    if (!existing) throw new Error(`Member with id ${id} not found in local DB`);

    const now = new Date().toISOString();
    const isNew = existing._syncStatus === 'pending_create';

    const updatedMember: OfflineMember = {
      ...existing,
      ...updates,
      updatedAt: now,
      _syncStatus: isNew ? 'pending_create' : 'pending_update',
      _lastModified: now,
    };

    await putToStore('members', updatedMember);

    // Update queue payload if already pending create, otherwise enqueue update
    if (!isNew) {
      await syncQueueRepository.enqueue({
        entityType: 'members',
        action: 'update',
        entityId: id,
        payload: updatedMember,
      });
    }

    return updatedMember;
  },

  async delete(id: string): Promise<void> {
    const existing = await getByIdFromStore<OfflineMember>('members', id);
    if (!existing) return;

    if (existing._syncStatus === 'pending_create') {
      // Never went to server, hard delete locally
      await removeFromStore('members', id);
    } else {
      // Mark as pending delete for sync
      existing._syncStatus = 'pending_delete';
      existing._lastModified = new Date().toISOString();
      await putToStore('members', existing);

      await syncQueueRepository.enqueue({
        entityType: 'members',
        action: 'delete',
        entityId: id,
        payload: { id },
      });
    }
  },
};

// -------------------------------------------------------------
// PLANS REPOSITORY
// -------------------------------------------------------------
export interface OfflinePlan extends BaseOfflineEntity {
  id: string;
  name: string;
  duration: number;
  price: number;
  isActive: boolean;
  gymId: string;
  createdAt: string;
  updatedAt: string;
}

export const plansRepository = {
  async getAll(): Promise<OfflinePlan[]> {
    const all = await getAllFromStore<OfflinePlan>('plans');
    return all.filter((p) => p._syncStatus !== 'pending_delete');
  },

  async getById(id: string): Promise<OfflinePlan | null> {
    const plan = await getByIdFromStore<OfflinePlan>('plans', id);
    if (!plan || plan._syncStatus === 'pending_delete') return null;
    return plan;
  },

  async saveFromRemote(remotePlans: OfflinePlan[]): Promise<void> {
    const localQueue = await syncQueueRepository.getPending();
    const pendingIds = new Set(localQueue.map((item) => item.entityId));

    const toSave = remotePlans
      .filter((rp) => !pendingIds.has(rp.id))
      .map((rp) => ({
        ...rp,
        _syncStatus: 'synced' as SyncStatus,
        _lastModified: new Date().toISOString(),
      }));

    await bulkPutToStore('plans', toSave);
  },

  async create(data: Omit<OfflinePlan, 'id' | 'createdAt' | 'updatedAt'>): Promise<OfflinePlan> {
    const now = new Date().toISOString();
    const id = generateClientUuid();

    const newPlan: OfflinePlan = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
      _syncStatus: 'pending_create',
      _lastModified: now,
    };

    await putToStore('plans', newPlan);
    await syncQueueRepository.enqueue({
      entityType: 'plans',
      action: 'create',
      entityId: id,
      payload: newPlan,
    });

    return newPlan;
  },

  async update(id: string, updates: Partial<OfflinePlan>): Promise<OfflinePlan> {
    const existing = await getByIdFromStore<OfflinePlan>('plans', id);
    if (!existing) throw new Error(`Plan ${id} not found`);

    const now = new Date().toISOString();
    const isNew = existing._syncStatus === 'pending_create';

    const updatedPlan: OfflinePlan = {
      ...existing,
      ...updates,
      updatedAt: now,
      _syncStatus: isNew ? 'pending_create' : 'pending_update',
      _lastModified: now,
    };

    await putToStore('plans', updatedPlan);

    if (!isNew) {
      await syncQueueRepository.enqueue({
        entityType: 'plans',
        action: 'update',
        entityId: id,
        payload: updatedPlan,
      });
    }

    return updatedPlan;
  },

  async delete(id: string): Promise<void> {
    const existing = await getByIdFromStore<OfflinePlan>('plans', id);
    if (!existing) return;

    if (existing._syncStatus === 'pending_create') {
      await removeFromStore('plans', id);
    } else {
      existing._syncStatus = 'pending_delete';
      existing._lastModified = new Date().toISOString();
      await putToStore('plans', existing);

      await syncQueueRepository.enqueue({
        entityType: 'plans',
        action: 'delete',
        entityId: id,
        payload: { id },
      });
    }
  },
};

// -------------------------------------------------------------
// ATTENDANCE & CHECK-IN REPOSITORY
// -------------------------------------------------------------
export interface OfflineAttendance extends BaseOfflineEntity {
  id: string;
  memberId: string;
  member?: OfflineMember | null;
  checkIn: string;
  createdAt: string;
}

export const attendanceRepository = {
  async getAll(): Promise<OfflineAttendance[]> {
    return getAllFromStore<OfflineAttendance>('attendance');
  },

  async getByMemberId(memberId: string): Promise<OfflineAttendance[]> {
    const all = await this.getAll();
    return all.filter((a) => a.memberId === memberId);
  },

  async saveFromRemote(remoteAttendance: OfflineAttendance[]): Promise<void> {
    const toSave = remoteAttendance.map((ra) => ({
      ...ra,
      _syncStatus: 'synced' as SyncStatus,
      _lastModified: new Date().toISOString(),
    }));
    await bulkPutToStore('attendance', toSave);
  },

  async checkIn(memberId: string, memberData?: OfflineMember): Promise<OfflineAttendance> {
    const now = new Date().toISOString();
    const id = generateClientUuid();

    const record: OfflineAttendance = {
      id,
      memberId,
      member: memberData || null,
      checkIn: now,
      createdAt: now,
      _syncStatus: 'pending_create',
      _lastModified: now,
    };

    await putToStore('attendance', record);
    await syncQueueRepository.enqueue({
      entityType: 'attendance',
      action: 'create',
      entityId: id,
      payload: record,
    });

    return record;
  },
};

// -------------------------------------------------------------
// PAYMENTS REPOSITORY
// -------------------------------------------------------------
export interface OfflinePayment extends BaseOfflineEntity {
  id: string;
  amount: number;
  paymentDate: string;
  paymentMethod: string;
  notes?: string | null;
  memberId: string;
  planId: string;
  startDate: string;
  expiryDate: string;
  createdAt: string;
  member?: { id: string; fullName: string; memberId: number } | null;
  plan?: { id: string; name: string } | null;
}

export const paymentsRepository = {
  async getAll(): Promise<OfflinePayment[]> {
    return getAllFromStore<OfflinePayment>('payments');
  },

  async getByMemberId(memberId: string): Promise<OfflinePayment[]> {
    const all = await this.getAll();
    return all.filter((p) => p.memberId === memberId);
  },

  async saveFromRemote(remotePayments: OfflinePayment[]): Promise<void> {
    const toSave = remotePayments.map((rp) => ({
      ...rp,
      _syncStatus: 'synced' as SyncStatus,
      _lastModified: new Date().toISOString(),
    }));
    await bulkPutToStore('payments', toSave);
  },

  async create(data: Omit<OfflinePayment, 'id' | 'createdAt'>): Promise<OfflinePayment> {
    const now = new Date().toISOString();
    const id = generateClientUuid();

    const payment: OfflinePayment = {
      ...data,
      id,
      createdAt: now,
      _syncStatus: 'pending_create',
      _lastModified: now,
    };

    await putToStore('payments', payment);
    await syncQueueRepository.enqueue({
      entityType: 'payments',
      action: 'create',
      entityId: id,
      payload: payment,
    });

    return payment;
  },
};

// -------------------------------------------------------------
// SETTINGS REPOSITORY
// -------------------------------------------------------------
export interface OfflineSetting extends BaseOfflineEntity {
  id: string;
  value: any;
}

export const settingsRepository = {
  async get(key: string): Promise<any> {
    const setting = await getByIdFromStore<OfflineSetting>('settings', key);
    return setting ? setting.value : null;
  },

  async set(key: string, value: any): Promise<void> {
    const now = new Date().toISOString();
    const item: OfflineSetting = {
      id: key,
      value,
      _syncStatus: 'pending_update',
      _lastModified: now,
    };

    await putToStore('settings', item);
    await syncQueueRepository.enqueue({
      entityType: 'settings',
      action: 'update',
      entityId: key,
      payload: item,
    });
  },

  async saveFromRemote(settingsMap: Record<string, any>): Promise<void> {
    const items: OfflineSetting[] = Object.entries(settingsMap).map(([key, value]) => ({
      id: key,
      value,
      _syncStatus: 'synced',
      _lastModified: new Date().toISOString(),
    }));
    await bulkPutToStore('settings', items);
  },
};
