// OrbitGuard merchant server — x402-style pay-per-call API on Stellar testnet.
// Unpaid request  -> HTTP 402 + payment terms (price, merchant, nonce).
// Paid retry      -> server verifies the tx on Horizon (amount, destination,
//                    memo=nonce), enforces one-time redemption, then serves.
// No accounts, no API keys: the Stellar transaction IS the credential.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { verifyPayment } from "./stellar.mjs";
import { Ledger } from "./ledger.mjs";

export const CATALOG = {
  "/api/weather": { priceXlm: "0.10", description: "Weather snapshot (Bogor)", handler: () => ({ city: "Bogor", tempC: 27, condition: "light rain", source: "orbitguard-demo" }) },
  "/api/sentiment": { priceXlm: "0.25", description: "Crypto sentiment snapshot", handler: () => ({ asset: "XLM", score: 62, label: "NEUTRAL-BULLISH", source: "orbitguard-demo" }) },
  "/api/report": { priceXlm: "1.00", description: "Premium market report", handler: () => ({ title: "Stellar 2026 in review", rwaUsd: "5B+", monthlyVolumeUsd: "18.5B", source: "orbitguard-demo" }) },
};

export function createMerchantServer({ merchantAddress, ledgerPath = "ledger-server.json" }) {
  const ledger = new Ledger(ledgerPath);
  const pending = new Map(); // nonce -> {path, priceXlm, expiresAt}

  return createServer(async (req, res) => {
    const send = (code, obj) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(obj, null, 2));
    };
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/") {
      return send(200, {
        service: "OrbitGuard merchant (Stellar testnet)",
        merchant: merchantAddress,
        endpoints: Object.entries(CATALOG).map(([path, v]) => ({ path, priceXlm: v.priceXlm, description: v.description })),
        how: "GET an endpoint -> 402 with terms -> pay on Stellar testnet with memo=nonce -> retry with headers x-payment-hash and x-payment-nonce",
      });
    }
    const item = CATALOG[url.pathname];
    if (!item) return send(404, { error: "not found" });

    const hash = req.headers["x-payment-hash"];
    const nonce = req.headers["x-payment-nonce"];
    if (!hash || !nonce) {
      const n = "og-" + randomBytes(8).toString("hex"); // <=28 bytes memo limit
      pending.set(n, { path: url.pathname, priceXlm: item.priceXlm, expiresAt: Date.now() + 10 * 60_000 });
      res.writeHead(402, { "content-type": "application/json", "x-payment-required": "stellar-testnet" });
      return res.end(JSON.stringify({
        error: "payment required",
        terms: { network: "stellar:testnet", asset: "XLM", amount: item.priceXlm, payTo: merchantAddress, nonce: n, memo: n, expiresInSeconds: 600 },
      }, null, 2));
    }

    const terms = pending.get(nonce);
    if (!terms || terms.path !== url.pathname) return send(400, { error: "unknown or mismatched nonce" });
    if (Date.now() > terms.expiresAt) return send(400, { error: "nonce expired, request fresh terms" });

    const verdict = await verifyPayment({ hash, destination: merchantAddress, amountXlm: terms.priceXlm, nonce })
      .catch((e) => ({ ok: false, reason: `horizon lookup failed: ${e.message}` }));
    if (!verdict.ok) return send(402, { error: "payment not verified", reason: verdict.reason });
    if (!ledger.redeem(nonce, hash)) return send(409, { error: "payment already redeemed (replay blocked)" });
    pending.delete(nonce);

    return send(200, {
      data: item.handler(),
      receipt: { txHash: hash, payer: verdict.from, amountXlm: verdict.amount, ledger: verdict.ledger, explorer: `https://stellar.expert/explorer/testnet/tx/${hash}` },
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const merchant = process.env.MERCHANT_ADDRESS;
  if (!merchant) { console.error("Set MERCHANT_ADDRESS=G... (Stellar testnet)"); process.exit(1); }
  const port = Number(process.env.PORT || 8402);
  createMerchantServer({ merchantAddress: merchant }).listen(port, () =>
    console.log(`OrbitGuard merchant on http://localhost:${port}  merchant=${merchant}`));
}
