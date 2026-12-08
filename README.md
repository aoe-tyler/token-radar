# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/aoe-tyler/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/aoe-tyler/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A radar for crypto protocols that have not issued a token yet. It reads a
sealed snapshot of every protocol DefiLlama tracks (758 protocols with at
least $5M TVL, as of 2026-11-14), works out which ones still record no
token — and are not a wrapped, staked or otherwise derivative product of
one that trades — and ranks them by what a launch would be worth, each
with the steps to farm it.

## How the board is built

- **Token status** — a protocol counts as tokenized when the snapshot
  records a CoinGecko id, a symbol or a market cap for it. Of the 342
  protocols with no token on record, 143 are excluded with a stated
  reason (derivative categories such as liquid staking and restaking,
  centralised exchanges, derivative names, version deployments of a
  tokenized parent). The ranked board holds 199 protocols, and the
  kit's 40-protocol watchlist is covered in full; the counts reconcile
  (416 tokenized + 199 ranked + 143 excluded = 758).
- **Implied value** — each protocol's TVL is multiplied by the median
  market-cap/TVL multiple of already-tokenized peers in its category
  (family pool when a category has fewer than four peers, global median
  as a last resort; categories outside the named families skip the
  family step — their residual pool mixes unlike businesses, so those
  rows price off the whole market), then adjusted for growth and
  maturity. Read it as a
  peer-implied circulating market-cap proxy: it is not an FDV estimate
  and not a prediction that a token will launch. The board shows the
  point estimate as a scenario value with the peer multiple scenario
  range (the peer 25–75th percentiles carried through the same formula —
  peer dispersion, not a confidence interval), the peer count and a
  confidence grade. The growth and maturity adjustments are modelling
  assumptions; each detail view also shows the rank the peer multiple
  alone would give, and a category-relative 7-day momentum percentile
  is displayed for context (it does not enter the valuation).
- **Farm plans** — five steps per protocol that separate what the
  snapshot records from what it cannot: the recorded evidence, what to
  verify first, an optional genuine-use action, the category-specific
  risk and exit check, and the uncertainties. No reward, points
  programme or campaign is assumed anywhere: the snapshot records no
  campaign status, and costs are left for the reader to check live
  rather than invented here.

## Layout

- `main.ts` — the entry program: reads the snapshot, writes `board.json`,
  the dashboard data and `dossier.json` (via the kit's
  `vendor/makefun-board.ts`, unchanged)
- `lib/` — the model: `token-status.ts` (classification and exclusions),
  `valuation.ts` (peer multiples and scenarios), `farm-plans.ts`,
  `ranker.ts`, `types.ts`
- `dashboard/` — the static board: ranked table, per-protocol detail
  view and live filters, no network requests
- `screenshots/` — the board, a detail view and a filtered view, as
  rendered by the dashboard itself

Entry for the make.fun bounty: https://make.fun/bounty/token-radar-01
