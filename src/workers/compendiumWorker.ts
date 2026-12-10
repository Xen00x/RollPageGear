import { compendiumDb } from '@/db/compendiumDb';
import {
  importCompendiumFromRemoteUrl,
  importCompendiumPackJson,
  syncCompendiumDatabase,
} from '@/db/compendiumImporter';
import type {
  CompendiumManifest,
  SearchFilters,
  SearchResultItem,
} from '@/db/schemas';
import { CompendiumSearchIndex } from '@/db/searchIndex';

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
  try {
    if (request.type === 'SYNC_COMPENDIUM') {
      const result = await syncCompendiumDatabase(compendiumDb, {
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

      postResponse({
        id: request.id,
        type: 'SYNC_DONE',
        manifest: result.manifest,
        skipped: result.skipped,
      });
      return;
    }

    if (request.type === 'IMPORT_PACK') {
      const result = await importCompendiumPackJson(compendiumDb, request.rawJson, {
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

      postResponse({
        id: request.id,
        type: 'SYNC_DONE',
        manifest: result.manifest,
        skipped: false,
      });
      return;
    }

    if (request.type === 'IMPORT_URL') {
      const result = await importCompendiumFromRemoteUrl(compendiumDb, request.url, {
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
