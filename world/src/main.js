// The live map. It asks the server for the state of the land every two seconds and shows it: nothing here decides
// where anyone is. URL parameters for looking closer and for tests:
//   ?island=<id>         open on one island        ?z=1&cx=36&cy=38   open at a zoom (screen px per world px) and a tile
//   ?panel=<id>          open an island's panel    ?spots=1           mark every standing place
//   ?poll=500            ask every 500 ms      ?fill=<css>~<text>&press=<css>   fill a box of the panel, press a button
//   #desk=<team id>      open a team's desk page

import { setFacts, facts, island, islandAt, tablePlace } from './geo.js';
import { load, plant, paintGround, standing, islandImages } from './terrain.js';
import { Scene, SHIP_SPRITES } from './scene.js';
import { teamBoat, shopImages } from './purse.js';
import { Renderer } from './render.js';
import { Panel } from './panel.js';
import { DeskPage } from './desk-page.js';
import { judgeProblem, deskInHash } from './desk.js';
import { story, moment } from './story.js';
import { escapeHtml } from './format.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const canvas = $('c'), scene = new Scene();
let renderer = null, panel = null, desk = null, state = null, problem = null, toast = null, judge = { data: null, problem: 'Waiting for the server.' };

async function fetchLand() {
  try {
    const answer = await fetch('/api/land', { cache: 'no-store' });
    const body = await answer.json();
    if (!answer.ok) { problem = body.error ?? `the server answered ${answer.status}`; return null; }
    if (body.version !== 1 || !body.clock || !body.teams || !body.agents || !body.tavern) { problem = 'the state is not one this map can read'; return null; }
    problem = null;
    return { state: body, serverNow: Number(answer.headers.get('X-Land-Server-Time')) || null };
  } catch { problem = 'the server does not answer'; return null; }
}
/** The judge's file: { data } or, when there is none to read, { problem } in a sentence. */
async function fetchJudge() {
  try {
    const answer = await fetch('/api/judge', { cache: 'no-store' });
    if (!answer.ok) return { data: null, problem: judgeProblem(answer.status) };
    const body = await answer.json();
    return body?.version === 1 && body.teams && typeof body.teams === 'object' ? { data: body, problem: null } : { data: null, problem: 'The judge\'s file is not one this map can read.' };
  } catch { return { data: null, problem: judgeProblem(0) }; }
}
async function fetchSessions() {
  try { return await (await fetch('/api/sessions', { cache: 'no-store' })).json(); } catch { return { available: false }; }
}

async function poll() {
  const [land, sessions, judged] = await Promise.all([fetchLand(), fetchSessions(), fetchJudge()]);
  judge = judged;
  if (land) {
    state = land.state;
    // A sprite the state names and the map has not loaded yet (a new agent): fetch it before it is drawn.
    await load(Object.values(state.agents).map((a) => `chars/${a.sprite}`));
    scene.update(state, land.serverNow);
  }
  scene.setSessions(sessions);
  hud();
  if (state) panel?.update(state, scene, judge.data);
  desk?.update(state, judge, scene.now());
}

function hud() {
  const trouble = problem ? (state ? `state not updated: ${problem}` : problem) : scene.lost ? `${scene.lost} agent${scene.lost > 1 ? 's are' : ' is'} at a place the map does not know` : null;
  $('state-problem').hidden = !trouble;
  $('state-problem').textContent = trouble ?? '';
  if (!state) { $('note').innerHTML = `<b>No state of the land.</b> ${escapeHtml(problem ?? 'Waiting for the server.')}`; return; }
  const s = story(state, scene.landNow());
  $('clock').textContent = s.label;
  $('phase').textContent = s.phase;
  $('sim').hidden = !state.simulated;
  const agents = Object.values(state.agents), live = agents.filter((a) => scene.sessionOf(a)).length;
  $('sessions').textContent = scene.activityKnown ? `at work: ${live} of ${agents.length}` : 'the launcher has not run yet';
  $('sessions').classList.toggle('off', live === 0);
  $('note').innerHTML = `<b>${escapeHtml(s.lines[0])}</b> ${s.lines.slice(1).map(escapeHtml).join(' ')}${state.simulated ? ' <i>Everything shown is simulated.</i>' : ''}`;
}

function showToast(entry) {
  clearTimeout(toast);
  $('toast').hidden = false;
  $('toast').className = entry.failed ? 'failed' : '';
  $('toast').textContent = entry.failed ? `Order not recorded: ${entry.failed}` : `Order recorded: ${entry.summary}. The map changes when the land does.`;
  toast = setTimeout(() => { $('toast').hidden = true; }, 6000);
}

async function postJson(url, body) {
  const answer = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return answer.json();
}
// The teams' books of contracts, from the signer through the server, and the Patron's answer to one contract.
const books = {
  load: async () => (await fetch('/api/book', { cache: 'no-store' })).json(),
  answer: (verb, contract) => postJson(`/api/book/${verb}`, contract),
};

function frame() {
  if (state && renderer) {
    renderer.paint({ moving: scene.frame(), light: moment(state, scene.landNow()).light, state, judge: judge.data, tick: performance.now() });
  }
  requestAnimationFrame(frame);
}

// Drag to move, wheel and pinch to zoom, a click or a tap to open an island.
function gestures() {
  const pointers = new Map();
  let moved = 0, pinch = null, downAt = 0;
  const dpr = () => window.devicePixelRatio || 1;
  canvas.addEventListener('pointerdown', (ev) => {
    canvas.setPointerCapture(ev.pointerId);
    pointers.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (pointers.size === 1) { moved = 0; downAt = performance.now(); }
    pinch = null;
  });
  canvas.addEventListener('pointermove', (ev) => {
    const last = pointers.get(ev.pointerId);
    if (!last) return;
    pointers.set(ev.pointerId, [ev.clientX, ev.clientY]);
    const v = renderer.view;
    if (pointers.size === 1) {
      const dx = ev.clientX - last[0], dy = ev.clientY - last[1];
      moved += Math.abs(dx) + Math.abs(dy);
      v.ox += dx * dpr(); v.oy += dy * dpr();
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      if (pinch) { renderer.zoomAt(mx * dpr(), my * dpr(), d / pinch.d); v.ox += (mx - pinch.mx) * dpr(); v.oy += (my - pinch.my) * dpr(); }
      pinch = { d, mx, my }; moved += 10;
    }
  });
  const up = (ev) => {
    const had = pointers.size;
    pointers.delete(ev.pointerId); pinch = null;
    if (ev.type === 'pointerup' && had === 1 && moved < 8 && performance.now() - downAt < 600) click(ev.clientX * dpr(), ev.clientY * dpr());
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    // A trackpad pinch arrives as a wheel with ctrl held, in small steps.
    const factor = ev.ctrlKey ? Math.exp(-ev.deltaY * 0.01) : ev.deltaY < 0 ? 1.15 : 1 / 1.15;
    renderer.zoomAt(ev.clientX * dpr(), ev.clientY * dpr(), factor);
  }, { passive: false });
  addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { if (desk.isOpen) desk.close(); else panel.close(); } });
}

function click(px, py) {
  const hit = [...renderer.hits].reverse().find((h) => px >= h.left && px <= h.left + h.w && py >= h.top && py <= h.top + h.h);
  let target = null;
  // The building where a team's programs run: the team's desk.
  if (hit?.desk) return desk.open(facts.teams.find((t) => t.island === hit.desk)?.id);
  if (hit?.island) target = hit.island;
  else if (hit?.agent) target = hit.agent === facts.patron.id ? tablePlace().island : state.teams[state.agents[hit.agent]?.team]?.island;
  else target = islandAt(...renderer.toTile(px, py))?.id;
  if (target) panel.open(target); else panel.close();
}

async function boot() {
  // The facts of the land first: the islands, the teams, the agents. The map draws nothing it was not told.
  setFacts(await (await fetch('/api/facts', { cache: 'no-store' })).json());
  const first = await fetchLand();
  if (first) state = first.state;
  const chars = [facts.patron, ...facts.agents].map((a) => `chars/${a.sprite}`), hulls = [...Object.values(SHIP_SPRITES), ...facts.teams.map((t) => teamBoat(t))];
  // What the teams may buy too, so that a building or a boat bought later shows at once.
  await Promise.all([load([...islandImages(), ...hulls, ...chars, ...shopImages()]), document.fonts.ready]);
  plant();
  renderer = new Renderer(canvas, paintGround(), standing());
  renderer.debug = params.has('spots');
  panel = new Panel($('panel'), { post: (order) => postJson('/api/orders', order), onOrder: showToast, openDesk: (teamId) => desk.open(teamId), books });
  desk = new DeskPage($('desk'), { showRecaps: (teamId) => panel.open(facts.teams.find((t) => t.id === teamId).island, 'recaps') });
  renderer.resize(); renderer.fit();
  if (params.get('island') && island(params.get('island'))) renderer.focus(params.get('island'), Number(params.get('z')) || null);
  else if (params.has('cx') && params.has('cy')) renderer.lookAt(Number(params.get('cx')), Number(params.get('cy')), Number(params.get('z')) || 1);
  else if (params.has('z')) { const v = renderer.view; renderer.zoomAt(canvas.width / 2, canvas.height / 2, (Number(params.get('z')) * renderer.dpr) / v.zoom); }
  addEventListener('resize', () => {
    // Keep what is at the middle of the screen at the middle.
    const [x, y] = renderer.toTile(canvas.width / 2, canvas.height / 2);
    renderer.resize(); renderer.lookAt(x, y);
  });
  gestures();
  if (first) scene.update(state, first.serverNow);
  await poll();
  if (params.get('panel') && island(params.get('panel')) && state) panel.open(params.get('panel'));
  const fromHash = () => { const teamId = deskInHash(location.hash); if (teamId) desk.open(teamId); };
  fromHash();
  addEventListener('hashchange', fromHash);
  // For tests: write in a box of the panel, then press one of its buttons.
  for (const fill of params.getAll('fill')) { const [selector, text] = fill.split('~'); const box = document.querySelector(selector); if (box) box.value = text; }
  for (const selector of params.getAll('press')) document.querySelector(selector)?.click();
  setInterval(poll, Math.max(250, Number(params.get('poll')) || 2000));
  setInterval(hud, 1000);
  requestAnimationFrame(frame);
}

boot();
