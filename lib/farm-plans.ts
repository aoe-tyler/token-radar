// Farm plans: what a reader would actually do to build a genuine usage record on each protocol
// before any launch — written to claim only what the snapshot can carry.
//
// The structure separates fact from hypothesis, the same five steps for every protocol:
//   1. Snapshot evidence — the record itself: name, category, the chains it lists, its TVL, and
//      the absence of a token in its fields. Absence in a record is not proof of absence.
//   2. Verify before acting — official site and addresses, product availability, any published
//      campaign terms. Campaign and token status beyond the snapshot are unverified, and no
//      reward is assumed anywhere in the plan.
//   3. An optional genuine-use action, conditional on the product actually offering it and on
//      the reader wanting the exposure. Sizes are the reader's own: the snapshot carries no
//      gas price, slippage or fee from which a sensible amount could be derived, so no step
//      names one.
//   4. The risk and exit check specific to the protocol's category — liquidation for credit,
//      redemption terms for vaults, bridge security for bridges, settlement for prediction
//      markets — because that is where a plan earns or loses its credibility.
//   5. Uncertainty and record-keeping: no reward assumed, keep records, check the exit first.
// No step asserts a reward mechanism, an eligibility rule, a qualifying window or a cost the
// record cannot establish, and the first chain a record lists is called a recorded chain —
// the snapshot does not say it is the protocol's home chain or the best place to use it.

import { familyOf } from './valuation.ts';
import type { SnapshotProtocol } from './types.ts';

/** One protocol's plan: the steps board.json carries, and the one line the board shows. */
export interface FarmPlan {
  steps: string[];
  summary: string;
}

/** The chains the record lists, capped for print; the honest phrase when it lists none. */
function recordedChains(p: SnapshotProtocol): string {
  if (p.chains.length === 0) return 'no chain recorded';
  const shown = p.chains.slice(0, 3).join(', ');
  return p.chains.length > 3 ? `${shown} and ${p.chains.length - 3} more` : shown;
}

/** Where an action would happen: the first chain the record lists, named as a record, not a home. */
function venue(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? `on the recorded chain ${p.chains[0]}` : 'on a chain it actually supports — the record lists none';
}

/** The board line's chain suffix: the first recorded chain, or the honest absence. */
function chainSuffix(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? ` — recorded chain ${p.chains[0]}` : ' — no chain recorded';
}

/**
 * The product surface this protocol's own record points at. The snapshot carries no description
 * field, so the noun is read off the protocol's name and slug first (a name that says Perps,
 * dTAO or Lightning names its own product) and off its category second. Nothing here invents a
 * pool, market or subnet the record does not name: where no keyword speaks, the category's
 * generic surface is used with the protocol's own name attached, and every step that uses the
 * noun makes the action conditional on the product actually offering it.
 */
function productNoun(p: SnapshotProtocol): string {
  const text = `${p.name} ${p.slug}`.toLowerCase();
  if (text.includes('dtao')) return 'dTAO subnets';
  if (text.includes('perp')) return 'perpetuals markets';
  if (text.includes('lightning')) return 'payment channels';
  if (text.includes('prediction')) return 'event markets';
  const c = (p.category ?? '').toLowerCase();
  if (c === 'dexs') return text.includes('swap') ? 'swap pools' : 'liquidity pools';
  if (c.includes('prediction')) return 'event markets';
  if (c.includes('options vault')) return 'options vaults';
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

/** The optional action and the category-specific risk check: steps 3 and 4 of the plan. */
function actionAndRisk(p: SnapshotProtocol): { action: string; risk: string; short: string } {
  const name = p.name;
  const noun = productNoun(p);
  const venueText = venue(p);
  const c = (p.category ?? '').toLowerCase();
  const fam = familyOf(p.category);
  if (c === 'dexs') {
    return {
      action: `If you want the exposure: swap through ${name}'s ${noun} ${venueText} in sizes you would trade anyway, or provide liquidity if it offers pools — an amount you set yourself, sized as money you can afford to lose entirely. Check current network fees, slippage and withdrawal terms before acting; the snapshot carries none of them.`,
      risk: `Risk and exit check: swaps carry slippage and price impact that grow with size. For a liquidity position, impermanent loss is real and fees are not guaranteed; in a concentrated pool a position earns nothing while the price sits outside its range. Confirm how a position is withdrawn before opening one.`,
      short: `Swap or provide liquidity in ${name}'s ${noun}${chainSuffix(p)}`,
    };
  }
  if (c.includes('prediction')) {
    return {
      action: `If you want the exposure and it is lawful where you are: take small positions in ${name}'s ${noun} ${venueText}, in events you have an actual view on, sized as money you can afford to lose entirely. Prediction markets are not margined trading — no step here assumes margin, funding or leverage.`,
      risk: `Risk and exit check: positions settle by the market's own resolution rules and oracle, and disputed resolutions happen. Funds are typically locked until the event resolves, and some jurisdictions bar these markets entirely — confirm you may use it before depositing.`,
      short: `Take positions in ${name}'s ${noun}${chainSuffix(p)}`,
    };
  }
  if (c.includes('option')) {
    return {
      action: `If you want the exposure: use ${name}'s ${noun} ${venueText} only if it offers them to you directly, in sizes you set yourself and can afford to lose entirely. Check the current premium, expiry and settlement terms on the product itself; the snapshot carries none of them.`,
      risk: `Risk and exit check: a bought option's premium can expire worthless, and a sold option's liability can exceed the premium taken. Read the expiry, exercise and settlement terms before opening anything, and confirm the position can be closed early.`,
      short: `Use ${name}'s ${noun}${chainSuffix(p)}`,
    };
  }
  if (c.includes('derivative') || c.includes('basis')) {
    return {
      action: `If it offers margined trading and you want the exposure: take small positions in ${name}'s ${noun} ${venueText}, sized as money you can afford to lose entirely. Check margin requirements, funding and fees on the product itself first; the snapshot carries none of them.`,
      risk: `Risk and exit check: margined positions can be liquidated, and funding payments accrue while they are open — note your liquidation price before entering and keep margin in reserve. Confirm the withdrawal route and its cost while the position is calm, not during a move.`,
      short: `Trade small size in ${name}'s ${noun}${chainSuffix(p)}`,
    };
  }
  if (fam === 'credit' || c.includes('lend') || c.includes('cdp')) {
    // Uncollateralised lending has no liquidation to warn about: the lender's risk is the
    // borrower, so its risk check names default and underwriting instead of a health factor.
    if (c.includes('uncollateralized')) {
      return {
        action: `If you want the exposure: supply an asset you hold to ${name}'s ${noun} ${venueText} — an amount you set yourself, sized as money you can afford to lose entirely. Check current rates, borrower terms and fees on the product itself; the snapshot carries none of them.`,
        risk: `Risk and exit check: uncollateralised lending is repaid out of borrowers' credit, not seized collateral — the risk is default, and it is underwritten by whoever the product says underwrites it. Check who borrows, what happens on a default, and the withdrawal terms before supplying.`,
        short: `Supply to ${name}'s ${noun}${chainSuffix(p)}`,
      };
    }
    return {
      action: `If you want the exposure: supply an asset you hold to ${name}'s ${noun} ${venueText}, or open a collateralised position if it offers one — an amount you set yourself, sized as money you can afford to lose entirely. Check current rates and fees on the product itself; the snapshot carries none of them.`,
      risk: `Risk and exit check: borrowing against collateral can be liquidated — note the liquidation price and keep the position's health factor comfortably in surplus. Rates are variable, and withdrawing supplied assets depends on the market's available liquidity at the time.`,
      short: `Supply to ${name}'s ${noun}${chainSuffix(p)}`,
    };
  }
  if (fam === 'vaults' || c.includes('yield') || c.includes('curator') || c.includes('allocator')) {
    return {
      action: `If it exposes a public deposit surface and you want the exposure: deposit into one of ${name}'s ${noun} ${venueText}, an amount you set yourself and can afford to lose entirely. Curator and allocator products may not take direct deposits at all — verify the actual product surface first rather than assuming a vault is open to you.`,
      risk: `Risk and exit check: read the redemption terms before depositing — queues, locks and notice periods decide when you can leave, and the strategy and underlying assets under a vault carry their own risk beneath the headline yield. Confirm a withdrawal has actually been exercised by others.`,
      short: `Deposit into ${name}'s ${noun}${chainSuffix(p)}`,
    };
  }
  if (c.includes('rwa')) {
    return {
      action: `Where you are eligible: subscribe to ${name}'s ${noun} ${venueText} only if it offers subscriptions to you directly, in an amount you set yourself. Real-world-asset venues commonly run eligibility and KYC checks, and some are closed to retail entirely.`,
      risk: `Risk and exit check: redemption can be restricted, windowed or at the issuer's discretion, and the claim ultimately rests on an off-chain counterparty. Keep the subscription confirmations and statements — for these venues the paper trail is part of the position.`,
      short: `Subscribe to ${name}'s ${noun}${chainSuffix(p)}`,
    };
  }
  if (c.includes('bridge')) {
    return {
      action: `Move funds you genuinely need on the other side across one of ${name}'s ${noun} — funds you intend to use at the destination, in an amount you set yourself. A one-way trip made for a real purpose is the whole action; nothing here asks for volume in both directions.`,
      risk: `Risk and exit check: a bridge's security model — custodial, multisig or trust-minimised — is the position's main risk, and arrival times vary. Check the return route and its cost before sending, and verify the destination address on the protocol's own site.`,
      short: `Bridge funds you need across ${name}'s ${noun}${chainSuffix(p)}`,
    };
  }
  if (c.includes('nft')) {
    return {
      action: `If you want the items: buy or list on ${name}'s ${noun} ${venueText} at prices you would accept without any further motive, with a budget you set yourself. Check the marketplace's fees and royalty terms on the product itself before trading.`,
      risk: `Risk and exit check: NFT positions are illiquid — a floor price is a listing, not an exit. Assume anything bought may be unsellable at a fair price for a long time, and verify contract addresses before signing anything.`,
      short: `Trade on ${name}'s ${noun}${chainSuffix(p)}`,
    };
  }
  if (c.includes('insurance')) {
    return {
      action: `If you hold a position it covers: buy cover from ${name}'s ${noun} ${venueText} for that position, for an amount and term you choose. Cover bought for an exposure you do not have is a cost with no hedge in it.`,
      risk: `Risk and exit check: claim conditions and exclusions decide whether cover pays — read them before buying, not after an incident. Note the claims process and its timeline in your own records.`,
      short: `Buy real cover from ${name}'s ${noun}${chainSuffix(p)}`,
    };
  }
  if (c.includes('chain')) {
    return {
      action: `Use ${name}'s native applications — a swap, a lend, a mint — with funds you moved there for that purpose, in amounts you set yourself. This record is chain-level, so the activity that means anything is use of the chain itself, not the transfer that got the funds there.`,
      risk: `Risk and exit check: getting funds onto and off the chain carries the bridge risk of whatever route you use, and the chain's own economics are outside this record. Keep a small reserve for fees and confirm the exit route before moving a larger sum.`,
      short: `Move funds onto ${name} and use its native apps`,
    };
  }
  if (c.includes('privacy')) {
    return {
      action: `Use ${name}'s ${noun} ${venueText} with a small amount you set yourself, following the product's own compliance guidance exactly; privacy tools punish improvisation.`,
      risk: `Risk and exit check: keep complete records of deposits and withdrawals for your own accounts — you may need to prove the trail later, and the compliance obligations are yours, not the tool's.`,
      short: `Use ${name}'s ${noun} carefully${chainSuffix(p)}`,
    };
  }
  return {
    action: `If it is offered to you and you want the exposure: use ${name}'s ${noun} ${venueText} — the deposit, trade or subscription the protocol exists for — in an amount you set yourself and can afford to lose entirely. Check current fees and terms on the product itself; the snapshot carries none of them.`,
    risk: `Risk and exit check: smart-contract risk sits under every position here, and exit terms vary by product. Confirm how a position is closed or withdrawn, and what it costs, before opening one.`,
    short: `Use ${name}'s ${noun}${chainSuffix(p)}`,
  };
}

/** The whole plan for one protocol: five steps — evidence, verify, act, risk, uncertainty. */
export function farmPlan(p: SnapshotProtocol): FarmPlan {
  const { action, risk, short } = actionAndRisk(p);
  const category = p.category ?? 'uncategorised';
  const steps = [
    `Snapshot evidence: ${p.name} is recorded as ${category}, on ${recordedChains(p)}, with TVL of $${p.tvl_usd.toLocaleString('en-US')} and no token in its record — no usable CoinGecko id, ticker or market cap in these fields. That is the record speaking, not proof that no token exists.`,
    `Verify before acting: find ${p.name}'s official site and contract addresses through its own channels, confirm the product is live and open to you, and read any published campaign terms for yourself. Campaign and token status beyond this snapshot are unverified, and no reward is assumed.`,
    action,
    risk,
    `Uncertainty and records: nothing in this record establishes that a token, a points programme or an airdrop will ever exist for ${p.name}, and this plan assumes none. Keep your own record of every transaction, check the exit route and its cost before entering, and never pay anyone to claim anything on the back of this plan.`,
  ];
  return { steps, summary: short };
}
