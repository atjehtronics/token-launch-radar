# Radar Senja — Token Launch Radar

[![Competition](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/atjehtronics/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/atjehtronics/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for make.fun's [Build the best token launch radar](https://make.fun/bounty/token-radar-01) bounty.

Radar Senja reads the competition's frozen DefiLlama snapshot (758 protocols, fetched 2026-11-14) and ranks the protocols that record no token by what a token launch would be worth if their record stayed as it is.

**The model** is fitted from the snapshot itself, not hand-tuned: protocols that already trade show what the market pays per dollar of TVL in their category, so each category's multiple is the median market-cap/TVL of its token-bearing members (clamped to a believable range, with thin categories blended toward the global median). A pre-token protocol's implied value is

```
TVL × category multiple × growth factor × maturity factor × chain factor
```

where the growth factor reads 7-day TVL momentum, the maturity factor rewards time tracked, and the chain factor rewards distribution breadth. Wrapped, staked or bridged products of tokens that already trade are set aside first — their value already exists as the parent token. The board holds 198 rows: all 40 watchlist protocols plus 158 more the radar finds below the floor, each with a concrete farm plan.

**The dashboard** is a static, offline page: a sortable, filterable board (search, category, chain, TVL floor, watchlist-only), a detail view per protocol with the full factor breakdown, and the farm plan for every row.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node.js 22.18+, standard library only, no network. This writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`. Open `out/dashboard/index.html` (served over HTTP) to use the radar.

Implied values are model estimates from a frozen snapshot — not predictions and not financial advice.

## License

MIT — see `LICENSE`. The vendored dossier library in `vendor/` is make.fun's.
