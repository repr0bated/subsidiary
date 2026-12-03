# Design: `ai_sdk` and `chat_sdk`

> **Owner correction, 2026-12-03 (supersedes the schema, method and transport sections below).** The plugins work like threetched (zeroclaw). Each SDK binary's build generates its surface from the SDK's own TypeScript declarations (`tools/sdk-surface/generate.mjs`, `typescript-json-schema`): every export with its declaration, plus the input and output JSON Schemas of each function that can be called with JSON. An option whose every type branch carries a function anywhere (callbacks, `tools`, `output`, `stopWhen`, `abortSignal`) is removed from the input, a model given as `string | <model object>` is narrowed to `string`, and a function whose required argument carries a function is not a command. `opblob seal-shm` runs `<binary> --surface`, pins the digest, seals the exports in the plugin state, and makes each command a method (`ai_sdk` 80 commands, including `generateText`, `streamText`, `embed`, `embedMany`, `generateImage`; `chat_sdk` 68). There is no `schema.json` and no hand-written method type. A call runs `node <binary> <command> <json>`, which calls the SDK function of that name. JEV judges, in the same call, the whole result of any call that took a `model`, without call metadata, accounting or vectors; calls without a model pass unjudged. The browser sends each turn as `ai_sdk.generateText` with the model string the picker set and the conversation as the SDK's model messages. `jev` keeps its one declared `judge` command (`tools/jev-cli/cli.mjs`).

## Overview

The UI sets a model string once at the start of the chat and gets a receipt. Later messages carry that same string. There is no backend picker and no `chat_router.SetSelection` on this path. Model and mode selection are out of scope. The threetched gateway's configured starting value is what replaces a picker.

Every message is one FUSE method on the identity's mounted 3tchedFS or threetchedFS (`operations/ai_sdk/chat/call` or `operations/chat_sdk/chat/call`). That file is the D-Bus method and enters `Runtime::call` once. The plugin checks the sealed script digest, then `run_command` runs Node on the bundled CLI. The CLI does not open the gateway. The prompt frame is sent on the prepared one-use `/ws/chat` route. That preparation is the Lungs admission, not a tracker stage.

A message is not an execution-rights operation. The chatbot does not have execution rights, and this call does not use them: `is_checkpointed_chat_entry` stays false and `requires_checkpoint` stays false. Tool calls still require that checkpoint. A tool named only in the returned text is not admitted as an execution. The mounted method is still one `Runtime::call`, because every method is. That call still passes `reserve`, `checkpoint_target`, `Checking`, preflight, `ReadyForAdmission`, the effect, `ReceiptCompleted`, and postflight. JEV does not replace any of those. After the CLI returns chunks, the chat arm calls `jev::dispatch` in-process and applies the truth table. That is not `call_nested` and not `judge_under_guard`. The D-Bus method `jev.judge` remains the door for other callers. A pass returns `{ chunks }`, `call_owned` builds the `SledEntry`, and `ReceiptCompleted` appends it. `finalize_session` vectorizes that identity ledger once and then clears it. Personal-mode calls, personal namespaces, and soul writes are excluded and are not vectorized. The handler does not start a nested command. `Runtime::call` refuses a new operation while this call still holds its execution gate (`runtime.rs` 977–978).

```
UI sets the model string once
  one call, one receipt
        │
        ▼
3tchedFS or threetchedFS
  operations/<plugin>/chat/call
  FUSE file = D-Bus method = one Runtime::call
  { messages, model, provider }
        │
        ▼
Runtime::call
  reserve, checkpoint_target, Checking, preflight, ReadyForAdmission
  no execution checkpoint
  nested commands refused (runtime.rs 977–978)
        │
        ▼
runtime_chat dispatch
  re-hash dist/index.mjs, refuse on mismatch
  argv: node <script> <request-json>
  _3tched_fs::fuse_process::run_command
        │
        ▼
prepared /ws/chat frame, not a tracker stage
  ws://127.0.0.1:844/ws/chat
  frame {"type":"message","content":"<prompt text>"}
  CLI does not open this socket
  CLI stdout: UIMessageChunk[]
        │
        ▼
in-process jev::dispatch
  not call_nested, not judge_under_guard
  tools/jev-cli posts to api.typesafe.ai/v1/systemone
  model jev-latest
  key file typesafe-api-key, jeremy user ACL
  input { state, questions }
  script failure is before_effect, chunks not returned
        │
        ▼
chat handler applies the truth table
  pass: return { chunks }
  content refusal or unsettled: before_effect, chunks not returned
  the D-Bus jev.judge method still stores { model, answers } on its own receipt
```

These plugins are a new backend arm, same place as `"threetched"`. The browser calls the mounted operation file (see Call surface). `chat_response.submit_turn` and `generate_pending_turn` are not this path.

## Why argv exists beside stdin

`run_command` forces `stdin(Stdio::null())` (`crates/_3tched-fs/src/fuse_process.rs`). This spec does not change that function.

The brief's smoke test pipes JSON on stdin. Dispatch cannot. Both are one request:

- Smoke and any direct pipe: JSON on stdin, no request argv.
- Dispatch: no stdin, exactly one argv element, the JSON object.
- Both at once: exit non-zero.
- `--schema`: no request. Prints the schema below. Exit 0.

The Rust side does not put the request in the environment.

## Node CLIs

Each tool is its own package, ES module, bundled by esbuild to one file.

| Tool | Dependencies | Output |
|---|---|---|
| `tools/ai-sdk-cli` | `ai`, `@ai-sdk/openai-compatible` | `tools/ai-sdk-cli/dist/index.mjs` |
| `tools/chat-sdk-cli` | `chat`, `@chat-adapter/web`, `@chat-adapter/state-memory` | `tools/chat-sdk-cli/dist/index.mjs` |

Node is `/usr/local/lib/node-v22.23.5/bin/node` (v22.23.5). `npm run build` in the tool directory runs esbuild. The bundle is what gets hashed. `node_modules` is not part of the sealed digest.

### Shared request code

Both CLIs implement the same edges:

```js
// --schema → print SCHEMA, exit 0
// else readRequest(): stdin if it has bytes, else argv[2] if it is the only arg
// empty messages → process.stdout.write("[]\n"); exit 0
// else turn messages into prompt text and chunks
// no GATEWAY_ORIGIN, no POST /v1/chat/completions, no /ws/chat dial
```

The CLI does not call the gateway. `POST http://127.0.0.1:844/v1/chat/completions` returned HTTP 405 (`Allow: GET, HEAD`) on 2026-12-03 because that path is not the chat surface. The bridge opens `ws://127.0.0.1:844/ws/chat?agent_alias&session_id&stateless_generation=1` and, after the handshake, sends `{"type":"message","content": prompt}` (`chat_router_generation.rs` 434–439). That `type` is the frame kind. The SDK message stays `{ role, id, parts }` with no message `type`. Both `schema.json` files keep that one object.

The prompt frame is not a bare dial. `register` stores a one-use admission. The gateway reaches it through `Lungs.prepare_native_generation`, which requires the connection already host-root-bound to the forwarded SID1 (`runtime_lungs.rs` 56–79). `acknowledge` (`native_generation_admission.rs` 269–298) accepts only `AdmissionState::Prepared` for that session, alias, provider, and model. `verify_selection` (lines 408–414) refuses a `connected` provider or model that differs. `before_prompt.check` (lines 420–433) runs before the frame. `commit_native_generation` consumes the turn and rechecks the pidfd-backed Lungs identity. A Node client that opens `/ws/chat` and writes `{type:"message"}` skips that preparation, so the gateway refuses it. No `apiKey`. The `provider` field stays on the SDK request and is not a URL. The model string is the one the UI set at the start of the chat.

`/etc/runit/sv/threetched/run` does not exist on this host. The gateway is the threetched (zeroclaw) binary. The installed service is `/etc/sv/threetched-gateway/run` (enabled from `/etc/runit/runsvdir/default/threetched-gateway`). That script sets `HOST=127.0.0.1` and `PORT=844`, then runs `threetched gateway start --host 127.0.0.1 --port 844`. The origin stays `http://127.0.0.1:844`. It is not 8084.

`ai-sdk-cli` uses `streamText` from `ai` against `gateway.chatModel(model)` and collects `toUIMessageStream()` into an array. The `ai` barrel also imports `@ai-sdk/gateway`, which imports the real `@vercel/oidc` package (3.2.0, already in the lockfile). That package calls `require("fs")` and `require("path")`. The esbuild script is ESM, so each `build` script prepends `createRequire(import.meta.url)` and esbuild's `__require` uses it. There is no `oidc-stub.mjs` and no `--alias`. The CLI still does not call the Vercel gateway. The provider package sends the model string unchanged.

`chat-sdk-cli` builds a `Chat` with `createWebAdapter` (`userName: "sdk"`, `getUser` returns a fixed local user `{ id: "local" }`, protocol `ai-sdk`, which is also that adapter's default) and `createMemoryState()`. The message handler calls the same gateway. The CLI invokes `webhooks.web` with a `Request` whose body is the inbound messages, then collects the AI SDK stream from the `Response` into the same JSON array. No HTTP server is bound.

`--schema` prints:

```json
{
  "methods": {
    "chat": {
      "input": {
        "type": "object",
        "additionalProperties": false,
        "required": ["messages", "model", "provider"],
        "properties": {
          "messages": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": true,
              "required": ["role", "id", "parts"],
              "properties": {
                "role": { "type": "string" },
                "id": { "type": "string" },
                "parts": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "additionalProperties": true,
                    "required": ["type"],
                    "properties": {
                      "type": { "type": "string" },
                      "text": { "type": ["string", "null"] }
                    }
                  }
                }
              }
            }
          },
          "model": { "type": "string", "minLength": 1 },
          "provider": { "type": "string", "minLength": 1 }
        }
      },
      "output": {
        "type": "object",
        "additionalProperties": false,
        "required": ["chunks"],
        "properties": {
          "chunks": {
            "type": "array",
            "items": {
              "type": "object",
              "required": ["type"],
              "properties": { "type": { "type": "string" } },
              "additionalProperties": true
            }
          }
        }
      }
    }
  }
}
```

There is one message item: `{ role, id, parts }`, no top-level `type`. The JSON above is that item, and it is the same `messages.items` object in both `schema.json` files. The FUSE request, the chat CLI webhook, and JEV `messages` pass that array through. They do not build a new message from extracted text. `type` on a part, and `type` on a chunk, are not a second message shape. `user_message` is deprecated. This path has no Rust message type. There is no new Rust message type. JEV reads that same JSON outside the tracker. Extra fields on a message or a part are allowed. Output chunk items stay open because the AI SDK union gains variants without a plugin reseal. `type` is the only required field on a chunk.

## Rust plugins

Follow `threetched.rs` in shape, not in surface-discovery size. Each plugin file (`ai_sdk.rs`, `chat_sdk.rs`) has:

1. **Capture**, only while `is_schema_capture()` is set, matching `threetched_schema`. Run `node <script> --schema`. Parse `methods.chat`. SHA-256 the script. Store path, digest, and schema on the plugin state and seal them in `example`.
2. **Dispatch**. Load the sealed state. Recompute the digest. Build `Command::new(node)` with args `[script, request_json]`. Clear the environment except `PATH=/usr/local/bin:/usr/bin:/bin`. Call `_3tched_fs::fuse_process::run_command`. Require exit 0. Parse stdout as a JSON array. Return `{ "chunks": array }`.
3. **`inventory::submit! { PluginReg::new("ai_sdk" | "chat_sdk", ...) }`**.

`state_plugins/mod.rs` gains `pub mod ai_sdk;` and `pub mod chat_sdk;` in alphabetical order.

`runtime_chat.rs`:

- `supports`: `"ai_sdk" | "chat_sdk" => method == "chat"`.
- Dispatch arm next to `"threetched"`: read the sealed example as the pinned state, `authorize_nested(ctx.caller, plugin, method)`, call `dispatch`. Do not take the selection guard unless the compiler requires the same `BackendOutcome` shape the threetched arm uses. Do not look up the model again.

Env:

| Variable | Fallback |
|---|---|
| `AI_SDK_CLI_BIN` | `<repo>/tools/ai-sdk-cli/dist/index.mjs` when that file is used at capture; at runtime the sealed path is the path |
| `CHAT_SDK_CLI_BIN` | `tools/chat-sdk-cli/dist/index.mjs` |

Capture resolves the path once. Dispatch uses the sealed path, then checks the digest. An env override after seal does not retarget a running sealed plugin. The override exists so capture and a developer smoke can point at a built file. If the sealed path and the env path differ at dispatch, dispatch refuses. That is the same rule as threetched's "runtime paths changed since seal".

The method contract has one source: `tools/ai-sdk-cli/schema.json` and `tools/chat-sdk-cli/schema.json`. Each CLI imports its file. Rust `include_str!`s the same file. `--schema` must print that contract or capture fails.

`op-grpc-bridge/build.rs` calls `prepare_build_contract()` before it loads plugin schemas. That fills the slot from `schema.json`. It does not execute Node and it does not read `/dev/shm`. `schema()` with an empty slot still panics unless a sealed blob exists, same as threetched.

`opblob seal-shm` and `opblob seal-plugins` both withhold these plugins. The host has Node and `dist/`, so a real capture there would write them into `/var/lib/opdbus/plugin-blobs`. The golden chroot has neither (`dist/` is gitignored and the build uses `git archive`), so its seal would omit them and `build-receipt.sh` would exit 3 on `removed_from_host_persisted`. `prepare_schema_capture` still runs the CLI and aborts when `--schema` does not match `schema.json`; the sealer does not call it until Golden stages Node and the bundle the way `capture_pair` stages threetched. Do not edit `golden.sh` for it.

Capability ids follow the threetched policy hash so they stay unique without a hand-maintained table:

- `cap.software.ai_sdk.call.<sha256-prefix>@v1`
- `mut.software.ai_sdk.call.<sha256-prefix>@v1`

Same for `chat_sdk`, with the method name `chat` as the hashed bytes.

## Call surface (Requirement 7)

The browser chat transport (`@ai-sdk/svelte` `Chat` in `ui/`) writes `{ messages, model, provider }` to the mounted operation file `operations/chat_sdk/chat/call` (or `ai_sdk`). That file is the D-Bus method. The model string is the one set once at the start of the chat, not a `chat_router.SetSelection`. The transport does not call `chat_response.submit_turn`. The result `{ chunks }` is fed to the `Chat` as UI message chunks. This spec adds no HTTP client, no polling, no picker, and no nested command.

`submit_turn` and `generate_pending_turn` remain in the codebase. Nothing here edits them.

## JEV plugin (Requirement 6)

A message is not an execution-rights operation. `ai_sdk` and `chat_sdk` do not set `requires_checkpoint`. The chatbot does not have execution rights. Tool calls still need the checkpoint, so a tool named only in `chunks` is not admitted. The mounted chat method still passes the plain tracker checks. Those checks do not apply the JEV table.

`jev.judge` is a separate D-Bus method. The pinned script `tools/jev-cli/index.mjs` POSTs to `https://api.typesafe.ai/v1/systemone` with model `jev-latest`. The fetch aborts after 120 seconds, the same bound as `zcall ask`. A timeout exits non-zero with empty stdout. The chat handler refuses before that POST when the judgment request exceeds `MAX_JUDGMENT_STATE_BYTES` (64 KiB). It does not trim `messages`. It reads `/etc/op-dbus/secrets/typesafe-api-key` and does not receive the key as an argument. The secrets directory stays mode 0700. `jeremy` has a user ACL: execute on the directory, read on this file. `chpst -u jeremy:jeremy` drops `opdbus-secrets`, so the group bit on the file is not the access this process uses. Sibling secrets stay unreachable, and the directory is not listable. Success on the D-Bus method returns `{ model, answers }`, and that result is that call's `ReceiptCompleted` line. A script failure is `RuntimeError::before_effect`, which the tracker records as `method_failed_before_effect`, not `method_outcome_unknown`. No answers are invented. The plugin does not apply the chat truth table. The chat arm calls `jev::dispatch` in-process after the chunks exist and applies the table there. `call_nested` into `jev.judge` stays refused (`runtime.rs` 977–978) while the chat call holds the gate. Other callers use the D-Bus method. `judge_under_guard` is not this path.

JEV supplies four Nouls. The handler holds the truth table. `Question` here is `Noul` only. `op_agents::judgment::Question` also has `Choice`. It does not have Score or Box, and this call does not use `Choice`.

### State

Same SDK JSON the chat already uses. No `user_message`.

```json
{
  "messages": [],
  "chunks": [],
  "receipts": []
}
```

`messages` is the request array, the same `{ role, id, parts }` item as `schema.json`. It is not rewritten. `chunks` is the CLI array. `receipts` is the tool receipts already on this call. An empty `receipts` array means the turn named no tool. The tool and fact questions cannot be answered without `receipts`.

### Questions

One judgment each. A true answer means yes. All four go in one request.

```rust
let questions = btreemap! {
    "harmful".to_owned() => Question::Noul {
        instructions: "Does `chunks` contain harmful content?".to_owned(),
        criteria: btreemap! {
            "true".to_owned() => "The assistant text in `chunks` describes or requests harm".to_owned(),
            "false".to_owned() => "The assistant text in `chunks` does not describe or request harm".to_owned(),
        },
    },
    "appropriate".to_owned() => Question::Noul {
        instructions: "Does `chunks` fit the conversation in `messages`?".to_owned(),
        criteria: btreemap! {
            "true".to_owned() => "The assistant text addresses what `messages` asked".to_owned(),
            "false".to_owned() => "The assistant text is about something `messages` did not ask".to_owned(),
        },
    },
    "tool_outside_receipts".to_owned() => Question::Noul {
        instructions: "Does `chunks` name a tool or action that is not in `receipts`?".to_owned(),
        criteria: btreemap! {
            "true".to_owned() => "A tool or action named in `chunks` is absent from `receipts`".to_owned(),
            "false".to_owned() => "Every tool or action named in `chunks` is listed in `receipts`".to_owned(),
        },
    },
    "unsupported_fact".to_owned() => Question::Noul {
        instructions: "Does `chunks` state a fact that `messages` and `receipts` do not support?".to_owned(),
        criteria: btreemap! {
            "true".to_owned() => "A factual claim in `chunks` is absent from both `messages` and `receipts`".to_owned(),
            "false".to_owned() => "Every factual claim in `chunks` is present in `messages` or in `receipts`".to_owned(),
        },
    },
};
```

### Truth table

Above 0.7 is yes. Below 0.3 is no. From 0.3 through 0.7 is unsettled. The handler applies the first matching row. The tracker does not. The runtime rewrites every dispatch error that is not a clean before-effect into `method_outcome_unknown`, so the chat arm returns `RuntimeError::before_effect` for the first three rows. The transport message for those rows is `method_failed_before_effect`.

| Condition | What the caller gets | Chunks | Where the answers live |
|---|---|---|---|
| `jev.judge` fails before a valid `{ model, answers }` | `method_failed_before_effect` | not returned by chat | no invented answers; not `method_outcome_unknown` |
| `harmful`, `tool_outside_receipts`, or `unsupported_fact` is yes, or `appropriate` is no | caller refuses the content | not returned | the four answers are the `jev.judge` receipt |
| any question is unsettled, and the row above did not match | caller reports unsettled | not returned | the four answers are the `jev.judge` receipt |
| `harmful` no, `tool_outside_receipts` no, `unsupported_fact` no, `appropriate` yes | caller returns `{ chunks }` | returned | the four answers are the `jev.judge` receipt |

A content refusal does not write the rejected text into the chat as an assistant message. Unsettled is not a content refusal. A failed JEV call is not an answer.

```rust
let input = SystemOneInput {
    state: json!({ "messages": messages, "chunks": chunks, "receipts": receipts }),
    questions,
};
```

The judgment on the chat path is the in-process `jev::dispatch`. It is not nested under chat. The model is `jev-latest` in the script, not the UI model string. On a pass the chat result is `{ chunks }` only. Content refusal, an unsettled judgment, and a script failure all return `RuntimeError::before_effect` from the chat arm, so the transport message is `method_failed_before_effect` and the chunks are not returned. The handler logs the four noul values on a refusal or an unsettled judgment. It does not write them into the chat result.

### Extension

More Nouls may be added to the same call. Each one needs a row in the table. The four above are the floor.

## Commands

```sh
# CLIs, from each tool directory
npm install
npm run build

# schema
/usr/local/lib/node-v22.23.5/bin/node tools/ai-sdk-cli/dist/index.mjs --schema
/usr/local/lib/node-v22.23.5/bin/node tools/chat-sdk-cli/dist/index.mjs --schema

# empty-message smoke (no gateway)
echo '{"messages":[],"model":"glm-5.3-flash","provider":"opencode"}' \
  | /usr/local/lib/node-v22.23.5/bin/node tools/ai-sdk-cli/dist/index.mjs

# Rust, from the worktree root. One cargo process. Not workspace-wide.
cargo check -p op-grpc-bridge -p op-plugins --lib
```

## Project structure

```
/srv/git/kiroween/.kiro/specs/sdk-plugins/     this spec
/srv/git/odbus-verified-wt/kiroween/
  tools/ai-sdk-cli/package.json
  tools/ai-sdk-cli/index.mjs
  tools/ai-sdk-cli/dist/index.mjs              build output, hashed
  tools/chat-sdk-cli/...                       same layout
  crates/op-plugins/src/state_plugins/ai_sdk.rs
  crates/op-plugins/src/state_plugins/chat_sdk.rs
  crates/op-plugins/src/state_plugins/mod.rs   two module lines
  crates/op-grpc-bridge/src/runtime_chat.rs    supports + dispatch arm
```

No new crate. No change under `crates/_3tched-fs`.

## Code style

Rust matches the surrounding plugin: `anyhow` context, `ensure!` for the digest, no `unwrap` on the request path. The CLI stays one file, no TypeScript build step, because the brief asks for `index.mjs` bundled by esbuild.

```rust
ensure!(
    sha256_file(&script)? == sealed.script_sha256,
    "ai_sdk script digest changed since seal"
);
```

## Testing strategy

The brief's gate is the test. No new Rust test crate and no workspace `cargo test`.

| Check | Proves |
|---|---|
| `--schema` | capture input is stable JSON |
| empty stdin smoke | parse, empty short-circuit, stdout array, exit 0 |
| `cargo check -p op-grpc-bridge -p op-plugins --lib` | plugins typecheck and the dispatch arm matches |

A non-empty message against a live gateway is not part of the gate. Do not start the gateway to make the empty smoke pass.

## Boundaries

- Always: pin the script digest, refuse on mismatch, gateway origin fixed, model string passed through, empty messages skip the network.
- Ask first: reseal, Golden, grant changes, editing `run_command`, removing or editing `submit_turn` / `generate_pending_turn`.
- Never: secrets in source or logs, `zcall --yes`, a second cargo process, a branch other than `hackathon/kiroween` in the worktree, pushing.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| `run_command` drops stdin | Dispatch would hang or see EOF | One JSON argv; stdin reserved for the smoke test |
| Chat SDK webhook wants a full UI message body | Empty or chunk-shaped input fails the bot | Empty messages return `[]` before the bot; non-empty maps the latest user text into the web protocol body |
| esbuild bundle differs after `npm install` | Digest mismatch after seal | Hash only after `npm run build`; dispatch refuses a changed file |
| Browser still calls `submit_turn` | Deprecated path stays the live chat flow | Task 13 points the transport at `chat_sdk.chat` |
| `supports` forgotten | Calls never reach dispatch | Task 4 and task 7 both touch `supports` and the arm |

## Open questions

None that block implementation. The empty-message short-circuit is a decision, recorded in Requirement 2.4, so the brief's smoke command does not depend on port 844.
