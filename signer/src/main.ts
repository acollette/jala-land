/**
 * Starts the signer: `tsx src/main.ts [--owner-dir <dir>] [--land <dir>]`. Run under the owner's account, never the
 * agents'. Everything that could fail later fails here instead: the configuration, the facts, the RPC addresses, the
 * tokens, each team's key.
 */
import { rpcChain } from './chain.js';
import { brief } from './errors.js';
import { keyStore, passphraseFrom } from './keys.js';
import { filesOf, placesFrom, readChains, readConfig, readFacts, readTokens, type Places } from './load.js';
import { listen, signerServer } from './server.js';
import { createService } from './service.js';
import { fileStore } from './store.js';

async function start(places: Places): Promise<void> {
  const config = readConfig(places);
  const facts = readFacts(places);
  const { teams } = facts;
  const tokens = readTokens(places, teams);
  const files = filesOf(places);

  const keys = keyStore({ dir: files.keyDir, passphrase: passphraseFrom(config.passphrase) });
  // Opened now, once: a wrong passphrase stops the start and not a team's first transaction.
  for (const team of teams) console.log(`${team}: ${(await keys.account(team)).address}`);

  const served = readChains(places, facts);
  for (const c of facts.chains) if (!served.some((s) => s.id === c.id)) console.log(`chain ${c.name} (${c.id}): not served, rpc.json gives it no address`);
  const chains = served.map((c) => ({ id: c.id, name: c.name, client: rpcChain({ ...c, receiptTimeoutMs: config.receiptTimeoutSec * 1000 }) }));
  // Said at the start rather than found out at the first call: a chain whose node cannot simulate serves nothing.
  for (const c of chains) {
    const probe = await c.client.simulate(config.owner, { chainId: c.id, to: config.owner, data: '0x', value: 0n });
    console.log(`chain ${c.name} (${c.id}): ${probe.ok ? 'ready' : `every call will be refused (${probe.reason})`}`);
  }

  const service = createService({
    owner: config.owner,
    teams,
    chains,
    store: fileStore(files.stateDir),
    account: (team) => keys.account(team),
    now: () => Math.floor(Date.now() / 1000),
  });

  const server = signerServer({ service, tokens, onError: (message) => console.error(`error: ${message}`) });
  const port = await listen(server, config.port);
  console.log(`the signer listens on 127.0.0.1:${port} for ${teams.join(', ')}; the owner is ${config.owner}`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.close(() => process.exit(0)));
}

try {
  const { places, rest } = placesFrom(process.argv.slice(2));
  if (rest.length) throw new Error('usage: main.ts [--owner-dir <dir>] [--land <dir>]');
  await start(places);
} catch (e) {
  // One sentence and no stack: what stops a start is a file or a passphrase, not a bug to trace.
  console.error(`the signer did not start: ${brief(e)}`);
  process.exit(1);
}
