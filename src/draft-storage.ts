import type { Plan } from "./plan";
import type { Draft } from "./wbs";

type Stores = { wbs: Draft; plans: Plan };

export const planStorageKey = (viewerId: string, projectId: string) =>
  JSON.stringify([viewerId, projectId]);

function openStorage(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("gitplan", 2);
    let blocked = false;
    request.onupgradeneeded = (event) => {
      if (event.oldVersion < 1) request.result.createObjectStore("wbs");
      if (event.oldVersion < 2) request.result.createObjectStore("plans");
    };
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) {
        database.close();
        return;
      }
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error("IndexedDB upgrade blocked"));
    };
  });
}

async function load<Store extends keyof Stores>(
  store: Store,
  key: string,
): Promise<Stores[Store] | undefined> {
  const database = await openStorage();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(store);
      const request = transaction.objectStore(store).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

async function save<Store extends keyof Stores>(
  store: Store,
  key: string,
  value: Stores[Store],
): Promise<void> {
  const database = await openStorage();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(store, "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore(store).put(value, key);
    });
  } finally {
    database.close();
  }
}

export const loadDraft = (key: string) => load("wbs", key);
export const saveDraft = (key: string, draft: Draft) => save("wbs", key, draft);

export async function loadPlanCache(viewerId: string, projectId: string) {
  const plan = await load("plans", planStorageKey(viewerId, projectId));
  if (plan?.viewerId === viewerId && plan.project.id === projectId) return plan;
}

export function savePlanCache(plan: Plan) {
  if (!plan.viewerId || plan.settings?.config.version === 2)
    return Promise.resolve();
  return save("plans", planStorageKey(plan.viewerId, plan.project.id), plan);
}
