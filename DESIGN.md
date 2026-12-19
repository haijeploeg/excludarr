---
name: Excludarr
description: Rule engine admin for Radarr and Sonarr, styled as a native member of the *arr family.
colors:
  brand: "#9d8cff"
  brand-ink: "#c9c0ff"
  on-brand: "#15121f"
  action-red: "#f25c5c"
  action-amber: "#ffa53d"
  action-green: "#3fc867"
  action-blue: "#62a2ef"
  action-violet: "#ab9ff2"
  action-grey: "#8f8f9b"
  header: "#16161a"
  sidebar: "#202024"
  page: "#1c1c20"
  toolbar: "#25252a"
  panel: "#2a2a30"
  panel-2: "#34343b"
  input: "#18181c"
  line: "#3a3a42"
  control: "#6b6b76"
  ink: "#ececf0"
  ink-2: "#c0c0ca"
  ink-3: "#9d9da9"
typography:
  display:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "26px"
    fontWeight: 400
    lineHeight: 1.5
  headline:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "21px"
    fontWeight: 400
    lineHeight: 1.5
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
  tool-label:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "12.5px"
    fontWeight: 500
    lineHeight: 1.5
  logic-keyword:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    letterSpacing: "0.06em"
  mono:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "13.5px"
    fontWeight: 400
rounded:
  xs: "3px"
  sm: "4px"
  md: "6px"
  lg: "8px"
  chip: "15px"
  full: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "14px"
  lg: "18px"
  xl: "24px"
  section: "34px"
components:
  button:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "38px"
  button-primary:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.on-brand}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "38px"
  button-primary-hover:
    backgroundColor: "{colors.brand-ink}"
    textColor: "{colors.on-brand}"
  button-danger:
    backgroundColor: "{colors.action-red}"
    textColor: "#1d0b0b"
    rounded: "{rounded.sm}"
    height: "38px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.brand-ink}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "38px"
  tool-button:
    backgroundColor: "transparent"
    textColor: "{colors.ink-2}"
    typography: "{typography.tool-label}"
    padding: "0 10px"
    height: "56px"
    width: "68px"
  input:
    backgroundColor: "{colors.input}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "38px"
  segmented-selected:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.on-brand}"
    height: "36px"
  pill:
    rounded: "{rounded.xs}"
    padding: "0 8px"
    height: "24px"
  offer-chip:
    backgroundColor: "{colors.input}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.chip}"
    padding: "0 11px"
    height: "30px"
  panel-card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "14px 18px"
  poster-card:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.sm}"
    padding: "10px 12px 12px"
  side-panel:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.lg}"
    padding: "16px 18px 18px"
    width: "380px"
  modal:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    width: "640px"
---

# Design System: Excludarr

## Overview

> **Revision in progress (media-first restyle).** The shell moved from the flat *arr charcoal to a deeper, media-server look: near-black grounds (`#0a0a0d` chrome, `#101014` page, `#19191f` panels), 12px panel and poster radii, 8px controls, fully rounded pills, translucent blurred header and toolbar, a 232px sidebar with rounded items and a brand-tinted current item, tables inside panels, and section headings at weight 650. Posters lead the Library: the action is named in a chip on the artwork, lift-and-scale on hover, no coloured status bar or legend. The Overview opens with a billboard panel (soft neutral glow, artwork of the largest matched titles fading in from the right). There is no brand hue: the accent is the ink itself (`#f4f4f7` on `#0a0a0d`), so primary buttons are white, the current sidebar item is a neutral wash, and links are told apart by their underline. All colour on screen comes from the artwork and the action tones (red, amber, green, blue, violet), each with one meaning. The mark is an X of two round-capped strokes, one solid and one at 40%: the title crossed off. The favicon sets it on a dark tile so it survives light browser chrome. Every colour outside the token block is a token (washes, scrims, shades), spacing sits on a 4px scale, and no label is uppercase or tracked. Token values and component notes below that contradict this note are stale until the system is re-documented after the look is approved.

**Creative North Star: "The Readable Arr"**

Excludarr looks like it shipped in the same box as Sonarr v5, Radarr, Maintainerr and Seerr: near-neutral dark grounds stepped in small tonal increments, a black-edged header, a left sidebar with a brand bar on the active item, an icon-over-label toolbar, and poster cards carrying a coloured status bar. An admin who lives in those tools should feel at home before reading a word. The one place it departs from the family is the thing it exists for: a rule is a sentence, not a form. Conditions render as English phrases with fill-in blanks, and the whole rule reads back as one paragraph.

Density is the arr density: compact 38px controls, 15px body text, tables and grids that fill the width. Colour is mostly absent; the brand violet marks what is selected, focused or primary, and five action tones carry the meaning of what a rule will do. The user rejected an earlier slate/cyan interface as ugly and unclear; that look is not to return.

**Key Characteristics:**
- Near-neutral charcoal grounds in seven close tonal steps, no tinted backgrounds.
- One brand colour (Excludarr violet), distinct from Sonarr cyan and Radarr yellow.
- Action tones (red, amber, green, blue, grey-violet) used only to mean an action.
- System sans throughout; hierarchy by size, headings at regular weight.
- Rules shown as highlighted sentences; evidence shown as tri-state marks.

## Colors

A charcoal ladder with one violet voice and a small, strictly semantic action palette.

### Primary
- **Excludarr Violet** (brand): primary buttons, the selected segment, the active sidebar bar, focus outlines, checkbox accent, caret and selection tint, and the logo disc.
- **Pale Violet** (brand-ink): links, ghost buttons, the active sidebar label, pressed toolbar items, the "rules" line under a poster title, and the primary button's hover fill.
- **Deep Violet Ink** (on-brand): text on violet fills.

### Secondary (action tones)
- **Delete Red** (action-red): delete files and remove from library; also negation (the NOT toggle, negated condition borders) and invalid inputs.
- **Unmonitor Amber** (action-amber): unmonitor, and every "unknown" state (dashed marks, missing-integration notes in the condition picker).
- **Monitor Green** (action-green): monitor, matched evidence marks, connection OK, scheduler running.
- **Tag Blue** (action-blue): add tag.
- **Exclusion Grey-Violet** (action-violet): import exclusion. Deliberately softer and greyer than Excludarr Violet so it never reads as brand.
- **Neutral Grey** (action-grey): the default pill tone when no action applies.

### Neutral
- **Header Black** (header): top bar, auth screen ground, and the cut-outs in the logo. Edged by a 1px pure black bottom border.
- **Page Charcoal** (page): the content ground.
- **Sidebar Charcoal** (sidebar): the navigation column, one step lighter than the page.
- **Toolbar Charcoal** (toolbar): the sticky page toolbar.
- **Panel** (panel) and **Raised Panel** (panel-2): cards, rule rows, condition rows, modals; panel-2 is the default button fill and hover ground.
- **Well** (input): input and segmented-control interiors, darker than the panel they sit on.
- **Line** (line) and **Control Stroke** (control): dividers and card borders; control is the stronger 1px stroke on buttons, inputs and the picker.
- **Ink** (ink), **Soft Ink** (ink-2), **Muted Ink** (ink-3): primary text, secondary text (sidebar labels, sentences), and meta, hints and table headers.

### Named Rules
**The Meaning-Only Tone Rule.** The five action tones mean an action and nothing else. One map (ACTIONS in lib.ts) assigns them, and every pill, poster status bar, legend swatch, action option and sentence verb reads from it. Never pick a tone for decoration.

**The Tinted-Not-Filled Rule.** Toned elements are set through a single `--tone` variable and mixed, not filled: pills at 18% tone background with a 45% tone border and text mixed 55% toward white, banners at 16% over the panel. Only the danger button and the 5px poster status bar use a tone at full strength.

**The Violet Is Ours Rule.** Excludarr Violet is the only brand colour. It marks selection, focus and the single primary action per view; it is never an action tone.

## Typography

**Body Font:** system-ui (with -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif)
**Mono Font:** ui-monospace (with SF Mono, Menlo, Consolas, monospace), for URLs, API keys and cron strings.

**Character:** The arr family's native system sans, used plainly. Headings are large but regular weight; emphasis comes from semibold titles and the highlighted phrases, not from a display face.

### Hierarchy
- **Figure** (750, 44 to 68px fluid, tabular numerals, tight tracking): the single reclaimable-space number on the Overview billboard, the largest type in the product; its unit label follows at headline size in soft ink. One per page.
- **Display** (400, 26px): the setup page heading.
- **Headline** (400, 21px): section headings, underlined by a 1px line; modal titles sit just below at 20px/500 and empty-state titles at 20px/500.
- **Title** (600, 17px): side-panel headings; rule names (16.5px), poster titles (15px/600, 1.3 line height) and connection names (18px) are its siblings.
- **Body** (400, 15px, 1.5): everything else; rule sentences open up to 1.75 line height. Empty-state prose caps at 46ch.
- **Label** (500, 14px): buttons, hints, meta and runtime status.
- **Caption** (400, 13.5px): poster meta, table headers (600), legend, picker notes.
- **Tool label** (500, 12.5px): the word under each toolbar icon.
- **Logic keyword** (700, 12px, 0.06em, uppercase): only AND, OR and NOT in the condition builder.
- **Brand wordmark** (650, 19px, -0.01em): "Excludarr" in the header.

### Named Rules
**The Arr System Sans Rule.** One system stack, no web fonts, no display face. Section and page headings stay at weight 400; size alone ranks them.

**The Uppercase Is Logic Rule.** Uppercase letter-spaced text is reserved for the boolean operators AND, OR and NOT. Headings, labels and pills stay in sentence case.

**The Shared Sentence Rule.** Condition wording is one vocabulary shared with the engine: the `phrase` function in ui/app/src/conditions.tsx mirrors the LEAVES labels in src/excludarr/conditions.py. Change one, change the other, so the editor, the CLI preview and the evidence lists all say the same sentence.

## Layout

A fixed arr shell: a 60px sticky header spanning the width, a 210px sidebar, and a main column. Each page starts with a 64px sticky toolbar under the header (icon-over-label tools left, view controls and filters right), then content padded 22px top and 24px sides.

Content is fluid, not boxed. The poster grid auto-fills 168px-minimum columns with 18px gaps; connection cards auto-fill at 260px; rules stack as a list with 10px gaps. Forms are a two-column field grid (190px label column, 150px inside modals). The rule editor is a builder column plus a 380px sticky side panel that pins below the toolbar. Setup is the one centred page, capped at 900px.

Spacing runs on a tight 4/8/14/18/24 rhythm, with 34px between sections.

Responsive behaviour: below 1100px the editor stacks and the side panel moves above the builder. Below 760px the sidebar becomes a 260px slide-in drawer behind a menu toggle, field grids collapse to one column, posters shrink to 140px minimum, toolbar buttons tighten to 54px, the AND/OR gutter moves above each condition, and the running scheduler status collapses to its dot.

**The Fixed Chrome Rule.** Header, sidebar and toolbar are the frame on every authenticated page and do not change shape per page; only the toolbar's tools change.

## Elevation & Depth

Depth is tonal. Grounds step from header black to page, sidebar, toolbar, panel and raised panel in small increments, and cards are separated by 1px lines, not shadows. Shadows appear only on things that float above the page or respond to a pointer.

### Shadow Vocabulary
- **Poster lift** (`box-shadow: 0 10px 22px rgb(0 0 0 / 0.45)` with a 3px rise): hovered poster cards.
- **Popover** (`box-shadow: 0 12px 28px rgb(0 0 0 / 0.4)`): the condition picker.
- **Dialog** (`box-shadow: 0 24px 60px rgb(0 0 0 / 0.55)` over a `rgb(6 6 8 / 0.7)` backdrop): modals.
- **Drawer** (`box-shadow: 12px 0 30px rgb(0 0 0 / 0.5)`): the mobile sidebar.
- **Focus halo** (`box-shadow: 0 0 0 3px` brand at 30%): focused inputs and selects.

### Named Rules
**The Flat Panels Rule.** Panels, rule rows, condition rows and cards are flat at rest. A shadow means the element floats or is being pointed at.

## Shapes

Small, plain corners. Controls (buttons, inputs, segmented controls, poster cards) use 4px; pills, phrase highlights and overlays on posters use 3px; panels, rule rows and condition rows use 6px; floating surfaces (side panel, picker, modal) use 8px. The only round shapes are the 30px offer chips (15px radius), the rule order badge and the status dot. Borders are 1px; the dashed stroke is reserved for the "unknown" mark and the inactive NOT toggle.

## Components

### Buttons
- **Shape:** 4px corners, 38px tall, 16px side padding, 14px/500, 1px control stroke.
- **Default:** raised-panel fill, ink text; hover lightens the fill.
- **Primary:** violet fill and border, deep violet ink, 600 weight; hover goes to pale violet. One per view (Save and preview, Add connection).
- **Danger / Danger outline:** red fill with near-black text, or a red stroke with pale red text and a 14% red hover tint.
- **Ghost:** no fill or border, pale violet text, 12% violet hover tint ("Add condition").
- **Icon-only:** 38px square, transparent, soft ink.
- **Disabled:** 45% opacity, not-allowed cursor. Transitions are 0.15s on colour only.

### Toolbar
- **Style:** tool buttons are 68px by 56px, a 21px line icon above a 12.5px label, transparent at rest, raised-panel fill on hover; pressed tools turn pale violet. Selects in the toolbar are preceded by a small icon.

### Pills and offer chips
- **Pill:** 24px tall, 3px corners, 13px/600, toned per the Tinted-Not-Filled Rule. Used for actions, statuses and "Preview only".
- **Offer chip:** 30px rounded chip on the well colour for multi-select values inside a sentence (subscription, free, with ads); selected chips take a 24% violet tint and a violet stroke.

### Cards / Containers
- **Panel cards:** panel fill, 1px line border, 6px corners, 14-18px padding; hover brightens the border to control stroke. Used for rule rows, connection cards, setup cards and action options.
- **Selected action option:** tone border plus a 1px inset tone ring and an 11% tone tint.
- **Poster card:** 2:3 poster, 4px corners, title and meta below on panel fill, a 5px status bar in the action tone along the poster's bottom edge, dark translucent corner badges for season/episode labels and dates.

### Inputs / Fields
- **Style:** 38px, well fill, 1px control stroke, 4px corners, capped at 480px wide; inline sentence inputs are 32px and sized to content (6ch numbers, 18ch text).
- **Focus:** violet border plus the 3px violet focus halo. Everything else focusable gets a 2px violet outline offset 2px.
- **Error:** red border on user-invalid input.
- **Segmented control:** joined buttons on the well colour, 1px line dividers, the checked option filled violet.

### Navigation
- **Sidebar:** 46px items, 20px icon and label, soft ink; a count (Library titles, Grace queue, Exceptions) sits right-aligned as a 20px well-coloured tag and is hidden at zero; hover lifts to ink on a 3% white wash. The active item gets a 3px violet left bar, pale violet text and a slightly lighter ground. Sub-items indent to align with the parent's label.
- **Header:** logo disc and 19px wordmark left; runtime status (toned dot with a 3px halo) and sign-out right.

### Modal
- **Style:** native dialog, 640px (920px wide variant), panel fill, 8px corners, header with 20px title and close icon, footer on a 14% black wash with right-aligned actions. Enters with the shared rise motion.

### Condition sentence (signature)
Each condition is a 52px-minimum panel row: a muted 18px icon, then the condition as words with inline selects, inputs and offer chips in the flow of the sentence, then the NOT toggle and remove button. Rows are joined by an uppercase AND or OR in a 40px left gutter; either/or groups sit in a darker well. A negated row takes a red-mixed border. The NOT toggle is a dashed 26px tag that appears on hover or focus (always visible on touch) and turns red when pressed.

### Plain-words panel (signature)
The rule read back as a paragraph: every condition becomes a phrase highlighted with a 14% violet tint (3px corners, wrapping cleanly across lines), and the action verb is set at 650 weight in its action tone. The same rendering is used in the rule list.

### Evidence marks (signature)
Tri-state 18px circle icons shared by rule preview, library details and the grace queue: a green check for matched, a muted-ink cross for not matched, an amber dashed circle for unknown. Each evidence line carries a 13px muted explanation beneath.

## Do's and Don'ts

### Do:
- **Do** take every action colour from the ACTIONS map and apply it through the `--tone` variable, mixed per the Tinted-Not-Filled Rule.
- **Do** write new conditions as English phrases with inline blanks, and add the same wording to the engine's LEAVES labels.
- **Do** show unknown as its own amber dashed state; unknown data is never acted on and never shown as "no".
- **Do** keep new pages inside the fixed shell: header, sidebar, 64px icon-over-label toolbar, then content.
- **Do** separate surfaces with tonal steps and 1px lines before reaching for a shadow.

### Don't:
- **Don't** return to the rejected slate/cyan look, and don't borrow Sonarr cyan or Radarr yellow as a brand colour.
- **Don't** use Excludarr Violet to mean an action, or an action tone as decoration.
- **Don't** build rules as rows of stacked dropdowns (the Maintainerr pattern the product rejects); conditions read as sentences.
- **Don't** add web fonts, a display face or bold page headings.
- **Don't** set uppercase letter-spaced labels above headings or sections; uppercase is only for AND, OR and NOT.
