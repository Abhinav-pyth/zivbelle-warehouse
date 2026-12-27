import { prisma } from '../src/lib/db';
import { decodeFileData } from '../src/lib/file-assets';
import { r2Available, r2KeyFor, uploadToR2 } from '../src/lib/r2-storage';

async function main() {
  const apply = process.argv.includes('--apply');
  if (!(await r2Available())) {
    console.error('R2 is not configured. Set R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY first.');
    process.exit(1);
  }

  const rows = await prisma.fileAsset.findMany({
    where: { storage: 'db', data: { not: null } },
    select: { id: true, fileName: true, mimeType: true, sizeBytes: true, data: true, encoding: true },
  });

  console.log(`Found ${rows.length} database-stored file(s).`);
  if (!apply) {
    console.log('Dry run only. Re-run with --apply to move them to R2.');
    await prisma.$disconnect();
    return;
  }

  let moved = 0;
  for (const row of rows) {
    const bytes = decodeFileData(row.data as Uint8Array, row.encoding);
    const key = r2KeyFor(row.fileName);
    await uploadToR2(key, bytes, row.mimeType);
    await prisma.fileAsset.update({
      where: { id: row.id },
      data: { storage: 'r2', r2Key: key, data: null, encoding: 'raw' },
    });
    moved += 1;
    console.log(`moved ${moved}/${rows.length}: ${row.id} (${row.fileName})`);
  }

  console.log(`Done. Moved ${moved} file(s) to R2.`);
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
