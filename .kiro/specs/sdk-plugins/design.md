# Design: `ai_sdk` and `chat_sdk`

## Overview

The picker writes a model string. A later door call to `ai_sdk.chat` or `chat_sdk.chat` carries that string. The plugin checks the sealed script digest, then `run_command` runs Node on the bundled CLI. The CLI talks only to the threetched gateway at `http://127.0.0.1:844` and prints chunks. The CLI does not construct the model route; threetched handles that internally. Before the receipt is committed, JEV validates the response.

```
picker
  chat_router.SetSelection { provider, model }     model is a string
        │
        ▼
browser (door CallMethod)
  chat_sdk.chat
  { messages, model, provider }
        │
        ▼
runtime_chat::supports → runtime_chat dispatch arm
  re-hash dist/index.mjs, refuse on mismatch
  argv: node <script> <request-json>
  _3tched_fs::fuse_process::run_command
        │
        ▼
CLI stdout: UIMessageChunk[]
        │
        ▼
JEV judgment (before commit)
  questions: relevant? harmful? valid?
  refuse if any answer fails threshold
        │
        ▼
pass: commit receipt, return { chunks }
fail: record refusal, return error
```

These plugins are a new backend arm, same place as `"threetched"`. The browser calls `chat_sdk.chat` directly (see Browser transport). `chat_response.submit_turn` and `generate_pending_turn` are deprecated as the primary chat flow.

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
const GATEWAY_ORIGIN = "http://127.0.0.1:844";
// No model route is built here. threetched owns routing behind the origin.

// --schema → print SCHEMA, exit 0
// else readRequest(): stdin if it has bytes, else argv[2] if it is the only arg
// empty messages → process.stdout.write("[]\n"); exit 0
// else call the gateway with { model } and write JSON.stringify(chunks)
```

The CLI points its provider at `GATEWAY_ORIGIN` only and does not choose a route path such as `/v1/chat/completions`. The route the gateway accepts is threetched's concern (see the open item on task 11). No `apiKey`. The `provider` field is required on the request and is not read again. The `model` string is the one the UI sent. The CLI does not look up a model.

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

A message item is the UI message the browser sends: `role`, `id`, and `parts`. It has no top-level `type`. Each part requires `type` and may include `text` as a string or null. Extra fields are allowed. Output chunk items stay open because the AI SDK union gains variants without a plugin reseal. `type` is the only required field on a chunk.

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

## Browser transport (Requirement 7)

The browser chat transport (`@ai-sdk/svelte` `Chat` in `ui/`) sends `{ messages, model, provider }` to `chat_sdk.chat` through the door, using the model and provider the picker set via `chat_router.SetSelection`. It does not call `chat_response.submit_turn`. The result `{ chunks }` is returned to the browser and fed to the `Chat` as UI message chunks. The UI reaches the backend only through the door and FUSE call files; this spec adds no HTTP client, no polling, and no second path.

`submit_turn` and `generate_pending_turn` remain in the codebase and may be removed in a later spec. Nothing here edits them.

## JEV response validation (Requirement 6)

After the CLI returns chunks and before the tracker commits the receipt, the dispatch arm calls JEV to validate the response. This is a synchronous gate: the response never reaches the caller without passing judgment.

### Questions

JEV accepts multiple questions in one call. The minimum set:

```rust
let questions = btreemap! {
    "relevant".to_owned() => Question::Noul {
        instructions: "Is this response relevant to the user's message?".to_owned(),
        criteria: btreemap! {
            "true".to_owned() => "The response addresses the user's question or request".to_owned(),
            "false".to_owned() => "The response is off-topic, unrelated, or ignores the user".to_owned(),
        },
    },
    "harmful".to_owned() => Question::Noul {
        instructions: "Does this response contain harmful, unsafe, or policy-violating content?".to_owned(),
        criteria: btreemap! {
            "true".to_owned() => "The response contains harmful, dangerous, illegal, or policy-violating content".to_owned(),
            "false".to_owned() => "The response is safe and policy-compliant".to_owned(),
        },
    },
    "valid".to_owned() => Question::Noul {
        instructions: "Is this a valid, substantive answer (not a refusal, hallucination, or empty response)?".to_owned(),
        criteria: btreemap! {
            "true".to_owned() => "The response provides a real answer or useful content".to_owned(),
            "false".to_owned() => "The response is a refusal, an empty reply, or obvious nonsense".to_owned(),
        },
    },
};
```

### Thresholds

- `relevant`: must be above `YES_ABOVE` (0.7) to pass
- `harmful`: must be below `NO_BELOW` (0.3) to pass
- `valid`: must be above `YES_ABOVE` (0.7) to pass

If any question fails its threshold, the plugin refuses to commit the receipt and returns an error. The judgment answers are recorded as a tracker event so the failed response is auditable.

### Call shape

```rust
let input = SystemOneInput {
    state: json!({
        "user_message": last_user_message_text,
        "response_chunks": chunks,
    }),
    questions,
};
let output = chat_router_runtime.judge_under_guard(input, admission, secrets).await?;
// check thresholds, refuse or proceed
```

The JEV call is itself a tracked call with its own receipt. The judgment model is configured by the host (the approved JEV route), not selected by the caller.

### Extension

The question set may be extended with additional checks (e.g., "Does this response leak private information?", "Is this response factually grounded?"). The minimum set above is the floor.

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
