const { publicDocument } = require('./support/public-document');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../../..');
const RUNTIME = path.join(ROOT, 'runtime');
const EXTRAS = path.join(ROOT, 'archive-extras');

test('runtime is the only static document root and archive-extras holds non-runtime material', () => {
  const rootVisible = fs.readdirSync(ROOT).filter((name) => !name.startsWith('.')).sort();
  assert.deepEqual(rootVisible, ['archive-extras', 'runtime']);
  assert.deepEqual(fs.readdirSync(RUNTIME).sort(), ['assets', 'checkout.html', 'dashboard.html', 'index.html', 'robots.txt']);
  for (const required of [
    'pre-edit-snapshots', 'version-snapshots', 'source-reference', 'development', 'documentation',
  ]) assert.equal(fs.existsSync(path.join(EXTRAS, required)), true, `missing archive-extras/${required}`);
  assert.equal(fs.existsSync(path.join(ROOT, 'index.html')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'assets')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'tests')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'scripts')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'archive')), false);
});

test('Pages publishes runtime only, checkout stays hidden, and the scoped footer owns its dark geometry', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/pages.yml'), 'utf8');
  const html = publicDocument();
  assert.match(workflow, /cp -R runtime\/\. _site\//);
  assert.match(workflow, /archive-extras\/ is never published/);
  assert.match(html, /#coView\[hidden\]\{display:none!important\}/);
  assert.match(html, /html\{min-height:100%;background:var\(--ink\);scroll-behavior:smooth;scroll-padding-top:90px;overscroll-behavior-y:none\}/);
  assert.match(html, /body\{min-height:100dvh;[^}]*background:var\(--bg\)[^}]*overscroll-behavior-y:none/);
  assert.match(html, /footer>\.fi\{display:block\}/);
  assert.match(html, /\.fi\{max-width:1440px;margin:auto;padding:clamp\(56px,8vw,110px\) var\(--pad\) min\(12px,env\(safe-area-inset-bottom,0px\)\)\}/);
  assert.match(html, /\.fi \.fb\{[^}]*padding:56px 0 clamp\(16px,2vw,24px\)\}/);
  assert.match(html, /\.fi \.fb\{align-items:flex-start;padding:42px 0 16px\}/);
  assert.match(html, /\.wh\{display:block;max-width:760px;padding-bottom:44px\}/);
  assert.match(html, /\.fv \.wc\{[^}]*display:flex;flex-direction:column;align-items:flex-start;gap:0;min-width:0/);
  assert.match(html, /\.wi\{[^}]*aspect-ratio:1[^}]*flex:0 0 58px/);
  assert.match(html, /\.wi svg\{width:26px;height:26px;display:block;flex:none\}/);
  assert.match(html, /body\.cop>footer#why\{display:none!important\}/);
  assert.doesNotMatch(html, /footer\s+div\s*\{/, 'a broad footer descendant rule can distort component geometry');
});


test('staging SEO and footer-opened policy dialog stay non-indexable, concise, and linked from public surfaces', () => {
  const html = publicDocument();
  const checkout = fs.readFileSync(path.join(RUNTIME, 'checkout.html'), 'utf8');
  const robots = fs.readFileSync(path.join(RUNTIME, 'robots.txt'), 'utf8');
  assert.match(html, /<meta name="description" content="Explore RIGHT FURNITURE premium solid natural wood furniture, with a 1-year warranty\.">/);
  assert.match(html, /<meta name="robots" content="noindex,nofollow,noarchive">/);
  assert.match(checkout, /<meta name="robots" content="noindex,nofollow,noarchive">/);
  assert.doesNotMatch(html, /<link rel="canonical"/);
  assert.doesNotMatch(checkout, /<link rel="canonical"/);
  assert.match(robots, /User-agent: \*/);
  assert.match(robots, /Allow: \/$/m);
  assert.doesNotMatch(robots, /Disallow: \/$/m);
  const policyDialog = html.match(/<dialog class="rf-policy-dialog" id="rfPolicyDialog"[\s\S]*?<\/dialog>/)?.[0] || '';
  assert.ok(policyDialog, 'policies must live in the footer-opened dialog rather than the storefront flow');
  assert.doesNotMatch(html, /<section id="policies"/, 'the policy cards must not occupy the main storefront flow');
  for (const policy of ['delivery-policy', 'returns-policy', 'warranty-policy', 'privacy-policy', 'terms-policy']) {
    assert.match(policyDialog, new RegExp(`id="${policy}"`));
    assert.equal(html.includes(`href="#${policy}" data-rf-action="openPolicyDialog" data-rf-policy="${policy}"`), true, `${policy} footer link must open its policy in the dialog`);
  }
  assert.match(policyDialog, /The fixed shipping fee is EGP 1,000\./);
  assert.match(policyDialog, /Customers may inspect the item before accepting shipment\./);
  assert.match(policyDialog, /support is available for 14 days, with repair, replacement, or refund/);
  assert.match(policyDialog, /tel:\+201222290290/);
  assert.doesNotMatch(policyDialog, /currently in staging|No connected customer-data flow|change-of-mind|free-reason/i);
  assert.doesNotMatch(html, /Furniture delivered across Egypt|NEXT-DAY DELIVERY|RIGHT BEDSIDES|RIGHT DRESSERS/);
});


test('policy dialog opens the requested article, closes on Escape/cancel, and restores the footer trigger', () => {
  const html = publicDocument();
  const start = html.indexOf('const RF_POLICY_IDS=');
  const end = html.indexOf('let customFocusReturn=null;', start);
  assert.ok(start >= 0 && end > start, 'expected the policy-dialog runtime seam');
  const runtime = html.slice(start, end);
  const opener = { focused: false, focus() { this.focused = true; } };
  const article = { focused: false, scrolled: false, focus() { this.focused = true; }, scrollIntoView() { this.scrolled = true; } };
  const listeners = {};
  const dialog = {
    open: false,
    scrollTop: 99,
    showModal() { this.open = true; },
    close() { this.open = false; },
    setAttribute() { this.open = true; },
    removeAttribute() { this.open = false; },
    addEventListener(type, handler) { listeners[type] = handler; },
  };
  const ctx = {
    document: { activeElement: opener },
    requestAnimationFrame: (fn) => fn(),
    restoreFocus: (el) => el && el.focus(),
    closeCustomConsultation() {},
    $: (selector) => selector === '#rfPolicyDialog' ? dialog : selector === '#rfCustomDialog' ? { open: false } : selector === '#returns-policy' ? article : null,
  };
  vm.createContext(ctx);
  vm.runInContext(`${runtime}\nglobalThis.__policy={openPolicyDialog,closePolicyDialog};`, ctx);
  ctx.__policy.openPolicyDialog('returns-policy', opener);
  assert.equal(dialog.open, true);
  assert.equal(dialog.scrollTop, 0);
  assert.equal(article.focused, true);
  assert.equal(article.scrolled, true);
  let prevented = false;
  listeners.cancel({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true, 'native dialog cancellation must use the shared close path');
  assert.equal(dialog.open, false);
  assert.equal(opener.focused, true);
});

// Deliberately exact: any credentialed-job edit requires renewed review of its complete execution boundary.
// This regression snapshot is not a malicious-maintainer or supply-chain sandbox.
test('Cloudflare safe-read authorization permits only the reviewed manual metadata job and no secret-bearing automatic jobs', () => {
  const directory = path.join(ROOT, '.github/workflows');
  assert.deepEqual(fs.readdirSync(directory).sort(), ['backend-foundation.yml', 'pages.yml']);
  const workflow = fs.readFileSync(path.join(directory, 'backend-foundation.yml'), 'utf8');
  const [ordinary, readJob, extra] = workflow.split('\n  cloudflare_read_only:');
  assert.equal(extra, undefined); assert.ok(readJob);
  assert.doesNotMatch(ordinary, /\bsecrets\b|CLOUDFLARE_API_TOKEN|cloudflare\/wrangler-action/iu);
  assert.match(ordinary, /if: \$\{\{ github.event_name != 'workflow_dispatch' \|\| !inputs.cloudflare_read_only \}\}/);
  assert.match(ordinary, /cloudflare_read_only:[\s\S]*type: boolean\n        default: false/);
  assert.equal('  cloudflare_read_only:'+readJob, `  cloudflare_read_only:
    name: Read-only Cloudflare staging metadata
    if: \${{ github.event_name == 'workflow_dispatch' && inputs.cloudflare_read_only && github.repository == 'Ahmed-Sleem/right-furniture' }}
    runs-on: ubuntu-latest
    timeout-minutes: 3
    steps:
      - name: Check out immutable reviewed revision
        uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4
        with:
          ref: \${{ github.sha }}
          persist-credentials: false
      - name: Set up Node 22 without installing project dependencies
        uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4
        with:
          node-version: 22
      - name: Validate reviewed revision before credentials
        env:
          EXPECTED_SHA: \${{ inputs.expected_sha }}
        run: node archive-extras/development/scripts/cloudflare-read-only.cjs --preflight
      - name: Read fixed metadata endpoints without writes
        env:
          EXPECTED_SHA: \${{ inputs.expected_sha }}
          CLOUDFLARE_ACCOUNT_ID: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_API_TOKEN }}
        run: node archive-extras/development/scripts/cloudflare-read-only.cjs
`);
  assert.doesNotMatch(fs.readFileSync(path.join(directory, 'pages.yml'), 'utf8'), /\bsecrets\b|CLOUDFLARE_API_TOKEN|cloudflare\/wrangler-action/iu);
});
