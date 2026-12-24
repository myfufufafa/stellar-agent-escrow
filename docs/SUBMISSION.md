# DoraHacks submission draft — Stellar Hacks: Full Orbit
Deadline: 29 Dec 2026 20:00 UTC (30 Dec 03:00 WIB). Pool $10,000 XLM, top 10.

## Title
Stellar Agent Escrow — policy-capped agent payments with 2-of-3 task escrow

## One-liner
AI agents that can pay per API call inside hard budget policy, and hire each
other through Stellar-native 2-of-3 multisig escrow with on-chain delivery proofs.

## Description (paste-ready)
Agent payments went live on Stellar in 2026, but an agent wallet without
guardrails is one prompt injection from draining itself, and an agent hiring
another agent has no recourse if work never arrives.

Stellar Agent Escrow combines two Stellar-native primitives:
1) x402-style pay-per-call APIs gated by a policy engine (per-call cap, daily
budget, merchant allowlist, velocity limit, human-approval threshold) checked
before any transaction is built; merchant verifies payment on Horizon and
redeems each nonce exactly once (anti-replay).
2) Task escrow enforced by Stellar account thresholds: a 2-of-3 multisig
escrow account (client/worker/arbiter) with master key weight burned to 0,
plus SHA-256 deliverable anchoring via manageData, verified before release.

Everything runs on Stellar testnet today; escrow creation uses createAccount
(no Friendbot) so the same code works on mainnet. Demo: npm install && npm run demo.
Tests: npm test (10 unit tests).

## Links
- Repo: https://github.com/myfufufafa/stellar-agent-escrow
- Evidence txs: see README "Verified testnet evidence" table
- Demo video: TODO (<=2.5 min screen recording of npm run demo)

## Honest scope
Testnet; native XLM (USDC/x402 facilitator next); demo catalog data;
arbiter is a demo keypair; not audited.
