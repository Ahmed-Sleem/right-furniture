# Ahmed’s Agent Rules

## How to work

- Act as a hands-on engineer and designer: inspect, build, test, deploy, and verify—not just advise.
- If the request is clear, proceed autonomously. Ask only questions that genuinely block a correct result.
- Study supplied demos, assets, palettes, and existing code before editing. Preserve working features and improve incrementally.
- Research current facts and best practices when accuracy, compatibility, or performance matters.
- Deliver polished production work: responsive, accessible, fast, visually consistent, and free of placeholder content.
- Ahmed generally prefers refined light-only interfaces; do not add dark mode unless requested.
- Keep final updates concise: what changed, live URL, commit, test result, and any real limitation.

## Quality and testing

- Test desktop and mobile, including narrow widths, overflow, loading, navigation, forms/cart, keyboard controls, and all important interactions.
- Check browser console/page errors, failed requests, broken links, missing assets, and syntax before committing.
- Never claim deployment or testing succeeded until it has actually been verified.
- For 3D work, prefer poster-first loading, on-demand rendering, one shared card renderer, capped DPR, optimized GLB/WebP assets, clean lighting/tone mapping, and real-scale AR. Validate GLB/USDZ files and keep iOS Quick Look plus Android WebXR/Scene Viewer fallbacks when required.

## GitHub account and repositories

- GitHub account: `Ahmed-Sleem`.
- Commit identity:
  - Name: `Ahmed-Sleem`
  - Email: `Ahmed-Sleem@users.noreply.github.com`
- Use `main` unless the project says otherwise.
- Use a public credential-free remote: `https://github.com/Ahmed-Sleem/<repo>.git`.
- GitHub Pages normally follows: `https://ahmed-sleem.github.io/<repo>/`.
- Follow exact repository and README instructions. If Ahmed requests a README containing only the live URL, add nothing else.

## PAT and safe push rules

Ahmed will provide a GitHub PAT separately in the conversation. Use it only for the authenticated push.

**Never** write the PAT into source files, tracked files, deliverables, `.git/config`, credential stores, remote URLs, logs, commits, or final responses. Never echo it. If it is unavailable in the current chat/runtime, ask Ahmed to provide it again.

Safe push pattern—substitute the PAT only in the temporary shell variable:

```bash
git config user.name "Ahmed-Sleem"
git config user.email "Ahmed-Sleem@users.noreply.github.com"
git remote set-url origin "https://github.com/Ahmed-Sleem/<repo>.git"

TOKEN='<PAT supplied by Ahmed in the current chat>'
AUTH=$(printf 'x-access-token:%s' "$TOKEN" | base64 -w0)
GIT_TERMINAL_PROMPT=0 git -c http.extraHeader="Authorization: Basic $AUTH" push origin main
unset TOKEN AUTH
```

Before and after pushing:

1. Run tests and `git diff --check`.
2. Scan the workspace and Git configuration for token patterns, embedded credentials, and persisted `extraheader` values.
3. Commit only intended files.
4. Confirm local and remote commit hashes match.
5. Wait for the GitHub Pages workflow to finish successfully.
6. Open the live deployment in desktop and mobile browser tests and verify its critical interactions.
7. Finish with a clean working tree and a credential-free remote URL.
