// Independent validation of the built board, written against the gate's stated rules rather than
// the model's own self-checks:
//   1. Read back out/board.json and verify it as a file: unique slugs, contiguous ranks,
//      non-increasing implied values, every watchlist slug present, farm steps inside the
//      character caps, every printed number finite, every point estimate inside its own range,
//      baseline ranks a permutation, reconciliation counts that add up to the snapshot total.
//   2. Shuffle test: rebuild from a snapshot whose protocol order is shuffled (fixed seed) and
//      require byte-identical board.json and data.js — the model must not depend on input order
//      or the clock, in any of its outputs.
// Run after main.ts: node validate.mjs [snapshot.json] [out-dir]

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const snapshotFile = process.argv[2] ?? '../token-radar-01-kit/input/snapshot.json';
const outDir = process.argv[3] ?? 'out';
const snapshot = JSON.parse(readFileSync(snapshotFile, 'utf8'));
const board = JSON.parse(readFileSync(join(outDir, 'board.json'), 'utf8'));

const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

// --- 1. read-back checks on the serialized board ---
const rows = board.rows;
check(Array.isArray(rows) && rows.length >= 100, `rows: expected >= 100, got ${rows?.length}`);
check(new Set(rows.map((r) => r.slug)).size === rows.length, 'rows: duplicate slugs');
check(rows.every((r, i) => r.rank === i + 1), 'rows: ranks are not 1..N contiguous');
check(rows.every((r, i) => i === 0 || rows[i - 1].implied_value_usd >= r.implied_value_usd), 'rows: implied values not non-increasing');
const watchlist = new Set(snapshot.watchlist);
check(snapshot.watchlist.every((slug) => rows.some((r) => r.slug === slug)), 'rows: a watchlist slug is missing');
check(rows.filter((r) => r.watchlist).length === snapshot.watchlist.length, 'rows: watchlist flags do not match the snapshot watchlist');
const FINITE_FIELDS = ['tvl_usd', 'implied_value_usd', 'implied_low_usd', 'implied_high_usd', 'peer_median_multiple', 'peer_p25_multiple', 'peer_p75_multiple', 'multiple_applied', 'growth_multiplier', 'maturity_multiplier'];
for (const r of rows) {
  check(Number.isFinite(r.implied_value_usd) && r.implied_value_usd > 0, `${r.slug}: implied value not positive and finite`);
  check(Number.isFinite(r.tvl_usd) && r.tvl_usd > 0, `${r.slug}: TVL not positive and finite`);
  for (const f of FINITE_FIELDS) check(Number.isFinite(r[f]), `${r.slug}: ${f} is not finite (${r[f]})`);
  check(r.change_7d === null || Number.isFinite(r.change_7d), `${r.slug}: change_7d is neither null nor finite`);
  check(r.age_days === null || (Number.isFinite(r.age_days) && r.age_days >= 0), `${r.slug}: age_days is neither null nor a non-negative number`);
  check(r.implied_low_usd <= r.implied_value_usd && r.implied_value_usd <= r.implied_high_usd, `${r.slug}: point estimate outside its own range`);
  check(r.momentum_pct === null || (Number.isInteger(r.momentum_pct) && r.momentum_pct >= 0 && r.momentum_pct <= 100), `${r.slug}: momentum_pct is neither null nor a percentile (${r.momentum_pct})`);
  check(Number.isInteger(r.momentum_n) && r.momentum_n >= 0, `${r.slug}: momentum_n is not a non-negative count`);
  check(r.momentum_pct === null || r.momentum_n >= 8, `${r.slug}: momentum scored on fewer than 8 category records`);
  check(Array.isArray(r.farm_steps) && r.farm_steps.length === 5, `${r.slug}: farm_steps is not 5 steps`);
  for (const step of r.farm_steps ?? []) {
    check(typeof step === 'string' && step.length >= 20 && step.length <= 600, `${r.slug}: a farm step is outside 20-600 chars (${step?.length})`);
  }
}
// Baseline ranks (adjustments set to 1) must be a permutation of 1..N, like the ranks themselves.
check(new Set(rows.map((r) => r.baseline_rank)).size === rows.length && rows.every((r) => r.baseline_rank >= 1 && r.baseline_rank <= rows.length), 'rows: baseline ranks are not a permutation of 1..N');
// The board's farm line is generated per protocol (its own name, product surface and home chain):
// the top 30 rows must not repeat one another's line.
const top30 = rows.slice(0, 30);
check(new Set(top30.map((r) => r.farm_summary)).size === top30.length, 'rows: farm summaries repeat within the top 30');

const rec = board.reconciliation;
const excludedTotal = Object.values(rec.excluded_by_reason).reduce((a, n) => a + n, 0);
check(rec.tokenized + rec.ranked + rec.excluded === rec.protocols, 'reconciliation: tokenized + ranked + excluded != protocols');
check(excludedTotal === rec.excluded, 'reconciliation: excluded_by_reason does not sum to excluded');
check(rec.protocols === snapshot.protocols.length, 'reconciliation: protocol total does not match the snapshot');
check(rec.ranked === rows.length, 'reconciliation: ranked count does not match the rows in the file');
check(rec.ranked + (rec.excluded_by_reason['version-merged'] ?? 0) === rec.candidates, 'reconciliation: ranked + version-merged != candidates');

// --- 2. shuffle test ---
const shuffled = JSON.parse(JSON.stringify(snapshot));
let seed = 42;
const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let i = shuffled.protocols.length - 1; i > 0; i--) {
  const j = Math.floor(rand() * (i + 1));
  [shuffled.protocols[i], shuffled.protocols[j]] = [shuffled.protocols[j], shuffled.protocols[i]];
}
const tmp = join(tmpdir(), 'token-radar-shuffle');
mkdirSync(tmp, { recursive: true });
const shuffledFile = join(tmp, 'snapshot.json');
writeFileSync(shuffledFile, JSON.stringify(shuffled));
execFileSync('node', ['main.ts', '--input', shuffledFile, '--output', join(tmp, 'out')], { stdio: 'pipe' });
const rebuilt = readFileSync(join(tmp, 'out', 'board.json'));
const original = readFileSync(join(outDir, 'board.json'));
check(rebuilt.equals(original), 'shuffle: board.json differs when the input order is shuffled');
const rebuiltData = readFileSync(join(tmp, 'out', 'data.js'));
const originalData = readFileSync(join(outDir, 'data.js'));
check(rebuiltData.equals(originalData), 'shuffle: data.js differs when the input order is shuffled');

if (failures.length > 0) {
  console.error(`validate: ${failures.length} failure(s)`);
  for (const f of failures.slice(0, 20)) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`validate: OK — ${rows.length} rows read back clean; every number finite; reconciliation adds up; shuffled rebuild is byte-identical in board.json and data.js`);
