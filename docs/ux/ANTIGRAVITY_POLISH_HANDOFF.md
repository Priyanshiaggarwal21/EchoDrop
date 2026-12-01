# Antigravity — scope-limited visual polish handoff

Start **after** Copilot approves the overlay integration and regression audit. Antigravity must work within the same repository branch or a new branch based on the audited state.

## Creative standard

The UI must feel distinctly EchoDrop: premium editorial precision, whitespace, calm interaction, functional animations, real statuses, strong hierarchy. **Navigation simplicity is the USP.** Avoid generic SaaS dashboards, sidebars, waves, ornamental illustrations, neon/glass effects, coloured feature cards, three-card grids, fake data and overlong tours.

## Safe polish tasks

1. Visually review Welcome in real Windows/Electron and narrow browser windows; maintain exact three-line headline, white / true-black outer canvas, right-side dots and immediate Enter/Overview actions.
2. Refine spacing/alignment/typographic optical balance for `WorkspaceApp`, Home, project library, Connect, Share/Receive and Project tools; don't change meaning or accessibility.
3. Inspect the real font availability. IBM Plex Sans and IBM Plex Mono are provisional. Choose a properly licensed self-hosted solution **only after** font comparison and licensing review, or use the readable system fallback. Do not silently add CDN dependency.
4. Render and validate responsive navigation at 360, 390, 768, 1024 and desktop widths; no clipping/overlap, accessible keyboard focus and 200% zoom.
5. Audit hover, pressed, disabled, selected, focus, errors, empty states, interrupted transfer and offline states in both themes. Prefer calm, functional feedback.
6. Align all existing project-tool modules to the new shared tokens without rewriting their service boundaries.
7. Upgrade the planned six-tab project architecture only if actual scope-aware destinations and state restoration can be implemented without hiding or duplicating existing capabilities; otherwise supply an explicit proposal for review.
8. Preserve ChirpPair's explicit permission before audible sound, QR/manual fallbacks, scoped permissions and server-side access checks.

## Do not implement without a separate security specification

- Mock Remember Me/login buttons that don't persist a real authenticated session.
- Google/GitHub/passkey sign-in with no authentication backend.
- Broad rewrites of host IPC, transfer service or recovery service.
- Disabling approval, confirmations for high-risk actions, permission gates or audit logging just to reduce clicks.
- Fake live connections, verified transfers, test reports, activity, testimonials or unimplemented advanced features.

## Required handover output

Provide a file-by-file change list, screenshots of **real builds**, light/dark/mobile accessibility notes, before-and-after usability findings, precise remaining issues, and proof that tests/builds passed. Split required fixes from optional polish and keep the interface straightforward.

## Suggested Antigravity prompt

> Polish the existing EchoDrop UI against docs/ux/ECHODROP_UI_IMPLEMENTATION.md, COPILOT_TEST_AND_AUDIT.md and this handoff. Do not design from scratch or introduce new backend features. Preserve functional behaviour. Prioritize clear top navigation, project continuity, light white and dark true-black modes, refined type, correct responsive layout and genuinely useful feedback for transfers, pairing and testing. No pictures, gradients, glows, waves, sidebar, or generic SaaS design. Show real screenshots and run builds/tests after each incremental change. Clearly identify anything not implemented.
