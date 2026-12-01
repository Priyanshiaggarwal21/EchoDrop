# EchoDrop · UI/UX implementation baseline

**Scope:** React/Vite/Electron-connected renderer only. Updated against the uploaded source snapshot on 1 November 2026. This is an incremental UI delivery, not a claim that every future capability in the master vision is implemented.

## Design philosophy

Powerful underneath. Effortless on the surface. The interface should be predictable before it is impressive. Preserve feature state, permissions and the existing desktop service boundary. No new framework or remote dependency was introduced.

### Decisions represented in this update

- **First launch:** the restrained typography-led introduction presents the exact headline `Your team. / Your space. / No distance between ideas.`, an immediate **Enter EchoDrop** action, optional **Overview** and non-decorative dots. No waves, galleries, artificial statistics or product images.
- **Returning launch:** users who already entered bypass the introduction. The last validated local project route is restored where available. The `echodrop-welcome-seen-v1` key controls *only the introduction*, not account sessions or permissions.
- **Navigation:** one stable full-width top bar, no sidebar; Home, Share, Receive, Workspace and Projects entry. Connect/Activity/Settings remain discoverable via utilities, narrow-screen Menu and search.
- **Home:** Continue Working takes priority; Needs Attention surfaces genuine pending device approvals and failed/interrupted transfers. Below are Quick Actions, the project library (recently updated first) and Live Activity.
- **Search:** Ctrl/Cmd+K search over core actions and the project names returned from the current authorized desktop registry. Search doesn't fetch private names from a LAN host. The results open existing destinations rather than creating duplicate workflows.
- **Appearance:** light has a white outer canvas and soft inner surface; dark has a true-black outer canvas with near-black inner layers. IBM Plex Sans/Mono are preferred in CSS with platform-local fallbacks. Fonts are not fetched from the internet or bundled. The exact typeface and accent remain subject to actual rendered evaluation.
- **Semantic colours:** neutral-led foundation with role-defined accent, transfer, testing, warning and danger tokens. No decorative feature cards.
- **Accessibility:** focus indicator, keyboard search navigation, reduced motion, readable size and responsive navigation. WCAG 2.2 AA is an evaluation target, not a certification claim.
- **Preservation:** all existing services, IPC, transfer, pairing, testing, recovery, ownership and collaboration logic remain unchanged by this overlay.

### Source changes

Existing files modified:
- `apps/web/src/WelcomePage.tsx`
- `apps/web/src/welcome.css`
- `apps/web/src/WorkspaceApp.tsx`
- `apps/web/src/ProjectHub.tsx`

New UI files:
- `apps/web/src/design-system.css`
- `apps/web/src/CommandPalette.tsx`
- `apps/web/src/command-search.mjs`, `command-search.d.mts`, `command-search.test.mjs`
- `apps/web/src/ui-entry.mjs`, `ui-entry.d.mts`, `ui-entry.test.mjs`

## Exact current UX flows

**First launch** → Welcome → Enter EchoDrop → Home → Create project / Connect / Share.

**Returning launch** → restore locally saved intro flag → Home or validated previous project route → Continue working. This does not extend expired host member sessions.

**Create project** → Existing form with seven project types → choose new/import → enter details → review → create → Project overview. Existing validation, registry and file-selection handling are preserved.

**Project** → existing Overview / Project tools / Teams & people / Collaboration paths. Rich tooling (testing, continuity, evidence, delivery and recovery) remains inside existing Project tools. Do not present a six-tab mock hierarchy until every section has working, scope-correct routes.

**Share / Receive** → existing OmniDrop, secure project tools, verification and transfer states. The overlay does not replace transfer transport or service contracts.

**Connect** → existing host QR/manual/ChirpPair invitation, host approval and device management. Actual join/revocation must continue to be validated in the service layer.

**Find anything** → Search control or Ctrl/Cmd+K → type destination/project → press Enter or click → existing route. Escape closes. Mobile has a Menu fallback.

**Needs Attention** → real pending approval or failed/interrupted transfer → Connect or Activity. This surface never fabricates a completed transfer or an online session.

## Explicitly not implemented here

1. **Remember Me / online login:** current app has a local host/device/session model, not a product account login screen. Persisting an authentication session until Sign Out cannot safely be delivered as a renderer-only checkbox. This requires a separate backend/IPC identity, key storage, revocation and expiration design. Never mislabel the `welcome-seen` flag as an authentication credential.
2. **Six project-scoped tabs** (Overview, Build, Test, Collaborate, Continuity, Delivery) are a validated *information architecture direction*, but current live routes are four sections plus in-page Project tools. Implement only after scoped module navigation and deep-link state are wired without duplicate or dead destinations.
3. **All future roadmap modules** are not automatically complete just because the UI reference groups them.
4. **Production OAuth/passkeys, real-device interoperability, installed Windows application and UI screenshots** require separate verified implementation/tests.
5. **Entire WCAG conformance** requires keyboard, screen-reader and visual checks on the running app.

## Research basis

- Nielsen Norman Group — usability heuristics: https://www.nngroup.com/articles/ten-usability-heuristics/
- React — preserving and resetting state: https://react.dev/learn/preserving-and-resetting-state
- React — managing state: https://react.dev/learn/managing-state
- W3C — WCAG 2.2: https://www.w3.org/TR/wcag/
- Electron — security practices: https://www.electronjs.org/docs/latest/tutorial/security/

The principles above are established design guidance. Font and hex selections are design hypotheses, not empirically proven developer favourites.
