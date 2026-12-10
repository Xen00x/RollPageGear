import path from 'node:path';
import { buildCompendium } from '@/etl/buildPipeline';

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const fullMode = args.has('--full');
  const srdOnly = !fullMode;
  const outDir = path.resolve(process.cwd(), 'public', 'compendium');
  const manifest = await buildCompendium({ outDir, srdOnly });

  console.log('Compendium ETL complete:');
  console.log(
    `  Mode:        ${
      manifest.isDemoDataset
        ? 'Fallback SRD Demo Dataset'
        : srdOnly
          ? 'Core SRD 5.1 + 5.2 (CC-BY-4.0 Hosting Safe)'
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
