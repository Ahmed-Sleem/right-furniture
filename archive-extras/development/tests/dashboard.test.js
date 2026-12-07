const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dashboard = fs.readFileSync(path.resolve(__dirname, '../../../runtime/dashboard.html'), 'utf8');

function assertPreparedWorkspaceShell(source) {
  assert.match(source, /<title>RIGHT FURNITURE · Staff workspace<\/title>/);
  assert.match(source, /<meta name="robots" content="noindex,nofollow">/);
  assert.match(source, /<h1 id="workspace-title">Staff workspace<\/h1>/);
  assert.match(source, /Secure connection required/);
  assert.match(source, /authorised staff access and the secure backend connection are configured/);
  assert.match(source, /<h2>Orders<\/h2>/);
  assert.match(source, /<h2>Customers<\/h2>/);
  assert.match(source, /<h2>Custom calls<\/h2>/);
  assert.match(source, /<h2>Analytics<\/h2>/);
  assert.match(source, /No records are displayed or stored in this page\./);
  assert.match(source, /src="assets\/brand\/logo\.svg"/);
  for (const forbidden of [
    /\b(?:demo|preview|sample)\b/iu,
    /(?:const PRODUCTS|const ORDERS|const CUSTOMERS|const CONSULTATIONS)/u,
    /(?:API\.|fetch\(|localStorage|sessionStorage|type="password"|<input\b|<button\b)/iu,
    /(?:rf-admin|DASHBOARD_PREVIEW_MODE|Static workflow preview)/u,
  ]) assert.doesNotMatch(source, forbidden);
}

test('dashboard is a zero-record staff-workspace shell rather than a public demo or fake login', () => {
  assertPreparedWorkspaceShell(dashboard);
});

test('dashboard shell cannot lose its secure-connection and zero-record disclosures', () => {
  const broken = dashboard
    .replace('Secure connection required', 'Workspace ready')
    .replace('No records are displayed or stored in this page.', 'Records are available.');
  assert.throws(() => assertPreparedWorkspaceShell(broken), /Secure connection|required|records/i);
});
