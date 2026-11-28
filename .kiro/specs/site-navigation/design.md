# Design: Site navigation

## Overview
Navigation stays inside one page. The URL path is always `/` (or `/chat`, which shows the same page); what changes is the view on the canvas. A small in-memory view state, owned by `ChatCanvas.svelte`, decides which view fills the canvas:

```
view = { kind: 'rendered' }            the chatbot's current spec (default)
     | { kind: 'stand' }               On the stand (AccountabilityView)
     | { kind: 'check', eventId, from } Public check, returns to `from` on close
history = Spec[]                        earlier rendered views, this session, memory only
```

Nothing here is written to browser storage or the URL, so a reload starts at the chatbot's view, as today.

## Components

### Routes
- `ui/src/routes/+page.svelte` stays the only page that mounts the shell.
- Add `ui/src/routes/chat/+page.svelte` that renders the same page component, so `/chat` (served by the door) is not a not-found page. Alternative if the owner prefers: the door stops serving `/chat` (backend change, not here).
- `ui/src/routes/preview/` is unchanged and unlinked.

### Top bar (`TopBar.svelte`)
- Brand becomes a button: sets `view = rendered`.
- New "On the stand" toggle beside the picker toggle: calls `session.selectContext('accountability')` (one `project.select_context` call). Disabled only when `session` is null. While the reported mode is `accountability` it stays enabled with `aria-pressed="true"`, and a press selects the previous mode (kept in memory) to leave.

### Mode to view
- `ChatCanvas.svelte` already reads the mode through the picker. Lift the reported mode (`project.get_context`) into `ChatCanvas` so a mode of `accountability` sets `view = stand` and any other mode sets `view = rendered`. The mode is read, never assumed: if `select_context` fails, the view does not change.

### Nav row
- Unchanged mechanism: the chatbot's spec element keyed `nav` is split out by `splitSpec` and rendered in the bottom row.
- The proposed content (Requirement 3.3) is a renderer instruction for the chatbot, not UI code: offerings from the catalog, then earlier views. Earlier views are offered to the chatbot as titles only; picking one is a local action (`nav.recall`, index) handled in `canvas/actions.ts` that sets the spec from `history` without a backend call.
- Picking an offering is a local action (`nav.ask`, text) that sends a chat turn through the existing `incoming` path.

### Links
- `Link.svelte` narrows `safe` to `/`, `/chat`, `#stand` and `#check:<event_id>`. Anything else renders as text.
- `#stand` and `#check:<id>` are intercepted (click handler, `preventDefault`) and set `view`; the hash is not written to the URL.

### Receipts
- `ReceiptCard.svelte` gains an optional `oncheck(eventId)` prop; when present it shows "Check against the public record". The stand results and chat receipts pass it; `/preview` does not.

### Public check (`ui/src/lib/check/PublicCheck.svelte`, new)
- Input: an event id and hash from the receipt. Rows: receipt to anchored head; for PR 1 records, bundle, revealed field, id link.
- Each row: passed, failed or not checked, with the reason. BAM! only on a real pass.
- Until the chain RPC decision (open question 2), every row is "not checked" with the command-line equivalent named; no RPC is made. This reuses the guard `hire-card.ts` already has (`PUBLIC_WEB3_RPC_URL` unset means no fetch).
- Close returns to `view.from`.

### Focus and announcements
- On every `view` change, focus the view's first heading (`tabindex="-1"`) and update a polite live region with the view's name.

## Correctness properties
1. One view: for any sequence of view changes, exactly one of rendered, stand or check fills the canvas. Validates 4.6.
2. Mode drives stand: after any sequence of reported modes, `view.kind === 'stand'` exactly when the last reported mode is `accountability` and no check is open; while a check is open, a mode change only updates `view.from`. Validates 4.2, 4.2a.
3. Safe links only: for any `href`, `Link` renders an anchor only for `/`, `/chat`, `#stand` and `#check:<digits>`. Validates 1.3, 1.4.
4. Recall makes no call: picking an earlier view makes zero door calls and restores the identical spec. Validates 3.4.
5. Check returns: closing Public check restores `view.from`, which is the view it was opened from unless the mode changed while it was open. Validates 6.5.

## Testing
- `vitest --run` with `fast-check` for properties 1 to 5, in a pure `nav/state.ts` reducer so the Svelte components stay thin.
- `npm --prefix ui run check`.
- Manual: `/` and `/chat` both open the canvas; `/preview` is not linked from anywhere.

## Not in this design
- Publishing a record from the UI (Requirement 7).
- Any change to the door, the skeleton or the sealed surfaces.
