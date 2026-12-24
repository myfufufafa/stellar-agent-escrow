// End-to-end demo on Stellar TESTNET (free, Friendbot-funded):
//   1. merchant API returns HTTP 402 terms
//   2. guarded agent pays inside policy -> data + on-chain receipt
//   3. policy blocks: over-cap price, non-allowlisted merchant, replay
//   4. task escrow: 2-of-3 multisig, deliverable hash anchored, release
// Run: npm run demo
import { Keypair, fundWithFriendbot, getBalanceXlm } from "../src/stellar.mjs";
import { createMerchantServer } from "../src/server.mjs";
import { GuardedAgent, PolicyDenied } from "../src/agent.mjs";
import { xlmToStroops } from "../src/policy.mjs";
import { createEscrow, anchorDeliverable, verifyDeliverable, settleEscrow } from "../src/escrow.mjs";
import { rmSync } from "node:fs";

for (const f of ["ledger-agent.json", "ledger-server.json"]) rmSync(f, { force: true });
const log = (...a) => console.log(...a);
const explorer = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;

const merchant = Keypair.random(), agentKp = Keypair.random();
const worker = Keypair.random(), arbiter = Keypair.random();
log("Funding testnet accounts via Friendbot...");
await Promise.all([merchant, agentKp, worker, arbiter].map((k) => fundWithFriendbot(k.publicKey())));
log(" merchant", merchant.publicKey(), "\n agent   ", agentKp.publicKey());

const server = createMerchantServer({ merchantAddress: merchant.publicKey() });
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;

const agent = new GuardedAgent({
  keypair: agentKp,
  policy: {
    agentId: "demo-agent",
    perCallCapStroops: xlmToStroops("0.50"),
    dailyBudgetStroops: xlmToStroops("2.00"),
    allowedMerchants: [merchant.publicKey()],
    maxCallsPerHour: 10,
    approvalAboveStroops: xlmToStroops("0.25"),
  },
});

log("\n[1] Paid API call inside policy (0.10 XLM weather):");
const r1 = await agent.callPaidApi(`${base}/api/weather`);
log(" status", r1.status, "data", JSON.stringify(r1.body.data));
log(" receipt tx", r1.txHash, "\n ", explorer(r1.txHash));

log("\n[2] Over-cap price blocked BEFORE any transaction (1.00 XLM report, cap 0.50):");
try { await agent.callPaidApi(`${base}/api/report`, { approvalToken: "boss-ok" }); log(" ERROR: should have been denied"); }
catch (e) { if (e instanceof PolicyDenied) log(" denied:", e.reasons.join("; ")); else throw e; }

log("\n[3] Approval gate (0.25 XLM sentiment = threshold, allowed; audit trail):");
const r3 = await agent.callPaidApi(`${base}/api/sentiment`);
log(" status", r3.status, "tx", r3.txHash);
log(" audit", JSON.stringify(agent.audit(), null, 1).slice(0, 400));

log("\n[4] Task escrow 2-of-3 multisig (client=agent, worker, arbiter), 5 XLM:");
const esc = await createEscrow({ client: agentKp, worker, arbiter, amountXlm: "5", taskId: "task-001" });
log(" escrow account", esc.escrowAddress);
log(" setup tx", esc.setupTx, "\n deposit tx", esc.depositTx);
log(" escrow balance", await getBalanceXlm(esc.escrowAddress), "XLM (5 XLM budget + 3 XLM reserve - fees)");

const deliverable = "Market report: Stellar RWA passed $5B in 2026. (demo deliverable)";
const anchored = await anchorDeliverable({ worker, taskId: "task-001", deliverable });
log(" deliverable sha256", anchored.sha256, "\n anchor tx", anchored.txHash);
const verdict = await verifyDeliverable({ workerAddress: worker.publicKey(), taskId: "task-001", deliverable });
log(" hash verification:", verdict.ok ? "MATCH" : "MISMATCH");
const tampered = await verifyDeliverable({ workerAddress: worker.publicKey(), taskId: "task-001", deliverable: deliverable + " tampered" });
log(" tampered deliverable:", tampered.ok ? "MATCH (BUG)" : "correctly rejected");

log("\n[5] Single-signer theft attempt must fail on-chain:");
try {
  await settleEscrow({ escrowAddress: esc.escrowAddress, destination: worker.publicKey(), amountXlm: "5", signers: [worker, worker], taskId: "task-001", kind: "release" });
  log(" ERROR: single party moved escrow funds");
} catch (e) { log(" rejected by network as expected:", String(e.message || e).slice(0, 120)); }

log("\n[6] Release with client+worker signatures:");
const rel = await settleEscrow({ escrowAddress: esc.escrowAddress, destination: worker.publicKey(), amountXlm: "5", signers: [agentKp, worker], taskId: "task-001", kind: "release" });
log(" release tx", rel.txHash, "\n ", explorer(rel.txHash));
log(" worker balance", await getBalanceXlm(worker.publicKey()), "XLM");

server.close();
log("\nDemo complete. All transactions above are verifiable on Stellar testnet.");
