#!/usr/bin/env node
// Writes the body for POST /identity/verifications, signed by a wallet made on the spot and thrown away.
// Copy next to compliance.mjs (needs the project's viem). Local or test deployments only.
// Usage: node make-siwe-fixture.mjs http://127.0.0.1:3026/api/v1 <SIWE_DOMAIN> <chainId> verify.json
import { writeFileSync } from 'node:fs';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { createSiweMessage } from 'viem/siwe';

const [base, domain, chainIdArg, out] = process.argv.slice(2);
const chainId = Number(chainIdArg);
if (!out || !Number.isSafeInteger(chainId)) { console.error('usage: make-siwe-fixture.mjs <base-url> <domain> <chainId> <out.json>'); process.exit(2); }
const account = privateKeyToAccount(generatePrivateKey());
const res = await fetch(`${base}/identity/challenges`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, chainId }) });
if (!res.ok) { console.error(`FAIL challenge: HTTP ${res.status}`); process.exit(1); }
const { nonce } = await res.json();
const message = createSiweMessage({ address: account.address, chainId, domain, nonce, uri: `https://${domain}`, version: '1', issuedAt: new Date() });
writeFileSync(out, `${JSON.stringify({ message, signature: await account.signMessage({ message }) })}\n`);
console.log(`wrote ${out} for throwaway wallet ${account.address}`);
