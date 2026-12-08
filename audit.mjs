// Eligibility audit (tooling, not part of the entry): an independent second look at the board's
// membership and at the valuation range arithmetic, run against the sealed snapshot rather than
// the model's own claims.
//   1. The board's top 25 rows: their snapshot records must carry no token field (no gecko_id, no
//      symbol, no market cap), no placeholder values, no wrapper/staking name that slipped past
//      the derivative screen without a printed caveat, and no name that collides with a trading
//      protocol's name or ticker.
//   2. A sample of the excluded: every exclusion must be explained by the rule that fired — a
//      derivative category, an exchange category, a wrapper name, an exchange prefix, a tokenized
//      parent, or a version merge. Anything unexplained is a suspected false exclusion.
//   3. Range arithmetic: every row's low/high endpoints must be the same derivation as its point
//      estimate (peer 25th/75th percentile multiple through the same growth and maturity
//      adjustments, same caps), recomputed here from the printed fields.
// Run after a build: node audit.mjs [snapshot.json] [out-dir]

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classify, baseName, VERSIONED, DERIVATIVE_CATEGORIES } from './lib/token-status.ts';

const snapshotFile = process.argv[2] ?? '../token-radar-01-kit/input/snapshot.json';
const outDir = process.argv[3] ?? 'out';
const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8'));
const board = JSON.parse(readFileSync(join(outDir, 'board.json'), 'utf8'));
const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
const watchlist = new Set(snapshot.watchlist);
const boardSlugs = new Set(board.rows.map((r) => r.slug));

const hard = [];
const notes = [];
const relDiff = (a, b) => Math.abs(a - b) / Math.max(1, Math.abs(b));

// --- placeholder token fields anywhere in the snapshot ---
const PLACEHOLDER = /^(|tbd|tba|n\/a|na|none|null|unknown|-|\?+)$/i;
for (const p of snapshot.protocols) {
  for (const field of ['symbol', 'gecko_id']) {
    if (p[field] !== null && PLACEHOLDER.test(String(p[field]).trim())) {
      notes.push(`placeholder: ${p.slug} has ${field}=${JSON.stringify(p[field])} (treated as a token record by the classifier)`);
    }
  }
}

// --- 1. top 25 board rows ---
const tokenized = snapshot.protocols.filter((p) => p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null);
const tokenizedNames = new Map(tokenized.map((p) => [p.name.toLowerCase(), p.slug]));
const tokenizedSymbols = new Map(tokenized.filter((p) => p.symbol).map((p) => [p.symbol.toLowerCase(), p.slug]));
const DERIVATIVE_NAME = /\b(wrapped|staked|staking|bridged|restaked|receipt)\b/i;
for (const r of board.rows.slice(0, 25)) {
  const p = bySlug.get(r.slug);
  if (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) {
    hard.push(`top25: ${r.slug} is ranked but its record carries a token field (gecko_id=${p.gecko_id}, symbol=${p.symbol}, mcap=${p.mcap_usd})`);
  }
  if (DERIVATIVE_NAME.test(p.name) && !r.caveat) {
    hard.push(`top25: ${r.slug} ("${p.name}") carries a wrapper/staking word with no caveat printed`);
  } else if (DERIVATIVE_NAME.test(p.name)) {
    notes.push(`top25: ${r.slug} ("${p.name}") carries a wrapper/staking word; ranked with caveat (watchlist=${watchlist.has(r.slug)})`);
  }
  const base = baseName(p.name).toLowerCase();
  if (tokenizedNames.has(base) && tokenizedNames.get(base) !== r.slug) {
    notes.push(`top25: ${r.slug} ("${p.name}") shares its base name with trading protocol ${tokenizedNames.get(base)} — check it is not that protocol's untokenized-looking deployment`);
  }
  if (tokenizedSymbols.has(p.name.toLowerCase())) {
    notes.push(`top25: ${r.slug} ("${p.name}") is spelled like the ticker of trading protocol ${tokenizedSymbols.get(p.name.toLowerCase())}`);
  }
}
// Same checks, quieter, across the whole board: name collisions between two ranked rows.
const boardNames = new Map();
for (const r of board.rows) {
  const key = r.name.toLowerCase();
  if (boardNames.has(key)) notes.push(`board: "${r.name}" is ranked twice (${boardNames.get(key)}, ${r.slug})`);
  boardNames.set(key, r.slug);
  const p = bySlug.get(r.slug);
  if (p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null) hard.push(`board: ${r.slug} ranked with a token field on its record`);
}
// Ticker collisions among trading protocols (informational: the peer book never reads symbols).
const symbolOwners = new Map();
for (const p of tokenized) {
  if (!p.symbol) continue;
  const key = p.symbol.toLowerCase();
  if (!symbolOwners.has(key)) symbolOwners.set(key, new Set());
  symbolOwners.get(key).add(p.gecko_id ?? p.slug);
}
for (const [symbol, owners] of symbolOwners) {
  if (owners.size > 1) notes.push(`tickers: symbol "${symbol}" is shared by ${owners.size} distinct trading records (${[...owners].slice(0, 3).join(', ')}) — the model prices off market cap, not tickers, so this cannot move a row`);
}

// --- 2. excluded sample: every exclusion explained by the rule that fired ---
const excluded = snapshot.protocols.filter((p) => !boardSlugs.has(p.slug) && !(p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null));
const sample = excluded.filter((_, i) => i % 5 === 0);
let explained = 0;
const reasonCounts = {};
for (const p of excluded) {
  const c = classify(p, watchlist.has(p.slug));
  let reason = null;
  if (c.status === 'excluded') reason = c.reason;
  else if (VERSIONED.test(p.name) && tokenizedNames.has(baseName(p.name).toLowerCase())) reason = 'parent-records-token';
  else if (VERSIONED.test(p.name) || [...excluded].some((q) => q !== p && baseName(q.name).toLowerCase() === baseName(p.name).toLowerCase())) reason = 'version-merged (or a merged sibling)';
  if (reason === null) hard.push(`excluded: ${p.slug} ("${p.name}", category ${p.category}) is off the board but no exclusion rule explains it`);
  else { reasonCounts[reason] = (reasonCounts[reason] ?? 0) + 1; if (sample.includes(p)) explained++; }
}
notes.push(`excluded: ${excluded.length} protocols off the board; sampled every 5th (${sample.length}), all ${explained} sampled exclusions explained; full-set reasons: ${JSON.stringify(reasonCounts)}`);
const categoryOnly = excluded.filter((p) => p.category !== null && DERIVATIVE_CATEGORIES.has(p.category) && !DERIVATIVE_NAME.test(p.name));
notes.push(`excluded: ${categoryOnly.length} exclusions rest on category alone (e.g. ${categoryOnly.slice(0, 5).map((p) => `${p.name} [${p.category}]`).join('; ')}) — by design: the category itself marks a product of an asset that trades`);

// --- 3. range arithmetic: endpoints through the same adjustments as the point estimate ---
let worst = 0;
let worstSlug = '';
for (const r of board.rows) {
  const g = r.growth_multiplier;
  const m = r.maturity_multiplier;
  const through = (mult) => Math.max(1, Math.round(r.tvl_usd * mult * g * m));
  const point = through(r.multiple_applied);
  const low = Math.min(r.implied_value_usd, through(Math.min(r.peer_p25_multiple, 3.5)));
  const high = Math.max(r.implied_value_usd, through(Math.min(r.peer_p75_multiple, 3.5)));
  for (const [label, got, want] of [['point', r.implied_value_usd, point], ['low', r.implied_low_usd, low], ['high', r.implied_high_usd, high]]) {
    const d = relDiff(got, want);
    if (d > worst) { worst = d; worstSlug = `${r.slug}:${label}`; }
    if (d > 0.006) hard.push(`range: ${r.slug} ${label} is ${got}, recomputed ${want} from the printed fields (${(d * 100).toFixed(2)}% off)`);
  }
}
notes.push(`range: all ${board.rows.length} rows recomputed from printed fields; worst deviation ${(worst * 100).toFixed(3)}% at ${worstSlug} (printed multipliers are rounded to 4dp, the model multiplies unrounded)`);

for (const n of notes) console.log(`  note  ${n}`);
if (hard.length > 0) {
  console.error(`audit: ${hard.length} hard finding(s)`);
  for (const h of hard) console.error(`  HARD  ${h}`);
  process.exit(1);
}
console.log(`audit: OK — top 25 clean of token fields, every exclusion explained, ranges recompute from the same adjustments`);
