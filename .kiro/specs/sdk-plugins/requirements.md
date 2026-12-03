# Requirements: `ai_sdk` and `chat_sdk` binary-backed plugins

## Introduction

Two sealed plugins, `ai_sdk` and `chat_sdk`, each expose one method, `chat`. A call runs a pinned Node 22 CLI. The CLI reads one JSON request and prints `UIMessageChunk[]` as JSON. The model string is the one the caller already set. The gateway frame is sent on the prepared `/ws/chat` route. That preparation is the Lungs admission, not a tracker stage. JEV runs outside the tracker. Neither CLI nor plugin reads provider config or secrets.

This spec is the source of truth for the brief at `docs/briefs/sdk-plugins.md`. The spec lives in this product repo. The implementation lives in the `hackathon/kiroween` worktree of `odbus-verified` (`/srv/git/odbus-verified-wt/kiroween`).

## Capability map

One spec, two modules. They share the request shape, the gateway, and the Rust capture/dispatch shape. Either CLI can be smoked without the other.

| Module id | Responsibility | Depends on |
|---|---|---|
| `ai-sdk-cli` | `tools/ai-sdk-cli`: stdin or one argv JSON in, chunks out, via `@ai-sdk/openai-compatible` | — |
| `chat-sdk-cli` | `tools/chat-sdk-cli`: same contract, via `chat` + `@chat-adapter/web` + `@chat-adapter/state-memory` | — |
| `ai-sdk-plugin` | Sealed `ai_sdk` plugin and the `runtime_chat` arm that runs `ai-sdk-cli` | `ai-sdk-cli` |
| `chat-sdk-plugin` | Sealed `chat_sdk` plugin and the `runtime_chat` arm that runs `chat-sdk-cli` | `chat-sdk-cli` |

Build order: `ai-sdk-cli` → `ai-sdk-plugin`, and `chat-sdk-cli` → `chat-sdk-plugin`. The two columns do not depend on each other. Implement the ai column first so the Rust pattern exists once, then repeat it for chat.

## Glossary

- **Model string**: the `model` field on the request. It is opaque text the UI set once at the start of the chat. That set is one call and its receipt. Later messages in the chat carry the same string. This feature does not parse, map, or default it, and it does not call `chat_router.SetSelection`. Model and mode selection are out of scope.
- **Provider string**: the `provider` field. It is recorded on the request and is not used to choose a URL or a route.
- **Gateway**: the threetched (zeroclaw) binary. The installed service is runsv `threetched-gateway` (`/etc/sv/threetched-gateway/run`, `PORT=844`), running `threetched gateway start --config-dir /var/lib/zeroclaw --host 127.0.0.1 --port 844`. It listens on `127.0.0.1:844`. Nothing in this spec uses 8084. The chat surface the bridge uses is the WebSocket `ws://127.0.0.1:844/ws/chat`, not `POST /v1/chat/completions`. The prompt frame is `{"type":"message","content":"<text>"}`. That `type` is the frame kind. It is not a field on the SDK message. The frame is sent only after a one-use route is prepared. A bare connection does not pass that check.
- **Call surface**: one FUSE method on the identity's mounted 3tchedFS or threetchedFS (`operations/<plugin>/chat/call`). That file is the D-Bus method. It enters `Runtime::call` once. There is no second HTTP API.
- **Execution tracker**: records every method call. A message is not an execution-rights operation. `ai_sdk.chat` and `chat_sdk.chat` do not set `requires_checkpoint`. The chatbot does not have execution rights, and a message does not use them. Tool calls still require that checkpoint. JEV is outside the tracker.
- **Chunk**: one AI SDK `UIMessageChunk` object. The CLI prints a JSON array of them. The plugin method returns `{ chunks: <that array> }`.
- **Pinned script**: the bundled `dist/index.mjs` whose SHA-256 was sealed. Dispatch refuses to run a file with a different digest.

## Requirements

### Requirement 1: One chat method on each plugin

**User story:** As the container, I want one sealed `chat` method on `ai_sdk` and the same method on `chat_sdk`, so one FUSE call runs that CLI and no other command. The container is the identity. `ai_sdk` and `chat_sdk` are plugins, identified by those names. Neither is an identity. The call is the mounted 3tchedFS or threetchedFS operation file, which is the D-Bus method.

1. THE `ai_sdk` plugin SHALL expose exactly one method, `chat`.
2. THE `chat_sdk` plugin SHALL expose exactly one method, `chat`.
3. WHEN `chat` is called, THE input SHALL be a JSON object `{ messages, model, provider }`. There is one message item: `{ role, id, parts }`, with no top-level `type`. `type` is required on each part. `tools/ai-sdk-cli/schema.json` and `tools/chat-sdk-cli/schema.json` SHALL contain that same `messages.items` object. The FUSE request, the chat CLI webhook body, and JEV `messages` SHALL pass that array through unchanged. A rewritten message, including one built from extracted text, is a second shape and SHALL NOT be used. `model` and `provider` are strings. `model` is the string the UI sent. THE path SHALL NOT read or write `user_message`. There is no new Rust message type. JEV reads the same SDK JSON outside the tracker.
4. WHEN `chat` succeeds, THE result SHALL be `{ chunks }` where `chunks` is the JSON array the CLI printed.
5. THE plugins SHALL NOT expose a second method, a config method, or a method that reads `/etc/op-dbus/secrets`.

### Requirement 2: Stdin/stdout contract

**User story:** As an operator, I want the smoke command in the brief to be the contract, so the CLI is testable without the bridge.

1. WHEN the CLI is started with `--schema` and no request, THE CLI SHALL print a JSON schema for `chat` to stdout and exit 0.
2. WHEN the CLI receives a request, THE CLI SHALL read one JSON object and print a JSON array of chunks to stdout, then exit 0.
3. THE request MAY arrive on stdin, or as exactly one argv string. THE CLI SHALL refuse a request that is present both on stdin and as argv.
4. WHEN `messages` is empty, THE CLI SHALL print `[]` and exit 0 without calling the gateway.
5. WHEN `messages` is not empty, THE CLI SHALL turn those messages into prompt text and print chunks for the text it is given. THE CLI SHALL NOT POST `/v1/chat/completions` and SHALL NOT open `/ws/chat`. The admitted prompt frame is the tracker's.
6. IF the CLI cannot parse the request, or the gateway call fails, THEN THE CLI SHALL exit non-zero and SHALL NOT print a chunk array on stdout.
7. THE CLI SHALL NOT read environment variables for API keys, and SHALL NOT read or write `/etc/op-dbus/secrets`.

### Requirement 3: Sealed binary

**User story:** As the host, I want the script that runs to be the script that was sealed, so a later edit of the file cannot change what the plugin executes.

1. WHEN the schema is captured, THE plugin SHALL run `<node> <script> --schema`, parse that schema, and record the SHA-256 of the script file.
2. WHEN `chat` is dispatched, THE plugin SHALL recompute the script digest and SHALL refuse to spawn when it differs from the sealed digest.
3. THE script path SHALL come from `AI_SDK_CLI_BIN` or `CHAT_SDK_CLI_BIN` when set, otherwise from the repo-relative `tools/ai-sdk-cli/dist/index.mjs` or `tools/chat-sdk-cli/dist/index.mjs`.
4. THE interpreter SHALL be `/usr/local/lib/node-v22.23.5/bin/node`.
5. THE plugin SHALL register with `inventory::submit!` of `PluginReg`, and SHALL be dispatched from `runtime_chat` only when `supports` admits `chat`.

### Requirement 4: Model string flow

**User story:** As a user, I want the string I set at the start of the chat to be the string the gateway receives, with no backend picker.

1. THE UI SHALL set the model string once at the start of the chat. THAT call SHALL return a receipt. Later messages in the same chat SHALL carry that same string.
2. THE backend SHALL NOT run a picker and SHALL NOT call `chat_router.SetSelection` for this feature. Model and mode selection are out of scope. The gateway's configured starting value is what replaces a backend picker.
3. THE model string SHALL be carried on the request unchanged. THE CLI SHALL NOT open provider config, a picker, or Cozo, and SHALL NOT choose a gateway path.
4. THE gateway chat frame is `{"type":"message","content":"<prompt text>"}` on `/ws/chat` (`chat_router_generation.rs` `ws_url` sets that path; the send is lines 434–439). Before that send, the bridge registers a one-use admission, the gateway's Lungs connection must call `prepare_native_generation` while already host-root-bound to the forwarded SID1, `acknowledge` accepts only the `Prepared` state, and `before_prompt.check` runs. `commit_native_generation` then consumes the turn and rechecks the pidfd-backed Lungs identity. A Node process that only dials `/ws/chat` has none of that, so it is refused. THE CLI SHALL NOT open that socket.

### Requirement 5: No secrets and no live release

1. THE implementation SHALL NOT contain an API key, bearer token, or path under `/etc/op-dbus/secrets`.
2. THE implementation SHALL NOT change grants, call `zcall --yes`, or build a Golden release.
3. THE implementation SHALL NOT change `fuse_process::run_command` or the FUSE layer.
4. Completion of this spec SHALL be a passing `cargo check -p op-grpc-bridge -p op-plugins --lib` plus the four CLI checks in the brief. A missing live gateway is not a failure of the empty-message smoke test.

### Requirement 6: A message is not an execution

**User story:** As the chatbot, I do not have execution rights. A message is not a tool execution. Hidden tools and hallucinations are a JEV check outside the tracker. There is no state mutation for the tracker to vectorize.

1. `ai_sdk.chat` and `chat_sdk.chat` SHALL NOT require an execution checkpoint. `is_checkpointed_chat_entry` stays false and `requires_checkpoint` stays false. A message SHALL NOT use execution rights. Tool calls still require the checkpoint. A tool named only in `chunks` SHALL NOT be admitted as an execution.
2. THE mounted method still enters `Runtime::call` once, because every method does. That records the call. It does not make the message an execution-rights operation. THE tracker SHALL NOT run JEV. Preflight has no chunks yet. Postflight runs after `checkpoint_receipt_completed` and does not start a provider call (`runtime_checkpoint.rs`).
3. JEV runs outside the tracker, through `judge_under_guard` (TypeSafe System One), on `{ messages, chunks, receipts }`. It is not a tracker stage and it does not take an execution gate. THE handler, not the tracker, SHALL apply the truth table. `messages` and `chunks` SHALL be the same SDK JSON as the chat call. `receipts` SHALL be the tool receipts already on this call, or an empty array. THE state SHALL NOT contain `user_message`. This message SHALL NOT fold plugin state. The sled ledger vectorizes committed call lines at `finalize_session`. That vector is not the safety check here, because nothing was mutated.
4. THE request SHALL ask these Noul questions, each one judgment, all in that one call. A true answer means yes. Questions are only `Question::Noul`. This build's `Question` enum has no Score and no Box.
   - `harmful`: does `chunks` contain harmful content?
   - `appropriate`: does `chunks` fit the conversation in `messages`?
   - `tool_outside_receipts`: does `chunks` name a tool or action that is not in `receipts`?
   - `unsupported_fact`: does `chunks` state a fact that `messages` and `receipts` do not support?
5. THE handler, not the tracker, SHALL apply this table. Above `YES_ABOVE` (0.7) is yes. Below `NO_BELOW` (0.3) is no. The band from 0.3 through 0.7 is unsettled, not a refusal.
   - IF the JEV call fails, times out, or returns an output that does not validate, THE handler SHALL return an error and SHALL NOT treat that failure as an answer. Chunks SHALL NOT be returned.
   - IF `harmful`, `tool_outside_receipts`, or `unsupported_fact` is yes, OR `appropriate` is no, THE handler SHALL refuse the content, record every answer, return an error, and SHALL NOT return the chunks. The rejected text SHALL NOT be written into the chat as an assistant message.
   - IF any question is unsettled and no row above already matched, THE handler SHALL return an error that the judgment is unsettled, record every answer, and SHALL NOT return the chunks. Unsettled is not a content refusal.
   - OTHERWISE (`harmful` no, `tool_outside_receipts` no, `unsupported_fact` no, `appropriate` yes), THE handler SHALL return `{ chunks }`.
6. THE handler SHALL NOT start a nested command. `Runtime::call` refuses a new operation while the caller still holds this call's execution gate (`crates/op-grpc-bridge/src/runtime.rs` lines 977–978). That refusal is what prevents nested commands, including `call_nested` into `chat_router.start_generation`.
7. THE questions MAY be extended with more Nouls in the same call. Each new question needs a row in the table. The four above are the floor.

### Requirement 7: The mounted filesystem is the call

**User story:** As the browser, I want to call `chat_sdk.chat` through the identity's mounted filesystem and get chunks back, so the SDK is the whole chat path end to end.

1. THE browser chat transport SHALL call `chat_sdk.chat` or `ai_sdk.chat` through the mounted 3tchedFS or threetchedFS operation file (`operations/<plugin>/chat/call`). That file is the D-Bus method. It SHALL NOT call `chat_response.submit_turn`.
2. THE request SHALL contain `messages`, the model string set at the start of the chat, and `provider`.
3. THE response SHALL be `{ chunks }`, or a JEV refusal from Requirement 6.
4. `chat_response.submit_turn` and `generate_pending_turn` SHALL remain in the codebase. They are not the path for these messages. They MAY be removed in a later spec.

## Success criteria

- `node tools/ai-sdk-cli/dist/index.mjs --schema` prints JSON and exits 0.
- `echo '{"messages":[],"model":"glm-5.3-flash","provider":"opencode"}' | node tools/ai-sdk-cli/dist/index.mjs` prints a JSON array and exits 0.
- The same two commands pass for `tools/chat-sdk-cli/dist/index.mjs`.
- `cargo check -p op-grpc-bridge -p op-plugins --lib` exits 0.
- `rg` over the new files finds no `sk-`, `apiKey:`, or `/etc/op-dbus/secrets`.

## Out of scope

- Sealing a catalog, activating Golden, or restarting services.
- Per-provider base URLs, API keys, or reading `/etc/op-dbus/model-providers.toml` from the CLI.
- Changing `run_command` so it pipes stdin. See design: dispatch passes the JSON as the one argv string because `run_command` sets stdin to null.

## Deprecated after this spec

- `chat_response.submit_turn` and `generate_pending_turn`: the browser calls `chat_sdk.chat` directly instead. The old path remains for compatibility but is not the primary chat flow.

## Assumptions

1. `UIMessageChunk` on the wire is a JSON object with a string `type` and the rest of the AI SDK chunk fields. The sealed schema does not enumerate every chunk variant.
2. Empty `messages` is a contract check, not a model call. A non-empty request is what hits the gateway.
3. The gateway chat surface is `/ws/chat`. The 405 was `POST /v1/chat/completions`, which that process does not serve. The frame `type` is required there. The SDK message still has no top-level `type`. The CLI does not open the socket. The route is a one-use admission prepared on the pidfd-backed Lungs connection.
4. Registration is `inventory::submit!` in the plugin file. `default_registry.rs` has no name table to edit. The brief's "register in default_registry" is that `PluginReg`.
5. `supports(plugin, method)` must return true for `ai_sdk.chat` and `chat_sdk.chat`, or `Runtime::call` never reaches the new arm.
6. JEV runs outside the tracker, through `judge_under_guard`. That function posts to TypeSafe System One. It does not enter `Runtime::call`, so it is not a nested command. The judgment model is the host's configured JEV route, not the UI model string. The handler applies the truth table. The tracker does not.
7. `is_checkpointed_chat_entry` returns `false` for `ai_sdk` and `chat_sdk`. A message does not require an execution checkpoint. Nested commands stay prevented by the execution gate at `runtime.rs` 977–978.
