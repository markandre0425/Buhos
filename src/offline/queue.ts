import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { apiFetch, uploadPhotoToR2 } from '@/lib/api';

export type ForemanActionType = 'attendance' | 'vale' | 'dr_receive' | 'site_photo';

export interface QueuedForemanAction {
  id: string; // UUID idempotency key
  projectId: string;
  type: ForemanActionType;
  payload: Record<string, any>;
  photoBlob?: Blob;
  photoCategory?: 'dr' | 'site';
  createdAt: number;
}

interface BuhosOfflineDB extends DBSchema {
  queue: {
    key: string;
    value: QueuedForemanAction;
    indexes: { 'by-created': number };
  };
  cache: {
    key: string;
    value: { key: string; data: any; updatedAt: number };
  };
}

let dbPromise: Promise<IDBPDatabase<BuhosOfflineDB>> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<BuhosOfflineDB>('buhos-offline', 1, {
      upgrade(db) {
        const store = db.createObjectStore('queue', { keyPath: 'id' });
        store.createIndex('by-created', 'createdAt');
        db.createObjectStore('cache', { keyPath: 'key' });
      },
    });
  }
  return dbPromise;
}

export async function saveForemanCache(projectId: string, data: any) {
  const db = await getDb();
  await db.put('cache', {
    key: `foreman:${projectId}`,
    data,
    updatedAt: Date.now(),
  });
}

export async function readForemanCache<T = any>(projectId: string): Promise<T | null> {
  const db = await getDb();
  const row = await db.get('cache', `foreman:${projectId}`);
  return (row?.data as T) ?? null;
}

export async function enqueueForemanAction(
  action: Omit<QueuedForemanAction, 'id' | 'createdAt'>
): Promise<QueuedForemanAction> {
  const db = await getDb();
  const item: QueuedForemanAction = {
    ...action,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
  };
  await db.put('queue', item);
  return item;
}

export async function listQueuedActions(
  projectId?: string
): Promise<QueuedForemanAction[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex('queue', 'by-created');
  return projectId ? all.filter((a) => a.projectId === projectId) : all;
}

export async function flushForemanQueue(
  projectId?: string
): Promise<{ synced: number; remaining: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const items = await listQueuedActions(projectId);
    return { synced: 0, remaining: items.length };
  }

  const db = await getDb();
  const items = await listQueuedActions(projectId);
  let synced = 0;

  for (const item of items) {
    try {
      let photoR2Key: string | null = item.payload.photoR2Key ?? null;
      if (item.photoBlob && item.photoCategory && !photoR2Key) {
        photoR2Key = await uploadPhotoToR2(
          item.projectId,
          item.photoCategory,
          item.photoBlob
        );
      }

      if (item.type === 'attendance') {
        await apiFetch(`/api/payroll/${item.projectId}/attendance`, {
          method: 'POST',
          body: JSON.stringify({ ...item.payload, idempotencyKey: item.id }),
        });
      } else if (item.type === 'vale') {
        await apiFetch(`/api/payroll/${item.projectId}/vale`, {
          method: 'POST',
          body: JSON.stringify({ ...item.payload, idempotencyKey: item.id }),
        });
      } else if (item.type === 'dr_receive') {
        await apiFetch(`/api/canvass/${item.projectId}/receive-dr`, {
          method: 'POST',
          body: JSON.stringify({
            ...item.payload,
            photoR2Key,
            idempotencyKey: item.id,
          }),
        });
      } else if (item.type === 'site_photo') {
        if (!photoR2Key) throw new Error('Missing uploaded photo key');
        await apiFetch(`/api/milestones/${item.projectId}/photos`, {
          method: 'POST',
          body: JSON.stringify({
            ...item.payload,
            r2Key: photoR2Key,
            idempotencyKey: item.id,
          }),
        });
      }

      await db.delete('queue', item.id);
      synced++;
    } catch {
      // Stop FIFO replay on network failure so order is preserved
      break;
    }
  }

  const remaining = (await listQueuedActions(projectId)).length;
  return { synced, remaining };
}
