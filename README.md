# Stellar Agent Escrow

**AI agents that can pay — but only inside policy, and only against verified delivery.**

Built for **Stellar Hacks: Full Orbit** (Dec 2026). Two Stellar-native primitives
combined into one agent-commerce stack:

1. **Policy-capped pay-per-call APIs (x402-style).** A merchant API answers
   unpaid requests with `HTTP 402` + payment terms. The agent client checks a
   hard policy — per-call cap, daily budget, merchant allowlist, velocity
   limit, human-approval threshold — *before* building any transaction, pays
   in XLM on Stellar with an anti-replay nonce memo, and retries with the tx
   hash. The merchant verifies amount/destination/memo on Horizon and redeems
   each payment exactly once. No accounts, no API keys: the transaction is
   the credential, the receipt is on-chain.
2. **2-of-3 multisig task escrow.** When an agent hires another agent (or a
   human) for a task, the budget sits in a Stellar escrow account whose
   master key weight is burned to 0. Funds move only with 2 of 3 signatures
   (client / worker / arbiter): release, refund, or arbiter payout. The
   worker anchors the deliverable's SHA-256 on-chain (`manageData`) so the
   client verifies integrity before co-signing release. Enforcement is
   Stellar's native account thresholds — no custom contract to audit.

## Demo video

85-second walkthrough (problem, architecture, live testnet demo output,
tests, on-chain evidence): [docs/demo.mp4](docs/demo.mp4)

## Judges: 60-second verification

```bash
npm install
npm test        # 10 unit tests: policy engine, ledger anti-replay, hashing
npm run demo    # full end-to-end run on Stellar TESTNET (Friendbot, free)
```

The demo funds fresh testnet accounts and executes, live: a paid API call,
an over-cap payment blocked before any transaction exists, an approval-gated
call, escrow creation, deliverable hash anchoring + tamper rejection, a
single-signer theft attempt rejected by the network, and a 2-of-3 release.

### Verified testnet evidence (24 Dec 2026 run)

| Step | Transaction |
|---|---|
| Paid API call 0.10 XLM | [`b635453c…`](https://stellar.expert/explorer/testnet/tx/b635453cc1c373f3965e6185fd0921088b0d9db311849f292cf7a8e02385594f) |
| Paid API call 0.25 XLM | [`5ccd0ea2…`](https://stellar.expert/explorer/testnet/tx/5ccd0ea25b46211abc494441994ef20ed306beb732170bc3a924c51ce5426fdf) |
| Escrow deposit (createAccount 8 XLM) | [`8af709a9…`](https://stellar.expert/explorer/testnet/tx/8af709a96c1900b9821af9d6e9dd0e51c52b5542febe302277670cfbc9fc021e) |
| Escrow 2-of-3 setup, master weight 0 | [`8b847705…`](https://stellar.expert/explorer/testnet/tx/8b84770542b810f381440f816419d1ffb8eecabeb76320800d5ca6badb74d57a) |
| Deliverable SHA-256 anchored | [`8d1fecfe…`](https://stellar.expert/explorer/testnet/tx/8d1fecfe71969428d082e5917cb1b0ec6fbe6e661063cbd2eb8c9d49da0b1fdd) |
| 2-of-3 release to worker | [`6f44a7eb…`](https://stellar.expert/explorer/testnet/tx/6f44a7eba0df17e1007019d750e526e069fb0e118ba125526f13d8662fc02335) |

Escrow account: `GAP7RLXQO7LUKIRF54VM7Q25WJGMRGZLMQPSFVCQGAJAFIJY3X2YYDNS`
(inspect its signers/thresholds on any Stellar explorer).

## Why this, why Stellar

Agent payments shipped on Stellar in 2026 (x402/MPP), but an agent with a
wallet and no guardrails is one prompt injection away from draining itself,
and an agent hiring another agent has no recourse if the work never arrives.
Stellar is unusually suited to fixing both: ~5s finality and sub-cent fees
make per-call payments viable, and native multisig thresholds + `manageData`
give escrow and delivery proofs without deploying a contract.

**Who it's for:** builders running autonomous agents that buy API calls/data
and subcontract tasks; API providers who want per-call revenue without
accounts or API-key management.

## Architecture

```
src/policy.mjs   pure policy engine (stroop-exact, no floats, no I/O)
src/agent.mjs    GuardedAgent: 402 -> policy -> pay -> retry -> receipt
src/server.mjs   merchant API: 402 terms, Horizon verification, anti-replay
src/escrow.mjs   2-of-3 multisig escrow + deliverable hash anchoring
src/ledger.mjs   append-only spend ledger, budget accounting, redemption set
src/stellar.mjs  Horizon helpers, timeout-safe submit (poll by hash, never double-pay)
examples/demo.mjs  one-command end-to-end testnet demo
test/            node:test unit suite
```

Run the merchant standalone: `MERCHANT_ADDRESS=G... npm run server`
(endpoints `/api/weather` 0.10, `/api/sentiment` 0.25, `/api/report` 1.00 XLM).

## Honest scope

- Testnet only in this submission; the code paths are mainnet-identical
  except Friendbot funding in the demo (escrow creation itself uses
  `createAccount`, no Friendbot).
- Payments are native XLM. USDC/SEP-41 settlement via the official x402
  facilitator is the obvious next step and fits the same policy/escrow layer.
- Merchant catalog data is demo data; the payment, verification, policy and
  escrow layers are real and exercised on-chain above.
- Arbiter is a keypair in the demo; production would use an independent
  arbiter service / smart-account policy signer.
- Not audited. Do not use with real funds yet.

## License

MIT
