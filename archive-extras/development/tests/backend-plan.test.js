const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const BACKEND = path.join(ROOT, 'archive-extras/documentation/backend');
const checklist = fs.readFileSync(path.join(BACKEND, 'RIGHT_FURNITURE_BACKEND_CHECKLIST.md'), 'utf8');
const contract = fs.readFileSync(path.join(BACKEND, 'RIGHT_FURNITURE_BACKEND_CONTRACT.md'), 'utf8');

test('backend plan preserves the reviewed minimal scope and remains implementation-blocked', () => {
  assert.match(checklist, /\*\*Version:\*\* 3\.0 — pre-implementation re-audit complete/);
  assert.match(contract, /\*\*Version:\*\* 1\.1 — re-audited implementation contract/);
  assert.match(checklist, /No backend repository\/package, provider account, database, payment configuration, DNS record, secret, storage bucket, or real customer\/staff record has been created\./);
  assert.match(checklist, /P0 owner evidence and separate explicit authorization are incomplete\./);
  assert.match(contract, /expressly authorizes P1/);
  assert.doesNotMatch(`${checklist}\n${contract}`, /\b(?:Fastify|Hostinger|Drizzle)\b/, 'the re-audited Cloudflare/Neon plan must not revive retired stack guidance');
});

test('backend plan preserves money, order, customer, and public-dashboard truth', () => {
  const plan = `${checklist}\n${contract}`;
  assert.match(plan, /EGP 1,000 flat delivery once per order/);
  assert.match(plan, /`DELIVERY_FEE_PIASTRES=100000`/);
  assert.match(contract, /delivery_fee_piastres` is exactly `100000` once per order/);
  assert.match(contract, /new → contacted → confirmed → completed/);
  assert.match(contract, /normalizes them to a valid E\.164 Egyptian mobile/);
  assert.match(contract, /Old snapshots remain historical truth/);
  assert.match(checklist, /must not adapt or revive that material/);
  assert.match(contract, /There are intentionally no endpoints or views for Products, stock\/inventory, availability, delivery settings, payment settings, secrets, users, roles, or account management\./);
});

test('backend plan preserves audited payment, proof, and provider authority', () => {
  const plan = `${checklist}\n${contract}`;
  assert.match(contract, /single customer-provided InstaPay proof image/);
  assert.match(contract, /maximum \*\*2 MiB\*\*/);
  assert.match(contract, /At most one accepted proof exists/);
  assert.match(contract, /gateway_unknown/);
  assert.match(contract, /documented SHA-512 HMAC over the current required canonical callback fields/);
  assert.match(contract, /A verified callback is the sole card state authority/);
  assert.match(checklist, /Research did not establish a public merchant webhook\/reconciliation API/);
  assert.match(contract, /does not use a generic raw-body HMAC rule/);
});

test('backend plan preserves Access verification, anti-CSRF, portability, and source re-check', () => {
  const plan = `${checklist}\n${contract}`;
  assert.match(contract, /Cf-Access-Jwt-Assertion/);
  assert.match(contract, /expected issuer\/team domain, expected application AUD, `exp`, `nbf`, subject, and token email/);
  assert.match(contract, /__Host-` scoped CSRF cookie plus `X-RF-CSRF` request header/);
  assert.match(checklist, /Hyperdrive with `pg` for Neon/);
  assert.match(contract, /Do not combine it with a Neon serverless-driver pool/);
  assert.match(checklist, /Research ledger and implementation-day re-check/);
  assert.match(checklist, /Re-check the live documents on implementation day/);
});
