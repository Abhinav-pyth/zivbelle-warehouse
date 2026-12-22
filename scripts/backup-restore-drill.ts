import { runRestoreDrill, isSafeDrillTarget } from '../src/lib/backup-drill';

function readArg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

async function sendAlert(payload: Record<string, unknown>) {
  const url = process.env.DRILL_ALERT_WEBHOOK_URL || process.env.ALERT_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Alerts must never hide the drill result.
  }
}

async function main() {
  const sourceUrl = readArg('--source') || process.env.SOURCE_DATABASE_URL || process.env.DATABASE_URL;
  const targetUrl = readArg('--target') || process.env.DRILL_DATABASE_URL || process.env.TEST_DATABASE_URL;

  if (!sourceUrl || !targetUrl) {
    console.error('Set SOURCE_DATABASE_URL and DRILL_DATABASE_URL, or pass --source and --target.');
    process.exit(2);
  }

  if (!isSafeDrillTarget(sourceUrl, targetUrl)) {
    console.error('Refusing to run: the target database name must end with _drill or _test and differ from the source.');
    process.exit(2);
  }

  try {
    const result = await runRestoreDrill({ sourceUrl, targetUrl });
    console.log(JSON.stringify(result, null, 2));
    await sendAlert({ status: 'success', ...result });
    process.exit(0);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    await sendAlert({ status: 'failure', message, sourceDatabase: new URL(sourceUrl).pathname, targetDatabase: new URL(targetUrl).pathname });
    process.exit(1);
  }
}

void main();