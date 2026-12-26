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

## Category / tags (pick closest in the BUIDL form)
AI Agents, Payments, Blockchain, Stellar

## Tech stack
Node.js >=20 (ES modules, zero build step), @stellar/stellar-sdk, Stellar
Horizon API (testnet), native multisig account thresholds, manageData
SHA-256 anchoring, x402-style HTTP 402 flow, node:test.

## Team
Solo entrant.

## How to run
npm install && npm test (10 unit tests) && npm run demo (full end-to-end
run on Stellar testnet, Friendbot-funded, no keys needed).

## Links
- Repo: https://github.com/myfufufafa/stellar-agent-escrow
- Demo video (85s, optional per official rules):
  https://github.com/myfufufafa/stellar-agent-escrow/blob/master/docs/demo.mp4

## Evidence txs (Stellar testnet, 24 Dec 2026 run)
- Paid API call 0.10 XLM: b635453cc1c373f3965e6185fd0921088b0d9db311849f292cf7a8e02385594f
- Paid API call 0.25 XLM: 5ccd0ea25b46211abc494441994ef20ed306beb732170bc3a924c51ce5426fdf
- Escrow deposit (createAccount 8 XLM): 8af709a96c1900b9821af9d6e9dd0e51c52b5542febe302277670cfbc9fc021e
- Escrow 2-of-3 setup, master weight 0: 8b84770542b810f381440f816419d1ffb8eecabeb76320800d5ca6badb74d57a
- Deliverable SHA-256 anchored: 8d1fecfe71969428d082e5917cb1b0ec6fbe6e661063cbd2eb8c9d49da0b1fdd
- 2-of-3 release to worker: 6f44a7eba0df17e1007019d750e526e069fb0e118ba125526f13d8662fc02335
- Escrow account: GAP7RLXQO7LUKIRF54VM7Q25WJGMRGZLMQPSFVCQGAJAFIJY3X2YYDNS

## Honest scope
Testnet; native XLM (USDC/x402 facilitator next); demo catalog data;
arbiter is a demo keypair; not audited.
