import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, xlmToStroops, stroopsToXlm, validatePolicy } from "../src/policy.mjs";
import { Ledger } from "../src/ledger.mjs";
import { sha256Hex } from "../src/escrow.mjs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MERCHANT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const policy = {
  agentId: "agent-1",
  perCallCapStroops: xlmToStroops("0.50"),
  dailyBudgetStroops: xlmToStroops("2.00"),
  allowedMerchants: [MERCHANT],
  maxCallsPerHour: 10,
  approvalAboveStroops: xlmToStroops("0.25"),
};
const spend = { todayStroops: 0n, callsLastHour: 0 };

test("stroop conversion is exact, no float drift", () => {
  assert.equal(xlmToStroops("0.1"), 1_000_000n);
  assert.equal(xlmToStroops("1.2345678"), 12_345_678n);
  assert.equal(stroopsToXlm(12_345_678n), "1.2345678");
  assert.throws(() => xlmToStroops("0.12345678")); // >7 decimals rejected
  assert.throws(() => xlmToStroops("-1"));
});

test("valid payment within all limits is allowed", () => {
  const v = evaluate(policy, spend, { merchant: MERCHANT, amountStroops: xlmToStroops("0.10") });
  assert.equal(v.allowed, true);
});

test("per-call cap blocks overspend", () => {
  const v = evaluate(policy, spend, { merchant: MERCHANT, amountStroops: xlmToStroops("0.60"), approvalToken: "ok" });
  assert.equal(v.allowed, false);
  assert.match(v.reasons.join(), /per-call cap/);
});

test("non-allowlisted merchant is denied (prompt-injection drain defense)", () => {
  const v = evaluate(policy, spend, { merchant: "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBX", amountStroops: xlmToStroops("0.10") });
  assert.equal(v.allowed, false);
  assert.match(v.reasons.join(), /allowlist/);
});

test("daily budget accumulates across calls", () => {
  const v = evaluate(policy, { todayStroops: xlmToStroops("1.80"), callsLastHour: 3 },
    { merchant: MERCHANT, amountStroops: xlmToStroops("0.25") });
  assert.equal(v.allowed, false);
  assert.match(v.reasons.join(), /daily budget/);
});

test("velocity limit blocks call storms", () => {
  const v = evaluate(policy, { todayStroops: 0n, callsLastHour: 10 },
    { merchant: MERCHANT, amountStroops: xlmToStroops("0.10") });
  assert.equal(v.allowed, false);
  assert.match(v.reasons.join(), /velocity/);
});

test("large payment needs human approval token", () => {
  const no = evaluate(policy, spend, { merchant: MERCHANT, amountStroops: xlmToStroops("0.40") });
  assert.equal(no.allowed, false); assert.equal(no.needsApproval, true);
  const yes = evaluate(policy, spend, { merchant: MERCHANT, amountStroops: xlmToStroops("0.40"), approvalToken: "boss-ok" });
  assert.equal(yes.allowed, true);
});

test("invalid policy is rejected at construction", () => {
  assert.ok(validatePolicy({ ...policy, dailyBudgetStroops: 1n }).length > 0);
  assert.deepEqual(validatePolicy(policy), []);
});

test("ledger: budget accounting + one-time redemption (anti-replay)", () => {
  const path = join(mkdtempSync(join(tmpdir(), "og-")), "ledger.json");
  const l = new Ledger(path);
  l.recordPayment({ agentId: "a", merchant: MERCHANT, amountStroops: xlmToStroops("0.30"), nonce: "n1", txHash: "h1" });
  l.recordPayment({ agentId: "a", merchant: MERCHANT, amountStroops: xlmToStroops("0.20"), nonce: "n2", txHash: "h2" });
  assert.equal(l.spentTodayStroops("a"), xlmToStroops("0.50"));
  assert.equal(l.callsLastHour("a"), 2);
  assert.equal(l.redeem("n1", "h1"), true);
  assert.equal(l.redeem("n1", "h1"), false); // replay same nonce+hash
  assert.equal(l.redeem("nX", "h1"), false); // replay hash with new nonce
  const reloaded = new Ledger(path);
  assert.equal(reloaded.redeem("n1", "h9"), false); // persists across restarts
});

test("deliverable hash is stable SHA-256", () => {
  assert.equal(sha256Hex("hello"), "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
  assert.notEqual(sha256Hex("hello"), sha256Hex("hello!"));
});
