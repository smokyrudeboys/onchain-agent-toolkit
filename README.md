# onchain-agent-toolkit

> Solana on-chain primitives for autonomous agents — bonding-curve PDA decoders, holder-concentration analyzers, bundle-cluster detectors, and PumpFun/PumpSwap state readers. Built to run inside agent loops that read chain state directly without depending on indexers like DexScreener or Jupiter Lite.

[![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?style=flat-square&logo=node.js&logoColor=white)](#)
[![Solana](https://img.shields.io/badge/Solana-9945FF?style=flat-square&logo=solana&logoColor=white)](#)
[![License](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)

---

## Why this exists

Most Solana automation tutorials rely on third-party REST APIs (DexScreener, Jupiter Lite, Birdeye). These APIs lag — fresh PumpFun mints take **30-90 seconds** to appear, by which time the trade window is gone.

This toolkit reads everything directly from chain state via Helius RPC primitives:

- **Sub-second mcap derivation** from bonding-curve PDAs
- **Holder concentration** without survivor-biased indexer cuts
- **Bundle-cluster detection** to spot coordinated snipes
- **Real LP position tracking** without trusting a third-party

Used in production to ship autonomous trading agents that decide and act inside the **first second** of token life.

---

## Modules

| Module                      | Reads               | RPC calls | Latency  |
|-----------------------------|---------------------|-----------|----------|
| `bonding-curve-reader`      | PumpFun BC PDA      | 1         | ~200ms   |
| `holder-stats`              | top-N holder PDAs   | 1+1       | ~400ms   |
| `bundle-cluster-detector`   | tx history (1 slot) | 2-3       | ~600ms   |
| `lp-position-tracker`       | Raydium/PumpSwap LP | 2         | ~300ms   |
| `creator-history`           | program logs        | 1 (cached)| ~50ms    |
| `phase-classifier`          | aggregated state    | 0 (pure)  | <1ms     |

All modules are pure functions over `fetch`-shaped dependencies — easy to mock, easy to test.

---

## Quick start

```bash
npm install onchain-agent-toolkit
```

```js
import { readBondingCurve } from 'onchain-agent-toolkit';

const HELIUS = `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;

const state = await readBondingCurve('5jCwU8oCy5BLkqTGD38QSRu5E7yeDcoi7vhDzNoKpump', HELIUS);

console.log(state);
// {
//   mint: '5jCwU8...',
//   bondingCurvePda: 'GmBHpJK3...',
//   virtualSolReserves: 31479345002,
//   virtualTokenReserves: 1018950000123456,
//   realSolReserves: 1479345002,
//   realTokenReserves: 23950000123456,
//   tokenTotalSupply: 1000000000000000,
//   complete: false,
//   priceSolPerToken: 0.000000031,
//   marketCapSol: 31.0,
//   marketCapUsd: 6820.0,
//   bondingCurveProgressPct: 1.7
// }
```

---

## Bonding curve reader — how it works

PumpFun bonding curve state lives in a 89-byte PDA:

```
[bonding-curve, mint] + PumpFun program  →  PDA
```

The PDA layout (after the 8-byte Anchor discriminator):

| Offset | Field                  | Type    |
|--------|------------------------|---------|
| 8      | virtual_token_reserves | u64 LE  |
| 16     | virtual_sol_reserves   | u64 LE  |
| 24     | real_token_reserves    | u64 LE  |
| 32     | real_sol_reserves      | u64 LE  |
| 40     | token_total_supply     | u64 LE  |
| 48     | complete               | u8      |

Mcap is derived from the constant-product invariant:

```
priceSolPerToken = (virtualSolReserves / 1e9) / (virtualTokenReserves / 1e6)
mcapSol          = priceSolPerToken × (tokenTotalSupply / 1e6)
mcapUsd          = mcapSol × solPriceUsd
```

This is the **same source-of-truth** the PumpFun frontend uses. Numbers match within rounding error, but you get them in 200ms via 1 Helius call instead of 30+ seconds via DexScreener.

---

## Holder concentration

```js
import { holderStats } from 'onchain-agent-toolkit';

const stats = await holderStats(mint, HELIUS, { excludePumpFunPda: true });
// {
//   top1_pct: 22.4,
//   top1_address: 'AbcDef...',
//   top1_owner: 'Owner123...',
//   top1_is_lp_likely: true,
//   top10_pct: 41.8,
//   sniper_count: 3       // wallets that bought in same slot as create
// }
```

Excludes the PumpFun bonding-curve PDA from the count by default — without that exclusion, every fresh PumpFun token shows 99% concentrated in one wallet (the BC itself), which is meaningless noise.

---

## Bundle cluster detection

Detects **coordinated snipes** — N wallets buying within the same 1-2 slots, often funded from the same source ~1 minute earlier. Common rug pattern.

```js
import { detectBundleCluster } from 'onchain-agent-toolkit';

const bundle = await detectBundleCluster(mint, HELIUS, { windowMs: 2000, minSize: 4 });
// {
//   detected: true,
//   bundleSize: 6,
//   bundleSupplyPct: 38.2,
//   firstSlot: 312044891,
//   lastSlot: 312044892,
//   wallets: ['Wallet1...', 'Wallet2...', ...]
// }
```

---

## Phase classifier

Pure-function tagger. Classifies a token into:

- `birth` — first 60 seconds, BC progress < 5%
- `early` — BC progress 5-25%
- `mid_curve` — BC progress 25-70%
- `late_curve` — BC progress 70-99%
- `graduated` — `complete = true`, on Raydium/PumpSwap
- `dead` — graduated but volume_h1 < $100, or BC stagnant 30+ min

Used to gate strategy: snipers run on `birth/early`, momentum traders on `mid/late`, dip-buyers on `graduated`.

---

## Roadmap

- [x] PumpFun bonding curve reader
- [x] Holder concentration with PumpFun PDA exclusion
- [x] Bundle cluster detector
- [x] Phase classifier
- [ ] PumpSwap LP position tracker
- [ ] Raydium CLMM tick reader
- [ ] Meteora DLMM bin state reader
- [ ] Multi-mint batch helpers (single getMultipleAccounts call)

---

## License

MIT — see [LICENSE](LICENSE).
