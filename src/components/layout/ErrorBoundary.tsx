import * as React from 'react';
import { AlertTriangle, HardDriveDownload, RefreshCw } from 'lucide-react';
import { userDb } from '@/db/userDb';
import {
  buildBackupBundle,
  shareOrDownloadBackup,
} from '@/features/backup/backupService';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  exportStatus: string | null;
}

/**
 * Top-level React ErrorBoundary preventing a blank screen on unexpected render
 * crashes and offering a one-tap emergency JSON backup directly from IndexedDB.
 */
export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      exportStatus: null,
    };
  }

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage:
        error instanceof Error ? error.message : 'An unexpected rendering error occurred.',
    };
  }

  private handleEmergencyBackup = async (): Promise<void> => {
    try {
      const [characters, homebrew] = await Promise.all([
        userDb.characters.toArray(),
        userDb.homebrew.toArray(),
      ]);
      const bundle = buildBackupBundle(characters, homebrew);
      await shareOrDownloadBackup(bundle, 'rollpagegear-emergency-backup.json');
      this.setState({
        exportStatus: `Exported ${characters.length} character(s) safely.`,
      });
    } catch (err) {
      this.setState({
        exportStatus:
          err instanceof Error ? err.message : 'Emergency backup failed.',
      });
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#131112] p-4 text-[#f3ead8]">
        <div className="fantasy-card w-full max-w-md space-y-4 rounded-[3px] p-5 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[3px] border border-red-500/50 bg-red-950/50 text-red-300">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h1 className="font-fantasy text-base font-bold text-[var(--fantasy-gold)]">
              Something went wrong
            </h1>
            <p className="text-xs leading-relaxed text-[var(--fantasy-muted)]">
              Your characters are still safely stored in local browser storage.
              You can export an emergency backup before reloading.
            </p>
            {this.state.errorMessage ? (
              <p className="mt-2 rounded-[2px] border border-red-500/30 bg-black/40 p-2 font-mono text-[11px] text-red-200 break-words">
                {this.state.errorMessage}
              </p>
            ) : null}
          </div>

          {this.state.exportStatus ? (
            <p className="text-xs font-medium text-emerald-300">
              {this.state.exportStatus}
            </p>
          ) : null}

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => void this.handleEmergencyBackup()}
              className="fantasy-btn-primary inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[2px] px-4 text-xs font-bold"
            >
              <HardDriveDownload className="h-4 w-4" />
              <span>Export Emergency Backup (.json)</span>
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="fantasy-btn-iron inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[2px] px-4 text-xs font-bold"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Reload RollPageGear</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
