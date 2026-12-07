// Radar Senja — an empirical implied-value model for token-radar-01.
//
// The snapshot carries no score, so this model derives one from the snapshot's
// own evidence. Protocols that already trade a token show what the market pays
// for a dollar of TVL in their category: the median market-cap/TVL ratio of the
// token-bearing protocols in a category becomes that category's multiple. A
// pre-token protocol's implied launch value is then its TVL scaled by:
//
//   implied = TVL x category multiple x growth factor x maturity factor x chain factor
//
// - growth factor reads the 7-day TVL change as momentum: +80% caps at x1.96,
//   -40% floors at x0.52, no reported change is neutral (x1.00);
// - maturity factor rewards survival: a protocol tracked for years has proven
//   it can hold TVL, so the factor rises from x0.85 toward x1.15 with age; an
//   unknown listing date is discounted to x0.90;
// - chain factor rewards distribution breadth: each extra chain beyond the
//   first adds 4%, capped at x1.20.
//
// Wrapped, staked or bridged products of tokens that already trade are set
// aside before ranking: their value already exists as the parent token, so
// ranking them as unlaunched protocols would double-count it.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface RadarRow extends BoardRow {
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  watchlist: boolean;
  multiple: number;
  growth_factor: number;
  maturity_factor: number;
  chain_factor: number;
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  rows: RadarRow[];
  scanned: number;
  pre_token: number;
  set_aside: number;
  watchlist_size: number;
  model_note: string;
}

const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const BOARD_CAP = 260;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  return raw;
}

/** A protocol records no token when every token field is empty. */
export function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null && (p.mcap_usd === null || p.mcap_usd === 0);
}

/** A wrapped, staked or bridged product of a token that already trades. */
export function isProductOfTradedToken(p: Protocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((x) => p.name === x || p.name.startsWith(`${x} `));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Median market-cap/TVL per category, fitted from the protocols that trade. */
export function categoryMultiples(snapshot: Snapshot): Map<string, number> {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) {
      const ratio = p.mcap_usd / p.tvl_usd;
      all.push(ratio);
      const key = p.category ?? '(none)';
      const list = byCategory.get(key) ?? [];
      list.push(ratio);
      byCategory.set(key, list);
    }
  }
  const global = median(all);
  // A category whose traded members carry market caps wildly above their TVL
  // (a prediction market's collateral is not its value driver, for instance)
  // would hand its pre-token members an absurd multiple, so every fitted
  // multiple is clamped to the range the field as a whole makes believable.
  const clamp = (v: number) => Math.max(0.02, Math.min(5, v));
  const out = new Map<string, number>();
  for (const [key, ratios] of byCategory) {
    // Thin categories borrow strength from the whole field instead of
    // resting on one or two observations.
    out.set(key, clamp(ratios.length >= 3 ? median(ratios) : (median(ratios) * ratios.length + global * 3) / (ratios.length + 3)));
  }
  out.set('(global)', clamp(global));
  return out;
}

export function growthFactor(change7d: number | null): number {
  if (change7d === null) return 1;
  const clamped = Math.max(-40, Math.min(80, change7d));
  return 1 + (clamped / 100) * 1.2;
}

export function maturityFactor(listedAt: string | null, asOf: string): number {
  if (listedAt === null) return 0.9;
  const ageMs = Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listedAt}T00:00:00Z`);
  const ageYears = Math.max(0, ageMs / (365.25 * 24 * 3600 * 1000));
  return 0.85 + 0.3 * (1 - Math.exp(-ageYears / 2));
}

export function chainFactor(chains: string[]): number {
  return 1 + 0.04 * Math.min(Math.max(chains.length - 1, 0), 5);
}

const FARM_BY_CATEGORY: Record<string, string[]> = {
  Lending: [
    'Supply a blue-chip asset (ETH or a major stablecoin) as collateral in {name} on {chain} and keep the position open; supplied balances are the balance a points program almost always counts first.',
    'Borrow a small, conservative amount against the collateral and repay it in a loop a few times; real borrow volume separates active lenders from parked wallets.',
  ],
  Dexs: [
    'Swap through {name} on {chain} with realistic sizes over several weeks rather than one large trade; consistent volume across many days is what launch snapshots usually reward.',
    'Add a small two-sided liquidity position in a flagship pair on {name} and leave it in range; LP tenure is a common second signal beside raw volume.',
  ],
  Yield: [
    'Deposit into the flagship vault of {name} on {chain} and hold the position; vault shares held over time are the simplest eligibility signal a launch can read.',
    'Restake or re-deposit the vault receipt token wherever {name} integrates it, so the same capital shows up in two layers of the protocol.',
  ],
  Perps: [
    'Trade modest perpetual positions on {name} across several sessions, keeping fees and volume steady; programs weight repeat traders over one-off size.',
    'Post collateral and leave an open margin balance on {name} between sessions, so the account reads as a resident user rather than a passer-by.',
  ],
  Bridge: [
    'Bridge a meaningful amount to {chain2} through {name} and keep the funds working on the far side for a few weeks instead of bridging straight back.',
    'Use {name} for a second, different corridor later in the season; breadth across routes is a stronger signal than repeating the cheapest hop.',
  ],
  Default: [
    'Become a real user of {name} on {chain}: make the core deposit or interaction the protocol exists for, with an amount you are comfortable leaving in place.',
    'Repeat the core action on a second chain where {name} runs, if it does, and keep both positions open; multi-chain tenure is cheap to keep and easy for a snapshot to see.',
  ],
};

function farmSteps(p: Protocol): string[] {
  const group = p.category !== null && FARM_BY_CATEGORY[p.category] !== undefined ? p.category : 'Default';
  const chain = p.chains[0] ?? 'its main chain';
  const chain2 = p.chains[1] ?? chain;
  const fill = (s: string) => s.replaceAll('{name}', p.name).replaceAll('{chain2}', chain2).replaceAll('{chain}', chain);
  const steps = (FARM_BY_CATEGORY[group] ?? FARM_BY_CATEGORY['Default']!).map(fill);
  steps.push(
    fill(
      'Keep a public, consistent wallet for {name}: use the same address across sessions, avoid splitting activity over many fresh wallets, and keep the position open through any snapshot window the team announces.',
    ),
  );
  steps.push(
    `Track ${p.name} through its official channels and governance forum, and vote or join testnet and feedback rounds when they open; off-chain participation is often the tie-breaker beside on-chain balances.`,
  );
  if (p.tvl_usd >= 50_000_000) {
    steps.push(
      fill(
        'Size the position like a long-term user of {name}, not a tourist: it already holds serious TVL, so any future program will likely weight balance and duration over transaction count.',
      ),
    );
  }
  return steps;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const multiples = categoryMultiples(snapshot);
  const global = multiples.get('(global)')!;
  const watch = new Set(snapshot.watchlist);
  let setAside = 0;
  const scored: RadarRow[] = [];
  for (const p of snapshot.protocols) {
    if (!recordsNoToken(p)) continue;
    if (isProductOfTradedToken(p) && !watch.has(p.slug)) {
      setAside += 1;
      continue;
    }
    const multiple = multiples.get(p.category ?? '(none)') ?? global;
    const growth = growthFactor(p.change_7d);
    const maturity = maturityFactor(p.listed_at, snapshot.as_of);
    const breadth = chainFactor(p.chains);
    const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growth * maturity * breadth));
    scored.push({
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: implied,
      farm_steps: farmSteps(p),
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      watchlist: watch.has(p.slug),
      multiple,
      growth_factor: growth,
      maturity_factor: maturity,
      chain_factor: breadth,
    });
  }
  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  const rows = scored.slice(0, BOARD_CAP);
  // The watchlist is a floor: if the cap ever cut a watchlist protocol, the
  // board extends rather than lose it.
  for (const row of scored.slice(BOARD_CAP)) {
    if (row.watchlist) rows.push(row);
  }
  rows.forEach((row, i) => {
    row.rank = i + 1;
  });
  const radar: Radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    rows,
    scanned: snapshot.protocols.length,
    pre_token: snapshot.protocols.filter(recordsNoToken).length,
    set_aside: setAside,
    watchlist_size: snapshot.watchlist.length,
    model_note:
      'Implied value = TVL x category multiple (median market-cap/TVL of the token-bearing protocols in the same category, fitted from this snapshot) x growth factor (7-day TVL momentum) x maturity factor (time tracked) x chain factor (distribution breadth). Estimates from a frozen snapshot, not predictions and not financial advice.',
  };
  return { board: rows.map(({ slug, name, rank, implied_value_usd, farm_steps }) => ({ slug, name, rank, implied_value_usd, farm_steps })), radar };
}

/** The gate's board rules, checked before anything is written. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  let allEqual = true;
  for (let i = 0; i < board.length; i += 1) {
    const row = board[i]!;
    if (!slugs.has(row.slug)) return `row ${i + 1}: slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `row ${i + 1}: slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank !== i + 1) return `row ${i + 1}: rank is ${row.rank}, expected ${i + 1}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) return `row ${i + 1}: implied value is not a positive whole number`;
    if (row.implied_value_usd > previous) return `row ${i + 1}: implied value rises as rank ascends`;
    if (row.implied_value_usd !== board[0]!.implied_value_usd) allEqual = false;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${i + 1}: farm_steps holds ${row.farm_steps.length} steps, outside 3..12`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${i + 1}: a farm step is ${len} characters, outside 20..600`;
    }
  }
  if (allEqual) return 'every implied value is the same: the board ranks nothing';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  }
  return null;
}

/** The dashboard's data, written beside the page as data.js. */
export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
