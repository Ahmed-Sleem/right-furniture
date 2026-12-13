import assert from "node:assert/strict";
import test from "node:test";
import { SignJWT, base64url } from "jose";
import { SignedP5QuoteTokens } from "../src/workflows/p5-signed-quote.js";
import type { P5VerifiedQuote } from "../src/workflows/p5-quote-token.js";
import { parseP5CartLines } from "../src/workflows/p5-validation.js";
import { createL4HttpFixture } from "./support/l4-http-fixtures.js";
import { P5_NOW, TEST_P5_WORKFLOW_INPUT as config, p5OrderBody, p5PublicRequest, p5QuoteBody } from "./support/p5-fixtures.js";

const key = new TextEncoder().encode("synthetic-only-quote-key-000000001");
const cart = [{ productId: "right-sofa", variantId: "standard", quantity: 1 }];
const quote = (overrides: Partial<P5VerifiedQuote> = {}): P5VerifiedQuote => ({
  catalogVersion: config.catalog.version, items: cart, expiresAt: new Date(P5_NOW + 300_000).toISOString(), ...overrides,
});
function fixture() {
  let now = P5_NOW;
  return { tokens: new SignedP5QuoteTokens(key, config, { now: () => now }), setTime: (value: number) => { now = value; } };
}
function decode(token: string): { header: Record<string, unknown>; payload: Record<string, unknown> } {
  const [header, payload] = new TextDecoder().decode(base64url.decode(token)).split(".");
  return { header: JSON.parse(new TextDecoder().decode(base64url.decode(header!))), payload: JSON.parse(new TextDecoder().decode(base64url.decode(payload!))) };
}
async function signed(payload: Record<string, unknown>, header: Record<string, unknown> = { alg: "HS256", typ: "rf-quote+jwt" }, secret = key): Promise<string> {
  return base64url.encode(await new SignJWT(payload).setProtectedHeader(header as { alg: string }).sign(secret));
}

test("signed quote: real stateless independent verifier, opaque bounded maximum cart, canonical order and no PII/price claims", async () => {
  const { tokens } = fixture();
  const token = await tokens.issue(quote());
  assert.match(token, /^[A-Za-z0-9_-]{32,2048}$/u);
  const fresh = new SignedP5QuoteTokens(key, config, { now: () => P5_NOW });
  assert.deepEqual(await fresh.verify(token, cart), quote());
  const frozen = (await fresh.verify(token, cart))!;
  assert.ok(Object.isFrozen(frozen)); assert.ok(Object.isFrozen(frozen.items)); assert.ok(Object.isFrozen(frozen.items[0]));
  for (const ttl of [60, 3600]) {
    const now = P5_NOW + 999;
    const boundaryConfig = { ...config, quoteTtlSeconds: ttl };
    const boundary = new SignedP5QuoteTokens(new Uint8Array(64).fill(11), boundaryConfig, { now: () => now });
    const exact = quote({ expiresAt: new Date(now + ttl * 1000).toISOString() });
    assert.deepEqual(await boundary.verify(await boundary.issue(exact), cart), exact);
  }
  const maxHost = ["a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(61)].join(".");
  const maxVersion = "v".repeat(64);
  const maximum = new SignedP5QuoteTokens(key, { ...config, expectedPublicHost: maxHost, catalog: { ...config.catalog, version: maxVersion } }, { now: () => P5_NOW });
  const maxClaims = quote({ catalogVersion: maxVersion });
  const maxClaimsToken = await maximum.issue(maxClaims);
  assert.match(maxClaimsToken, /^[A-Za-z0-9_-]{32,2048}$/u); assert.deepEqual(await maximum.verify(maxClaimsToken, cart), maxClaims);
  assert.deepEqual(Object.keys(decode(token).payload).sort(), ["aud", "cart", "cv", "e", "exp", "iat", "iss"]);
  const decoded = JSON.stringify(decode(token));
  for (const forbidden of ["right-sofa", "standard", "customer", "mobile", "email", "address", "price", "payment", "piastres", new TextDecoder().decode(key)]) assert.ok(!decoded.includes(forbidden), forbidden);
  const large = Array.from({ length: 30 }, (_, n) => ({ productId: `p${String(n).padStart(2, "0")}${"x".repeat(61)}`, variantId: "v".repeat(64), quantity: 20 }));
  const max = quote({ items: large }); const maxToken = await tokens.issue(max);
  assert.ok(maxToken.length <= 2048); assert.equal(maxToken.length, token.length);
  const result = await fresh.verify(maxToken, [...large].reverse());
  assert.deepEqual(result!.items, parseP5CartLines(large.map((line) => ({ product_id: line.productId, variant_id: line.variantId, quantity: line.quantity }))));
});

test("signed quote: altered carts, token/key/host/catalog/purpose and noncanonical or malformed encodings fail closed", async () => {
  const { tokens } = fixture(); const token = await tokens.issue(quote());
  for (const lines of [[], [{ ...cart[0]!, quantity: 2 }], [{ ...cart[0]!, productId: "right-bed" }], [{ ...cart[0]!, variantId: "king" }], [cart[0]!, cart[0]!], [{ ...cart[0]!, quantity: 0 }], [{ ...cart[0]!, productId: "bad/id" }]]) assert.equal(await tokens.verify(token, lines), undefined);
  for (const value of ["", "x".repeat(2049), token + "=", "!" + token.slice(1), "a".repeat(32), base64url.encode("a.b.c"), base64url.encode(new Uint8Array([255])), token.slice(0, -5) + "xxxxx"]) assert.equal(await tokens.verify(value, cart), undefined);
  const parts = new TextDecoder().decode(base64url.decode(token)).split(".");
  assert.equal(await tokens.verify(base64url.encode("\uFEFF" + parts.join(".")), cart), undefined);
  assert.equal(await tokens.verify(base64url.encode(`${parts[0]}.${parts[1]}.`), cart), undefined);
  // Base64 unused trailing bits are not a second token identity.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
  let outerToken = token; let outerVerifier = tokens;
  for (let n = 1; outerToken.length % 4 === 0 && n < 4; n++) {
    const version = config.catalog.version + "x".repeat(n);
    outerVerifier = new SignedP5QuoteTokens(key, { ...config, catalog: { ...config.catalog, version } }, { now: () => P5_NOW });
    outerToken = await outerVerifier.issue(quote({ catalogVersion: version }));
  }
  assert.ok(await outerVerifier.verify(outerToken, cart));
  for (const [label, encoded, rebuild] of [
    ["outer", outerToken, (value: string) => value],
    ["signature", parts[2]!, (value: string) => base64url.encode(`${parts[0]}.${parts[1]}.${value}`)],
  ] as const) {
    assert.notEqual(encoded.length % 4, 0, label);
    const altered = encoded.slice(0, -1) + alphabet[alphabet.indexOf(encoded.at(-1)!) + 1];
    assert.deepEqual(base64url.decode(altered), base64url.decode(encoded));
    assert.equal(await (label === "outer" ? outerVerifier : tokens).verify(rebuild(altered), cart), undefined, label);
  }
  for (const service of [
    new SignedP5QuoteTokens(new Uint8Array(32).fill(19), config, { now: () => P5_NOW }),
    new SignedP5QuoteTokens(key, { ...config, expectedPublicHost: "other.synthetic.test" }, { now: () => P5_NOW }),
    new SignedP5QuoteTokens(key, { ...config, catalog: { ...config.catalog, version: "next-version" } }, { now: () => P5_NOW }),
  ]) assert.equal(await service.verify(token, cart), undefined);
  const { payload } = decode(token);
  const changes: Record<string, unknown>[] = [
    { ...payload, cv: "next-version" }, { ...payload, aud: "https://other.synthetic.test" },
    { ...payload, aud: [payload.aud] }, { ...payload, iss: "right-furniture:proof:v1" },
    { ...payload, cart: "x".repeat(43) }, { ...payload, cart: "!".repeat(43) },
    { ...payload, customer: "must-not-pass" }, { ...payload, e: "2027-02-30T10:00:00Z" },
    { ...payload, exp: (payload.exp as number) + 1 }, { ...payload, iat: (payload.iat as number) + 1 },
    { ...payload, iat: 0 }, { ...payload, iat: (payload.iat as number) - 301 },
    { ...payload, iat: (payload.iat as number) + 0.5 }, { ...payload, iat: (payload.iat as number) - 0.5 }, { ...payload, exp: "later" },
    { ...payload, exp: (payload.exp as number) + 3600, e: new Date(P5_NOW + 3900_000).toISOString() },
  ];
  for (const property of Object.keys(payload)) { const missing = { ...payload }; delete missing[property]; changes.push(missing); }
  for (const claims of changes) assert.equal(await tokens.verify(await signed(claims), cart), undefined, JSON.stringify(claims));
  for (const header of [{ alg: "HS384", typ: "rf-quote+jwt" }, { alg: "HS256", typ: "JWT" }, { alg: "HS256", typ: "RF-QUOTE+JWT" }, { alg: "HS256", typ: "rf-quote+jwt", kid: "extra" }, { alg: "HS256" }]) {
    assert.equal(await tokens.verify(await signed(payload, header, new Uint8Array(64).fill(7)), cart), undefined);
    if (header.alg === "HS256") assert.equal(await tokens.verify(await signed(payload, header), cart), undefined);
  }
  const key64 = new Uint8Array(64).fill(7);
  const algorithmVerifier = new SignedP5QuoteTokens(key64, config, { now: () => P5_NOW });
  for (const alg of ["HS384", "HS512"]) assert.equal(await algorithmVerifier.verify(await signed(payload, { alg, typ: "rf-quote+jwt" }, key64), cart), undefined);
  assert.equal(await tokens.verify(base64url.encode(`${base64url.encode(JSON.stringify({ alg: "none", typ: "rf-quote+jwt" }))}.${parts[1]}.`), cart), undefined);
  assert.equal(await tokens.verify(base64url.encode(`${parts[0]}.${parts[1]}.${parts[2]!.slice(0, -4)}AAAA`), cart), undefined);
});

test("signed quote: strict issue configuration/claims, exact millisecond expiry, clock bounds and defensive snapshots", async () => {
  const { tokens, setTime } = fixture();
  for (const secret of [new Uint8Array(31), new Uint8Array(65), undefined]) assert.throws(() => new SignedP5QuoteTokens(secret as Uint8Array, config), /^Error: Quote verification is unavailable\.$/u);
  assert.throws(() => new SignedP5QuoteTokens(key, { ...config, expectedPublicHost: "https://bad.test" }), /unavailable/u);
  assert.throws(() => new SignedP5QuoteTokens(key, { ...config, quoteTtlSeconds: 0 }), /unavailable/u);
  assert.throws(() => new SignedP5QuoteTokens(key, config, { now: 4 as unknown as () => number }), /unavailable/u);
  for (const value of [quote({ catalogVersion: "changed" }), quote({ items: [] }), quote({ expiresAt: "2027-02-30T00:00:00Z" }), quote({ expiresAt: new Date(P5_NOW).toISOString() }), quote({ expiresAt: new Date(P5_NOW + 300_001).toISOString() })]) await assert.rejects(tokens.issue(value), /^Error: Quote verification is unavailable\.$/u);
  const token = await tokens.issue(quote({ expiresAt: new Date(P5_NOW + 60_123).toISOString() }));
  setTime(P5_NOW + 60_122); assert.ok(await tokens.verify(token, cart));
  setTime(P5_NOW + 60_123); assert.equal(await tokens.verify(token, cart), undefined);
  setTime(P5_NOW - 1000); assert.equal(await tokens.verify(token, cart), undefined);
  for (const value of [NaN, Infinity, -1, 1.1, P5_NOW + 0.5, Number.MAX_SAFE_INTEGER]) {
    setTime(value); await assert.rejects(tokens.issue(quote()), /unavailable/u); assert.equal(await tokens.verify(token, cart), undefined);
  }
  setTime(P5_NOW);
  const beforeSigned = await tokens.issue(quote());
  assert.ok(await tokens.verify(beforeSigned, cart));
  const mutableKey = new Uint8Array(key); const mutableConfig = structuredClone(config);
  const service = new SignedP5QuoteTokens(mutableKey, mutableConfig, { now: () => P5_NOW });
  mutableKey.fill(2); Object.assign(mutableConfig, { expectedPublicHost: "changed.test", quoteTtlSeconds: 60 }); Object.assign(mutableConfig.catalog, { version: "changed" });
  const input = quote({ items: cart.map((line) => ({ ...line })) }); const pending = service.issue(input);
  Object.assign(input.items[0]!, { quantity: 2 }); const original = await pending;
  const verifier = new SignedP5QuoteTokens(key, config, { now: () => P5_NOW });
  assert.deepEqual(await verifier.verify(original, cart), quote());
});

test("signed quote composed HTTP: tamper/cart/expiry produce no writes; COD original replay stays one order", async () => {
  const store = await createL4HttpFixture();
  try {
    const response = await store.handler(p5PublicRequest("/api/v1/public/checkout/quote", p5QuoteBody()));
    assert.equal(response.status, 200);
    const { data } = await response.json() as { data: { quote_token: string } };
    assert.equal(decode(data.quote_token).header.typ, "rf-quote+jwt");
    const before = await store.state(); const body = p5OrderBody(data.quote_token, { payment_method: "cod" });
    const send = (value: unknown, id = "synthetic-signed-order-key-000001") => store.handler(p5PublicRequest("/api/v1/public/orders", value, { headers: { "Idempotency-Key": id } }));
    for (const changed of [
      { ...body, quote_token: data.quote_token.slice(0, -5) + "xxxxx" },
      { ...body, items: [{ product_id: "right-sofa", variant_id: "standard", quantity: 2 }] },
    ]) { const rejected = await send(changed); assert.equal(rejected.status, 409); assert.equal((await rejected.json() as { error: { code: string } }).error.code, "quote_stale"); assert.deepEqual(await store.state(), before); }
    const first = await send(body); assert.equal(first.status, 201);
    const receipt = (await first.json() as { data: Record<string, unknown> }).data;
    assert.equal(receipt.payment_state, "pay_on_delivery");
    const persisted = await store.state(); const replay = await send(body); assert.equal(replay.status, 200);
    assert.deepEqual((await replay.json() as { data: unknown }).data, receipt); assert.deepEqual(await store.state(), persisted);
    const changedIntent = await send({ ...body, name: "Different Synthetic Customer" }); assert.equal(changedIntent.status, 409); assert.deepEqual(await store.state(), persisted);
    for (let n = 0; n < 5; n++) store.advance();
    assert.equal(await store.publicDependencies.quoteTokens.verify(data.quote_token, cart), undefined);
    const stale = await send(body, "synthetic-expired-order-key-0001"); assert.equal(stale.status, 409); assert.deepEqual(await store.state(), persisted);
    assert.equal((await store.database.query<{ count: number }>("SELECT count(*)::int AS count FROM orders")).rows[0]!.count, 1);
  } finally { await store.database.close(); }
});
