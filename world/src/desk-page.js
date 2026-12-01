// The desk page over the map: opened on a team (from the building where its programs run, from its island's panel,
// or by #desk=<team id> in the address), refreshed at every poll, closed with Escape or its button. What it says is
// desk.js; this file puts it on the screen, keeps the address in step, and reads the chart under the pointer.

import { teamFact } from './geo.js';
import { usd } from './format.js';
import { headHtml, patronHtml, viewHtml, allowanceHtml, seriesChart, pointAt, when } from './desk.js';

export class DeskPage {
  /** `root` is the page's <div>; `showRecaps(teamId)` opens the team's recaps in its island's panel. */
  constructor(root, { showRecaps }) {
    this.root = root; this.body = root.querySelector('#desk-body'); this.teamId = null; this.cache = {}; this.points = null; this.last = null;
    root.querySelector('#desk-close').addEventListener('click', () => this.close());
    // A click on the sea around the page closes it, as a click on the sea closes the panel.
    root.addEventListener('click', (ev) => { if (ev.target === root) this.close(); });
    this.body.addEventListener('click', (ev) => {
      if (!ev.target.closest('button[data-act="recaps"]')) return;
      const teamId = this.teamId;
      this.close(); showRecaps(teamId);
    });
    this.body.addEventListener('pointermove', (ev) => this.read(ev));
    this.body.addEventListener('pointerleave', () => this.read(null));
  }

  get isOpen() { return this.teamId !== null; }

  open(teamId) {
    if (!teamFact(teamId)) return;
    this.teamId = teamId; this.cache = {};
    this.body.innerHTML = `<div data-live="head"></div>
      <section><h3>The Patron's figures</h3><p class="quiet">What the judge reads from the chain, with the owner's code.</p><div data-live="patron"></div></section>
      <section><h3>What the team says</h3><div data-live="view"></div></section>
      <section><h3>Allowance today</h3><div data-live="allowance"></div></section>
      <section><h3>Recaps</h3><p>The team's recaps are in its island's panel. <button data-act="recaps">Read the recaps</button></p></section>`;
    this.root.hidden = false;
    this.body.scrollTop = 0;
    history.replaceState(null, '', `${location.pathname}${location.search}#desk=${encodeURIComponent(teamId)}`);
    if (this.last) this.update(...this.last);
    this.root.querySelector('#desk-close').focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    this.teamId = null; this.root.hidden = true;
    history.replaceState(null, '', `${location.pathname}${location.search}`);
  }

  live(name, html) {
    if (this.cache[name] === html) return;
    this.cache[name] = html;
    this.body.querySelector(`[data-live="${name}"]`).innerHTML = html;
  }

  /** Show what the land and the judge say now. `state` may be null; `judge` is { data, problem }; `now` the real time. */
  update(state, judge, now) {
    this.last = [state, judge, now];
    if (!this.isOpen) return;
    const team = state?.teams?.[this.teamId] ?? null;
    this.live('head', headHtml(this.teamId, team, state?.simulated));
    this.live('patron', patronHtml(this.teamId, team, judge, now));
    this.live('view', viewHtml(team));
    this.live('allowance', allowanceHtml(team));
    const judged = judge.data?.teams?.[this.teamId];
    this.points = seriesChart(judged?.series, judged?.funded)?.points ?? null;
  }

  /** The hour under the pointer on the chart: its time and value, and a line at it. */
  read(ev) {
    const chart = this.body.querySelector('[data-chart]'), svg = chart?.querySelector('svg');
    if (!svg || !this.points) return;
    const rect = svg.getBoundingClientRect(), inside = ev && ev.clientX >= rect.left && ev.clientX <= rect.right && ev.clientY >= rect.top - 8 && ev.clientY <= rect.bottom + 8;
    const p = inside ? pointAt(this.points, (ev.clientX - rect.left) / rect.width) : null, first = this.points[0].t, span = this.points.at(-1).t - first;
    const x = p ? (span > 0 ? ((p.t - first) / span) * 1000 : 500) : -10;
    for (const end of ['x1', 'x2']) svg.querySelector('.cursor').setAttribute(end, String(x));
    chart.querySelector('[data-reading]').textContent = p ? `${when(p.t)}: ${usd(p.value)}` : 'Point at the line to read an hour.';
  }
}
