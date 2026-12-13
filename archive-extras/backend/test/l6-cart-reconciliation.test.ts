/** Surviving-unit reconciliation is cart bookkeeping, not an order/payment store. */
import assert from "node:assert/strict";
import test from "node:test";
import { RevisionedCheckoutCart, ReconciledCheckoutCart, type CheckoutCartPort, type RevisionedCartSnapshot } from "../src/checkout/cart-reconciliation.js";
import { checkoutCartItems } from "../src/checkout/cart.js";

const sofa = (q = 2) => ({ productId: "right-sofa", variantId: "standard", q });
const bed = (q = 1) => ({ productId: "right-bed", variantId: "queen", q });
const quantities = (cart: RevisionedCheckoutCart) => cart.snapshot().lines.map(({ productId, variantId, q }) => ({ productId, variantId, q }));

test("L6 cart has one revision/CAS mutation owner, stable incarnations, monotonic removals and no trusted local metadata", () => {
  const store = new RevisionedCheckoutCart([{ ...sofa(), price: 1, i: 99, variantLabel: "UNTRUSTED" }]);
  const a = store.snapshot(); assert.deepEqual(Object.keys(a.lines[0]!).sort(), ["incarnation", "productId", "q", "removed", "variantId"]);
  assert.equal(store.compareExchange(a.revision - 1, [sofa(9)]), false); assert.deepEqual(store.snapshot(), a);
  store.replace([sofa(3)]); const b = store.snapshot(); assert.equal(b.lines[0]!.incarnation, a.lines[0]!.incarnation); assert.equal(b.lines[0]!.removed, 0);
  store.replace([sofa(1)]); const c = store.snapshot(); assert.equal(c.lines[0]!.removed, 2); assert.ok(c.revision > b.revision);
  store.replace([]); store.replace([sofa()]); const d = store.snapshot(); assert.notEqual(d.lines[0]!.incarnation, a.lines[0]!.incarnation);
  (d.lines[0] as {q: number}).q = 19; assert.equal(store.snapshot().lines[0]!.q, 2, "snapshots cannot mutate owner state");
  for (const bad of [[sofa(0)], [sofa(21)], [sofa(1.5)], [sofa(), sofa()], [{ i: 0, vi: 0, q: 1 }]]) { const before = store.snapshot(); assert.throws(() => store.replace(bad)); assert.deepEqual(store.snapshot(), before); }
});

test("L6 accepted purchase debits original surviving units only, preserving added quantities, other products and incarnations", () => {
  for (let original = 1; original <= 4; original++) for (let first = 0; first <= 5; first++) for (let second = 0; second <= 5; second++) {
    const store = new RevisionedCheckoutCart([sofa(original)]); const source = new ReconciledCheckoutCart(store); const bought = checkoutCartItems(source.capture());
    let surviving = original; let previous = original;
    for (const q of [first, second]) { surviving = Math.max(0, surviving - Math.max(0, previous - q)); previous = q; store.replace(q === 0 ? [bed()] : [sofa(q), bed()]); }
    const result = source.accepted(bought); assert.equal(result, "updated");
    const expected = [bed(), ...(second - surviving > 0 ? [sofa(second - surviving)] : [])];
    assert.deepEqual(quantities(store), expected, `original ${original}, changes ${first}→${second}: retain all newer additions`);
    const after = store.snapshot(); assert.equal(source.accepted(bought), "retained"); assert.deepEqual(store.snapshot(), after, "duplicate acknowledgment never debits twice");
    assert.throws(() => source.capture(), /Review the cart/);
  }
});

test("L6 quote capture freezes revision and rejects even equal-quantity remove/readd or unrelated edits before submission", () => {
  const store = new RevisionedCheckoutCart([sofa()]); const source = new ReconciledCheckoutCart(store);
  source.capture(); assert.equal(source.unchanged(), true); store.replace([]); store.replace([sofa()]); assert.equal(source.unchanged(), false);
  source.capture(); assert.equal(source.unchanged(), true); store.replace([sofa(), bed()]); assert.equal(source.unchanged(), false);
  assert.deepEqual(checkoutCartItems(source.read()), checkoutCartItems([sofa(), bed()]));
});

test("L6 accepted CAS conflicts re-read then-current revision and recompute from the original purchase without stale overwrite", () => {
  const store = new RevisionedCheckoutCart([sofa()]); let calls = 0; const revisions: number[] = [];
  const source = new ReconciledCheckoutCart({ snapshot: () => store.snapshot(), compareExchange(revision, lines) {
    revisions.push(revision); if (calls++ === 0) store.replace([sofa(5), bed()]); return store.compareExchange(revision, lines);
  } });
  const bought = checkoutCartItems(source.capture()); assert.equal(source.accepted(bought), "updated"); assert.equal(calls, 2); assert.ok(revisions[1]! > revisions[0]!);
  assert.deepEqual(quantities(store), [bed(), sofa(3)]);
});

test("L6 conflict exhaustion/throwing CAS retains cart and retires the debit without confusing order acceptance", () => {
  for (const problem of ["conflict", "throw"] as const) {
    const store = new RevisionedCheckoutCart([sofa()]); let writes = 0;
    const source = new ReconciledCheckoutCart({ snapshot: () => store.snapshot(), compareExchange() { writes++; if (problem === "throw") throw new Error("PRIVATE storage fault"); return false; } });
    const bought = checkoutCartItems(source.capture()); const before = store.snapshot(); assert.equal(source.accepted(bought), "retained");
    assert.equal(writes, problem === "conflict" ? 3 : 1); assert.deepEqual(store.snapshot(), before);
    assert.equal(source.accepted(bought), "retained"); assert.equal(writes, problem === "conflict" ? 3 : 1);
  }
});

test("L6 missing/mismatched purchase and malformed/rollback metadata fail closed without any CAS write", () => {
  const modifications: ((snapshot: RevisionedCartSnapshot) => RevisionedCartSnapshot)[] = [
    (s) => ({ ...s, revision: -1 }), (s) => ({ ...s, revision: NaN }), (s) => ({ ...s, revision: s.revision - 1 }),
    (s) => ({ ...s, lines: [{ ...s.lines[0]!, removed: -1 }] }), (s) => ({ ...s, lines: [{ ...s.lines[0]!, removed: Infinity }] }),
    (s) => ({ ...s, lines: [{ ...s.lines[0]!, incarnation: "bad value" }] }),
  ];
  for (const modify of modifications) {
    const store = new RevisionedCheckoutCart([sofa(3)]); store.replace([sofa(2)]); let changed = false; let writes = 0;
    const port: CheckoutCartPort = { snapshot: () => changed ? modify(store.snapshot()) : store.snapshot(), compareExchange() { writes++; return true; } };
    const source = new ReconciledCheckoutCart(port); const bought = checkoutCartItems(source.capture()); changed = true;
    assert.equal(source.accepted(bought), "retained"); assert.equal(writes, 0);
  }
  for (const issue of ["missing", "mismatch", "counter-rollback"] as const) {
    const store = new RevisionedCheckoutCart([sofa(3)]); store.replace([sofa(2)]); let rollback = false; let writes = 0;
    const source = new ReconciledCheckoutCart({ snapshot() { const s = store.snapshot(); return rollback ? { ...s, lines: s.lines.map((line) => ({ ...line, removed: 0 })) } : s; }, compareExchange() { writes++; return true; } });
    const bought = [...(issue === "missing" ? checkoutCartItems([sofa()]) : checkoutCartItems(source.capture()))];
    if (issue === "mismatch") bought[0] = { ...bought[0]!, quantity: 1 };
    if (issue === "counter-rollback") rollback = true;
    assert.equal(source.accepted(bought), "retained"); assert.equal(writes, 0);
  }
});
