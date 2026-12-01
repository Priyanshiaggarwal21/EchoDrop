# EchoDrop release candidate – verification and limitations

## What this package addresses
- Included Windows Electron V8 snapshot assets (`snapshot_blob.bin`, `v8_context_snapshot.bin`) matching the original provided Electron runtime.
- Updated Welcome appears at first launch of this release; clicking the `EchoDrop` wordmark or Settings > Open Welcome page revisits it.
- Global Teams tab, new-team flow, project picker, Join Work, Connect/ChirpPair, and project six-group navigation stay reachable.
- Hidden pages (including the inactive app behind Welcome) are not inadvertently displayed by global CSS.
- Shared warm-mineral-ember light/dark tokens remain applied.
- The launcher attempts the approved online font installation, but never blocks product launch when font CDN is unreachable.

## How to start
1. Extract to a NEW folder (do not overwrite the old extracted package).
2. Open `START_ECHODROP.bat` to build and launch on Windows with Node.js installed.
3. If the build completes but the Electron window does not appear, use PowerShell in the same folder: `npm start -w '@echodrop/desktop'` and send the last error lines.

## Verify in the app
1. Welcome shows the exact three-line headline and dot motif; Enter takes you Home.
2. Top navigation includes Teams, and `+ Start` contains New project, New team and Join existing work.
3. Create a standalone team; verify it does not grant unrelated project permissions.
4. Open a project and verify Overview / Build / Test / Collaborate / Continuity / Delivery navigation.
5. Check Settings > Appearance and both colour schemes; check Settings > Open Welcome page.
6. Open Connect and verify ChirpPair/QR/manual options with no audible autoplay.
7. Check a permitted transfer and a failed/paused transfer before real-world use.

## Evidence boundary
Local source tests can verify code paths and packaging, not reproduce a real Windows Electron GUI, a second device's radio/audio path, or human navigation-speed improvements. The >=25% speed goal requires measured comparable human sessions. This archive is not a security-certified production release.
