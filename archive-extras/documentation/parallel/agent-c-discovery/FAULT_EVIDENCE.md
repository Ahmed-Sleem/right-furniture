> Leader correction (2026-11-29): this is preserved worker evidence/draft, not the final acceptance or current publication state. Actual published C head `029fd02cadf34ea680100690deb643e898dc3d38` was subsequently retrieved and corrected on the leader. Read [leader acceptance](../leader-integration/AGENT_C_ACCEPTANCE.md) for defects, final tests/faults/two reviews and limits. C remains hidden/unmounted. Historical dates and original worker results below are not the leader review date/proof; wiring proposals require separate leader review and runtime gates.

# Agent C deliberate-fault evidence

Date: 2026-12-17. Each case below used an exact production-source mutation, required the intended test block to report `ERR_ASSERTION` (not an import/compile-only or unrelated failure), restored the original bytes, verified the full SHA-256, and reran the same test file green. No pipeline masked a test exit status. The storage/network/global-mount cases are **structural source-boundary checks**, not behavioral proof.

The first harness invocation exposed a category-test isolation issue and an append-only harness bug. The category fixture was isolated from collection-basis validation and the four affected cases were rerun correctly. No production guard was weakened to make a fault pass. The complete 30-case set was then rerun against the final source, including the seven later null/sparse-input guards and separate shared-room rendering and every-member-validation faults.

Restored source hashes are the final bytes used for the corresponding restoration check:

| # | Fault / guarded behavior | Behavioral test file | Restored source SHA-256 |
| --- | --- | --- | --- |
| 1 | Stable code-unit ID tie-break | `test/parallel-agent-c-recommendations.test.ts` | `d9c232c9cabfabd61f573e43c1615b2aff635dfe844bf547c7a837cf6679963c` (`recommendations.ts`) |
| 2 | Arabic tag normalization | `test/parallel-agent-c-recommendations.test.ts` | `7e4973958a6206fff5e4e19209ecb35772ce46e7709c533849f36ab1d2c0dc76` (`validation.ts`) |
| 3 | Session dispose guard | `test/parallel-agent-c-recommendations.test.ts` | `d9c232c9cabfabd61f573e43c1615b2aff635dfe844bf547c7a837cf6679963c` (`recommendations.ts`) |
| 4 | Duplicate product rejection | `test/parallel-agent-c-recommendations.test.ts` | `7e4973958a6206fff5e4e19209ecb35772ce46e7709c533849f36ab1d2c0dc76` (`validation.ts`) |
| 5 | Unsupported rationale rejection | `test/parallel-agent-c-recommendations.test.ts` | `7e4973958a6206fff5e4e19209ecb35772ce46e7709c533849f36ab1d2c0dc76` (`validation.ts`) |
| 6 | Unavailable member action guard | `test/parallel-agent-c-collections.test.ts` | `05ae9e7391777086ac6afc6411f064ddfda20b6ae1af802880d2b33f59171ac0` (`collection-shared.ts`) |
| 7 | Same-origin link rejection | `test/parallel-agent-c-collections.test.ts` | `4301703a744b78b23dc2aa837356b909bd53e9e2e8cd5a54485fcf15a7572ed3` (`view-utils.ts`) |
| 8 | Text-as-HTML prevention | `test/parallel-agent-c-collections.test.ts` | `05ae9e7391777086ac6afc6411f064ddfda20b6ae1af802880d2b33f59171ac0` (`collection-shared.ts`) |
| 9 | Escape focus return | `test/parallel-agent-c-collections.test.ts` | `8ee71c8223d7c15d050149bad51f5dcdc5323acfae523c980c733dd3d9652809` (`collections-menu.ts`) |
| 10 | Arabic RTL direction | `test/parallel-agent-c-recommendations.test.ts` | `4301703a744b78b23dc2aa837356b909bd53e9e2e8cd5a54485fcf15a7572ed3` (`view-utils.ts`) |
| 11 | Stale update after dispose | `test/parallel-agent-c-recommendations.test.ts` | `98394d0c0fcd1ccc25a9dd48ae1c00e64f1b9fa642d1f5745fc5629711591777` (`recommendation-view.ts`) |
| 12 | Forged availability rejection | `test/parallel-agent-c-recommendations.test.ts` | `98394d0c0fcd1ccc25a9dd48ae1c00e64f1b9fa642d1f5745fc5629711591777` (`recommendation-view.ts`) |
| 13 | Atomic language validation | `test/parallel-agent-c-recommendations.test.ts` | `98394d0c0fcd1ccc25a9dd48ae1c00e64f1b9fa642d1f5745fc5629711591777` (`recommendation-view.ts`) |
| 14 | Category identity consistency | `test/parallel-agent-c-collections.test.ts` | `7e4973958a6206fff5e4e19209ecb35772ce46e7709c533849f36ab1d2c0dc76` (`validation.ts`) |
| 15 | Shared-room rationale rendering | `test/parallel-agent-c-collections.test.ts` | `05ae9e7391777086ac6afc6411f064ddfda20b6ae1af802880d2b33f59171ac0` (`collection-shared.ts`) |
| 16 | Duplicate rationale rejection | `test/parallel-agent-c-collections.test.ts` | `7e4973958a6206fff5e4e19209ecb35772ce46e7709c533849f36ab1d2c0dc76` (`validation.ts`) |
| 17 | Malformed cart issue classification | `test/parallel-agent-c-recommendations.test.ts` | `7e4973958a6206fff5e4e19209ecb35772ce46e7709c533849f36ab1d2c0dc76` (`validation.ts`) |
| 18 | Connected callback source | `test/parallel-agent-c-collections.test.ts` | `d45fac10f933dac63d1472d6a097653a4b95fe53070d8291cd2c4e024bf65a54` (`collection-view.ts`) |
| 19 | Non-destructive menu update | `test/parallel-agent-c-collections.test.ts` | `8ee71c8223d7c15d050149bad51f5dcdc5323acfae523c980c733dd3d9652809` (`collections-menu.ts`) |
| 20 | Persistent-storage source boundary (structural) | `test/parallel-agent-c-boundaries.test.ts` | `d9c232c9cabfabd61f573e43c1615b2aff635dfe844bf547c7a837cf6679963c` (`recommendations.ts`) |
| 21 | Network source boundary (structural) | `test/parallel-agent-c-boundaries.test.ts` | `d9c232c9cabfabd61f573e43c1615b2aff635dfe844bf547c7a837cf6679963c` (`recommendations.ts`) |
| 22 | Global-mount source boundary (structural) | `test/parallel-agent-c-boundaries.test.ts` | `8ee71c8223d7c15d050149bad51f5dcdc5323acfae523c980c733dd3d9652809` (`collections-menu.ts`) |
| 23 | Runtime null recommendation limit | `test/parallel-agent-c-recommendations.test.ts` | `d9c232c9cabfabd61f573e43c1615b2aff635dfe844bf547c7a837cf6679963c` (`recommendations.ts`) |
| 24 | Runtime null recommendation language | `test/parallel-agent-c-recommendations.test.ts` | `98394d0c0fcd1ccc25a9dd48ae1c00e64f1b9fa642d1f5745fc5629711591777` (`recommendation-view.ts`) |
| 25 | Runtime null Collections-menu language | `test/parallel-agent-c-collections.test.ts` | `8ee71c8223d7c15d050149bad51f5dcdc5323acfae523c980c733dd3d9652809` (`collections-menu.ts`) |
| 26 | Runtime null collection-view language | `test/parallel-agent-c-collections.test.ts` | `d45fac10f933dac63d1472d6a097653a4b95fe53070d8291cd2c4e024bf65a54` (`collection-view.ts`) |
| 27 | Sparse snapshot arrays | `test/parallel-agent-c-recommendations.test.ts` | `7e4973958a6206fff5e4e19209ecb35772ce46e7709c533849f36ab1d2c0dc76` (`validation.ts`) |
| 28 | Sparse recommendation result arrays | `test/parallel-agent-c-recommendations.test.ts` | `98394d0c0fcd1ccc25a9dd48ae1c00e64f1b9fa642d1f5745fc5629711591777` (`recommendation-view.ts`) |
| 29 | Sparse collection arrays | `test/parallel-agent-c-collections.test.ts` | `7e4973958a6206fff5e4e19209ecb35772ce46e7709c533849f36ab1d2c0dc76` (`validation.ts`) |
| 30 | Shared-room every-member validation | `test/parallel-agent-c-collections.test.ts` | `7e4973958a6206fff5e4e19209ecb35772ce46e7709c533849f36ab1d2c0dc76` (`validation.ts`) |

All 30 final cases passed the intended-assertion → exact restore → green-rerun sequence. The temporary mutation logs and harness were kept outside Git; this document is the durable evidence summary.
