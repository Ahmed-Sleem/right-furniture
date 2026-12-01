# Right Furniture — Web Design Documentation

Extracted from the live site on 2026-11-28. Platform: **Shopify (Dawn theme, t/3)**, locale `en-EG`, currency **EGP (LE)**.
Raw sources: `01_html/index.html` (inline `<style>` theme settings), `02_css/base.css` + 45 other CSS files, `05_fonts/` (Trirong).
Machine-readable tokens: `design-tokens.json` + `design-tokens.css` (single source of truth — change there, not in components).

## Brand

- **Store name:** Right Furniture
- **Tagline (meta description):** "Simplifying Complexity through, right, simple & smooth furniture for Minimalist Homes."
- **Hero headline (homepage):** "MINIMALIST DESIGNS WITH **RELIABLE QUALITY**"
- **Logo:** `RF_LOGO_trnsprt2_75665338-b304-40fa-bc75-1c15ad5f4926.png` — see `04_images/site/`
- **Vendor on all products:** Right Furniture

## Typography

- **Family (body + heading):** Trirong, serif
- **Body weight:** 700 (bold), scale 1.0
- **Heading weight:** 400, scale 1.0
- **Files (6):** Trirong 400 normal, 700 normal, 700 italic — each in woff2 + woff. See `05_fonts/`.
- **Type scale (from base.css):** h1 3rem→4rem, h2 2rem→2.4rem, h3 1.7rem→1.8rem (desktop), body 1.5rem, letter-spacing .06rem.

## Color schemes (5, from theme settings)

| Scheme | Background | Foreground | Button | Button text | Link |
|--------|------------|------------|--------|-------------|------|
| color-scheme-1 | `239,236,236` (#EFECEC) | `37,37,37` (#252525) | `44,51,47` (#2C332F) | `255,255,255` (#FFFFFF) | `80,86,85` (#505655) |
| color-scheme-2 | `255,255,255` (#FFFFFF) | `37,37,37` (#252525) | `37,37,37` (#252525) | `255,255,255` (#FFFFFF) | `37,37,37` (#252525) |
| color-scheme-3 | `113,106,86` (#716A56) | `239,236,236` (#EFECEC) | `239,236,236` (#EFECEC) | `113,106,86` (#716A56) | `239,236,236` (#EFECEC) |
| color-scheme-4 | `0,0,0` (#000000) | `239,236,236` (#EFECEC) | `239,236,236` (#EFECEC) | `44,51,47` (#2C332F) | `239,236,236` (#EFECEC) |
| color-scheme-5 | `63,81,71` (#3F5147) | `239,236,236` (#EFECEC) | `239,236,236` (#EFECEC) | `63,81,71` (#3F5147) | `239,236,236` (#EFECEC) |

- **Scheme 1 (default/light):** bg #EFECEC, fg #252525, button #2C332F.
- **Scheme 2:** white bg #FFFFFF.
- **Scheme 3:** olive bg #716A56, light fg.
- **Scheme 4 (footer):** black bg #000000.
- **Scheme 5:** deep green bg #3F5147.
- **Reviews (Judge.me):** primary #108474 (teal-green), star #108474.
- **Light-only interface** (no dark mode) — matches Ahmed's preference in github_repos_rules.md.

## Layout & spacing tokens

- **Page width:** 120rem (max 1200px), margin 0rem
- **Section spacing:** desktop 0px, mobile 0px (sections control their own padding)
- **Grid gaps:** desktop 20px×20px, mobile 10px×10px
- **Radii:** buttons 6px, inputs 6px, cards 0.6rem, media 6px, badges 0.6rem
- **Variant pills radius:** 40px

## Navigation (header menu)

- `/collections/all`
- `/collections/next-day-delivery`
- `/collections/right-beds`
- `/collections/right-bedsides`
- `/collections/right-chairs`
- `/collections/right-couches`
- `/collections/right-dressers`
- `/collections/right-tables`
- `/collections/right-wardrobes`

Header order on site: RIGHT BEDS, RIGHT BEDSIDES, RIGHT CHAIRS, RIGHT SOFAS (right-couches), RIGHT WARDROBES, RIGHT DRESSERS, plus RIGHT DINING SETS (right-tables) and NEXT-DAY DELIVERY in footer/collection cards.

## Homepage structure (sections in order)

- `shopify-section-sections--16110433402950__footer`
- `shopify-section-sections--16110433402950__newsletter`
- `shopify-section-sections--16110433435718__announcement-bar`
- `shopify-section-sections--16110433435718__header`
- `shopify-section-template--16110432944198__17202207608b0b697e`
- `shopify-section-template--16110432944198__1729947051e72faced`
- `shopify-section-template--16110432944198__collage-0`
- `shopify-section-template--16110432944198__collage_RHMwhK`
- `shopify-section-template--16110432944198__featured-collection`
- `shopify-section-template--16110432944198__rich_text`

In page order: announcement bar → header → collage (category cards: CHAIRS, SOFAS, BEDS, DINING SETS, WARDROBES, DRESSERS) → featured collection (product grid) → rich text → newsletter → footer (color-scheme-4 black).

## Page types

| Type | URL pattern | Count | Notes |
|------|-------------|-------|-------|
| Home | `/` | 1 | Collage + featured products |
| Product | `/products/{handle}` | 35 | Gallery, variant picker, price, Judge.me reviews, description |
| Collection | `/collections/{handle}` | 9 (+ all) | Facets/filters, product grid |
| Page | `/pages/{handle}` | 2 | contact, about-us |
| Blog | `/blogs/news` | 1 index | No articles in sitemap (empty) |
| Policy | `/policies/{handle}` | 3 | privacy, terms, refund (shipping 404) |
| Utility | `/search`, `/cart`, `/collections/all` | 3 | Shopify dynamic — static HTML only |

## Components (CSS/JS inventory)

- **CSS (46 files):** base + component-* (card, cart, facets, slideshow, search, etc.) + section-* + template-collection. Full list in `design-tokens.json`.
- **JS (29 files):** global, product-form/info, media-gallery, facets, cart, predictive-search, etc. Full list in `design-tokens.json`.
- **Apps:** Judge.me reviews (`shopify_v2.css`, `loader.js`), Shopify Shop Pay / portable wallets, perf-kit.

## Responsive / accessibility notes (from base.css)

- Breakpoints: 750px (tablet), 990px (desktop). `small-hide` <750px, `medium-hide` 750–989px, `large-up-hide` ≥990px.
- Focus: `--focused-base-outline: .2rem solid rgba(foreground,.5)` with offset .3rem.
- Motion: durations .1s–.5s+, `prefers-reduced-motion` respected (`.motion-reduce`).
- Skip link: `.skip-to-content-link` → `#MainContent`.
