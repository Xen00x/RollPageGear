import type { CompendiumPackFile } from '@/db/compendiumImporter';
import type {
  CompendiumManifest,
  SearchFilters,
  SearchResultItem,
} from '@/db/schemas';
import type {
  UserLibraryInputFile,
  UserLibraryPreview,
} from '@/features/compendium/userLibraryConverter';
import type {
  CompendiumWorkerRequest,
  CompendiumWorkerResponse,
} from '@/workers/compendiumWorker';

export interface SyncProgress {
  stage: string;
  percent: number;
}

export interface SyncResult {
  manifest: CompendiumManifest;
  skipped: boolean;
}

export interface SearchResponse {
  results: SearchResultItem[];
  totalMatches: number;
  totalIndexed: number;
}

export interface CompendiumClient {
  sync(options?: {
    baseUrl?: string;
    force?: boolean;
    onProgress?: (progress: SyncProgress) => void;
  }): Promise<SyncResult>;
  importPack(
    rawJson: string,
    options?: {
      label?: string;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult>;
  convertUserFiles(
    files: ReadonlyArray<UserLibraryInputFile>,
    options?: {
      label?: string;
      signal?: AbortSignal;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<UserLibraryPreview>;
  installPreparedPack(
    pack: CompendiumPackFile,
    options?: {
      label?: string;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult>;
  restorePreviousLibrary(options?: {
    baseUrl?: string;
    onProgress?: (progress: SyncProgress) => void;
  }): Promise<SyncResult>;
  importFromUrl(
    url: string,
    options?: {
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult>;
  search(query: string, filters?: SearchFilters): Promise<SearchResponse>;
  dispose(): void;
}

type PendingRequest =
  | {
      kind: 'sync';
      resolve: (value: SyncResult) => void;
      reject: (reason: Error) => void;
      onProgress?: (progress: SyncProgress) => void;
    }
  | {
      kind: 'convert';
      resolve: (value: UserLibraryPreview) => void;
      reject: (reason: Error) => void;
      onProgress?: (progress: SyncProgress) => void;
    }
  | {
      kind: 'search';
      resolve: (value: SearchResponse) => void;
      reject: (reason: Error) => void;
    };

let nextRequestCounter = 0;

function createRequestId(): string {
  nextRequestCounter += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${nextRequestCounter}`;
}

class WorkerCompendiumClient implements CompendiumClient {
  private readonly worker: Worker;
  private readonly pending = new Map<string, PendingRequest>();
  private disposed = false;

  constructor(worker: Worker) {
    this.worker = worker;

    this.worker.addEventListener(
      'message',
      (event: MessageEvent<CompendiumWorkerResponse>) => {
        this.handleMessage(event.data);
      },
    );

    this.worker.addEventListener('error', (event: ErrorEvent) => {
      const error = new Error(event.message || 'Compendium worker error');
      for (const [id, req] of this.pending.entries()) {
        this.pending.delete(id);
        req.reject(error);
      }
    });
  }

  private handleMessage(msg: CompendiumWorkerResponse): void {
    const req = this.pending.get(msg.id);
    if (!req) {
      return;
    }

    if (msg.type === 'PROGRESS') {
      if (req.kind === 'sync' || req.kind === 'convert') {
        req.onProgress?.({ stage: msg.stage, percent: msg.percent });
      }
      return;
    }

    this.pending.delete(msg.id);

    if (msg.type === 'ERROR') {
      req.reject(new Error(msg.message));
      return;
    }

    if (msg.type === 'SYNC_DONE' && req.kind === 'sync') {
      req.resolve({ manifest: msg.manifest, skipped: msg.skipped });
      return;
    }

    if (msg.type === 'CONVERT_DONE' && req.kind === 'convert') {
      req.resolve(msg.preview);
      return;
    }

    if (msg.type === 'SEARCH_RESULT' && req.kind === 'search') {
      req.resolve({
        results: msg.results,
        totalMatches: msg.totalMatches,
        totalIndexed: msg.totalIndexed,
      });
      return;
    }

    req.reject(new Error(`Unexpected worker response type: ${msg.type}`));
  }

  sync(options?: {
    baseUrl?: string;
    force?: boolean;
    onProgress?: (progress: SyncProgress) => void;
  }): Promise<SyncResult> {
    if (this.disposed) {
      return Promise.reject(new Error('CompendiumClient has been disposed'));
    }

    const id = createRequestId();
    const request: CompendiumWorkerRequest = {
      id,
      type: 'SYNC_COMPENDIUM',
      baseUrl: options?.baseUrl ?? '/compendium',
      force: options?.force,
    };

    return new Promise<SyncResult>((resolve, reject) => {
      this.pending.set(id, {
        kind: 'sync',
        resolve,
        reject,
        onProgress: options?.onProgress,
      });
      this.worker.postMessage(request);
    });
  }

  importPack(
    rawJson: string,
    options?: {
      label?: string;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult> {
    if (this.disposed) {
      return Promise.reject(new Error('CompendiumClient has been disposed'));
    }

    const id = createRequestId();
    const request: CompendiumWorkerRequest = {
      id,
      type: 'IMPORT_PACK',
      rawJson,
      label: options?.label,
    };

    return new Promise<SyncResult>((resolve, reject) => {
      this.pending.set(id, {
        kind: 'sync',
        resolve,
        reject,
        onProgress: options?.onProgress,
      });
      this.worker.postMessage(request);
    });
  }

  convertUserFiles(
    files: ReadonlyArray<UserLibraryInputFile>,
    options?: {
      label?: string;
      signal?: AbortSignal;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<UserLibraryPreview> {
    if (this.disposed) {
      return Promise.reject(new Error('CompendiumClient has been disposed'));
    }
    if (options?.signal?.aborted) {
      return Promise.reject(new Error('Import cancelled.'));
    }

    const id = createRequestId();
    const transferables: ArrayBuffer[] = [];
    const payloadFiles = files.map((f) => {
      const copy = new Uint8Array(f.bytes.byteLength);
      copy.set(f.bytes);
      transferables.push(copy.buffer);
      return { name: f.name, buffer: copy.buffer };
    });

    const request: CompendiumWorkerRequest = {
      id,
      type: 'CONVERT_USER_FILES',
      files: payloadFiles,
      label: options?.label,
    };

    return new Promise<UserLibraryPreview>((resolve, reject) => {
      const onAbort = (): void => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        const cancelMsg: CompendiumWorkerRequest = {
          id: createRequestId(),
          type: 'CANCEL_REQUEST',
          targetId: id,
        };
        this.worker.postMessage(cancelMsg);
        reject(new Error('Import cancelled.'));
      };

      const cleanup = (): void => {
        options?.signal?.removeEventListener('abort', onAbort);
      };

      options?.signal?.addEventListener('abort', onAbort, { once: true });

      this.pending.set(id, {
        kind: 'convert',
        resolve: (val) => {
          cleanup();
          resolve(val);
        },
        reject: (err) => {
          cleanup();
          reject(err);
        },
        onProgress: options?.onProgress,
      });

      this.worker.postMessage(request, transferables);
    });
  }

  installPreparedPack(
    pack: CompendiumPackFile,
    options?: {
      label?: string;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult> {
    if (this.disposed) {
      return Promise.reject(new Error('CompendiumClient has been disposed'));
    }

    const id = createRequestId();
    const request: CompendiumWorkerRequest = {
      id,
      type: 'INSTALL_PREPARED_PACK',
      pack,
      label: options?.label,
    };

    return new Promise<SyncResult>((resolve, reject) => {
      this.pending.set(id, {
        kind: 'sync',
        resolve,
        reject,
        onProgress: options?.onProgress,
      });
      this.worker.postMessage(request);
    });
  }

  restorePreviousLibrary(options?: {
    baseUrl?: string;
    onProgress?: (progress: SyncProgress) => void;
  }): Promise<SyncResult> {
    if (this.disposed) {
      return Promise.reject(new Error('CompendiumClient has been disposed'));
    }

    const id = createRequestId();
    const request: CompendiumWorkerRequest = {
      id,
      type: 'RESTORE_PREVIOUS',
      baseUrl: options?.baseUrl ?? '/compendium',
    };

    return new Promise<SyncResult>((resolve, reject) => {
      this.pending.set(id, {
        kind: 'sync',
        resolve,
        reject,
        onProgress: options?.onProgress,
      });
      this.worker.postMessage(request);
    });
  }

  importFromUrl(
    url: string,
    options?: {
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult> {
    if (this.disposed) {
      return Promise.reject(new Error('CompendiumClient has been disposed'));
    }

    const id = createRequestId();
    const request: CompendiumWorkerRequest = {
      id,
      type: 'IMPORT_URL',
      url,
    };

    return new Promise<SyncResult>((resolve, reject) => {
      this.pending.set(id, {
        kind: 'sync',
        resolve,
        reject,
        onProgress: options?.onProgress,
      });
      this.worker.postMessage(request);
    });
  }

  search(query: string, filters?: SearchFilters): Promise<SearchResponse> {
    if (this.disposed) {
      return Promise.reject(new Error('CompendiumClient has been disposed'));
    }

    const id = createRequestId();
    const request: CompendiumWorkerRequest = {
      id,
      type: 'SEARCH',
      query,
      filters,
    };

    return new Promise<SearchResponse>((resolve, reject) => {
      this.pending.set(id, {
        kind: 'search',
        resolve,
        reject,
      });
      this.worker.postMessage(request);
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    const error = new Error('CompendiumClient disposed');
    for (const [id, req] of this.pending.entries()) {
      this.pending.delete(id);
      req.reject(error);
    }
    this.worker.terminate();
  }
}

class LazyInProcessCompendiumClient implements CompendiumClient {
  private instancePromise: Promise<CompendiumClient> | null = null;
  private disposed = false;

  private async getClient(): Promise<CompendiumClient> {
    if (this.disposed) {
      throw new Error('CompendiumClient has been disposed');
    }
    if (!this.instancePromise) {
      this.instancePromise = import('@/db/inProcessCompendiumClient').then(
        (m) => new m.InProcessCompendiumClient(),
      );
    }
    return this.instancePromise;
  }

  async sync(options?: {
    baseUrl?: string;
    force?: boolean;
    onProgress?: (progress: SyncProgress) => void;
  }): Promise<SyncResult> {
    const client = await this.getClient();
    return client.sync(options);
  }

  async importPack(
    rawJson: string,
    options?: {
      label?: string;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult> {
    const client = await this.getClient();
    return client.importPack(rawJson, options);
  }

  async convertUserFiles(
    files: ReadonlyArray<UserLibraryInputFile>,
    options?: {
      label?: string;
      signal?: AbortSignal;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<UserLibraryPreview> {
    const client = await this.getClient();
    return client.convertUserFiles(files, options);
  }

  async installPreparedPack(
    pack: CompendiumPackFile,
    options?: {
      label?: string;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult> {
    const client = await this.getClient();
    return client.installPreparedPack(pack, options);
  }

  async restorePreviousLibrary(options?: {
    baseUrl?: string;
    onProgress?: (progress: SyncProgress) => void;
  }): Promise<SyncResult> {
    const client = await this.getClient();
    return client.restorePreviousLibrary(options);
  }

  async importFromUrl(
    url: string,
    options?: {
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult> {
    const client = await this.getClient();
    return client.importFromUrl(url, options);
  }

  async search(query: string, filters?: SearchFilters): Promise<SearchResponse> {
    const client = await this.getClient();
    return client.search(query, filters);
  }

  dispose(): void {
    this.disposed = true;
    void this.instancePromise?.then((client) => client.dispose());
  }
}

/**
 * Creates a CompendiumClient backed by a Web Worker when available,
 * falling back to a lazily imported in-process implementation in non-Worker
 * environments (e.g., jsdom tests).
 */
export function createCompendiumClient(): CompendiumClient {
  if (typeof Worker !== 'undefined') {
    const worker = new Worker(
      new URL('../workers/compendiumWorker.ts', import.meta.url),
      { type: 'module' },
    );
    return new WorkerCompendiumClient(worker);
  }
  return new LazyInProcessCompendiumClient();
}

export const compendiumClient: CompendiumClient = createCompendiumClient();
