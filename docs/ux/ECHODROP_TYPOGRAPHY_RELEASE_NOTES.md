# EchoDrop Typography — Implementation and Verification

## Approved design roles

| Role | Type family | Intended use |
|---|---|---|
| Interface | Instrument Sans | All application UI, navigation, buttons, form labels, project/team names, controls, dashboards |
| Editorial | Newsreader | Welcome/Overview orientation display headings only |
| Technical | IBM Plex Mono | Hashes, project paths, code, receipts, logs, machine identifiers |

Size guidance: body 15px, input 14–16px, supporting details 13–14px, eyebrows 12px, controls 14–15px, section titles 20px, page titles 28–34px, Welcome display responsive 48–88px. Regular 400 for prose, Medium 500 for labels and item names, Semibold 600 for decisions and headings, Bold 700 sparingly. Do not shrink error messages and form labels just to fit a layout.

The app uses `--font-ui`, `--font-display`, and `--font-technical` tokens. Styles previously declaring Georgia/Palatino/Segoe/Consolas explicitly in multiple application modules were migrated to those roles. The same roles work in light/dark themes, with neutral navigation and semantic status colors.

## Local first-run typography setup

`START_ECHODROP.bat` now runs `node scripts/install-fonts.mjs` before the TypeScript/Vite build. The script uses the official Google Fonts CSS and restricted `fonts.gstatic.com` WOFF2 endpoints to install approved fonts **on the user's machine**; it validates WOFF2 and SHA-256 digests, and caches them for subsequent offline starts. The installed fonts are processed into the desktop frontend by Vite with relative URLs, and served by the trusted HTTPS join page using a strict `/font-assets/<digest>.woff2` route and same-origin CSP.

The Windows x64 release produced by `npm run package:windows` includes the approved WOFF2 files and their SIL Open Font License notices from `scripts/font-licenses/`. Its first launch works offline. Source checkouts continue to use the font setup command above. Extract the release to run it portably, or run its `Install-EchoDrop.ps1` to verify and install into a new per-user folder. The release and installer are unsigned.

Manual repeat: `npm run setup:fonts` from the repository root.

## Verified here

- TypeScript compile (`tsc --noEmit`) passed.
- CSS parser successfully parsed all 15 styling files.
- 31 targeted navigation, color and typography tests passed.
- Font installer parsing, supported asset origin, and WOFF2 validation unit tests passed.

## Not verified in this environment

- Downloading the actual fonts from Google Fonts (this container has no internet access).
- Running real Windows Electron UI, browser join with the installed fonts, complete screen-reader and visual regression checks.
- Real-user navigation improvements. The proposed 25% benchmark is a target, not a measured result.
- Cryptographic host authority migration and original-authority disaster recovery remain separate incomplete backend capabilities.

Do not call the developer ZIP a signed Windows installer or a complete release certification.
