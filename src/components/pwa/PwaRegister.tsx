'use client';

import { useEffect } from 'react';

/**
 * PwaRegister — Handles:
 * 1. Service Worker registration + forced update on new SW version.
 * 2. First-boot IndexedDB seeding so the app is immediately usable offline.
 */
export default function PwaRegister() {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    // ── 1. Service Worker Registration ─────────────────────────────────────
    const registerSW = async () => {
      if (!('serviceWorker' in navigator)) return;

      try {
        const registration = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none', // Always check for SW updates on page load
        });

        console.log('[PWA] SW registered, scope:', registration.scope);

        // Prompt user to refresh when a new SW version is waiting
        registration.onupdatefound = () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.onstatechange = () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              console.log('[PWA] New SW version available — refreshing…');
              // Auto-activate the new SW immediately for PWA users
              worker.postMessage({ type: 'SKIP_WAITING' });
              window.location.reload();
            }
          };
        };

        // Tell a waiting SW to activate immediately
        if (registration.waiting) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }

      } catch (err) {
        console.error('[PWA] SW registration failed:', err);
      }
    };

    // ── 2. First-Boot IndexedDB Seeding ────────────────────────────────────
    const seedDatabase = async () => {
      if (!('indexedDB' in window)) return;

      try {
        // Dynamic import to avoid SSR issues
        const { openGymDatabase } = await import('@/lib/db/idb');
        const db = await openGymDatabase();

        // Seed default settings if empty
        const tx = db.transaction(['settings', 'plans', 'members'], 'readwrite');

        const settingsStore = tx.objectStore('settings');
        const settingsCount = await new Promise<number>((res) => {
          const req = settingsStore.count();
          req.onsuccess = () => res(req.result);
          req.onerror = () => res(0);
        });

        if (settingsCount === 0) {
          settingsStore.put({
            id: 'gym_settings',
            gymName: 'GymOS Pro',
            location: 'Main Branch, Addis Ababa',
            logoUrl: null,
            currency: 'ETB',
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Addis_Ababa',
            language: 'en',
            autoBackup: true,
            _syncStatus: 'synced',
            _lastModified: new Date().toISOString(),
          });
          console.log('[DB] Default settings seeded');
        }

        const plansStore = tx.objectStore('plans');
        const plansCount = await new Promise<number>((res) => {
          const req = plansStore.count();
          req.onsuccess = () => res(req.result);
          req.onerror = () => res(0);
        });

        if (plansCount === 0) {
          const defaultPlans = [
            {
              id: 'plan_monthly',
              name: 'Monthly Membership',
              duration: 30,
              price: 1500,
              isActive: true,
              gymId: 'default_gym',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              _syncStatus: 'synced',
              _lastModified: new Date().toISOString(),
            },
            {
              id: 'plan_quarterly',
              name: 'Quarterly Membership',
              duration: 90,
              price: 3800,
              isActive: true,
              gymId: 'default_gym',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              _syncStatus: 'synced',
              _lastModified: new Date().toISOString(),
            },
            {
              id: 'plan_annual',
              name: 'Annual VIP Pass',
              duration: 365,
              price: 12000,
              isActive: true,
              gymId: 'default_gym',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              _syncStatus: 'synced',
              _lastModified: new Date().toISOString(),
            },
          ];
          for (const plan of defaultPlans) plansStore.put(plan);
          console.log('[DB] Default plans seeded:', defaultPlans.length);
        }

        const membersStore = tx.objectStore('members');
        const membersCount = await new Promise<number>((res) => {
          const req = membersStore.count();
          req.onsuccess = () => res(req.result);
          req.onerror = () => res(0);
        });

        if (membersCount === 0) {
          const now = new Date();
          const thirtyDaysLater = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
          const sampleMembers = [
            {
              id: 'mem_1001',
              memberId: 1001,
              fullName: 'Abebe Bikila',
              phoneNumber: '+251911223344',
              photoUrl: null,
              age: 28,
              gender: 'male',
              status: 'ACTIVE',
              registrationDate: now.toISOString(),
              gymId: 'default_gym',
              currentPlanId: 'plan_monthly',
              currentPlan: { id: 'plan_monthly', name: 'Monthly Membership', price: 1500 },
              expiryDate: thirtyDaysLater,
              createdAt: now.toISOString(),
              updatedAt: now.toISOString(),
              _syncStatus: 'synced',
              _lastModified: now.toISOString(),
            },
            {
              id: 'mem_1002',
              memberId: 1002,
              fullName: 'Tigist Assefa',
              phoneNumber: '+251922334455',
              photoUrl: null,
              age: 25,
              gender: 'female',
              status: 'ACTIVE',
              registrationDate: now.toISOString(),
              gymId: 'default_gym',
              currentPlanId: 'plan_annual',
              currentPlan: { id: 'plan_annual', name: 'Annual VIP Pass', price: 12000 },
              expiryDate: new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString(),
              createdAt: now.toISOString(),
              updatedAt: now.toISOString(),
              _syncStatus: 'synced',
              _lastModified: now.toISOString(),
            },
          ];
          for (const member of sampleMembers) membersStore.put(member);
          console.log('[DB] Sample members seeded:', sampleMembers.length);
        }

        await new Promise<void>((res, rej) => {
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        });

      } catch (err) {
        // Non-fatal — app still works, seeding will retry next load
        console.warn('[DB] First-boot seeding error (non-fatal):', err);
      }
    };

    if (document.readyState === 'complete') {
      registerSW();
      seedDatabase();
    } else {
      const onLoad = () => { registerSW(); seedDatabase(); };
      window.addEventListener('load', onLoad);
      return () => window.removeEventListener('load', onLoad);
    }
  }, []);

  return null;
}
