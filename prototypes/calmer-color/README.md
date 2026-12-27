# Prototype: calmer color

Throwaway. Which bar shape, second font and neutral background suit Soundfold once a cover's color shows only in the player and on an item's own page? Not for merging, and not a starting point for the app's code.

**Run it:** open `index.html` in a browser. There is nothing to install. On a phone it fills the screen, and **Options** opens the panel. **Today** and **New** switch between the app as it is and the choices made in the panel.

| Bars on the phone | Height, without Android's gesture area |
|---|---|
| Today | 166 dp |
| Card: the player floats, the navigation is attached | 129 dp |
| Attached: one row each | 120 dp |
| Both float | 132 dp |
| One row: player and icons side by side | 68 dp |

**Agreed before building it**

- Home, the library and search are neutral, buttons and text included. The collapsed and open player take the playing cover's color. Only the open player drifts.
- A page about one item always takes its own cover's color, in a gradient that ends before the list. Its main button does too. A grey cover gives a neutral page.
- Mona Sans stays for headings of 32 and 48. The second font has everything else.
- The collapsed player is one row with a thin, straight line that can't be dragged. Title and artist get one line each, and wrap at larger text sizes. Next gives way when two Mediums are Parked.
- Navigation has icons with labels. The bars don't hide on scrolling.
- The wide browser keeps its top navigation and full-width bar, which gains the cover's color.

**Decided on December 27, 2026:** the **Card**, **Commissioner**, **Graphite** and a color that **fades out**. Commissioner was chosen over Mona Sans at normal width because it also has Greek and Cyrillic. The other options stay in the panel.

**What was checked**

- On all 19 sample covers, both themes and all three backgrounds, text on an item page's color has a contrast of at least 4.5:1. The lowest is 4.54.
- Letters each font has: Commissioner has accented Latin, Greek and Cyrillic. Mona Sans and Hanken Grotesk have accented Latin only. Instrument Sans and Figtree also lack Vietnamese. Missing letters come from the device's own font.

**Real:** `design.js` is the app's own color calculation from `packages/design`, bundled unchanged. **Not real:** search, sorting, seeking, and the smaller player buttons.

**Sample content.** Books are real public domain titles with invented lengths. Everything else is invented. `art.js` is described in the README of the visual direction prototype, and the other covers are drawn in code. Fonts are under the SIL Open Font License. Icons are Phosphor, under MIT.
