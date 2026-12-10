/**
 * Browser StorageManager persistence & quota inspection helpers.
 * Safely degrades when StorageManager APIs are unavailable (e.g. older iOS Safari,
 * insecure contexts, or test environments).
 */
export interface StorageStatus {
  supported: boolean;
  persisted: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
}

const UNSUPPORTED_STATUS: StorageStatus = {
  supported: false,
  persisted: false,
  usageBytes: null,
  quotaBytes: null,
};

function getStorageManager(): StorageManager | null {
  if (typeof navigator === 'undefined') {
    return null;
  }
  return navigator.storage ?? null;
}

function isPersistenceSupported(storage: StorageManager): boolean {
  return (
    typeof storage.persist === 'function' ||
    typeof storage.persisted === 'function'
  );
}

async function readEstimate(
  storage: StorageManager,
): Promise<{ usageBytes: number | null; quotaBytes: number | null }> {
  if (typeof storage.estimate !== 'function') {
    return { usageBytes: null, quotaBytes: null };
  }
  try {
    const estimate = await storage.estimate();
    return {
      usageBytes: typeof estimate.usage === 'number' ? estimate.usage : null,
      quotaBytes: typeof estimate.quota === 'number' ? estimate.quota : null,
    };
  } catch {
    return { usageBytes: null, quotaBytes: null };
  }
}

async function readPersisted(storage: StorageManager): Promise<boolean> {
  if (typeof storage.persisted !== 'function') {
    return false;
  }
  try {
    return Boolean(await storage.persisted());
  } catch {
    return false;
  }
}

/**
 * Inspects current persistent storage state and quota estimate without prompting.
 */
export async function getStorageStatus(): Promise<StorageStatus> {
  const storage = getStorageManager();
  if (!storage) {
    return { ...UNSUPPORTED_STATUS };
  }

  const supported = isPersistenceSupported(storage);
  const [persisted, estimate] = await Promise.all([
    readPersisted(storage),
    readEstimate(storage),
  ]);

  return {
    supported,
    persisted,
    usageBytes: estimate.usageBytes,
    quotaBytes: estimate.quotaBytes,
  };
}

/**
 * Requests persistent storage from the browser if not already granted,
 * returning the resulting StorageStatus without throwing.
 */
export async function requestPersistentStorage(): Promise<StorageStatus> {
  const storage = getStorageManager();
  if (!storage) {
    return { ...UNSUPPORTED_STATUS };
  }

  const supported = isPersistenceSupported(storage);
  let persisted = await readPersisted(storage);

  if (!persisted && typeof storage.persist === 'function') {
    try {
      persisted = Boolean(await storage.persist());
    } catch {
      persisted = false;
    }
  }

  const estimate = await readEstimate(storage);

  return {
    supported,
    persisted,
    usageBytes: estimate.usageBytes,
    quotaBytes: estimate.quotaBytes,
  };
}
