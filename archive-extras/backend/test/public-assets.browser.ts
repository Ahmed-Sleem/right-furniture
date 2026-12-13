/** Real static public documents. Full static candidate CSP in this fixture only; not deployed policy or customer checkout evidence. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join, extname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import chromium, { inflate } from '@sparticuz/chromium';
import { chromium as playwright, type Browser } from 'playwright-core';

const runtime = fileURLToPath(new URL('../../../runtime/', import.meta.url));
const policy = JSON.parse(await readFile(new URL('../../frontend/public-csp.json', import.meta.url), 'utf8')) as { status: string; directives: Record<string, string[]> };
assert.equal(policy.status, 'local-static-candidate-not-deployed');
const STAGED_POLICY = Object.entries(policy.directives).map(([key, values]) => `${key} ${values.join(' ')}`).join('; ');
const manifest = JSON.parse(await readFile(new URL('../../frontend/fonts.json', import.meta.url), 'utf8')) as { faces: { family: string; style: string; weight: string }[] };

test('public assets: desktop/narrow real local fonts, staged CSP, blocked-font fallback and unchanged cart/policies', { timeout: 90000 }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'rf-public-browser-'));
  const wire: { method: string; path: string; status: number }[] = [];
  const server = createServer((req, res) => { void (async () => {
    const path = new URL(req.url ?? '/', 'http://fixture.test').pathname;
    let status = 200;
    try {
      assert.equal(req.method, 'GET');
      assert.ok(path.startsWith('/store/'));
      const relative = decodeURIComponent(path.slice('/store/'.length)) || 'index.html';
      const file = resolve(runtime, relative);
      assert.ok(file.startsWith(runtime));
      const data = await readFile(file);
      const contentType: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json' };
      res.writeHead(200, { 'Content-Type': contentType[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', ...(file.endsWith('.html') ? { 'Content-Security-Policy': STAGED_POLICY } : {}) });
      res.end(data);
    } catch { status = 404; res.writeHead(status); res.end(); }
    wire.push({ method: req.method ?? '', path, status });
  })(); });
  server.listen(0, '0.0.0.0'); await once(server, 'listening'); const address = server.address(); assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  let browser: Browser | undefined;
  try {
    const libraries = await inflate(fileURLToPath(new URL('../bin/al2023.tar.br', import.meta.resolve('@sparticuz/chromium'))));
    browser = await playwright.launch({ executablePath: await chromium.executablePath(), headless: true,
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: temporary, TMPDIR: tmpdir(), LD_LIBRARY_PATH: join(libraries, 'lib'), FONTCONFIG_PATH: join(tmpdir(), 'fonts') },
      args: ['--no-proxy-server', '--enable-automation'] });
    assert.match(browser.version(), /^158\./u);
    const session = await browser.newBrowserCDPSession();
    const args = (await session.send('Browser.getBrowserCommandLine')).arguments;
    for (const unsafe of ['--disable-web-security', '--allow-running-insecure-content', '--disable-site-isolation-trials']) assert.ok(!args.includes(unsafe));
    await session.detach();
    for (const [width, blocked] of [[1280, false], [390, false], [390, true]] as const) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
      context.setDefaultTimeout(10000);
      const external: string[] = []; const violations: string[] = []; const errors: string[] = []; const assets: string[] = [];
      await context.route('**/*', async (route) => {
        const request = route.request(); const url = new URL(request.url());
        if (url.origin !== origin) { external.push(`${request.resourceType()}:${url.host}`); await route.abort(); }
        else if (blocked && request.resourceType() === 'font') await route.abort();
        else await route.continue();
      });
      const page = await context.newPage();
      const assertCrop = async (selector: string) => {
        const crop = await page.locator(selector).first().evaluate((el) => {
          const source = (window as unknown as {RF_PRODUCT_GALLERIES: Record<string,{thumbPos:string}>}).RF_PRODUCT_GALLERIES[el.dataset.rfCrop!];
          return {position:el.style.getPropertyValue('--fp'),scale:el.style.getPropertyValue('--fs'),expected:source?.thumbPos};
        });
        assert.equal(crop.position, crop.expected || '50% 60%', `Typed CSSOM crop: ${selector}`);
        assert.ok(Number(crop.scale) > 0, `Typed CSSOM scale: ${selector}`);
      };
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('response', (response) => { if (['font', 'stylesheet', 'script'].includes(response.request().resourceType())) { assert.equal(response.status(), 200); assets.push(response.url()); } });
      await page.exposeFunction('recordStyleViolation', (directive: string) => violations.push(directive));
      await page.addInitScript(() => {
        const host = window as unknown as { styleViolations: string[]; recordStyleViolation: (directive: string) => Promise<void> };
        host.styleViolations = [];
        document.addEventListener('securitypolicyviolation', (event) => { host.styleViolations.push(event.effectiveDirective); void host.recordStyleViolation(event.effectiveDirective+":"+event.blockedURI.slice(0,80)); });
      });
      const response = await page.goto(`${origin}/store/`); assert.equal(response!.status(), 200); assert.equal(response!.headers()['content-security-policy'], STAGED_POLICY);
      await page.waitForFunction(() => !document.body.classList.contains('ld'));
      await page.locator('#gd > *').first().waitFor();
      assert.equal(await page.locator('[data-rf-cart-shipping]').count(), 2);
      assert.deepEqual(await page.locator('[data-rf-cart-shipping]').evaluateAll((rows) => rows.map((row) => [(row as HTMLElement).hidden, getComputedStyle(row).display])), [[true, 'none'], [true, 'none']], 'Empty charge rows stay out of layout despite authored flex');
      await page.evaluate(() => document.fonts.ready);
      const automatic = await page.evaluate(() => performance.getEntriesByType('resource').filter((entry) => /\.(css|woff2)$/.test(entry.name)).map((entry) => ({ file: new URL(entry.name).pathname.split('/').pop(), bytes: (entry as PerformanceResourceTiming).encodedBodySize })));
      await page.screenshot({ path: `/tmp/rf-public-hero-${width}-${blocked}.png`, animations: 'disabled' });
      const fonts = await page.evaluate(async (faces) => {
        for (const face of faces) await document.fonts.load(`${face.style} ${face.weight.split(' ')[0]} 24px "${face.family}"`, 'English à Ł').catch(() => []);
        await document.fonts.ready;
        return [...document.fonts].map((font) => ({ family: font.family, style: font.style, weight: font.weight, status: font.status }));
      }, manifest.faces);
      assert.equal(fonts.length, 6);
      assert.ok(fonts.every((font) => font.status === (blocked ? 'error' : 'loaded')), JSON.stringify(fonts));
      assert.match(await page.locator('body').evaluate((el) => getComputedStyle(el).fontFamily), /^Inter,/);
      assert.equal(fonts.filter((font) => font.family === 'Cormorant Garamond').length, 4); // Existing CSS uses Inter; Cormorant stays available, not a redesign.
      assert.equal(await page.locator('#shop').evaluate((el) => getComputedStyle(el).display), 'block');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(assets.filter((url) => url.endsWith('.css')).length, 5);
      assert.equal(assets.filter((url) => url.endsWith('.woff2')).length, blocked ? 0 : 6);
      await assertCrop('#gd img[data-rf-crop]');
      assert.equal(await page.locator('#rm [data-rf-room]').first().evaluate((el) => el.style.getPropertyValue('--fp')), '50% 68%', 'Room crop uses typed CSSOM');
      assert.equal(await page.locator('.rf-cutout-measure').evaluate((el) => getComputedStyle(el).visibility), 'hidden', 'Measurement class stays hidden');
      assert.equal(await page.locator('.rf-cutout-measure').evaluate((el) => getComputedStyle(el).fontSize), '100px', 'Measurement font class preserves intro sizing');
      assert.equal(assets.filter((url) => url.endsWith('.js')).length, 7, 'Six classic dependencies then the extracted storefront');
      assert.equal(assets.some((url) => url.endsWith('/vendor/three-bundle.js')), false, '3D stays lazy');
      assert.equal(await page.evaluate(() => typeof (window as unknown as { openD: unknown }).openD), 'function', 'Classic global handlers remain reachable');
      // Deterministic native-browser lifecycle regression, not a timing sleep or physical-device claim.
      await page.locator('#gd .pa-main').first().click();
      await page.clock.install();
      await page.evaluate(() => {
        const host = window as unknown as { closeO: () => void; openP: (index: number, opener: Element) => void };
        host.closeO(); host.openP(0, document.querySelector('#gd .pa-main')!);
      });
      await page.clock.runFor(1000); // Cross the existing 900ms close deadline with the new product open.
      assert.equal(await page.locator('#ov').evaluate((el) => el.classList.contains('show') && el.classList.contains('full')), true, 'Stale close cannot hide a reopened product');
      await page.clock.resume();
      await page.locator('#ov .cl').click();
      await page.locator('#sbtn2').click();
      await page.locator('#sin2').fill('sofa');
      await page.locator('#searchResults button').first().waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#searchResults').getAttribute('aria-hidden'), 'true');
      const variantQuery = await page.evaluate(() => (window as unknown as { RF_PRODUCT_CATALOG: {n:string;v:unknown[]}[] }).RF_PRODUCT_CATALOG.find((item) => item.v.length > 1)?.n);
      assert.equal(variantQuery, 'RIGHT BED', 'Bed-only description proof uses the actual bed');
      assert.ok(variantQuery, 'Real catalogue must provide a multi-variant product for this proof');
      await page.locator('#sbtn2').click();
      await page.locator('#sin2').fill(variantQuery);
      await assertCrop('#searchResults img[data-rf-crop]');
      await page.locator('#searchResults button').first().click();
      assert.equal(await page.locator('#ov').getAttribute('aria-hidden'), 'false', 'Generated search-result action opens the product');
      assert.match(await page.locator('#rfDetailsCard').innerText(), /1-year warranty\./, 'Bed has one-year warranty');
      assert.match(await page.locator('#rfDetailsCard .rf-detail-description').first().innerText(), /zero-tools platform bed/i, 'Bed description remains specific');
      assert.doesNotMatch(await page.locator('#rfProfList').innerText(), /zero.tools|without.*tools/i);
      assert.ok(await page.locator('.rf-variant-row button').count() > 1, 'Multi-variant proof cannot silently skip');
      const alternative = page.locator('.rf-variant-row button[aria-pressed="false"]').first();
      const variantId = await alternative.getAttribute('data-variant-id');
      await alternative.click();
      assert.equal(await page.locator(`.rf-variant-row button[data-variant-id="${variantId}"]`).getAttribute('aria-pressed'), 'true', 'Delegated variant changes the selected identity');
      await page.locator('#ov .cl').click();
      await page.locator('#gd .hr').first().click();
      assert.equal(await page.locator('#gd .hr').first().innerText(), '♥', 'Delegated wishlist target');
      await page.locator('#gd .hr').first().click();
      await page.locator('#chs [data-rf-category="Seating"]').click();
      assert.equal(await page.locator('#chs .on').innerText(), 'Seating', 'Delegated category chip');
      await page.locator('#chs [data-rf-category="All"]').click();
      await page.locator('#gd .pa-main').first().click();
      assert.doesNotMatch(await page.locator('#rfDetailsCard').innerText(), /zero.tools|without.*tools|zero.tools assembly/i, 'Non-bed product has no assembly promise');
      assert.match(await page.locator('#rfDetailsCard').innerText(), /1-year warranty\./, 'Non-bed product has one-year warranty');
      const bar = await page.locator('#rfDimBars [data-rf-bar]').first().evaluate((el) => ({declared:el.dataset.rfBar, applied:el.style.getPropertyValue('--w')}));
      assert.equal(bar.applied, bar.declared+'%', 'Dimension bars use typed CSSOM');
      const profile = await page.locator('#rfProfList [data-rf-bar]').first().evaluate((el) => ({declared:el.dataset.rfBar,applied:el.style.getPropertyValue('--w')}));
      assert.equal(profile.applied, profile.declared+'%', 'Profile bars use typed CSSOM');
      await page.screenshot({ path: `/tmp/rf-public-product-${width}-${blocked}.png`, animations: 'disabled' });
      await page.locator('#rfStageToggle [data-stage-mode="3d"]').click();
      await page.waitForFunction(() => Boolean((window as unknown as { THREE?: unknown }).THREE));
      assert.equal(assets.filter((url) => url.endsWith('/vendor/three-bundle.js')).length, 1, 'Vendor is fetched once only after explicit 3D');
      assert.equal(await page.locator('#rfMainStage').getAttribute('data-stage-mode'), '3d');
      await page.waitForFunction(() => document.getElementById('rf3dSplash')?.getAttribute('aria-busy') === 'false');
      assert.equal(await page.locator('#rfModelFallback').evaluate((el) => (el as HTMLElement).hidden), true, 'Local model and embedded textures render under the full candidate policy');
      await page.locator('#rfStageToggle [data-stage-mode="photo"]').click();
      const variants = page.locator('.rf-variant-row button');
      if (await variants.count() > 1) {
        await variants.first().click();
        assert.equal(await variants.first().getAttribute('aria-pressed'), 'true', 'Delegated variant selects and updates current quantity/price');
      }
      await page.locator('[data-rf-action="qty"][data-rf-delta="1"]').click();
      assert.equal(await page.locator('#qv').innerText(), '2', 'Delegated product quantity');
      await page.locator('[data-rf-action="qty"][data-rf-delta="-1"]').click();
      await page.locator('.rf-custom-pdp span').click();
      assert.equal(await page.locator('#rfCustomDialog').evaluate((el) => (el as HTMLDialogElement).open), true);
      await page.locator('#rfCustomDialog [data-rf-action="closeCustomConsultation"]').click();
      assert.equal(await page.locator('.rf-custom-pdp').evaluate((el) => document.activeElement === el), true, 'Custom dialog restores the nested-button opener');
      await page.locator('#rfAddToCart').click();
      await page.locator('#ov .cl').click();
      await page.locator('.ht .cb').focus();
      await page.keyboard.press('Enter'); // Native keyboard activation routes through the same delegated click.
      assert.equal(await page.locator('#dr').getAttribute('aria-hidden'), 'false');
      assert.equal(await page.locator('#ci > .it').count(), 1);
      assert.deepEqual(await page.locator('[data-rf-cart-shipping]').evaluateAll((rows) => rows.map((row) => [(row as HTMLElement).hidden, getComputedStyle(row).display])), [[false, 'flex'], [false, 'flex']], 'Both nonempty charge rows return');
      assert.match(await page.locator('#dr .cart-policy').innerText(), /1-year warranty/, 'Drawer warranty');
      await assertCrop('#ci img[data-rf-crop]');
      assert.equal(await page.locator('#ci .qt > b').innerText(), '1');
      await page.locator('#ci [data-rf-action="chg"][data-rf-delta="1"]').click();
      assert.equal(await page.locator('#ci .qt > b').innerText(), '2', 'Delegated drawer quantity after regeneration');
      await page.locator('#ci [data-rf-action="chg"][data-rf-delta="-1"]').click();
      await page.locator('#dr .cart-policy a').click();
      assert.equal(await page.locator('#rfPolicyDialog').evaluate((el) => (el as HTMLDialogElement).open), true);
      await page.waitForFunction(() => document.activeElement === document.getElementById('returns-policy'));
      assert.match(await page.locator('#warranty-policy').innerText(), /1-year warranty/, 'Policy warranty');
      assert.doesNotMatch(await page.locator('#rfPolicyDialog').innerText(), /3.year|three.year/i);
      await page.screenshot({ path: `/tmp/rf-public-policy-${width}-${blocked}.png`, animations: 'disabled' });
      await page.getByRole('button', { name: 'Close policies', exact: true }).click();
      if (width < 700) await page.locator('.ht [data-rf-mob-toggle]').click();
      await page.locator('.ht > nav > a[href="#shop"]').click();
      assert.equal(new URL(page.url()).hash, '#shop');
      await page.locator('#gd .pa-main').first().click();
      await page.locator('#rfBuyNow').click();
      assert.equal(await page.locator('#coView').isVisible(), true, 'Buy now routes to existing cart review, not a payment');
      assert.equal(await page.locator('#coView .co-policies b').innerText(), '1-year warranty', 'Cart-review warranty');
      await assertCrop('#items img[data-rf-crop]');
      assert.equal(await page.locator('#items .co-qty > span').innerText(), '2', 'Buy uses then-current variant and quantity');
      assert.equal(await page.locator('.co-summary').getAttribute('aria-label'), 'Cart estimate');
      assert.equal(await page.locator('.co-sum-head h2').innerText(), 'Cart estimate');
      assert.match(await page.locator('.co-row.grand').innerText(), /Estimated total/);
      await page.locator('#items [data-co-delta="-1"]').click();
      await page.locator('#items [data-co-delta="-1"]').click();
      assert.equal(await page.locator('#coItemCount').textContent(), '0 pieces');
      assert.deepEqual(await page.locator('[data-rf-cart-shipping]').evaluateAll((rows) => rows.map((row) => [(row as HTMLElement).hidden, getComputedStyle(row).display])), [[true, 'none'], [true, 'none']]);
      assert.equal((await page.locator('#total').innerText()).replace(/[^0-9]/g, ''), '0');
      assert.match(await page.locator('#dr .cart-policy').textContent() ?? '', /Fixed shipping EGP 1,000/);
      await page.locator('.co-summary').screenshot({ path: `/tmp/rf-cart-empty-${width}-${blocked}.png`, animations: 'disabled' });
      await page.locator('#coBackBtn').click();
      assert.equal(await page.locator('#coView').isVisible(), false, 'Delegated back closes cart review');
      assert.equal(external.length, 0, 'No foreign requests, including CSP probes'); assert.equal(errors.length, 0, errors.join("; ")); assert.equal(violations.length, 0, violations.join("; "));
      const handlerCount = await page.evaluate(() => [...document.querySelectorAll('*')].flatMap((el) => [...el.attributes]).filter((attr) => /^on/i.test(attr.name)).length);
      assert.equal(handlerCount, 0, 'No executable event attributes in real static/generated DOM');
      await page.locator('#why').scrollIntoViewIfNeeded();
      await page.screenshot({path:`/tmp/rf-public-footer-${width}-${blocked}.png`,animations:'disabled'});
      assert.equal(await page.locator('#why .wc').count(), 2, 'Only warranty and natural-wood footer features remain');
      assert.equal(await page.locator('#why .wc').first().locator('b').innerText(), '1-year warranty', 'Footer warranty title');
      assert.equal(await page.locator('#why .wc').first().locator('span').innerText(), 'A 1-year warranty.', 'Footer warranty description');
      assert.match(await page.locator('meta[name=description]').getAttribute('content') ?? '', /1-year warranty/, 'Metadata warranty');
      assert.doesNotMatch(await page.locator('body').innerText(), /(?:3|three)[ -]years?\b/i, 'No visible obsolete warranty duration');
      assert.doesNotMatch(await page.locator('#why').innerText(), /tools|assembly|بدون أدوات/i);
      assert.doesNotMatch(await page.locator('#dr').innerText(), /tools|assembly|بدون أدوات/i);
      // Explicit script/style/attribute/font denial probes; fixture evidence, not deployed policy.
      const probe = await page.evaluate(async () => {
        const attr = document.createElement('div'); document.body.append(attr); attr.setAttribute('style','position:fixed;--rf-attr-probe:blocked');
        const attrApplied = getComputedStyle(attr).getPropertyValue('--rf-attr-probe'); attr.remove();
        const style = document.createElement('style'); style.textContent = 'body{--rf-policy-probe:blocked}'; document.head.append(style);
        const script = document.createElement('script'); script.textContent = 'window.rfInlineScriptProbe=true'; document.head.append(script);
        const handler = document.createElement('button'); handler.setAttribute('onclick', 'window.rfHandlerProbe=true'); document.body.append(handler); handler.click(); handler.remove();
        const foreign = document.createElement('script'); foreign.src = 'https://blocked.invalid/probe.js'; document.head.append(foreign);
        const font = new FontFace('BlockedProbe', 'url(https://blocked.invalid/probe.woff2)');
        let rejected = false; try { await font.load(); } catch { rejected = true; }
        return { rejected, attrApplied, inlineApplied: getComputedStyle(document.body).getPropertyValue('--rf-policy-probe'), inlineScriptRan: Boolean((window as unknown as { rfInlineScriptProbe?: boolean }).rfInlineScriptProbe), inlineHandlerRan: Boolean((window as unknown as { rfHandlerProbe?: boolean }).rfHandlerProbe) };
      });
      assert.deepEqual(probe, { rejected: true, attrApplied: '', inlineApplied: '', inlineScriptRan: false, inlineHandlerRan: false });
      await page.waitForFunction(() => {
        const directives = (window as unknown as { styleViolations: string[] }).styleViolations;
        return directives.includes('style-src-elem') && directives.includes('font-src') && directives.includes('script-src-elem') && directives.includes('script-src-attr') && directives.includes('style-src-attr');
      });
      assert.equal(external.length, 0, 'No foreign requests, including CSP probes');
      await page.screenshot({ path: `/tmp/rf-public-${width}-${blocked ? 'fallback' : 'local'}.png`, fullPage: false, animations: 'disabled' });
      console.log(JSON.stringify({ width, blocked, faces: fonts.length, styles: 5, stagedCsp: true, cartPolicyNavigation: true, automatic }));
      await context.close();
    }
    const bridgeContext = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const bridge = await bridgeContext.newPage();
    await bridge.goto(`${origin}/store/dashboard.html`);
    await bridge.goto(`${origin}/store/checkout.html?rf_probe=bridge`);
    await bridge.waitForURL(`${origin}/store/?rf_probe=bridge#checkout`);
    await bridge.locator('#coView').waitFor();
    assert.equal(await bridge.locator('#coView h1').innerText(), 'Your cart');
    await bridge.goBack();
    assert.equal(bridge.url(), `${origin}/store/dashboard.html`, 'location.replace must not leave a redirect loop in history');
    await bridgeContext.close();
    // The bridge has a classic immediate redirect; disable JS only to inspect its real fallback CSS.
    const shells = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    const shell = await shells.newPage();
    await shell.goto(`${origin}/store/checkout.html`);
    assert.equal(await shell.locator('body').evaluate((el) => getComputedStyle(el).display), 'grid');
    assert.equal(await shell.locator('a').innerText(), 'Continue to your cart →');
    await shell.goto(`${origin}/store/dashboard.html`);
    await shell.evaluate(() => document.fonts.ready);
    assert.equal(await shell.locator('#workspace-title').innerText(), 'Staff workspace');
    assert.match(await shell.locator('body').evaluate((el) => getComputedStyle(el).fontFamily), /^Inter,/);
    assert.equal(await shell.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await shells.close();
    assert.ok(wire.every((request) => request.method === 'GET' && request.status === 200 && !request.path.includes('/api/')), JSON.stringify(wire.filter((r) => r.status !== 200)));
  } finally {
    const failures: unknown[] = [];
    for (const cleanup of [
      async () => { await browser?.close(); },
      async () => { server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); },
      async () => { await rm(temporary, { recursive: true, force: true }); },
    ]) { try { await cleanup(); } catch (error) { failures.push(error); } }
    if (failures.length > 0) throw new AggregateError(failures, 'Public browser cleanup failed.');
  }
});
