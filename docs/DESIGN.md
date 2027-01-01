---
version: alpha
name: Soundfold
description: Fluid, the cover-led design system for Soundfold.
colors:
  light:
    background: "#F3F4F5"
    foreground: "#16181B"
    muted-foreground: "#53585E"
    card: "#FFFFFF"
    primary: "#12695F"
    primary-hover: "#1C2C3A"
    primary-foreground: "#EDF5F7"
    secondary: "#E2E4E7"
    link: "#2B5DB0"
    destructive: "#A8201F"
    border: "#C9CCD0"
    input: "#767C83"
    cover-edge: "#16181B29"
  dark:
    background: "#16181B"
    foreground: "#F1F2F3"
    muted-foreground: "#ADB2B8"
    card: "#23262A"
    primary: "#83DED0"
    primary-hover: "#A5EADF"
    primary-foreground: "#16181B"
    secondary: "#2D3136"
    link: "#6699EF"
    destructive: "#FF9C98"
    border: "#3C4147"
    input: "#7D848C"
    cover-edge: "#F1F2F329"
  backdrop: "#00000080"
typography:
  display:
    fontFamily: Mona Sans
    fontSize: 3rem
    fontWeight: 400
    lineHeight: 1.15
    letterSpacing: "-0.035em"
    fontVariation: '"wdth" 125'
  heading:
    fontFamily: Mona Sans
    fontSize: 2rem
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "-0.025em"
    fontVariation: '"wdth" 125'
  title:
    fontFamily: Commissioner
    fontSize: 1.25rem
    fontWeight: 400
    lineHeight: 1.4
  body:
    fontFamily: Commissioner
    fontSize: 1rem
    fontWeight: 400
    lineHeight: 1.5
  caption:
    fontFamily: Commissioner
    fontSize: 0.875rem
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: Commissioner
    fontSize: 0.75rem
    fontWeight: 400
    lineHeight: 1.4
spacing:
  step: 4px
  gutter: 24px
  covers: 16px
  section: 40px
rounded:
  cover: 0.125rem
  field: 0.75rem
  floating-panel: 1rem
---

# Soundfold Design System

## Overview

**Fluid** is Soundfold's visual direction for music, audiobooks, and podcasts. Browsing is quiet and airy, with neutral chrome and room for covers and titles. The player takes its color from the cover and shows the listener's Place on a single progress line.

Use this reference when generating UI. The project guides define the design, screen behavior, and accessibility requirements. Use the shared source tokens for implementation. [Visual design](visual-design.md) · [Screens](screens.md) · [Accessibility and text](accessibility-and-text.md) · [Shared tokens](../packages/design/src/tokens.ts)

## Colors

| Semantic role | Light | Dark | Use |
| --- | --- | --- | --- |
| `background` | `#F3F4F5` | `#16181B` | Page, navigation, fields, and the wide side panel |
| `foreground` | `#16181B` | `#F1F2F3` | Titles, body text, and default icons |
| `muted-foreground` | `#53585E` | `#ADB2B8` | Metadata, captions, and inactive navigation labels |
| `card` | `#FFFFFF` | `#23262A` | Raised surfaces such as menus and notices |
| `primary` | `#12695F` | `#83DED0` | Main action, played progress, and selected accents |
| `primary-hover` | `#1C2C3A` | `#A5EADF` | Hover fill for a web primary button |
| `primary-foreground` | `#EDF5F7` | `#16181B` | Text and icons on the main action |
| `secondary` | `#E2E4E7` | `#2D3136` | Quieter actions, interaction fills, and cover placeholders |
| `link` | `#2B5DB0` | `#6699EF` | Links and focus outlines |
| `destructive` | `#A8201F` | `#FF9C98` | Destructive actions and invalid control borders |
| `border` | `#C9CCD0` | `#3C4147` | Dividers and surface edges |
| `input` | `#767C83` | `#7D848C` | Field outlines and unplayed progress in the open player |
| `cover-edge` | `#16181B29` | `#F1F2F329` | Faint artwork edge, with alpha |
| `backdrop` | `#00000080` | `#00000080` | Scrim behind an Android menu |

Home, Library, Search, Settings, navigation, notices, and the wide side panel use the base palette. The open player and its lists use the playing cover's light, or the first offer's once something has ended. The collapsed player and wide playback bar keep that lighting still. An eligible item page uses its own cover for the header fade and main action, and returns to the base palette before the list starts. Use the neutral fallback when the cover is absent, unreadable, or effectively grey. Keep destructive actions red. The device selects light or dark by default, with a Settings override. TV stays dark and follows the cover in focus. [Color rules and cover-light calculation](visual-design.md#color)

## Typography

| Role | Family | Size at default scale | Weight | Line height | Tracking | Use |
| --- | --- | --- | --- | --- | --- | --- |
| `display` | Mona Sans, 125% width | 48 px | 400 | 1.15 | −0.035 em | Page titles |
| `heading` | Mona Sans, 125% width | 32 px | 400 | 1.2 | −0.025 em | Section headings |
| `title` | Commissioner | 20 px | 400 | 1.4 | 0 | Smaller titles, such as menu headings |
| `body` | Commissioner | 16 px | 400 | 1.5 | 0 | Lists, buttons, fields, and reading text |
| `caption` | Commissioner | 14 px | 400 | 1.4 | 0 | Metadata and timestamps |
| `label` | Commissioner | 12 px | 400 | 1.4 | 0 | Bottom navigation only |

Use regular weight by default. Reserve bold for the current Track, the collapsed player's title, the current view of the library, the current page in the wide navigation, the chosen card or segment of a group, and bold words in an Episode's notes. Use the system fallback for Greek and Cyrillic headings. On Android, use the app's `Text` and apply `font-sans` to a `TextInput` that displays readable text. [Type rules](visual-design.md#type)

## Layout

Work in 4-unit steps. Start with a 24-unit page gutter, 16 units between neighboring covers, and 40 units between sections. Use whitespace to group related content. Keep title and metadata close together, and put more space between sections. On Android phone, give both one line each in lists, rows of covers and on Home, and cut off long ones at the normal text size. [Long names](screens.md#long-names)

Use equal-width columns in the albums grid and Recent Queues. Keep covers at a shared height within a row and let wide artwork fill its column. Let the grid choose its column count from the available width and text size. The existing album grid starts with a 152 px minimum column at default text size in the browser and 152 dp on Android. The library starts airy, with the artist or author below the title. Compact is the listener's density setting. [Cover rules](visual-design.md#covers) · [Density](visual-design.md#density)

## Elevation & Depth

| Layer | Treatment |
| --- | --- |
| Page and library tiles | Flat `background`. Use `border` for dividers and `cover-edge` on the artwork. |
| Fixed chrome | Base surface with an edge divider. Keep the wide player bar's top border and the side panel's start border. |
| Floating chrome | Use a border and the existing `shadow-lg` on the collapsed player. Web menus and notices use the same shadow over a raised surface. |
| Android menu | Bordered `card` sheet over the shared `backdrop` scrim. |

On web, `shadow-lg` uses two black layers at 10% opacity, with offset/blur/spread of 10/15/−3 px and 4/6/−4 px. The glow behind the open player's cover comes from the artwork and extends by 16% of the cover size. Keep text clear of it. [Cover rules](visual-design.md#covers)

## Components

Use the existing primitives and variants so controls inherit theme and state styles. [Building it](visual-design.md#building-it) · [Web component sheet](../apps/web/src/component-sheet.tsx)

| Component | Treatment and states |
| --- | --- |
| Buttons | Use pill shapes for labeled actions and circles for icon actions. The default web button is at least 44 px tall with 24 px horizontal padding at default text size. Use `primary` with `primary-foreground` for the main action, `secondary` for quieter actions, and ghost for low-emphasis icon actions. On web, the primary hover uses `primary-hover` and ghost hover uses `secondary`. Preserve the 2 px focus-visible outline, pressed or expanded treatment, and 50% opacity for disabled buttons. Android controls give feedback on press. Disconnecting a server uses an outlined pill in `destructive`, away from every other button. |
| Cover tiles and rows | Show the whole cover with a 2-unit radius and faint edge. Put the title and metadata beneath a tile or beside the cover in a list. Keep browsing tiles flat and show a visible focus outline on the tile link. Give interactive Track rows a quiet hover or press state and show the current Track in bold. |
| Fields and selects | Give fields a visible label, 12-unit radius, `background` fill, `foreground` text, and an `input` border. Use the focus outline for keyboard focus on web. Native selects use pill corners, an end-aligned caret, and the existing disabled style. The `sort` look, for the order of a list, is 36 units tall at default text size, with Phosphor's `arrows-down-up` before the word in place of the caret. Pair validation text with the invalid state. |
| Segmented control | For a few short choices side by side, such as the two ways to sign in to Navidrome. A `secondary` ground with 12-unit corners, and the chosen one raised to `background` in bold. Announced as radio buttons. At large text, the choices stack. |
| Choice cards | For a few choices that a picture explains, such as the theme. Flat `card` surfaces with 16-unit corners, side by side. The chosen one has a 2-unit `primary` border and a bold name. Announced as radio buttons. At large text, they stack with the name beside the picture. |
| Settings rows | Flat and at least 64 units tall, with a `border` line between them: an outline icon, the name in regular weight, its current value below in `muted-foreground`, and a caret. A list of choices has the same lines, with the radio button at the end. Only the group of servers is raised, as one `card` with 16-unit corners. At large text, the icons and carets give way to the words. |
| Switch | For a setting that is on or off, at the end of its row. `primary` when on, and an `input` outline when off. The whole row responds. |
| Navigation and tabs | Wide top navigation uses bold text and a primary underline for the current page. Narrow navigation uses labeled Phosphor icons, outline for inactive and filled for current. The current icon and label use `primary`, and every label has regular weight. Library tabs use primary-filled pills for the selected Medium and an underline for the selected nested view. Pills are 36 units tall at default text size and grow with larger text. The Medium pills have an [icon](visual-design.md#icons), outline for inactive and filled for selected. A row of tabs or pills stays on one line and [scrolls sideways](screens.md#library) to the edge of the screen. Preserve focus styling as well as selection styling. |
| Playback | Use Phosphor filled icons for play, pause, and skip. The open player has a seekable progress line, a wave for a Track, one arch per Chapter for a Book, and swells for an Episode. The collapsed player uses a thin, straight, read-only line along the card's edge. Its play circle is 40 units with a 20-unit icon, inside a target of 48 dp on Android and 44 px in the browser. Next is 22 units, and forward 32. |

## Do's and Don'ts

**Do**

- Reuse the theme roles in both themes and route cover-derived color through the shared cover-light components.
- Check contrast at the worst spot of a tinted background. Aim for at least 4.5:1 on main text and 3:1 on icons and focus outlines. Use a plain background when the device requests more contrast. [Design rules](accessibility-and-text.md#design-rules)
- Name icon-only controls for assistive technology. When a search result or mixed listening row uses a progress shape, write the Medium in words too. [Icons](visual-design.md#icons) · [Naming the Medium](accessibility-and-text.md#design-rules)
- Respect Reduce motion. The open player's cover background drifts only during playback, and the Track wave settles when paused. Cover colors normally fade over about a second. Theme switches are immediate. [Motion](visual-design.md#motion)

**Avoid**

- Cropping tall Books into squares or putting strong shadows on every tile.
- Spreading the current cover's color through browse screens, navigation, or notices.
- Baking hex values into screen code or using color alone to signal focus, selection, or an error.

## Responsive Behavior

| Surface | Layout and collapse |
| --- | --- |
| Android phone and browser or Windows below 48 rem (768 px at default text size) | Bottom navigation for Home, Library, and Search. Open Settings from the gear in Home's top corner. The collapsed player floats above the navigation. Move the wide side panel's content into the full player. With two Parked covers, give the title room by dropping the next control. |
| Browser and Windows at 48 rem and up | Top navigation includes Settings. The Home progress lines can sit side by side. The full-width playback bar stays at the bottom and a side panel can stay open as the listener browses. The breakpoint follows browser text size. |
| Android TV | Use the dark, remote-first layout. On the 960 × 540 dp design canvas, allow 48 dp at each side and 27 dp at top and bottom. Use visible focus rings, slight growth for focused covers, and a still background drawn from the focused cover. [TV interface](tv-interface.md#layout) · [TV focus](tv-interface.md#focus) |

In a narrowing Track table, drop the date columns, then album, then move the artist beneath the title. Keep those sort options available. Minimum interactive button targets are 48 dp on Android and 24 CSS px in the browser and on Windows. At larger text sizes, let titles wrap, shrink the player cover first, and allow scrolling. Keep focused controls clear of the playback bar and notices. [Getting around](screens.md#getting-around) · [Track table](screens.md#the-table-of-tracks) · [Large text and target sizes](accessibility-and-text.md#design-rules)

## Agent Prompt Guide

**Quick color reference.** In light mode, use canvas `#F3F4F5`, surface `#FFFFFF`, text `#16181B`, action `#12695F`, and focus `#2B5DB0`. In dark mode, use canvas `#16181B`, surface `#23262A`, text `#F1F2F3`, action `#83DED0`, and focus `#6699EF`. Use the corresponding theme roles in code.

**Ready-to-use prompts**

- **Library grid.** “Design the Soundfold Albums view in light and dark. Use the Fluid base palette, a wide Mona Sans heading, and Commissioner titles with muted artist names. Use equal-width columns, show each cover whole, and preserve the cover edge and visible keyboard focus.”
- **Search.** “Design a Soundfold Search screen with a labeled input, a clear focus outline, and one ranked list of results. Give each row a cover, title, and text naming its Medium. Keep the screen neutral and preserve playback access at narrow and wide widths.”
- **Item page.** “Design a Soundfold Book page with the whole cover, title, author, and a prominent Resume button above the Chapters. Fade the Book's own cover hue through the header and main action. Return to the neutral palette before the Chapters. Show how the page wraps at 200% text.”
- **Player.** “Design the Soundfold Episode player around its cover and the swell-shaped seek line. Use the playing cover's light, legible controls, and a neutral fallback. Include a Reduce motion state and a compact read-only progress line in the collapsed player.”
