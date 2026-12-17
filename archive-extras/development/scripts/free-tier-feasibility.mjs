/** Repeatable LOCAL workerd/D1 experiment. Never deploys or accesses Cloudflare/GitHub accounts. */
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from '../../backend/node_modules/miniflare/dist/src/index.js';
import { build } from '../../backend/node_modules/esbuild/lib/main.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MAX = 2097152;
const schema = `CREATE TABLE objects (id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('image','fence')), size INTEGER NOT NULL, digest TEXT NOT NULL); CREATE TABLE chunks (object_id TEXT NOT NULL REFERENCES objects(id), sequence INTEGER NOT NULL, bytes BLOB NOT NULL CHECK(length(bytes) BETWEEN 1 AND 32768), PRIMARY KEY(object_id,sequence));`;
const counters = (results) => results.reduce((sum, x) => ({ rows_read: sum.rows_read + x.meta.rows_read, rows_written: sum.rows_written + x.meta.rows_written }), { rows_read: 0, rows_written: 0 });

async function profiler(mf) {
  const base = (await mf.getInspectorURL()).href.replace('ws:', 'http:');
  const targets = await fetch(new URL('/json/list', base)).then(r => r.json());
  const target = targets.find(x => x.id === 'core:user:');
  assert.ok(target, 'local user-isolate inspector exists');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', fail, { once: true }); });
  const pending = new Map(); let id = 0;
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result); } });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
  await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 100 });
  return {
    async measure(action) {
      await send('Profiler.start'); const start = performance.now();
      const result = await action(); const wall = performance.now() - start;
      const { profile } = await send('Profiler.stop');
      const nodes = new Map(profile.nodes.map(x => [x.id, x.callFrame.functionName]));
      let active = 0, idle = 0;
      for (let i = 0; i < (profile.samples?.length ?? 0); i++) {
        const name = nodes.get(profile.samples[i]); const delta = profile.timeDeltas[i];
        if (name === '(idle)' || name === '(program)') idle += delta; else active += delta;
      }
      return { result, timing: { wall_ms: +wall.toFixed(2), sampled_active_ms: +(active / 1000).toFixed(2), excluded_idle_program_ms: +(idle / 1000).toFixed(2) } };
    },
    close() { ws.close(); },
  };
}

/** Synthetic framing fixture exercises the actual existing validator, NOT full image decoding. */
function proof(size = MAX) {
  const b = new Uint8Array(size);
  for (let i = 0; i < b.length; i++) b[i] = i * 131 % 256;
  b.set([255,216,255,192,0,17,8,0,1,0,1,3,1,17,0,2,17,0,3,17,0], 0);
  b.set([255,217], size - 2);
  return b;
}

export async function runFreeFeasibility({ samples = 2, profile = false } = {}) {
  const output = { environment: 'LOCAL workerd + emulated D1; synthetic data only; NOT hosted CPU/quotas/no-card acceptance', proof: {}, integrity: {}, analytics: {} };
  const compiled = await build({ entryPoints: [resolve(ROOT, 'archive-extras/backend/test/support/free-tier-feasibility-worker.js')], bundle: true, write: false, format: 'esm', platform: 'neutral', external: ['node:buffer', 'cloudflare:workers'], logLevel: 'silent' });
  const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: compiled.outputFiles[0].text, compatibilityDate: '2026-11-29', compatibilityFlags: ['nodejs_compat'], d1Databases: ['DB'], durableObjects: { PROOFS: { className: 'ProofExperiment', useSQLite: true } }, ...(profile ? { inspectorPort: 0 } : {}) }));
  let cpu;
  try {
    const db = await mf.getD1Database('DB');
    await db.exec(schema);
    if (profile) cpu = await profiler(mf);
    const measure = async action => {
      if (cpu) return cpu.measure(action);
      const start = performance.now(); const result = await action();
      return { result, timing: { wall_ms: +(performance.now() - start).toFixed(2), sampled_active_ms: null } };
    };
    const body = proof();
    for (const codec of ['blob', 'hex']) {
      const writes = [], reads = [];
      for (let n = 0; n < samples; n++) {
        const key = `${codec}-${n}`;
        const write = await measure(async () => {
          const r = await mf.dispatchFetch(`http://local/proof?key=${key}&codec=${codec}`, { method: 'PUT', body });
          assert.equal(r.status, 201, 'maximum receipt is stored'); const data = await r.json();
          assert.equal(data.statements, 9, 'maximum receipt batch uses nine statements'); return true;
        }); writes.push(write.timing);
        const shape = await db.prepare('SELECT count(*) AS n, sum(length(bytes)) AS size, max(length(bytes)) AS largest FROM chunks WHERE object_id = ?').bind(key).first();
        assert.deepEqual(shape, { n: 64, size: MAX, largest: 32768 }, 'exact full-size binary chunk shape');
        const read = await measure(async () => {
          const r = await mf.dispatchFetch(`http://local/proof?key=${key}&codec=${codec}`);
          assert.equal(r.status, 200, 'stored full receipt is readable');
          assert.equal(r.headers.get('cache-control'), 'no-store', 'private experiment response never cached');
          assert.equal(Buffer.compare(Buffer.from(await r.arrayBuffer()), Buffer.from(body)), 0, 'all maximum-size bytes round-trip exactly'); return true;
        }); reads.push(read.timing);
      }
      output.proof[codec] = { bytes: MAX, chunks: 64, write_statements: 9, read_statements: 2, writes, reads };
    }
    const put = (key, bytes = body) => mf.dispatchFetch(`http://local/proof?key=${key}&codec=hex`, { method: 'PUT', body: bytes });
    const fence = key => mf.dispatchFetch(`http://local/fence?key=${key}`, { method: 'POST' });
    const get = key => mf.dispatchFetch(`http://local/proof?key=${key}&codec=hex`);
    assert.equal((await put('hex-0')).status, 409, 'accepted image immutable');
    assert.equal((await fence('hex-0')).status, 409, 'existing image defeats fence');
    assert.equal((await fence('closed')).status, 201, 'durable missing-object fence');
    assert.equal((await put('closed')).status, 409, 'fence defeats late image');
    assert.equal((await get('closed')).status, 404, 'fence is never an image');
    assert.equal((await get('missing')).status, 404, 'missing is not readable');
    assert.equal((await put('oversize', proof(MAX + 1))).status, 422, 'original maximum enforced');
    assert.equal((await put('invalid', new Uint8Array(100))).status, 422, 'invalid image refused');
    await db.exec("CREATE TRIGGER abort_chunk BEFORE INSERT ON chunks WHEN NEW.object_id = 'rollback' AND NEW.sequence = 32 BEGIN SELECT RAISE(ABORT, 'experiment injected failure'); END;");
    assert.equal((await put('rollback')).status, 409, 'mid-batch constraint failure surfaced');
    const rollback = await db.prepare("SELECT (SELECT count(*) FROM objects WHERE id='rollback') AS objects, (SELECT count(*) FROM chunks WHERE object_id='rollback') AS chunks").first();
    assert.deepEqual(rollback, { objects: 0, chunks: 0 }, 'no partially committed object/chunks');
    const race = await Promise.all([put('race'), put('race')]);
    assert.deepEqual(race.map(r => r.status).sort(), [201, 409], 'one create-once winner');
    const mixed = await Promise.all([put('mixed'), fence('mixed')]);
    assert.deepEqual(mixed.map(r => r.status).sort(), [201, 409], 'image/fence race has one winner');
    await db.prepare("UPDATE chunks SET bytes = zeroblob(32768) WHERE object_id = 'hex-0' AND sequence = 1").run();
    assert.equal((await get('hex-0')).status, 422, 'corrupt checksum refused');
    await db.prepare("DELETE FROM chunks WHERE object_id = 'hex-0' AND sequence = 1").run();
    assert.equal((await get('hex-0')).status, 422, 'missing chunk refused');
    output.integrity = { exact_bytes: true, immutable: true, fence: true, rollback: true, concurrent_one_winner: true, image_fence_race: true, corruption_denied: true, missing_chunk_denied: true, oversize_denied: true, invalid_denied: true };

    const doWrites = [], doReads = [];
    const doPut = (key, bytes = body) => mf.dispatchFetch(`http://local/do/proof?key=${key}`, { method: 'PUT', body: bytes });
    const doGet = key => mf.dispatchFetch(`http://local/do/proof?key=${key}`);
    const doFence = key => mf.dispatchFetch(`http://local/do/fence?key=${key}`, { method: 'POST' });
    for (let n = 0; n < samples; n++) {
      const key = `native-${n}`;
      const write = await measure(async () => { const r = await doPut(key); assert.equal(r.status, 201, 'DO maximum binary receipt stored'); await r.arrayBuffer(); });
      const read = await measure(async () => {
        const r = await doGet(key); assert.equal(r.status, 200, 'DO maximum receipt readable');
        assert.equal(r.headers.get('cache-control'), 'no-store', 'DO image no-store');
        assert.equal(Buffer.compare(Buffer.from(await r.arrayBuffer()), Buffer.from(body)), 0, 'DO all maximum bytes exact');
      });
      doWrites.push(write.timing); doReads.push(read.timing);
    }
    assert.equal((await doPut('native-0')).status, 409, 'DO immutable image');
    assert.equal((await doFence('native-0')).status, 409, 'DO image defeats fence');
    assert.equal((await doFence('closed')).status, 201, 'DO fence durable in local storage');
    assert.equal((await doPut('closed')).status, 409, 'DO late image denied by fence');
    assert.equal((await doGet('closed')).status, 404, 'DO fence not image');
    assert.equal((await doPut('rollback')).status, 409, 'DO injected middle-write failure');
    const doRollback = await mf.dispatchFetch('http://local/do/inspect?key=rollback').then(r => r.json());
    assert.deepEqual(doRollback, { objects: 0, chunks: 0 }, 'DO transactionSync fully rolled back');
    assert.deepEqual((await Promise.all([doPut('race'), doPut('race')])).map(r => r.status).sort(), [201,409], 'DO create-once race');
    assert.deepEqual((await Promise.all([doPut('mixed'), doFence('mixed')])).map(r => r.status).sort(), [201,409], 'DO image/fence race');
    assert.equal((await doPut('oversize', proof(MAX + 1))).status, 422, 'DO original size limit');
    assert.equal((await doPut('invalid', new Uint8Array(100))).status, 422, 'DO invalid framing denied');
    await mf.dispatchFetch('http://local/do/corrupt?key=native-0', { method: 'POST' });
    assert.equal((await doGet('native-0')).status, 422, 'DO binary corruption denied');
    output.durable_object_alternative = { bytes: MAX, native_arraybuffer: true, chunks: 64, writes: doWrites, reads: doReads, integrity: 'maximum bytes/immutable/fence/rollback/races/oversize/invalid/corruption PASS locally; NOT real auth, hosted quotas, backup or account acceptance' };

    // Model only the columns/three SQL meanings of P5 aggregateOrders; NOT the real migrated schema.
    await db.exec("CREATE TABLE orders (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, status TEXT NOT NULL, total_piastres INTEGER NOT NULL, payment_method TEXT NOT NULL, payment_state TEXT NOT NULL);");
    // 100,000 rows distributed over 100 UTC dates; 31-day fixture selects exactly 31,000.
    for (let batch = 0; batch < 10; batch++) await db.prepare(`WITH RECURSIVE n(i) AS (SELECT ? UNION ALL SELECT i+1 FROM n WHERE i < ?) INSERT INTO orders SELECT i, datetime('2026-01-01', '+' || (i % 100) || ' days'), CASE (i % 5) WHEN 0 THEN 'new' WHEN 1 THEN 'contacted' WHEN 2 THEN 'confirmed' WHEN 3 THEN 'completed' ELSE 'cancelled' END, 100000, CASE WHEN i % 2 = 0 THEN 'cod' ELSE 'instapay' END, CASE WHEN i % 4 = 0 THEN 'paid' ELSE 'awaiting_proof' END FROM n`).bind(batch * 10000, batch * 10000 + 9999).run();
    const from = '2026-01-01 00:00:00', to = '2026-02-01 00:00:00';
    const original = [
      'SELECT status, count(*) AS count FROM orders WHERE created_at >= ? AND created_at < ? GROUP BY status',
      'SELECT COALESCE(sum(total_piastres), 0) AS total FROM orders WHERE created_at >= ? AND created_at < ?',
      "SELECT count(*) AS count FROM orders WHERE created_at >= ? AND created_at < ? AND payment_method = 'cod' AND payment_state = 'paid'",
    ];
    const fused = `SELECT count(*) AS total_count, COALESCE(sum(total_piastres),0) AS total, COALESCE(sum(payment_method='cod' AND payment_state='paid'),0) AS cod_count, ${['new','contacted','confirmed','completed','cancelled'].map(s => `COALESCE(sum(status='${s}'),0) AS ${s}_count`).join(', ')} FROM orders WHERE created_at >= ? AND created_at < ?`;
    const query = async sql => db.prepare(sql).bind(from, to).all();
    const before = await Promise.all(original.map(query));
    // Equivalent to current composite status/date index: not a leading created_at range index.
    await db.exec('CREATE INDEX orders_status_created_at_idx ON orders(status, created_at DESC); CREATE INDEX orders_analytics_range ON orders(created_at, status, payment_method, payment_state, total_piastres);');
    const indexed = await Promise.all(original.map(query));
    const merged = await query(fused);
    const plan = await db.prepare('EXPLAIN QUERY PLAN ' + fused).bind(from, to).all();
    assert.deepEqual(indexed.map(x => x.results), before.map(x => x.results), 'index preserves current aggregate meaning');
    const row = merged.results[0];
    assert.equal(row.total_count, 31000, '31-day cohort fixture');
    assert.equal(row.total, Number(before[1].results[0].total), 'requested money meaning preserved');
    assert.equal(row.cod_count, Number(before[2].results[0].count), 'COD count meaning preserved');
    for (const r of before[0].results) assert.equal(row[`${r.status}_count`], r.count, 'each status preserved');
    assert.equal(counters([merged]).rows_written, 0, 'analytics does not write data');
    assert.ok(counters([merged]).rows_read < counters(before).rows_read, 'indexed fused analytics reduces scanned reads');
    assert.ok(plan.results.some(x => /SEARCH.*COVERING INDEX orders_analytics_range/.test(x.detail)), 'range uses covering index, not all-history scan');
    const empty = await db.prepare(fused).bind('2025-01-01 00:00:00', '2025-01-02 00:00:00').first();
    assert.ok(Object.values(empty).every(x => x === 0), 'empty cohort has explicit integer zero aggregates');
    // A selected old order changing now changes its historical creation-cohort report, not a cashflow ledger.
    await db.prepare("UPDATE orders SET status = 'cancelled', payment_state = 'paid' WHERE id = 2").run();
    const changed = (await query(fused)).results[0];
    assert.equal(changed.cancelled_count, row.cancelled_count + 1, 'historical cohort reflects later current status');
    assert.equal(changed.confirmed_count, row.confirmed_count - 1, 'old status removed exactly once');
    assert.equal(changed.total, row.total, 'cancellation keeps requested total meaning');
    assert.equal(changed.cod_count, row.cod_count + 1, 'COD count follows current paid state, not payment day');
    output.analytics = { model_rows: 100000, selected_rows: 31000, unindexed_three_queries: counters(before), indexed_three_queries: counters(indexed), indexed_one_query: counters([merged]), query_plan: plan.results, result: row, note: 'Local D1 meta, query shape/model only. Index adds storage/writes; actual auth/quota/whole-schema and hosted figures unverified.' };
    return output;
  } finally { cpu?.close(); await mf.dispose(); }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  runFreeFeasibility({ samples: 3, profile: process.argv.includes('--profile') }).then(x => console.log(JSON.stringify(x, null, 2))).catch(e => { console.error(e); process.exitCode = 1; });
}
