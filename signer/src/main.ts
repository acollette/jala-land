/**
 * Starts the signer: `tsx src/main.ts /path/to/config.json`. Run under the owner's account, never the agents'.
 * Everything that could fail later fails here instead: the configuration, the token file, each team's key.
 */
import { readFileSync } from 'node:fs';
import { rpcChain } from './chain.js';
import { parseConfig, parseTokens, privateFile } from './config.js';
import { brief } from './errors.js';
import { keyStore, passphraseFrom } from './keys.js';
import { listen, signerServer } from './server.js';
import { createService } from './service.js';
import { fileStore } from './store.js';

const path = process.argv[2];
if (path === undefined || process.argv.length !== 3) {
  console.error('usage: main.ts <config.json>');
  process.exit(2);
}

async function start(configPath: string): Promise<void> {
  const config = parseConfig(JSON.parse(readFileSync(configPath, 'utf8')));
  const tokens = parseTokens(JSON.parse(privateFile(config.tokenFile)));
  const teams = Object.keys(tokens.teams);

  const keys = keyStore({ dir: config.keyDir, passphrase: passphraseFrom(config.passphrase) });
  // Opened now, once: a wrong passphrase stops the start and not a team's first transaction.
  for (const team of teams) console.log(`${team}: ${(await keys.account(team)).address}`);

  const chains = config.chains.map((c) => ({ id: c.id, name: c.name, client: rpcChain({ ...c, receiptTimeoutMs: config.receiptTimeoutSec * 1000 }) }));
  // Said at the start rather than found out at the first call: a chain whose node cannot simulate serves nothing.
  for (const c of chains) {
    const probe = await c.client.simulate(config.owner, { chainId: c.id, to: config.owner, data: '0x', value: 0n });
    console.log(`chain ${c.name} (${c.id}): ${probe.ok ? 'ready' : `every call will be refused (${probe.reason})`}`);
  }

  const service = createService({
    owner: config.owner,
    teams,
    chains,
    store: fileStore(config.stateDir),
    account: (team) => keys.account(team),
    now: () => Math.floor(Date.now() / 1000),
  });

  const server = signerServer({ service, tokens, onError: (message) => console.error(`error: ${message}`) });
  const port = await listen(server, config.port);
  console.log(`the signer listens on 127.0.0.1:${port} for ${teams.join(', ')}; the owner is ${config.owner}`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.close(() => process.exit(0)));
}

try {
  await start(path);
} catch (e) {
  // One sentence and no stack: what stops a start is a file or a passphrase, not a bug to trace.
  console.error(`the signer did not start: ${brief(e)}`);
  process.exit(1);
}
