# General SEO Readiness Playbook for Any Website

**Purpose:** A reusable, platform-neutral guide for planning, building, launching, auditing, and operating a search-ready website.

**Use it for:** marketing sites, online stores, local-service sites, SaaS products, editorial sites, portfolios, and web applications with public pages.

**Important:** SEO improves the chance that the right public pages are discovered, understood, useful, fast, and eligible to appear in search. It does not guarantee ranking, traffic, rich results, sales, or indexing. Search engines make those decisions independently. Never use this guide to invent claims, manipulate users, hide text, scrape competitors, buy links, or publish structured data that does not match the visible page.

---

## 1. The operating model: useful content plus reliable technical signals

Strong SEO is not a metadata task or a one-time launch task. It is an operating discipline across five areas:

1. **A real audience need:** know what each page helps a person do.
2. **Helpful, accurate content:** answer that need better than a thin, duplicated, or misleading page.
3. **Indexable delivery:** let crawlers fetch the intended canonical URL and render the important content.
4. **Clear signals:** use consistent URLs, redirects, internal links, canonicals, metadata, and structured data where appropriate.
5. **Measured maintenance:** observe crawl/index/performance outcomes and correct regressions.

Start with user outcomes, not keyword volume alone. A useful target statement looks like this:

> “A visitor comparing [offering] can understand what it is, who it is for, price or availability where applicable, meaningful differences, and the next honest action without needing to search elsewhere.”

### 1.1 Define measurable objectives before implementation

For each important page type, record:

| Item | Example question |
|---|---|
| Audience and intent | Is the person learning, comparing, evaluating locally, buying, getting support, or returning? |
| Primary task | What should a successful visit accomplish? |
| Canonical URL | What exact HTTPS URL should represent this content? |
| Indexing decision | Should this page be public and indexable, or intentionally private/noindex? |
| Conversion or success event | What is the legitimate, privacy-respecting success signal? |
| Owner and update cadence | Who verifies accuracy when price, availability, policy, or content changes? |
| Evidence | Which source supports every factual claim? |

Do not declare a page “SEO complete” without an owner, an update path, and a deliberate index/noindex decision.

---

## 2. Classify every URL before launch

An accidental indexability decision creates duplicate content, private-data exposure, and wasted crawl effort. Maintain a URL inventory with one row per template and one row for any exception.

| URL class | Typical treatment |
|---|---|
| Home, category, service, product, article, public location | Indexable if useful, complete, canonical, and publicly intended. |
| Legal or policy page | Usually indexable if it is public and materially useful. |
| Search results, faceted filters, internal sort/order variants | Usually noindex or blocked from link generation unless intentionally designed as unique landing pages. |
| Cart, checkout, receipt, account, password reset | Noindex; never include in a sitemap. |
| Admin, preview, QA, staging, private documents | Authentication/Access first; noindex is an additional signal, not access control. |
| Empty, expired, duplicate, or replaced page | Redirect to the best equivalent when one exists; otherwise return an accurate 404 or 410. |
| Campaign/query-parameter URL | Keep tracking parameters out of canonical URLs and sitemaps. |

A page must not be indexable merely because it returns `200 OK`. It needs a public purpose and adequate unique value.

---

## 3. Crawlability, indexability, and HTTP fundamentals

### 3.1 Deliver the right status code

Use server behavior that accurately describes the resource:

- **200:** a real, available page with the requested content.
- **301/308:** a durable redirect to the one best replacement URL. Preserve meaningful path/query data only when safe and intentional.
- **302/307:** a truly temporary redirect. Do not use it as a default migration shortcut.
- **404:** the requested resource is not present and has no equivalent replacement.
- **410:** the resource is intentionally gone and should disappear more quickly when that is the true state.
- **401/403:** authentication/authorization is required. Do not use a publicly indexable `200` login shell for private content.
- **5xx:** an error. Monitor, fix, and avoid serving it as a normal application fallback.

Avoid these common failures:

- returning `200` with a “not found” message (soft 404);
- redirect chains or loops;
- all unknown routes returning the home page;
- redirecting unrelated expired URLs to the home page;
- serving different main content to crawlers and people.

### 3.2 Use robots controls correctly

`robots.txt` controls crawl access; it is not a dependable deindexing mechanism. If a crawler is blocked from a URL, it may not be able to see a page-level `noindex` directive.

Use the appropriate control:

| Need | Correct primary control |
|---|---|
| Keep a page out of search while it remains publicly reachable | `meta name="robots" content="noindex"` or an equivalent `X-Robots-Tag` HTTP header. |
| Keep a page/document private | Require authentication or Access protection. |
| Reduce crawler access to non-essential paths | `robots.txt`, after confirming that indexing is not needed. |
| Exclude a public page from the sitemap | Omit it from the sitemap; add `noindex` when it must not be indexed. |
| Prevent a PDF/image/media file from indexing | Send an `X-Robots-Tag: noindex` response header where supported. |

A conservative public `robots.txt` often starts with:

```text
User-agent: *
Allow: /
Sitemap: https://www.example.com/sitemap.xml
```

Only publish the sitemap line after the final production host, HTTPS behavior, and sitemap are verified. Do not use a production canonical or sitemap on a temporary staging hostname.

### 3.3 Make important content available without fragile client execution

Search systems can render JavaScript, but rendering is not a substitute for a robust public page. For indexable pages:

- return meaningful HTML for the page’s primary title, headings, body content, internal links, images, and metadata;
- use server rendering, static generation, or reliable prerendering where the framework requires it;
- avoid showing only a blank application shell until JavaScript, API calls, credentials, or browser storage succeeds;
- make error states visible and return appropriate HTTP status codes;
- do not gate indexable primary content behind a cookie banner interaction, modal, map widget, or client-only state.

Test both the raw HTTP response and the browser-rendered result. A page that looks correct only after a warm browser session may be broken for crawlers and first-time visitors.

---

## 4. Build a clear URL, canonical, and redirect system

### 4.1 Choose one public URL per piece of content

Pick and enforce a single preferred form for each page:

- HTTPS, never mixed HTTP/HTTPS;
- one hostname (`www` or apex), with the other redirecting;
- one trailing-slash convention;
- normalized lowercase paths where the platform permits;
- readable, durable paths based on the content rather than temporary IDs or campaign terms;
- no session IDs, internal state, sorting, or tracking parameters in the canonical URL.

Every internal navigation link, sitemap entry, Open Graph URL, structured-data URL, and canonical tag should use that exact final HTTPS URL.

### 4.2 Use canonical tags as a consistency signal, not a repair tool

For an indexable HTML page, use one absolute self-referencing canonical:

```html
<link rel="canonical" href="https://www.example.com/services/roof-repair/">
```

Do not canonicalize to:

- a staging host;
- a URL that redirects, errors, is noindexed, or requires login;
- a fragment such as `#reviews`;
- a different page merely because it is similar;
- the home page for every retired URL.

Canonicalization works best when redirects, internal links, sitemaps, and the canonical tag all agree. Do not rely on a canonical tag to hide duplicate pages caused by poor routing or inconsistent navigation.

### 4.3 Plan migrations before changing URLs

Before a redesign, replatform, domain change, CMS change, or URL rewrite:

1. Export the current crawlable URL list, traffic pages, conversion pages, backlinks, and top search queries.
2. Map every old important URL to the closest useful new URL or an intentional 404/410.
3. Implement one-hop permanent redirects.
4. Preserve titles, body value, media, internal links, and structured data where the page purpose remains the same.
5. Update canonicals, sitemap, navigation, feeds, hreflang, analytics, and paid-media destinations.
6. Test a representative sample plus every high-value URL before and after release.
7. Monitor crawl errors, index coverage, traffic, and conversions for weeks after launch.

Do not delete a successful page just because a new design has no visual space for it.

---

## 5. Information architecture and internal links

### 5.1 Organize around real user tasks

A useful site structure typically moves from broad to specific:

```text
Home
├─ Primary category or service
│  ├─ Subcategory / location / use case
│  │  └─ Product, service detail, article, or case study
├─ About / trust information
├─ Help / policy / contact
└─ Public resources or articles
```

The exact structure should follow the business and audience, not a generic SEO template. Keep it shallow enough that important pages are discoverable through ordinary HTML links.

### 5.2 Use descriptive, crawlable links

- Use real `<a href="…">` links for navigation and important content discovery.
- Make anchor text describe the destination: “Solid wood dining tables” is clearer than “Click here.”
- Keep links visible and usable with keyboard navigation.
- Avoid relying exclusively on `onclick`, hover-only menus, infinite scroll, or search boxes for discovery.
- Link related pages where the relationship helps a visitor, not solely to repeat keywords.
- Use breadcrumbs when they help a visitor understand hierarchy; mark them up only if the visible trail is accurate.

A page should be reachable from relevant indexable pages. Orphaned content is harder for users and crawlers to discover.

---

## 6. Content quality and on-page optimization

### 6.1 Write for people first

For each indexable page, create content that is:

- original or substantively improved beyond source material;
- accurate, current, and supported by the business or subject-matter owner;
- specific about what the visitor can do, compare, receive, or understand;
- easy to scan with a logical heading hierarchy;
- free of unsupported superlatives, fabricated reviews, copied competitor text, and keyword stuffing;
- maintained when products, pricing, availability, policies, procedures, or laws change.

Use search language naturally where it describes the offering. Do not repeat a phrase unnaturally in titles, headings, alt text, URLs, or hidden text.

### 6.2 Page titles

Each indexable page needs one concise, unique `<title>`. Lead with the page’s actual topic, distinguish similar pages, and include a brand name when it adds clarity.

```html
<title>Emergency Roof Repair in Cairo | Example Company</title>
```

Avoid generic repeated titles such as “Home,” “Products,” “Untitled,” or “Best Service | Best Service | Best Service.” Search engines may rewrite titles, so the visible page heading and content must also communicate the topic clearly.

### 6.3 Meta descriptions

A description is a concise, accurate summary for potential search snippets:

```html
<meta name="description" content="Compare durable solid wood dining tables, dimensions, finishes, and current delivery information from Example Company.">
```

Make descriptions unique for important pages. Do not treat a description as a ranking guarantee, use a string of keywords, or promise information that the page does not provide.

### 6.4 Headings and semantic structure

- Use one clear visible `h1` that describes the page’s principal subject.
- Use `h2`–`h6` to organize sections in a logical hierarchy.
- Use semantic landmarks: `header`, `nav`, `main`, `article`, `aside`, and `footer` where appropriate.
- Use tables for tabular comparison, lists for lists, buttons for actions, and links for navigation.
- Do not make a visual element look interactive unless it has an accessible, working interaction.

### 6.5 Images, video, and other media

- Use descriptive `alt` text when an image contributes information; use empty `alt=""` for decorative images.
- Do not stuff alt text with keywords or repeat nearby captions unnecessarily.
- Provide captions, transcripts, or text alternatives where media carries important information.
- Use correctly sized, compressed modern formats; reserve dimensions or aspect ratio to prevent layout shift.
- Lazy-load below-the-fold media, but do not lazy-load the likely largest contentful image by default.
- Give the primary image a stable URL and enough context to be understood on the page.

---

## 7. Structured data: eligible, accurate, and visible

Structured data helps machines understand eligible page types. It does not guarantee rich results and does not replace useful visible content.

### 7.1 Rules that always apply

- Prefer JSON-LD embedded in the relevant HTML document.
- Mark up facts that are visible to users and true for that exact page.
- Use the most specific applicable type; do not mark up every possible schema type.
- Keep names, prices, availability, ratings, images, URLs, and policy facts synchronized with the visible page.
- Validate syntax and eligibility before release; monitor rich-result reports afterward.
- Never fabricate reviews, aggregate ratings, offers, events, authors, FAQs, or organization claims.

### 7.2 Common legitimate uses

| Page type | Potential structured data |
|---|---|
| Organization home/about page | `Organization`, `WebSite`, logo and contact information when public and accurate. |
| Local location page | `LocalBusiness` or a more specific subtype, only with real public location/phone/hours data. |
| Product detail | `Product` plus truthful `Offer` data; review markup only for genuine qualifying reviews. |
| Article or guide | `Article`/`BlogPosting`, author/date/image only when the page supports it. |
| Breadcrumb trail | `BreadcrumbList` that matches the visible navigation. |
| Event | `Event` only for an actual public event with current details. |
| Video page | `VideoObject` only when the video is central and metadata is accurate. |

Use the current search-engine documentation for required and recommended properties; requirements change over time.

---

## 8. Performance and Core Web Vitals

Fast, stable pages help people complete tasks and reduce technical risk. Measure field data where available, then confirm with lab testing.

The commonly used Core Web Vitals targets at the 75th percentile are:

| Metric | Healthy target | What it reflects |
|---|---:|---|
| Largest Contentful Paint (LCP) | **2.5 seconds or less** | Loading of the main visible content. |
| Interaction to Next Paint (INP) | **under 200 ms** | Responsiveness to interactions. |
| Cumulative Layout Shift (CLS) | **0.1 or less** | Visual stability. |

### 8.1 High-impact fixes

**For LCP**
- Reduce server response time and avoid unnecessary redirects.
- Optimize the actual largest above-the-fold image, font, or text block.
- Use responsive images and appropriate dimensions.
- Preload only the resources that are truly critical.
- Avoid render-blocking scripts/styles and oversized third-party widgets.

**For INP**
- Reduce long main-thread JavaScript tasks.
- Split or defer non-critical code.
- Avoid expensive event handlers and repeated layout calculations.
- Test on a representative lower-powered mobile device, not only a developer laptop.

**For CLS**
- Reserve space for images, embeds, ads, banners, fonts, and asynchronous components.
- Do not inject large content above existing content without user action.
- Use stable font loading and fallback metrics where possible.

Performance work must preserve accessibility, functionality, measurement consent, and image quality. Do not remove useful content merely to make a score appear better.

---

## 9. Mobile, accessibility, and usability are SEO quality controls

Search-ready pages must be usable by real people across devices. Verify:

- a responsive viewport and readable text without horizontal scrolling;
- enough contrast, visible focus states, and keyboard access;
- forms with explicit labels, clear errors, and no placeholder-only instructions;
- accessible names for controls, images, dialogs, menus, and status messages;
- touch targets and spacing that work on phones;
- content parity between desktop and mobile when the information is important;
- no intrusive interstitial that blocks the primary task;
- clear pricing, availability, policies, and calls to action where applicable.

Accessibility is not a metadata field. Use semantic HTML first, then test with keyboard navigation and assistive technology appropriate to the audience.

---

## 10. Specialized public-site patterns

### 10.1 Ecommerce

For product and category pages:

- provide a unique product name, helpful description, current images, specifications, variants, price/currency, and availability status;
- decide which facets/filter combinations are indexable; noindex or suppress thin parameter combinations;
- handle out-of-stock, discontinued, replacement, and variant pages deliberately;
- never show a price, stock state, shipping claim, review, or promotion that differs from checkout reality;
- use Product/Offer structured data only when it matches visible server-delivered information;
- keep cart, checkout, order status, account, and receipt pages out of public indexing.

### 10.2 Local businesses

For each real location or service area:

- publish accurate, owner-approved name, phone, address, hours, services, and directions where they are meant to be public;
- avoid creating thin near-duplicate pages for every neighborhood/city phrase;
- use a location page only when it has real location-specific value;
- keep local listings, maps, website information, and customer-support details consistent;
- maintain holiday hours, closures, and moved locations promptly.

### 10.3 Editorial and knowledge content

- identify authors or reviewers when that information is real and useful;
- show publication/update dates honestly; do not refresh dates without meaningful changes;
- cite or link to primary sources where appropriate;
- distinguish reporting, opinion, sponsorship, and commercial promotion;
- consolidate or improve thin/overlapping articles rather than publishing many low-value variations.

### 10.4 International and multilingual sites

- publish a distinct, useful page per language/region, not automatic low-quality translation;
- use stable language-specific URLs;
- add reciprocal `hreflang` annotations only after pages and language/region targeting are accurate;
- include a valid self-reference and `x-default` where appropriate;
- do not redirect people solely based on assumed location or browser language without giving a clear switcher;
- localize currency, legal, delivery, support, and availability information accurately.

---

## 11. XML sitemaps, feeds, and discovery files

Generate an XML sitemap only for canonical, indexable URLs that return `200 OK`. It should:

- use absolute HTTPS URLs on the final production host;
- contain only pages intended for search discovery;
- exclude redirects, errors, noindex pages, staging URLs, parameters, cart/checkout/account/admin URLs, and duplicates;
- use accurate `lastmod` values only when the meaningful content changed;
- remain UTF-8, valid XML, and within current size/URL limits;
- be referenced in `robots.txt` and submitted through the appropriate search-console property after launch.

A sitemap is a discovery hint, not a ranking lever. Do not invent `priority` or change-frequency values to influence search behavior.

---

## 12. Analytics, consent, and search measurement

Instrumentation must respect law, user expectations, and the organization’s privacy policy. Before adding any analytics, tag manager, heatmap, advertising pixel, or session-replay tool, define:

- the business purpose and data owner;
- what data is collected, retained, shared, and deleted;
- lawful consent/opt-out behavior where required;
- whether identifiers, form fields, URL parameters, payment details, health data, or other sensitive data could leak;
- access controls, vendor agreements, and incident handling.

### 12.1 Minimum useful measurement

Measure legitimate outcomes, for example:

- public page views by canonical path;
- organic landing pages and query themes through a search-console tool;
- key task completions such as a contact request, purchase confirmation, account signup, or document download;
- technical signals: crawl errors, index coverage, status codes, Core Web Vitals, and structured-data reports.

Never send passwords, full payment information, private messages, addresses, government IDs, or other sensitive values in analytics events, URLs, logs, referrers, or screen recordings.

---

## 13. Staging, release, and production launch process

### 13.1 Staging rules

A staging environment is not a public production site. Before sharing it:

- use authentication/Access protection when it contains non-public work;
- add `noindex` to accessible staging pages;
- do not use the staging hostname as a production canonical or sitemap URL;
- never connect production payment, customer-data, email, analytics, or webhook systems casually to a test host;
- use synthetic/test data only unless an approved, protected process exists.

### 13.2 Production release checklist

Complete these items before asking search engines to index a new or migrated public site:

- [ ] Final custom domain, HTTPS, preferred hostname, and redirects are working.
- [ ] Every indexable template has an accurate unique title, description, heading, and canonical.
- [ ] Every intended public page returns `200`; retired pages have correct redirects or 404/410 behavior.
- [ ] `robots.txt`, `noindex` directives, and XML sitemap agree with the URL inventory.
- [ ] The sitemap contains only canonical indexable production URLs.
- [ ] Important text and links exist in raw/server-delivered HTML or reliable prerendered HTML.
- [ ] Mobile layout, keyboard navigation, focus, labels, errors, and contrast have been tested.
- [ ] Images have accurate alternatives, dimensions, performance treatment, and visible context.
- [ ] Structured data is valid, eligible, and matches the visible page.
- [ ] Search-console ownership is verified for the final property; sitemap submission is ready.
- [ ] Analytics/consent/privacy controls are approved and do not leak sensitive data.
- [ ] Monitoring, backups, rollback, and incident contacts are documented.
- [ ] A human performs a final desktop and phone journey through the highest-value tasks.

### 13.3 Post-launch checks

Within hours, days, and weeks after launch:

1. Fetch representative URLs with `curl` or an HTTP client and verify status, headers, canonical, robots directives, and HTML.
2. Test redirects from the old host/URLs where applicable.
3. Inspect rendered pages on desktop and mobile.
4. Check server logs and monitoring for 4xx/5xx spikes, redirect loops, and broken assets.
5. Use search-console URL inspection/index coverage reports after search systems have time to crawl.
6. Monitor field performance, conversions, and accessibility regressions.
7. Fix defects at the source template or routing layer, not by manually editing one generated page.

---

## 14. A repeatable audit procedure

Use this sequence for an existing site or before every material release.

### A. Inventory

- Crawl the public production site ethically and within capacity limits.
- Export canonical URLs, status codes, title, description, H1, robots directives, canonical target, word count, and internal-link counts.
- Compare the crawl with sitemap URLs, analytics landing pages, and search-console reports.
- Identify duplicates, redirects, errors, orphan candidates, noindex pages, parameter variants, and slow templates.

### B. Content and intent review

- Group pages by template and purpose.
- Ask whether each indexable page offers unique, accurate value.
- Merge, improve, redirect, or noindex thin and overlapping pages.
- Verify every pricing, policy, availability, author, claim, and review statement with the responsible owner.

### C. Technical review

- Confirm HTTPS, hostname, redirect, status-code, canonical, sitemap, and robots consistency.
- Test JavaScript-disabled/raw HTML and rendered HTML where the framework uses client rendering.
- Check mobile layout, accessibility landmarks, link behavior, forms, media, and performance.
- Validate structured data and inspect third-party tags for privacy/performance impact.

### D. Prioritize fixes

| Priority | Fix first |
|---|---|
| P0 | Security/privacy exposure, production outage, wrong canonical domain, sitewide noindex/block, widespread 5xx, checkout/customer-data integrity problem. |
| P1 | Important pages inaccessible, redirect migration failures, broken mobile layout, template-wide duplicate titles/canonicals, major LCP/INP/CLS regression. |
| P2 | Thin high-value pages, weak internal linking, missing image alternatives, stale structured data, incomplete sitemap. |
| P3 | Copy refinement, new helpful content, visual polish, optional schema expansion after the fundamentals are correct. |

Do not start with optional schema or blog volume while P0/P1 failures remain.

---

## 15. Recurring maintenance calendar

| Cadence | Work |
|---|---|
| Every release | Run automated link/status/metadata tests; review robots/canonical changes; check one mobile and one desktop journey. |
| Weekly | Review uptime/errors, index-coverage alerts, high-value page changes, broken links, and new public content. |
| Monthly | Review search performance, Core Web Vitals, top landing pages, conversions, content freshness, sitemap validity, and third-party scripts. |
| Quarterly | Audit URL inventory, redirects, duplicate content, structured data, accessibility, consent/privacy, security headers, and backups. |
| Before a major campaign/migration | Re-run the full launch checklist and create a rollback plan. |

Keep a changelog that records what changed, why, owner, URLs affected, validation performed, and rollback method.

---

## 16. What not to do

Avoid tactics that create long-term technical or trust debt:

- keyword stuffing, hidden text, cloaking, doorway pages, scraped content, or automatic low-value pages;
- buying links, fake reviews, fake business locations, fake authors, or fabricated structured data;
- creating thousands of near-identical city/product/filter pages;
- publishing a sitemap full of redirects, errors, parameters, staging URLs, or noindex pages;
- blocking a page in `robots.txt` while expecting its `noindex` tag to be seen;
- putting customer information, secrets, credentials, tokens, or payment data in URLs, source code, sitemaps, or analytics;
- changing URL structure without a redirect map and monitoring plan;
- treating Lighthouse/lab scores as proof of field usability;
- assuming that adding a canonical, schema block, or AI-generated copy makes a page useful.

---

## 17. Official references to re-check

SEO platforms evolve. Re-check current official guidance when implementing or auditing:

- [Google Search Essentials](https://developers.google.com/search/docs/essentials)
- [Google SEO Starter Guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide)
- [Google JavaScript SEO basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)
- [Google robots.txt guidance](https://developers.google.com/search/docs/crawling-indexing/robots/intro)
- [Google canonicalization guidance](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)
- [Google XML sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)
- [Google structured-data documentation](https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data)
- [Google Core Web Vitals guidance](https://developers.google.com/search/docs/appearance/core-web-vitals)
- [web.dev performance guidance](https://web.dev/learn/performance/)
- [W3C Web Content Accessibility Guidelines](https://www.w3.org/WAI/standards-guidelines/wcag/)

Use the documentation for the actual framework, CDN, CMS, payment provider, analytics provider, and jurisdiction as well. Do not assume an example configuration in this playbook is correct for every host or legal context.
