# Accessibility and text

What every screen must do for listeners who use it differently, and how the app's words are written, translated and formatted.

## The bar

The phone, browser, Windows and TV apps aim for [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA, without claiming to be certified. For the parts that aren't a web page, follow the W3C's guide to [applying it to other software](https://www.w3.org/TR/wcag2ict-22/). A known gap gets a ticket and doesn't block a release.

[Android Auto](android-auto.md) draws its own screens. There, Soundfold supplies a clear name for every item and button.

### Main journeys

These work fully with a screen reader, with only a keyboard in the browser and on Windows, and with text at 200%:

1. Connect a Source.
2. Resume a Medium from home.
3. Find something in the library or by search, and play it.
4. Use every player control, including speed, the sleep timer, Chapters and the Queue.
5. Edit a playlist, the Queue or Up Next, including reordering without dragging.
6. Download something and remove it, on Android phone.

Other screens should work too, but only these are tested each time. On TV, TalkBack reads whatever has focus. How focus moves, and what TV leaves out of these journeys, is in [TV interface](tv-interface.md).

## Design rules

- **Contrast.** Main text is at least 4.5:1, and icons and focus outlines at least 3:1, on the worst spot of a cover-lit background or an [item page's color](visual-design.md#item-pages). When the device asks for more contrast, including a Windows contrast theme, the background becomes plain. On Android that means the high-contrast text setting. The separate contrast level in Android 14 and later can't be read without Kotlin of our own, so it has no effect yet.
- **Motion.** **Settings → Appearance** has **Reduce motion**: follow the device, which is the default, or always on. It stops the drifting background, the rippling line, the turning ring and color fades.
- **Naming the Medium.** Search, Pick up again and Just added say the Medium in words below the title, as in "Book · Jane Austen". Screen readers read the word and skip the small progress shape.
- **Episodes not yet Fetched.** Dim only the artwork. The text keeps its contrast, and the Fetch button shows the difference.
- **Large text.** Follow the device's text size with no upper limit. The headings of the welcome, the sign-in form and Settings are the exception: they stop growing where their longest word would break. The cover shrinks first, then the screen scrolls. Titles wrap instead of being cut off, with two exceptions at the normal text size or a smaller one: the [collapsed player](screens.md#collapsed-player), and [lists, rows and Home on the phone](screens.md#long-names). Screen readers still read them whole, and the item's page, its menu or the open player shows them.
- **Button size.** At least 48 dp on Android and 24 CSS pixels in the browser and on Windows. A button can be drawn smaller than the area that responds to a tap, as [**Sort by**](screens.md#library) and the pills are on Android, and the play button of the [collapsed player](screens.md#collapsed-player).
- **Notices.** A notice with a time limit stops counting while it has focus or the pointer is over it. On Android it stays until dismissed while a screen reader is on. A browser can't tell whether one is on. React Native doesn't report a mouse on Android, so only focus stops the count there.

### Screen readers

- Announce only notices, errors, finished actions and how much a search found. Track changes and progress stay silent, so that nothing talks over the music.
- In the browser and on Windows, moving to another page puts focus on its heading, so that a screen reader says where the listener is. Ctrl+K puts it in the search box instead.
- The progress line is a slider that reads as "12 minutes of 3 hours".
- Lengths and positions are read in full, such as "1 hour 2 minutes" for "1:02:00".

### Keyboard

Space plays and pauses, unless a button or text box that uses it has focus. In [the table of Tracks](screens.md#the-table-of-tracks) it selects, and [while there are offers](screens.md#when-playback-ends) it scrolls the page. Ctrl+K opens search, ready to type. In the browser and on Windows, F6 moves to the notice, so that its button can be reached before its time is up, however long the page is. When a notice goes while it has focus, focus returns to where it was. There are no single-letter shortcuts, because they clash with typing and with screen readers.

## Text

v1 is in English only, but all of the app's own text goes through [Lingui](https://lingui.dev/) from the first screen. Names and descriptions from a Source are shown as they are.

- **On screens,** write English inside Lingui's `Trans`, `Plural` and `t`. Keep a sentence in one message, with its values inside it, so that a translator can reorder it.
- **Outside React,** as in Android Auto and notifications, use the same `t` from `@lingui/core/macro`.
- **The core sends facts, not sentences.** It reports `SourceUnreachable`, and the app turns that into words.
- **Shared wording lives in `packages/text`:** Medium names, dates, lengths and error messages. It uses `@lingui/core`, which has no React in it. Text for one screen stays with that screen.
- **One translation file per language** covers every app, in `packages/text/src/locales`. After changing any text, run `pnpm text` to update the English one, and commit it.

Lingui's transform must run before React Compiler. In `apps/web`, put `lingui({ macroTransform: true })` before the compiler in the Vite plugins. In `apps/android`, put `@lingui/babel-plugin-lingui-macro` first in the Babel plugins.

Each app must bundle a single copy of `@lingui/core`, because the words are loaded into it. pnpm can install one copy for the app and another for `packages/text`, and the app then shows a blank page or message IDs. `apps/web` prevents that with Vite's `resolve.dedupe`, and `apps/android` in its Metro settings.

### Android

Android's JavaScript engine, Hermes, lacks `Intl.PluralRules` and `Intl.Locale`, which plurals need. `apps/android/src/start-up.ts` adds FormatJS's versions before anything else runs. It imports them from `polyfill-force`, because [the ordinary import slows start-up](https://github.com/formatjs/formatjs/issues/4463). Creating a formatter or collator is also slow there, so create each one once and reuse it. T3 Code found both and [works around them](https://github.com/pingdotgg/t3code/blob/main/apps/mobile/src/i18n/intl-polyfills.ts).

Loading both takes about 8 ms on the Pixel 9, most of it for `Intl.Locale`, and 16 to 89 ms on emulators. [Lint](code-rules.md#checks) rejects the other parts of `Intl` that Hermes lacks, such as `Intl.ListFormat`.

### Adding a language

A language is added only when someone who reads it has checked it. The setting to choose one arrives with the second language. How outside translators contribute is decided after v1.

## Dates, lengths and names

- **Dates and clock.** Words are in the app's language, while date order and the 12 or 24-hour clock follow the device's region.
- **Recent dates** read "Today" and "Yesterday", then "12 Mar". The year appears only when it isn't this one.
- **Lengths** read "3 h 12 min", and positions "1:02:45". The length of a Track or a Chapter in a list is written like a position, "3:05".
- **Sorting names** is covered under [Library data](library-data.md#names).
- **Right-to-left layouts** aren't in v1. Write styles with "start" and "end" instead of "left" and "right", so that one can be added. Uniwind accepts both for margins, padding, position, borders, corners and text, and they swap sides in a right-to-left layout. Titles in Arabic or Hebrew must still display correctly inside the English layout.

## Checks

The [code rules](code-rules.md#accessibility-and-text) list the lint rules, and [Testing](testing.md#accessibility) says what is tested and what the owner tries.
