# P3 access and protected-shell runbook

## Scope and boundary

P3 is repository-local security code only. Its Fetch handlers are intentionally **unmounted** from the current public foundation Worker and `runtime/`; no listener, Cloudflare Access application, hostname, approved real email, secret, staff session, admin UI, or workflow exists.

The handler accepts only the expected HTTPS admin host, `Cf-Access-Jwt-Assertion`, verified rotating JWKS signature/`kid`, exact issuer/audience/time/subject, and a normalized approved email. It returns one shared `staff` capability and a CSRF bootstrap cookie. It never accepts a decoded assertion, Access cookie, browser-local sample state, password, or configurable role.

## Local synthetic check

```bash
npm ci --prefix archive-extras/backend
npm --prefix archive-extras/backend run verify
```

The P3 tests generate a local RS256 key pair and signed synthetic assertions in memory. They prove allowed identity, expired/not-yet-valid/wrong issuer/audience/signature/email/missing-claim denial, host/direct-origin denial, equal capability, simulated server-side offboarding, CSRF/origin/Fetch-Metadata/content-type denial, response headers, and log redaction. They make no network request and create no Access session.

## P0b deployment procedure — not yet authorized

Before mounting an admin host or allowing staff access:

1. Record the owner-controlled admin hostname, Cloudflare Access application policy, exact three approved emails, email-OTP policy, selected session duration of 30 days or less, issuer, AUD, JWKS endpoint, and direct-origin denial result outside this repository. Do not store email addresses, tokens, or secrets in Git.
2. Configure the server-side exact allow-list/configuration separately from the Access policy. Validate the real issuer/AUD/JWKS details against current Cloudflare documentation and deploy the unmounted shell only on the expected HTTPS admin host.
3. On the protected test host, use only approved synthetic/staging staff identities to prove bootstrap access, `Cache-Control: no-store`, security headers, CSRF cookie/header/origin/FETCH metadata behavior, and denial on public, development, and direct-origin hosts.
4. Rehearse offboarding: remove one person from both the Access allow-list and server configuration, revoke sessions where supported, then prove their existing assertion and a new OTP login are denied. Record the date/outcome.
5. Keep the public zero-record dashboard shell isolated or remove it according to the owner’s P0b decision. No real customer data, workflow action, database write, or public API route may be enabled by this procedure alone.
