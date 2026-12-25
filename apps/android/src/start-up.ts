// Hermes has no Intl.Locale or Intl.PluralRules, which Lingui's plurals need. The ordinary "polyfill"
// files first check what is missing, and that check slows every start.
import "@formatjs/intl-locale/polyfill-force.js";
import "@formatjs/intl-pluralrules/polyfill-force.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import { loadText } from "@soundfold/text";

loadText();
