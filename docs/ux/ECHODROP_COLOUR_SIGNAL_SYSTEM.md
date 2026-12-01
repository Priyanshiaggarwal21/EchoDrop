# EchoDrop Signal System — implemented palette and usage contract

## Purpose

Color is a secondary recognition aid, not a substitute for labels, icons, project/team identifiers, or authorization checks. The goal is faster recognition of **context → action → state**. The user-facing research target (for example, 25% lower navigation time) is a **target**, not an achieved benchmark.

## Locked design roles for this edition

| Role | Light | Dark | Meaning |
| --- | --- | --- | --- |
| Outer background | `#FFFFFF` | `#000000` | White / true black outer frame |
| Working canvas | `#F6F3EF` | `#11100F` | Distinct working depth |
| Panel | `#FFFFFF` | `#1D1B19` | Readable cards/dialogs without colored feature canvases |
| Raised/hover surface | `#FFFFFF` / `#EEE8E1` | `#252220` / `#2F2A26` | Secondary depth, not extra brand colors |
| Body text | `#24211F` | `#F3EDE6` | Main content |
| Secondary text | `#605954` | `#C2B5A8` | Supporting content |
| Ember accent | `#8B452C` | `#F2B29A` | Primary action, active tab underline, progress, and focus |
| Selection surface | `#F6E5DD` | `#36251E` | Quiet, selected project/choice background |
| Success | `#156F50` | `#8ADDAC` | Completed / verified, with text |
| Warning | `#82561B` | `#FFD099` | Interrupted / pending, with text |
| Danger | `#AE2C4A` | `#FF99A9` | Failure / destructive action, with text |

## Where colours remain the same vs different

- **Same family across all six Workspace sections:** primary actions, default text, neutral components, tabs, transfer progress and keyboard focus. No rainbow coding for Build/Test/Collaborate/Continuity/Delivery.
- **Different treatment by function:** context is a neutral labeled selector; active location has a restrained underline; primary next action uses solid accent; pending, successful and failed work use their own semantic colours plus explicit text. Do not use identical dominant fills for all three.
- **Different depths between Home/workspace/popovers:** light uses white and warm ivory, dark uses true-black outer canvas and charcoal working/panel surfaces. Different shades convey depth, not different section identities.
- **Dark and light roles match, literal values do not:** foreground and status colours are tuned for each background, not copied verbatim.
- **Legacy transfer/testing and bronze variables:** remain as compatibility aliases; do not reintroduce special purple/green feature themes. Decorative bronze must never stand for warnings.

## Contrast and acceptance

- W3C WCAG 2.2: text 4.5:1 for normal text; key non-text UI boundaries and focus cues 3:1; no information conveyed by hue alone.
- New colour-system tests check the core theme pairs; comprehensive screen-reader, screenshots, color-vision simulations, real-device rendering, and end-to-end usability tests remain outstanding.
- Compare first-correct-action time, wrong-first-selection, and completion across matched tasks with the neutral baseline. **Do not claim an improvement percentage without real participants and data.**
- Instrument Sans / Newsreader / IBM Plex Mono typography roles are unchanged by this palette work.

References: [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/); [GitHub Primer Color Usage](https://primer.style/product/getting-started/foundations/color-usage/).
