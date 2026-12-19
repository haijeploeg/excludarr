---
name: Excludarr
description: Rule engine admin for Radarr and Sonarr, styled as a modern media-server app where the artwork carries the colour.
colors:
  brand: "#f4f4f7"
  brand-ink: "#ffffff"
  on-brand: "#0a0a0d"
  action-red: "#f25c5c"
  action-amber: "#ffa53d"
  action-green: "#3fc867"
  action-blue: "#62a2ef"
  action-violet: "#ab9ff2"
  action-grey: "#8f8f9b"
  header: "#0a0a0d"
  sidebar: "#0a0a0d"
  page: "#101014"
  toolbar: "#101014"
  panel: "#19191f"
  panel-2: "#24242c"
  input: "#0b0b0e"
  line: "#26262f"
  control: "#3d3d49"
  ink: "#f4f4f7"
  ink-2: "#bcbcc9"
  ink-3: "#8e8e9d"
typography:
  figure:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(44px, 6vw, 68px)"
    fontWeight: 750
    lineHeight: 1.05
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "19px"
    fontWeight: 650
    letterSpacing: "-0.015em"
  title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.5
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.5
  caption:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.5
  chip:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "12.5px"
    fontWeight: 600
  mono:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "13.5px"
    fontWeight: 400
rounded:
  control: "8px"
  nav-item: "10px"
  panel: "12px"
  floating: "16px"
  billboard: "18px"
  chip: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  section: "32px"
components:
  button:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "38px"
  button-primary:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.on-brand}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "38px"
  button-danger:
    backgroundColor: "{colors.action-red}"
    textColor: "#1d0b0b"
    rounded: "{rounded.control}"
    height: "38px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.brand-ink}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "38px"
  tool-button:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
    padding: "0 12px"
    height: "36px"
  filter-chip:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.chip}"
    padding: "0 16px"
    height: "34px"
  input:
    backgroundColor: "{colors.input}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "38px"
  segmented-selected:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.on-brand}"
    height: "36px"
  pill:
    typography: "{typography.chip}"
    rounded: "{rounded.chip}"
    padding: "0 12px"
    height: "24px"
  panel-card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "16px 20px"
  poster:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.panel}"
  side-panel:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.floating}"
    padding: "16px 20px 20px"
    width: "380px"
  modal:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.floating}"
    width: "640px"
---

# Design System: Excludarr

## Overview

**Creative North Star: "The Readable Arr, on a media wall"**

Excludarr sits next to Plex, Seerr and Sonarr v5 and should look like it belongs there: near-black grounds, a quiet sidebar, and posters doing the talking. The interface itself has no hue. The accent is the ink (white on near-black), so all colour on screen comes from the artwork and from five action tones that each mean one thing. An admin should be able to answer "what will my rules do, and how much does it free up?" from the first screen without reading a table.

The one thing that sets it apart from the family is what it exists for: a rule is a sentence, not a form. Conditions render as English phrases with fill-in blanks, and the whole rule reads back as one paragraph.

Two earlier looks were rejected and are not to return: a slate/cyan interface (ugly and unclear), and brand hues in violet and coral (did not fit the artwork).

**Key Characteristics:**
- Near-black grounds in a few close steps; panels are slightly lifted, never tinted.
- No brand hue. White ink marks what is primary, selected or focused.
- Action tones (red, amber, green, blue, violet) used only to mean an action.
- Posters lead: the Overview billboard and the Library are built from artwork.
- System sans throughout; rules shown as highlighted sentences, evidence as tri-state marks.

## Colors

A near-black ladder, a white voice and a small, strictly semantic action palette.

### Primary
- **Ink Accent** (brand): primary buttons, the selected segment, focus outlines and halos, and the logo strokes. It is the same value as the body ink.
- **Pure White** (brand-ink): ghost button text, the icon of the current sidebar item, current sub-items.
- **Near-Black** (on-brand): text on white fills.

### Secondary (action tones)
- **Delete Red** (action-red): delete files and remove from library; also negation and invalid inputs.
- **Unmonitor Amber** (action-amber): unmonitor, every "unknown" state, and the preview-only and leaving-soon notices.
- **Monitor Green** (action-green): monitor, matched evidence marks, connection OK, scheduler running.
- **Tag Blue** (action-blue): add tag.
- **Exclusion Violet** (action-violet): import exclusion.
- **Neutral Grey** (action-grey): the default tone when no action applies.

### Neutral
- **Chrome** (header, sidebar): the top bar and navigation column, the darkest ground.
- **Page** (page, toolbar): the content ground. The top of the content carries a faint neutral radial glow.
- **Panel** (panel) and **Raised Panel** (panel-2): cards, rule rows, condition rows, tables, modals; panel-2 is the default button fill.
- **Well** (input): input and segmented-control interiors, darker than the panel they sit on.
- **Line** (line) and **Control Stroke** (control): dividers and panel borders; control is the stronger 1px stroke on buttons and inputs.
- **Ink**, **Soft Ink** (ink-2), **Muted Ink** (ink-3): primary text, secondary text, and meta, hints and table headers.

### Overlay tokens
Every translucent layer is a token in the `:root` block of `ui/app/src/style.css`: `--glass` (blurred chrome), `--wash` and `--wash-2` (hover and count grounds), `--scrim` (chips on artwork, dialog backdrop), `--shade-1` to `--shade-3` (shadows), `--on-art` (text on artwork) and `--mask`.

### Named Rules
**The Tokens-Only Rule.** No colour literal appears outside the `:root` block. A new translucent layer becomes a token first.

**The Meaning-Only Tone Rule.** The action tones mean an action and nothing else. One map (ACTIONS in `lib.ts`) assigns them, and every pill, poster chip, action card and sentence verb reads from it. Never pick a tone for decoration.

**The Tinted-Not-Filled Rule.** Toned elements are set through a single `--tone` variable and mixed, not filled: pills at 16% tone, banners at 10% over the panel with a 32% tone border, action cards with a 14% tone glow from the top-left corner. Only the danger button uses a tone at full strength.

**The No-Hue Rule.** The interface has no brand colour. Do not introduce one for links, selection or emphasis; links are told apart by their underline, selection by a neutral wash.

## Typography

**Body Font:** system-ui (with -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif)
**Mono Font:** ui-monospace (with SF Mono, Menlo, Consolas, monospace), for URLs, API keys and cron strings.

**Character:** One system stack, no web fonts (the CSP forbids them). Hierarchy comes from size and weight; headings carry slight negative tracking.

### Hierarchy
- **Figure** (750, 44 to 68px fluid, tabular numerals, -0.04em): the reclaimable-space number on the Overview billboard, the largest type in the product. Its unit label follows at 21px/500 in soft ink. One per page.
- **Headline** (650, 19px): section headings.
- **Title** (600, 17px): side-panel headings; the "Excludarr" wordmark is 19px/700 at -0.025em.
- **Body** (400, 15px, 1.5): everything else.
- **Label** (500, 14px): buttons, toolbar tools, filter chips, sidebar sub-items.
- **Caption** (13.5px): table headers (600, muted ink) and meta.
- **Chip** (600, 12.5px): pills, poster chips and corner badges; sidebar counts are 12px/600 with tabular numerals.

### Named Rules
**The Sentence-Case Rule.** No label is uppercase or letter-spaced, including AND, OR and NOT in the condition builder.

**The Shared Sentence Rule.** Condition wording is one vocabulary shared with the engine: the `phrase` function in `ui/app/src/conditions.tsx` mirrors the LEAVES labels in `src/excludarr/conditions.py`. Change one, change the other, so the editor, the CLI preview and the evidence lists all say the same sentence.

## Layout

A fixed shell: a 60px sticky top bar spanning the width, a 232px sidebar, and a main column. Each page starts with a sticky toolbar (56px minimum) under the top bar, then content padded 24px top and 28px sides. Top bar and toolbar are translucent and blurred, so content scrolls under them.

Content is fluid, not boxed. The Library poster grid auto-fills 164px-minimum columns; connection cards auto-fill at 260px; rules stack as a list. The rule editor is a builder column plus a 380px side panel. Tables always sit inside a panel.

Spacing sits on a 4px scale (4, 8, 12, 16, 20, 24, 28, 32); sections are 32px apart.

Responsive behaviour: below 1100px the editor stacks to one column. Below 760px the sidebar becomes a 260px slide-in drawer, content padding drops to 16px, posters shrink to a 140px minimum, the billboard hides its artwork, and the "Leaving next" row narrows to 128px posters.

**The Fixed Chrome Rule.** Top bar, sidebar and toolbar are the frame on every authenticated page and do not change shape per page; only the toolbar's tools change.

## Elevation & Depth

Depth is tonal first: chrome, page, panel and raised panel step up in small increments, and panels are separated by 1px lines. Shadows appear only on things that float or respond to a pointer; blur appears only on the chrome, on chips that sit on artwork and on the dialog backdrop.

### Shadow Vocabulary
- **Poster lift** (`0 18px 36px var(--shade-3)` with a 4px rise and 1.025 scale): hovered or focused posters. At rest a poster has only a 1px inset wash ring.
- **Popover** (`0 12px 28px var(--shade-2)`): the condition picker.
- **Dialog** (`0 24px 60px var(--shade-3)` over a blurred scrim): modals.
- **Drawer** (`12px 0 30px var(--shade-2)`): the mobile sidebar.
- **Focus halo** (`0 0 0 3px` ink at 30%): focused inputs and selects.

### Motion
Controls transition colour in 0.15s and scale slightly on press. Poster cards, the "Leaving next" row and action cards arrive with a short staggered rise that moves only `transform`, never opacity, so content is visible even when the animation does not run. All of it sits behind `prefers-reduced-motion: no-preference`.

## Shapes

Generous, soft corners. Controls use 8px; sidebar items 10px; panels, posters, rule rows and condition rows 12px; floating surfaces (side panel, picker, modal) 16px; the Overview billboard 18px. Pills, chips and counts are fully rounded. Borders are 1px; the dashed stroke is reserved for the "unknown" mark and the inactive NOT toggle.

## Components

### Logo
An X of two round-capped strokes on a 32px grid, one solid and one at 40% opacity: the title crossed off. It is drawn in the ink accent. The favicon sets the same mark on a near-black rounded tile so it survives light browser chrome.

### Buttons
- **Shape:** 8px corners, 38px tall, 16px side padding, 14px/500, 1px control stroke.
- **Default:** raised-panel fill, ink text.
- **Primary:** white fill, near-black text, 600 weight. One per view.
- **Danger / Danger outline:** red fill with near-black text, or a red stroke with pale red text.
- **Ghost:** no fill or border, white text.
- **Disabled:** reduced opacity, not-allowed cursor.

### Toolbar
Tools are inline: a line icon beside a 14px label, 36px tall, transparent at rest. Filters and view controls sit on the right.

### Pills and chips
- **Pill:** 24px tall, fully rounded, 12.5px/600, toned per the Tinted-Not-Filled Rule. Used for actions, statuses and "Preview only".
- **Filter chip:** 34px, fully rounded, panel fill with a line border; a small dot carries the action tone and `aria-pressed` marks the active one. The Library uses them to filter by action ("All 23", "Delete files 12").
- **Poster chip and corner badge:** 24px scrim pills on the artwork, blurred. The chip (top-left) names the action with its tone dot; the corner badge (bottom-right) carries the due date or "Unknown".

### Cards / Containers
- **Panel cards:** panel fill, 1px line border, 12px corners. Used for rule rows, connection cards, setup cards and tables.
- **Poster card:** a 2:3 poster with 12px corners, the action chip on the artwork, and title and meta below on the page ground. No coloured status bar and no legend.
- **Billboard** (Overview): an 18px-cornered panel with a soft neutral glow from the top-left, the Figure, a stats line and two buttons. Posters of the six largest matched titles fade in from the right behind a mask at 55% opacity.
- **Action card** (Overview): one per action, with the action name, the title count, the space freed, a 4px share bar and a line of help.
- **Poster row** (Overview, "Leaving next"): a horizontally scrolling row of 156px posters with an amber due chip.

### Inputs / Fields
- **Style:** 38px, well fill, 1px control stroke, 8px corners, capped at 480px wide.
- **Focus:** the 3px focus halo on inputs; everything else focusable gets a 2px ink outline offset 2px.
- **Segmented control:** joined 36px buttons on the well colour with 1px line dividers; the checked option is filled white.

### Navigation
- **Sidebar:** 42px items with 10px corners, icon and label in soft ink; a count (Library titles, Grace queue, Exceptions) sits right-aligned as a 20px pill and is hidden at zero. Hover lifts to ink on a faint wash. The current item is ink at 600 weight on a neutral wash. Sub-items are 36px and indent to the parent's label.
- **Top bar:** logo and wordmark left; runtime status and sign-out right.

### Modal
A native dialog, 640px (920px wide variant), panel fill, 16px corners, over a blurred scrim. It enters with the shared rise motion.

### Condition sentence (signature)
Each condition is a 52px-minimum panel row: an icon, then the condition as words with inline selects, inputs and chips in the flow of the sentence, then the NOT toggle and remove button. Rows are joined by "and" or "or" in a left gutter at 12px/700 in muted ink. The NOT toggle is a dashed 26px tag.

### Plain-words panel (signature)
The rule read back as a paragraph: every condition becomes a phrase highlighted with a 14% ink tint (6px corners, wrapping cleanly across lines), and the action verb is set in its action tone. The same rendering is used in the rule list.

### Evidence marks (signature)
Tri-state circle icons shared by rule preview, library details and the grace queue: a green check for matched, a muted cross for not matched, an amber dashed circle for unknown.

## Do's and Don'ts

### Do:
- **Do** take every action colour from the ACTIONS map and apply it through the `--tone` variable, mixed per the Tinted-Not-Filled Rule.
- **Do** name the consequence on the artwork: a poster says what will happen to the title, not which rule matched.
- **Do** write new conditions as English phrases with inline blanks, and add the same wording to the engine's LEAVES labels.
- **Do** show unknown as its own amber dashed state; unknown data is never acted on and never shown as "no".
- **Do** add every new colour or translucent layer as a token, and keep spacing on the 4px scale.

### Don't:
- **Don't** introduce a brand hue (violet and coral were both tried and rejected) or return to the slate/cyan look.
- **Don't** use an action tone as decoration.
- **Don't** build rules as rows of stacked dropdowns (the Maintainerr pattern the product rejects); conditions read as sentences.
- **Don't** add web fonts or inline images; the CSP allows neither.
- **Don't** set uppercase or letter-spaced labels anywhere.
- **Don't** animate opacity from zero on content; a stalled animation must not hide it.
