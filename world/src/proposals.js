// The contracts the teams proposed to the signer, as Patron's Wharf's panel shows them: those waiting for the Patron's word,
// with Accept and Refuse, and those already allowed. Pure: the book is the server's /api/book answer, and every text
// that came from the signer is escaped. The panel puts it on the screen and posts the answers.

import { facts } from './geo.js';
import { DASH, escapeHtml as e } from './format.js';
import { when, short, addressUrl } from './desk.js';

/** What names one contract of one team, for the buttons being answered. */
export const contractKey = ({ team, chain, address }) => `${team}:${chain}:${String(address).toLowerCase()}`;

/**
 * `book`: { teams } from /api/book, { problem }, or null while it is asked. `answering`: the keys of the contracts whose
 * answer is on its way. `problem`: what went wrong with the last answer, or null.
 */
export function proposalsHtml(book, { answering = new Set(), problem = null } = {}) {
  const said = problem ? `<p class="behind">${e(problem)}</p>` : '';
  if (!book) return `${said}<p class="quiet">Asking the signer…</p>`;
  if (!book.teams) return `${said}<p class="behind">The signer's book cannot be read: ${e(book.problem ?? 'the server gave no reason')}</p>`;
  return said + facts.teams.map((t) => teamHtml(t, book.teams[t.id], answering)).join('');
}

function link({ chain, address }) {
  const url = addressUrl(chain, address), text = `<span class="mono" title="${e(address)}">${e(short(address))}</span>`;
  return url ? `<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text;
}

function teamHtml(team, book, answering) {
  if (!Array.isArray(book?.entries)) return `<p><b>${e(team.name)}</b> <span class="behind">${e(book?.problem ?? 'no book')}</span></p>`;
  const waiting = book.entries.filter((c) => c.state === 'waiting'), allowed = book.entries.filter((c) => c.state === 'allowed');
  const cards = waiting.map((c) => {
    const data = `data-team="${e(team.id)}" data-chain="${e(c.chain)}" data-address="${e(c.address)}"`;
    const tail = answering.has(contractKey({ team: team.id, ...c })) ? '<span class="waiting">answering…</span>'
      : `<button data-act="contract-accept" ${data}>Accept</button><button data-act="contract-refuse" ${data}>Refuse</button>`;
    return `<div class="petition waiting"><small>${e(team.name)} · ${e(c.chain)} · ${link(c)}</small>
      <p><b>${e(c.label || DASH)}</b> ${e(c.reason)}<br><small>usable by itself from ${e(when(c.usableAt))} unless refused</small></p><div class="row">${tail}</div></div>`;
  }).join('') || `<p class="quiet">${e(team.name)}: no proposal waiting.</p>`;
  const list = allowed.length ? `<details><summary><small>${e(team.name)}: ${allowed.length} allowed contract${allowed.length > 1 ? 's' : ''}</small></summary>
    <ul>${allowed.map((c) => `<li>${e(c.label || DASH)} · ${e(c.chain)} · ${link(c)}</li>`).join('')}</ul></details>` : '';
  return cards + list;
}
