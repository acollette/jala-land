// The map's client of the signer (signer/README.md, its routes), acting as the owner. Where the signer listens and the
// owner's token are read at each request from the owner's folder, where the signer and setup/signer.sh keep them: the
// port from signer/config.json (the one place that declares it), the token from signer/tokens/owner.token. The token
// goes to the signer on loopback and nowhere else: never into an answer to the browser, a log or an error.

import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_OWNER_DIR = path.join(os.homedir(), '.jala-land-owner');

/** Every call resolves to the signer's JSON answer, or throws an Error whose message may be shown to the owner. */
export function ownerSigner(ownerDir = DEFAULT_OWNER_DIR) {
  const own = (...parts) => path.join(ownerDir, 'signer', ...parts);
  async function call(method, route, body) {
    let port, token;
    try {
      port = JSON.parse(await readFile(own('config.json'), 'utf8')).port;
      token = (await readFile(own('tokens', 'owner.token'), 'utf8')).trim();
    } catch { port = null; }
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !token) throw new Error('the signer is not set up in the owner\'s folder');
    let answer;
    try {
      answer = await fetch(`http://127.0.0.1:${port}${route}`, {
        method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
      });
    } catch { throw new Error('the signer does not answer'); }
    const json = await answer.json().catch(() => ({})), why = json.refused ?? json.error;
    if (!answer.ok) throw new Error(`the signer said ${answer.status}${typeof why === 'string' ? `: ${why}` : ''}`);
    return json;
  }
  return {
    book: (team) => call('GET', `/v1/${encodeURIComponent(team)}/book`),
    accept: (contract) => call('POST', '/v1/owner/accept', contract),
    refuse: (contract) => call('POST', '/v1/owner/refuse', contract),
  };
}
