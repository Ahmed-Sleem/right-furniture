/** Fixed read-only staging metadata discovery. Credentials stay in the Actions step environment; output is aggregate-only. */
'use strict';
const { appendFile } = require('node:fs/promises');
const ACCOUNT = /^[a-f0-9]{32}$/u;
const SHA = /^[a-f0-9]{40}$/u;
const LIMIT = 256 * 1024;
const TIMEOUT_MS = 8000;
const ENDPOINTS = Object.freeze([
  ['workers_subdomain', 'workers/subdomain'],
  ['workers', 'workers/workers?page=1&per_page=50'],
  ['r2_buckets', 'r2/buckets?per_page=50'],
  ['hyperdrive', 'hyperdrive/configs?per_page=50'],
  ['access_organization', 'access/organizations'],
]);

function checkRevision(env) {
  if (!SHA.test(env.EXPECTED_SHA || '') || env.EXPECTED_SHA !== env.GITHUB_SHA) throw new Error('Reviewed revision is required and must match the dispatch revision.');
}
// These fixed states describe syntax/availability only, never provider validity or token permissions.
function configurationStatus(env) {
  const state = (value, pattern) => value === undefined || value === '' ? 'absent' :
    typeof value === 'string' && pattern.test(value) ? 'format_valid' : 'invalid';
  return {
    account_id: state(env.CLOUDFLARE_ACCOUNT_ID, ACCOUNT),
    api_token: state(env.CLOUDFLARE_API_TOKEN, /^[A-Za-z0-9_-]{20,512}$/u),
  };
}
function configurationReady(status) { return Object.values(status).every((value) => value === 'format_valid'); }
function credentials(env) {
  checkRevision(env);
  if (!configurationReady(configurationStatus(env))) throw new Error('Repository credentials are absent or malformed.');
  return { account: env.CLOUDFLARE_ACCOUNT_ID, token: env.CLOUDFLARE_API_TOKEN };
}
function projection(label, value, info) {
  if (label === 'account_lookup') {
    // A complete singleton is a read-only candidate, not approval for deployment or secret repair.
    if (!Array.isArray(value) || value.length > 5 || value.some((item) => !item || typeof item.id !== 'string' || !ACCOUNT.test(item.id)) ||
        info?.page !== 1 || info?.per_page !== 5 || info?.count !== value.length || !Number.isSafeInteger(info?.total_count) || info.total_count < value.length ||
        (info.total_count <= 5 && info.total_count !== value.length)) return { status: 'invalid_result' };
    if (info.total_count !== 1 || value.length !== 1) return { status: 'account_selection_required', observed_page_count: value.length };
    return { status: 'ok', observed_page_count: 1, account: value[0].id }; // Internal only; main strips account before any output.
  }
  if (label === 'workers_subdomain') {
    if (!value || typeof value.subdomain !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(value.subdomain)) return { status: 'invalid_result' };
    return { status: 'ok', configured: true };
  }
  if (label === 'access_organization') {
    if (!value || typeof value.auth_domain !== 'string' || !/^[a-z0-9-]+\.cloudflareaccess\.com$/u.test(value.auth_domain)) return { status: 'invalid_result' };
    return { status: 'ok', configured: true };
  }
  const list = label === 'r2_buckets' ? value?.buckets : value;
  if (!Array.isArray(list) || list.length > 10000 || list.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) return { status: 'invalid_result' };
  return { status: 'ok', observed_page_count: list.length };
}
// Diagnostic codes only: bounded integers cannot contain credential strings, messages, URLs or account identities.
function errorCodes(data) {
  if (data?.success !== false || !Array.isArray(data.errors) || data.errors.length > 20) return [];
  return [...new Set(data.errors.map((item) => item?.code).filter((code) => Number.isSafeInteger(code) && code >= 1000 && code <= 999999))].slice(0, 5);
}
async function getMetadata(label, path, account, token, fetchImpl, timeoutMs) {
  const controller = new AbortController(); let timer; let reader;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => { controller.abort(); resolve({ status: 'timeout' }); }, timeoutMs); });
  const request = (async () => {
    let httpFailure;
    try {
      const response = await fetchImpl(label === 'account_lookup' ? 'https://api.cloudflare.com/client/v4/accounts?page=1&per_page=5' : `https://api.cloudflare.com/client/v4/accounts/${account}/${path}`, {
        method: 'GET', redirect: 'error', signal: controller.signal,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'User-Agent': 'right-furniture-staging-read-only/1' },
      });
      if (controller.signal.aborted) return { status: 'timeout' };
      if (response.status !== 200) {
        httpFailure = { status: [401, 403, 404, 429].includes(response.status) ? `http_${response.status}` : 'http_error' };
      }
      // Error responses use the SAME byte/time/UTF8/JSON bounds as successful metadata, never raw output.
      if (!/^application\/json(?:\s*;|$)/iu.test(response.headers.get('content-type') || '') || !response.body) {
        void response.body?.cancel().catch(() => {});
        return httpFailure || { status: 'invalid_response' };
      }
      const length = response.headers.get('content-length');
      if (length !== null && (!/^\d+$/u.test(length) || Number(length) > LIMIT)) return httpFailure || { status: 'response_too_large' };
      reader = response.body.getReader(); const chunks = []; let size = 0;
      for (;;) {
        const part = await reader.read();
        if (controller.signal.aborted) return { status: 'timeout' };
        if (part.done) break;
        size += part.value.byteLength;
        if (size > LIMIT) return httpFailure || { status: 'response_too_large' };
        chunks.push(part.value);
      }
      const bytes = Buffer.concat(chunks); const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      if (httpFailure) {
        const codes = errorCodes(data);
        // Code 9999 alone is ambiguous. Match this fixed symbolic prefix on the SAME error, never output its text.
        const accessNotEnabled = label === 'access_organization' && codes.includes(9999) && data.errors.some((item) =>
          item?.code === 9999 && typeof item.message === 'string' && item.message.startsWith('access.api.error.not_enabled:'));
        return { ...httpFailure, ...(codes.length ? { error_codes: codes } : {}), ...(accessNotEnabled ? { access_not_enabled: true } : {}) };
      }
      if (data?.success !== true || !Object.hasOwn(data, 'result')) return { status: 'api_error' };
      return projection(label, data.result, data.result_info);
    } catch {
      return controller.signal.aborted ? { status: 'timeout' } : httpFailure || { status: 'unavailable' };
    }
  })();
  try { return await Promise.race([request, timeout]); }
  finally {
    clearTimeout(timer); controller.abort();
    if (reader) void reader.cancel().catch(() => {}); // Cleanup cannot delay this bounded metadata observation.
  }
}
async function discover(env, fetchImpl = fetch, timeoutMs = TIMEOUT_MS) {
  const { account, token } = credentials(env);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > TIMEOUT_MS) throw new Error('Invalid read-only timeout.');
  const observations = {};
  // Fixed finite GET list; one attempt each, no response-dependent endpoints or pagination/cursor replay.
  for (const [label, path] of ENDPOINTS) observations[label] = await getMetadata(label, path, account, token, fetchImpl, timeoutMs);
  return { kind: 'cloudflare_read_only', version: 1, inventory_complete: false, observations };
}
async function main(env = process.env, fetchImpl = fetch, args = process.argv.slice(2)) {
  if (args.length === 1 && args[0] === '--preflight') { checkRevision(env); return { code: 0, output: 'Reviewed revision matched; no Cloudflare credentials used.' }; }
  if (args.length !== 0) return { code: 1, output: 'Unsupported read-only invocation.' };
  try {
    checkRevision(env); // Reject stale/missing revision before observing even credential availability.
    const inputs = configurationStatus(env);
    let readEnv = env; let accountSelection;
    const refusal = (accountLookup) => ({ code: 1, output: JSON.stringify({
      kind: 'cloudflare_read_only_configuration', version: 1, status: 'refused', inputs,
      ...(accountLookup ? { account_lookup: accountLookup } : {}),
    }) });
    if (inputs.api_token !== 'format_valid') return refusal(); // Never look up accounts with absent/malformed token.
    if (inputs.account_id !== 'format_valid') {
      const { account, ...accountLookup } = await getMetadata('account_lookup', '', '', env.CLOUDFLARE_API_TOKEN, fetchImpl, TIMEOUT_MS);
      if (!account) return refusal(accountLookup);
      // Transient safe-read candidate only. Do not modify the Repository secret or persist/account-name-match it.
      readEnv = { ...env, CLOUDFLARE_ACCOUNT_ID: account };
      accountSelection = { source: 'single_accessible_account', provided_account_id: inputs.account_id, status: 'read_only_candidate' };
    }
    const result = await discover(readEnv, fetchImpl);
    if (accountSelection) result.account_selection = accountSelection;
    const output = JSON.stringify(result);
    // Optional-service failures remain visible; if every endpoint read fails, discovery must fail.
    const code = Object.values(result.observations).some((item) => item.status === 'ok') ? 0 : 1;
    return { code, output };
  } catch {
    return { code: 1, output: 'Read-only discovery refused: check reviewed revision and Repository secret configuration. Values are not logged.' };
  }
}
// GitHub check annotations are readable through api.github.com even where external log downloads are unavailable.
// Only main's sanitized projection/refusal is passed here, and workflow-command control characters are escaped.
function githubNotice(output) {
  return '::notice title=Cloudflare read-only metadata::' + output.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}
module.exports = { checkRevision, discover, main, githubNotice };
if (require.main === module) {
  main().then(async ({ code, output }) => {
    console.log(output);
    if (process.env.GITHUB_ACTIONS === 'true') console.log(githubNotice(output));
    if (process.env.GITHUB_STEP_SUMMARY) {
      try { await appendFile(process.env.GITHUB_STEP_SUMMARY, `\n### Cloudflare read-only discovery\n\n\`\`\`json\n${output}\n\`\`\`\n\nObserved metadata only; not a deployment, complete inventory or security acceptance.\n`); }
      catch { console.error('Unable to write the sanitized job summary.'); process.exitCode = 1; return; }
    }
    process.exitCode = code;
  }).catch(() => { console.error('Read-only preflight failed; no credential values logged.'); process.exitCode = 1; });
}
