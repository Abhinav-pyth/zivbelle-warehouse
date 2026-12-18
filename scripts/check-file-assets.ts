import 'dotenv/config';
import { auditFileAssets } from '../src/lib/file-assets';
import { prisma } from '../src/lib/db';

/** Report file asset row counts, encodings and corrupt data. Exits 1 when a row is corrupt. */
async function main() {
  const report = await auditFileAssets();
  console.log(`File assets: ${report.total} total, ${report.gzip} gzip, ${report.raw} raw, ${report.corrupt.length} corrupt`);
  for (const row of report.corrupt) {
    console.log(`  CORRUPT ${row.id} (${row.fileName}): ${row.reason}`);
  }
  if (report.corrupt.length > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
