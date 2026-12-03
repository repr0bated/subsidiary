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
  - **Result:** `/etc/runit/sv/threetched/run` is absent. `/etc/sv/threetched-gateway/run` sets `PORT=844`. The CLI used `http://127.0.0.1:844/v1` at the time; requirements now fix only the origin. That is the port, not a working chat route. See the open blocker on task 11. Not 8084.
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
  - **Open blocker (requirements changed: the CLI must not construct the model route, threetched handles it internally, so the hard-coded `/v1/chat/completions` path is itself out of line and must be revisited):** The CLI posts an OpenAI chat-completions path. `crates/op-grpc-bridge/src/chat_router_runtime.rs` uses the same host (`DEFAULT_ENDPOINT` is `http://127.0.0.1:844`) and does not call `/v1/chat/completions`. Its calls are `/api/config*`, `/api/events`, `/health`, and `POST {endpoint}/a2a/{agent_alias}` with JSON-RPC `message/send` (line 1937). `chat_under_guard` (lines 1916–1931) refuses a provider or a non-empty model that differs from chat_router's current selection. The 405 is that unknown path, not a wrong port. No CLI rerun can pass until an endpoint is chosen: an OpenAI-compatible route on the gateway, the CLIs posting to `/a2a/<alias>` (still subject to that selection guard), or another path. Not chosen.
- [ ] 12. Same payload through `chat-sdk-cli`
  - **Result:** Not run. Task 11 did not exit 0 and stdout had no text chunks.

## Phase 5: JEV response validation (Requirement 6)

- [ ] 13. Add JEV judgment gate to dispatch
  - **Description:** After the CLI returns chunks and before the receipt is committed, call `judge_under_guard` with the response. Ask the three minimum questions (relevant, harmful, valid). If any fails its threshold, refuse the response and return an error. Record the judgment answers as a tracker event.
  - **Acceptance:** A harmful or irrelevant response is refused with an error. A valid response passes and returns `{ chunks }`. The JEV call has its own receipt.
  - **Verify:** Manual test with a known-harmful prompt (the response should be refused). Manual test with a valid prompt (the response should pass).
  - **Dependencies:** Tasks 3 and 5
  - **Files:** `crates/op-grpc-bridge/src/runtime_chat.rs` (dispatch arm), possibly a new `jev_gate.rs` module
  - **Scope:** L

## Phase 6: browser transport (Requirement 7)

- [ ] 14. Browser chat transport calls `chat_sdk.chat`
  - **Description:** In `ui/`, the chat transport sends `{ messages, model, provider }` (as set by the picker) to `chat_sdk.chat` through the door and feeds the returned `{ chunks }` to the `Chat`. It no longer calls `chat_response.submit_turn`.
  - **Acceptance:** No call to `submit_turn` or `generate_pending_turn` from the transport. Model and provider come from the picker selection unchanged. No HTTP client, polling, or schema copy added.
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
- [ ] Browser sends a message, `chat_sdk.chat` is called, JEV validates, response appears in UI
- [ ] A harmful prompt is refused by JEV before reaching the UI

## Out of scope for these tasks

Do not remove or change the behavior of `submit_turn` or `generate_pending_turn`. Do not edit `fuse_process.rs`. Do not seal or deploy.
