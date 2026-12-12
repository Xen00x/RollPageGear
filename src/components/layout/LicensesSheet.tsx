import * as React from 'react';
import { BookMarked, ExternalLink, Scale, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { GENERATED_RUNTIME_LICENSES } from '@/generated/runtimeLicenses';

declare const __APP_BUILD_SHA__: string | undefined;
declare const __APP_VERSION__: string | undefined;
declare const __APP_ENV__: string | undefined;

export interface LicensesSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const PACKAGE_AUTHORS: Readonly<Record<string, string>> = {
  react: 'Meta Platforms, Inc.',
  'react-dom': 'Meta Platforms, Inc.',
  'lucide-react': 'Lucide Contributors',
  dexie: 'David Fahlander',
  'dexie-react-hooks': 'David Fahlander',
  minisearch: 'Luca Ongaro',
  zustand: 'Poimandres',
  zod: 'Colin McDonnell',
  vaul: 'Emil Kowalski',
  '@radix-ui/react-slot': 'WorkOS / Radix UI',
  'class-variance-authority': 'Joe Bell',
  clsx: 'Luke Edwards',
  'tailwind-merge': 'Dany Castillo',
  'workbox-core': 'Google LLC',
  'workbox-precaching': 'Google LLC',
  'workbox-routing': 'Google LLC',
  'workbox-strategies': 'Google LLC',
};

const RUNTIME_LIBRARIES = GENERATED_RUNTIME_LICENSES.map((entry) => ({
  name: `${entry.name} (${entry.version})`,
  license: entry.license,
  author: PACKAGE_AUTHORS[entry.name] ?? 'Open-Source Contributors',
}));

export function LicensesSheet({
  open,
  onOpenChange,
}: LicensesSheetProps): React.JSX.Element {
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader>
          <div className="flex items-start justify-between gap-2">
            <div>
              <DrawerTitle className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-[var(--fantasy-gold)]" />
                <span>Licenses &amp; Credits</span>
              </DrawerTitle>
              <DrawerDescription>
                RollPageGear (RPG)
                {typeof __APP_VERSION__ === 'string' && __APP_VERSION__
                  ? ` v${__APP_VERSION__}`
                  : ''}
                {' · 5E Compatible · Offline Legal Notices'}
                {typeof __APP_BUILD_SHA__ === 'string' && __APP_BUILD_SHA__
                  ? ` · Build ${__APP_BUILD_SHA__}`
                  : ''}
                {typeof __APP_ENV__ === 'string' && __APP_ENV__ === 'staging'
                  ? ' · STAGING'
                  : ''}
              </DrawerDescription>
            </div>
            <DrawerClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close Licenses and Credits"
                className="min-h-[44px] min-w-[44px] shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerBody className="space-y-4 text-xs leading-relaxed text-foreground/90">
          {/* App Identity & Independence */}
          <section className="fantasy-card space-y-2 rounded-[3px] p-3.5">
            <h3 className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
              RollPageGear (RPG) — GNU AGPL v3.0
            </h3>
            <p>
              Copyright &copy; 2026 RollPageGear (
              <a
                href="https://rollpagegear.com/"
                target="_blank"
                rel="noreferrer"
                className="text-[var(--fantasy-gold)] underline underline-offset-2"
              >
                rollpagegear.com
              </a>
              ). Application source code and ornamental SVG border frames are
              licensed under the{' '}
              <a
                href="/LICENSE"
                target="_blank"
                rel="noreferrer"
                className="text-[var(--fantasy-gold)] underline underline-offset-2"
              >
                GNU Affero General Public License v3.0 (AGPL-3.0-only)
              </a>
              . Corresponding source code is available at{' '}
              <a
                href="https://github.com/Xen00x/RollPageGear"
                target="_blank"
                rel="noreferrer"
                className="text-[var(--fantasy-gold)] underline underline-offset-2"
              >
                github.com/Xen00x/RollPageGear
              </a>
              .
            </p>
            <p className="text-[var(--fantasy-muted)]">
              RollPageGear is an independent 5E compatible project and is not
              affiliated with, endorsed by, or sponsored by Wizards of the Coast
              LLC.
            </p>
          </section>

          {/* Official SRD 5.1 & 5.2 CC-BY-4.0 Attribution */}
          <section className="fantasy-card space-y-2.5 rounded-[3px] p-3.5">
            <div className="flex items-center gap-1.5">
              <BookMarked className="h-3.5 w-3.5 text-[var(--fantasy-gold)]" />
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                Built-In Rules Data — CC BY 4.0 Attribution
              </h3>
            </div>

            <blockquote className="rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/35 p-2.5 text-[11px] text-foreground/90">
              This work includes material taken from the System Reference
              Document 5.1 (&ldquo;SRD 5.1&rdquo;) by Wizards of the Coast LLC
              and available at{' '}
              <a
                href="https://dnd.wizards.com/resources/systems-reference-document"
                target="_blank"
                rel="noreferrer"
                className="break-all text-[var(--fantasy-gold)] underline"
              >
                dnd.wizards.com/resources/systems-reference-document
              </a>
              . The SRD 5.1 is licensed under the Creative Commons Attribution
              4.0 International License available at{' '}
              <a
                href="https://creativecommons.org/licenses/by/4.0/legalcode"
                target="_blank"
                rel="noreferrer"
                className="break-all text-[var(--fantasy-gold)] underline"
              >
                creativecommons.org/licenses/by/4.0/legalcode
              </a>
              .
            </blockquote>

            <blockquote className="rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/35 p-2.5 text-[11px] text-foreground/90">
              This work includes material from the System Reference Document 5.2.1
              (&ldquo;SRD 5.2.1&rdquo;) by Wizards of the Coast LLC, available at{' '}
              <a
                href="https://www.dndbeyond.com/srd"
                target="_blank"
                rel="noreferrer"
                className="break-all text-[var(--fantasy-gold)] underline"
              >
                www.dndbeyond.com/srd
              </a>
              . The SRD 5.2.1 is licensed under the Creative Commons Attribution
              4.0 International License, available at{' '}
              <a
                href="https://creativecommons.org/licenses/by/4.0/legalcode"
                target="_blank"
                rel="noreferrer"
                className="break-all text-[var(--fantasy-gold)] underline"
              >
                creativecommons.org/licenses/by/4.0/legalcode
              </a>
              .
            </blockquote>

            <div className="space-y-1 text-[11px] text-[var(--fantasy-muted)]">
              <p className="font-semibold text-foreground/90">
                Modifications Made (CC BY 4.0 Section 3(a)(1)(B)):
              </p>
              <ul className="list-disc space-y-0.5 pl-4">
                <li>
                  Converted SRD 5.1 and SRD 5.2.1 text into normalized JSON shards
                  for local offline IndexedDB storage and full-text search.
                </li>
                <li>
                  Reformatted tables, dice expressions, and cross-reference tags
                  for interactive sheet lookup.
                </li>
                <li>
                  Excluded non-SRD optional features, lore passages, and
                  editorial sidebars from the built-in library.
                </li>
              </ul>
            </div>
          </section>

          {/* Self-Hosted Fonts */}
          <section className="fantasy-card space-y-2 rounded-[3px] p-3.5">
            <h3 className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
              Fonts — SIL Open Font License 1.1
            </h3>
            <ul className="space-y-1 text-[11px]">
              <li>
                <strong className="text-foreground">Cinzel</strong> &amp;{' '}
                <strong className="text-foreground">Cinzel Decorative</strong> —
                Natanael Gama (SIL OFL 1.1, self-hosted via Fontsource)
              </li>
              <li>
                <strong className="text-foreground">Almendra</strong> — Ana
                Sanfelippo (SIL OFL 1.1, self-hosted via Fontsource)
              </li>
            </ul>
            <p className="text-[11px] text-[var(--fantasy-muted)]">
              Full SIL OFL 1.1 terms are bundled offline in{' '}
              <code className="font-mono text-foreground">/NOTICE</code> and{' '}
              <code className="font-mono text-foreground">/licenses.txt</code>.
            </p>
          </section>

          {/* Runtime Open-Source Libraries */}
          <section className="fantasy-card space-y-2 rounded-[3px] p-3.5">
            <h3 className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
              Open-Source Dependencies
            </h3>
            <div className="divide-y divide-[var(--fantasy-border-outer)]/45">
              {RUNTIME_LIBRARIES.map((lib) => (
                <div
                  key={lib.name}
                  className="flex items-center justify-between gap-2 py-1.5 text-[11px]"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-foreground">
                      {lib.name}
                    </span>
                    <span className="ml-1.5 text-[var(--fantasy-muted)]">
                      — {lib.author}
                    </span>
                  </div>
                  <span className="shrink-0 rounded-[2px] border border-[var(--fantasy-border-outer)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fantasy-gold)]">
                    {lib.license}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
              <a
                href="/LICENSE"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[var(--fantasy-gold)] underline"
              >
                <span>/LICENSE</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href="/NOTICE"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[var(--fantasy-gold)] underline"
              >
                <span>/NOTICE</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href="/licenses.txt"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[var(--fantasy-gold)] underline"
              >
                <span>/licenses.txt (Full Texts)</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href="/compendium/NOTICE.txt"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[var(--fantasy-gold)] underline"
              >
                <span>/compendium/NOTICE.txt</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </section>
        </DrawerBody>

        <DrawerFooter>
          <DrawerClose asChild>
            <Button type="button" variant="secondary" className="w-full">
              Close
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
