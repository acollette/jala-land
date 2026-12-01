// A team's purse as the map shows it (land/README.md, "state.json", `purse`): its coins in the panel, the buildings
// it bought standing on its island's plots, and the boat it sails. Pure: the facts come from geo.js, the purse from
// the state. A team with no purse (a land before the salary, the simulator's) shows "–" and owns nothing.

import { facts, island, thingAt } from './geo.js';
import { DASH, coins, escapeHtml as e } from './format.js';

const itemOf = (id) => facts.purse?.shop.find((i) => i.id === id) ?? null;
const boatImage = (boat) => `props/harborShip.${boat}`;

/** The sprite of the boat a team sails: the last it bought, or the one the facts give it. */
export const teamBoat = (team, purse = null) => boatImage(itemOf(purse?.boat)?.boat ?? team.boat);

/** Every image the shop may put on the map, to load before the first frame. */
export const shopImages = () => (facts.purse?.shop ?? []).flatMap((i) => (i.kind === 'build' ? [i.img] : i.kind === 'boat' ? [boatImage(i.boat)] : []));

/** What the teams built, as standing sprites ({ img, x, y, a, scale, key, on }): each on the plot of its island the shop gives it. */
export function boughtThings(state) {
  return Object.values(state?.teams ?? {}).flatMap((team) => {
    const i = island(team.island);
    return (team.purse?.builds ?? []).flatMap((id) => {
      const item = itemOf(id), plot = i?.plots?.[item?.plot];
      if (!plot) return [];
      const [x, y] = thingAt(i, { dx: plot[0], dy: plot[1] });
      return [{ img: item.img, x, y, a: item.a ?? 0.9, scale: item.scale, key: x + y, on: i }];
    });
  });
}

/** The purse in the team's panel: what it holds and how it came, the last pay, what it owns, its last purchases. */
export function purseHtml(purse, when) {
  if (!purse) return `<p class="quiet">No purse yet: the launcher has not counted the salary.</p>`;
  const name = (id) => e(itemOf(id)?.name ?? id), signed = (x) => `${x < 0 ? '−' : '+'}${coins(Math.abs(x))}`;
  const owned = [...purse.builds.map(name), ...(purse.boat ? [name(purse.boat)] : [])];
  const recent = [...purse.recent].reverse().map((r) => `<li>${e(when(r.time))} · ${name(r.item)} · ${r.coins < 0 ? `${coins(-r.coins)} back` : coins(r.coins)}${r.note ? `<br><small>${e(r.note)}</small>` : ''}</li>`);
  return `<dl><dt>coins</dt><dd>${coins(purse.coins)}</dd>
    <dt>earned</dt><dd>${coins(purse.earned)}</dd><dt>grown</dt><dd>${signed(purse.grown)}</dd><dt>spent</dt><dd>${coins(purse.spent)}</dd>
    <dt>last pay</dt><dd>${purse.lastPay ? `${coins(purse.lastPay.coins)} for the week of ${e(purse.lastPay.week)}` : DASH}</dd>
    ${purse.shortUsd > 0 ? `<dt>below its mark</dt><dd>$${purse.shortUsd.toFixed(2)} of excess to make up</dd>` : ''}
    <dt>owns</dt><dd>${owned.length ? owned.join(', ') : 'nothing yet'}</dd></dl>
    ${recent.length ? `<ul class="purchases">${recent.join('')}</ul>` : '<p class="quiet">Nothing bought yet.</p>'}`;
}
