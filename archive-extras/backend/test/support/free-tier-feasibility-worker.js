/** LOCAL EXPERIMENT ONLY. No app import/mount, deployment config, real auth or provider calls. */
import { Buffer } from 'node:buffer';
import { DurableObject } from 'cloudflare:workers';
import { validateSingleP6ProofImage } from '../../src/workflows/p6-image.ts';
const CHUNK = 32768;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/do/')) return env.PROOFS.getByName('local-synthetic-proof-store').fetch(request);
    const key = url.searchParams.get('key');
    const hex = url.searchParams.get('codec') === 'hex';
    if (url.pathname === '/fence') {
      try {
        await env.DB.prepare("INSERT INTO objects (id, kind, size, digest) VALUES (?, 'fence', 0, '')").bind(key).run();
        return new Response(null, { status: 201 });
      } catch { return new Response(null, { status: 409 }); }
    }
    if (request.method === 'PUT') {
      let image;
      try { image = await validateSingleP6ProofImage([new Uint8Array(await request.arrayBuffer())]); }
      catch { return new Response(null, { status: 422 }); }
      const statements = [env.DB.prepare("INSERT INTO objects (id, kind, size, digest) VALUES (?, 'image', ?, ?)").bind(key, image.byteSize, image.checksumSha256)];
      for (let first = 0; first < image.bytes.length / CHUNK; first += 8) {
        const tuples = [], values = [];
        for (let i = first; i < Math.min(first + 8, Math.ceil(image.bytes.length / CHUNK)); i++) {
          const part = image.bytes.slice(i * CHUNK, (i + 1) * CHUNK);
          tuples.push(hex ? '(?, ?, unhex(?))' : '(?, ?, ?)');
          values.push(key, i, hex ? Buffer.from(part).toString('hex') : part.buffer);
        }
        statements.push(env.DB.prepare(`INSERT INTO chunks (object_id, sequence, bytes) VALUES ${tuples.join(',')}`).bind(...values));
      }
      try {
        await env.DB.batch(statements);
        return Response.json({ statements: statements.length }, { status: 201 });
      } catch { return new Response(null, { status: 409 }); }
    }
    const meta = await env.DB.prepare("SELECT * FROM objects WHERE id = ? AND kind = 'image'").bind(key).first();
    if (!meta) return new Response(null, { status: 404 });
    const rows = await env.DB.prepare(`SELECT sequence, ${hex ? 'hex(bytes)' : 'bytes'} AS bytes FROM chunks WHERE object_id = ? ORDER BY sequence`).bind(key).all();
    const bytes = new Uint8Array(meta.size);
    let offset = 0;
    try {
      if (rows.results.length !== Math.ceil(meta.size / CHUNK)) throw Error('count');
      for (const [i, row] of rows.results.entries()) {
        const part = hex ? Buffer.from(row.bytes, 'hex') : Uint8Array.from(row.bytes);
        if (row.sequence !== i || part.length !== Math.min(CHUNK, meta.size - offset)) throw Error('shape');
        bytes.set(part, offset); offset += part.length;
      }
      const image = await validateSingleP6ProofImage([bytes]);
      if (offset !== meta.size || image.checksumSha256 !== meta.digest) throw Error('checksum');
      return new Response(bytes, { headers: { 'Content-Type': image.mediaType, 'Cache-Control': 'no-store' } });
    } catch { return new Response(null, { status: 422 }); }
  },
};

/** Alternative experiment: private native binary SQL, no D1 JSON binary bridge. */
export class ProofExperiment extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS objects (id TEXT PRIMARY KEY, kind TEXT NOT NULL, size INTEGER NOT NULL, digest TEXT NOT NULL); CREATE TABLE IF NOT EXISTS chunks (object_id TEXT NOT NULL REFERENCES objects(id), sequence INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(object_id,sequence));");
  }
  async fetch(request) {
    const url = new URL(request.url), key = url.searchParams.get('key');
    if (url.pathname === '/do/inspect') {
      return Response.json(this.sql.exec('SELECT (SELECT count(*) FROM objects WHERE id = ?) AS objects, (SELECT count(*) FROM chunks WHERE object_id = ?) AS chunks', key, key).one());
    }
    if (url.pathname === '/do/corrupt') {
      this.sql.exec('UPDATE chunks SET bytes = zeroblob(32768) WHERE object_id = ? AND sequence = 1', key);
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/do/fence') {
      try { this.sql.exec("INSERT INTO objects VALUES (?, 'fence', 0, '')", key); return new Response(null, { status: 201 }); }
      catch { return new Response(null, { status: 409 }); }
    }
    if (request.method === 'PUT') {
      let image;
      try { image = await validateSingleP6ProofImage([new Uint8Array(await request.arrayBuffer())]); }
      catch { return new Response(null, { status: 422 }); }
      try {
        this.ctx.storage.transactionSync(() => {
          this.sql.exec("INSERT INTO objects VALUES (?, 'image', ?, ?)", key, image.byteSize, image.checksumSha256);
          for (let i = 0; i < Math.ceil(image.byteSize / CHUNK); i++) {
            if (key === 'rollback' && i === 32) throw Error('local deliberate transaction failure');
            this.sql.exec('INSERT INTO chunks VALUES (?, ?, ?)', key, i, image.bytes.slice(i * CHUNK, (i + 1) * CHUNK));
          }
        });
        return new Response(null, { status: 201 });
      } catch { return new Response(null, { status: 409 }); }
    }
    const meta = this.sql.exec("SELECT * FROM objects WHERE id = ? AND kind = 'image'", key).toArray()[0];
    if (!meta) return new Response(null, { status: 404 });
    const rows = this.sql.exec('SELECT sequence, bytes FROM chunks WHERE object_id = ? ORDER BY sequence', key).toArray();
    const bytes = new Uint8Array(meta.size); let offset = 0;
    try {
      if (rows.length !== Math.ceil(meta.size / CHUNK)) throw Error('count');
      for (const [i, row] of rows.entries()) {
        if (!(row.bytes instanceof ArrayBuffer)) throw Error('not native binary');
        const part = new Uint8Array(row.bytes);
        if (row.sequence !== i || part.length !== Math.min(CHUNK, meta.size - offset)) throw Error('shape');
        bytes.set(part, offset); offset += part.length;
      }
      const image = await validateSingleP6ProofImage([bytes]);
      if (offset !== meta.size || image.checksumSha256 !== meta.digest) throw Error('checksum');
      return new Response(bytes, { headers: { 'Content-Type': image.mediaType, 'Cache-Control': 'no-store' } });
    } catch { return new Response(null, { status: 422 }); }
  }
}
