---
inclusion: always
---

# Network topology

Checked 2026-11-27, read-only, on the host and the Decoy. This is the map. Do not probe listeners, flows, namespaces, WireGuard or nft, and do not read `docs/src/operations/network.md` to relearn it. Re-check only the one claim you are about to change, then update this file. That operations file is a dated log; sections in it are superseded.

## Identity

Read this first, from inside (owner, 2026-11-27):

> **I am the identity.** I happen to run as a container. My sled, my key, my mount, my receipts and my UI are all mine and all here already. Login sealed them. Nothing outside me checks who I am again, looks me up, polls for me or matches me to anything.
>
> **My browser connection is mine.** It is handed to me. I don't search for it, and the host doesn't work out who I am to send it. Code on this path is written as "give the identity its connection", never "find which container this connection belongs to".
>
> **Words that mean someone has it backwards:** verify, bind, resolve, look up, select, match, authenticate, which container, re-derive.
>
> **Everything is pushed to me.** Nothing polls, waits, or holds waiters or pending calls. Indexes are fine where something needs one; nothing runs a process to build or maintain them (owner, 2026-11-27).

The container is the binding, the proof and the receipt. Do not ask the owner for a WireGuard peer, a binding, or "how the host knows which container": login already settled it.

The container is the identity is the WireGuard key. One thing. There is no mux. A mux exists only to find the container, and the connection was already handed the identity. Do not select by listener port, peer IP, or request bytes. The browser is never authenticated again.

The first step is the identity sled: the identifier it already holds names the container. No binding, or an inactive, unanchored, or expired identity: the connection goes nowhere. No fallback.

## Target: `.kiro/specs/ui-networking-authoritative-2026-11-27/` (authoritative, live since 2026-12-02)

Live proof: `docs/proof-of-work/ui-networking-authoritative-2026-11-27/live-proof-2026-12-02.md` (kiroween and Jeremy).

No mux. One shared entry `:8080`. The host peeks the TLS ClientHello's SNI, whose first label is the identity's `session_id` encrypted under a host key (`<label>.perspective.3tched.com`), decrypts it, and pushes the accepted socket itself to that identity's lungs connection (D-Bus Unix fd). Inside the container it is spliced to `127.0.0.1:8443`, where TLS ends at the axum door. SNI is allowed (owner, 2026-11-27). The spec forbids `route_localnet`, a container NIC, and selection by port, source address, path, cookie or headers. It supersedes `identity-aware-mux`, `browser-door-dispatch`, `openflow-browser-route` and `browser-lungs-handoff`.

## Browser path (owner, 2026-11-27)

Identification is sealed at login and already determined. Do not revisit it: not the Decoy, not WireGuard peers, not assertions or source addresses, and never re-authenticate the browser.

The committed identity sled has everything needed: UUID, session ID, container ID/name, hostname. Its UI URI carries the encrypted `session_id` label, and the host decrypts it from SNI on `:8080`. No mux, no port 20000+, no socat relay, no proxy devices, no OpenFlow flow.

The networking is already set up (owner, 2026-11-27). Do not redo, re-probe or re-derive it, and do not stop, start or add network services, relays or devices. There is no socat in the design. The only open work is the browser path above.

Once this path is live, it is how every call to an identity's UI is made (owner, 2026-11-28): `https://<label>.perspective.3tched.com:8080/` through the shared entry, pushed to the identity's container. Do not add or keep another way in.

## WireGuard and the Decoy (reference only; not part of the browser path)

- WireGuard ends on the Decoy only (`standalone-network` design). The host has no WireGuard interface. Host interfaces (checked 2026-12-02): `CloudflareWARP` (`100.96.0.9/32`), `eth0`, `ovsbr0` (`10.0.0.2`, `100.96.0.5`, `10.200.0.1`, `188.68.58.237`), `ovs-gw` (`10.100.0.1/24`), `ovs-system`, `dummy0`, `lo`. `100.96.0.5` is no longer the WARP address.
- Decoy: `ubuntu@129.80.64.127`, key `~jeremy/.ssh/vps_key` (no `decoy` host alias for jeremy). Interfaces: `wg-opdbus` (`10.0.0.1/24`, port 51821), `wg0` (51820), `wgcf-ingress`, `mesh-wg` (`192.168.250.1/30`; table 28061 routes `10.0.0.2` and `100.96.0.5` via `.2`), `enp0s6`.
- Decoy nft: `wg-opdbus` traffic to `10.0.0.2:8080` and `:8090` is DNATed to `100.96.0.5` and masqueraded, so the peer's address is gone before the host. Other `wg-opdbus` traffic to `10.0.0.2` is marked `0x51820` for WARP or DNATed to the host's public `188.68.58.237`.
- `wg-opdbus` peers: `lnF9hBrc…` = `10.0.0.5/32` (the router, handshaking); `HzneJZpK…` = `10.0.0.8/32`; `8fUis0DF…` (kiroween's key) has no allowed IPs and no handshake; `1CWFO9e6…` has no allowed IPs.
- Router `10.0.0.5` (OpenWrt): answers ping from the Decoy; refuses TCP 22, 2222, 2022, 8022, 80, 443 and 8080. Its SSH must be opened from the WireGuard zone before its key can be changed.

## Not used

No mux. Port `20000` and the other `20000+` ports are not used (owner, 2026-11-27). Neither are the socat relay `opdbus-vip-door-8080` (`100.96.0.5:8080` to `10.0.0.2:20000`), `PortSelector`, `BrowserSelector::select`, `op-tunnel-mux` or the `op-tunnel-door` byte splice for the browser. They are leftovers still running until the BPF path replaces them. Do not route, test or debug the UI through them, and do not offer them as a fix.

The browser reaches its container only by the SNI label and the lungs push (see Browser path). The door speaks only TLS: `https://`, never `http://`.

## The container

- `lo` only: `127.0.0.1/8` and `10.0.0.2/32` (namespace-local alias set by `opdbus-lo`). No NIC, no default route. Internet works through the eBPF egress (`ct-egress-bpf`), independent of browser ingress.
- UI door: axum on `127.0.0.1:8443`, TLS, `CHAT_UI_DIR=/usr/local/share/op-browser-ui`. It serves only `/`, `/chat` and `/assets/**`; any other path gets an empty `200 application/grpc`. The identity door is `10.0.0.2:8090` inside the container, not the browser UI.

| Container | Runtime | Loopback UI | Asset |
|---|---|---|---|
| kiroween | lxc (`sudo lxc exec kiroween`) | `127.0.0.1:8443` | `start.B3vC46NB.js` |
| Jeremy | incus (`sudo incus exec Jeremy`) | `127.0.0.1:8443` | `start.Bz_1mM2m` |

## Host ports (not the UI)

- `100.96.0.9:8080` — host `op-grpc-bridge` shared browser ingress (`/etc/op-dbus/env/OP_BROWSER_INGRESS_LISTEN`); `100.96.0.9:8085` — its plain-port alias
- `10.0.0.2:8080` and `10.0.0.2:443` — owner relays `opdbus-door-alias-8080`/`-443` to `100.96.0.9:8080`; `10.0.0.2:8085` — relay to `100.96.0.9:8085` (2026-12-02)
- `100.96.0.5:8090` — socat to `10.0.0.2:8090` (control-plane door)
- `100.96.0.5:8443` — incusd

## OpenFlow

`ovsbr0` has `eth0` and its internal port only. One flow: cookie `0`, priority `0`, action `NORMAL`. OpenFlow carries no browser route; browser delivery is by SNI label (owner, 2026-11-27). Do not put `CloudflareWARP` on `ovsbr0`: it is a layer-3 tun, and host egress uses the WARP table (`not from all fwmark 0x100cf lookup 65743`), so bridging it cuts every outbound path. Flow writes go only through the sealed plugins (`openflow`, `ovsdb_bridge`, `rovs_commands`, `rtnetlink`) via zcall. Never `ovs-*` writes.
