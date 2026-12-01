// What `status` prints: for each team what it did today, what it spent and has left, and what is due next. Pure:
// the state, the ledger's lines and the wishes are given.

import { landDay } from '../../land/index.mjs';
import { usd } from './allowance.mjs';
import { readingOf, countedUsd, endedWell } from './ledger.mjs';
import { NO_WISH } from './desk-read.mjs';
import { teamNow, upcoming } from './schedule.mjs';
import { notebook } from './conversation.mjs';
import { wallClock } from './when.mjs';

export function statusLines({ facts, config, state, entries, wishes, now }) {
  const day = landDay(facts, now), ledger = readingOf(entries), hour = (ms) => wallClock(facts, ms).hour, { weekday, date } = wallClock(facts, now);
  const lines = [`${weekday} ${date} ${hour(now)} (${facts.clock.timezone}); the land's day is ${day}${state.simulated ? '; this land is a dry run' : ''}`];
  if (state.backoff && Date.parse(state.backoff.until) > now) lines.push(`every session is stopped until ${hour(Date.parse(state.backoff.until))}: ${state.backoff.reason}`);
  for (const t of facts.teams) {
    const team = state.teams[t.id], wish = wishes[t.id] ?? NO_WISH, today = entries.filter((e) => e.team === t.id && e.day === day), spent = ledger.spent(t.id, day);
    const plan = teamNow({ facts, config, state, now, day, wish, done: ledger.done, sentHome: notebook(state).sentHome, since: Date.parse(notebook(state).since) }, t.id);
    lines.push('', `${team.name} (${t.id}): ${team.status}; the day's verdict: ${team.day.verdict ?? '–'}; it asks for ${wish.model ?? '–'} at ${wish.effort ?? '–'}, tonight: ${wish.tonight}`);
    lines.push(`  today: ${today.length} session${today.length === 1 ? '' : 's'}, ${usd(spent)} counted, ${usd(Math.max(0, config.dailyCapUsd - spent))} left of ${usd(config.dailyCapUsd)}`);
    for (const e of today) lines.push(`    ${hour(Date.parse(e.time))}  ${e.agent}  ${e.kind}  ${e.model}/${e.effort}  ${e.costUsd === null ? `cost unknown, counted as ${usd(countedUsd(e))}` : usd(e.costUsd)}  ${endedWell(e) ? 'ended' : `did not end well (${e.stop ?? e.subtype ?? 'no result'})`}`);
    lines.push(`  now: ${plan.mode}${plan.due ? `; due: ${plan.due.kind} by ${plan.due.agent}` : ''}${team.note ? `; ${team.note}` : plan.waiting ? `; ${plan.waiting}` : ''}`);
  }
  const talk = notebook(state).talk, next = upcoming(facts, now)[0];
  if (talk) lines.push('', `a talk is on (${talk.kind}): turn ${Math.min(talk.turn + 1, talk.turns)} of ${talk.turns}, ${talk.phase}`);
  if (next) lines.push('', `next by the clock: ${next.what}, at ${hour(next.at)}`);
  return lines;
}
