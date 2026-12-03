# Implementation Brief: `ai_sdk` and `chat_sdk` binary-backed plugins

You are an omp agent implementing this brief. This document is a standalone instruction set, not a workflow. Read it fully before touching anything.

## Step 0: Load Kiro skills and write the spec first

Before any implementation, load these two skills:

- `skill::spec-driven-development`
- `skill::planning-and-task-breakdown`

Then write a Kiro spec for this feature at `/srv/git/kiroween/.kiro/specs/sdk-plugins/`:

- `requirements.md` — functional requirements: what `ai_sdk.chat` and `chat_sdk.chat` must do, the stdin/stdout contract, the sealed-binary model, the gateway URL, no credentials in code.
- `design.md` — technical design: Node CLI architecture, Rust capture/dispatch pattern, how the model string flows from the picker through the door to the CLI.
- `tasks.md` — ordered implementation tasks, each small enough to verify independently with a cargo check or CLI smoke test.

Commit the spec first (`docs(.kiro): sdk-plugins spec [kiroween hackathon]`), then implement from `tasks.md`, checking each task off as you go.

The spec goes in `/srv/git/kiroween` (the product repo). The implementation goes in `/srv/git/odbus-verified-wt/kiroween` (the backend worktree). Both are part of this brief.

## Repository and ground rules

- Work in `/srv/git/odbus-verified-wt/kiroween`, the worktree of `/srv/git/odbus-verified`, on branch `hackathon/kiroween`.
- **Before any analysis, planning or edits**, in that repo:
  1. Read `AGENTS.md` completely.
  2. Read every file in its "Mandatory skill preload" list (`.agents/skills/<name>/SKILL.md` and listed references).
  3. Read `.kiro/steering/*.md` (`handoff.md`, `subagent-cargo.md`).
  4. Read `HANDOFF.md` and add/update your **Active work** row before changing anything. Never touch a row another agent has claimed.
- Branch policy: `scripts/branch-policy.sh`. Allowed branches are `main`, `dev` and `hackathon/kiroween`. You stay on `hackathon/kiroween`; do not switch branches, push, or open PRs.
- One cargo process at a time. No workspace-wide builds unless the owner says workspace.
- Every commit carries the trailer `Hackathon: kiroween`.
- This brief lives in the kiroween product repo (`/srv/git/kiroween`); the implementation goes in the backend worktree above.

## What to build

Two new binary-backed Rust plugins, `ai_sdk` and `chat_sdk`, modeled **exactly** on how threetched is done:

- `crates/op-plugins/src/state_plugins/threetched.rs` — the plugin pattern.
- `crates/op-grpc-bridge/src/runtime_chat.rs` — the dispatch arm.

Read both files first, before writing any code.

### Plugin 1: `ai_sdk`

- One method: `chat`.
- Input: `{ messages: UIMessageChunk[], model: string, provider: string }`.
- Runs the ai-sdk Node CLI binary, returns `{ chunks: UIMessageChunk[] }`.
- The Node CLI (`tools/ai-sdk-cli/index.mjs`) reads the request as JSON on **stdin**, calls the model via `@ai-sdk/openai-compatible` pointed at the threetched gateway `http://127.0.0.1:844`, and prints `UIMessageChunk[]` as JSON on **stdout**, exit 0.
- The `model` string comes from the caller (set by the picker via `chat_router.SetSelection`). The CLI does not read config.

### Plugin 2: `chat_sdk`

- One method: `chat`, with the same input/output shape as `ai_sdk.chat`.
- The Node CLI (`tools/chat-sdk-cli/index.mjs`) uses `chat` + `@chat-adapter/web` + `@chat-adapter/state-memory` to run a bot, with the same stdin/stdout contract as the ai_sdk CLI.
- The bot's model call goes through the same gateway URL `http://127.0.0.1:844`.

## Node CLIs

- Written as ES modules, bundled to a single file with **esbuild** via `npm run build` in each tool directory.
- Outputs: `tools/ai-sdk-cli/dist/index.mjs` and `tools/chat-sdk-cli/dist/index.mjs`.
- Each has its own `package.json`:
  - `tools/ai-sdk-cli`: deps `ai`, `@ai-sdk/openai-compatible`.
  - `tools/chat-sdk-cli`: deps `chat`, `@chat-adapter/web`, `@chat-adapter/state-memory`.
- Must run on Node 22 (installed at `/usr/local/lib/node-v22.23.5`).
- `--schema` flag prints the method's JSON schema to stdout (used by the Rust capture function).
- No API keys in code. The gateway URL `http://127.0.0.1:844` and the caller-supplied model string are the only connection details. Never read or write anything under `/etc/op-dbus/secrets`.

## Rust plugins

Each plugin (in `crates/op-plugins/src/state_plugins/`) has:

1. **A capture function** — runs the binary with a discovery flag (`--schema`) to obtain its schema and pins the digest, following the threetched pattern.
2. **A dispatch function** — checks the digest, builds argv from the method args, and calls `_3tched_fs::fuse_process::run_command`.
3. **A `PluginReg` inventory entry.**

Wiring:

- Declare `mod ai_sdk;` and `mod chat_sdk;` in `crates/op-plugins/src/state_plugins/mod.rs`.
- Register both in `crates/op-plugins/src/default_registry.rs`.
- Dispatch both in `crates/op-grpc-bridge/src/runtime_chat.rs`, alongside the existing `"threetched"` arm.
- The binary path comes from env var `AI_SDK_CLI_BIN` / `CHAT_SDK_CLI_BIN`, falling back to the repo-relative `tools/ai-sdk-cli/dist/index.mjs` and `tools/chat-sdk-cli/dist/index.mjs`, run via `node`.

## Verification (the gate)

Run each once, single-run mode:

1. `cargo check -p op-grpc-bridge -p op-plugins --lib` — 0 errors.
2. `node tools/ai-sdk-cli/dist/index.mjs --schema` — prints JSON schema.
3. `echo '{"messages":[],"model":"glm-5.3-flash","provider":"opencode"}' | node tools/ai-sdk-cli/dist/index.mjs` — exits 0, prints chunks.
4. Same smoke test for `tools/chat-sdk-cli/dist/index.mjs`.

No Golden release in this brief. You stop at a passing `cargo check` and working CLI smoke tests. Record what you ran and its result in the commit message.

## Constraints

- No grant changes, no live mutations with `zcall --yes`, no Golden release.
- No API keys or secrets in code, chat or logs.
- Do not refactor the bridge or the FUSE layer; follow the threetched pattern as-is.
- Task size: medium, 1 day. No review loop; `cargo check` + CLI smoke test is the gate.

## Commits

Small conventional commits (`feat:`, `fix:`, `chore:`), each with the `Hackathon: kiroween` trailer. Do not push.
