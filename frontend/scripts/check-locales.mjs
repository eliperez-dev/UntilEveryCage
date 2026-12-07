import { fileURLToPath, URL } from 'node:url';
import { repositoryCoverage } from './locale-coverage.mjs';

const result = repositoryCoverage(fileURLToPath(new URL('..', import.meta.url)));
if (result.issues.length) {
  console.error(result.issues.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Public locale coverage verified: ${result.messages} messages in ${Object.keys(result.catalogs).length} translated locale choices.`);
}
