// AgentEscrow — task escrow for AI agents on Stellar, enforced on-chain
// with a native 2-of-3 multisig escrow account (client / worker / arbiter).
// No custom contract needed: Stellar account thresholds ARE the enforcement.
//   release  = client + worker signatures (happy path)
//   refund   = client + arbiter signatures (deadline missed / dispute)
//   payout   = worker + arbiter signatures (client unresponsive)
// Deliverable integrity is anchored on-chain: worker publishes the SHA-256
// of the deliverable in a manageData entry before release.
import { createHash } from "node:crypto";
import { Keypair, TransactionBuilder, Operation, Asset, Memo } from "@stellar/stellar-sdk";
import { server, NETWORK_PASSPHRASE, fundWithFriendbot, submitRobust } from "./stellar.mjs";

export const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");

async function submit(tx, signers) {
  for (const s of signers) tx.sign(s);
  return submitRobust(tx);
}
async function buildTx(sourcePublicKey, ops, memo) {
  const acct = await server.loadAccount(sourcePublicKey);
  const b = new TransactionBuilder(acct, { fee: "2000", networkPassphrase: NETWORK_PASSPHRASE });
  for (const op of ops) b.addOperation(op);
  if (memo) b.addMemo(Memo.text(memo.slice(0, 28)));
  return b.setTimeout(180).build();
}

/**
 * Create + fund a 2-of-3 escrow account for one task.
 * Escrow master key weight is set to 0 after setup, so NOBODY can move
 * funds alone — not even the account creator. That is the whole point.
 */
export async function createEscrow({ client, worker, arbiter, amountXlm, taskId }) {
  const escrow = Keypair.random();
  // 1) Client creates + funds the escrow account with exactly the task
  //    budget + 3 XLM reserve (base reserve for 3 signer subentries) (no Friendbot, works identically on mainnet).
  const starting = (Number(amountXlm) + 3).toFixed(7);
  let tx = await buildTx(client.publicKey(), [
    Operation.createAccount({ destination: escrow.publicKey(), startingBalance: starting }),
  ], `deposit:${taskId}`);
  const deposit = await submit(tx, [client]);

  // 2) Add the three parties as signers, require 2 signatures, and burn
  //    the master key weight to 0 so nobody can move funds alone.
  tx = await buildTx(escrow.publicKey(), [
    Operation.setOptions({ signer: { ed25519PublicKey: client.publicKey(), weight: 1 } }),
    Operation.setOptions({ signer: { ed25519PublicKey: worker.publicKey(), weight: 1 } }),
    Operation.setOptions({ signer: { ed25519PublicKey: arbiter.publicKey(), weight: 1 } }),
    Operation.setOptions({ masterWeight: 0, lowThreshold: 2, medThreshold: 2, highThreshold: 2 }),
  ], `escrow:${taskId}`);
  const setup = await submit(tx, [escrow]);

  return { escrowAddress: escrow.publicKey(), setupTx: setup.hash, depositTx: deposit.hash, amountXlm: String(amountXlm), taskId };
}

/** Worker anchors deliverable hash on-chain (manageData on worker account). */
export async function anchorDeliverable({ worker, taskId, deliverable }) {
  const digest = sha256Hex(deliverable);
  const tx = await buildTx(worker.publicKey(), [
    Operation.manageData({ name: `deliver:${taskId}`.slice(0, 64), value: digest }),
  ], `deliver:${taskId}`);
  const r = await submit(tx, [worker]);
  return { sha256: digest, txHash: r.hash };
}

/** Verify anchored hash matches the deliverable the client received. */
export async function verifyDeliverable({ workerAddress, taskId, deliverable }) {
  const acct = await server.loadAccount(workerAddress);
  const entry = acct.data_attr[`deliver:${taskId}`.slice(0, 64)];
  if (!entry) return { ok: false, reason: "no anchored deliverable hash" };
  const anchored = Buffer.from(entry, "base64").toString("utf8");
  const actual = sha256Hex(deliverable);
  return { ok: anchored === actual, anchored, actual };
}

/**
 * Move escrow funds. Requires exactly the 2-of-3 rule: pass two signers.
 * kind: "release" (to worker) | "refund" (to client). Amount leaves a
 * 1 XLM reserve so the escrow account stays alive for audit.
 */
export async function settleEscrow({ escrowAddress, destination, amountXlm, signers, taskId, kind }) {
  if (!Array.isArray(signers) || signers.length < 2)
    throw new Error("escrow settlement requires 2 of 3 signers");
  const tx = await buildTx(escrowAddress, [
    Operation.payment({ destination, asset: Asset.native(), amount: String(amountXlm) }),
  ], `${kind}:${taskId}`);
  const r = await submit(tx, signers);
  return { txHash: r.hash, ledger: r.ledger, kind, amountXlm: String(amountXlm), destination };
}
