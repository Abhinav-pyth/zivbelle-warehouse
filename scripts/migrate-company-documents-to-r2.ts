import 'dotenv/config';
import { prisma } from '../src/lib/db';
import { r2Available, r2KeyFor, uploadToR2 } from '../src/lib/r2-storage';

/** Move company documents from the database to R2. Run without --apply first for a dry run. */
async function main() {
  const apply = process.argv.includes('--apply');
  if (!(await r2Available())) {
    console.error('R2 is not configured. Set R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY first.');
    process.exit(1);
  }

  const rows = await prisma.companyDocument.findMany({
    where: { storage: 'db' },
    select: { id: true, fileName: true, mimeType: true, sizeBytes: true, data: true },
  });

  console.log(`Found ${rows.length} database-stored company document(s).`);
  if (!apply) {
    console.log('Dry run only. Re-run with --apply to move them to R2.');
    await prisma.$disconnect();
    return;
  }

  let moved = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const bytes = row.data ? Buffer.from(row.data) : Buffer.alloc(0);
      if (bytes.byteLength !== row.sizeBytes) {
        throw new Error(`Stored size ${bytes.byteLength} does not match ${row.sizeBytes}.`);
      }
      const key = r2KeyFor(row.fileName, 'documents');
      await uploadToR2(key, new Uint8Array(bytes), row.mimeType);
      await prisma.companyDocument.update({
        where: { id: row.id },
        data: { storage: 'r2', r2Key: key, data: null },
      });
      moved += 1;
      console.log(`moved ${moved}/${rows.length}: ${row.id} (${row.fileName})`);
    } catch (error) {
      failed += 1;
      console.error(`failed ${row.id} (${row.fileName}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.log(`Done. Moved ${moved} file(s) to R2, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
