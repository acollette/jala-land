// The side panel: what an island holds when the Patron clicks it. A team island shows its figures, the way to its desk
// page, its purse, its agents and its recaps; Patron's Wharf the petitions, the contracts proposed to the signer, the
// decrees, pause and resume, a call to work, the summons; the Tavern the conversation and a box to speak; a touristic
// island who is visiting. Every button posts an order and shows that it was recorded; what the panel shows of the
// land changes only when the state does. A contract's answer is the one exception: it goes to the signer at once, and
// the book is asked again.

import { island, facts } from './geo.js';
import { dayTimeLabel } from './clock.js';
import { pct, usd, DASH, agentLabel, speakerLabel, placeText, standing, escapeHtml as e, sessionLine } from './format.js';
import { proposalsHtml, contractKey } from './proposals.js';
import { purseHtml } from './purse.js';

export class Panel {
  /**
   * `root` is the <aside>; `post(order)` sends an order and resolves to the server's answer; `onOrder` hears what
   * became of it; `openDesk(teamId)` opens a team's desk page; `books.load()` resolves to the teams' books (/api/book)
   * and `books.answer(verb, contract)` to the server's answer to accepting or refusing a contract.
   */
  constructor(root, { post, onOrder, openDesk, books }) {
    this.root = root; this.body = root.querySelector('#panel-body'); this.post = post; this.onOrder = onOrder; this.openDesk = openDesk; this.books = books;
    this.islandId = null; this.cache = {}; this.orders = []; this.state = null; this.scene = null; this.judge = null;
    this.book = null; this.answering = new Set(); this.bookProblem = null;
    root.querySelector('#panel-close').addEventListener('click', () => this.close());
    this.body.addEventListener('click', (ev) => this.click(ev));
    this.body.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && ev.target.matches('input[data-say]')) { ev.preventDefault(); this.act('say'); }
    });
  }

  /** Open an island's panel, at its top or at one of its parts (`at`: the name of a data-live part). */
  open(islandId, at = null) {
    if (!island(islandId)) return;
    this.islandId = islandId; this.cache = {};
    this.root.hidden = false;
    this.body.innerHTML = this.skeleton();
    this.body.scrollTop = 0;
    if (this.state) this.update(this.state, this.scene, this.judge);
    if (island(islandId).kind === 'patron') this.loadBook();
    if (at) this.body.querySelector(`[data-live="${at}"]`)?.parentElement.scrollIntoView();
  }
  close() { this.islandId = null; this.root.hidden = true; }
  get isOpen() { return this.islandId !== null; }

  when(time) { return time ? dayTimeLabel(Date.parse(time), this.state.clock.timezone) : DASH; }

  // The parts that hold what the Patron types are built once, when the panel opens; the parts marked data-live are
  // rewritten when the state changes, and only then.
  skeleton() {
    const i = island(this.islandId), head = `<h2>${e(i.name)}</h2><div data-live="head"></div>`;
    const orders = '<section><h3>Orders given</h3><div data-live="orders"></div></section>';
    const team = facts.teams.find((t) => t.island === i.id);
    if (i.kind === 'team') return `${head}<section><h3>Figures</h3><div data-live="figures"></div>${team ? `<button data-act="desk" data-team="${e(team.id)}">Desk: performance and positions</button>` : ''}</section><section><h3>Purse</h3><div data-live="purse"></div></section><section><h3>Agents</h3><div data-live="agents"></div></section><section><h3>Decrees received</h3><div data-live="decrees"></div></section><section><h3>Recaps</h3><div data-live="recaps"></div></section>`;
    if (i.kind === 'patron') {
      const teams = Object.entries(this.state?.teams ?? {});
      return `${head}
        <section><h3>Petitions</h3><div data-live="petitions"></div></section>
        <section><h3>Proposals</h3><p class="quiet">Contracts the teams proposed to the signer.</p><div data-live="proposals"></div></section>
        <section><h3>The teams</h3>${teams.map(([id, t]) => `
          <div class="box"><div data-live="team-${e(id)}"></div>
            <textarea data-decree="${e(id)}" rows="2" maxlength="600" placeholder="A decree to ${e(t.name)}: it reads it at its next session"></textarea>
            <button data-act="decree" data-team="${e(id)}">Issue decree</button>
            <div data-live="decrees-${e(id)}"></div>
            <div class="row"><input type="text" data-call="${e(id)}" maxlength="600" placeholder="Words for the call (optional)"><button data-act="call" data-team="${e(id)}">Call to work</button></div>
            <div data-live="call-${e(id)}"></div>
          </div>`).join('')}
        </section>
        <section><h3>The tavern</h3>
          <div class="row">${teams.map(([id, t]) => `<label><input type="checkbox" data-summon="${e(id)}" checked> ${e(t.name)}</label>`).join('')}</div>
          <input type="text" data-topic maxlength="140" placeholder="Topic (optional)">
          <div class="row"><button data-act="summon">Summon to the tavern</button><button data-act="dismiss">Send everyone home</button></div>
          <div data-live="summons"></div>
        </section>${orders}`;
    }
    if (i.kind === 'tavern') {
      return `${head}
        <section><h3>At the table</h3><div data-live="table"></div></section>
        <section><h3>The conversation</h3><div class="talk" data-live="talk"></div>
          <div class="row"><input type="text" data-say maxlength="400" placeholder="Say something at the table"><button data-act="say">Say</button></div>
        </section>
        <section><div class="row"><button data-act="summon-all">Summon everyone</button><button data-act="dismiss">Send everyone home</button></div></section>${orders}`;
    }
    return `${head}<section><h3>Visiting</h3><div data-live="visitors"></div></section><section><h3>Postcards</h3><div data-live="postcards"></div></section>`;
  }

  live(name, html) {
    if (this.cache[name] === html) return false;
    const el = this.body.querySelector(`[data-live="${name}"]`);
    if (!el) return false;
    this.cache[name] = html; el.innerHTML = html;
    return true;
  }

  /** Show the state, and the judge's file (or null). Called at every poll and whenever an order is recorded. */
  update(state, scene, judge) {
    this.state = state; this.scene = scene; this.judge = judge;
    if (!this.isOpen) return;
    const i = island(this.islandId), team = Object.entries(state.teams).find(([, t]) => t.island === i.id);
    const sim = state.simulated ? ' <span class="tag sim">simulated</span>' : '';
    if (i.kind === 'team' && team) this.team(team[0], team[1], sim);
    else if (i.kind === 'patron') this.patron(sim);
    else if (i.kind === 'tavern') this.tavern(sim);
    else this.touristic(i, sim);
    this.live('orders', this.ordersHtml());
  }

  ordersHtml() {
    if (!this.orders.length) return '<p class="quiet">None yet.</p>';
    const done = this.state?.orders?.lastCarriedOut ?? '';
    return this.orders.slice(-8).reverse().map((o) => {
      const status = o.failed ? `<span class="behind">not recorded: ${e(o.failed)}</span>` : done && o.id <= done ? '<span class="ahead">carried out</span>' : '<span class="waiting">recorded, waiting to be carried out</span>';
      return `<p class="order">${e(o.summary)}<br><small>${e(o.clock)} · ${status}</small></p>`;
    }).join('');
  }

  team(id, team, sim) {
    const s = this.state, agents = Object.entries(s.agents).filter(([, a]) => a.team === id);
    this.live('head', `<p class="sub">${e(team.name)} · <span class="tag ${team.status === 'paused' ? 'paused' : ''}">${e(team.status)}</span>${sim}</p>`);
    const row = (label, p, date) => {
      const mark = standing(p), verdict = p.verdict ?? (mark === 'unknown' ? DASH : `${mark} so far`);
      return `<tr><td>${label}<br><small>${e(date)}</small></td><td>${pct(p.return)}</td><td>${pct(p.benchmark)}</td><td class="${mark}">${e(verdict)}</td></tr>`;
    };
    const running = team.programs.running, judged = this.judge?.teams?.[id];
    this.live('figures', `<table class="figures"><tr><th></th><th>team</th><th>benchmark</th><th>verdict</th></tr>
      ${row('day', team.day, team.day.date)}${row('week', team.week, `from ${team.week.start}`)}</table>
      <dl><dt>value</dt><dd>${usd(judged?.value ?? null)}</dd>
      <dt>wallet</dt><dd class="mono">${typeof judged?.address === 'string' ? e(judged.address) : DASH}</dd>
      <dt>programs</dt><dd>${running === true ? 'running' : running === false ? 'stopped' : DASH}</dd>
      <dt>repository</dt><dd class="mono">${e(team.repository)}</dd></dl>`);
    this.live('agents', agents.map(([aid, a]) => {
      const session = this.scene.sessionOf(a);
      const doing = session ? `<div class="doing">session live${sessionLine(session, 90) ? `: ${e(sessionLine(session, 90))}` : ''}</div>`
        : a.session == null ? '<div class="quiet">no session yet</div>'
          : this.scene.activityKnown ? '<div class="quiet">no live session: resting</div>' : '<div class="quiet">the launcher has not run yet: activity unknown</div>';
      const arrives = a.where.kind === 'travelling' ? `, arriving ${e(this.when(a.where.arrivesAt))}` : '';
      return `<div class="agent"><b>${e(agentLabel(a))}</b> <small>${e(a.role.replace('-', ' '))}</small><div>${e(placeText(a.where, s.agents))}${arrives}</div>${doing}</div>`;
    }).join(''));
    const decrees = s.decrees.filter((d) => d.team === id).slice(-4).reverse();
    this.live('decrees', decrees.length ? decrees.map((d) => this.decree(d)).join('') : '<p class="quiet">None.</p>');
    this.live('purse', purseHtml(team.purse ?? null, (time) => this.when(time)));
    const recaps = [...team.recaps].reverse();
    this.live('recaps', recaps.length ? recaps.map((r) => `<article class="recap"><h4>${e(r.day)}${r.simulated ? ' <span class="tag sim">simulated</span>' : ''}</h4>
      <p><b>Did</b> ${e(r.did)}</p><p><b>Discussed</b> ${e(r.discussed)}</p><p><b>Plan</b> ${e(r.plan)}</p></article>`).join('') : '<p class="quiet">No recap yet: the first comes at the close of the day.</p>');
  }

  decree(d) {
    return `<p class="decree">“${e(d.text)}”<br><small>${e(this.when(d.time))} · ${d.readAt ? `read ${e(this.when(d.readAt))}` : 'not read yet'}</small></p>`;
  }

  pending(match) { const done = this.state?.orders?.lastCarriedOut ?? ''; return this.orders.some((o) => !o.failed && !(done && o.id <= done) && match(o.order)); }

  patron(sim) {
    const s = this.state;
    this.live('head', `<p class="sub">${e(island(this.islandId).sub)}${sim}</p>`);
    const order = { waiting: 0, granted: 1, refused: 2 }, petitions = [...s.petitions].sort((a, b) => order[a.state] - order[b.state] || Date.parse(b.time) - Date.parse(a.time));
    this.live('petitions', petitions.length ? petitions.map((p) => {
      const team = s.teams[p.team], asked = this.pending((o) => o.kind === 'petition.answer' && o.petition === p.id);
      const delay = p.kind === 'contract' && p.usableAt ? `<br><small>${p.state === 'waiting' ? `usable from ${e(this.when(p.usableAt))} unless refused` : ''}</small>` : '';
      const tail = p.state !== 'waiting' ? `<span class="tag ${p.state === 'granted' ? 'ahead' : 'behind'}">${e(p.state)}${p.by === 'delay' ? ' by delay' : ''}</span>`
        : asked ? '<span class="waiting">order recorded…</span>'
          : `<button data-act="grant" data-petition="${e(p.id)}">Grant</button><button data-act="refuse" data-petition="${e(p.id)}">Refuse</button>`;
      return `<div class="petition ${e(p.state)}"><small>${e(team?.name ?? p.team)} · ${e(p.kind)} · ${e(this.when(p.time))}${p.simulated ? ' · simulated' : ''}</small><p>${e(p.text)}${delay}</p><div class="row">${tail}</div></div>`;
    }).join('') : '<p class="quiet">No petition.</p>');
    for (const [id, team] of Object.entries(s.teams)) {
      const paused = team.status === 'paused', asked = this.pending((o) => (o.kind === 'team.pause' || o.kind === 'team.resume') && o.team === id);
      this.live(`team-${id}`, `<div class="row between"><b>${e(team.name)}</b><span><span class="tag ${paused ? 'paused' : ''}">${e(team.status)}</span>
        ${asked ? '<span class="waiting">order recorded…</span>' : `<button data-act="${paused ? 'resume' : 'pause'}" data-team="${e(id)}">${paused ? 'Resume' : 'Pause'}</button>`}</span></div>`);
      const decrees = s.decrees.filter((d) => d.team === id).slice(-2).reverse();
      this.live(`decrees-${id}`, decrees.map((d) => this.decree(d)).join(''));
      this.live(`call-${id}`, this.pending((o) => o.kind === 'team.call' && o.team === id) ? '<span class="waiting">call recorded…</span>' : '');
    }
    this.showBook();
    const sm = s.tavern.summons;
    this.live('summons', sm ? `<p>Summoned ${e(this.when(sm.time))}: ${e(sm.teams.map((t) => s.teams[t]?.name ?? t).join(' and '))}${sm.topic ? `, on “${e(sm.topic)}”` : ''}.</p>` : '<p class="quiet">No summons in force.</p>');
  }

  tavern(sim) {
    const s = this.state, t = s.tavern;
    this.live('head', `<p class="sub">${e(island(this.islandId).sub)}${sim}</p>`);
    const coming = Object.entries(s.agents).filter(([, a]) => a.where.kind === 'travelling' && a.where.to.island === this.islandId);
    this.live('table', `${t.table.length ? `<p>${t.table.map((who) => `<span class="tag">${e(speakerLabel(who, s.agents, facts.patron))}</span>`).join(' ')}</p>` : '<p class="quiet">Nobody sits at the table.</p>'}
      ${coming.length ? `<p class="quiet">On their way: ${e(coming.map(([, a]) => agentLabel(a)).join(', '))}.</p>` : ''}
      ${t.topic ? `<p><b>Topic</b> ${e(t.topic)}</p>` : ''}${t.summons ? '<p class="quiet">By the Patron\'s summons.</p>' : ''}`);
    const box = this.body.querySelector('[data-live="talk"]'), atEnd = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    const changed = this.live('talk', t.conversation.length ? t.conversation.map((l) => `<p class="line ${l.who === facts.patron.id ? 'patron' : ''}"><b>${e(speakerLabel(l.who, s.agents, facts.patron))}</b> <small>${e(this.when(l.time))}${l.simulated ? ' · simulated' : ''}</small><br>${e(l.text)}</p>`).join('') : '<p class="quiet">Nothing said yet.</p>');
    if (changed && atEnd && box) box.scrollTop = box.scrollHeight;
  }

  touristic(i, sim) {
    const s = this.state;
    this.live('head', `<p class="sub">${e(i.sub)}${sim}</p>`);
    const here = Object.values(s.agents).filter((a) => a.where.kind === 'at' && a.where.island === i.id);
    const coming = Object.values(s.agents).filter((a) => a.where.kind === 'travelling' && a.where.to.island === i.id);
    this.live('visitors', `${here.length ? here.map((a) => `<p><span class="tag">${e(agentLabel(a))}</span> ${e(s.teams[a.team]?.name ?? '')}</p>`).join('') : '<p class="quiet">Nobody is visiting.</p>'}
      ${coming.length ? `<p class="quiet">On their way: ${e(coming.map((a) => `${agentLabel(a)} (arriving ${this.when(a.where.arrivesAt)})`).join(', '))}.</p>` : ''}`);
    const cards = (s.postcards ?? []).filter((p) => p.island === i.id).slice(-5).reverse();
    this.live('postcards', cards.length ? cards.map((p) => `<p class="decree">“${e(p.text)}”<br><small>${e(speakerLabel(p.agent, s.agents, facts.patron))} · ${e(this.when(p.time))}${p.simulated ? ' · simulated' : ''}</small></p>`).join('') : '<p class="quiet">None yet.</p>');
  }

  showBook() {
    if (this.isOpen && island(this.islandId).kind === 'patron') this.live('proposals', proposalsHtml(this.book, { answering: this.answering, problem: this.bookProblem }));
  }

  async loadBook() {
    try { this.book = await this.books.load(); } catch { this.book = { problem: 'the server did not answer' }; }
    this.showBook();
  }

  /** Accept or refuse a team's contract at the signer, then ask for the book again. */
  async answerContract(verb, { team, chain, address }) {
    const contract = { team, chain, address }, key = contractKey(contract);
    if (this.answering.has(key)) return;
    this.answering.add(key); this.bookProblem = null; this.showBook();
    try {
      const answer = await this.books.answer(verb, contract);
      if (!answer.ok) this.bookProblem = `Not done: ${(answer.problems ?? [answer.error ?? 'refused']).join('; ')}`;
    } catch { this.bookProblem = 'Not done: the server did not answer'; }
    this.answering.delete(key);
    await this.loadBook();
  }

  click(ev) {
    const button = ev.target.closest('button[data-act]');
    if (button?.dataset.act === 'desk') this.openDesk(button.dataset.team);
    else if (button?.dataset.act.startsWith('contract-')) this.answerContract(button.dataset.act.slice('contract-'.length), button.dataset);
    else if (button) this.act(button.dataset.act, button.dataset);
  }

  act(act, data = {}) {
    const q = (sel) => this.body.querySelector(sel), teams = this.state.teams, named = (ids) => ids.map((id) => teams[id].name).join(' and ');
    // Each button is an order, a sentence that says it, and the box to empty once it is recorded.
    let order = null, says = null, clear = null;
    if (act === 'grant' || act === 'refuse') { order = { kind: 'petition.answer', petition: data.petition, answer: act }; says = `${act === 'grant' ? 'Grant' : 'Refuse'} petition ${data.petition}`; }
    else if (act === 'pause' || act === 'resume') { order = { kind: `team.${act}`, team: data.team }; says = `${act === 'pause' ? 'Pause' : 'Resume'} ${teams[data.team].name}`; }
    else if (act === 'decree') {
      clear = q(`textarea[data-decree="${data.team}"]`);
      order = { kind: 'decree', team: data.team, text: clear.value.trim() }; says = `Decree to ${teams[data.team].name}`;
    } else if (act === 'call') {
      clear = q(`input[data-call="${data.team}"]`);
      const text = clear.value.trim();
      order = { kind: 'team.call', team: data.team, ...(text ? { text } : {}) }; says = `Call ${teams[data.team].name} to work${text ? `: ${text}` : ''}`;
    } else if (act === 'summon' || act === 'summon-all') {
      const picked = Object.keys(teams).filter((id) => act === 'summon-all' || q(`input[data-summon="${id}"]`).checked), topic = q('input[data-topic]')?.value.trim();
      if (!picked.length) return;
      order = { kind: 'tavern.summon', teams: picked, ...(topic ? { topic } : {}) }; says = `Summon ${named(picked)} to the tavern${topic ? `: ${topic}` : ''}`; clear = q('input[data-topic]');
    } else if (act === 'dismiss') { order = { kind: 'tavern.dismiss' }; says = 'Send everyone home'; }
    else if (act === 'say') { clear = q('input[data-say]'); order = { kind: 'tavern.say', text: clear.value.trim() }; says = 'Speak at the tavern'; }
    if (!order) return;
    if ('text' in order && !order.text) { clear.focus(); return; }
    this.give(order, says, clear);
  }

  /** Post an order, and keep what the server answered so that the panel can say what became of it. */
  async give(order, says, clear) {
    const entry = { order, summary: says, clock: new Date().toLocaleTimeString('en-GB') };
    try {
      const answer = await this.post(order);
      if (answer.recorded) { entry.id = answer.order.id; if (clear) clear.value = ''; } else entry.failed = (answer.problems ?? ['refused']).join('; ');
    } catch { entry.failed = 'the server did not answer'; }
    this.orders.push(entry);
    this.onOrder(entry);
    if (this.state) this.update(this.state, this.scene, this.judge);
  }
}
