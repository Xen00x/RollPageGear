import path from 'node:path';
import { buildCompendium } from '@/etl/buildPipeline';

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const fullMode = args.has('--full');
  const demoMode = args.has('--demo');
  const srdOnly = !fullMode;
  // Never write non-SRD --full output into public/compendium (which is deployed publicly)
  const outDir = fullMode
    ? path.resolve(process.cwd(), 'local-exports', 'full-compendium')
    : path.resolve(process.cwd(), 'public', 'compendium');
  const manifest = await buildCompendium({
    outDir,
    srdOnly,
    allowDemoFallback: demoMode,
  });

  console.log('Compendium ETL complete:');
  console.log(
    `  Mode:        ${
      manifest.isDemoDataset
        ? 'Fallback SRD Demo Dataset'
        : srdOnly
          ? 'Core SRD 5.1 + 5.2.1 (CC-BY-4.0 Hosting Safe)'
          : 'Full Dataset (Local Only)'
    }`,
  );
  console.log(`  Output dir:  ${outDir}`);
  console.log(`  ContentHash: ${manifest.contentHash}`);
  console.log('  Counts:', manifest.counts);
}

main().catch((error: unknown) => {
  console.error('Compendium ETL failed:', error);
  process.exitCode = 1;
});
