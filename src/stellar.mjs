// Stellar testnet helpers: fund via Friendbot, pay with nonce memo, verify on Horizon.
import { Keypair, Horizon, TransactionBuilder, Operation, Asset, Memo, Networks } from "@stellar/stellar-sdk";

export const HORIZON_URL = process.env.HORIZON_URL || "https://horizon-testnet.stellar.org";
export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const server = new Horizon.Server(HORIZON_URL);

export async function fundWithFriendbot(publicKey) {
  const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`friendbot failed: HTTP ${res.status}`);
  return res.json();
}

export async function getBalanceXlm(publicKey) {
  const acct = await server.loadAccount(publicKey);
  const native = acct.balances.find((b) => b.asset_type === "native");
  return native ? native.balance : "0";
}

/** Pay `amountXlm` from agent keypair to merchant, memo = nonce (anti-replay binding). */
export async function payXlm({ sourceKeypair, destination, amountXlm, nonce }) {
  const account = await server.loadAccount(sourceKeypair.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: "1000", // 1000 stroops, comfortably above base fee on testnet
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(Operation.payment({ destination, asset: Asset.native(), amount: String(amountXlm) }))
    .addMemo(Memo.text(nonce))
    .setTimeout(120)
    .build();
  tx.sign(sourceKeypair);
  return submitRobust(tx);
}

/**
 * Verify a payment transaction on Horizon: successful, pays exactly
 * `amountXlm` native XLM to `destination`, memo equals `nonce`.
 * This is what the merchant server runs before serving paid content —
 * it never trusts the client's word.
 */
export async function verifyPayment({ hash, destination, amountXlm, nonce }) {
  const tx = await server.transactions().transaction(hash).call();
  if (!tx.successful) return { ok: false, reason: "transaction not successful" };
  if (tx.memo_type !== "text" || tx.memo !== nonce)
    return { ok: false, reason: `memo mismatch: expected nonce ${nonce}` };
  const ops = await server.operations().forTransaction(hash).call();
  const pay = ops.records.find(
    (o) => o.type === "payment" && o.to === destination && o.asset_type === "native"
  );
  if (!pay) return { ok: false, reason: "no native payment to merchant in transaction" };
  if (Number(pay.amount) !== Number(amountXlm))
    return { ok: false, reason: `amount mismatch: paid ${pay.amount}, price ${amountXlm}` };
  return { ok: true, from: pay.from, amount: pay.amount, ledger: tx.ledger };
}

export { Keypair };

/** Submit with timeout recovery: if Horizon is slow, poll by tx hash
 *  instead of resubmitting (which would double-pay). */
export async function submitRobust(tx) {
  const hash = tx.hash().toString("hex");
  try {
    const r = await server.submitTransaction(tx);
    return { hash: r.hash, ledger: r.ledger };
  } catch (e) {
    if (e?.response?.data?.extras?.result_codes) throw e; // real rejection
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      try {
        const found = await server.transactions().transaction(hash).call();
        if (found.successful) return { hash, ledger: found.ledger };
        throw new Error(`transaction ${hash} failed on-chain`);
      } catch (err) { if (err?.response?.status !== 404 && !/failed on-chain/.test(err.message)) continue; if (/failed/.test(err.message)) throw err; }
    }
    throw new Error(`submit timed out and tx ${hash} not found after 60s`);
  }
}
