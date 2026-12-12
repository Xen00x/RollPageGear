import { compendiumDb } from '@/db/compendiumDb';
import {
  importCompendiumFromRemoteUrl,
  importCompendiumPackJson,
  installCompendiumPack,
  restorePreviousCompendiumLibrary,
  syncCompendiumDatabase,
  type CompendiumPackFile,
} from '@/db/compendiumImporter';
import type {
  CompendiumManifest,
  SearchFilters,
  SearchResultItem,
} from '@/db/schemas';
import { CompendiumSearchIndex } from '@/db/searchIndex';
import {
  convertUserLibraryFiles,
  type UserLibraryPreview,
} from '@/features/compendium/userLibraryConverter';

export type CompendiumWorkerRequest =
  | {
      id: string;
      type: 'SYNC_COMPENDIUM';
      baseUrl: string;
      force?: boolean;
    }
  | {
      id: string;
      type: 'IMPORT_PACK';
      rawJson: string;
      label?: string;
    }
  | {
      id: string;
      type: 'CONVERT_USER_FILES';
      files: Array<{ name: string; buffer: ArrayBuffer }>;
      label?: string;
    }
  | {
      id: string;
      type: 'CANCEL_REQUEST';
      targetId: string;
    }
  | {
      id: string;
      type: 'INSTALL_PREPARED_PACK';
      pack: CompendiumPackFile;
      label?: string;
    }
  | {
      id: string;
      type: 'RESTORE_PREVIOUS';
      baseUrl?: string;
    }
  | {
      id: string;
      type: 'IMPORT_URL';
      url: string;
    }
  | {
      id: string;
      type: 'SEARCH';
      query: string;
      filters?: SearchFilters;
    };

export type CompendiumWorkerResponse =
  | {
      id: string;
      type: 'PROGRESS';
      stage: string;
      percent: number;
    }
  | {
      id: string;
      type: 'SYNC_DONE';
      manifest: CompendiumManifest;
      skipped: boolean;
    }
  | {
      id: string;
      type: 'CONVERT_DONE';
      preview: UserLibraryPreview;
    }
  | {
      id: string;
      type: 'SEARCH_RESULT';
      results: SearchResultItem[];
      totalMatches: number;
      totalIndexed: number;
    }
  | {
      id: string;
      type: 'ERROR';
      message: string;
    };

interface WorkerGlobalScopeLike {
  postMessage(message: CompendiumWorkerResponse): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<CompendiumWorkerRequest>) => void,
  ): void;
}

const searchIndex = new CompendiumSearchIndex();
let indexBuilt = false;
let activeIndexBuild: Promise<number> | null = null;
let writeQueue: Promise<void> = Promise.resolve();
const activeControllers = new Map<string, AbortController>();

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function ensureIndexBuilt(forceRebuild = false): Promise<number> {
  if (indexBuilt && !forceRebuild) {
    return searchIndex.totalIndexed;
  }
  if (activeIndexBuild) {
    if (!forceRebuild) {
      return activeIndexBuild;
    }
    await activeIndexBuild.catch(() => undefined);
  }
  activeIndexBuild = searchIndex
    .buildFromDatabase(compendiumDb)
    .then((count) => {
      indexBuilt = true;
      return count;
    })
    .finally(() => {
      activeIndexBuild = null;
    });

  return activeIndexBuild;
}

function getWorkerScope(): WorkerGlobalScopeLike | null {
  if (typeof self === 'undefined') {
    return null;
  }
  return self as unknown as WorkerGlobalScopeLike;
}

function postResponse(response: CompendiumWorkerResponse): void {
  const scope = getWorkerScope();
  scope?.postMessage(response);
}

async function handleRequest(request: CompendiumWorkerRequest): Promise<void> {
  if (request.type === 'CANCEL_REQUEST') {
    const controller = activeControllers.get(request.targetId);
    if (controller) {
      controller.abort();
      activeControllers.delete(request.targetId);
    }
    return;
  }

  try {
    if (request.type === 'SYNC_COMPENDIUM') {
      const result = await enqueueWrite(async () => {
        const res = await syncCompendiumDatabase(compendiumDb, {
          baseUrl: request.baseUrl,
          force: request.force,
          onProgress: (stage, percent) => {
            postResponse({
              id: request.id,
              type: 'PROGRESS',
              stage,
              percent,
            });
          },
        });
        await ensureIndexBuilt(true);
        return res;
      });

      postResponse({
        id: request.id,
        type: 'SYNC_DONE',
        manifest: result.manifest,
        skipped: result.skipped,
      });
      return;
    }

    if (request.type === 'IMPORT_PACK') {
      const result = await enqueueWrite(async () => {
        const res = await importCompendiumPackJson(compendiumDb, request.rawJson, {
          sourceMeta: request.label
            ? { kind: 'local-file', label: request.label }
            : { kind: 'local-file' },
          onProgress: (stage, percent) => {
            postResponse({
              id: request.id,
              type: 'PROGRESS',
              stage,
              percent,
            });
          },
        });
        await ensureIndexBuilt(true);
        return res;
      });

      postResponse({
        id: request.id,
        type: 'SYNC_DONE',
        manifest: result.manifest,
        skipped: false,
      });
      return;
    }

    if (request.type === 'CONVERT_USER_FILES') {
      const controller = new AbortController();
      activeControllers.set(request.id, controller);
      try {
        const inputs = request.files.map((f) => ({
          name: f.name,
          bytes: new Uint8Array(f.buffer),
        }));
        const preview = await convertUserLibraryFiles(inputs, {
          label: request.label,
          signal: controller.signal,
          onProgress: (stage, percent) => {
            postResponse({
              id: request.id,
              type: 'PROGRESS',
              stage,
              percent,
            });
          },
        });
        postResponse({
          id: request.id,
          type: 'CONVERT_DONE',
          preview,
        });
      } finally {
        activeControllers.delete(request.id);
      }
      return;
    }

    if (request.type === 'INSTALL_PREPARED_PACK') {
      const result = await enqueueWrite(async () => {
        const res = await installCompendiumPack(compendiumDb, request.pack, {
          sourceMeta: {
            kind: 'local-file',
            label: request.label ?? request.pack.label ?? 'Custom Local Library',
          },
          onProgress: (stage, percent) => {
            postResponse({
              id: request.id,
              type: 'PROGRESS',
              stage,
              percent,
            });
          },
        });
        await ensureIndexBuilt(true);
        return res;
      });

      postResponse({
        id: request.id,
        type: 'SYNC_DONE',
        manifest: result.manifest,
        skipped: false,
      });
      return;
    }

    if (request.type === 'RESTORE_PREVIOUS') {
      const result = await enqueueWrite(async () => {
        const res = await restorePreviousCompendiumLibrary(compendiumDb, {
          baseUrl: request.baseUrl ?? '/compendium',
          onProgress: (stage, percent) => {
            postResponse({
              id: request.id,
              type: 'PROGRESS',
              stage,
              percent,
            });
          },
        });
        await ensureIndexBuilt(true);
        return res;
      });

      postResponse({
        id: request.id,
        type: 'SYNC_DONE',
        manifest: result.manifest,
        skipped: false,
      });
      return;
    }

    if (request.type === 'IMPORT_URL') {
      const result = await enqueueWrite(async () => {
        const res = await importCompendiumFromRemoteUrl(compendiumDb, request.url, {
          onProgress: (stage, percent) => {
            postResponse({
              id: request.id,
              type: 'PROGRESS',
              stage,
              percent,
            });
          },
        });
        await ensureIndexBuilt(true);
        return res;
      });

      postResponse({
        id: request.id,
        type: 'SYNC_DONE',
        manifest: result.manifest,
        skipped: false,
      });
      return;
    }

    if (request.type === 'SEARCH') {
      await ensureIndexBuilt(false);
      const { results, totalMatches, totalIndexed } = searchIndex.search(
        request.query,
        request.filters,
      );
      postResponse({
        id: request.id,
        type: 'SEARCH_RESULT',
        results,
        totalMatches,
        totalIndexed,
      });
    }
  } catch (error) {
    postResponse({
      id: request.id,
      type: 'ERROR',
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

const workerScope = getWorkerScope();
if (workerScope && typeof (globalThis as { document?: unknown }).document === 'undefined') {
  workerScope.addEventListener('message', (event) => {
    void handleRequest(event.data);
  });
}
