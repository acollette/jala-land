// The simulator: the land's life before real agents exist. It owns state.json while it runs, plays the days on a
// fast clock (sim-core.mjs) and carries out the Patron's orders from orders.jsonl as the launcher will. Everything it
// writes is invented and marked `simulated: true`, and so is the state as a whole.
//
//   node land/sim.mjs [--day-seconds 240] [--start mon-15:00] [--seed 1] [--force] [--state <file>] [--orders <file>]
//
// A real land found in state.json is kept aside and put back when the simulator stops; a real land with sessions is
// never replaced unless --force is given.

import { readFile, copyFile, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { landTime } from './clock.mjs';
import { loadFacts } from './facts.mjs';
import { makeSim } from './sim-core.mjs';
import { writeState, readOrders, STATE_PATH, ORDERS_PATH } from './store.mjs';

const DAY_S = 86400;
const exists = (file) => stat(file).then(() => true, () => false);

/** Start the simulator. Returns { stop }. */
export async function startSimulator({ facts = loadFacts(), statePath = STATE_PATH, ordersPath = ORDERS_PATH, daySeconds = 240, start = 'mon-15:00', seed = 1, force = false, tickMs = 500, log = console.log } = {}) {
  const backupPath = `${statePath}.before-sim`, sim = makeSim(facts);
  if (await exists(statePath)) {
    let present = null;
    try { present = JSON.parse(await readFile(statePath, 'utf8')); } catch { /* unreadable: nothing to keep */ }
    if (present && present.simulated !== true) {
      const live = Object.values(present.agents ?? {}).some((a) => a.session);
      if (live && !force) throw new Error('state.json holds a real land (its agents have had sessions): the simulator will not replace it. Use --force to do it anyway.');
      if (!(await exists(backupPath))) await copyFile(statePath, backupPath);
    }
  }
  const realStart = Date.now(), speed = DAY_S / daySeconds;
  const state = sim.createLand({ realNow: realStart, landStart: sim.parseStart(start, realStart), speed, seed });
  // Orders given before this land existed are not for it.
  let offset = (await stat(ordersPath).catch(() => ({ size: 0 }))).size, busy = false, stopped = false;
  const save = () => { state.updatedAt = new Date().toISOString(); return writeState(state, facts, statePath); };
  await save();
  log(`simulator: one land day in ${daySeconds} s (speed ${speed}), starting ${start}, seed ${seed}`);

  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      const landNow = landTime(state.clock, Date.now()), read = await readOrders(ordersPath, offset);
      offset = read.offset;
      let changed = sim.advance(state, landNow) > 0;
      for (const order of read.orders) {
        if (typeof order?.id !== 'string') continue;
        log(`simulator: ${order.id} ${sim.applyOrder(state, order, landNow)}`);
        changed = true;
      }
      if (changed) await save();
    } catch (error) { log(`simulator: ${error.message}`); } finally { busy = false; }
  };
  const timer = setInterval(tick, tickMs);
  return {
    async stop() {
      if (stopped) return;
      stopped = true; clearInterval(timer);
      // The real land comes back as it was.
      if (await exists(backupPath)) await rename(backupPath, statePath);
      log('simulator: stopped');
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2), get = (name) => { const k = argv.indexOf(`--${name}`); return k >= 0 ? argv[k + 1] : undefined; };
  const options = { force: argv.includes('--force'), start: get('start'), seed: get('seed') && Number(get('seed')), daySeconds: get('day-seconds') && Number(get('day-seconds')), statePath: get('state') && path.resolve(get('state')), ordersPath: get('orders') && path.resolve(get('orders')) };
  if (options.daySeconds !== undefined && !(options.daySeconds >= 10)) throw new Error('--day-seconds must be 10 or more');
  const sim = await startSimulator(Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)));
  const stop = async () => { await sim.stop(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
