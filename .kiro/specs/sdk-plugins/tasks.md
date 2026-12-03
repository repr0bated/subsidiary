# Tasks: `ai_sdk` and `chat_sdk`

Task list target for this spec. Not `tasks/todo.md`. Check a task only after its verification command has been run and the result recorded.

Definition of done for this spec is the brief's gate, not a workspace test run: `cargo check -p op-grpc-bridge -p op-plugins --lib` once, and the four CLI commands once. No Golden, no push.

## Phase 1: ai CLI

- [x] 1. `tools/ai-sdk-cli` source and package
  - **Description:** Add `package.json` (`ai`, `@ai-sdk/openai-compatible`, esbuild devDependency, `"type": "module"`, `npm run build` bundles `index.mjs` to `dist/index.mjs`). Implement `--schema`, stdin-or-one-argv request, empty `messages` → `[]`, otherwise `streamText` against the gateway origin `http://127.0.0.1:844` with the given model string (the CLI does not construct the model route; threetched handles it) and no API key.
  - **Acceptance:** Request schema matches design.md. No secret literals. `provider` does not change the URL.
  - **Verify:** `npm run build` exits 0. `node dist/index.mjs --schema` prints JSON. The empty-message pipe prints `[]` and exits 0.
  - **Dependencies:** None
  - **Files:** `tools/ai-sdk-cli/package.json`, `tools/ai-sdk-cli/index.mjs`
  - **Scope:** S

### Checkpoint: ai CLI
- [x] `--schema` and the empty stdin smoke have been run and exited 0

## Phase 2: ai plugin

- [x] 2. `ai_sdk` capture, dispatch, inventory
  - **Description:** `state_plugins/ai_sdk.rs` captures `--schema`, pins the script SHA-256, and dispatches `chat` through `run_command` with the request as the single argv JSON. `mod.rs` declares the module. `PluginReg` is submitted from this file.
  - **Acceptance:** Digest mismatch refuses before spawn. Stdout array becomes `{ chunks }`. Environment is cleared. Node path is the v22 binary.
  - **Verify:** Compiles as part of task 3. No `cargo test`.
  - **Dependencies:** Task 1
  - **Files:** `crates/op-plugins/src/state_plugins/ai_sdk.rs`, `crates/op-plugins/src/state_plugins/mod.rs`
  - **Scope:** M

- [x] 3. `runtime_chat` admits `ai_sdk.chat`
  - **Description:** `supports` returns true only for method `chat`. The dispatch arm loads the sealed example and calls `ai_sdk::dispatch` next to the threetched arm, with `authorize_nested`.
  - **Acceptance:** Any other `ai_sdk` method is unsupported. The arm does not read the picker.
  - **Verify:** `cargo check -p op-grpc-bridge -p op-plugins --lib` exits 0.
  - **Dependencies:** Task 2
  - **Files:** `crates/op-grpc-bridge/src/runtime_chat.rs`
  - **Scope:** S

### Checkpoint: ai plugin typechecks
- [x] `cargo check -p op-grpc-bridge -p op-plugins --lib` exited 0 after tasks 2 and 3 (same run as the brief gate, after task 5)

## Phase 3: chat CLI and plugin

- [x] 4. `tools/chat-sdk-cli` source and package
  - **Description:** Same stdin/argv/`--schema`/empty-message contract. Dependencies `chat`, `@chat-adapter/web`, `@chat-adapter/state-memory`. A non-empty request runs a `Chat` with the web adapter and memory state; the bot's model call uses the same gateway and model string.
  - **Acceptance:** `--schema` JSON matches the ai CLI schema. Empty stdin smoke prints `[]`.
  - **Verify:** `npm run build`, `--schema`, and the empty-message pipe, each exit 0.
  - **Dependencies:** None (pattern copied from task 1; no code dependency)
  - **Files:** `tools/chat-sdk-cli/package.json`, `tools/chat-sdk-cli/index.mjs`
  - **Scope:** M

- [x] 5. `chat_sdk` plugin and dispatch arm
  - **Description:** Copy the `ai_sdk` plugin shape for `chat_sdk` and `CHAT_SDK_CLI_BIN`. Add `supports` and the dispatch arm.
  - **Acceptance:** Same digest and `{ chunks }` rules. No shared mutable process with `ai_sdk`.
  - **Verify:** `cargo check -p op-grpc-bridge -p op-plugins --lib` exits 0.
  - **Dependencies:** Tasks 3 and 4
  - **Files:** `crates/op-plugins/src/state_plugins/chat_sdk.rs`, `mod.rs`, `runtime_chat.rs`
  - **Scope:** M

### Checkpoint: brief gate
- [x] Both `--schema` commands exited 0 (2026-12-03, Node v22.23.5, host)
- [x] Both empty-message pipes exited 0 and printed `[]`
- [x] `cargo check -p op-grpc-bridge -p op-plugins --lib` exited 0 once after both plugins (warnings only, pre-existing; 2026-12-03)
- [x] No Golden release, no `zcall --yes`, no secrets added

## Phase 4: message shape, subids, and a real gateway call

- [x] 6. Gateway port
  - **Result:** `/etc/runit/sv/threetched/run` is absent. `/etc/sv/threetched-gateway/run` sets `PORT=844` and starts `threetched gateway start` on `127.0.0.1:844`. That port is the gateway. Not 8084. The CLI must not append a route path.
- [x] 7. UI message input
  - **Result:** `schema.json` message items require `role`, `id`, and `parts`. No top-level `type` on a message. Both CLIs rebuilt; `--schema` matched the files (exit 0).
- [x] 8. OSCAL method subids
  - **Result:** `exp.service.ai-sdk.chat@v1` and `exp.service.chat-sdk.chat@v1` are on the chat `MethodDecl`.
- [x] 9. Library check after the subid change
  - **Result:** `cargo check -p op-plugins -p op-grpc-bridge --lib` exited 0 on 2026-12-03 (`Finished dev profile` in 1.25s, pre-existing warnings).
- [x] 10. Rebuild both CLIs
  - **Result:** `npm run build` exited 0 in both tool directories. `dist/` is gitignored.
- [x] 11. Real `ai-sdk-cli` message
  - **Result:** Exit 1. Stdout 0 bytes. Stderr ends with `An error occurred.` POST `http://127.0.0.1:844/v1/chat/completions` returned 405, `Allow: GET, HEAD`, with browser CSP headers. Model string sent: `glm-5.3-flash`.
  - **Superseded:** the 405 was `POST /v1/chat/completions`. The bridge's chat surface is `ws://127.0.0.1:844/ws/chat`, and the prompt frame is `{"type":"message","content":"<text>"}`. That `type` is the frame, not the SDK message. The frame is sent only after `prepare_native_generation` on the host-root-bound Lungs connection and `acknowledge` of the `Prepared` one-use admission. A bare Node dial is refused. The CLI does not open `/ws/chat`. Nested `start_generation` stays refused at `runtime.rs` 977–978.
- [ ] 12. Same payload through `chat-sdk-cli`
  - **Result:** Not run. Task 11 did not exit 0 and stdout had no text chunks.

## Phase 5: `jev` plugin (Requirement 6)

- [ ] 13. `jev.judge` D-Bus method and the TypeSafe script
  - **Description:** One plugin, `jev`, one method, `judge`. The pinned script is `tools/jev-cli/index.mjs`. It POSTs `{ model: "jev-latest", state, questions }` to `https://api.typesafe.ai/v1/systemone`. The key is the file `/etc/op-dbus/secrets/typesafe-api-key`, never an argument and never printed. Success stdout is `{ model, answers }`. A missing key or a non-200 exits non-zero with empty stdout. Dispatch maps that failure to `RuntimeError::before_effect`. Do not call `judge_under_guard`. Do not `call_nested` from `ai_sdk.chat` or `chat_sdk.chat`. After chunks exist, those arms call `jev::dispatch` in-process with the sealed jev example and apply the truth table. A missing key, a script failure, a content refusal, or an unsettled judgment is `RuntimeError::before_effect` on that same chat call, and the chunks are not returned. The key file is mode 0640 group `opdbus-secrets`. `jeremy` has a user ACL to read it. The secrets directory stays mode 0700 with a user execute ACL, so the process can open that path and cannot list the directory. Withhold the plugin from seal until Node is staged, same as the other CLIs.
  - **Acceptance:** `--schema` prints JSON and exits 0. A request with no key file exits non-zero, prints nothing on stdout, and does not print a key. `supports` admits only `judge`.
  - **Verify:** After deployment, not before. One `jev.judge` call with a known state returns `{ model, answers }`. A missing key file is `method_failed_before_effect`.
  - **Dependencies:** Tasks 3 and 5
  - **Files:** `crates/op-grpc-bridge/src/runtime_chat.rs` (dispatch arm), possibly a new `jev_gate.rs` module
  - **Scope:** L

## Phase 6: browser transport (Requirement 7)

- [ ] 14. Browser chat transport calls the mounted operation file
  - **Description:** In `ui/`, the chat transport writes `{ messages, model, provider }` to `operations/chat_sdk/chat/call` on the mounted 3tchedFS or threetchedFS and feeds the returned `{ chunks }` to the `Chat`. The model string is the one set once at the start of the chat. It does not call `chat_response.submit_turn` or `chat_router.SetSelection`.
  - **Acceptance:** No call to `submit_turn` or `generate_pending_turn` from the transport. No backend picker. No HTTP client, polling, or schema copy added.
  - **Verify:** `svelte-check` and `npm run build` in `ui/` exit 0; `rg submit_turn ui/` finds no transport use.
  - **Dependencies:** Tasks 5 and 13 (JEV gate must be in place for validated responses)
  - **Files:** the chat transport in `ui/`
  - **Scope:** M
- [ ] 15. Mark the old turn path deprecated
  - **Description:** Add a deprecation note on `chat_response.submit_turn` and `generate_pending_turn` in the backend docs or comments. Do not remove or change behavior.
  - **Acceptance:** Both methods still work, unchanged in behavior.
  - **Verify:** `cargo check -p op-grpc-bridge -p op-plugins --lib` exits 0 if code comments were touched.
  - **Dependencies:** Task 14
  - **Scope:** S

### Checkpoint: end to end
- [ ] The mounted `operations/chat_sdk/chat/call` file is the one call. It does not require an execution checkpoint. The tracker checks still run, and JEV runs in addition on that same call. A passing non-personal response is on the sled ledger. Personal chat is not vectorized. The response appears in the UI.
- [ ] A harmful prompt is refused by JEV on that same call, before it reaches the UI
- [ ] No nested command is started

## Out of scope for these tasks

Do not remove or change the behavior of `submit_turn` or `generate_pending_turn`. Do not edit `fuse_process.rs`. Do not `call_nested`. Do not seal or deploy.
