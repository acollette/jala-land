// A team's desk page, as HTML: what the Patron's judge says of the team's wallet (judge.json, from /api/judge), what
// the team says of its own book (its `view` in the state), and what its day has spent (its `allowance`). Pure: the
// state, the judge's file and the clock are given, and every text that came from a file is escaped. An unknown figure
// is "–", never zero. Nothing here knows a team or a chain by its name: the chains' explorers are facts of the land.

import { facts, teamFact, island } from './geo.js';
import { zoned } from './clock.js';
import { pct, usd, DASH, standing, escapeHtml as e } from './format.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HOUR = 3600000, STALE_AFTER = 2 * HOUR; // the judge writes at least every hour
const isNumber = (x) => typeof x === 'number' && Number.isFinite(x);
const list = (x) => (Array.isArray(x) ? x : []);
const isHash = (x) => typeof x === 'string' && /^0x[0-9a-fA-F]{64}$/.test(x);

/** A time as the land's clock shows it, with its date: "Tue 1 Dec 10:05". An unreadable time is a dash. */
export function when(time) {
  const ms = typeof time === 'number' ? time : Date.parse(time);
  if (!Number.isFinite(ms)) return DASH;
  const z = zoned(ms, facts.clock.timezone);
  return `${WEEKDAYS[z.weekday]} ${z.day} ${MONTHS[z.month - 1]} ${String(z.hour).padStart(2, '0')}:${String(z.minute).padStart(2, '0')}`;
}

/** The team an address names (#desk=<team id>), or null. */
export function deskInHash(hash) {
  const m = /^#desk=(.+)$/.exec(hash ?? '');
  try { return m ? decodeURIComponent(m[1]) : null; } catch { return null; }
}

/** An amount of a token: six significant figures at most. */
export const amount = (x) => (isNumber(x) ? String(Number(x.toPrecision(6))) : DASH);
/** "0x1234…abcd". */
export const short = (hex) => (typeof hex === 'string' && hex.length > 14 ? `${hex.slice(0, 6)}…${hex.slice(-4)}` : String(hex ?? DASH));
/** What the wallet made of what the Patron put in, as a fraction; null when either is unknown. */
export const sinceFunded = (value, funded) => (isNumber(value) && isNumber(funded) && funded > 0 ? value / funded - 1 : null);

/** A chain's explorer as facts.json `chains` gives it, or null. */
function explorerOf(chain) {
  const explorer = list(facts.chains).find((c) => c.name === chain)?.explorer;
  return typeof explorer === 'string' && /^https:\/\//.test(explorer) ? explorer.replace(/\/$/, '') : null;
}
/** The address of a transaction on its chain's explorer, or null. */
export function txUrl(chain, hash) {
  const explorer = explorerOf(chain);
  return explorer && isHash(hash) ? `${explorer}/tx/${hash}` : null;
}
/** The page of a contract or a wallet on its chain's explorer, or null. */
export function addressUrl(chain, address) {
  const explorer = explorerOf(chain);
  return explorer && typeof address === 'string' && /^0x[0-9a-fA-F]{40}$/.test(address) ? `${explorer}/address/${address}` : null;
}

/** The sentence the page shows when the judge's file could not be had, by the server's answer (0: no answer). */
export function judgeProblem(status) {
  if (status === 503) return 'The judge is not running: the land has no judge.json yet, so the Patron\'s figures are unknown.';
  if (status === 500) return 'The judge\'s file cannot be read: the land\'s judge.json is not JSON.';
  if (status === 404) return 'This map\'s server is older than the desk page and does not pass the judge\'s figures: restart it.';
  if (status === 0) return 'The map\'s server does not answer.';
  return `The judge's figures could not be had (the server answered ${status}).`;
}

/**
 * The hourly values as a chart: a line per run of known values (an unknown hour is a gap, never a zero), the money
 * put in as a dashed level, both in a 1000 × 200 box the page stretches. Null when no value is known.
 * Returns { svg, top, bottom, from, to, points } with the axis' figures for the page to write beside it.
 */
export function seriesChart(series, funded) {
  const points = list(series).map((p) => ({ t: Date.parse(p?.at), value: isNumber(p?.value) ? p.value : null })).filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  const known = points.filter((p) => p.value !== null);
  if (!known.length) return null;
  const levels = [...known.map((p) => p.value), ...(isNumber(funded) ? [funded] : [])];
  let lo = Math.min(...levels), hi = Math.max(...levels);
  const pad = hi > lo ? (hi - lo) * 0.08 : Math.max(1, Math.abs(hi) * 0.01);
  lo -= pad; hi += pad;
  const t0 = points[0].t, t1 = points.at(-1).t, W = 1000, H = 200;
  const x = (t) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * W : W / 2), y = (v) => H - ((v - lo) / (hi - lo)) * H;
  const runs = [];
  for (const p of points) {
    if (p.value === null) { runs.push([]); continue; }
    if (!runs.length) runs.push([]);
    runs.at(-1).push([x(p.t), y(p.value)]);
  }
  // A lone known hour between two unknown ones is drawn as a short level, so that it is seen.
  const lines = runs.filter((r) => r.length).map((r) => (r.length > 1 ? r : [[Math.max(0, r[0][0] - 12), r[0][1]], [Math.min(W, r[0][0] + 12), r[0][1]]]))
    .map((r) => r.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`));
  const level = isNumber(funded) ? `<line class="funded" x1="0" x2="${W}" y1="${y(funded).toFixed(1)}" y2="${y(funded).toFixed(1)}" vector-effect="non-scaling-stroke"/>` : '';
  const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="The wallet's value, hour by hour">${level}${lines.map((r) => `<polyline class="value" points="${r.join(' ')}" vector-effect="non-scaling-stroke"/>`).join('')}<line class="cursor" x1="-10" x2="-10" y1="0" y2="${H}" vector-effect="non-scaling-stroke"/></svg>`;
  return { svg, top: hi, bottom: lo, from: t0, to: t1, points };
}

/** The point of the series nearest to a fraction of the chart's width, for the reading under the pointer. */
export function pointAt(points, fraction) {
  if (!points?.length) return null;
  const t = points[0].t + (points.at(-1).t - points[0].t) * Math.min(1, Math.max(0, fraction));
  return points.reduce((best, p) => (Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best));
}

const figure = (label, value, mark = '') => `<div class="stat"><small>${e(label)}</small><b class="${mark}">${value}</b></div>`;
const periodRow = (label, date, p) => {
  const mark = standing(p), verdict = p.verdict ?? (mark === 'unknown' ? DASH : `${mark} so far`);
  return `<tr><td>${e(label)}<br><small>${e(date)}</small></td><td>${pct(p.return)}</td><td>${pct(p.benchmark)}</td><td class="${mark}">${e(verdict)}</td></tr>`;
};

/** The head of the page: whose desk it is. */
export function headHtml(teamId, team, simulated) {
  const status = team?.status ?? DASH;
  return `<h2>DESK · ${e(island(teamFact(teamId)?.island)?.name ?? teamId)}</h2>
    <p class="sub">${e(team?.name ?? teamFact(teamId)?.name ?? teamId)} · <span class="tag ${status === 'paused' ? 'paused' : ''}">${e(status)}</span>${simulated ? ' <span class="tag sim">simulated</span>' : ''}</p>`;
}

/**
 * The Patron's figures: what the judge says of the team's wallet, the day and the week against the benchmark (the
 * judge's verdicts, as the state carries them), the hourly chart, the positions, the last sends.
 * `judge` is { data, problem }: the judge's file, or the sentence that says why there is none.
 */
export function patronHtml(teamId, team, judge, now) {
  if (judge.problem) return `<p class="notice">${e(judge.problem)}</p>`;
  const j = judge.data?.teams?.[teamId];
  if (j === null || typeof j !== 'object') return `<p class="notice">The judge says nothing of ${e(team?.name ?? teamId)} yet.</p>`;
  const written = Date.parse(judge.data.updatedAt), stale = Number.isFinite(written) && now - written > STALE_AFTER;
  const since = sinceFunded(j.value, j.funded), benchmark = j.benchmark?.name ?? teamFact(teamId)?.benchmark ?? DASH;
  const paused = j.paused === true ? 'paused' : j.paused === false ? 'not paused' : DASH;
  const day = team?.day ?? {}, week = team?.week ?? {};
  const out = [`<p class="quiet">valued ${e(when(j.valuedAt))} · written ${e(when(judge.data.updatedAt))}${stale ? ` · <span class="behind">nothing new from the judge for ${Math.floor((now - written) / HOUR)} hours</span>` : ''}</p>`,
    `<div class="stats">${figure('value', usd(j.value))}${figure('funded', usd(j.funded))}${figure('since funded', pct(since), since > 0 ? 'ahead' : since < 0 ? 'behind' : '')}</div>`,
    `<table class="figures"><tr><th></th><th>team</th><th>${e(benchmark)}</th><th>verdict</th></tr>${periodRow('day so far', day.date ?? DASH, day)}${periodRow('week', week.start ? `from ${week.start}` : DASH, week)}</table>`,
    `<dl><dt>signer</dt><dd class="${j.paused === true ? 'behind' : ''}">${paused}</dd><dt>wallet</dt><dd class="mono">${typeof j.address === 'string' ? e(j.address) : DASH}</dd></dl>`];
  const problems = list(j.problems).filter((p) => typeof p === 'string' && p.trim());
  if (problems.length) out.push(`<ul class="problems">${problems.map((p) => `<li>${e(p)}</li>`).join('')}</ul>`);

  const chart = seriesChart(j.series, j.funded);
  out.push('<h4>The last 14 days</h4>', chart ? `<figure class="chart" data-chart>
      <div class="plot"><div class="axis"><span>${usd(chart.top)}</span><span>${usd(chart.bottom)}</span></div>${chart.svg}<span></span><div class="dates"><span>${e(when(chart.from))}</span><span>${e(when(chart.to))}</span></div></div>
      <figcaption><span class="key value"></span> value, hourly${isNumber(j.funded) ? ` <span class="key funded"></span> funded ${usd(j.funded)}` : ''}<br><span data-reading class="quiet">Point at the line to read an hour.</span></figcaption>
    </figure>` : '<p class="quiet">No hour has been valued yet.</p>');

  const positions = list(j.positions).filter((p) => p && typeof p === 'object')
    .sort((a, b) => String(a.chain).localeCompare(String(b.chain)) || String(a.protocol).localeCompare(String(b.protocol)) || (b.usd ?? -Infinity) - (a.usd ?? -Infinity));
  // A position the judge could not value itself is valued by Zerion's API, and says so.
  const byZerion = positions.filter((p) => p.source === 'zerion').length;
  out.push('<h4>Positions</h4>', byZerion ? `<p class="quiet">${byZerion} of them valued by Zerion, not read from the chain by the judge.</p>` : '', positions.length ? `<table class="figures positions"><tr><th>chain · protocol</th><th>what</th><th>amount</th><th>dollars</th></tr>${positions.map((p, k) => {
    const where = `${p.chain ?? DASH} · ${p.protocol ?? DASH}`, same = k > 0 && `${positions[k - 1].chain ?? DASH} · ${positions[k - 1].protocol ?? DASH}` === where;
    return `<tr><td class="${same ? 'quiet' : ''}">${same ? '〃' : e(where)}</td><td>${e(p.what ?? DASH)}${p.source === 'zerion' ? ' <span class="tag">valued by Zerion</span>' : ''}</td><td>${amount(p.amount)}</td><td>${usd(p.usd)}</td></tr>`;
  }).join('')}</table>` : '<p class="quiet">The judge found no position.</p>');

  const sends = list(j.sends).filter((s) => s && typeof s === 'object');
  out.push('<h4>The last sends</h4>', sends.length ? `<ul class="sends">${sends.map((s) => {
    const url = txUrl(s.chain, s.hash), hash = isHash(s.hash) ? (url ? `<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${e(short(s.hash))}</a>` : e(short(s.hash))) : DASH;
    const to = typeof s.label === 'string' && s.label.trim() ? e(s.label) : `<span class="mono" title="${e(s.to)}">${e(short(s.to))}</span>`;
    const result = s.ok === true ? '<span class="ahead">ok</span>' : s.ok === false ? `<span class="behind">refused${typeof s.reason === 'string' && s.reason ? `: ${e(s.reason)}` : ''}</span>` : DASH;
    return `<li><small>${e(when(s.time))} · ${e(s.chain ?? DASH)}</small><br>to ${to} · ${result} · ${hash}</li>`;
  }).join('')}</ul>` : '<p class="quiet">The signer has sent nothing for this team.</p>');
  return out.join('');
}

/** What the team says of its own book: its view in the state, with its date. */
export function viewHtml(team) {
  const v = team?.view;
  if (!v) return '<p class="quiet">The team has written no desk/view.json yet, or one the launcher could not read.</p>';
  return `<p class="quiet">written ${e(when(v.updatedAt))}; the team's own words, not checked by the judge</p>
    <p class="said">${e(v.summary) || DASH}</p>
    ${v.positions.length ? `<table class="figures positions"><tr><th>chain · protocol</th><th>what</th><th>note</th></tr>${v.positions.map((p) => `<tr><td>${e(p.chain)} · ${e(p.protocol)}</td><td>${e(p.what)}</td><td>${e(p.note)}</td></tr>`).join('')}</table>` : '<p class="quiet">It names no position.</p>'}
    ${v.watching.length ? `<h4>Watching</h4><ul>${v.watching.map((w) => `<li>${e(w)}</li>`).join('')}</ul>` : ''}`;
}

/** What the team's day has spent of its allowance, and why it is not woken, if the launcher says so. */
export function allowanceHtml(team) {
  const a = team?.allowance, spent = isNumber(a?.spentUsd) ? a.spentUsd : null, cap = isNumber(a?.capUsd) ? a.capUsd : null;
  const share = spent !== null && cap ? Math.min(1, spent / cap) : null;
  return `<p>${usd(spent)} spent of ${usd(cap)}${a?.day ? ` on ${e(a.day)}` : ''}</p>
    ${share !== null ? `<div class="meter"><span style="width:${(share * 100).toFixed(1)}%"></span></div>` : ''}
    ${team?.note ? `<p class="quiet">${e(team.note)}</p>` : ''}`;
}
