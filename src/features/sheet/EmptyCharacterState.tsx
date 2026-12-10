import * as React from 'react';
import { UserCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAppStore } from '@/store/appStore';

export interface EmptyCharacterStateProps {
  isLoading: boolean;
  loadingTitle: string;
  loadingDescription: string;
  emptyDescription?: string;
  hasCharacters?: boolean;
}

export function EmptyCharacterState({
  isLoading,
  loadingTitle,
  loadingDescription,
  emptyDescription = 'Create a new hero from scratch, import a local character JSON file, or load a custom compendium pack.',
  hasCharacters = false,
}: EmptyCharacterStateProps): React.JSX.Element {
  const setCharacterSwitcherOpen = useAppStore((s) => s.setCharacterSwitcherOpen);
  const setWizardOpen = useAppStore((s) => s.setWizardOpen);
  const setImportMenuOpen = useAppStore((s) => s.setImportMenuOpen);
  const setCompendiumSourceOpen = useAppStore((s) => s.setCompendiumSourceOpen);

  return (
    <Card>
      <CardContent className="flex flex-col items-center justify-center gap-4 py-10 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-[3px] border border-[var(--fantasy-accent)]/50 bg-[var(--fantasy-accent-glow)] text-[var(--fantasy-gold)]">
          <UserCheck className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          {!isLoading && !hasCharacters ? (
            <p className="font-fantasy text-[11px] font-semibold uppercase tracking-widest text-[var(--fantasy-muted)]">
              RollPageGear · Character Sheets for 5e 2014+2024
            </p>
          ) : null}
          <h2 className="font-fantasy text-base font-bold text-[var(--fantasy-gold)]">
            {isLoading
              ? loadingTitle
              : hasCharacters
                ? 'No Character Selected'
                : 'No Characters Yet'}
          </h2>
          <p className="max-w-xs text-sm text-[var(--fantasy-muted)]">
            {isLoading ? loadingDescription : emptyDescription}
          </p>
        </div>
        {!isLoading ? (
          <div className="flex w-full max-w-xs flex-col gap-2">
            {hasCharacters ? (
              <Button
                type="button"
                onClick={() => setCharacterSwitcherOpen(true)}
                className="fantasy-btn-primary h-auto min-h-[44px] w-full whitespace-normal rounded-[2px] px-3 py-2.5 text-center leading-snug"
              >
                Select Character
              </Button>
            ) : null}
            <Button
              type="button"
              variant={hasCharacters ? 'secondary' : 'default'}
              onClick={() => setWizardOpen(true)}
              className={`${hasCharacters ? 'fantasy-btn-iron' : 'fantasy-btn-primary'} h-auto min-h-[44px] w-full whitespace-normal rounded-[2px] px-3 py-2.5 text-center leading-snug`}
            >
              Create Character
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setImportMenuOpen(true)}
              className="fantasy-btn-iron h-auto min-h-[44px] w-full whitespace-normal rounded-[2px] px-3 py-2.5 text-center leading-snug"
            >
              Import Character
            </Button>
            <Button
              type="button"
              variant="secondary"
              aria-label="Compendium Sources (File or URL)"
              onClick={() => setCompendiumSourceOpen(true)}
              className="fantasy-btn-iron h-auto min-h-[44px] w-full whitespace-normal rounded-[2px] px-3 py-2.5 text-center leading-snug"
            >
              Compendium Sources
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
