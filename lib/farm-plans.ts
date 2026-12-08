// Farm plans: what a reader would actually do to build a genuine usage record on each protocol
// before any launch. Plans are generated per protocol from its own record — its category picks the
// template, its first chain and TVL fill in the venue and the size — and every plan carries the
// same honesty clause: the snapshot records no points programme and no promised airdrop for any of
// these protocols, so every step is labelled speculative. No step invents a points scheme, a
// snapshot date or a number of transactions to hit; the cadence steps describe real usage a
// protocol can see, sized so a small wallet can carry them.

import { familyOf } from './valuation.ts';
import type { SnapshotProtocol } from './types.ts';

/** One protocol's plan: the steps board.json carries, and the one line the board shows. */
export interface FarmPlan {
  steps: string[];
  summary: string;
}

/** The size of a sensible test position, from the protocol's own TVL: big pools absorb more. */
function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 250;
  if (tvl >= 250_000_000) return 150;
  if (tvl >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get the longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The protocol's home chain as the record names it, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/**
 * The product surface this protocol's own record points at. The snapshot carries no description
 * field, so the noun is read off the protocol's name and slug first (a name that says Perps,
 * dTAO or Lightning names its own product) and off its category second. Nothing here invents a
 * pool, market or subnet the record does not name: where no keyword speaks, the category's
 * generic surface is used with the protocol's own name attached.
 */
function productNoun(p: SnapshotProtocol): string {
  const text = `${p.name} ${p.slug}`.toLowerCase();
  if (text.includes('dtao')) return 'dTAO subnets';
  if (text.includes('perp')) return 'perpetuals markets';
  if (text.includes('lightning')) return 'payment channels';
  if (text.includes('prediction')) return 'event markets';
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('dex')) return text.includes('swap') ? 'swap pools' : 'liquidity pools';
  if (c.includes('prediction')) return 'event markets';
  if (c.includes('option')) return 'options markets';
  if (c.includes('derivative') || c.includes('basis')) return 'derivatives markets';
  if (c.includes('cdp')) return 'CDP vaults';
  if (c.includes('lend')) return 'lending markets';
  if (c.includes('collateral')) return 'collateral markets';
  if (c.includes('curator')) return 'curated vaults';
  if (c.includes('aggregator')) return 'yield vaults';
  if (c.includes('allocator')) return 'allocation vaults';
  if (c.includes('liquidity')) return 'managed liquidity pools';
  if (c.includes('leveraged') || c.includes('farm')) return 'farming vaults';
  if (c.includes('yield')) return 'yield vaults';
  if (c.includes('vault')) return 'vaults';
  if (c.includes('rwa')) return 'yield assets';
  if (c.includes('bridge')) return 'bridge routes';
  if (c.includes('nft')) return 'marketplace';
  if (c.includes('insurance')) return 'cover pools';
  if (c.includes('privacy')) return 'privacy pools';
  if (c.includes('index')) return 'index products';
  if (c.includes('payment')) return 'payment channels';
  return 'core product';
}

/** The core action and a second surface, per category: the two steps that make a plan this protocol's. */
function actionsFor(p: SnapshotProtocol, chain: string, capital: number): { core: string; second: string; short: string } {
  const name = p.name;
  const noun = productNoun(p);
  const c = (p.category ?? '').toLowerCase();
  const fam = familyOf(p.category);
  if (c.includes('dex')) {
    return {
      core: `Swap about $${capital} through ${name}'s ${noun} on ${chain}, trading a pair you would trade anyway rather than wash volume, so the activity reads as real demand.`,
      second: `Add a small position to ${name}'s most active pool on ${chain} and leave it in range; liquidity that stays is the record market makers cannot fake cheaply.`,
      short: `Swap and provide liquidity in ${name}'s ${noun} on ${chain}`,
    };
  }
  if (fam === 'credit' || c.includes('lend') || c.includes('cdp')) {
    return {
      core: `Supply about $${capital} of a major stablecoin to an active market in ${name}'s ${noun} on ${chain}; supplied capital at work is the usage a lending launch rewards first.`,
      second: `If you borrow, borrow small against that supply and keep the position's health factor comfortably above 1.5, checking the liquidation price before you walk away.`,
      short: `Supply to ${name}'s ${noun} on ${chain} (borrow small if at all)`,
    };
  }
  if (c.includes('derivative') || c.includes('option') || c.includes('prediction')) {
    return {
      core: `Fund about $${capital} of margin in ${name}'s ${noun} on ${chain} and take small positions you close out over days, not minutes, watching the funding rate and your liquidation price.`,
      second: `Use more than one market on ${name} over the holding period, so the record shows a trader, not a single lucky ticket.`,
      short: `Trade small, hedged size in ${name}'s ${noun} on ${chain}`,
    };
  }
  if (fam === 'vaults' || c.includes('yield') || c.includes('curator') || c.includes('allocator')) {
    return {
      core: `Deposit about $${capital} into ${name}'s ${noun} on ${chain}; pick a vault with visible deposits and withdrawals, not the newest one.`,
      second: `Read the vault's redemption terms before depositing: note any queue or lock, and split a second small deposit across a different ${name} vault a week later.`,
      short: `Deposit into ${name}'s ${noun} on ${chain}`,
    };
  }
  if (c.includes('rwa')) {
    return {
      core: `Where you are eligible, subscribe about $${capital} to ${name}'s ${noun} on ${chain} and hold them; some RWA venues run KYC, so expect an eligibility check first.`,
      second: `Keep the subscription confirmations and statements: for real-world-asset venues the paper trail is the position.`,
      short: `Subscribe to ${name}'s ${noun} on ${chain}`,
    };
  }
  if (c.includes('bridge')) {
    return {
      core: `Move about $${capital} across one real route of ${name}'s ${noun} — funds you actually need on ${chain} — and use them there instead of bridging straight back.`,
      second: `Repeat the route in the other direction a week later with a smaller amount, so both directions carry a record.`,
      short: `Move funds over ${name}'s ${noun} to ${chain} and use them there`,
    };
  }
  if (c.includes('nft')) {
    return {
      core: `Place bids and complete one purchase you actually want on ${name}'s ${noun} on ${chain}, with about $${capital} of budget; completed trades count, cancelled listings do not.`,
      second: `List one item you own at a realistic price and let it sit; a two-sided record is worth more than buys alone.`,
      short: `Bid and trade on ${name}'s ${noun} on ${chain}`,
    };
  }
  if (c.includes('insurance')) {
    return {
      core: `Buy about $${capital} of cover from ${name}'s ${noun} on ${chain} for a position you genuinely hold elsewhere, and keep the policy for its full term.`,
      second: `Note the claim conditions in your log before you need them; cover you cannot claim on is a cost, not a farm.`,
      short: `Buy real cover from ${name}'s ${noun} on ${chain}`,
    };
  }
  if (c.includes('chain')) {
    return {
      core: `Bridge about $${capital} to ${name} and use its native apps — a swap, a lend, a mint — so the activity lands on the chain itself, not just the bridge.`,
      second: `Keep a small balance on the chain and transact in more than one week; chains reward residents, not tourists.`,
      short: `Move funds onto ${name} and use its native apps`,
    };
  }
  if (c.includes('privacy')) {
    return {
      core: `Use ${name}'s ${noun} on ${chain} with a small amount, about $${capital}, following its own compliance guidance exactly; privacy tools punish improvisation.`,
      second: `Keep complete records of deposits and withdrawals for your own accounts; you may need to prove the trail later.`,
      short: `Use ${name}'s ${noun} carefully on ${chain}`,
    };
  }
  return {
    core: `Use ${name}'s ${noun} on ${chain} with about $${capital} at stake — the deposit, trade or subscription the protocol exists for — and keep the position open.`,
    second: `Come back in a second week and repeat the core action at a smaller size, so the record spans time rather than a single afternoon.`,
    short: `Use ${name}'s ${noun} on ${chain}`,
  };
}

/** The whole plan for one protocol: five steps, each with its cost and its time. */
export function farmPlan(p: SnapshotProtocol, age: number | null): FarmPlan {
  const chain = chainOf(p);
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const { core, second, short } = actionsFor(p, chain, capital);
  const gas = capital >= 150 ? 8 : 4;
  const steps = [
    `Start from a fresh wallet that holds only the funds for this farm, keep its seed phrase offline, and fund it with about $${capital} plus a little ${chain} gas money. Cost: under $3 to set up. Time: 10 minutes.`,
    `${core} Cost: the $${capital} position plus about $${gas} of gas. Time: 15 minutes to set up.`,
    `${second} Cost: about $2 of gas. Time: 10 minutes.`,
    `Hold the position for at least ${hold} days and make one genuine action a week — a deposit, a swap, a vote, a claim — so the record spans more than one snapshot. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    `Speculative throughout: this snapshot records no points programme or airdrop announcement for ${p.name}, and its campaign status beyond this record is unverified — treat any reward as a possibility, not a promise. Never pay anyone to claim, claim only from links the protocol itself publishes, and log every transaction so you can unwind. Cost: nothing to check. Time: 10 minutes.`,
  ];
  return { steps, summary: short };
}
