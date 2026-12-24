// OrbitGuard policy engine — pure, deterministic, no I/O.
// Every agent payment must pass ALL rules before a transaction is even built.
// Amounts are integer stroops (1 XLM = 10_000_000 stroops) to avoid float bugs.

export const STROOPS_PER_XLM = 10_000_000n;

export function xlmToStroops(xlm) {
  const s = String(xlm).trim();
  if (!/^\d+(\.\d{1,7})?$/.test(s)) throw new Error(`invalid XLM amount: ${xlm}`);
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole) * STROOPS_PER_XLM + BigInt(frac.padEnd(7, "0"));
}

export function stroopsToXlm(stroops) {
  const v = BigInt(stroops);
  const whole = v / STROOPS_PER_XLM;
  const frac = (v % STROOPS_PER_XLM).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/**
 * @param {object} policy
 * @param {string} policy.agentId
 * @param {bigint} policy.perCallCapStroops   max single payment
 * @param {bigint} policy.dailyBudgetStroops  max total per UTC day
 * @param {string[]} policy.allowedMerchants  Stellar G... addresses (empty = deny all)
 * @param {number} policy.maxCallsPerHour     velocity limit
 * @param {bigint} [policy.approvalAboveStroops] payments above need human approval token
 */
export function validatePolicy(policy) {
  const errs = [];
  if (!policy?.agentId) errs.push("agentId required");
  if (!(policy?.perCallCapStroops > 0n)) errs.push("perCallCapStroops must be > 0");
  if (!(policy?.dailyBudgetStroops >= policy?.perCallCapStroops))
    errs.push("dailyBudgetStroops must be >= perCallCapStroops");
  if (!Array.isArray(policy?.allowedMerchants)) errs.push("allowedMerchants must be an array");
  if (!(policy?.maxCallsPerHour > 0)) errs.push("maxCallsPerHour must be > 0");
  return errs;
}

/**
 * Decide whether a payment may proceed.
 * @param policy  see validatePolicy
 * @param spend   { todayStroops: bigint, callsLastHour: number }
 * @param req     { merchant: string, amountStroops: bigint, approvalToken?: string }
 * @returns {{allowed:boolean, reasons:string[], needsApproval:boolean}}
 */
export function evaluate(policy, spend, req) {
  const reasons = [];
  const amount = BigInt(req.amountStroops);
  if (amount <= 0n) reasons.push("amount must be positive");
  if (amount > policy.perCallCapStroops)
    reasons.push(`amount ${stroopsToXlm(amount)} XLM exceeds per-call cap ${stroopsToXlm(policy.perCallCapStroops)} XLM`);
  if (!policy.allowedMerchants.includes(req.merchant))
    reasons.push(`merchant ${req.merchant} is not on the allowlist`);
  if (spend.todayStroops + amount > policy.dailyBudgetStroops)
    reasons.push(`daily budget exceeded: spent ${stroopsToXlm(spend.todayStroops)} + ${stroopsToXlm(amount)} > ${stroopsToXlm(policy.dailyBudgetStroops)} XLM`);
  if (spend.callsLastHour >= policy.maxCallsPerHour)
    reasons.push(`velocity limit: ${spend.callsLastHour} calls in the last hour (max ${policy.maxCallsPerHour})`);

  const needsApproval =
    policy.approvalAboveStroops != null && amount > policy.approvalAboveStroops && !req.approvalToken;
  if (needsApproval)
    reasons.push(`amount above approval threshold ${stroopsToXlm(policy.approvalAboveStroops)} XLM requires a human approval token`);

  return { allowed: reasons.length === 0, reasons, needsApproval };
}
