# Tasks: `ai_sdk` and `chat_sdk`

Task list target for this spec. Not `tasks/todo.md`. Check a task only after its verification command has been run and the result recorded.

Definition of done for this spec is the brief's gate, not a workspace test run: `cargo check -p op-grpc-bridge -p op-plugins --lib` once, and the four CLI commands once. No Golden, no push.

## Phase 1: ai CLI

- [x] 1. `tools/ai-sdk-cli` source and package
  - **Description:** Add `package.json` (`ai`, `@ai-sdk/openai-compatible`, esbuild devDependency, `"type": "module"`, `npm run build` bundles `index.mjs` to `dist/index.mjs`). Implement `--schema`, stdin-or-one-argv request, empty `messages` → `[]`, otherwise `streamText` at `http://127.0.0.1:844/v1` with the given model string and no API key.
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
  - **Result:** `/etc/runit/sv/threetched/run` is absent. `/etc/sv/threetched-gateway/run` sets `PORT=844`. The CLI base is still `http://127.0.0.1:844/v1`. That is the port, not a working chat route. See the open blocker on task 11. Not 8084.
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
  - **Open blocker:** The CLI posts an OpenAI chat-completions path. `crates/op-grpc-bridge/src/chat_router_runtime.rs` uses the same host (`DEFAULT_ENDPOINT` is `http://127.0.0.1:844`) and does not call `/v1/chat/completions`. Its calls are `/api/config*`, `/api/events`, `/health`, and `POST {endpoint}/a2a/{agent_alias}` with JSON-RPC `message/send` (line 1937). `chat_under_guard` (lines 1916–1931) refuses a provider or a non-empty model that differs from chat_router's current selection. The 405 is that unknown path, not a wrong port. No CLI rerun can pass until an endpoint is chosen: an OpenAI-compatible route on the gateway, the CLIs posting to `/a2a/<alias>` (still subject to that selection guard), or another path. Not chosen.
- [ ] 12. Same payload through `chat-sdk-cli`
  - **Result:** Not run. Task 11 did not exit 0 and stdout had no text chunks.

## Out of scope for these tasks

Do not retarget `submit_turn`. Do not edit `fuse_process.rs`. Do not seal or deploy.
