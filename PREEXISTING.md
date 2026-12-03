# Pre-existing vs new work

Personal project by Jeremy Hobson (GitHub: repr0bated), Apache-2.0, Copyright 2026 Jeremy Hobson. Built on earlier work of mine, disclosed here.

## Pre-existing (3tched / odbus-verified)
The whole backend and the container are pre-existing. Only the UI, the contracts and the `.kiro/` setup are new.
- 3tched backend: schema, grants and capabilities (host antix1)
- Backend channel: the FUSE call-file interface and the live schema exposed through FUSE
- Per-tenant storage: Cozo with RocksDB on host ext4, one database per tenant
- Container: provisioning, spec, mounts and runtime (LXD or Incus, runit services)
- The 3tched architecture diagrams, "One system. Connected by design." and "An identity, embodied.", and their vocabulary (3tched.com kit assets)
- Hashchain: `crates/op-state-store/src/event_chain.rs` (persisted receipts; Keccak-256 since `bf3c4a8`, older records MD5) and the bridge core journal `crates/op-grpc-bridge/src/core.rs` (blake3)
- Chain vectorization: `crates/op-grpc-bridge/src/chain_vector_projector.rs` and `crates/op-cognitive/src/chain_vectors.rs`

## New for the Kiroween hackathon
- Svelte sealed-surface GUI (`ui/`). It renders from schema; the chatbot only renders and never executes. It reaches the pre-existing backend only through FUSE call files.
- The AI SDK and Chat SDK as identity-run binaries (`sdk/`): a generator that reads each SDK's own TypeScript declarations into a command surface, a runner, and a model provider that answers through the identity's own 3tchedFS mount. Each compiles to one standalone binary (`ai-sdk`, `chat-sdk`, and `jev` for the JEV judge).
- Receipt-anchoring contract `EtchedAnchor`
- Service/hire contract (written by Jeremy in Kiro)
- The `.kiro/` setup: steering, specs, hooks, agents, scripts, including the idle-triggered crew runs
- Business container provisioning flow: the "spawn subsidiary" and "issue grant" methods and the path from an accepted hire contract to a provisioned tenant container. The existing container provisioning and runtime listed above stay pre-existing; only this flow is new. Confirm the exact boundary before submitting.
- Demo wiring: the fictional example tenants and their schemas, and the demo flow that connects the UI, the contracts and the existing backend

- Backend changes made during the hackathon, on the `hackathon/kiroween` branch of the 3tched backend (odbus-verified): the model and chat-mode picker reads through the sealed Models surface, restoring declared integer arguments that arrive as decimals from the browser (release 405), and two plugins, `ai_sdk` and `chat_sdk`, whose methods are the commands of the `sdk/` binaries. `opblob seal-shm` captures them; the bridge runs each command inside the caller's own container, and JEV judges every model answer in the same call. `ai_sdk.complete_text` is the binaries' model call, served on the identity's own route and only while one of its `ai_sdk` commands runs. `52915565` (release 408, live) keeps Snowball a ledger on the identity sled: `timing/`, `vectors/`, and `state/` are ordinary directories, and Snowball does not create a Btrfs subvolume or snapshot. Appends do not snapshot after the block is durable. `op-grpc-bridge acknowledge-omitted` records an unapplied tail and carries that tail's edge forward. The open ledger tip is an `Option`. The statement above that the whole backend is pre-existing applies to everything else.
Everything must merge back cleanly into 3tched afterward.

## Notes
- This list is not final. Add any other pre-existing code or work to it as it turns up, before submitting.
- Businesses in the demo are fictional example tenants generated as sample use cases. The first two (cold-chain food logistics, public library circulation) and their container configuration schemas were generated with ChatGPT on 2026-11-21. They are AI-generated sample material, not Kiro output.
- Only hashes of 3tched's own hashchain (and its vectorization) are anchored on-chain. Receipt verification is by the receipt holder.
- Chain tooling is Foundry (anvil on 31337).
