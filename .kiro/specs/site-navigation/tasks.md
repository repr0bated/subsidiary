# Tasks: Site navigation

Spec only as of 2026-11-28; nothing below is built. Tasks 4 and 6 wait on owner decisions (requirements.md open questions 1 and 2).

- [ ] 1. View state reducer `ui/src/lib/nav/state.ts` (rendered, stand, check, history in memory) with property tests 1, 2 and 5
  - _Requirements: 4.2, 4.6, 6.5_
- [ ] 2. On the stand way in: lift the reported mode into `ChatCanvas.svelte`, mount `AccountabilityView` for `accountability`, add the top-bar "On the stand" control and make the brand return to the rendered view
  - _Requirements: 2.1, 2.2, 4.2 to 4.4_
- [ ] 3. `/chat` route rendering the same page as `/`
  - _Requirements: 1.2_
- [ ] 4. Nav row content: chatbot instruction for offerings and earlier views; local actions `nav.recall` and `nav.ask`; property test 4 (waits on open question 1)
  - _Requirements: 3.3 to 3.5_
- [ ] 5. `Link.svelte`: narrow safe hrefs; intercept `#stand` and `#check:<id>`; property test 3
  - _Requirements: 1.3, 1.4, 4.5_
- [ ] 6. Public check view and the ReceiptCard "Check against the public record" action; not runnable until open question 2 is decided
  - _Requirements: 5, 6_
- [ ] 7. Focus and live-region announcement on view change; landmark labels checked
  - _Requirements: 9_
- [ ] 8. Owner decision: retire `Shell.svelte` and `NavMenu.svelte` once task 2 is done; update chat-canvas-ui task 6.1
  - _Requirements: open question 5_
