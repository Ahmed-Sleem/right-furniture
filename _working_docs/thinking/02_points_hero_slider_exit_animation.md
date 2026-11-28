# DELETE AFTER: the slider's outgoing visual has been verified to leave the viewport before replacement, tests pass, the change is published to main, and the new Pages workflow/live preview are confirmed.
# Hero slider transition checklist

- [x] Inspect existing hero slider, poster fallback, 3D model stage, auto-advance timer, and reduced-motion behavior before editing.
- [x] Make outgoing product model and poster fallback animate fully outside the viewport before content is replaced/hidden; title/button retains its existing coordinated reveal animation.
- [x] Bring the next item in from the opposite direction with a refined, consistent easing/duration; avoid flashes and partially visible premature removal.
- [x] Serialize/queue rapid user/auto transitions so a prior outgoing item is not removed mid-exit; preserve the existing interval, pause, and product-detail stage code paths.
- [x] Preserve initial load, 3D/model failure fallback, previous/next direction, mobile framing, and product detail stage behavior; the fallback exit respects reduced-motion preference and the 3D drag/inspection controls remain intact.
- [x] Add focused slider regression tests and central verifier integration; intentionally break guarded behavior, observe failure, restore and pass.
- [x] Run central checks, syntax, `git diff --check`, secret scan; inspect full diff and verify served preview.
- [x] Commit and push to `main` after validation per user instruction; commit `a57aef25309ef36894a6d184a34640c6dac5df35` was fetched and verified. The user supplied a PAT for this push, used transiently; never reuse or store it.
- [ ] Verify Pages workflow success and live slider source matches the pushed commit. No backend work.
