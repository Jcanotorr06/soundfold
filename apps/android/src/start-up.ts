// PROTOTYPE. Times the added Intl parts, and asks Hermes what it has before they are added.
import { hermesFacts } from "./probe/facts.ts";

const facts = hermesFacts();
const t0 = performance.now();
require("@formatjs/intl-locale/polyfill-force.js");
const t1 = performance.now();
require("@formatjs/intl-pluralrules/polyfill-force.js");
require("@formatjs/intl-pluralrules/locale-data/en.js");
const t2 = performance.now();
new Intl.PluralRules("en").select(2);
const t3 = performance.now();
require("@formatjs/intl-pluralrules/should-polyfill.js").shouldPolyfill("en");
const t4 = performance.now();
require("@soundfold/text").loadText();
const t5 = performance.now();
const ms = (a: number, b: number) => Math.round((b - a) * 10) / 10;
export const startUp = {
  locale: ms(t0, t1),
  plurals: ms(t1, t2),
  firstPlural: ms(t2, t3),
  checkInstead: ms(t3, t4),
  text: ms(t4, t5),
};
export { facts };
console.log("PROBE start-up " + JSON.stringify(startUp));
console.log(
  "PROBE lacks " +
    Object.entries(facts)
      .filter(([, has]) => !has)
      .map(([name]) => name)
      .join(" "),
);
