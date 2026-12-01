// What the land is doing, in a few sentences for the HUD. Said from the state alone. Pure.

import { zoned, sky, closeHours, clockLabel, WEEKDAY_NAMES } from './clock.js';
import { island } from './geo.js';
import { islandName, agentLabel } from './format.js';

// One is at the tavern, on an island.
const at = (id) => `${island(id)?.kind === 'tavern' ? 'at' : 'on'} ${islandName(id)}`;

/** The hour and the moment of the day: { label: "Mon 15:20", phase: "working day", light: { dark, warm } }. */
export function moment(state, landMs) {
  const z = zoned(landMs, state.clock.timezone), light = sky(z.hours, closeHours(state.clock));
  const phase = light.phase === 'day' ? (z.weekday >= 5 ? 'weekend' : 'working day') : light.phase === 'dusk' ? 'evening' : light.phase;
  return { z, label: clockLabel(z), phase, light };
}

/** One sentence on where a team is. */
function teamSentence(state, teamId, landMs) {
  const team = state.teams[teamId], agents = Object.values(state.agents).filter((a) => a.team === teamId);
  const name = team.name.replace(/^the /, 'The ');
  if (!agents.length) return `${name} has no agent yet.`;
  const tail = team.status === 'paused' ? ' (paused)' : '';
  const sailing = agents.filter((a) => a.where.kind === 'travelling'), islands = new Set(agents.map((a) => (a.where.kind === 'at' ? a.where.island : null)));
  if (sailing.length === agents.length && new Set(sailing.map((a) => a.where.to.island)).size === 1) return `${name} is on its way to ${islandName(sailing[0].where.to.island)}${tail}.`;
  if (!sailing.length && islands.size === 1) {
    const here = [...islands][0];
    if (here === team.island) {
      const { light } = moment(state, landMs);
      return `${name} ${light.phase === 'night' || light.phase === 'dusk' ? 'works the night' : 'is'} on ${islandName(here)}${tail}.`;
    }
    return `${name} is ${at(here)}${tail}.`;
  }
  const each = agents.map((a) => {
    const word = agentLabel(a).replace(/^.* /, 'the ');
    return a.where.kind === 'travelling' ? `${word} is on the way to ${islandName(a.where.to.island)}` : `${word} is ${at(a.where.island)}`;
  });
  return `${name}: ${each.join(', ')}${tail}.`;
}

/** The HUD's note: the day, then each team. */
export function story(state, landMs) {
  const m = moment(state, landMs);
  const lines = [`${WEEKDAY_NAMES[m.z.weekday]}, ${m.label.slice(4)} in ${state.clock.timezone.split('/').pop().replace('_', ' ')}. The day closes at ${state.clock.dayClosesAt}.`];
  for (const id of Object.keys(state.teams)) lines.push(teamSentence(state, id, landMs));
  const waiting = state.petitions.filter((p) => p.state === 'waiting').length;
  if (waiting) lines.push(`${waiting} petition${waiting > 1 ? 's wait' : ' waits'} for the Patron.`);
  return { ...m, lines };
}
