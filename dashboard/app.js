// Token Launch Radar page: renders window.RADAR (written beside this page by main.ts) as a
// sortable, filterable board with a detail view per protocol and a separate view of the protocols
// whose tokens already trade. No fetch, no framework, no network: the data script is the page's
// only input. The opening state can be pinned with query parameters (?category=Dexs&slug=…),
// which is how the entry's screenshots were taken.

const RADAR = window.RADAR;
const ROWS = RADAR.rows;
const bySlug = new Map(ROWS.map((r) => [r.slug, r]));

/** $1.23B, $456.7M, $789K, $999: compact dollars that stay readable in a dense table. */
function fmtUSD(v) {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${v}`;
}
/** Whole dollars with commas, for the detail view's derivation table. */
function fmtFull(v) {
  return `$${Math.round(v).toLocaleString('en-US')}`;
}
/** A signed percent, or an em dash when the record reports none. */
function fmtPct(v) {
  if (v === null || v === undefined) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
}
/** Escape a data string for HTML text. */
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
/** The display word for a confidence level, used wherever the level is printed as text. */
function confWord(level) {
  return level === 'high' ? 'High' : level === 'med' ? 'Medium' : 'Low';
}
/** The three-segment confidence bar: high fills 3, medium 2, low 1, coloured by level. */
function confBar(level) {
  const filled = level === 'high' ? 3 : level === 'med' ? 2 : 1;
  const cls = level === 'high' ? 'on-h' : level === 'med' ? 'on-m' : 'on-l';
  let bars = '';
  for (let i = 0; i < 3; i++) bars += `<i class="${i < filled ? cls : ''}"></i>`;
  return `<span class="confbar">${bars}</span><span class="conf-label">${confWord(level)}</span>`;
}

/** The page state: filters, sort, view, and the open protocol if any. */
const state = { view: 'board', q: '', category: '', chain: '', conf: '', watchOnly: false, sort: 'implied', slug: null };

/** Pin the opening state from the query string (used for the screenshots; harmless in a browser). */
function stateFromUrl() {
  const u = new URLSearchParams(location.search);
  if (u.get('view') === 'live') state.view = 'live';
  // Pin only values the controls themselves offer: an unknown sort key would break the
  // comparator lookup, and an unknown filter value would silently match nothing while the
  // control falls back to "All". Anything unrecognised falls back to the default state.
  const categories = new Set(ROWS.map((r) => r.category).filter(Boolean));
  const chains = new Set(ROWS.flatMap((r) => r.chains));
  const pick = (v, ok) => (v !== null && ok(v) ? v : '');
  state.category = pick(u.get('category'), (v) => categories.has(v));
  state.chain = pick(u.get('chain'), (v) => chains.has(v));
  state.conf = pick(u.get('conf'), (v) => ['high', 'med', 'low'].includes(v));
  state.q = u.get('q') ?? '';
  state.watchOnly = u.get('watchlist') === '1';
  state.sort = ['implied', 'tvl', 'change', 'age'].includes(u.get('sort')) ? u.get('sort') : 'implied';
  state.slug = u.get('slug');
}

/** Fill a select with options, keeping the current choice. */
function fillSelect(el, values, current, allLabel) {
  el.innerHTML = `<option value="">${allLabel}</option>` + values.map((v) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(v)}</option>`).join('');
}

/** The header stat strip: the reconciliation, printed where a reader lands. */
function renderStats() {
  const r = RADAR.reconciliation;
  const stats = [
    [r.protocols, 'protocols tracked'],
    [r.protocols - r.tokenized, 'record no token'],
    [r.ranked, 'ranked on the board'],
    [RADAR.as_of, 'evaluation snapshot'],
  ];
  document.getElementById('stats').innerHTML = stats.map(([v, label]) => `<div class="stat"><b>${v}</b><span>${label}</span></div>`).join('');
}

/** The rows the current filters admit, in the current sort. */
function visibleRows() {
  const q = state.q.trim().toLowerCase();
  const rows = ROWS.filter((r) =>
    (state.category === '' || r.category === state.category) &&
    (state.chain === '' || r.chains.includes(state.chain)) &&
    (state.conf === '' || r.confidence === state.conf) &&
    (!state.watchOnly || r.watchlist) &&
    (q === '' || r.name.toLowerCase().includes(q) || r.slug.includes(q)));
  const key = {
    implied: (r) => -r.implied_value_usd,
    tvl: (r) => -r.tvl_usd,
    change: (r) => -(r.change_7d ?? -Infinity),
    age: (r) => -(r.age_days ?? -1),
  }[state.sort];
  return rows.sort((a, b) => key(a) - key(b) || a.rank - b.rank);
}

/** The active-filter pills and the result count above the board. */
function renderPills(rows) {
  const shown = rows.length;
  const pills = [];
  if (state.category) pills.push(`Category <b>${esc(state.category)}</b>`);
  if (state.chain) pills.push(`Chain <b>${esc(state.chain)}</b>`);
  if (state.conf) pills.push(`Confidence <b>${esc(state.conf)}</b>`);
  if (state.watchOnly) pills.push('<b>Watchlist only</b>');
  if (state.q) pills.push(`Search <b>${esc(state.q)}</b>`);
  if (state.sort !== 'implied') pills.push(`Sorted by <b>${esc(state.sort)}</b>`);
  let html = `<span class="count">Showing <b>${shown}</b> / ${ROWS.length} ranked</span>` + pills.map((p) => `<span class="pill">${p}</span>`).join('');
  if (pills.length > 0) {
    const totalTvl = rows.reduce((a, r) => a + r.tvl_usd, 0);
    // The standard median: the middle value, or the mean of the two middle values on an
    // even count. An empty result set has no median, and says so instead of showing $0.
    const byImplied = [...rows].sort((a, b) => a.implied_value_usd - b.implied_value_usd);
    const mid = Math.floor(byImplied.length / 2);
    const medianImplied = byImplied.length === 0 ? null
      : byImplied.length % 2 === 1 ? byImplied[mid].implied_value_usd
      : (byImplied[mid - 1].implied_value_usd + byImplied[mid].implied_value_usd) / 2;
    html += `<span class="count">· combined TVL <b>${fmtUSD(totalTvl)}</b> · median implied <b>${medianImplied === null ? '—' : fmtUSD(medianImplied)}</b> · ranks shown are global board ranks</span>`;
  }
  document.getElementById('pills').innerHTML = html;
}

/** The coverage account under the board's pills: where every protocol in the snapshot went. */
function renderCoverage() {
  const r = RADAR.reconciliation;
  const labels = {
    'derivative-category': 'wrapped, staked or bridged products of assets that trade',
    'exchange': 'exchanges',
    'derivative-name': 'wrapper or staking names',
    'exchange-product': 'exchange products',
    'version-merged': 'versioned deployments merged into a parent',
    'parent-records-token': 'versions of parents that record a token',
  };
  const parts = Object.entries(r.excluded_by_reason).map(([reason, n]) => `${n} ${labels[reason] ?? reason}`);
  const famCounts = {};
  for (const row of ROWS.filter((row) => row.rank <= 20)) famCounts[row.family] = (famCounts[row.family] ?? 0) + 1;
  const [topFam, topFamN] = Object.entries(famCounts).sort((a, b) => b[1] - a[1])[0];
  document.getElementById('coverage').innerHTML =
    `Coverage: <b>${r.protocols}</b> protocols with TVL at or above the ${fmtUSD(RADAR.floor_usd)} snapshot floor = <b>${r.tokenized}</b> already trading + <b>${r.ranked}</b> ranked + <b>${r.excluded}</b> not ranked (${parts.join(' · ')}). ` +
    `Confidence: <b>high</b> a deep peer set, <b>med</b> a workable one, <b>low</b> thin peers or a peer range past twenty to one; bridge, derivatives and aggregator rows, and any row priced off the whole market, sit one grade lower — the snapshot carries no fee or revenue figures for them. ` +
    `Concentration: <b>${topFamN} of the top 20</b> rows by global rank are priced off the <b>${esc(topFam)}</b> peer family.`;
}

/** One board row. */
function boardRowHtml(r) {
  const chains = r.chains.length === 0 ? '—' : `${esc(r.chains[0])}${r.chains.length > 1 ? ` +${r.chains.length - 1}` : ''}`;
  const chg = r.change_7d === null ? '' : r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : '';
  return `<tr data-slug="${esc(r.slug)}">
    <td class="rank">${r.rank}</td>
    <td class="proto"><b>${esc(r.name)}</b>${r.watchlist ? '<span class="wl">◆ watchlist</span>' : ''}<span class="sub">${esc(r.slug)} · ${chains}</span></td>
    <td><span class="chip">${esc(r.category ?? 'Uncategorised')}</span></td>
    <td class="n">${fmtUSD(r.tvl_usd)}</td>
    <td class="n ${chg}">${fmtPct(r.change_7d)}${r.momentum_pct !== null ? `<span class="basis">p${r.momentum_pct} · n=${r.momentum_n}</span>` : ''}</td>
    <td class="imp">${fmtUSD(r.implied_value_usd)}<span class="basis">${esc(r.basis_label.replace(' peers', ''))} · ${r.peer_count} peers</span></td>
    <td class="n range">${fmtUSD(r.implied_low_usd)} – ${fmtUSD(r.implied_high_usd)}</td>
    <td class="n">${(r.implied_value_usd / r.tvl_usd).toFixed(2)}×</td>
    <td>${confBar(r.confidence)}</td>
    <td class="farm">${esc(r.farm_summary)}</td>
  </tr>`;
}

/** The board: table plus pills, or the detail view when a protocol is open. */
function renderBoard() {
  const rows = visibleRows();
  document.getElementById('rows').innerHTML = rows.map(boardRowHtml).join('');
  document.getElementById('empty').hidden = rows.length > 0;
  renderPills(rows);
  for (const tr of document.querySelectorAll('#rows tr')) {
    tr.addEventListener('click', () => openDetail(tr.dataset.slug));
  }
}

/** The already-trading view: the market's own values, and the peer book's source. */
function renderLive() {
  document.getElementById('live-rows').innerHTML = RADAR.live.map((r) => `<tr>
    <td class="proto"><b>${esc(r.name)}</b><span class="sub">${esc(r.slug)}</span></td>
    <td><span class="chip">${esc(r.category ?? 'Uncategorised')}</span></td>
    <td class="n">${fmtUSD(r.mcap_usd)}</td>
    <td class="n">${fmtUSD(r.tvl_usd)}</td>
    <td class="n">${r.multiple === null ? '—' : `${r.multiple.toFixed(2)}×`}</td>
    <td class="n ${r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : ''}">${fmtPct(r.change_7d)}</td>
  </tr>`).join('');
}

/**
 * The peer comparison for a detail view: the pool that actually priced the row — its category
 * pool on a category basis, its family pool on a family basis — drawn from the same screened,
 * deduplicated peer book as the price itself. The four shown are illustrative examples nearest
 * the pool's median, never the pool itself; the note says which, and how large the pool is.
 */
function peersFor(row) {
  if (row.multiple_basis === 'category') {
    return { peers: RADAR.peers_by_category[row.category] ?? [], note: `Illustrative examples from the pool that priced this row: the four ${row.category} peers nearest its median multiple. The full pool holds ${row.peer_count} peers; these four are not it.` };
  }
  if (row.multiple_basis === 'family') {
    return { peers: RADAR.peers_by_family[row.family] ?? [], note: `Illustrative examples from the pool that priced this row: the four ${row.family} family peers nearest its median multiple. The full pool holds ${row.peer_count} peers; these four are not it.` };
  }
  return { peers: RADAR.peers_by_family[row.family] ?? [], note: `This row was priced off the eligible trading peer pool — every screened, token-deduplicated protocol in the snapshot whose token trades. Shown for context only: the four ${row.family} family peers nearest their median — illustrative, not the pool behind the price.` };
}

/** The board's chrome (controls, pills, coverage line) belongs to the board, not to a detail view. */
function setBoardChrome(visible) {
  document.getElementById('controls').style.display = visible ? '' : 'none';
  document.getElementById('pills').style.display = visible ? '' : 'none';
  document.getElementById('coverage').style.display = visible ? '' : 'none';
}

/** Open one protocol's detail view. */
function openDetail(slug) {
  state.slug = slug;
  renderDetail();
  document.getElementById('board-view').hidden = true;
  document.getElementById('live-view').hidden = true;
  document.getElementById('detail-view').hidden = false;
  setBoardChrome(false);
  window.scrollTo(0, 0);
}

/** Close the detail view, back to the board as it was. */
function closeDetail() {
  state.slug = null;
  document.getElementById('detail-view').hidden = true;
  setBoardChrome(true);
  showView(state.view);
}

/** The detail view: derivation first, then peers, plan and doubts. */
function renderDetail() {
  const r = bySlug.get(state.slug);
  if (!r) return closeDetail();
  const { peers, note } = peersFor(r);
  const risks = [];
  if (r.caveat) risks.push(esc(r.caveat));
  if (r.change_7d !== null && r.change_7d <= -25) risks.push(`TVL fell ${Math.abs(r.change_7d).toFixed(1)}% in the seven days to the snapshot: check the protocol is still operating before farming it.`);
  if (r.confidence === 'low') risks.push('Low confidence: the peer set behind this price is thin or its range runs wide, so treat the implied value as an order of magnitude, not a target.');
  risks.push('The snapshot records no token for this protocol; that is DefiLlama’s record speaking, and a token the record does not carry would change this row entirely.');
  risks.push('Campaign and token status beyond the snapshot are unverified, and no reward is assumed. The plan builds a genuine usage record only.');
  document.getElementById('detail-view').innerHTML = `
    <button class="back" id="back" type="button">← Back to the board</button>
    <div class="detail-head">
      <h2>${esc(r.name)}${r.watchlist ? '<span class="wl">◆ house watchlist</span>' : ''}</h2>
      <p class="sub">${esc(r.slug)} · ${esc(r.category ?? 'Uncategorised')} · ${r.chains.map(esc).join(', ') || 'no chains recorded'} · listed since ${r.listed_at ?? '—'} · rank #${r.rank} of ${ROWS.length}</p>
      <p class="why"><b>Why rank #${r.rank}:</b> ${fmtUSD(r.implied_value_usd)} peer-implied circulating cap = ${fmtUSD(r.tvl_usd)} TVL × ${r.multiple_applied.toFixed(2)}× (${esc(r.basis_label)} median) × ${r.growth_multiplier.toFixed(3)} growth × ${r.maturity_multiplier.toFixed(3)} maturity. The hypothetical asset is a governance token for ${esc(r.name)}; anything it already issues or manages — a stablecoin, a vault share — is not that token.</p>
    </div>
    <div class="kv">
      <div class="stat"><b>${fmtUSD(r.tvl_usd)}</b><span>TVL</span></div>
      <div class="stat"><b>${fmtPct(r.change_7d)}</b><span>TVL, 7 days</span></div>
      <div class="stat"><b>${fmtUSD(r.implied_value_usd)}</b><span>Peer-implied circulating cap</span></div>
      <div class="stat"><b>${r.age_days === null ? '—' : `${r.age_days}d`}</b><span>Run with no token</span></div>
    </div>
    <div class="detail-grid">
      <div class="card">
        <h3>How the peer-implied cap is derived</h3>
        <table>
          <tr><td>TVL (snapshot)</td><td class="v">${fmtFull(r.tvl_usd)}</td></tr>
          <tr><td>Peer multiple applied — ${esc(r.basis_label)}, ${r.peer_count} peers (median ${r.peer_median_multiple.toFixed(2)}×${r.peer_median_multiple !== r.multiple_applied ? `, capped at ${r.multiple_applied.toFixed(2)}×` : ''})</td><td class="v">${r.multiple_applied.toFixed(3)}×</td></tr>
          ${r.growth_multiplier === 1 ? '' : `<tr><td>Growth adjustment (7d ${fmtPct(r.growth_pct)})</td><td class="v">×${r.growth_multiplier.toFixed(3)}</td></tr>`}
          ${r.maturity_multiplier === 1 ? '' : `<tr><td>Maturity adjustment (${r.age_days === null ? 'age unknown' : `${r.age_days} days, no token`})</td><td class="v">×${r.maturity_multiplier.toFixed(3)}</td></tr>`}
          <tr class="total"><td>Peer-implied circulating market cap</td><td class="v">${fmtFull(r.implied_value_usd)}</td></tr>
          <tr><td>Peer multiple scenario range (25th–75th percentile)</td><td class="v">${fmtFull(r.implied_low_usd)} – ${fmtFull(r.implied_high_usd)}</td></tr>
          <tr><td>Confidence</td><td class="v">${confWord(r.confidence)}</td></tr>
          <tr><td>Rank on the peer multiple alone (adjustments at ×1)</td><td class="v">#${r.baseline_rank} of ${ROWS.length}</td></tr>
          <tr><td>7-day momentum within ${esc(r.category ?? 'its category')}</td><td class="v">${r.change_7d === null ? 'no 7-day change recorded' : r.momentum_pct === null ? `only ${r.momentum_n} records report one — too few to place` : `p${r.momentum_pct} of ${r.momentum_n} records · display only`}</td></tr>
        </table>
        <p class="note">The growth and maturity adjustments are modeling assumptions, not relationships the snapshot establishes; they are bounded by design — growth ×0.88 to ×1.24, maturity ×0.80 to ×1.00. On the peer multiple alone this row would rank #${r.baseline_rank}; the two adjustments together ${r.baseline_rank === r.rank ? 'leave it exactly there' : r.baseline_rank > r.rank ? `lift it ${r.baseline_rank - r.rank} place${r.baseline_rank - r.rank === 1 ? '' : 's'}` : `cost it ${r.rank - r.baseline_rank} place${r.rank - r.baseline_rank === 1 ? '' : 's'}`}. The range is a peer multiple scenario range — cross-sectional peer dispersion carried through the same formula, not a confidence interval.</p>
      </div>
      <div class="card">
        <h3>Peers whose tokens already trade</h3>
        <table>
          <tr><th>Protocol</th><th style="text-align:right">Market cap</th><th style="text-align:right">TVL</th><th style="text-align:right">×TVL</th></tr>
          ${peers.map((p) => `<tr><td>${esc(p.name)}</td><td class="v">${fmtUSD(p.mcap_usd)}</td><td class="v">${fmtUSD(p.tvl_usd)}</td><td class="v">${p.multiple.toFixed(2)}×</td></tr>`).join('')}
        </table>
        <p class="sub" style="color:var(--muted)">${esc(note)} Multiples are market cap over TVL from the same snapshot. The ${esc(r.basis_label)} set behind this row: median ${r.peer_median_multiple.toFixed(2)}×, interquartile ${r.peer_p25_multiple.toFixed(2)}×–${r.peer_p75_multiple.toFixed(2)}×.</p>
      </div>
      <div class="card">
        <h3>Farm plan — ${esc(r.farm_summary)}</h3>
        <ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      </div>
      <div class="card risk">
        <h3>Risks and doubts</h3>
        ${risks.map((t) => `<p>${t}</p>`).join('')}
      </div>
    </div>`;
  document.getElementById('back').addEventListener('click', closeDetail);
}

/** Show the board or the live view, hiding the other sections. */
function showView(view) {
  state.view = view;
  document.getElementById('tab-board').classList.toggle('active', view === 'board');
  document.getElementById('tab-live').classList.toggle('active', view === 'live');
  document.getElementById('board-view').hidden = view !== 'board';
  document.getElementById('live-view').hidden = view !== 'live';
  document.getElementById('detail-view').hidden = true;
  document.getElementById('pills').style.visibility = view === 'board' ? 'visible' : 'hidden';
  document.getElementById('coverage').style.visibility = view === 'board' ? 'visible' : 'hidden';
}

/** Wire the controls and draw the page. */
function init() {
  stateFromUrl();
  renderStats();
  const categories = [...new Set(ROWS.map((r) => r.category).filter(Boolean))].sort();
  const chains = [...new Set(ROWS.flatMap((r) => r.chains))].sort();
  fillSelect(document.getElementById('f-category'), categories, state.category, 'All categories');
  fillSelect(document.getElementById('f-chain'), chains, state.chain, 'All chains');
  const q = document.getElementById('q');
  q.value = state.q;
  document.getElementById('f-conf').value = state.conf;
  document.getElementById('f-watch').checked = state.watchOnly;
  document.getElementById('f-sort').value = state.sort;
  q.addEventListener('input', () => { state.q = q.value; renderBoard(); });
  document.getElementById('f-category').addEventListener('change', (e) => { state.category = e.target.value; renderBoard(); });
  document.getElementById('f-chain').addEventListener('change', (e) => { state.chain = e.target.value; renderBoard(); });
  document.getElementById('f-conf').addEventListener('change', (e) => { state.conf = e.target.value; renderBoard(); });
  document.getElementById('f-watch').addEventListener('change', (e) => { state.watchOnly = e.target.checked; renderBoard(); });
  document.getElementById('f-sort').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
  document.getElementById('tab-board').addEventListener('click', () => showView('board'));
  document.getElementById('tab-live').addEventListener('click', () => showView('live'));
  document.getElementById('provenance').textContent =
    `Data: ${RADAR.source} · ${RADAR.reconciliation.protocols} protocols = ${RADAR.reconciliation.tokenized} already trading + ${RADAR.reconciliation.ranked} ranked + ${RADAR.reconciliation.excluded} excluded as derivatives, versions or exchanges · Peer-implied caps are this board's own model: a circulating-market-cap proxy from peers' market caps, not a fully diluted value and not a prediction that a token will launch.`;
  document.getElementById('model-version').textContent = RADAR.model_version;
  document.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    state.sort = th.dataset.sort;
    document.getElementById('f-sort').value = state.sort;
    renderBoard();
  }));
  renderCoverage();
  renderBoard();
  renderLive();
  if (state.slug && bySlug.has(state.slug)) openDetail(state.slug);
  else showView(state.view);
}

init();
