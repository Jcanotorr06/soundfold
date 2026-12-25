// Wording that every app shares: Medium names, dates, lengths and error messages.
import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";

import { messages } from "./locales/en.po";

/** Makes the app's words available. Call it once, before showing any text. */
export function loadText(): void {
  i18n.loadAndActivate({ locale: "en", messages });
}

/** Names a whole Medium, as in a heading. One item says what it is instead: "Book · Jane Austen". */
export function mediumHeading(medium: "music" | "audiobook" | "podcast"): string {
  switch (medium) {
    case "music":
      return t`Music`;
    case "audiobook":
      return t`Audiobooks`;
    case "podcast":
      return t`Podcasts`;
  }
}
