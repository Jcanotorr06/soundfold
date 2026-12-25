import { plural, t } from "@lingui/core/macro";

// PROTOTYPE. What Hermes has, asked on the device before any polyfill could answer for it.
export function hermesFacts(): Record<string, boolean> {
  const has = (path: string) => {
    let value: unknown = globalThis;
    for (const name of path.split("."))
      value = (value as Record<string, unknown> | undefined)?.[name];
    return value !== undefined;
  };
  return Object.fromEntries(
    [
      "Intl.PluralRules",
      "Intl.Locale",
      "Intl.Segmenter",
      "Intl.ListFormat",
      "Intl.RelativeTimeFormat",
      "Intl.DisplayNames",
      "Intl.DurationFormat",
      "Intl.Collator",
      "Intl.DateTimeFormat",
      "Intl.NumberFormat",
      "Array.prototype.toSorted",
      "Array.prototype.toReversed",
      "Array.prototype.toSpliced",
      "Array.prototype.with",
      "Array.prototype.findLast",
      "Array.prototype.at",
      "Array.fromAsync",
      "Object.groupBy",
      "Map.groupBy",
      "Promise.withResolvers",
      "Promise.try",
      "Set.prototype.union",
      "Iterator.prototype.map",
      "Iterator.from",
      "structuredClone",
      "WeakRef",
      "FinalizationRegistry",
      "Temporal",
      "AbortSignal.timeout",
      "AbortSignal.any",
      "TextDecoder",
      "TextEncoder",
      "crypto.randomUUID",
      "crypto.subtle",
      "URL",
      "queueMicrotask",
      "String.prototype.isWellFormed",
      "RegExp.escape",
      "Error.captureStackTrace",
      "Uint8Array.fromBase64",
    ].map((name) => [name, has(name)]),
  );
}

export const plurals = () =>
  [0, 1, 2, 1.5, 21]
    .map((n) => t`${plural(n, { one: "# Track", other: "# Tracks" })}`)
    .concat(
      [1, 2, 3, 4, 11, 21, 22].map((n) =>
        new Intl.PluralRules("en", { type: "ordinal" }).select(n),
      ),
    );
