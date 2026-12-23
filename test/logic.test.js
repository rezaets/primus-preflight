const assert = require("assert");
const { normalizeIdentity, convertAmount, checkChain, preflight } = require("../logic.js");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

// Identity: the X/@alice trap (fund PR #6)
t("X + @alice is unclaimable", () => {
  const r = normalizeIdentity("X", "@alice");
  assert.strictEqual(r.storedHandle, "@alice");
  assert.strictEqual(r.claimHandle, "alice");
  assert.strictEqual(r.claimable, false);
  assert.ok(r.warnings.some(w => w.code === "at-sign-trap" && w.level === "error"));
});
t("x + @alice stores alice, claimable", () => {
  const r = normalizeIdentity("x", "@alice");
  assert.strictEqual(r.storedHandle, "alice"); assert.strictEqual(r.claimable, true);
});
t("x + alice clean", () => {
  const r = normalizeIdentity("x", "alice");
  assert.strictEqual(r.warnings.length, 0);
});
t("unsupported platform errors", () => {
  assert.ok(normalizeIdentity("instagram", "alice").warnings.some(w => w.code === "unsupported-platform"));
});
t("tiktok @ warns", () => {
  assert.ok(normalizeIdentity("tiktok", "@alice").warnings.some(w => w.code === "at-sign-other"));
});
t("capitals warn", () => {
  assert.ok(normalizeIdentity("x", "Alice").warnings.some(w => w.code === "case"));
});

// Amount: Solana truncation (fund PR #7)
t("1.999 @2dp truncates to 199", () => {
  const r = convertAmount("1.999", 2);
  assert.strictEqual(r.baseUnits, "199"); assert.strictEqual(r.humanAmount, "1.99");
  assert.ok(r.warnings.some(w => w.code === "truncated"));
});
t("0.0000009 @6dp zeroes", () => {
  const r = convertAmount("0.0000009", 6);
  assert.strictEqual(r.baseUnits, "0");
  assert.ok(r.warnings.some(w => w.code === "zeroed"));
});
t("1.5 @6dp exact", () => {
  const r = convertAmount("1.5", 6);
  assert.strictEqual(r.baseUnits, "1500000"); assert.strictEqual(r.warnings.length, 0);
});
t("trailing zeros beyond decimals are fine", () => {
  const r = convertAmount("1.500", 2);
  assert.strictEqual(r.baseUnits, "150"); assert.strictEqual(r.warnings.length, 0);
});
t("negative rejected", () => assert.ok(convertAmount("-1.5", 6).warnings.some(w => w.code === "bad-amount")));
t("empty rejected", () => assert.ok(convertAmount("", 6).warnings.some(w => w.code === "bad-amount")));
t("bad decimals rejected", () => assert.ok(convertAmount("1.5", undefined).warnings.some(w => w.code === "bad-decimals")));
t("zero amount errors", () => assert.ok(convertAmount("0", 6).warnings.some(w => w.code === "zero-amount")));

// Chain: Solana cluster mismatch (fund PR #9)
t("solana mismatch errors", () => {
  const r = checkChain({ network: "solana", chainId: "devnet", walletCluster: "mainnet" });
  assert.ok(r.warnings.some(w => w.code === "cluster-mismatch" && w.level === "error"));
});
t("solana match only info", () => {
  const r = checkChain({ network: "solana", chainId: "mainnet", walletCluster: "mainnet" });
  assert.ok(r.warnings.every(w => w.level !== "error"));
});
t("unsupported EVM chain errors", () => {
  assert.ok(checkChain({ network: "evm", chainId: 1 }).warnings.some(w => w.code === "unsupported-chain"));
});
t("Base supported", () => {
  assert.strictEqual(checkChain({ network: "evm", chainId: 8453 }).warnings.length, 0);
});

// Full preflight verdicts
t("clean send is safe", () => {
  const r = preflight({ platform: "x", handle: "alice", amount: "1.5", decimals: 6, network: "evm", chainId: 8453 });
  assert.strictEqual(r.verdict, "safe");
});
t("trap send needs fix", () => {
  const r = preflight({ platform: "X", handle: "@alice", amount: "0.0000009", decimals: 6, network: "solana", chainId: "devnet", walletCluster: "mainnet" });
  assert.strictEqual(r.verdict, "fix");
  assert.ok(r.warnings.filter(w => w.level === "error").length >= 3);
});
console.log(`\n${n} tests passed`);
