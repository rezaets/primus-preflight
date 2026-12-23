# 🧧 Red-Packet Preflight — check before you send

**Live tool: https://rezaets.github.io/primus-preflight/**

Before you send a [Primus](https://primuslabs.xyz) social red packet, run a
10-second preflight. Some mistakes don't produce an error — they silently
lock your money under a name nobody can claim, or shrink the amount.

Everything runs in your browser. No backend, no wallet connection, nothing
is sent anywhere.

## The silent traps it catches

Found while auditing
[primus-labs/fund-js-sdk](https://github.com/primus-labs/fund-js-sdk):

1. **The `@` trap** — the SDK lowercases the platform but only strips a
   leading `@` from the handle when the platform is *exactly* lowercase
   `"x"`. Send with platform `"X"` and handle `"@alice"` and it stores
   `("x", "@alice")`, while claiming looks up `("x", "alice")`. The money
   sits under an identity nobody can ever claim.
2. **Silent amount truncation (Solana)** — `toTokenAmount` cuts excess
   fractional digits without an error: `1.999` on a 2-decimal token becomes
   `1.99`, and `0.0000009` on a 6-decimal token becomes **0**.
3. **Unchecked Solana cluster** — Solana `init` never compares your
   wallet's cluster with the chain you asked for. Wallet on mainnet +
   devnet selected (or vice versa) still succeeds — real money can move
   while you think you're testing.

## What it shows you

- The exact identity that will be stored vs. the one a claim will look up
- The exact amount the recipient gets, in human units and base units
- Plain-language warnings and a clear ✅ safe / ⚠️ fix-this verdict
- A copyable, correct SDK snippet for developers

## Example

Platform `X`, handle `@alice`, amount `1.999`, 6 decimals → 🛑 the identity
would be stored as `("x", "@alice")` and could never be claimed. Fix:
platform `x`, handle `alice`.

## Run locally / tests

```bash
node test/logic.test.js   # 20 tests over the core logic
# then just open index.html
```

Core logic lives in [`logic.js`](logic.js) and mirrors the SDK's actual
normalization, amount conversion and supported platform/chain lists
(checked 2026-12-23).

## Limitations

- Mirrors fund-js-sdk behavior as of 2026-12-23; if the SDK fixes these
  traps upstream, some warnings become conservative rather than wrong.
- It can't see your wallet — for Solana you tell it which cluster your
  wallet is on, and it warns if that mismatches your intent.
- Token decimals are entered manually; check them for your token
  (USDC/USDT = 6, SOL = 9, most EVM tokens = 18).

Unofficial community tool, not affiliated with Primus Labs.
