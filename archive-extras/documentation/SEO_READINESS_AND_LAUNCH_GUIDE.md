# RIGHT FURNITURE — SEO Readiness and Production Launch Guide

**Status:** Staging-safe implementation guide.
**Checked:** 2026-11-29.
**Applies to:** the static `runtime/` storefront and its future owner-controlled production domain.

## 1. Purpose and current SEO posture

This guide turns general SEO guidance into a practical operating plan for RIGHT FURNITURE. It is intentionally split into two states:

1. **Temporary Cloudflare Pages staging:** the `*.pages.dev` address is not the intended public search identity. It must remain non-indexable while content, legal details, domain choice, and operations are still being reviewed.
2. **Production after the custom domain is attached:** only then should the site publish canonical URLs, an XML sitemap, share metadata, and an indexable robots policy.

The current site therefore uses:

- a unique `<title>` and concise meta description that match the approved public claims;
- semantic headings, readable DOM text, descriptive image alternatives, and ordinary internal links;
- page-level staging directives on `index.html` and the checkout bridge: `<meta name="robots" content="noindex,nofollow,noarchive">`;
- `runtime/robots.txt` that **allows crawling** so compliant crawlers can read the page-level `noindex` directive; and
- **no** production canonical URL, sitemap, Open Graph URL, organization schema, Product schema, or production hostname claim.

Do not add a made-up domain name, a `pages.dev` canonical, or a production sitemap before the owner has acquired and attached the production domain.

> Important: `robots.txt` manages crawling; it is not a reliable indexing block. Google specifically recommends `noindex` or access control for pages that should stay out of Search. For a genuinely private staging review, use Cloudflare Access as well as `noindex`.

## 2. Owner-approved public facts and content guardrails

Only these product-policy facts are currently approved for public use:

- fixed shipping fee: **EGP 1,000**;
- customers may inspect an item before accepting shipment;
- no change-of-mind or free-reason return;
- when there is damage or another issue: **14 days** for repair, replacement, or refund;
- **3-year warranty**;
- premium solid natural wood; and
- Do not advertise tool-free/self-assembly as a universal feature; that wording belongs only in the specific bed description.

The public support channel approved for these notices is **+20 1222290290**. Do not publish an email address unless the owner approves it.

Do not invent or infer delivery windows, service areas, return exceptions, warranty exclusions, eligibility rules, payment timing, cancellation rules, business-registration details, legal venue, privacy retention/deletion periods, third-party recipients, reviews, stock/availability, discounts, or delivery-service commitments. The public policy hub deliberately says when an operating/legal detail has not yet been confirmed.

## 3. Rules that matter most

### 3.1 Make important content findable and useful

- Write for furniture shoppers, not for keyword repetition. Each indexable page needs a clear primary purpose and useful, original, visible content.
- Use a unique, descriptive `<title>` and a human-readable meta description for each indexable page. A title is a strong search-result signal; a description can be used as a snippet but is not guaranteed to be shown.
- Keep essential text in the HTML DOM, not only in images, canvas, CSS `content`, or an interaction that a crawler may not execute.
- Use one meaningful `<h1>` for the page topic and a logical heading hierarchy beneath it.
- Use real `<a href>` links for important navigation. A click handler alone is not a dependable discovery mechanism.
- Give informative product/room images accurate `alt` text. Decorative images should use empty `alt`; do not cram keywords into alternatives.
- Build only pages that have unique, reviewed value. Do not make thin filter, variant, search-result, or duplicate pages simply to increase URL count.

### 3.2 Keep URL, canonical, redirect, and sitemap signals consistent

After a domain is chosen, choose one HTTPS public host (for example, either `www.example.com` or `example.com`) and use it everywhere:

- 301/308 redirect all alternate host/protocol forms to that host;
- use the final absolute HTTPS URL in internal links where a full URL is needed;
- place one self-referencing, absolute `rel="canonical"` tag on every indexable HTML page;
- list only that same canonical URL in the XML sitemap; and
- do not use URL fragments (`#something`) as canonicals.

A canonical tag is a preference signal, not a substitute for redirects or consistent internal linking. Never point a canonical at a noindexed page, redirect, staging host, or different page by mistake.

### 3.3 Control crawling and indexing deliberately

- **Staging now:** keep the page-level `noindex,nofollow,noarchive`; do not list the `pages.dev` host in a sitemap; keep a Cloudflare Access policy on a private review deployment when possible.
- **Production later:** remove the staging robots meta tag, revise `robots.txt` to allow public pages, add a sitemap reference, and test the final production HTML before requesting indexing.
- Do not block a page in `robots.txt` if Google needs to crawl it to see a `noindex` tag. If a page must be private, require authentication instead.
- Keep admin, internal search, checkout/receipt, and other non-public utility URLs out of the production sitemap. Add `noindex` where appropriate once those routes exist.
- An XML sitemap is a discovery hint, not a guarantee of ranking. It must contain only absolute canonical URLs returning HTTP 200. Use accurate `lastmod` dates only; do not invent `priority` or change-frequency values.

### 3.4 Performance, mobile, and accessibility are SEO foundations

Search does not replace relevance with speed, but slow or unstable pages harm people and can lose competitive page-experience value.

Measure real production pages rather than guessing. The Core Web Vitals “good” thresholds at the 75th percentile are:

| Metric | Good threshold | Practical focus |
|---|---:|---|
| Largest Contentful Paint (LCP) | ≤ 2.5 s | Fast server response; prioritize the true above-the-fold image; avoid unnecessary render-blocking work. |
| Interaction to Next Paint (INP) | < 200 ms | Keep interaction handlers small; defer noncritical JavaScript; avoid long main-thread tasks. |
| Cumulative Layout Shift (CLS) | < 0.1 | Reserve image/media dimensions; avoid late layout inserts and font/layout jumps. |

For this storefront, retain intrinsic image width/height information, responsive image derivatives, and image `loading`/priority choices. Before expanding features, check the actual LCP element and JavaScript cost with PageSpeed Insights and production field data. Do not add a third-party tracking, chat, review, popup, or widget script without measuring its effect and documenting its privacy basis.

### 3.5 Structured data and social metadata: earn the right to add them

Do **not** add structured data merely because a type exists.

- Use JSON-LD only for data visibly present on the matching page and kept accurate by the publishing process.
- Do not publish `Product` price, availability, rating, review, shipping, return, organization-address, or merchant-return structured data unless the matching public information is complete, factual, and maintained.
- Do not mark up fake reviews, generic marketing copy, or data that lives only in JavaScript state.
- After the production domain is active, use the Rich Results Test for any Product/Organization/Breadcrumb markup.
- After the production host is final, add consistent Open Graph/Twitter metadata with the correct production URL and a properly licensed, stable share image. Do not use staging URLs in social metadata.

### 3.6 Content and local/discovery work after launch

- Keep product names, materials, dimensions, images, and policy claims accurate. Update the source page, canonical metadata, sitemap `lastmod`, and internal links together when a meaningful page changes.
- Publish useful, owner-reviewed pages only when the business can stand behind them: product-detail pages, material/care guidance, custom-furniture explanation, and FAQ content are higher value than generic keyword articles.
- If a local business profile is created later, use the same approved name, phone number, domain, and verified physical/business facts. Do not publish an unconfirmed address or opening hours.
- Seek legitimate editorial mentions through useful content, suppliers, design publications, and customer relationships. Never buy links, use doorway pages, scrape content, or generate mass thin pages.

## 4. Production-domain launch checklist

Complete this only after the owner has bought a domain and approved public operating/legal information.

### Before changing the site

- [ ] Record the final HTTPS host and the `www`/apex decision.
- [ ] Confirm that the public policy, legal identity, contact, privacy/retention, delivery, warranty, return, and payment text is owner-reviewed and operationally supportable.
- [ ] Decide which product/category/about/help pages genuinely exist and should be indexable.
- [ ] Define redirects from any old public URLs to the closest relevant new page. Do not send every old URL to the home page.
- [ ] Verify that the domain is attached and HTTPS is active on Cloudflare Pages.

### Change the repository in one reviewable release

- [ ] Remove the staging `<meta name="robots" content="noindex,nofollow,noarchive">` from every intended indexable public page. Keep `dashboard.html` noindexed.
- [ ] Update `runtime/robots.txt`: allow crawling of indexable public content and add `Sitemap: https://FINAL-HOST/sitemap.xml`.
- [ ] Add a root `runtime/sitemap.xml` containing only absolute canonical production URLs with accurate `lastmod` values. Update the static-runtime verifier and layout test deliberately when adding the file.
- [ ] Add one absolute self-canonical tag to every indexable page, all using `https://FINAL-HOST/...`.
- [ ] Add production Open Graph/Twitter URL/image tags only after their assets and host are final.
- [ ] Add truthful JSON-LD only if a reviewed content-maintenance process keeps it accurate.
- [ ] Run the project verifier, link/fragment checks, production-host header checks, and a crawl before publishing.

### Validate after the production deploy

- [ ] Inspect the raw HTML and rendered HTML for the home page and every top page. Confirm title, description, one canonical, expected robots directive, visible primary text, and no staging hostname.
- [ ] Check redirects in one hop for `http`/`https`, `www`/apex, trailing-slash behavior, and known legacy URLs.
- [ ] Confirm the sitemap returns 200, parses as UTF-8 XML, and every listed URL returns 200, is indexable, and self-canonicalizes.
- [ ] Create/verify the Search Console property for the final domain; submit the sitemap; use URL Inspection on the home page and one product page.
- [ ] Check Bing Webmaster Tools after the Google checks.
- [ ] Run PageSpeed Insights on the home page and the main product-detail template; record LCP, INP, CLS, blocking resources, and the actual LCP element.
- [ ] Recheck mobile keyboard use, visible focus, headings, image alternatives, forms, and policy links. SEO and accessibility both depend on usable content.
- [ ] Review Search Console Pages, Core Web Vitals, Security Issues, and Manual Actions reports weekly during launch, then monthly.

## 5. RIGHT FURNITURE prioritized backlog

| Priority | Work | Why it comes before later SEO work | Gate |
|---|---|---|---|
| P0 | Secure the staging project with Cloudflare Access and retain staging `noindex`. | A `pages.dev` URL must not become the accidental search identity. | Cloudflare account / Pages project. |
| P0 | Acquire and attach the owner-controlled production domain. | Canonical, sitemap, social URLs, and Search Console must use the final identity. | Domain decision and DNS ownership. |
| P0 | Finalize public privacy/legal/operating text. | Search visibility must not outrun the business’s ability to support the claims. | Owner review and P0b evidence. |
| P1 | Create separately addressable, reviewed category/product URLs if those pages will be public and indexable. | A single JavaScript overlay cannot become a durable product-page SEO strategy. | Runtime/publishing redesign and source-of-truth catalog process. |
| P1 | Launch canonicals, redirects, XML sitemap, Search Console, and performance monitoring. | These are the core discovery/measurement controls for the final host. | Production domain connected. |
| P2 | Add carefully maintained schema and share cards. | Markup must follow stable page content and URLs. | P1 pages and content process. |
| P2 | Publish original help/content pages that answer real buyer questions. | Useful information builds relevance and conversion; thin content does not. | Owner-reviewed facts and support process. |

## 6. Research ledger

The sources below were checked on 2026-11-29. Recheck them on the production-domain implementation day because search and hosting behavior can change.

| Source | Practical conclusion used here |
|---|---|
| [Google SEO Starter Guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide) | Build people-first, crawlable, descriptive content; use accurate titles, alternatives, and links. |
| [Google SEO guide for developers](https://developers.google.com/search/docs/fundamentals/get-started-developers) | Important text should be in the DOM; use semantic HTML and crawlable anchors; check rendered pages. |
| [Google canonicalization guidance](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls) | Use absolute self-canonicals and consistent redirects/internal links/sitemap URLs; do not canonicalize fragments. |
| [Google robots.txt guidance](https://developers.google.com/search/docs/crawling-indexing/robots/intro) | `robots.txt` is not an indexing block; use `noindex` or authentication for staging/private content. |
| [Google sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) | List absolute canonical indexable URLs, use UTF-8, and submit the final sitemap in Search Console. |
| [Google Core Web Vitals](https://developers.google.com/search/docs/appearance/core-web-vitals) | Measure real user experience; current good thresholds are LCP ≤2.5 s, INP <200 ms, and CLS <0.1. |
| [Cloudflare Pages Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/) | Connect the GitHub repository and choose an explicit production branch/build output for Pages. |
| [Cloudflare Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) | Attach the domain in Pages before creating DNS; apex and subdomain setup differ. |
