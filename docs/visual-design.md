# Visual design

How Soundfold looks. The direction is called **Fluid**: the cover is the light source for the player, the rest of the app stays neutral, and one line carries progress. The [calmer color prototype](https://github.com/Jcanotorr06/soundfold/tree/prototype/calmer-color/prototypes/calmer-color) shows it. The [first one](https://github.com/Jcanotorr06/soundfold/tree/prototype/visual-direction/prototypes/visual-direction) lit every screen from the cover, and holds two directions that weren't chosen.

[Accessibility and text](accessibility-and-text.md#design-rules) sets the contrast, motion, text size and button size that every screen must meet.

## Color

Color from a cover means one of two things: this is playing, or this page is about this item. Once [something has ended](screens.md#when-playback-ends), the first thing offered takes the place of what is playing.

| Where | Color |
| --- | --- |
| The open player, with the lists inside it | Lit by the cover of what is playing: background, text, buttons and borders |
| The collapsed player, and the bar in a wide browser | The same, but the background never moves |
| The page of an album, Book, Show or Episode, or of an artist or author with a picture of their own | A [fade](#item-pages) from its own cover, whatever is playing |
| Everything else, such as Home, the library, search, Settings, the navigation, notices, and the browser's side panel | The [base palette](#base-palette) |

On TV, the color follows the cover in focus on every screen. Whether TV should be calmer too is decided when its stage starts.

### Lit by a cover

- The background is a tiny, blurred copy of the cover. Its hues are kept, but its lightness is squeezed into a band that text can sit on.
- Text is then darkened or lightened until it is readable on the worst spot of that background.
- A cover with almost no color gives a neutral player or page, never an invented tint. A small colored label on it doesn't count.
- Buttons, links and surfaces take the cover's main hue. Red for anything destructive stays red on every cover.
- Without a cover, or with one whose colors can't be read, the player or page uses the [base palette](#base-palette). A cover that can't be read is still shown.
- The blur is made once per cover and kept as a small image, for the last 200 covers until the app closes. Nothing is blurred while the screen is drawn.
- Light or dark follows the device. **Settings → Appearance** can force either one. TV is always dark.

Starting values, in OKLCH:

| | Light | Dark |
| --- | --- | --- |
| Background lightness | 0.74 to 0.98 | 0.16 to 0.46 |
| Chroma, at most | 0.12 | 0.13 |

A cover counts as grey when under 8% of its pixels have a chroma above 0.03.

One shared calculation in `packages/design` works out the background, every color and the neutral fallback. Each app shrinks the cover to 32 by 32 pixels, hands them over, and shows the result with its own `CoverLight`. Only what sits in a `Lit` inside it takes the colors. The browser reads the pixels from a canvas, which works only when the cover's server allows it. Android uses `expo-image-manipulator`.

### Item pages

- The color is the cover's main hue at one strength: in OKLCH, lightness 0.86 and chroma 0.085 in light, 0.36 and 0.105 in dark.
- It is strongest behind the cover and title, and has faded into the background before the list starts. It scrolls with the page and never moves by itself.
- The main button takes the cover's color too. Text, links, borders, the other buttons and the list keep the base palette.
- A page made of several covers, such as a playlist, genre, series or collection, stays neutral, because no single color is right. So does the page of an artist who only borrows the cover of an album.
- When the device asks for more contrast, the page is plain.
- Every such page is built from one part: `ItemPage` in the browser and `ItemHeader` on Android.

### Base palette

These are the colors of the app wherever no cover gives any. The greys have almost no hue, so that they don't tint the covers beside them.

| | Light | Dark |
| --- | --- | --- |
| Background | `#F3F4F5` | `#16181B` |
| Raised surface | `#FFFFFF` | `#23262A` |
| Text | `#16181B` | `#F1F2F3` |
| Main action | `#12695F` | `#83DED0` |
| Link and focus outline | `#2B5DB0` | `#6699EF` |

Teal and blue are darker in light, because the originals are too pale to read there. The other shades, such as borders, are in `packages/design/src/tokens.ts`.

## Covers

- Always show a cover whole, on every device. Books arrive with both square and tall covers, so no fixed crop is safe.
- Covers side by side share one height, and their width follows. In a grid of covers and in a sideways row, every column is as wide as the next, so a cover that is wider than it is tall fills the width instead.
- In the player, the cover's colors glow outwards from it, by 16% of its size. Text stays clear of the glow.
- A faint edge keeps a white cover visible on a white screen.

## Progress line

Each Medium has its own shape: a wave for a Track, one arch per Chapter for a Book, and uneven swells for an Episode, where a wider swell also rises higher. A small version of the same shape marks items in mixed lists: ripples, two even arches, or a low swell before a high one. In Pick up again, it fills as far as the item was heard.

## App icon

The icon is the progress line: one ripple and one arch, on its own dark navy, `#101923`. Teal is what has been played, blue is what is left, and the pale marker is the Place.

- `packages/design/icon/icon.svg` is the source. After changing it, run `pnpm icons` to draw every other form, and commit them.
- **Android** has a color icon, a one-color one for themed icons, and a one-color drawable for the playback notification. The app starts on the icon's dark ground. In one color, what is left is fainter.
- **Browser** has a tab icon, and icons for when a listener adds Soundfold to a home screen. Its manifest doesn't ask to open as an app, so most browsers open an ordinary page.
- **Soundfold Dev** has a pale ground and a blue band that says DEV, also in one color. The build uses `dev-foreground.png` and `dev-monochrome.png` from `apps/android/icons`, on `#EDF5F7`.

## Wordmark

The name as a logo is "soundfold" in wide Mona Sans, in lowercase, with a dot in the main action color, teal like the played part of the [icon](#app-icon). The dot is drawn larger than the font's own full stop, whose color would be lost. It is on the [welcome](connecting-sources.md#signing-in) and in **Settings → About**, and nowhere on everyday screens. Screen readers say "Soundfold". Each app draws it with its own `Wordmark`.

## Icons

Both apps use [Phosphor](https://phosphoricons.com) icons, which are under the MIT licence: the outline version, and the filled one for the current tab, the chosen Medium, a Downloaded Track, and play, pause and skip. Android draws them with `react-native-svg`. An icon without a word beside it needs an accessible name. A server has the icon of its first Medium on a neutral tile, never its own logo.

Where the listener chooses a Medium, in the Library and in Search, Music has `music-notes`, Books `book-open` and Shows `microphone`, each beside its name. The other pills have words only.

`packages/design/src/icons.ts` holds the path of each icon in use, copied from `@phosphor-icons/core`, and each app draws them with its own `Icon`. Both apps ship `LICENSE.phosphor`, which sits beside that file, as `licences/phosphor.txt`: in the browser app's build, and in the APK's assets.

## Type

| Font | Used for |
| --- | --- |
| Mona Sans, wide | Headings: the `display` and `heading` sizes |
| Commissioner | Everything smaller: lists, buttons, navigation, captions and the collapsed player |

Both are in regular weight. Bold is only for the current Track or Chapter in a list, the title in the collapsed player, the current view of the library, the current page in the navigation of a wide window, the chosen theme's card in Settings, and what an Episode's notes make bold. In the bottom navigation, the filled icon and the color of the main action show the current tab, so its label is no heavier than the others. Those labels have a size of their own, `label`, which is the smallest and isn't for anything else. The light weight is too thin for small captions, for text over color and for TV. Commissioner takes less room than wide Mona Sans, which matters most in titles and lists. It also has Greek and Cyrillic. Mona Sans lacks them, so a heading in either uses the device's own font.

Both come from their Fontsource packages. Android can't read the font format in those, so `apps/android/fonts` holds the original files. On Android, write text with the app's own `Text`, which sets the typeface and keeps the tails of letters whole at large text. A `TextInput` doesn't get the typeface from there, so give it `font-sans`. One that shows only dots goes without.

## Density

The library starts airy, with the author or artist under each title. **Compact** is a setting: more covers per row, without that name.

## Motion

- The open player's background drifts slowly while playing. Nothing else does, and on TV it stays still too.
- It holds still when paused, and when there is no cover to take a picture from, so that nothing is drawn for no reason.
- Colors melt over about a second when the cover changes. When light turns to dark, they change at once.
- The Track wave ripples while playing and settles when paused. Book and Episode lines keep their shape.
- The ring on Play [turns while it waits](screens.md#player) to hear about a newer Place.
- All of it stops under [Reduce motion](accessibility-and-text.md#design-rules).

On Android, the background moves on Android's own thread, so it stays smooth while TypeScript is busy. Text and surfaces melt in steps of about 60 ms, because each step redraws every component in the player that uses a theme color. Screens outside it aren't redrawn. Uniwind keeps the styles of every step, so the app drops them when it goes to the background.

On a Pixel 9 with its screen at 60 Hz, [measured](journeys.md#cover-light) for 20 seconds each on December 25, 2026, with the whole screen lit:

| Background | Frames a second | Frames that came late | 99% of frames took at most |
| --- | --- | --- | --- |
| Drifting | 60 | 0 of 1,211 | 8 ms |
| Melting between eight covers, each read for the first time | 59 | 2 of 1,204 | 25 ms |
| Paused, or without a cover | 0 | None | Nothing is drawn |

Speed at 120 Hz and on a cheap TV box is untested.

## Building it

Use Tailwind for the browser and Windows UI. Use Tailwind through Uniwind in the Expo app, with separate phone and TV build settings so TV-specific styles apply to the TV profile. The values of color roles, spacing and type are in `packages/design/src/tokens.ts`. After changing one, run `pnpm tokens` to write each app's `tokens.css`, and commit both. Type and spacing get their classes there. Each app's `styles.css` maps the colors to its own. [Uniwind's Metro configuration](https://docs.uniwind.dev/api/metro-config#istv)

Reusable controls own their appearance and states. When a treatment is useful across features, give the control a named variant. Keep feature-specific styling with the feature and layout with the component arranging its children.

- **Browser and Windows** use semantic HTML and app-local primitives for common controls. The primitives start as [shadcn](https://ui.shadcn.com/) components on Base UI, copied into `apps/web` and restyled for Fluid. Its linter, `@shadcn/lint`, rejects hardcoded colors and restyling a primitive from a screen. Cover colors reach components through theme variables. TanStack Router handles pages and links. Put Tailwind classes with the component that renders the element. Use CSS for runtime theme variables and cases such as animations or browser integration that component utilities cannot express. The [table of Tracks](screens.md#the-table-of-tracks), used for the Tracks view and playlists, is rendered in the DOM. It draws only the rows near the window, and has one menu for all of them.
  To add a primitive, run `pnpm exec shadcn add <name>` in `apps/web`, never copy its source by hand. The CLI reads `apps/web/components.json` and writes to `apps/web/src/components/ui`. Keep our file when it offers to overwrite one. Then restyle the variants for Fluid, and show each one in `apps/web/src/component-sheet.tsx`. That page is at `/component-sheet/` in development, and the [journeys](journeys.md#web-app) check it. Colors for light and dark come from the theme variables in `apps/web/src/tokens.css`, which follow a theme forced in Settings. A link that looks like a button is a `Link` with `buttonVariants`, because `Button` is always announced as a button. [Lint checks](code-rules.md#accessibility-and-text) the last two.
- **Android phone and TV** both use [Expo Router](adr/0014-expo-router-with-our-own-focus-memory.md) and share one list of routes.
- **Android phone** uses native controls and app-local primitives styled with Uniwind. Screens use touch interactions. Its theme variables in `apps/android/src/tokens.css` have the web app's names and values, set with `@variant light` and `@variant dark`, because Uniwind can't read `light-dark()`. A color it can't read fails `pnpm --filter @soundfold/android bundle`, but not a Gradle build.
- **Android TV** gives the focused control a visible state and makes every action reachable with a remote. It draws its own screens, set out in [TV interface](tv-interface.md).
