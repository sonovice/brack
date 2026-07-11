---
name: Browser Rack
description: A bright, precise workspace for building playable modular synthesizer Patches.
colors:
  workspace: "oklch(0.975 0.004 150)"
  surface: "oklch(1 0 0)"
  ink: "oklch(0.20 0.015 150)"
  muted-ink: "oklch(0.44 0.018 150)"
  primary: "oklch(0.55 0.145 150)"
  primary-deep: "oklch(0.43 0.125 150)"
  accent: "oklch(0.68 0.15 55)"
  border: "oklch(0.88 0.008 150)"
  danger: "oklch(0.55 0.19 25)"
typography:
  title:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.2
  body:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 450
    lineHeight: 1.45
  label:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 650
    lineHeight: 1.2
rounded:
  sm: "6px"
  md: "10px"
  lg: "14px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "20px"
components:
  button-primary:
    backgroundColor: "{colors.primary-deep}"
    textColor: "{colors.surface}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "8px 10px"
---

# Design System: Browser Rack

## 1. Overview

**Creative North Star: "The Daylight Instrument Bench"**

Browser Rack is a precise working surface used in daylight, where a musician needs to read a complex Patch without fighting the interface. It is bright and restrained, with density coming from useful controls rather than decoration. Module identity is tactile but abstract: color-coded headers, clear Module Ports, and crisp signal paths, never faux wood, screws, or photographic hardware.

**Key Characteristics:**

- Bright, low-chroma workspace with true white Modules.
- Compact system typography with strong numeric legibility.
- Green reserved for active and valid states; amber identifies sound-producing emphasis.
- State transitions are quick and functional.

## 2. Colors

The palette uses restrained neutral surfaces anchored by moss green for trustworthy state feedback and a distinct amber for musical energy.

### Primary

- **Signal Green:** Primary actions, valid Cable targets, focus rings, and active audio state.

### Secondary

- **Oscillator Amber:** Limited to source identity, level energy, and small moments of musical emphasis.

### Neutral

- **Daylight Workspace:** The Rack field behind Modules.
- **Instrument White:** Module bodies and controls.
- **Graphite Ink:** Primary text and dense labels.
- **Soft Divider:** Boundaries and inactive Module Ports.

### Named Rules

**The Signal Rule.** Saturated color appears only when it identifies a Module family, communicates state, or traces a Cable.

## 3. Typography

**Display Font:** Inter (with system UI fallback)
**Body Font:** Inter (with system UI fallback)
**Label/Mono Font:** System monospace for measurements only

**Character:** One compact sans family makes the tool predictable. Weight and spacing establish hierarchy; labels do not imitate engraved hardware.

### Hierarchy

- **Title** (700, 1rem, 1.2): Module and Patch names.
- **Body** (450, 0.875rem, 1.45): Explanations and diagnostics, capped at 70 characters where prose appears.
- **Label** (650, 0.75rem, 1.2): Module Ports, controls, and toolbar actions.

### Named Rules

**The Measurement Rule.** Use monospace only for changing numeric values, CPU load, peak level, and Voice Channel counts.

## 4. Elevation

The interface is flat by default. Tonal layering separates the palette, Rack, and Modules; a compact shadow appears only while a Module is dragged or a menu is elevated.

### Shadow Vocabulary

- **Moving Module** (`0 3px 8px oklch(0.2 0.015 150 / 0.16)`): Applied only during direct manipulation.

### Named Rules

**The Bench Rule.** Resting Modules sit on the Rack; they do not float above it.

## 5. Components

### Buttons

- **Shape:** Compact corners (6px) and a minimum 36px target height.
- **Primary:** Deep Signal Green with white text and 8px by 12px padding.
- **Hover / Focus:** Darken by one tonal step; focus uses a 2px visible Signal Green ring.
- **Secondary / Ghost:** Neutral surface with an explicit border or text-only treatment.

### Cards / Containers

- **Corner Style:** Controlled 10px radius for Modules.
- **Background:** Instrument White on the Daylight Workspace.
- **Shadow Strategy:** No shadow at rest.
- **Border:** One Soft Divider boundary.
- **Internal Padding:** 12px control spacing and 20px section spacing.

### Inputs / Fields

- **Style:** White fill, 1px Soft Divider, 6px corners, and fully visible labels.
- **Focus:** Signal Green ring plus border shift.
- **Error / Disabled:** Error text is explicit; disabled controls retain readable contrast.

### Navigation

The fixed top bar carries Patch operations, transport status, and emergency mute. The palette remains separate from the panning Rack and collapses at narrow desktop widths.

### Module Ports

Module Ports use shape, label, and color together. Outputs are solid circles; inputs are outlined circles; valid destinations add a green halo. Focus and click perform the same Cable operation as pointer drag.

## 6. Do's and Don'ts

### Do:

- **Do** keep emergency mute reachable in the fixed toolbar.
- **Do** use Signal Green only for active, valid, focused, or primary states.
- **Do** expose exact values beside every continuous control.
- **Do** preserve a readable Module placeholder when an imported type is unknown.

### Don't:

- **Don't** use decorative studio cosplay or skeuomorphic hardware panels.
- **Don't** use neon dark-mode spectacle or marketing-page ornament.
- **Don't** replace standard form controls with unfamiliar gestures.
- **Don't** communicate clipping, validity, or connection using color alone.

