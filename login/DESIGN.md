---
name: RallyVT Collegiate Modern
source:
  tool: Google Stitch
  project: RallyVT Onboarding Wireframe Flow
  projectId: '891617309698582319'
  designSystem: assets/341291ef540b41b9ba07977316850ea3
  extracted: 2026-10-13
colors:
  # Brand anchors (seed colors)
  chicago-maroon: '#861F41'
  burnt-orange: '#E5751F'
  hokie-stone: '#75787B'
  # Material roles
  primary: '#67022b'
  on-primary: '#ffffff'
  primary-container: '#861f41'
  on-primary-container: '#ff99b0'
  primary-fixed: '#ffd9df'
  primary-fixed-dim: '#ffb1c1'
  on-primary-fixed: '#3f0017'
  on-primary-fixed-variant: '#851e40'
  inverse-primary: '#ffb1c1'
  secondary: '#994700'
  on-secondary: '#ffffff'
  secondary-container: '#ff8933'
  on-secondary-container: '#662d00'
  secondary-fixed: '#ffdbc8'
  secondary-fixed-dim: '#ffb68a'
  on-secondary-fixed: '#321300'
  on-secondary-fixed-variant: '#743500'
  tertiary: '#003a17'
  on-tertiary: '#ffffff'
  tertiary-container: '#005424'
  on-tertiary-container: '#7ec78a'
  tertiary-fixed: '#a9f4b3'
  tertiary-fixed-dim: '#8dd799'
  on-tertiary-fixed: '#00210a'
  on-tertiary-fixed-variant: '#005323'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  surface: '#f7f9fd'
  surface-dim: '#d8dadd'
  surface-bright: '#f7f9fd'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f4f7'
  surface-container: '#eceef1'        # value rendered in screens (design doc lists #F3F4F6)
  surface-container-high: '#e6e8eb'
  surface-container-highest: '#e0e3e6'
  surface-variant: '#e0e3e6'
  on-surface: '#191c1e'
  on-surface-variant: '#564245'
  inverse-surface: '#2d3133'
  inverse-on-surface: '#eff1f4'
  outline: '#897175'
  outline-variant: '#dcc0c4'
  surface-tint: '#a43757'
  background: '#f7f9fd'
  on-background: '#191c1e'
  # Custom semantic tokens
  foreground-primary: '#1F1F1F'
  foreground-secondary: '#555555'
  surface-base: '#FFFFFF'
  surface-subtle: '#F8F9FA'
  surface-well: '#F3F4F6'
  border-hokie-stone: '#75787B'
  border-subtle: '#E5E7EB'
  primary-pressed: '#6E1834'
typography:
  fontFamily: Inter
  weights: [400, 500, 600, 700]
  display:     { fontSize: 30px, fontWeight: '700', lineHeight: 36px, letterSpacing: -0.02em }
  headline-lg: { fontSize: 24px, fontWeight: '700', lineHeight: 30px, letterSpacing: -0.015em }
  headline-md: { fontSize: 20px, fontWeight: '600', lineHeight: 26px, letterSpacing: -0.01em }
  headline-sm: { fontSize: 18px, fontWeight: '600', lineHeight: 24px, letterSpacing: 0em }
  title-md:    { fontSize: 16px, fontWeight: '600', lineHeight: 22px, letterSpacing: 0em }
  title-sm:    { fontSize: 14px, fontWeight: '600', lineHeight: 20px, letterSpacing: 0.01em }
  body-lg:     { fontSize: 16px, fontWeight: '400', lineHeight: 24px, letterSpacing: 0em }
  body-md:     { fontSize: 14px, fontWeight: '400', lineHeight: 20px, letterSpacing: 0em }
  body-sm:     { fontSize: 13px, fontWeight: '400', lineHeight: 18px, letterSpacing: 0.01em }
  label-lg:    { fontSize: 14px, fontWeight: '600', lineHeight: 18px, letterSpacing: 0.01em }
  label-md:    { fontSize: 12px, fontWeight: '500', lineHeight: 16px, letterSpacing: 0.02em }
  label-sm:    { fontSize: 11px, fontWeight: '600', lineHeight: 14px, letterSpacing: 0.03em }
rounded:
  # Values the screens render with (Tailwind config in the Stitch HTML)
  sm: 4px      # nested micro elements, checkboxes
  lg: 8px      # standard: buttons, inputs, cards
  xl: 12px     # feature cards, banners
  full: 9999px # chips, badges, avatars
spacing:
  space-xs: 4px
  space-sm: 8px
  space-md: 12px
  space-lg: 16px
  space-xl: 24px
  gutter: 16px
  gutter-mobile: 12px
  margin-mobile: 16px
  screen-padding: 24px   # onboarding screens use px-6
sizing:
  touch-target-min: 44px
  button-height: 48px
  input-height: 48px
  input-height-compact: 44px
  progress-track: 6px
  otp-cell: { width: 48px, height: 56px }
  content-max-width: 560px
elevation:
  shadow-sm: '0 1px 2px rgba(0,0,0,0.05)'
  shadow-md: '0 4px 6px rgba(0,0,0,0.07)'
  shadow-overlay: '0 4px 12px rgba(0,0,0,0.08)'
  header: '0 1px 8px rgba(0,0,0,0.04)'
  scrim: 'rgba(0,0,0,0.4)'
---

# RallyVT Design System: Collegiate Modern

Extracted from the Stitch project **RallyVT Onboarding Wireframe Flow** (`891617309698582319`).
The front matter above is the token source of truth. The React Native implementation lives in
[`mobile/src/constants/auth-theme.ts`](../mobile/src/constants/auth-theme.ts).

## Brand & Style

The aesthetic is **Modern Collegiate Minimalist**: a focused mobile style for Virginia Tech's student community. It pairs the institution's heritage with clean, practical campus tools. The goal is trust, legibility, and fast navigation.

- **Structured wireframe precision:** clean containers, explicit dividers, and media placeholders with diagonal crosshair guides.
- **Purposeful color anchoring:** white canvas, Chicago Maroon for primary intent, Burnt Orange only for focal accents and status markers.
- **Frictionless usability:** built for one-handed use, with every tap target at least 44–48px.

## Colors

| Role | Token | Hex | Usage |
|---|---|---|---|
| Primary authority | `primary-container` | `#861F41` | Primary buttons, active progress, key headlines |
| Primary deep | `primary` | `#67022B` | Screen titles, link text, pressed state |
| Accent | `secondary` | `#994700` | Verified badges, live dots, info icons. Burnt Orange (`#E5751F`) is the seed color; the accessible `#994700` is what renders on screen |
| Accent tint | `secondary-fixed` | `#FFDBC8` | Success halo, "Verified" pill background |
| Positive | `tertiary` | `#003A17` | "Strong" password, "Domain verified" |
| Error tint | `primary-fixed` | `#FFD9DF` | Error input shell (25%), alert box (40%) |
| Text | `foreground-primary` | `#1F1F1F` | Body and entered text (WCAG AAA on white) |
| Text muted | `foreground-secondary` | `#555555` | Hints, metadata, placeholders (WCAG AA) |
| Canvas | `surface-base` | `#FFFFFF` | Screen background |
| Input fill | `surface-subtle` | `#F8F9FA` | Inputs, elevated cards |
| Wells | `surface-container-low` | `#F2F4F7` | Info cards, pills, compact inputs |
| Disabled | `surface-container-high` | `#E6E8EB` | Disabled CTA, inactive progress segments |

Burnt Orange is never used as a background behind white body text or for fine labels.

## Typography

Every layer uses **Inter**. Weight discipline: 400 body, 500 metadata, 600 interactive titles, 700 headings. Headlines max out at 30px so they don't wrap awkwardly at 360–428px widths. Large titles get negative tracking; small labels get positive tracking.

## Layout & Spacing

- Single column on a 4px/8px grid.
- Onboarding screens use 24px horizontal padding; general app screens use 16px.
- Card padding: 16px (spacious) or 12px (condensed). Icon–label gap: 8px.
- Tablet and landscape: content capped at a centered 560px column.

## Elevation & Depth

Depth comes from tonal layering and soft `shadow-sm`, not heavy blurs. Inputs brighten from `surface-subtle` to `surface-base` and gain a stronger shadow on focus. The header gets a hairline 8px-blur shadow.

## Shapes

- **8px:** buttons, inputs, standard cards
- **12px:** feature and banner cards
- **4px:** nested micro elements and checkboxes
- **Full:** status chips, badges, avatars, live dots

## Components

### Buttons
- **Primary:** `primary-container` fill, white `label-lg` text, 48px tall, 8px radius, trailing `arrow_forward` icon. Pressed state is `primary`.
- **Secondary:** `surface-container-high` fill, `foreground-primary` text.
- **Disabled:** `surface-container-high` fill, text `foreground-secondary` at 50% opacity.
- **Text link:** `primary` semibold, underlined with a 2–4px offset.

### Inputs
- 48px tall (44px compact), `surface-subtle` fill, 8px radius, `shadow-sm`, no visible border.
- Leading icon in `primary` or `foreground-secondary`; optional trailing `@vt.edu` affix on `surface-container`.
- **Focus:** fill becomes `surface-base` with a stronger shadow.
- **Error:** shell becomes `primary-fixed` at 25%, affix at 60%, plus an alert box at 40% with a filled `error` icon.

### Progress (segmented)
3 segments, 6px tall, 6px gap, full radius. Done segments use `primary-container`; pending ones use `surface-container-high`. Underneath: an uppercase `label-sm` "Step N of 3: …" label in `primary`.

### OTP cells
48×56px, 8px radius. Filled cells: `surface-base` with a bold `headline-md` digit. Active cell: `primary-fixed` at 40% with a caret. Empty cells: `surface-container-low` with a dot.

### Chips & badges
Pill shape, `label-sm`. "VT Verified" badge: `secondary` fill with white text. "Verified" field badge: `secondary-fixed` fill with `on-secondary-fixed` text.

### Checkbox
20px box, 4px radius. Unchecked: `surface-subtle`. Checked: `primary-container` fill with a white check.

### Info cards
`surface-container-low`, 12px radius, 12–16px padding, a 36px icon tile on the left, then a `title-sm` title and `body-sm` description.

## Screens in the flow

| # | Stitch screen | Route |
|---|---|---|
| 1 | Welcome | `/auth` |
| 2 | Enter VT Email (Step 1) | `/auth/email` |
| 3 | Email Error State | `/auth/email` (shown when the address is already registered) |
| 4 | Verify Code (Step 2) | `/auth/verify` |
| 5 | Create Account (Step 3) | `/auth/create` |
| 6 | Success | `/auth/success` |
| — | Log In | `/auth/login` |

## Notes on discrepancies

The Stitch prose and the rendered HTML disagree in a few places. The implementation follows **what renders**:

- `surface-container` renders as `#ECEEF1`, while the prose lists `#F3F4F6`. `#F3F4F6` is kept as `surface-well`.
- Radius `lg` is 8px and `xl` is 12px in the HTML. The design doc's front matter lists 16px and 24px.
- Inputs render borderless with `shadow-sm`, not with the 1px border the prose describes.
