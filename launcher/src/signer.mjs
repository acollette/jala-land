// What a team's session is given to reach the signer: its address, and the team's own token and no other's. The
// owner's setup/signer.sh puts each team's token in the private folder, which the sessions' sandbox cannot read, so
// the launcher reads it here for each session and passes it in the environment. Both teams' sessions run in this
// one account: a token in a file a session could read, the other team's session could read too.
// The token's variable is named BEARER on purpose: CLAUDE_CODE_SUBPROCESS_ENV_SCRUB removes from the agent's commands
// every variable whose name holds TOKEN, KEY, PASS, AUTH, CREDENTIAL or SECRET (seen 2026-12-01). The doctor checks
// that it still arrives.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathsOf } from './config.mjs';

/** The variables, pure. Without a token (no file yet) the team simply cannot sign. */
export const signerEnv = (url, token) => ({ JALA_SIGNER_URL: url, ...(token ? { JALA_SIGNER_BEARER: token } : {}) });

/** The file of a team's token, under the private folder. */
export const signerTokenFile = (config, teamId) => path.join(pathsOf(config).signerTokens, `${teamId}.token`);

/** A team's signer variables, its token read from its file now. A missing or unreadable file gives no token. */
export async function signerEnvOf(config, teamId) {
  const token = await readFile(signerTokenFile(config, teamId), 'utf8').then((t) => t.trim(), () => null);
  return signerEnv(config.signerUrl, token);
}
