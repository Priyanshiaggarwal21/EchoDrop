# EchoDrop — Research-backed UX integration and release review

Updated 7 November 2026. This is a source-level delivery note, **not** a claim of production readiness or a measured 25% navigation-time improvement.

## Locked UX principles

- Project-first, team-aware, action-oriented. Keep current project identifiable in the top navigation, without adding a sidebar.
- Multiple teams can be associated with one project. **Team association is not a project authorization grant.** Team roster navigation must never silently change the security scope of files, invitations or transfers.
- Preserve the six groups: Overview, Build, Test, Collaborate, Continuity, Delivery. Command search accelerates discovery but does not replace visible routes.
- Project creation should require the minimum viable information and open the project immediately. Folders, descriptions, team invites and devices are optional until relevant.
- Keep ChirpPair accessible under Connect, with explicit audio permission and QR/manual fallback.
- Signal-based colour roles: one consistent action accent, neutral location/selection cues and semantic success/warning/danger. Existing blue values remain provisional until palette approval.
- Locked typography roles: **Instrument Sans** for application UI, **Newsreader** for Welcome display, **IBM Plex Mono** for technical identifiers/logs. Their installed local availability must be checked. For privacy and offline reliability, no CDN dependency is introduced; OS fallbacks render if a font is absent.

## Implemented in this update

- Compact searchable project switcher in the global header; recent five projects, other projects, pinned ranking and current-selection label.
- Project selection rechecks the desktop's current project registry and skips archived projects. The former team/context does **not** carry into a different project. A remembered section may be restored; service-side authorization remains authoritative.
- Unsaved Create Project / project-details edits request confirmation before a project switch; transfers stay bound to the original project.
- Create Project simplified: Name and type up front, optional folder/description under More options; create once and enter Overview directly. Existing imports still require a selected folder.
- Project screen shows the accessible associated teams and permits direct navigation to a selected team roster. This is a roster **view**, not a security scope change.
- Command palette includes project-scoped tools only for a project present in its authorized local registry snapshot; all tools retain normal service-side access checks.
- Accessible text/type-role hierarchy, keyboard focus, responsive project controls and no new decorative images or six-colour tabs.
- Settings: opt-in, local-only navigation efficiency timing, bounded to 200 anonymous numeric samples retained for at most 30 days, and CSV export/clear. No project identifiers, titles, file content or secrets are stored in the metric.

## What remains unproven or intentionally unchanged

- No real user benchmark has been performed. Targets are **>=90% first-attempt task success**, **>=25% lower median navigation time vs a matched baseline**, zero wrong-scope writes, zero lost drafts in defined tests. These are targets, **not findings**.
- TypeScript and focused pure-module tests passed. Full web/LAN production builds require environment-matching native esbuild/rollup binaries. The uploaded archive contained Windows native dependencies, which are not runnable on this Linux verification host.
- Electron Windows runtime, physical Android/audio pairing, physical LAN and complete accessibility acceptance were not executed here.
- An independently usable **team-first global creation screen** and a unified **project/team invitation acceptance entry point** remain unimplemented; the existing backend currently creates/associates teams through an authorized project and handles remote invitations inside the existing collaboration flow. Do not simulate standalone teams or conflate device onboarding with project membership.
- Host cryptographic authority rotation, rollback-resistant distributed fencing and original-authority recovery are still security-blocked capabilities, unrelated to this UI change.
- The exact brand palette and practical font rendering still require screen-level approval; no new font binaries are distributed in this package.

## Research and testing basis

- W3C WCAG 2.2: https://www.w3.org/TR/WCAG22/ (resize text, reflow, focus, use of colour, contrast)
- NN/g progressive disclosure and navigation guidance: https://www.nngroup.com/articles/progressive-disclosure/ ; https://www.nngroup.com/articles/ia-vs-navigation/
- GitHub Primer typography and semantic-colour roles: https://primer.style/
- IBM Carbon type scale and roles: https://carbondesignsystem.com/guidelines/typography/overview/
- Linear multi-team projects: https://linear.app/docs/projects

### Proposed validation protocol

1. On the unchanged baseline and improved version, assign matched scenarios: create a project, switch among five projects, find a test run, open Connect/ChirpPair, find a project recovery action, and locate the selected team roster.
2. Counterbalance order and comparable projects to avoid practice effects.
3. Record median time to first correct action, completion rate, wrong turns, and wrong-project/team mistakes. Don't mix qualitative exploration with a quantified performance claim.
4. Pilot with 5–8 developers to discover problems; follow with an appropriately sized quantitative comparison before publishing a percentage claim.
5. Verify keyboard-only use, 200% text resize, 320px equivalent reflow, screen readers, high contrast and both themes.

## Scope hygiene

The uploaded archive contained `.git`, Windows `node_modules`, generated uploads and local artifacts. The source ZIP excludes local Git history, native dependencies and generated uploads. The optional Windows-dependency ZIP retains the user's uploaded Windows dependencies but excludes `.git` and generated uploads. Backends and approved UI flows are preserved from the uploaded repository rather than replaced with a generic demo.
