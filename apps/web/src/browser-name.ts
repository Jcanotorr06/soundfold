/** The first that fits counts, because browsers also give the names of those they are made from. */
const browsers = {
  Edge: /Edg(?:A|iOS)?\//u,
  Opera: /OPR\//u,
  "Samsung Internet": /SamsungBrowser\//u,
  Firefox: /Firefox\/|FxiOS\//u,
  Chrome: /Chrome\/|CriOS\//u,
  Safari: /Safari\//u,
  Web: /^/u,
};
const systems = {
  iPhone: /iPhone/u,
  iPad: /iPad/u,
  Android: /Android/u,
  Windows: /Windows/u,
  ChromeOS: /CrOS/u,
  Mac: /Macintosh/u,
  Linux: /Linux/u,
};

const find = (names: Readonly<Record<string, RegExp>>, userAgent: string) =>
  Object.keys(names).find((name) => names[name]?.test(userAgent));

/** What to call this browser until the listener names it, such as "Firefox (Windows)". */
export function browserName(userAgent: string) {
  const system = find(systems, userAgent);
  return `${find(browsers, userAgent)}${system === undefined ? "" : ` (${system})`}`;
}
