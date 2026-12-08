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

import { ageDays, finite, round4, type SnapshotProtocol, type Snapshot } from './types.ts';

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

/** The multiples of the protocols whose tokens trade: market cap over TVL, both from the snapshot. */
function tradingMultiples(snapshot: Snapshot): Map<string, number[]> {
  const byCategory = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== null) {
      const list = byCategory.get(p.category) ?? [];
      list.push(p.mcap_usd / p.tvl_usd);
      byCategory.set(p.category, list);
    }
  }
  return byCategory;
}

/** Median and quartiles of a sample, by rank (deterministic, no interpolation). */
export function peerStats(values: number[]): PeerStats {
  const x = [...values].sort((a, b) => a - b);
  const at = (q: number): number => x[Math.min(x.length - 1, Math.floor(q * x.length))]!;
  return { n: x.length, median: at(0.5), p25: at(0.25), p75: at(0.75) };
}

/** Every pricing basis the model can use: per category, per family, and the whole market. */
export interface PeerBook {
  byCategory: Map<string, PeerStats>;
  byFamily: Map<string, PeerStats>;
  global: PeerStats;
  /** Trading peers per category, best first, for the dashboard's comparison tables (at most 4 each). */
  peersByCategory: Map<string, { name: string; mcap_usd: number; tvl_usd: number; multiple: number }[]>;
}

/** Build the peer book once from the snapshot. */
export function buildPeerBook(snapshot: Snapshot): PeerBook {
  const multiples = tradingMultiples(snapshot);
  const byCategory = new Map<string, PeerStats>();
  const familyValues = new Map<string, number[]>();
  const all: number[] = [];
  for (const [category, values] of multiples) {
    byCategory.set(category, peerStats(values));
    const fam = familyOf(category);
    familyValues.set(fam, [...(familyValues.get(fam) ?? []), ...values]);
    all.push(...values);
  }
  const byFamily = new Map<string, PeerStats>();
  for (const [fam, values] of familyValues) byFamily.set(fam, peerStats(values));

  const peersByCategory = new Map<string, { name: string; mcap_usd: number; tvl_usd: number; multiple: number }[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== null) {
      const list = peersByCategory.get(p.category) ?? [];
      list.push({ name: p.name, mcap_usd: p.mcap_usd, tvl_usd: p.tvl_usd, multiple: round4(p.mcap_usd / p.tvl_usd) });
      peersByCategory.set(p.category, list);
    }
  }
  // The four peers shown are the ones nearest the category median, not the largest: a comp table
  // meant to justify a median should show what the middle of the market looks like, outliers and
  // all would argue against the very number they are meant to support. Display order is by
  // multiple, so the spread reads left to right.
  for (const [category, list] of peersByCategory) {
    const median = byCategory.get(category)!.median;
    list.sort((a, b) =>
      Math.abs(Math.log(a.multiple / median)) - Math.abs(Math.log(b.multiple / median)) ||
      b.mcap_usd - a.mcap_usd || (a.name < b.name ? -1 : 1));
    peersByCategory.set(category, list.slice(0, 4).sort((a, b) => a.multiple - b.multiple || (a.name < b.name ? -1 : 1)));
  }
  return { byCategory, byFamily, global: peerStats(all), peersByCategory };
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
  const fam = book.byFamily.get(familyOf(category));
  if (fam !== undefined && fam.n >= MIN_FAMILY_PEERS) {
    return { stats: fam, basis: 'family', label: `${familyOf(category)} family peers`, confidence: fam.n >= 8 ? 'med' : 'low' };
  }
  return { stats: book.global, basis: 'global', label: 'all trading protocols', confidence: 'low' };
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
