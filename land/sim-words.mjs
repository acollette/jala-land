// What the simulator makes up: how a day's figures are drawn, and the recaps, table talk, petitions and postcards.
// Everything is keyed by a kind (a team's mission, an agent's role), never by a name: a team with a mission not
// listed here gets the first one's words.

/** How a day is invented for a mission: ranges for the benchmark's return and for the margin over or under it. */
export const DAYS = {
  // Holding what the wallet held: the benchmark moves with the market.
  liquidity: { benchmark: [-0.006, 0.006], ahead: [0.001, 0.0045], behind: [0.0002, 0.0035], justBehind: [0.0002, 0.0006], steady: false },
  // Plain Aave USDC: about 4.5 % a year, a little over a hundredth of a percent a day, and it never jumps.
  lending: { benchmark: [0.00011, 0.00014], ahead: [0.00003, 0.00008], behind: [0.000005, 0.00006], justBehind: [0.000005, 0.00002], steady: true },
};

// The first week is scripted so that every scene is seen: one mark per weekday, Monday first, one script per team in
// the order the facts list them (Monday as the draft drew it: the first team at the tavern, the second at work; both
// weeks positive). After it, the seed decides.
export const FIRST_WEEK = ['+-++++-', '-++-+-+'];

export const RECAPS = {
  liquidity: {
    did: ['Moved the range on the stable pair two ticks up and collected fees twice.', 'Rebalanced the volatile pool after the morning move; one hedge on Hyperliquid.', 'Kept the ranges; closed the thin pool where fees no longer paid the gas.', 'Widened the range before the data release and narrowed it after.'],
    discussed: ['Whether the fill model overstates flow at the 5 bps tier.', 'How much of the day came from fees and how much from the hedge.', 'A second pool on Base with deeper stable liquidity.', 'Gas spent on rebalancing against the fees it protects.'],
    plan: ['Refit the model on this week\'s swaps and try a slower rebalance.', 'Test the wider range on a tenth of the funds.', 'Keep the hedge smaller overnight.', 'Ask the Patron for the new router if the numbers hold.'],
  },
  lending: {
    did: ['Moved a third of the USDC from Aave to the better market at noon.', 'Stayed in Aave: no market paid enough over it for the risk.', 'Split the funds across two markets and watched utilisation hourly.', 'Withdrew from the market whose rate fell under Aave after a large deposit.'],
    discussed: ['Whether the extra yield survives the gas of moving twice a day.', 'How fast utilisation falls after a large deposit.', 'A cap per market so that one exit never costs a day.', 'Reading the rate curve ahead instead of the current rate.'],
    plan: ['Move only when the gap pays the gas within a day.', 'Model the rate after our own deposit before moving.', 'Keep a fifth in Aave as the floor.', 'Propose the new market to the Patron with its audit.'],
  },
};

export const LINES = {
  liquidity: {
    quant: ['Our fill model was off by a tick on the volatile pair; I am refitting it.', 'Fees per dollar were best in the first hour after the close of New York.', 'I would rather hold a wide range than chase every move with gas.', 'The 5 bps tier took more flow than the model said. Twice now.', 'If I could read your rate curves I could time our stable deposits better.'],
    'asset-manager': ['I closed the thin pool. It was costing more gas than it earned.', 'The hedge paid for the day, not the fees. That worries me a little.', 'We beat holding by a hair; I will take a hair every day.', 'I want one more pool, not five. Each one is a thing to watch.', 'What do you do with idle USDC between two positions?'],
  },
  lending: {
    quant: ['Utilisation fell a full point after our own deposit. We are large for that market.', 'Aave is a dull benchmark and a hard one. It never makes a mistake.', 'I now model the rate after we move, not before.', 'Half of our edge is knowing when not to move.', 'Your idle USDC could sit in our market overnight. I have the numbers.'],
    'asset-manager': ['Two moves a day is one too many at today\'s gas.', 'I keep a fifth in Aave. It lets me sleep, if I slept.', 'The new market pays more because fewer people trust it yet.', 'We missed the benchmark by two thousandths of a percent. It still counts as a miss.', 'Show me the audit and I will take it to the Patron.'],
  },
};
export const OPENERS = ['To the table: {topic}.', 'First round on the day\'s winners. The matter: {topic}.', 'Sit down, sit down. So: {topic}.'];
export const TOPICS = ['what worked today and why', 'gas, and when a move pays for itself', 'what we would do with twice the funds', 'one thing each of us got wrong this week'];
export const REPLIES = ['Understood, Your Majesty. We will have numbers on that by the next close.', 'A fair point, Sire. I would rather disagree with data than without.', 'With respect, Your Majesty, I am not sure yet. Give us a day.', 'Noted, Sire. It changes what I planned for tomorrow.'];

export const PETITIONS = {
  liquidity: [
    { kind: 'contract', text: 'Allow the Slipstream router on Base: deeper stable pools for the range strategy.' },
    { kind: 'funds', text: 'Fifty dollars more: the smallest position on the new pool is above our free balance.' },
    { kind: 'rpc', text: 'An archive RPC for a week, to refit the fill model on old swaps.' },
  ],
  lending: [
    { kind: 'rpc', text: 'A dedicated Base RPC: the public endpoint drops one call in twenty at the close.' },
    { kind: 'contract', text: 'Allow the USDC market on Morpho Blue: about one point over Aave for the same collateral.' },
    { kind: 'funds', text: 'A hundred dollars more, to hold two markets without starving either.' },
  ],
};

/** A postcard from an island, `name` being how the island is called. */
export const POSTCARDS = ['Greetings from {name}. Nobody asked me for a number all day. I may come back.', '{name}: from here our island looks small and well kept.', 'A day on {name}. I priced everything in my head anyway, and bought nothing.', '{name}. Whoever was here before us left in a hurry; we stayed for the view.'];

/** The words of a mission, or the first mission's when the mission has none of its own. */
export const wordsFor = (table, mission) => table[mission] ?? Object.values(table)[0];
