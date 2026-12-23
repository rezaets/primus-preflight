// Red-Packet Preflight core logic.
// Mirrors primus-labs/fund-js-sdk behavior (checked 2026-12-23):
// - Supported social platforms: x, tiktok, google account, xiaohongshu
//   (src/config/constants.ts DATASOURCETEMPLATESMAP keys)
// - fund()/approve()/onlyFund() lowercase the platform, but strip a leading
//   "@" ONLY when socialPlatform === "x" exactly (src/index.ts). Passing
//   "X" + "@alice" stores ("x", "@alice") — an identity nobody can claim.
// - Solana toTokenAmount (src/classes/solana/program.ts) silently truncates
//   excess fractional digits: "1.999" @2dp -> 199, "0.0000009" @6dp -> 0.
// - Solana init ignores chainId/cluster: a mainnet wallet + devnet chainId
//   (or vice versa) still succeeds. Genesis hashes:
//   mainnet 5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp, devnet EtWTRABZaYq6iMfeYKouRu166VU2xqa1

const PLATFORMS = ["x", "tiktok", "google account", "xiaohongshu"];
const SOLANA_CLUSTERS = {
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
};
const EVM_CHAINS = {
  8453: "Base", 56: "BNB Chain", 143: "Monad", 177: "HashKey Chain",
  1672: "Pharos Mainnet", 84532: "Base Sepolia", 97: "BNB Testnet",
  10143: "Monad Testnet", 133: "HashKey Chain Testnet",
  688688: "Pharos Testnet", 688689: "Pharos Atlantic Testnet",
};

function normalizeIdentity(platformInput, handleInput) {
  const warnings = [];
  const rawPlatform = String(platformInput ?? "");
  const platform = rawPlatform.toLowerCase();
  let handle = String(handleInput ?? "");
  const rawHandle = handle;

  if (!PLATFORMS.includes(platform)) {
    warnings.push({ level: "error", code: "unsupported-platform",
      message: `"${rawPlatform}" is not a supported platform. The SDK only supports: X, TikTok, Google Account, Xiaohongshu. It will reject this send.` });
  }
  if (handle !== handle.trim()) {
    warnings.push({ level: "warn", code: "whitespace",
      message: "Your handle has leading/trailing spaces. The SDK does not trim them, so they become part of the stored identity." });
    handle = handle.trim();
  }
  // What the current SDK actually stores:
  let storedHandle = handle;
  if (rawPlatform === "x" && handle.startsWith("@")) storedHandle = handle.slice(1);
  // What a claim will look up (claim path lowercases platform, strips @ for x):
  let claimHandle = handle;
  if (platform === "x" && claimHandle.startsWith("@")) claimHandle = claimHandle.slice(1);

  if (platform === "x" && handle.startsWith("@") && rawPlatform !== "x") {
    warnings.push({ level: "error", code: "at-sign-trap",
      message: `You typed the platform as "${rawPlatform}" with handle "${handle}". The SDK only removes the "@" when the platform is exactly lowercase "x", so it would store ("x", "${handle}") — but claiming looks up ("x", "${claimHandle}"). Nobody could ever claim this money. Use platform "x" and handle "${claimHandle}".` });
  } else if (platform !== "x" && handle.startsWith("@")) {
    warnings.push({ level: "warn", code: "at-sign-other",
      message: `The SDK does not remove "@" for ${platform}. Make sure the stored identity really includes it, or the recipient may not be able to claim.` });
  }
  if (/[A-Z]/.test(handle)) {
    warnings.push({ level: "warn", code: "case",
      message: `Your handle has capital letters ("${handle}"). The SDK stores it exactly as typed. If the recipient's verified handle differs in case, the claim may not match — safest is to copy the handle exactly as it appears on their profile.` });
  }
  if (!handle) {
    warnings.push({ level: "error", code: "empty-handle", message: "Enter the recipient's handle." });
  }
  return { platform, rawPlatform, rawHandle, storedHandle, claimHandle,
           claimable: storedHandle === claimHandle, warnings };
}

function convertAmount(amountInput, decimalsInput) {
  const warnings = [];
  const amount = String(amountInput ?? "").trim();
  const decimals = Number(decimalsInput);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    warnings.push({ level: "error", code: "bad-decimals",
      message: "Token decimals must be a whole number between 0 and 18. If the SDK can't read a token's decimals, amounts can come out wildly wrong (one real case: 100,000x too small)." });
    return { ok: false, warnings };
  }
  if (!/^\d+(\.\d+)?$/.test(amount)) {
    warnings.push({ level: "error", code: "bad-amount",
      message: amount.startsWith("-")
        ? "Negative amounts are not valid. The current Solana code would silently accept this — don't send it."
        : "Enter a plain number like 1.5 — no commas, no currency symbols, no exponent notation." });
    return { ok: false, warnings };
  }
  const [intPart, fracPart = ""] = amount.split(".");
  // Mirror SDK toTokenAmount truncation:
  const fracPadded = fracPart.padEnd(decimals, "0").slice(0, decimals);
  const baseUnits = (intPart + fracPadded).replace(/^0+/, "") || "0";
  const excess = fracPart.slice(decimals);
  const truncated = /[1-9]/.test(excess);
  if (truncated && baseUnits === "0") {
    warnings.push({ level: "error", code: "zeroed",
      message: `${amount} is smaller than one base unit of a ${decimals}-decimal token. The SDK silently rounds it down to 0 — you'd send a red packet worth nothing. Smallest sendable amount is ${smallestAmount(decimals)}.` });
  } else if (truncated) {
    const kept = fromBaseUnits(baseUnits, decimals);
    warnings.push({ level: "error", code: "truncated",
      message: `This token has ${decimals} decimals, so ${amount} can't be represented exactly. The SDK silently cuts it to ${kept} — the recipient gets less than you typed, with no error. Send ${kept} or round up.` });
  }
  if (baseUnits === "0" && !truncated) {
    warnings.push({ level: "error", code: "zero-amount", message: "Amount is zero. Nothing would be sent." });
  }
  return { ok: warnings.every(w => w.level !== "error"), amount, decimals,
           baseUnits, humanAmount: fromBaseUnits(baseUnits, decimals), warnings };
}

function smallestAmount(decimals) {
  return decimals === 0 ? "1" : "0." + "0".repeat(decimals - 1) + "1";
}
function fromBaseUnits(baseUnits, decimals) {
  const s = String(baseUnits).padStart(decimals + 1, "0");
  if (decimals === 0) return s.replace(/^0+/, "") || "0";
  const whole = s.slice(0, -decimals).replace(/^0+/, "") || "0";
  const frac = s.slice(-decimals).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

function checkChain({ network, chainId, walletCluster }) {
  const warnings = [];
  if (network === "solana") {
    const expected = SOLANA_CLUSTERS[chainId];
    if (!expected) {
      warnings.push({ level: "error", code: "bad-cluster", message: "Pick Solana mainnet or devnet." });
    } else if (walletCluster && walletCluster !== chainId) {
      warnings.push({ level: "error", code: "cluster-mismatch",
        message: `Your wallet is on Solana ${walletCluster} but you selected ${chainId}. The SDK's Solana init does not check this — it would happily send real ${walletCluster} money while you think it's ${chainId}, or create a packet the recipient can't claim on ${chainId === "mainnet" ? "mainnet" : "devnet"}. Switch your wallet to ${chainId} first.` });
    } else {
      warnings.push({ level: "info", code: "cluster-note",
        message: `Double-check your wallet really is on Solana ${chainId} before sending — the SDK won't stop you if it isn't.` });
    }
    return { label: `Solana ${chainId}`, genesisHash: expected, warnings };
  }
  const id = Number(chainId);
  if (!(id in EVM_CHAINS)) {
    warnings.push({ level: "error", code: "unsupported-chain",
      message: `Chain ${chainId} is not in the SDK's supported list (${Object.values(EVM_CHAINS).join(", ")}). It will reject this send.` });
    return { label: `Chain ${chainId}`, warnings };
  }
  return { label: `${EVM_CHAINS[id]} (${id})`, warnings };
}

function preflight(input) {
  const identity = normalizeIdentity(input.platform, input.handle);
  const amount = convertAmount(input.amount, input.decimals);
  const chain = checkChain(input);
  const warnings = [...identity.warnings, ...amount.warnings, ...chain.warnings];
  const errors = warnings.filter(w => w.level === "error");
  return { identity, amount, chain, warnings,
           verdict: errors.length ? "fix" : "safe" };
}

if (typeof module !== "undefined") {
  module.exports = { PLATFORMS, SOLANA_CLUSTERS, EVM_CHAINS,
    normalizeIdentity, convertAmount, checkChain, preflight,
    fromBaseUnits, smallestAmount };
}
