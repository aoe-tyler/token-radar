// The ranker: snapshot in, board out. It classifies every protocol (token-status.ts), merges
// versioned deployments into their parent, prices the candidates (valuation.ts), attaches a farm
// plan to each (farm-plans.ts), and ranks by implied value. It also keeps the reconciliation the
// dashboard prints: every one of the snapshot's protocols is accounted for exactly once, as
// trading, ranked, excluded or merged — the counts must sum to the snapshot's total or the build
// is wrong, and boardIssue below refuses a board that breaks the gate's own rules.

import { ageDays, type Snapshot, type SnapshotProtocol } from './types.ts';
import { baseName, classify, VERSIONED } from './token-status.ts';
import { buildPeerBook, familyOf, peerStats, valueProtocol, type PeerBook, type Valuation } from './valuation.ts';
import { farmPlan } from './farm-plans.ts';

/** The model's version label: the dashboard names it, so a reader can tell one board from another. */
export const MODEL_VERSION = 'peer-multiple-1';

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  peer_median_multiple: number;
  peer_p25_multiple: number;
  peer_p75_multiple: number;
  multiple_applied: number;
  multiple_basis: Valuation['basis'];
  basis_label: string;
  family: string;
  peer_count: number;
  confidence: Valuation['confidence'];
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  watchlist: boolean;
  caveat: string | null;
  farm_summary: string;
  farm_steps: string[];
}

/** A protocol whose token already trades: shown apart, at the market's own value, never ranked. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  multiple: number | null;
}

/** The coverage account: every protocol in the snapshot, counted once. */
export interface Reconciliation {
  protocols: number;
  tokenized: number;
  candidates: number;
  ranked: number;
  excluded: number;
  excluded_by_reason: Record<string, number>;
  watchlist_size: number;
  watchlist_covered: number;
  low_confidence: number;
  cooling: number;
}

/** A trading peer for a detail view's comparison table. */
export interface Peer {
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  multiple: number;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  reconciliation: Reconciliation;
  rows: BoardRow[];
  live: LiveRow[];
  peers_by_category: Record<string, Peer[]>;
  peers_by_family: Record<string, Peer[]>;
}

/** Merge versioned deployments into their parent: of a name group, one row survives. */
function mergeVersions(candidates: SnapshotProtocol[], watchlist: ReadonlySet<string>): { kept: SnapshotProtocol[]; merged: number } {
  const groups = new Map<string, SnapshotProtocol[]>();
  for (const p of candidates) {
    const key = baseName(p.name).toLowerCase();
    const group = groups.get(key) ?? [];
    group.push(p);
    groups.set(key, group);
  }
  const dropped = new Set<string>();
  for (const group of groups.values()) {
    if (group.length < 2 || !group.some((p) => VERSIONED.test(p.name))) continue;
    const unversioned = group.find((p) => !VERSIONED.test(p.name));
    const keeper = unversioned ?? [...group].sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))[0]!;
    for (const p of group) {
      if (p !== keeper && !watchlist.has(p.slug)) dropped.add(p.slug);
    }
  }
  return { kept: candidates.filter((p) => !dropped.has(p.slug)), merged: dropped.size };
}

/** The trading peers of a family nearest its median, for detail views whose category has too few of its own. */
function familyPeers(snapshot: Snapshot): Map<string, Peer[]> {
  const byFamily = new Map<string, Peer[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) {
      const fam = familyOf(p.category);
      const list = byFamily.get(fam) ?? [];
      list.push({ name: p.name, mcap_usd: p.mcap_usd, tvl_usd: p.tvl_usd, multiple: Math.round((p.mcap_usd / p.tvl_usd) * 1e4) / 1e4 });
      byFamily.set(fam, list);
    }
  }
  for (const [fam, list] of byFamily) {
    const median = peerStats(list.map((x) => x.multiple)).median;
    list.sort((a, b) =>
      Math.abs(Math.log(a.multiple / median)) - Math.abs(Math.log(b.multiple / median)) ||
      b.mcap_usd - a.mcap_usd || (a.name < b.name ? -1 : 1));
    byFamily.set(fam, list.slice(0, 4).sort((a, b) => a.multiple - b.multiple || (a.name < b.name ? -1 : 1)));
  }
  return byFamily;
}

/** Build the whole board and the dashboard's data from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const watchlist = new Set(snapshot.watchlist);
  const book: PeerBook = buildPeerBook(snapshot);

  let tokenized = 0;
  const excludedByReason: Record<string, number> = {};
  const candidates: SnapshotProtocol[] = [];
  const caveats = new Map<string, string | null>();
  const tokenizedNames = new Set(snapshot.protocols.filter((p) => classify(p, false).status === 'tokenized').map((p) => p.name.toLowerCase()));
  for (const p of snapshot.protocols) {
    const c = classify(p, watchlist.has(p.slug));
    if (c.status === 'tokenized') {
      tokenized++;
    } else if (c.status === 'excluded') {
      excludedByReason[c.reason!] = (excludedByReason[c.reason!] ?? 0) + 1;
    } else if (!watchlist.has(p.slug) && VERSIONED.test(p.name) && tokenizedNames.has(baseName(p.name).toLowerCase())) {
      // A versioned deployment of a parent that records a token is the parent's product, not a launch.
      excludedByReason['parent-records-token'] = (excludedByReason['parent-records-token'] ?? 0) + 1;
    } else {
      candidates.push(p);
      caveats.set(p.slug, c.caveat);
    }
  }

  const { kept, merged } = mergeVersions(candidates, watchlist);
  if (merged > 0) excludedByReason['version-merged'] = merged;
  const excluded = Object.values(excludedByReason).reduce((a, b) => a + b, 0);
  // Rebuild in sorted-key order: insertion order follows the snapshot's row order, and the output
  // must be byte-identical whatever order the input arrives in.
  const excludedByReasonSorted: Record<string, number> = {};
  for (const reason of Object.keys(excludedByReason).sort()) excludedByReasonSorted[reason] = excludedByReason[reason]!;

  const scored = kept.map((p) => {
    const v = valueProtocol(p, snapshot.as_of, book);
    const plan = farmPlan(p, v.age_days);
    return { p, v, plan };
  });
  scored.sort((a, b) => b.v.implied_value_usd - a.v.implied_value_usd || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));

  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.v.age_days,
    implied_value_usd: s.v.implied_value_usd,
    implied_low_usd: s.v.low_usd,
    implied_high_usd: s.v.high_usd,
    peer_median_multiple: s.v.peer_median,
    peer_p25_multiple: s.v.peer_p25,
    peer_p75_multiple: s.v.peer_p75,
    multiple_applied: s.v.multiple_applied,
    multiple_basis: s.v.basis,
    basis_label: s.v.basis_label,
    family: familyOf(s.p.category),
    peer_count: s.v.peer_count,
    confidence: s.v.confidence,
    growth_pct: s.v.growth_pct,
    growth_multiplier: s.v.growth_multiplier,
    maturity_multiplier: s.v.maturity_multiplier,
    watchlist: watchlist.has(s.p.slug),
    caveat: caveats.get(s.p.slug) ?? null,
    farm_summary: s.plan.summary,
    farm_steps: s.plan.steps,
  }));

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : 1))
    .slice(0, 40)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
      multiple: p.tvl_usd > 0 ? Math.round((p.mcap_usd! / p.tvl_usd) * 1e4) / 1e4 : null,
    }));

  const reconciliation: Reconciliation = {
    protocols: snapshot.protocols.length,
    tokenized,
    candidates: candidates.length,
    ranked: board.length,
    excluded,
    excluded_by_reason: excludedByReasonSorted,
    watchlist_size: snapshot.watchlist.length,
    watchlist_covered: board.filter((r) => r.watchlist).length,
    low_confidence: board.filter((r) => r.confidence === 'low').length,
    cooling: board.filter((r) => r.change_7d !== null && r.change_7d <= -25).length,
  };

  const peersByCategory: Record<string, Peer[]> = {};
  for (const [category, list] of book.peersByCategory) peersByCategory[category] = list;
  const peersByFamily: Record<string, Peer[]> = {};
  for (const [fam, list] of familyPeers(snapshot)) peersByFamily[fam] = list;

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    reconciliation,
    rows: board,
    live,
    peers_by_category: peersByCategory,
    peers_by_family: peersByFamily,
  };
  return { board, radar };
}

/** Why a board is not one the gate will take, or null. Mirrors the gate's board rows one by one. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const inSnapshot = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of board) {
    if (!inSnapshot.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
    if (seen.has(r.slug)) return `${r.slug} appears twice`;
    seen.add(r.slug);
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) return 'every row shares one implied value: not a ranking';
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  return null;
}

/** The reconciliation must close: every protocol counted once. Null when it closes, else the gap. */
export function reconciliationIssue(radar: RadarData): string | null {
  const r = radar.reconciliation;
  const accounted = r.tokenized + r.ranked + r.excluded;
  if (accounted !== r.protocols) return `reconciliation counts ${accounted} of ${r.protocols} protocols`;
  if (r.watchlist_covered !== r.watchlist_size) return `watchlist covered ${r.watchlist_covered} of ${r.watchlist_size}`;
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
