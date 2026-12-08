// Token status: what the snapshot's own record says about whether a protocol already has a token,
// and whether a tokenless record is a launch candidate or a derivative of something that trades.
//
// The language matters: the snapshot is DefiLlama's record, not ground truth, so this file never
// decides a protocol "has no token" — only that it records none. A usable gecko_id or symbol, or
// a positive market cap, is treated as the token existing; all three absent is a candidate, and then
// the derivative screen decides whether the candidate is a launch of its own or a wrapper,
// staking receipt or bridged copy of an asset that already trades.

import type { SnapshotProtocol } from './types.ts';

/** Categories whose tokenless entries are products of an underlying asset, not protocols awaiting a launch. */
export const DERIVATIVE_CATEGORIES: ReadonlySet<string> = new Set([
  'Canonical Bridge', // a chain's own bridge: its TVL is other chains' assets in custody
  'Bridge', // in this snapshot the tokenless bridge rows are bridged-asset products (wrapped BTC, bridged USDT)
  'Cross Chain Bridge', // same custody economics as Bridge
  'Liquid Staking', // receipt tokens over staked ETH/SOL that already trade
  'Liquid Restaking', // receipts over restaked positions
  'Restaking', // restaking wrappers over staking receipts
  'Restaked BTC', // wrapped BTC staking products
  'Anchor BTC', // BTC wrapper family
  'Decentralized BTC', // BTC brought to other chains: a wrapper, not a launch
  'Stablecoin Wrapper', // wrapped stablecoins (the underlying already trades)
  'Staking Pool', // staking services for tokens that already trade
]);

/** Whole words that mark a wrapper or staking receipt whatever the category says. */
const DERIVATIVE_WORD = /\b(wrapped|staked|staking)\b/i;

/** Names that open with an exchange's name are that exchange's product (its staked ETH, its wrapped BTC). */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\s/;

/** DefiLlama's version marker: a name ending in a release is another deployment of the same protocol. */
export const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** The name with any version marker stripped: the parent protocol's name. */
export function baseName(name: string): string {
  return name.replace(VERSIONED, '');
}

/**
 * Whether the record itself carries a token: a usable CoinGecko id, a usable ticker, or a positive
 * market cap. Evidence has to be evidence: an empty or whitespace-only identifier string proves
 * nothing, and a market cap of zero or less is a placeholder, not a price — but a populated
 * identifier establishes a recorded token even when the row carries no usable market cap.
 */
export function recordsToken(p: SnapshotProtocol): boolean {
  const identifier = (s: string | null): boolean => s !== null && s.trim().length > 0;
  return identifier(p.gecko_id) || identifier(p.symbol) || (p.mcap_usd !== null && p.mcap_usd > 0);
}

/**
 * Whether a trading record is barred from the peer pools that price other protocols. The pools
 * apply the same screens as the candidate side — a tokenized wrapper, an exchange, a staking
 * receipt or a chain itself must not price a launch candidate — plus the chain bar itself:
 * a chain's own multiple is its whole economy over its own TVL, not a protocol comp.
 */
export function failsPeerPoolScreen(p: SnapshotProtocol): boolean {
  if (p.category === null) return true;
  if (p.category === 'CEX' || p.category === 'Chain') return true;
  if (DERIVATIVE_CATEGORIES.has(p.category)) return true;
  if (DERIVATIVE_WORD.test(p.name)) return true;
  if (EXCHANGE_PREFIX.test(p.name)) return true;
  return false;
}

/** The classification of one protocol. `reason` names the single rule that decided an exclusion. */
export interface Classification {
  status: 'tokenized' | 'candidate' | 'excluded';
  reason: string | null;
  /** A doubt worth printing on the row even though it is ranked (kept by the watchlist, chain-level record). */
  caveat: string | null;
}

/**
 * Classify one protocol. The house watchlist is never second-guessed into an exclusion: a slug the
 * house kept is ranked whatever its category suggests, with the doubt printed as a caveat instead —
 * coverage of the watchlist is the gate's hard rule, and the house built the list with the parent
 * protocol data this snapshot does not carry.
 */
export function classify(p: SnapshotProtocol, onWatchlist: boolean): Classification {
  if (recordsToken(p)) return { status: 'tokenized', reason: 'records a token on the snapshot', caveat: null };
  if (p.category === 'CEX') {
    return onWatchlist
      ? { status: 'candidate', reason: null, caveat: 'an exchange record the house watchlist keeps; ranked on the record as it stands' }
      : { status: 'excluded', reason: 'exchange', caveat: null };
  }
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) {
    return onWatchlist
      ? { status: 'candidate', reason: null, caveat: `${p.category.toLowerCase()} by category, which usually marks a product of an asset that trades; kept because the house watchlist includes it and the record names no parent` }
      : { status: 'excluded', reason: 'derivative-category', caveat: null };
  }
  if (DERIVATIVE_WORD.test(p.name)) {
    return onWatchlist
      ? { status: 'candidate', reason: null, caveat: 'its name carries a staking or wrapper word; kept because the house watchlist includes it' }
      : { status: 'excluded', reason: 'derivative-name', caveat: null };
  }
  if (EXCHANGE_PREFIX.test(p.name)) {
    return onWatchlist
      ? { status: 'candidate', reason: null, caveat: 'its name opens with an exchange name; kept because the house watchlist includes it' }
      : { status: 'excluded', reason: 'exchange-product', caveat: null };
  }
  if (VERSIONED.test(p.name)) {
    return { status: 'candidate', reason: null, caveat: 'a versioned deployment: the snapshot carries no unversioned record of this protocol, so this deployment is ranked as its current one' };
  }
  if (p.category === 'Chain') {
    return { status: 'candidate', reason: null, caveat: 'a chain-level record: its TVL is the whole chain’s, so the multiple is a rough yardstick, not a protocol comp' };
  }
  return { status: 'candidate', reason: null, caveat: null };
}
