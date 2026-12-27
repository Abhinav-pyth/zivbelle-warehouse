import 'dotenv/config';
import { createBackup } from '../src/lib/backup';
import { prisma } from '../src/lib/db';
import { getGoogleDriveStatus, uploadBackupToGoogleDrive } from '../src/lib/google-drive';

/** Command-line backup: npm run db:backup. Writes storage/backups/backup-<time>.json and uploads it to Google Drive when connected. */
async function main() {
  const result = await createBackup();
  console.log(`Backup created: storage/backups/${result.fileName}`);
  console.log(`Rows: ${result.rows}, bill files: ${result.receiptFiles}, size: ${(result.sizeBytes / 1024).toFixed(1)} KB`);
  const status = await getGoogleDriveStatus();
  if (!status.connected) {
    console.log('Google Drive: not connected. Skipping upload.');
    return;
  }
  try {
    const upload = await uploadBackupToGoogleDrive(result.fileName);
    console.log(`Google Drive: uploaded to ${status.folder}/${upload.fileName}`);
    if (upload.webUrl) console.log(`Open: ${upload.webUrl}`);
  } catch (error) {
    console.warn(`Google Drive upload failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });