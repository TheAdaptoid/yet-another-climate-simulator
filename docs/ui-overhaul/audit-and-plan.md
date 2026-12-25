# Climate simulator UI overhaul

**Review proposal.** The mockup is a separate, fixed-run prototype. The live app
is unchanged. Confirm the visual direction and feature scope before
implementation.

## Audit verdict

**Needs an overhaul.** The simulator faithfully renders its model. The interface
gives the four settings, playback mode, and replay button the same weight; it
leaves the map's most important interpretation rule out of the visible legend.

| Dimension                |     Score | Finding                                                                                                        |
| ------------------------ | --------: | -------------------------------------------------------------------------------------------------------------- |
| Accessibility            |       2/4 | Native controls and a canvas description; no usable pause or completion status.                                |
| Performance              |       3/4 | Memoized terrain and dirty-rectangle painting; full sweep preparation blocks the UI thread.                    |
| Responsive design        |       2/4 | The layout wraps, but grouped settings, compact native inputs, and a heading-free page make it harder to scan. |
| Theming                  |       2/4 | Native light/dark styling works as a base; custom surface, focus, and semantic color tokens are missing.       |
| Implementation integrity |       2/4 | The map is real and reproducible, but the visible legend does not communicate how to interpret it.             |
| **Total**                | **11/20** | **Significant work needed.**                                                                                   |

Source audit by two GPT-6 Luna reviewers and the lead. The Impeccable detector
reported no mechanical findings in `src/`. The ratings are source-based; they do
not establish WCAG conformance or device performance. Priority counts: 0
blocking (P0), 2 major (P1), 5 minor (P2).

| Priority | Evidence                                                        | Impact and proposed fix                                                                                                                                                                                                                                                                                                                                                               |
| -------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1       | `App.tsx:31–36,236–250`; `MapCanvas.tsx:114–119`                | Only the screen-reader description explains that colors are relative. A sighted user could read a darker pixel as a fixed amount or compare colors across seeds. Put the ramp, its endpoints, and the per-run explanation next to the map. Show a plain-language result when no land receives rain.                                                                                   |
| P1       | `App.tsx:181–214`; `MapCanvas.tsx:54–75`; `usePlayback.ts:1–53` | Choosing Real-time starts motion immediately, with no pause, and the 2048-cell sweep can last over 20 seconds. Keep Instant as the default; provide pause/resume and a direct route to the final result. With reduced motion, show the final map first and require a separate Play action to start or restart motion. Announce meaningful transitions without announcing every frame. |
| P2       | `App.tsx:69–225`; `styles.css:11–15,39–57`                      | There is no visible page heading or workflow hierarchy. Settings and playback wrap into the same row group. Lead with the map, move settings into a titled panel, and keep playback with the output. Check 320px widths, browser zoom, tab order, and touch hit areas.                                                                                                                |
| P2       | `App.tsx:94–133,136–168,216–224`; `README.md:72–84`             | Sea level lacks a visible unit and “Dump rate” hides its threshold behavior. The seed field already has an associated error and an active-seed readout, but the error does not explain why the map stays the same. Add `m`, one short explanation of the multiplier, and state that the last valid seed is still in use.                                                              |
| P2       | `MapCanvas.tsx:36–39,80–119`                                    | The marker has no equivalent playback status, and a missing canvas context silently leaves a blank stage. Give the map a concise text summary, expose run start/pause/finish as status text, and show an explanatory fallback if canvas is unavailable.                                                                                                                               |
| P2       | `MapCanvas.tsx:45–74`; `App.tsx:65–66,105–107,148–156`          | The ref builds both pixel buffers in Instant, and Real-time constructs `ImageData` per frame. Rapid valid input can also trigger repeated sweeps. Reuse the revealed `ImageData`, skip the dry buffer in Instant, then profile max-size input and replay before deciding on a worker. Runtime impact is unmeasured.                                                                   |
| P2       | `styles.css:1–5,29–33,59–64,107–111`; `MapCanvas.tsx:96–100`    | Native theming covers the basics, but independently chosen colors and compact input hit areas leave little control over contrast and touch sizing. Implement semantic tokens and visible focus; verify text and control contrast in the shipped theme.                                                                                                                                |

Keep the deterministic terrain, last-valid-seed behavior, labeled native inputs,
square map, canvas description, dirty-rectangle updates, and visibility-aware
playback cleanup.

## Proposed direction: field recorder

The map takes the first and largest space. A left-to-right registration line
connects the storm front to a measured progress strip. Under the map, the
rainfall key explains what the user is seeing. Run settings sit beside the map
on wide screens and immediately below it on narrow screens. One expandable
explanation covers the toy model's main rules.

The mockup is a single example run with a proposed map palette. It opens partway
through a sweep to show the signature interaction. The live app would still open
in Instant mode. The prototype shows the proposed setting controls as disabled
because its example run is fixed. The proposed palette changes presentation
only; the example terrain and per-cell rain come from the existing engine.

### Approaches considered

- **Field recorder (proposed):** give the map and its moving front a shared
  frame; the settings remain close without competing for attention.
- **Guided exhibit:** tell the story in stages, from terrain to rain. Clear for
  a demo but demands extra steps on repeat visits.
- **Settings-first dashboard:** keep all parameters in the first reading path.
  Useful for repeat experiments but weaker for a curious first-time visitor.

## Implementation sequence after approval

- [ ] **Rebuild the workspace and settings.** In `src/ui/App.tsx` and
      `src/styles.css`, establish the map-first reading order, responsive
      settings panel, active-seed readout, visible focus, and field-level
      guidance. Keep the size choices, random seed, validation, and simulation
      settings working through their existing entry points. Check common and
      extreme seed values, repeated random draws, keyboard order, and 320–1440px
      layouts.
- [ ] **Make rainfall legible.** Update `src/ui/MapCanvas.tsx`, the legend in
      `src/ui/App.tsx`, and palette handling in `src/core/colors.ts` only if the
      proposed palette is approved. Keep the text and rendered endpoints in
      sync. Verify cases with no land and no land rain, and the difference
      between unrevealed land and a revealed dry cell.
- [ ] **Add the playback strip.** In `src/ui/usePlayback.ts`,
      `src/ui/MapCanvas.tsx`, and `src/ui/App.tsx`, add progress, pause/resume,
      replay, and show-result. Handle changes to settings during playback,
      cleanup on remount, hidden tabs, completion, and reduced motion. Preserve
      the 10 ms per column cadence and verify with timestamp-driven frame tests.
- [ ] **Profile and verify.** Reuse prepared pixel data where possible. Profile
      rapid setting changes and replay at 1024 and 2048 cells before adding any
      worker complexity. Run the repository's format, lint, type, coverage, and
      production build checks. Verify the approved layout, focus, motion
      preferences, and map fallback in a browser.

The approval questions are whether the map-first layout and field-recorder
palette fit, and whether pause/resume and a visible progress strip belong in the
first release. The simulator's rainfall rules and seed determinism are out of
scope for the overhaul.
