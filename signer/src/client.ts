/**
 * What a team's program uses to have a step signed and sent: the `send` of its `runPlan(send, plan, until)`. The team
 * holds a token, never a key. This file imports nothing, so it can be copied as it is into a team's repository.
 */
type Hex = `0x${string}`;

/** One step of a plan: the chain by id or by the signer's name for it, the contract, the call data, the value in wei. */
export interface SignerStep { chain: number | string; to: Hex; data?: Hex | undefined; value?: bigint | undefined }

/** The signer said no: against the rules, or not checkable. Nothing was signed, and trying again changes nothing. */
export class SignerRefused extends Error {
  constructor(readonly reason: string) {
    super(`the signer refused: ${reason}`);
    this.name = 'SignerRefused';
  }
}

/** Allowed, and yet not done. With a `hash` the transaction did leave: it reverted, or was not seen mined in time. */
export class SignerFailed extends Error {
  constructor(message: string, readonly hash?: Hex) {
    super(message);
    this.name = 'SignerFailed';
  }
}

export interface SignerOptions {
  /** Where the signer listens, for example http://127.0.0.1:9470. */
  url: string;
  team: string;
  token: string;
  /** The signer answers once the transaction is mined; this is how long to wait for that. */
  timeoutMs?: number;
}

/** Returns the `send` of a plan: resolves with the hash of a transaction mined with success, and throws otherwise. */
export function signerSend(o: SignerOptions): (step: SignerStep) => Promise<Hex> {
  const endpoint = `${o.url.replace(/\/+$/, '')}/v1/${encodeURIComponent(o.team)}/send`;
  return async (step) => {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${o.token}` },
      // A bigint has no JSON form: the value travels as a decimal string.
      body: JSON.stringify({ chain: step.chain, to: step.to, data: step.data ?? '0x', value: (step.value ?? 0n).toString() }),
      signal: AbortSignal.timeout(o.timeoutMs ?? 300_000),
    });
    let answer: { hash?: unknown; refused?: unknown; error?: unknown } = {};
    try {
      answer = (await response.json()) as typeof answer;
    } catch {
      // Not JSON: the status below says what there is to say.
    }
    const hash = typeof answer.hash === 'string' && answer.hash.startsWith('0x') ? (answer.hash as Hex) : undefined;
    if (response.status === 200 && hash) return hash;
    if (response.status === 403 && typeof answer.refused === 'string') throw new SignerRefused(answer.refused);
    throw new SignerFailed(`the signer answered ${response.status}: ${typeof answer.error === 'string' ? answer.error : 'no detail'}`, hash);
  };
}
