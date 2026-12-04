# Requirements: Site navigation

## Introduction
The navigation the whole site needs: every place a person can be in the subsidiary UI (`ui/`), how each one is reached, and how the way in changes with the session's state. "The site" here is the Svelte 5 static build in `ui/`, served by the container's UI door. It is not 3tched.com and not the Kiroween site.

Written 2026-11-28 from the code at main `8f1d176` and the public-record work in draft PR 1 (`feat/public-record-link`). It adds no surface and no backend method. It builds on `chat-canvas-ui` (shell, Requirements 3, 3a, 6c) and answers that spec's open item 4 ("what the navigation menu lists") with a proposal the owner decides.

Constraints that shape everything below, from existing specs and steering:
- The chatbot is the canvas: there are no predefined screens, and it renders one view at a time for the current turn (chat-canvas-ui 2.8).
- The UI offers only sealed surfaces and never invents one (chat-canvas-ui 3a.4).
- The door serves only `/`, `/chat` and `/assets/**`; any other path gets an empty `200 application/grpc` (`.kiro/steering/network-topology.md`).
- The host handles identity. The UI has no sign-in and no wallet, and must not add either (chat-canvas-ui 10.2).
- Navigation state stays in memory and is never written to browser storage (chat-canvas-ui design open item 3).

## Glossary
- **Route**: a URL path the browser can load directly from the door.
- **Shell control**: a fixed control the UI always draws (top bar, picker drawer, chat dock).
- **Nav row**: the bottom row the sealed skeleton reserves (`builtInSkeleton` slot `nav`); it shows only what the chatbot renders into it.
- **View**: what fills the canvas. Either a chatbot-rendered spec or one of the built-in views below.
- **Built-in view**: a view the UI draws itself from granted reads: On the stand (accountability) and Public check.
- **Session state**: Not connected (no door session), Connected, and the chat mode the backend reports (`project.get_context`).

## Site map (as built, 2026-11-28)
| Place | Kind | Served by the door | Way in today |
|---|---|---|---|
| `/` chat canvas | Route | Yes | Load the site |
| `/chat` | Route (sealed Chat surface path) | Yes | Load it directly; no SvelteKit route matches it |
| `/preview` sample page | Route, dev only | No (direct load fails) | None; type the URL in `vite dev` |
| `/models` (sealed Routable Models surface path) | Surface | No | Fulfilled by the picker drawer instead |
| gRPC Diagnostics (sealed surface) | Surface | No | None; not built |
| Model and mode picker | Shell control (top drawer) | n/a | Top bar toggle and pull tab |
| Chat | Shell control (dock) | n/a | Dock tab, bottom right |
| Nav row | Skeleton slot | n/a | Shown only when the chatbot renders a `nav` element |
| On the stand (accountability search) | Built-in view | n/a | None in the live shell (only in the unused `Shell.svelte`) |
| Hire status card | Component | n/a | Only on `/preview`, off unless `PUBLIC_WEB3_RPC_URL` is set |
| Public check (PR 1: `verifyBundle`, `verifyReveal`, `checkLink`) | Library | n/a | None; no UI yet |
| Publish a record (PR 1) | Script `web3/script/publish-record.sh` | n/a | Command line only |

## Requirements

### Requirement 1: One entry route
**User story:** As a visitor, I want one address that always opens the business, so a reload or a shared link never lands on an empty page.
1. THE UI SHALL treat `/` as its only entry route; every view SHALL be reached inside the shell, not by loading another path.
2. WHEN the browser loads `/chat`, THE UI SHALL show the same chat canvas as `/`, because the door serves that path and the sealed Chat surface names it.
3. THE UI SHALL NOT link to any path the door does not serve. A chatbot-rendered `Link` whose `href` is a path other than `/` or `/chat` SHALL render as plain text, as an unsafe link does today.
4. WHEN a chatbot-rendered `Link` has an `href` starting with `#`, THE UI SHALL treat it as an in-page view request (Requirement 4) and SHALL NOT change the URL path.
5. THE `/preview` page SHALL stay out of every navigation surface and SHALL keep its "sample data, not a real record" banner.

### Requirement 2: Shell controls always reachable
**User story:** As a visitor, I want the chat and the picker to be one press away from anywhere.
1. THE top bar SHALL stay visible on every view and SHALL hold the brand and the model and mode picker toggle.
2. WHEN the user activates the brand, THE UI SHALL return the canvas to the chatbot's current view and close any built-in view.
3. THE chat dock tab SHALL stay visible on every view, above the nav row when the nav row is shown.
4. WHEN the session is Not connected, THE shell controls SHALL still render, the picker controls SHALL be disabled, and the chat SHALL say "Not connected yet", as today.
5. THE UI SHALL keep the user's drawer and dock choices in memory only.

### Requirement 3: The nav row
**User story:** As a visitor, I want a strip at the bottom that shows where I can go next with this business.
1. THE nav row SHALL show only what the chatbot renders into the skeleton's `nav` slot; THE UI SHALL add nothing of its own to it.
2. WHEN the chatbot renders no `nav` element, THE nav row SHALL be absent and give its space to the canvas, as today.
3. THE chatbot SHOULD render into the nav row two groups (owner decision, see Open questions 1):
   a. Offerings: the business's operations from the catalog, runnable ones as actions and ungranted ones as present but not runnable, without naming capabilities (chat-canvas-ui 2.2 to 2.4).
   b. Earlier views: the views rendered in this session, newest first, held in memory only.
4. WHEN the user picks an earlier view, THE UI SHALL show that view again from memory and SHALL make no backend call for it.
5. WHEN the user picks an offering, THE UI SHALL send it as a chat turn, so the chatbot renders the view for it; THE UI SHALL NOT call the operation directly from the nav row.

### Requirement 4: Built-in views and how they are reached
**User story:** As a visitor, I want to question the business about its record and check what it tells me, without knowing where those screens live.
1. THE UI SHALL have two built-in views: On the stand (the accountability search in `ui/src/lib/accountability/`) and Public check (Requirement 6).
2. WHEN the backend reports chat mode `accountability`, THE UI SHALL show On the stand on the canvas; WHEN the mode changes to anything else, THE UI SHALL return to the chatbot's view.
   a. WHILE Public check is open, a mode change SHALL NOT close it; it SHALL only change where Public check returns: On the stand if the mode is then `accountability`, otherwise the chatbot's view.
3. THE top bar SHALL offer an "On the stand" control that selects Accountability mode through `project.select_context`. It SHALL be disabled only when Not connected. WHILE the mode is `accountability`, it SHALL stay enabled and show as pressed (`aria-pressed="true"`), and pressing it SHALL leave Accountability mode by selecting the mode that was set before it.
4. WHEN the user asks about an event in On the stand, THE UI SHALL open the chat dock at normal size and send the question as a turn, as `Shell.svelte` does today.
5. WHEN a chatbot-rendered `Link` or action names `#stand` or `#check`, THE UI SHALL open that built-in view as in 4.2 and 6.1.
6. THE UI SHALL show one view at a time on the canvas, built-in or rendered.

### Requirement 5: Receipts lead to the record
**User story:** As a visitor holding a receipt, I want one press from the receipt to its check.
1. EVERY receipt the UI shows (ReceiptCard, a stand result, a chat receipt) SHALL offer "Check against the public record".
2. WHEN the user presses it, THE UI SHALL open Public check for that receipt's event.
3. THE receipt SHALL show its "On the record" stamp only when its chain head is anchored (chat-canvas-ui 6c.1), never as a placeholder.

### Requirement 6: Public check
**User story:** As anyone, I want to check a receipt or a published record against the public chain and see the result plainly.
1. THE Public check view SHALL check a receipt against its anchored head (receipt-anchoring) and, once PR 1 lands, a published record's bundle, revealed field and id link (`verifyBundle`, `verifyReveal`, `checkLink`).
2. THE view SHALL show each check as passed, failed or not checked, with the reason; BAM! SHALL show only on a real pass (chat-canvas-ui 8.2).
3. THE view SHALL show only what the public chain and the receipt carry; it SHALL NOT show withheld fields or capability names.
4. WHILE the owner has not decided whether the browser may read a chain RPC (Open questions 2), THE view SHALL render as present but not runnable, and SHALL say the check runs with `web3/script/verify-receipt.sh` or `verify-record.sh`.
5. WHEN the user leaves Public check, THE UI SHALL return to the view it came from, as changed by any mode change while it was open (4.2a).

### Requirement 7: Publishing stays off the nav
**User story:** As the owner, I want publishing to the public chain to need an explicit, approved step.
1. THE UI SHALL NOT offer publishing a record from any navigation surface.
2. IF publishing is later offered in the UI, THEN it SHALL be a chatbot-rendered action that goes through the propose and approve flow (chat-canvas-ui 5.3), never a nav link.

### Requirement 8: Sealed surfaces
1. THE Routable Models surface (`/models`) SHALL be fulfilled by the picker drawer and SHALL NOT become a route.
2. THE gRPC Diagnostics surface SHALL be left out until the UI can render its purpose (chat-canvas-ui 3a.3).
3. WHEN `chat_router.ListUiSurfaces` returns a surface the UI does not know, THE navigation SHALL be unchanged.

### Requirement 9: Accessibility
1. THE top bar SHALL be a `header`, the canvas a `main`, the nav row a `nav` labelled "Navigation", and the chat dock an `aside` labelled "Chat".
2. WHEN the view changes, THE UI SHALL move focus to the new view's heading and announce its name.
3. EVERY navigation control SHALL be reachable by keyboard in visual order; Escape SHALL minimize the chat dock, as today.
4. Pressed and current states SHALL use `aria-pressed` or `aria-current`, not colour alone.

## Navigation by state
| State | Top bar | Picker | On the stand control | Chat dock | Nav row | Canvas |
|---|---|---|---|---|---|---|
| Not connected | Shown | Disabled | Disabled | "Not connected yet" | Absent | Empty |
| Connected, any mode but Accountability | Shown | Enabled; no Personal for a subsidiary | Enabled | Live | Chatbot's, if any | Chatbot's view |
| Connected, Accountability | Shown | Enabled | Pressed | Live | Chatbot's, if any | On the stand |
| Public check open | Shown | As above | As above | Live | As above | Public check |
| Chain RPC not allowed (today) | n/a | n/a | n/a | n/a | n/a | Public check present, not runnable |

There is no signed-in or wallet state in the UI: the host handles identity, and the browser holds no keys.

## Gaps found (2026-11-28)
1. On the stand has no way in. `ChatCanvas.svelte`, the shell `/` uses, never mounts `AccountabilityView`; only `Shell.svelte` (`ui/src/lib/shell/Shell.svelte:37`) has the "On the stand" tab, and nothing imports `Shell.svelte`. The video shot list (1:50) needs it.
2. `Shell.svelte` and `NavMenu.svelte` are unused, and `NavMenu.svelte` renders only a "Views" heading. chat-canvas-ui task 6.1 still names `Shell.svelte` as the shell.
3. `/chat` is served by the door but no SvelteKit route matches it. With `fallback: 'index.html'` the client router most likely shows its not-found page there (inferred from the config; not run).
4. `/preview` has no way in, and a direct load is refused by the door; inside the app, a client-side link to it would still work, so it must stay unlinked.
5. Chatbot-rendered `Link`s allow any `/` or `#` href (`ui/src/lib/canvas/registry/Link.svelte:5`). A `/x` link is client-routed to a not-found page; a reload of it gets the door's empty gRPC reply. `#` links do nothing, because nothing reads the hash.
6. Public check has no UI: PR 1 adds the library only, and ReceiptCard has no check action (chat-canvas-ui 6c.4 is unmet).
7. The hire status card is reachable only on `/preview`, behind the open chain RPC decision.
8. The sealed `/models` and gRPC Diagnostics surface paths are neither routes nor served by the door.

## Open questions (owner)
1. What the nav row lists (chat-canvas-ui open item 4): offerings, earlier views, or both. Proposed: both, offerings first.
2. Whether the browser may read a chain RPC for Public check and the hire card, or the check goes through a sealed method on the door. Until decided, Public check is present but not runnable.
3. How On the stand is reached: tied to Accountability mode with a top-bar shortcut (proposed), or a separate tab as in the unused `Shell.svelte`.
4. Whether `/chat` stays a second entry (proposed, Requirement 1.2) or the door stops serving it.
5. Whether to delete `Shell.svelte` and `NavMenu.svelte` once Requirement 4 is built.
