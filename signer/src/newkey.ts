/**
 * Makes one team's key: `tsx src/newkey.ts /path/to/config.json amm`. The owner runs it once per team. It prints the
 * address, which is all that ever leaves the key store, and refuses to replace a key that exists.
 */
import { readFileSync } from 'node:fs';
import { isTeamId, parseConfig } from './config.js';
import { brief } from './errors.js';
import { keyStore, passphraseFrom } from './keys.js';

const [path, team] = process.argv.slice(2);
if (path === undefined || !isTeamId(team) || process.argv.length !== 4) {
  console.error('usage: newkey.ts <config.json> <team>');
  process.exit(2);
}

try {
  const config = parseConfig(JSON.parse(readFileSync(path, 'utf8')));
  const address = await keyStore({ dir: config.keyDir, passphrase: passphraseFrom(config.passphrase) }).create(team);
  console.log(`${team}: ${address}`);
} catch (e) {
  console.error(`no key was made: ${brief(e)}`);
  process.exit(1);
}
