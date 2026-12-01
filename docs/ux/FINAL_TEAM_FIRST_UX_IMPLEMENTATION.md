# EchoDrop — Team-first UX delivery and validation

7 November 2026. This is a source-level implementation record. It is not a certified production release or evidence of a 25% real-user navigation speed improvement.

## Design and product decisions preserved

- Project-first, team-aware navigation, full-width top bar, no permanent sidebar.
- Context-First Home and the six approved project groups: Overview, Build, Test, Collaborate, Continuity, Delivery.
- The global `+ Start` entry exposes New Project, New Team, Join Existing Work. Direct Home and command-search entries lead to the same routes.
- ChirpPair/QR/manual belong to device enrollment, distinct from team or project invitations. Existing signed enrollment and host approval remain mandatory.
- Instrument Sans, Newsreader, IBM Plex Mono typography roles are preserved, as is the Warm Mineral Ember semantic colour design. No font binaries are embedded in the ZIP; the approved launcher fetches fonts once from official sources, checks their WOFF2 format and caches them locally.

## Changes in this release

1. **Create Team before Project:** The existing collaboration store has native-only, atomic, idempotent `createStandaloneTeam` and `nativeTeamDirectory` operations. Teams have their own durable owner and can exist without project associations. Linking a team to a project requires the existing project/team manager authorization. Association is not a membership or content authorization grant.
2. **Global Team directory:** Lists local accessible teams, associated projects, searchable names, and an explicit link-to-project operation. Does not expose remote members or other project data without authorization.
3. **Join Existing Work route:** Separates certificate-authenticated project/team invitations from device pairing. Secure project/team inbox uses the existing verified remote-collaboration flow and its local identity constraints; no cloud or automatic import is claimed.
4. **Navigation and discoverability:** Global Start and Teams destinations, matching Home entry points, command palette shortcuts, keyboard project switch navigation, and preserved project context between global screens.
5. **Draft safeguards:** Global navigation actions and History Back trigger existing unsaved-edit confirmation; old project scopes are not attached to new team/project writes.
6. **Benchmark evaluator:** `scripts/evaluate-navigation.mjs` compares anonymous baseline/improved CSV exports and prints median timings, success rates, sample sizes and a provisional 25% target result. Without independently collected user data it reports no achievement.
7. **Tests:** Native authorization and idempotency tests for independent teams, navigation route regression, command search, and offline benchmark parsing/statistics.

## Security and scope

- The browser cannot call native Team Directory operations. IPC verifies a trusted local renderer; identities are determined in the main process.
- Team creation neither enrolls a project member nor broadens invitation/transfer permissions.
- Team-to-project association retains existing owner/admin requirements.
- Project/team invitation acceptance still requires an existing local project identity and verified host certificates. A fully account-independent global acceptance protocol would require additional architecture and is not simulated here.
- Real host-authority migration, rollback-resistant distributed fencing and original-host authority recovery are still not implemented. Do not weaken security barriers to claim them complete.

## Evidence — how to test on Windows

From the extracted `EchoDrop` folder, run `VERIFY_ECHODROP_WINDOWS.bat`. For the manual pilot, open `START_ECHODROP.bat`, create a team before a project, create a project, link the team, switch project, open Join Existing Work, then find ChirpPair in Connect.

For navigation speed, export the local benchmark CSV from Settings in baseline and improved versions. Then run:

`node scripts/evaluate-navigation.mjs baseline.csv improved.csv`

Use comparable tasks and order-balanced testers. The output is descriptive, not proof of causality. Wrong-scope errors, draft loss, qualitative task success and accessibility still require separately observed checks.

## Acceptance limitations

The attached development environment is Linux, while Electron and the ZIP dependencies are for Windows. TypeScript and selected pure JS/IPC suites were checked here. Windows Electron startup, installed font rendering, native dialogs, physical Android/ChirpPair audio, Wi-Fi/LAN interruptions, screen-reader and 200% zoom acceptance cannot be certified from this environment.
