/** Offline safety and privacy proof for the real read-only Actions client. No Cloudflare network or credentials. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { discover, main, checkRevision, githubNotice } = require('../scripts/cloudflare-read-only.cjs');
const env = { EXPECTED_SHA: 'a'.repeat(40), GITHUB_SHA: 'a'.repeat(40), CLOUDFLARE_ACCOUNT_ID: 'b'.repeat(32), CLOUDFLARE_API_TOKEN: 'synthetic-token-not-a-real-credential' };
const privateText = 'PRIVATE_PROVIDER_ACCOUNT_ORIGIN_PASSWORD_EMAIL';
const envelope = (result) => Response.json({ success: true, result, errors: [{ message: privateText }] });
const values = [{ subdomain: 'synthetic-account', secret: privateText }, [{ id: privateText }], { buckets: [{ name: privateText }] }, [{ origin: { password: privateText } }], { auth_domain: 'synthetic-team.cloudflareaccess.com', name: privateText }];
function fixture() {
  const calls = [];
  return { calls, fetchImpl: async (url, options) => { calls.push({ url, options }); return envelope(values[calls.length - 1]); } };
}

test('read-only client uses exactly five fixed HTTPS GET endpoints, no redirects/body/retries and aggregate-only output', async () => {
  const f = fixture(); const result = await discover(env, f.fetchImpl);
  assert.deepEqual(f.calls.map((call) => call.url), ['workers/subdomain', 'workers/workers?page=1&per_page=50', 'r2/buckets?per_page=50', 'hyperdrive/configs?per_page=50', 'access/organizations'].map((suffix) => `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/${suffix}`));
  for (const { options } of f.calls) {
    assert.equal(options.method, 'GET'); assert.equal(options.redirect, 'error'); assert.equal(options.body, undefined);
    assert.equal(options.headers.Authorization, `Bearer ${env.CLOUDFLARE_API_TOKEN}`); assert.ok(options.signal instanceof AbortSignal);
  }
  assert.deepEqual(result, { kind: 'cloudflare_read_only', version: 1, inventory_complete: false, observations: {
    workers_subdomain: { status: 'ok', configured: true }, workers: { status: 'ok', observed_page_count: 1 },
    r2_buckets: { status: 'ok', observed_page_count: 1 }, hyperdrive: { status: 'ok', observed_page_count: 1 }, access_organization: { status: 'ok', configured: true },
  } });
  const text = JSON.stringify(result);
  for (const hidden of [privateText, env.CLOUDFLARE_ACCOUNT_ID, env.CLOUDFLARE_API_TOKEN, 'synthetic-account', 'synthetic-team']) assert.equal(text.includes(hidden), false, hidden);
});

test('revision and credentials are validated before network; CLI preflight never needs token access', async () => {
  for (const overrides of [{ EXPECTED_SHA: '' }, { EXPECTED_SHA: '$(private-command)' }, { GITHUB_SHA: 'c'.repeat(40) }, { CLOUDFLARE_ACCOUNT_ID: '../foreign' }, { CLOUDFLARE_API_TOKEN: 'bad\nvalue' }, { CLOUDFLARE_API_TOKEN: '' }]) {
    let calls = 0; await assert.rejects(discover({ ...env, ...overrides }, async () => { calls++; throw new Error(privateText); })); assert.equal(calls, 0);
  }
  assert.throws(() => checkRevision({ ...env, EXPECTED_SHA: 'A'.repeat(40) }));
  assert.deepEqual(await main({ EXPECTED_SHA: env.EXPECTED_SHA, GITHUB_SHA: env.GITHUB_SHA }, () => assert.fail('preflight network'), ['--preflight']), { code: 0, output: 'Reviewed revision matched; no Cloudflare credentials used.' });
  let unexpectedCalls = 0; const unsupported = await main(env, async () => { unexpectedCalls++; return envelope(values[0]); }, ['https://foreign.invalid']);
  assert.equal(unsupported.code, 1); assert.equal(unsupported.output, 'Unsupported read-only invocation.'); assert.equal(unexpectedCalls, 0);
  assert.equal((await main({}, () => assert.fail('missing credentials network'), [])).output.includes(privateText), false);
});

test('denied/missing/rate-limited and redirect/error reads never log bodies or follow/retry and cannot masquerade as successful setup', async () => {
  for (const status of [301, 401, 403, 404, 429, 500]) {
    let calls = 0;
    const result = await main(env, async () => { calls++; return new Response(privateText, { status, headers: { location: 'https://foreign.invalid' } }); }, []);
    assert.equal(calls, 5); assert.equal(result.code, 1); assert.equal(result.output.includes(privateText), false);
    for (const item of Object.values(JSON.parse(result.output).observations)) assert.equal(item.status, [401, 403, 404, 429].includes(status) ? `http_${status}` : 'http_error');
  }
  const result = await main(env, async () => { throw new Error(privateText); }, []);
  assert.equal(result.code, 1); assert.equal(result.output.includes(privateText), false);
  assert.equal(result.output.includes(env.CLOUDFLARE_API_TOKEN), false);
  assert.equal(Object.values(JSON.parse(result.output).observations).every((item) => item.status === 'unavailable'), true);
});

test('only strict bounded JSON/UTF8/envelope/result shapes are accepted; malformed data is never printed', async () => {
  const bad = [
    [() => new Response(privateText, { headers: { 'content-type': 'text/html' } }), 'invalid_response'],
    [() => new Response('{'+privateText, { headers: { 'content-type': 'application/json' } }), 'unavailable'],
    [() => new Response(Buffer.concat([Buffer.from('{"success":true,"result":{"subdomain":"synthetic-account"},"ignored":"'), Buffer.from([0xff]), Buffer.from('"}')]), { headers: { 'content-type': 'application/json' } }), 'unavailable'],
    [() => Response.json({ success: false, result: values[0], errors: [privateText] }), 'api_error'],
    [() => Response.json({ success: true, result: privateText }), 'invalid_result'],
    [() => new Response(null, { headers: { 'content-type': 'application/json' } }), 'invalid_response'],
    [() => new Response('x', { headers: { 'content-type': 'application/json', 'content-length': '262145' } }), 'response_too_large'],
    [() => new Response('x', { headers: { 'content-type': 'application/json', 'content-length': 'not-a-number' } }), 'response_too_large'],
    [() => new Response(' '.repeat(262145), { headers: { 'content-type': 'application/json' } }), 'response_too_large'],
  ];
  for (const [response, expected] of bad) {
    const result = await main(env, async () => response(), []); assert.equal(result.code, 1); assert.equal(result.output.includes(privateText), false);
    assert.equal(Object.values(JSON.parse(result.output).observations).every((item) => item.status === expected), true, expected);
  }
});

test('deadline covers stalled headers and streamed bodies, aborts every request, without retries or cleanup waits', async () => {
  for (const body of [false, true]) {
    let calls = 0; const signals = [];
    const result = await discover(env, async (url, options) => {
      calls++; signals.push(options.signal);
      return body ? new Response(new ReadableStream({ start() {} }), { headers: { 'content-type': 'application/json' } }) : new Promise(() => {});
    }, 5);
    assert.equal(calls, 5); assert.equal(signals.every((signal) => signal.aborted), true);
    assert.equal(Object.values(result.observations).every((item) => item.status === 'timeout'), true);
  }
});

test('partial inventory success remains explicit; observed counts are not full inventory or provider/Neon acceptance', async () => {
  let calls = 0; const result = await main(env, async () => ++calls === 1 ? envelope(values[0]) : new Response(privateText, { status: 403 }), []);
  assert.equal(result.code, 0); const data = JSON.parse(result.output); assert.equal(data.inventory_complete, false);
  assert.equal(Object.values(data.observations).filter((item) => item.status === 'http_403').length, 4);
  const source = fs.readFileSync(path.join(__dirname, '../scripts/cloudflare-read-only.cjs'), 'utf8');
  assert.doesNotMatch(source, /child_process|execFile|spawn\(|wrangler|\.dev\.vars|process\.env\.(?:DATABASE|NEON)|console\.log\((?:response|data|env|token|account)/u);
});


test('metadata projection rejects malformed hostnames and oversized/poisoned list entries rather than emitting remote strings', async () => {
  for (const [index, replacement] of [[0, { subdomain: "foreign/path" }], [4, { auth_domain: "https://foreign.invalid" }], [1, [null]], [2, { buckets: ["not-an-object"] }], [3, Array.from({ length: 10001 }, () => ({}))]]) {
    let position = 0; const result = await discover(env, async () => { const current = position++; return envelope(current === index ? replacement : values[current]); });
    assert.equal(Object.values(result.observations)[index].status, 'invalid_result');
    assert.equal(JSON.stringify(result).includes('foreign'), false);
  }
});


test('GitHub notice output is sanitized projection only and escapes workflow-command control characters', () => {
  assert.equal(githubNotice('safe%\r\n::error::not-a-command'), '::notice title=Cloudflare read-only metadata::safe%25%0D%0A::error::not-a-command');
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(process.execPath, [path.join(__dirname, '../scripts/cloudflare-read-only.cjs'), '--preflight'], {
    env: { PATH: process.env.PATH, GITHUB_ACTIONS: 'true', EXPECTED_SHA: env.EXPECTED_SHA, GITHUB_SHA: env.GITHUB_SHA }, encoding: 'utf8',
  });
  assert.equal(result.status, 0); assert.ok(result.stdout.includes(githubNotice('Reviewed revision matched; no Cloudflare credentials used.')));
  assert.equal(result.stdout.includes(env.CLOUDFLARE_API_TOKEN), false);
});


test('configuration refusal exposes only fixed per-input states, without normalization or values; malformed token never reaches network', async () => {
  const cases = [
    [{ CLOUDFLARE_ACCOUNT_ID: undefined }, 'absent', 'format_valid'],
    [{ CLOUDFLARE_ACCOUNT_ID: '' }, 'absent', 'format_valid'],
    [{ CLOUDFLARE_API_TOKEN: undefined }, 'format_valid', 'absent'],
    [{ CLOUDFLARE_API_TOKEN: '' }, 'format_valid', 'absent'],
    [{ CLOUDFLARE_ACCOUNT_ID: 'A'.repeat(32) }, 'invalid', 'format_valid'],
    [{ CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(31) }, 'invalid', 'format_valid'],
    [{ CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(33) }, 'invalid', 'format_valid'],
    [{ CLOUDFLARE_ACCOUNT_ID: ' '+env.CLOUDFLARE_ACCOUNT_ID }, 'invalid', 'format_valid'],
    [{ CLOUDFLARE_ACCOUNT_ID: env.CLOUDFLARE_ACCOUNT_ID+'\n' }, 'invalid', 'format_valid'],
    [{ CLOUDFLARE_ACCOUNT_ID: null }, 'invalid', 'format_valid'],
    [{ CLOUDFLARE_API_TOKEN: 'Bearer '+env.CLOUDFLARE_API_TOKEN }, 'format_valid', 'invalid'],
    [{ CLOUDFLARE_API_TOKEN: ' '+env.CLOUDFLARE_API_TOKEN }, 'format_valid', 'invalid'],
    [{ CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_API_TOKEN+'\n' }, 'format_valid', 'invalid'],
    [{ CLOUDFLARE_API_TOKEN: 't'.repeat(19) }, 'format_valid', 'invalid'],
    [{ CLOUDFLARE_API_TOKEN: 't'.repeat(513) }, 'format_valid', 'invalid'],
    [{ CLOUDFLARE_API_TOKEN: null }, 'format_valid', 'invalid'],
    [{ CLOUDFLARE_API_TOKEN: privateText+'::error::\n' }, 'format_valid', 'invalid'],
    [{ CLOUDFLARE_ACCOUNT_ID: privateText, CLOUDFLARE_API_TOKEN: privateText+'/' }, 'invalid', 'invalid'],
  ];
  for (const [overrides, account, token] of cases) {
    let calls = 0;
    const current = { ...env, ...overrides }; const result = await main(current, async () => { calls++; return new Response(null, { status: 403 }); }, []);
    const lookupCalls = token === 'format_valid' ? 1 : 0;
    assert.equal(result.code, 1); assert.equal(calls, lookupCalls);
    assert.deepEqual(JSON.parse(result.output), { kind: 'cloudflare_read_only_configuration', version: 1, status: 'refused', inputs: { account_id: account, api_token: token }, ...(lookupCalls ? { account_lookup: { status: 'http_403' } } : {}) });
    assert.equal(result.output.includes(privateText), false);
    await assert.rejects(discover(current, async () => { calls++; return envelope(values[0]); })); assert.equal(calls, lookupCalls);
  }
  for (const overrides of [{ EXPECTED_SHA: '' }, { GITHUB_SHA: 'c'.repeat(40) }]) {
    let calls = 0; const result = await main({ ...env, CLOUDFLARE_ACCOUNT_ID: '', ...overrides }, async () => { calls++; return envelope(values[0]); }, []);
    assert.equal(calls, 0); assert.deepEqual(result, { code: 1, output: 'Read-only discovery refused: check reviewed revision and Repository secret configuration. Values are not logged.' });
  }
  // Both boundary tokens are syntactically accepted; a provider denial must still be reported as denial, not configuration success.
  for (const length of [20, 512]) {
    let calls = 0; const result = await main({ ...env, CLOUDFLARE_API_TOKEN: 't'.repeat(length) }, async () => { calls++; return new Response(null, { status: 403 }); }, []);
    assert.equal(result.code, 1); assert.equal(calls, 5); assert.equal(JSON.parse(result.output).observations.workers.status, 'http_403');
  }
});

test('real Actions CLI emits only sanitized configuration states in its notice and summary and exits nonzero', () => {
  const { spawnSync } = require('node:child_process'); const os = require('node:os');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-readonly-config-')); const summary = path.join(directory, 'summary.md');
  try {
    const result = spawnSync(process.execPath, [path.join(__dirname, '../scripts/cloudflare-read-only.cjs')], {
      env: { PATH: process.env.PATH, GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summary, EXPECTED_SHA: env.EXPECTED_SHA, GITHUB_SHA: env.GITHUB_SHA, CLOUDFLARE_ACCOUNT_ID: privateText+'::error::\n', CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_API_TOKEN+'/' }, encoding: 'utf8', timeout: 5000,
    });
    const output = JSON.stringify({ kind: 'cloudflare_read_only_configuration', version: 1, status: 'refused', inputs: { account_id: 'invalid', api_token: 'invalid' } });
    assert.equal(result.status, 1); assert.equal(result.stderr, ''); assert.equal(result.stdout, output+'\n'+githubNotice(output)+'\n');
    const text = fs.readFileSync(summary, 'utf8'); assert.ok(text.includes(output));
    for (const secret of [privateText, env.CLOUDFLARE_API_TOKEN, '::error::']) assert.equal((text+result.stdout+result.stderr).includes(secret), false);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});


const accountEnvelope = (result, result_info) => Response.json({ success: true, result, result_info, secret: privateText });
const singleInfo = { page: 1, per_page: 5, count: 1, total_count: 1 };
test('invalid supplied account can discover only a complete singleton for bounded metadata reads, never persisting or emitting its identity', async () => {
  for (const supplied of ['', 'invalid-private-account']) {
    const calls = []; const candidate = 'd'.repeat(32);
    const result = await main({ ...env, CLOUDFLARE_ACCOUNT_ID: supplied }, async (url, options) => {
      calls.push({ url, options });
      return calls.length === 1 ? accountEnvelope([{ id: candidate, name: privateText, settings: { abuse_contact_email: privateText } }], singleInfo) : envelope(values[calls.length-2]);
    }, []);
    assert.equal(result.code, 0); assert.equal(calls.length, 6);
    assert.equal(calls[0].url, 'https://api.cloudflare.com/client/v4/accounts?page=1&per_page=5');
    for (const { url, options } of calls) {
      assert.equal(options.method, 'GET'); assert.equal(options.redirect, 'error'); assert.equal(options.body, undefined);
      assert.equal(options.headers.Authorization, 'Bearer '+env.CLOUDFLARE_API_TOKEN); assert.ok(options.signal.aborted);
      assert.ok(url.startsWith('https://api.cloudflare.com/client/v4/accounts'));
    }
    assert.ok(calls.slice(1).every((call) => call.url.includes('/accounts/'+candidate+'/')));
    const data = JSON.parse(result.output); assert.deepEqual(data.account_selection, { source: 'single_accessible_account', provided_account_id: supplied ? 'invalid' : 'absent', status: 'read_only_candidate' });
    assert.equal(data.inventory_complete, false); assert.equal(Object.values(data.observations).every((item) => item.status === 'ok'), true);
    for (const secret of [candidate, supplied || 'never-private', env.CLOUDFLARE_ACCOUNT_ID, env.CLOUDFLARE_API_TOKEN, privateText]) assert.equal(result.output.includes(secret), false);
  }
});

test('account lookup denies ambiguous, incomplete, invalid and denied results without account guessing, raw output, pagination or retries', async () => {
  const account = { id: 'd'.repeat(32), name: privateText };
  const cases = [
    [() => accountEnvelope([], { ...singleInfo, count: 0, total_count: 0 }), { status: 'account_selection_required', observed_page_count: 0 }],
    [() => accountEnvelope([account, account], { ...singleInfo, count: 2, total_count: 2 }), { status: 'account_selection_required', observed_page_count: 2 }],
    [() => accountEnvelope(Array(5).fill(account), { ...singleInfo, count: 5, total_count: 6 }), { status: 'account_selection_required', observed_page_count: 5 }],
    ...[undefined, { ...singleInfo, page: 2 }, { ...singleInfo, total_count: '1' }, { ...singleInfo, total_count: undefined }, { ...singleInfo, total_count: 6.5 }, { ...singleInfo, total_count: Number.MAX_SAFE_INTEGER+1 }, { ...singleInfo, total_count: -1 }, { ...singleInfo, total_count: 2 }, { ...singleInfo, per_page: 20 }, { ...singleInfo, count: 0 }].map((info) => [() => accountEnvelope([account], info), { status: 'invalid_result' }]),
    [() => accountEnvelope([{ id: privateText }], singleInfo), { status: 'invalid_result' }],
    [() => accountEnvelope([null], singleInfo), { status: 'invalid_result' }],
    [() => accountEnvelope(Array(6).fill(account), { ...singleInfo, count: 6, total_count: 6 }), { status: 'invalid_result' }],
    [() => new Response(privateText, { status: 403 }), { status: 'http_403' }],
    [() => Response.json({ success: false, result: [account], result_info: singleInfo }), { status: 'api_error' }],
    [() => new Response(' '.repeat(262145), { headers: { 'content-type': 'application/json' } }), { status: 'response_too_large' }],
    [() => { throw new Error(privateText); }, { status: 'unavailable' }],
  ];
  for (const [response, expected] of cases) {
    let calls = 0; const result = await main({ ...env, CLOUDFLARE_ACCOUNT_ID: '' }, async () => { calls++; return response(); }, []);
    assert.equal(result.code, 1); assert.equal(calls, 1); assert.deepEqual(JSON.parse(result.output).account_lookup, expected);
    for (const secret of [account.id, privateText, env.CLOUDFLARE_API_TOKEN]) assert.equal(result.output.includes(secret), false);
  }
  let calls = 0;
  const partial = await main({ ...env, CLOUDFLARE_ACCOUNT_ID: '' }, async () => ++calls === 1 ? accountEnvelope([account], singleInfo) : new Response(null, { status: 403 }), []);
  assert.equal(calls, 6); assert.equal(partial.code, 1); assert.equal(Object.values(JSON.parse(partial.output).observations).every((item) => item.status === 'http_403'), true);
});


test('HTTP diagnostics preserve failure and emit only bounded numeric codes, never error messages or other provider fields', async () => {
  for (const status of [301, 401, 403, 404, 429, 500]) {
    let calls = 0; const signals = []; const result = await main(env, async (url, options) => { calls++; signals.push(options.signal); return Response.json({ success: false,
      errors: [{ code: 10042, message: privateText, source: { pointer: env.CLOUDFLARE_API_TOKEN } }, { code: 10000 }, { code: 10042 }, { code: privateText }, { code: '10000' }, { code: 999 }, { code: 1000000 }, { code: 1000.5 }, { code: null }, null],
      result: { account_id: env.CLOUDFLARE_ACCOUNT_ID }, messages: [privateText],
    }, { status }); }, []);
    assert.equal(calls, 5); assert.equal(result.code, 1); assert.ok(signals.every((signal) => signal.aborted));
    for (const item of Object.values(JSON.parse(result.output).observations)) assert.deepEqual(item, { status: [401, 403, 404, 429].includes(status) ? `http_${status}` : 'http_error', error_codes: [10042, 10000] });
    for (const secret of [privateText, env.CLOUDFLARE_ACCOUNT_ID, env.CLOUDFLARE_API_TOKEN, 'message', 'pointer']) assert.equal(result.output.includes(secret), false);
  }
  const cases = [
    [{ success: true, errors: [{ code: 10042 }] }, undefined],
    [{ errors: [{ code: 10042 }] }, undefined],
    [{ success: false, errors: '10042' }, undefined],
    [{ success: false, errors: Array(21).fill({ code: 10042 }) }, undefined],
    [{ success: false, errors: [{ code: 999 }, { code: 1000000 }, { code: -1 }, { code: NaN }, { code: Number.MAX_SAFE_INTEGER+1 }, { code: '10000' }] }, undefined],
    [{ success: false, errors: [1000, 999999, 1001, 1002, 1003, 1004].map((code) => ({ code })) }, [1000, 999999, 1001, 1002, 1003]],
  ];
  for (const [data, expected] of cases) {
    const result = await main(env, async () => Response.json(data, { status: 403 }), []);
    assert.equal(result.code, 1);
    for (const item of Object.values(JSON.parse(result.output).observations)) assert.deepEqual(item, expected ? { status: 'http_403', error_codes: expected } : { status: 'http_403' });
  }
});

test('HTTP diagnostic parsing shares byte/UTF8/deadline bounds and never hides status behind malformed bodies', async () => {
  for (const response of [
    () => new Response(JSON.stringify({ success: false, errors: [{ code: 10042 }] }), { status: 403, headers: { 'content-type': 'text/html' } }),
    () => new Response('{'+privateText, { status: 403, headers: { 'content-type': 'application/json' } }),
    () => new Response(null, { status: 403, headers: { 'content-type': 'application/json' } }),
    () => new Response(JSON.stringify({ success: false, errors: [{ code: 10042 }] }), { status: 403, headers: { 'content-type': 'application/json', 'content-length': '262145' } }),
    () => new Response(JSON.stringify({ success: false, errors: [{ code: 10042 }] }), { status: 403, headers: { 'content-type': 'application/json', 'content-length': 'broken' } }),
    () => new Response(' '.repeat(262145)+JSON.stringify({ success: false, errors: [{ code: 10042 }] }), { status: 403, headers: { 'content-type': 'application/json' } }),
    () => new Response(Buffer.concat([Buffer.from('{"success":false,"errors":[{"code":10042}],"hidden":"'), Buffer.from([0xff]), Buffer.from('"}')]), { status: 403, headers: { 'content-type': 'application/json' } }),
  ]) {
    let calls = 0; const result = await main(env, async () => { calls++; return response(); }, []);
    assert.equal(calls, 5); assert.equal(result.code, 1); assert.equal(result.output.includes(privateText), false);
    for (const item of Object.values(JSON.parse(result.output).observations)) assert.deepEqual(item, { status: 'http_403' });
  }
  // A stalled error-body read is bounded even when it never produces bytes or resolves cancellation.
  const signals = [];
  const stalled = await discover(env, async (url, options) => { signals.push(options.signal); return new Response(new ReadableStream({ pull() { return new Promise(() => {}); }, cancel() { return new Promise(() => {}); } }), { status: 403, headers: { 'content-type': 'application/json' } }); }, 5);
  assert.equal(signals.length, 5); assert.ok(signals.every((signal) => signal.aborted));
  assert.ok(Object.values(stalled.observations).every((item) => item.status === 'timeout'));
});


test('Access disabled diagnostic requires the same error code and exact symbolic prefix and reveals only a fixed boolean', async () => {
  const marker = 'access.api.error.not_enabled:';
  const cases = [
    [[{ code: 9999, message: marker+' '+privateText }], true],
    [[{ code: 9999, message: marker }], true],
    [[{ code: 9999, message: privateText }], false],
    [[{ code: 9999, message: 'prefix '+marker }], false],
    [[{ code: 9999, message: 'access.api.error.not_enabled' }], false],
    [[{ code: 10000, message: marker }], false],
    [[{ code: '9999', message: marker }], false],
    [[{ code: 9999, message: privateText }, { code: 10000, message: marker }], false],
    [[{ code: 9999, message: { marker } }], false],
    [Array(21).fill({ code: 9999, message: marker }), false],
  ];
  for (const [errors, expected] of cases) {
    let calls = 0; const result = await main(env, async () => { calls++; return Response.json({ success: false, errors, result: { message: marker }, messages: [marker] }, { status: 403 }); }, []);
    assert.equal(calls, 5); assert.equal(result.code, 1);
    const data = JSON.parse(result.output);
    assert.equal(data.observations.access_organization.access_not_enabled, expected ? true : undefined);
    assert.equal(data.observations.access_organization.status, 'http_403');
    for (const [label, value] of Object.entries(data.observations)) if (label !== 'access_organization') assert.equal(value.access_not_enabled, undefined);
    for (const hidden of [marker, privateText, env.CLOUDFLARE_API_TOKEN]) assert.equal(result.output.includes(hidden), false);
  }
});
