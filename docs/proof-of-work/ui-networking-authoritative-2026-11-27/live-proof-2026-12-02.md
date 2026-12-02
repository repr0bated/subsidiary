# Live proof: browser delivery by SNI label and lungs push (2026-12-02)

Spec: `.kiro/specs/ui-networking-authoritative-2026-11-27/`. Backend branch
`hackathon/kiroween` in `repr0bated/odbus-verified`.

## What runs

- Host bridge `op-grpc-bridge` (release 399, `30810c16`) owns the shared
  ingress on `100.96.0.9:8080` (`/etc/op-dbus/env/OP_BROWSER_INGRESS_LISTEN`).
- `100.96.0.9` is the `CloudflareWARP` address. `100.96.0.5` moved to `ovsbr0`
  and has no listener on `:8080`.
- Installed relays `opdbus-door-alias-8080` (`10.0.0.2:8080`) and
  `opdbus-door-alias-443` (`10.0.0.2:443`) forward to `100.96.0.9:8080`.
  Recorded in the repo by `odbus-verified` commit `8eb2c3da`
  (`net(door): record installed relay targets`).
- Containers: kiroween (LXD) runs `op-browser-receiver`
  (`op-tunnel-door --lungs-socket`), which splices to its `127.0.0.1:8443`.
  Jeremy (Incus) receives the pushed socket in its own `op-grpc-bridge`.

## Positive cases

Each identity's UI URI is read from its own `/run/opdbus/browser/ui-uri`.

| Identity | Entry | Result |
|---|---|---|
| kiroween `195b0be6….perspective.3tched.com` | `10.0.0.2:8080` | HTTP 200, `start.DjkahXNs.js` |
| kiroween | `100.96.0.9:8080` | HTTP 200 |
| kiroween | `10.0.0.2:443` | HTTP 200 |
| Jeremy `eb00a0f3….perspective.3tched.com` | `10.0.0.2:8080` | HTTP 200 |

Certificate on `:8080` equals the certificate of kiroween's own
`127.0.0.1:8443` door (SHA-256 `9F:C7:A9:8C:…:84:4C`, `CN=*.perspective.3tched.com`).
Both containers carry the same wildcard certificate, so isolation was checked by
socket ownership instead.

## Isolation (two identities)

One TLS connection was held open per label; the host `ss -tnp` owner of the
accepted `:8080` socket was read with its cgroup:

- kiroween label: owned by `op-tunnel-door` in
  `lxc.payload.kiroween/system.slice/op-browser-receiver.service`. Inside
  kiroween, established `:8443` sockets went from 4 to 6 and back to 4.
- Jeremy label: owned by `op-grpc-bridge` in
  `lxc.payload.Jeremy/system.slice/op-grpc-bridge.service`; nothing new in kiroween.

## Negative cases

| Case | Result |
|---|---|
| Unknown label `00000000….perspective.3tched.com` | TLS handshake fails (curl 35), no bytes |
| No SNI to `100.96.0.9:8080` | TLS handshake fails (curl 35), no bytes |

## Legacy removed

- Source: `odbus-verified` `173ce1e6` removes `BrowserMux`, `Selector`,
  `PortSelector`, `BrowserSelector`, the 2 s port loop and `BrowserWaiterIdentity`;
  provisioning no longer assigns `20000+` browser ports.
- kiroween: `op-tunnel-door.service` (legacy waiter on
  `tunnel-browser/browser.sock`) disabled and stopped; the UI still returns 200.
  Rollback: `systemctl enable --now op-tunnel-door` inside kiroween.

## Tests

- `cargo test -p op-tunnel-mux`: 3 passed.
- `cargo test -p op-grpc-bridge --lib -- runtime_tunnel runtime_lungs
  runtime_browser_ingress container_ui_browser_push`: 23 passed.

## Calls through the browser path (gRPC-Web, same door the UI uses)

Probe: `/tmp/grpcweb_probe.py` (hand-encoded `operation.v1.PluginService`
gRPC-Web over TLS with the label as SNI, to `10.0.0.2:8080`).

| Call | kiroween | Jeremy |
|---|---|---|
| `ListPlugins` | status 0, 74 plugins, `openflow` present | status 0, 75 plugins, `openflow` present |
| `GetSchema(openflow)` | equal to `/run/mounts/3tchedFS/plugins/openflow/schema.json` (canonical SHA-256 `f5618622…`) | not compared |
| `project.get_context` | success, `event_id` 2957, receipt hash `12240256…a960` (64 hex), principal `8e5c6d49…`, mode `ui_render` | success, `event_id` 2964, receipt hash `d38b7976…f0` , principal `f2441300…`, mode `control_plane` |

`openflow.get_datapath_health` with `{"bridge":"ovsbr0"}` is admitted (has an
`operation_id`) but answers `NotSupported: method_failed_before_effect`: the
method has no backend handler. That is a backend gap, not a delivery failure.

## Container invariants

kiroween: `lo` only (`127.0.0.1/8`, `10.0.0.2/32`), no IPv4 or IPv6 routes.
Jeremy: `lo` only (`127.0.0.1/8`), no routes.

## Not proven here

- Log content was not reviewed for per-connection detail.
- At the time of this proof the host ran release 399, which still binds the
  legacy `10.0.0.2:20000` and `:20001`. Golden release from `8eb2c3da` removes
  them; see the addendum below once it is activated.

## Addendum: release 403 (`9cc0edf3`) live, 2026-12-02T12:04Z

- Release 401 (`8eb2c3da`) failed activation on `state schema pin mismatch for
  chat_router` and rolled back to 399 automatically. Cause: picker `purpose`
  change in `cf8fd86c`. Fixed by a pin entry in `core_persistence.rs` (`9cc0edf3`).
- Release 403 activated (`activate rc=0`); bridge ready with 75 plugins.
- Host: no `10.0.0.2:20000+` listeners remain.
- kiroween and Jeremy: UI 200 and receipted `project.get_context` through
  their labels; unknown label still refused at TLS.
- Legacy `op-tunnel-door.service` disabled in kiroween and Jeremy.
