import { assertChangelog, validateChangelog } from '@/lib/changelog';

const result = validateChangelog();
if (!result.ok) {
  console.error('Changelog validation failed:');
  for (const error of result.errors) console.error(`- ${error}`);
  process.exit(1);
}
assertChangelog();
console.log('Changelog check passed.');