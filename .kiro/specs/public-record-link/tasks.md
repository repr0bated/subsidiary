# Tasks: Public record linked to the 3tched hash chain

- [x] 1. `web3/src/EtchedRecord.sol`: publish, record view, `leafHash`, `nodeHash`, `verifyLeaf`. _Requirements: 2.1-2.3_
- [ ] 2. Foundry tests `web3/test/EtchedRecord.t.sol` (shared vector, reverts, two fuzzed properties). Written and compiled with solc 0.8.28; `forge fmt && forge build && forge test -vv` not yet run (no Foundry where they were written). The same behaviour passed 104 checks in a local EVM against the TypeScript builder (2026-11-28). _Requirements: 2, 5.1_
- [x] 3. Split by protection floor, salts, tree, bundle, entry, reveal: in Rust, odbus-verified `crates/op-state-store/src/public_record.rs` (dev). `ui/src/lib/web3/disclosure.ts` keeps the public check (`verifyBundle`, `verifyReveal`), its tests on the shared vector. Tests ran on Node's own test runner with a small stand-in for vitest (2026-11-28); run `npm --prefix ui test` once to confirm under vitest. _Requirements: 1, 3.2, 5.2, 5.4_
- [x] 4. Time bubble, ledger point id, entry hash, check against each side: in Rust, `public_link.rs` (dev). `ui/src/lib/web3/link.ts` keeps `checkLink` against the chain and the event. The Rust tests are written and compile; not yet run. _Requirements: 4, 5.3_
- [x] 5. `op-public-record` CLI in odbus-verified (build, verify, reveal, link, check-link; same flags and exit codes the old `ui/scripts/record.ts` had, which is removed).
- [ ] 6. `web3/script/publish-record.sh`, `verify-record.sh`, `record-lib.sh`, `PublishRecord.s.sol`; e2e-local.sh runs them. Written; not yet run against anvil.
- [ ] 7. Take the entry and link into the hash chain. Blocked: needs a sealed write in 3tched (design.md "Needs from 3tched").
- [ ] 8. Read an entry back from the hash chain for verification. Blocked: needs a sealed read (same gap as receipt-anchoring task 6).
- [ ] 9. Owner decision: the security steering rule "only hashes go on-chain" versus shown fields.
