// Append-only spend ledger + receipt store (JSON file, atomic-ish writes).
// Used by the agent client for budget accounting and by the merchant
// server for anti-replay (a nonce / tx hash can be redeemed exactly once).
import { readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";

export class Ledger {
  constructor(path) {
    this.path = path;
    this.data = existsSync(path)
      ? JSON.parse(readFileSync(path, "utf8"))
      : { payments: [], redeemedNonces: [], redeemedHashes: [] };
  }
  save() {
    const tmp = this.path + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.path);
  }
  recordPayment(p) {
    this.data.payments.push({ ...p, amountStroops: String(p.amountStroops), at: new Date().toISOString() });
    this.save();
  }
  spentTodayStroops(agentId, now = new Date()) {
    const day = now.toISOString().slice(0, 10);
    return this.data.payments
      .filter((p) => p.agentId === agentId && p.at.slice(0, 10) === day)
      .reduce((sum, p) => sum + BigInt(p.amountStroops), 0n);
  }
  callsLastHour(agentId, now = new Date()) {
    const cutoff = now.getTime() - 3600_000;
    return this.data.payments.filter(
      (p) => p.agentId === agentId && new Date(p.at).getTime() > cutoff
    ).length;
  }
  /** Returns true the first time a nonce+hash pair is redeemed, false on replay. */
  redeem(nonce, hash) {
    if (this.data.redeemedNonces.includes(nonce) || this.data.redeemedHashes.includes(hash))
      return false;
    this.data.redeemedNonces.push(nonce);
    this.data.redeemedHashes.push(hash);
    this.save();
    return true;
  }
  audit(agentId) {
    const rows = this.data.payments.filter((p) => !agentId || p.agentId === agentId);
    const total = rows.reduce((s, p) => s + BigInt(p.amountStroops), 0n);
    return { count: rows.length, totalStroops: total, payments: rows };
  }
}
