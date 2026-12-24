// OrbitGuard agent client — an AI agent that can pay, but only inside policy.
// Flow: request -> 402 terms -> policy check (cap/budget/allowlist/velocity/
// approval) -> pay on Stellar testnet -> retry with proof -> receipt.
// A policy denial NEVER builds a transaction.
import { evaluate, xlmToStroops, stroopsToXlm, validatePolicy } from "./policy.mjs";
import { payXlm } from "./stellar.mjs";
import { Ledger } from "./ledger.mjs";

export class PolicyDenied extends Error {
  constructor(reasons) { super("policy denied: " + reasons.join("; ")); this.reasons = reasons; }
}

export class GuardedAgent {
  constructor({ keypair, policy, ledgerPath = "ledger-agent.json", fetchFn = fetch }) {
    const errs = validatePolicy(policy);
    if (errs.length) throw new Error("invalid policy: " + errs.join("; "));
    this.keypair = keypair;
    this.policy = policy;
    this.ledger = new Ledger(ledgerPath);
    this.fetch = fetchFn;
  }

  spendState() {
    return {
      todayStroops: this.ledger.spentTodayStroops(this.policy.agentId),
      callsLastHour: this.ledger.callsLastHour(this.policy.agentId),
    };
  }

  /** Pre-flight a hypothetical payment without paying (for dashboards/approvals). */
  check(merchant, amountXlm, approvalToken) {
    return evaluate(this.policy, this.spendState(), {
      merchant, amountStroops: xlmToStroops(amountXlm), approvalToken,
    });
  }

  async callPaidApi(url, { approvalToken } = {}) {
    const first = await this.fetch(url);
    if (first.status !== 402) return { status: first.status, body: await first.json().catch(() => null), paid: false };
    const { terms } = await first.json();
    const amountStroops = xlmToStroops(terms.amount);

    const verdict = evaluate(this.policy, this.spendState(), {
      merchant: terms.payTo, amountStroops, approvalToken,
    });
    if (!verdict.allowed) throw new PolicyDenied(verdict.reasons);

    const { hash, ledger } = await payXlm({
      sourceKeypair: this.keypair, destination: terms.payTo,
      amountXlm: terms.amount, nonce: terms.nonce,
    });
    this.ledger.recordPayment({
      agentId: this.policy.agentId, merchant: terms.payTo, url,
      amountStroops, nonce: terms.nonce, txHash: hash,
    });

    const second = await this.fetch(url, { headers: { "x-payment-hash": hash, "x-payment-nonce": terms.nonce } });
    const body = await second.json().catch(() => null);
    return {
      status: second.status, body, paid: true, txHash: hash, ledger,
      amountXlm: stroopsToXlm(amountStroops),
      explorer: `https://stellar.expert/explorer/testnet/tx/${hash}`,
    };
  }

  audit() {
    const a = this.ledger.audit(this.policy.agentId);
    return { payments: a.count, totalXlm: stroopsToXlm(a.totalStroops), rows: a.payments };
  }
}
