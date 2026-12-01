/**
 * Makes one team's key: `tsx src/newkey.ts <team> [--owner-dir <dir>] [--land <dir>]`. setup/signer.sh runs it for
 * each team of the land's facts, every time it runs. It prints the address, which is all that ever leaves the key
 * store. A key that exists is never replaced: its address is printed and nothing else is done.
 */
import { brief } from './errors.js';
import { keyStore, passphraseFrom } from './keys.js';
import { filesOf, placesFrom, readConfig, readFacts } from './load.js';

try {
  const { places, rest } = placesFrom(process.argv.slice(2));
  const [team] = rest;
  if (team === undefined || rest.length !== 1) throw new Error('usage: newkey.ts <team> [--owner-dir <dir>] [--land <dir>]');
  if (!readFacts(places).teams.includes(team)) throw new Error(`${team} is no team of the land's facts`);
  const keys = keyStore({ dir: filesOf(places).keyDir, passphrase: passphraseFrom(readConfig(places).passphrase) });
  try {
    console.log(`${team}: ${keys.address(team)} (the key was there and is kept)`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    console.log(`${team}: ${await keys.create(team)} (a new key)`);
  }
} catch (e) {
  console.error(`no key was made: ${brief(e)}`);
  process.exit(1);
}
