import { APP_VERSION } from './version';

/**
 * Release notes for every shipped version.
 *
 * Convention for each release:
 *  1. Bump "version" in package.json.
 *  2. Add a new entry at the TOP of CHANGELOG with the version, date and a
 *     detailed list of changes. Keep older entries untouched.
 *  3. The app reads APP_VERSION and shows the matching entry automatically.
 */
export interface ReleaseNote {
  version: string;
  date: string;
  title: string;
  changes: string[];
}

export const CHANGELOG: ReleaseNote[] = [
  {
    version: '1.1.0',
    date: '2026-12-24',
    title: 'Product quick view, alias support and production cleanup',
    changes: [
      'Added a reusable Product Detail Hover Card (Quick View) showing identity, variant info, pricing, live inventory, additional info and an "open full details" link; wired it into Products, Variants, Inventory, Barcode Generator, Stock-in, Orders, Picking & Packing, Returns, Reorder planner, Dashboard and detail pages.',
      'Fixed product edit image path not saving: changed the image input from type="url" to type="text" so relative paths persist.',
      'Added aliasName to Product and a migration; set aliases on AIRA/RIVA/MIRA and soft-deleted the duplicate products.',
      'Applied the alias-name mapping and alias updates on the production database.',
      'Added location management, purchase orders, reorder planner, returns intelligence and the cron reorder summary.',
      'Reset all production stock balances and movements for a fresh start; verified zero balances.',
      'Applied all pending production migrations (reorder planner, warehouse rack/bin, return reason code, product alias).',
      'Redeployed to production and verified health.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-15',
    title: 'Initial release',
    changes: [
      'Initial Zivbelle CRM release with products, variants, inventory, orders, returns, purchases, reports and settings.',
    ],
  },
];

export function getRelease(version: string): ReleaseNote | undefined {
  return CHANGELOG.find((r) => r.version === version);
}

export const CURRENT_RELEASE: ReleaseNote | undefined = getRelease(APP_VERSION);

export function formatReleaseNote(note: ReleaseNote): string {
  return `v${note.version} (${note.date}) - ${note.title}\n` + note.changes.map((c) => `- ${c}`).join('\n');
}
