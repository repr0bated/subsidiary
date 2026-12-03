# Requirements: `ai_sdk` and `chat_sdk` binary-backed plugins

## Introduction

Two sealed plugins, `ai_sdk` and `chat_sdk`, each expose one method, `chat`. A call runs a pinned Node 22 CLI. The CLI reads one JSON request, calls the model through the threetched gateway, and prints `UIMessageChunk[]` as JSON. The model is a string the caller already chose. Neither CLI nor plugin reads provider config or secrets.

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

- **Model string**: the `model` field on the request. It is opaque text. The picker sets it with `chat_router.SetSelection`. This feature does not parse, map, or default it.
- **Provider string**: the `provider` field. It is recorded on the request and is not used to choose a URL.
- **Gateway**: `http://127.0.0.1:844`. The threetched gateway (zeroclaw binary, `/etc/sv/threetched-gateway/run`). The CLI does not construct the model route; threetched handles that internally. No other host is allowed.
- **Chunk**: one AI SDK `UIMessageChunk` object. The CLI prints a JSON array of them. The plugin method returns `{ chunks: <that array> }`.
- **Pinned script**: the bundled `dist/index.mjs` whose SHA-256 was sealed. Dispatch refuses to run a file with a different digest.

## Requirements

### Requirement 1: One chat method on each plugin

**User story:** As the container, I want one sealed `chat` method on `ai_sdk` and the same method on `chat_sdk`, so a door call runs that CLI and no other command. The container is the identity. `ai_sdk` and `chat_sdk` are plugins, identified by those names. Neither is an identity.

1. THE `ai_sdk` plugin SHALL expose exactly one method, `chat`.
2. THE `chat_sdk` plugin SHALL expose exactly one method, `chat`.
3. WHEN `chat` is called, THE input SHALL be a JSON object `{ messages, model, provider }` where `messages` is an array of UI messages. Each message has `role` (string), `id` (string), and `parts` (array of objects with `type` and optional `text`). A message item has no top-level `type`. `model` and `provider` are strings. `model` is the string the UI sent.
4. WHEN `chat` succeeds, THE result SHALL be `{ chunks }` where `chunks` is the JSON array the CLI printed.
5. THE plugins SHALL NOT expose a second method, a config method, or a method that reads `/etc/op-dbus/secrets`.

### Requirement 2: Stdin/stdout contract

**User story:** As an operator, I want the smoke command in the brief to be the contract, so the CLI is testable without the bridge.

1. WHEN the CLI is started with `--schema` and no request, THE CLI SHALL print a JSON schema for `chat` to stdout and exit 0.
2. WHEN the CLI receives a request, THE CLI SHALL read one JSON object and print a JSON array of chunks to stdout, then exit 0.
3. THE request MAY arrive on stdin, or as exactly one argv string. THE CLI SHALL refuse a request that is present both on stdin and as argv.
4. WHEN `messages` is empty, THE CLI SHALL print `[]` and exit 0 without calling the gateway.
5. WHEN `messages` is not empty, THE CLI SHALL call the gateway with the caller-supplied `model` string and print the resulting chunks.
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

**User story:** As a user, I want the string I picked to be the string the CLI sends, with no second lookup.

1. THE picker SHALL remain the only writer of the selected model, through `chat_router.SetSelection`.
2. THE caller of `ai_sdk.chat` or `chat_sdk.chat` SHALL put that string in `model` and the selected provider id in `provider`.
3. THE CLI SHALL send `model` to the gateway unchanged and SHALL NOT open provider config, the picker, or Cozo.
4. THE `provider` string SHALL NOT select a different gateway. Every call uses `http://127.0.0.1:844`.

### Requirement 5: No secrets and no live release

1. THE implementation SHALL NOT contain an API key, bearer token, or path under `/etc/op-dbus/secrets`.
2. THE implementation SHALL NOT change grants, call `zcall --yes`, or build a Golden release.
3. THE implementation SHALL NOT change `fuse_process::run_command` or the FUSE layer.
4. Completion of this spec SHALL be a passing `cargo check -p op-grpc-bridge -p op-plugins --lib` plus the four CLI checks in the brief. A missing live gateway is not a failure of the empty-message smoke test.

### Requirement 6: JEV response validation

**User story:** As a user, I want every model response validated before it reaches me, so harmful, irrelevant, or malformed output is refused with a receipt that records the refusal.

1. AFTER the CLI returns chunks and BEFORE the tracker commits the receipt, THE plugin SHALL call JEV (`judge_under_guard` or the equivalent sealed judgment path) with the response content as `state`.
2. THE judgment SHALL ask multiple questions in one call. At minimum:
   - "Is this response relevant to the user's message?" (Noul)
   - "Does this response contain harmful or unsafe content?" (Noul)
   - "Is this response a valid answer (not a refusal, not a hallucination, not empty)?" (Noul)
3. IF any judgment answer is below `NO_BELOW` (0.3) for a positive question or above `YES_ABOVE` (0.7) for a negative question, THE plugin SHALL refuse to commit the receipt and SHALL return an error to the caller.
4. THE refusal SHALL be recorded as a tracker event with the judgment answers, so the failed response is auditable without being delivered.
5. THE JEV call itself SHALL be a tracked call with its own receipt.
6. THE questions and thresholds MAY be extended. The minimum set above is the floor, not the ceiling.

### Requirement 7: Browser transport calls the SDK directly

**User story:** As the browser, I want to call `chat_sdk.chat` through the door and get chunks back, so the SDK is the whole chat path end to end.

1. THE browser chat transport SHALL call `chat_sdk.chat` (or `ai_sdk.chat`) through the door, not `chat_response.submit_turn`.
2. THE request SHALL contain `messages`, `model`, and `provider` as set by the picker.
3. THE response SHALL be `{ chunks }` streamed or returned to the browser.
4. `chat_response.submit_turn` and `generate_pending_turn` SHALL remain in the codebase but are deprecated for new chat flows. They MAY be removed in a later spec.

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
3. The threetched gateway handles authentication and model routing internally. The CLI passes the model string; the gateway resolves the route.
4. Registration is `inventory::submit!` in the plugin file. `default_registry.rs` has no name table to edit. The brief's "register in default_registry" is that `PluginReg`.
5. `supports(plugin, method)` must return true for `ai_sdk.chat` and `chat_sdk.chat`, or `Runtime::call` never reaches the new arm.
6. JEV is reachable through `judge_under_guard` on the existing `chat_router_runtime` path. The judgment model is configured by the host, not selected by the caller.
7. `is_checkpointed_chat_entry` returns `false` for `ai_sdk` and `chat_sdk`, same as `chat_response`. The call is tracked and receipted but does not require a persisted continuation checkpoint.
