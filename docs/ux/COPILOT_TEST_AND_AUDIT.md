# EchoDrop UI overlay — Copilot verification checklist

**This checklist should be run on the latest local Windows repository copy after applying the overlay.** Do not casually rewrite desktop/backend files to satisfy UI goals.

## Step 1 — Preserve the baseline

1. Ensure the project root contains `package.json`, `apps/web/src/WorkspaceApp.tsx`, `apps/desktop` and `packages`.
2. Commit or back up current uncommitted work before applying changes.
3. Use the overlay's preflight-verified PowerShell installer; don't blindly merge an older ZIP onto newer source.
4. Check `git status --short` and review the diff of every changed UI file.
5. Keep `.env`, local encrypted state, uploads, test fixtures and native credentials in the existing local installation; don't put them into a new shared ZIP.

## Step 2 — Static checks

```powershell
npm ci
npx tsc --noEmit -p apps/web/tsconfig.json
node --test apps/web/src/command-search.test.mjs apps/web/src/ui-entry.test.mjs apps/web/src/navigation.test.mjs apps/web/src/preview-access.test.mjs
npm run build
```

Run the existing test suites already used for this repository. Track baseline failures separately from changes introduced by the overlay.

## Step 3 — Behavioural checks (real Electron window)

- [ ] New local profile: first-launch Welcome only; headline and primary action visible; Overview works.
- [ ] Click Enter; restart/reload: Welcome does not repeat.
- [ ] Previously saved project route resumes, if the project still exists.
- [ ] Home includes Continue Working, Needs Attention, Quick Actions, Projects and Live Activity.
- [ ] Project creation, seven presets, import existing folder, validation and review remain functional.
- [ ] Home/Share/Receive/Workspace/Projects/Connect/Activity/Settings have consistent discoverable entry points.
- [ ] Ctrl+K searches actions and only local authorized projects; Enter activates, Escape closes; keyboard Tab stays within dialog.
- [ ] Narrow viewport displays compact Menu; no hidden critical action.
- [ ] Light and dark modes retain correct hierarchy; dark outer background is true black.
- [ ] Reduced motion preference remains respected.
- [ ] File Share and Receive still function, including interruption/resume and SHA-256 verification.
- [ ] Host join approval/rejection, QR/manual fallback, existing ChirpPair consent and revocation still work.
- [ ] Project tools, testing flows, recovery, Living Project DNA, permissions and project switching work after app restart.
- [ ] New/archived/unavailable projects show helpful states and do not leak cross-project data.
- [ ] Keyboard focus visible; 200% zoom and narrow screens usable; screen-reader modal and status messaging reviewed.

## Step 4 — Security

- Verify renderer has not gained direct filesystem/Node access or arbitrary IPC endpoints.
- Verify permissions remain enforced in host services, not by conditional rendering alone.
- Verify the search palette does not fetch project names or other private data from a remote guest context.
- Confirm no persistent auth tokens were added to localStorage. `echodrop-welcome-seen-v1` is not a login/session token.
- Confirm no secrets or `.env` have been copied into output artifacts.

## Step 5 — Known validation limitations in the ChatGPT build environment

- TypeScript: `tsc --noEmit -p apps/web/tsconfig.json` passed using global TypeScript 5.8.3 and the provided dependency type definitions.
- Focused tests: 18 passed (`navigation`, `ui-entry`, `command-search`, `preview-access`).
- Additional sampled existing tests: 86/88 passed. Two failures were outside the modified UI: an absent `apps/desktop/test-fixtures/remote-tls/host-cert.pem` fixture in the uploaded ZIP, and an existing `project-registry.test.mjs` expectation mismatch (`no associated folder` vs `Protected collaboration authority required`).
- A test importing esbuild could not run on Linux from Windows-packaged node_modules. The environment expects `@esbuild/linux-x64`; no application-specific conclusion can be drawn from that failure.
- Native Electron UI, responsive screenshots and production Vite build have not been verified in this execution environment. Copilot should verify them on Windows and report evidence, not just claim success.

## Suggested Copilot prompt

> Audit the applied EchoDrop UI overlay against docs/ux/ECHODROP_UI_IMPLEMENTATION.md. Do not rewrite backend/security/transfer/auth/ownership logic. First compare git diff and run TypeScript, build, focused tests and existing regression tests. Then check Electron desktop rendering, first-launch/returning navigation, device pairing, secure scoped transfers, LivePreview, project switching, Testing Lab, recovery and accessibility. Report exact pass/fail evidence and pre-existing baseline issues separately. Apply only minimal fixes supported by test failures. No invented features, no automatic broad refactors.
