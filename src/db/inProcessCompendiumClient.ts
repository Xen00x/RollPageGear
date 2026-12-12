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
  CompendiumClient,
  SearchResponse,
  SyncProgress,
  SyncResult,
} from '@/db/compendiumClient';
import type { SearchFilters } from '@/db/schemas';
import { CompendiumSearchIndex } from '@/db/searchIndex';
import {
  convertUserLibraryFiles,
  type UserLibraryInputFile,
  type UserLibraryPreview,
} from '@/features/compendium/userLibraryConverter';

/**
 * In-process fallback CompendiumClient loaded lazily ONLY when Web Workers
 * are unavailable (e.g. jsdom test environments), keeping the ETL/ZIP/MiniSearch
 * stack out of the browser main-thread entry bundle.
 */
export class InProcessCompendiumClient implements CompendiumClient {
  private readonly searchIndex = new CompendiumSearchIndex();
  private indexBuilt = false;
  private disposed = false;

  async sync(options?: {
    baseUrl?: string;
    force?: boolean;
    onProgress?: (progress: SyncProgress) => void;
  }): Promise<SyncResult> {
    if (this.disposed) {
      throw new Error('CompendiumClient has been disposed');
    }

    const result = await syncCompendiumDatabase(compendiumDb, {
      baseUrl: options?.baseUrl,
      force: options?.force,
      onProgress: (stage, percent) => {
        options?.onProgress?.({ stage, percent });
      },
    });

    await this.searchIndex.buildFromDatabase(compendiumDb);
    this.indexBuilt = true;
    return result;
  }

  async importPack(
    rawJson: string,
    options?: {
      label?: string;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult> {
    if (this.disposed) {
      throw new Error('CompendiumClient has been disposed');
    }

    const result = await importCompendiumPackJson(compendiumDb, rawJson, {
      sourceMeta: options?.label
        ? { kind: 'local-file', label: options.label }
        : { kind: 'local-file' },
      onProgress: (stage, percent) => {
        options?.onProgress?.({ stage, percent });
      },
    });

    await this.searchIndex.buildFromDatabase(compendiumDb);
    this.indexBuilt = true;
    return result;
  }

  async convertUserFiles(
    files: ReadonlyArray<UserLibraryInputFile>,
    options?: {
      label?: string;
      signal?: AbortSignal;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<UserLibraryPreview> {
    if (this.disposed) {
      throw new Error('CompendiumClient has been disposed');
    }
    return convertUserLibraryFiles(files, {
      label: options?.label,
      signal: options?.signal,
      onProgress: (stage, percent) => {
        options?.onProgress?.({ stage, percent });
      },
    });
  }

  async installPreparedPack(
    pack: CompendiumPackFile,
    options?: {
      label?: string;
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult> {
    if (this.disposed) {
      throw new Error('CompendiumClient has been disposed');
    }
    const result = await installCompendiumPack(compendiumDb, pack, {
      sourceMeta: {
        kind: 'local-file',
        label: options?.label ?? pack.label ?? 'Custom Local Library',
      },
      onProgress: (stage, percent) => {
        options?.onProgress?.({ stage, percent });
      },
    });
    await this.searchIndex.buildFromDatabase(compendiumDb);
    this.indexBuilt = true;
    return result;
  }

  async restorePreviousLibrary(options?: {
    baseUrl?: string;
    onProgress?: (progress: SyncProgress) => void;
  }): Promise<SyncResult> {
    if (this.disposed) {
      throw new Error('CompendiumClient has been disposed');
    }
    const result = await restorePreviousCompendiumLibrary(compendiumDb, {
      baseUrl: options?.baseUrl,
      onProgress: (stage, percent) => {
        options?.onProgress?.({ stage, percent });
      },
    });
    await this.searchIndex.buildFromDatabase(compendiumDb);
    this.indexBuilt = true;
    return result;
  }

  async importFromUrl(
    url: string,
    options?: {
      onProgress?: (progress: SyncProgress) => void;
    },
  ): Promise<SyncResult> {
    if (this.disposed) {
      throw new Error('CompendiumClient has been disposed');
    }

    const result = await importCompendiumFromRemoteUrl(compendiumDb, url, {
      onProgress: (stage, percent) => {
        options?.onProgress?.({ stage, percent });
      },
    });

    await this.searchIndex.buildFromDatabase(compendiumDb);
    this.indexBuilt = true;
    return result;
  }

  async search(query: string, filters?: SearchFilters): Promise<SearchResponse> {
    if (this.disposed) {
      throw new Error('CompendiumClient has been disposed');
    }

    if (!this.indexBuilt) {
      await this.searchIndex.buildFromDatabase(compendiumDb);
      this.indexBuilt = true;
    }

    return this.searchIndex.search(query, filters);
  }

  dispose(): void {
    this.disposed = true;
  }
}
