// Valuation: what a token would be worth if the protocol issued one with its record as it stands.
//
// The model prices a pre-token protocol off its already-tokenized peers: for every protocol in the
// snapshot whose token trades, the market's own multiple is market cap over TVL. A candidate is
// priced at the median multiple of its category; where the category has too few trading peers the
// model falls back to a family of like categories, then to the whole market, and says which basis
// it used and how much to trust it. Two bounded adjustments follow from the record itself, as the
// bounty asks: the seven-day TVL change (momentum, capped so one wild week cannot dominate) and
// the protocol's age with no token (a record that has survived longer earns a small premium over
// one listed last month). The point estimate is the median; the printed range is the peer
// interquartile range carried through the same adjustments. Confidence also takes one step down
// for categories whose real pricing evidence — fees or revenue — the snapshot does not carry at
// all (bridges, derivatives, aggregators), and for rows priced off the whole market.

import { ageDays, compareText, finite, round4, type SnapshotProtocol, type Snapshot } from './types.ts';
import { failsPeerPoolScreen, recordsToken } from './token-status.ts';

/** Distribution of one peer group's market-cap/TVL multiples. */
export interface PeerStats {
  n: number;
  median: number;
  p25: number;
  p75: number;
}

/** The value one candidate gets, with everything a reader needs to re-derive it. */
export interface Valuation {
  implied_value_usd: number;
  low_usd: number;
  high_usd: number;
  /** The peer median multiple before the sanity cap. */
  peer_median: number;
  /** The peer interquartile multiples, for the detail view's spread line. */
  peer_p25: number;
  peer_p75: number;
  /** The multiple actually applied (median, capped). */
  multiple_applied: number;
  basis: 'category' | 'family' | 'global';
  basis_label: string;
  peer_count: number;
  confidence: 'high' | 'med' | 'low';
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  age_days: number | null;
}

/** Category families: categories pooled when a single category has too few trading peers to price from. */
export const CATEGORY_FAMILY: Record<string, string> = {
  Lending: 'credit', CDP: 'credit', 'CDP Manager': 'credit', 'Uncollateralized Lending': 'credit', 'Collateral Markets': 'credit',
  Dexs: 'trading', Derivatives: 'trading', Options: 'trading', 'Options Vault': 'trading', 'Interest Rate Derivatives': 'trading', 'Prediction Market': 'trading', 'Basis Trading': 'trading',
  Yield: 'vaults', 'Yield Aggregator': 'vaults', 'Risk Curators': 'vaults', 'Onchain Capital Allocator': 'vaults', 'Liquidity Manager': 'vaults', 'Leveraged Farming': 'vaults', Farm: 'vaults',
  RWA: 'real-world', Payments: 'real-world', 'Crypto Card Issuer': 'real-world', Insurance: 'real-world', 'OTC Marketplace': 'real-world', 'NFT Marketplace': 'real-world',
  Chain: 'infrastructure', Indexes: 'infrastructure', Privacy: 'infrastructure', 'Governance Incentives': 'infrastructure', 'Dual-Token Stablecoin': 'infrastructure', CeDeFi: 'infrastructure', 'Stablecoin Issuer': 'infrastructure',
};

/** The family a category prices with when its own peers are too few; unknown categories pool as 'other'. */
export function familyOf(category: string | null): string {
  if (category === null) return 'other';
  return CATEGORY_FAMILY[category] ?? 'other';
}

/** One trading protocol admitted to the peer pools, with the multiple the market gives it. */
interface PoolPeer {
  name: string;
  category: string;
  mcap_usd: number;
  tvl_usd: number;
  /** Market cap over TVL, unrounded: rounding is a display concern, never a pricing one. */
  multiple: number;
}

/** The identity of the token a record trades: its CoinGecko id where it has one, else its ticker, else itself. */
function tokenKey(p: SnapshotProtocol): string {
  const gecko = p.gecko_id?.trim().toLowerCase();
  if (gecko) return `gecko:${gecko}`;
  const symbol = p.symbol?.trim().toLowerCase();
  if (symbol) return `symbol:${symbol}`;
  return `slug:${p.slug}`;
}

/**
 * The peer pool: the protocols whose tokens trade, admitted under the same hygiene as the
 * candidate side. A record enters only with a recorded token, a positive market cap and positive
 * TVL, and only if it passes the peer-pool screen (token-status.ts): no wrappers, staking
 * receipts, exchanges or chains price a launch candidate. Deployments of one token count once —
 * the same market cap repeated against several TVL denominators would overweight that token and
 * distort its ratio — so of each token only the deployment with the largest TVL is kept (ties
 * broken by slug, so the choice never depends on the snapshot's row order).
 */
function poolPeers(snapshot: Snapshot): PoolPeer[] {
  const byToken = new Map<string, SnapshotProtocol>();
  for (const p of snapshot.protocols) {
    if (!recordsToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    if (failsPeerPoolScreen(p)) continue;
    const key = tokenKey(p);
    const current = byToken.get(key);
    if (current === undefined || p.tvl_usd > current.tvl_usd || (p.tvl_usd === current.tvl_usd && p.slug < current.slug)) {
      byToken.set(key, p);
    }
  }
  return [...byToken.values()].map((p) => ({
    name: p.name,
    category: p.category!,
    mcap_usd: p.mcap_usd!,
    tvl_usd: p.tvl_usd,
    multiple: p.mcap_usd! / p.tvl_usd,
  }));
}

/**
 * Median and quartiles of a sample, by linear interpolation at index (n − 1) × q: the median of an
 * even sample is the mean of its two middle observations, and the quartiles sit between ranks the
 * same way. (The rank-pick rule this replaces read the third of four observations as the median
 * and the maximum as P75 — at exactly the four-peer threshold where category pricing starts, that
 * overstated both.)
 */
export function peerStats(values: number[]): PeerStats {
  const x = [...values].sort((a, b) => a - b);
  const at = (q: number): number => {
    if (x.length === 1) return x[0]!;
    const pos = (x.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return x[lo]! + (x[hi]! - x[lo]!) * (pos - lo);
  };
  return { n: x.length, median: at(0.5), p25: at(0.25), p75: at(0.75) };
}

/** A trading peer as the dashboard shows it: one row of a comparison table. */
export interface DisplayPeer {
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  multiple: number;
}

/** Every pricing basis the model can use: per category, per family, and the whole market. */
export interface PeerBook {
  byCategory: Map<string, PeerStats>;
  byFamily: Map<string, PeerStats>;
  global: PeerStats;
  /**
   * Illustrative peers per category and per family (at most 4 each), drawn from the very pool
   * that priced the board — same screens, same deduplication — so a comparison table can never
   * show a protocol the model itself would not admit.
   */
  peersByCategory: Map<string, DisplayPeer[]>;
  peersByFamily: Map<string, DisplayPeer[]>;
}

/**
 * The four pool members nearest a pool's median multiple, shown as illustrations of the pool that
 * priced a row — not the pool itself. Nearest the median, not the largest: a comp table meant to
 * justify a median should show what the middle of the market looks like. Display order is by
 * multiple, so the spread reads left to right; every tie-break ends in fields the table prints,
 * so two peers that tie on every key serialize identically and their order cannot leak the
 * snapshot's row order into the output bytes.
 */
function nearestFour(peers: PoolPeer[], median: number): DisplayPeer[] {
  return [...peers]
    .sort((a, b) =>
      Math.abs(Math.log(a.multiple / median)) - Math.abs(Math.log(b.multiple / median)) ||
      b.mcap_usd - a.mcap_usd || compareText(a.name, b.name) || b.tvl_usd - a.tvl_usd)
    .slice(0, 4)
    .sort((a, b) => a.multiple - b.multiple || compareText(a.name, b.name) || b.tvl_usd - a.tvl_usd || b.mcap_usd - a.mcap_usd)
    .map((p) => ({ name: p.name, mcap_usd: p.mcap_usd, tvl_usd: p.tvl_usd, multiple: round4(p.multiple) }));
}

/** Build the peer book once from the snapshot: one pool, every basis and display drawn from it. */
export function buildPeerBook(snapshot: Snapshot): PeerBook {
  const peers = poolPeers(snapshot);
  const categoryValues = new Map<string, number[]>();
  const familyValues = new Map<string, number[]>();
  const categoryPeers = new Map<string, PoolPeer[]>();
  const familyPeers = new Map<string, PoolPeer[]>();
  const all: number[] = [];
  const push = <T>(map: Map<string, T[]>, key: string, value: T): void => {
    const list = map.get(key) ?? [];
    list.push(value);
    map.set(key, list);
  };
  for (const peer of peers) {
    push(categoryValues, peer.category, peer.multiple);
    push(familyValues, familyOf(peer.category), peer.multiple);
    push(categoryPeers, peer.category, peer);
    push(familyPeers, familyOf(peer.category), peer);
    all.push(peer.multiple);
  }
  const byCategory = new Map<string, PeerStats>();
  for (const [category, values] of categoryValues) byCategory.set(category, peerStats(values));
  const byFamily = new Map<string, PeerStats>();
  for (const [family, values] of familyValues) byFamily.set(family, peerStats(values));
  const peersByCategory = new Map<string, DisplayPeer[]>();
  for (const [category, list] of categoryPeers) peersByCategory.set(category, nearestFour(list, byCategory.get(category)!.median));
  const peersByFamily = new Map<string, DisplayPeer[]>();
  for (const [family, list] of familyPeers) peersByFamily.set(family, nearestFour(list, byFamily.get(family)!.median));
  return { byCategory, byFamily, global: peerStats(all), peersByCategory, peersByFamily };
}

/** The sanity cap on a point-estimate multiple: past it, a thin peer set is quoting an outlier, not a price. */
const MULTIPLE_CAP = 3;
const RANGE_CAP = 3.5;
const MIN_CATEGORY_PEERS = 4;
const MIN_FAMILY_PEERS = 6;

/** Which basis prices a category, and the confidence that basis earns. */
function pickBasis(category: string | null, book: PeerBook): { stats: PeerStats; basis: Valuation['basis']; label: string; confidence: Valuation['confidence'] } {
  const cat = category === null ? undefined : book.byCategory.get(category);
  if (cat !== undefined && cat.n >= MIN_CATEGORY_PEERS) {
    return { stats: cat, basis: 'category', label: `${category} peers`, confidence: cat.n >= 8 ? 'high' : 'med' };
  }
  // The family step pools only the named families of like categories. 'other' is not a family:
  // it is the residual bucket for categories the map does not name, and its screened pool mixes
  // unlike businesses (token lockers, a launchpad, AI protocols, a collateral manager) that share
  // no economics with the rows it would price — in this snapshot the only rows that fell to it
  // were watchlist-kept staking and wrapper products, none of which those peers resemble. An
  // unmapped category therefore skips the family step and prices off the whole market, an
  // average that at least does not pretend to be a comp set.
  const family = familyOf(category);
  const fam = family === 'other' ? undefined : book.byFamily.get(family);
  if (fam !== undefined && fam.n >= MIN_FAMILY_PEERS) {
    return { stats: fam, basis: 'family', label: `${family} family peers`, confidence: fam.n >= 8 ? 'med' : 'low' };
  }
  return { stats: book.global, basis: 'global', label: 'eligible trading peer pool', confidence: 'low' };
}

/**
 * Categories the snapshot prices blind: bridges, derivatives and aggregators earn fees or revenue
 * the snapshot does not carry (it has only TVL and market cap), so a peer multiple is weaker
 * evidence for them than for a lending market or a vault. Rows in these categories — and any row
 * priced off the whole market as a last resort — are graded down one confidence step for that gap.
 */
export const EVIDENCE_THIN_CATEGORIES: ReadonlySet<string> = new Set([
  'Bridge', 'Cross Chain Bridge', 'Canonical Bridge',
  'Derivatives', 'Interest Rate Derivatives', 'Options', 'Options Vault',
  'Yield Aggregator',
]);

/** One step down the confidence ladder, floored at low. */
function stepDown(confidence: Valuation['confidence']): Valuation['confidence'] {
  return confidence === 'high' ? 'med' : 'low';
}

const GROWTH_FLOOR = -40;
const GROWTH_CAP_PCT = 80;
const GROWTH_WEIGHT = 0.3;
const MATURITY_DAYS = 1095;

/** Price one candidate protocol under the model. */
export function valueProtocol(p: SnapshotProtocol, asOf: string, book: PeerBook): Valuation {
  const picked = pickBasis(p.category, book);
  const { stats, basis, label } = picked;
  let confidence = picked.confidence;
  const growthPct = Math.min(GROWTH_CAP_PCT, Math.max(GROWTH_FLOOR, finite(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * GROWTH_WEIGHT;
  const age = ageDays(asOf, p.listed_at);
  const maturityMult = age === null ? 0.9 : 0.8 + 0.2 * (Math.min(age, MATURITY_DAYS) / MATURITY_DAYS);
  const applied = Math.min(stats.median, MULTIPLE_CAP);
  const through = (multiple: number): number => Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult));
  const implied = through(applied);
  const low = Math.min(implied, through(Math.min(stats.p25, RANGE_CAP)));
  const high = Math.max(implied, through(Math.min(stats.p75, RANGE_CAP)));
  // A peer range spanning more than twenty to one is a guess wearing a median's clothes: say so.
  let downgraded = false;
  if (high > low * 20) {
    confidence = stepDown(confidence);
    downgraded = true;
  }
  // The evidence penalty lands once: a row already marked down for a wide peer range is not marked
  // down a second time for belonging to a thin-evidence category, and a global-basis row already
  // sits at low, where the step cannot go further.
  const thinEvidence = basis === 'global' || (p.category !== null && EVIDENCE_THIN_CATEGORIES.has(p.category));
  if (thinEvidence && !downgraded) confidence = stepDown(confidence);
  return {
    implied_value_usd: implied,
    low_usd: low,
    high_usd: high,
    peer_median: round4(stats.median),
    peer_p25: round4(stats.p25),
    peer_p75: round4(stats.p75),
    multiple_applied: round4(applied),
    basis,
    basis_label: label,
    peer_count: stats.n,
    confidence,
    growth_pct: growthPct,
    growth_multiplier: round4(growthMult),
    maturity_multiplier: round4(maturityMult),
    age_days: age,
  };
}
