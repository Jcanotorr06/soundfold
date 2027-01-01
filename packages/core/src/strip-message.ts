const REMOVED = "[…]";
/** The longest message worth keeping. */
const MOST = 300;

/** Neither a letter nor a digit, in any script. */
const APART = String.raw`[^\w\u00c0-\uffff]`;

const wordPattern = (word: string) =>
  new RegExp(
    `(^|${APART})${word.replaceAll(/[\\^$.*+?()[\]{}|/-]/gu, String.raw`\$&`)}(?=$|${APART})`,
    "giu",
  );

/**
 * Takes what could be private out of a library's error message, and with it more than strictly needed. A
 * file's path and an address can have spaces and any sign in them, so nothing after their start is kept.
 */
export function stripMessage(message: string, privateWords: ReadonlyArray<string>): string {
  let text = message.replaceAll(/\s+/gu, " ").trim();
  // The longest first, because one can be part of another.
  const words = privateWords.map((word) => word.replaceAll(/\s+/gu, " ").trim());
  for (const word of words.sort((one, other) => other.length - one.length))
    if (word !== "") text = text.replaceAll(wordPattern(word), `$1${REMOVED}`);
  text = text
    // From the first quote to the last, because a title can have quotes of its own.
    .replaceAll(/["“”„«»‹›‘`].*["“”„«»‹›’`]/gu, REMOVED)
    // An apostrophe isn't the first quote if there is a better one.
    .replaceAll(/(^|[\s([=:,])'.*'/gu, `$1${REMOVED}`)
    // One that was cut off has no last quote.
    .replaceAll(/["“”„«»‹›‘`].*/gu, REMOVED)
    .replaceAll(/(^|[\s([=:,])'.*/gu, `$1${REMOVED}`)
    .replaceAll(/'.*'/gu, REMOVED)
    // Addresses.
    .replaceAll(/\b[a-z][\w+.-]*:\/\/.*/giu, REMOVED)
    .replaceAll(/\b(?:blob|content|data|file):\S.*/giu, REMOVED)
    // Paths from the root of a disk.
    .replaceAll(/(^|[\s([=:,])(?:[a-z]:)?[\\/]{1,2}[^\s\\/].*/giu, `$1${REMOVED}`)
    .replaceAll(/\S+@\S+/gu, REMOVED)
    .replaceAll(/\b(?:[\w-]+\.)*[\w-]+:\d{2,5}\b/gu, REMOVED)
    .replaceAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b/gu, REMOVED)
    .replaceAll(/(?:[\da-f]{0,4}:){2,}[\da-f.]*/giu, REMOVED)
    // Credentials.
    .replaceAll(
      /\b(?:authorization|bearer|cookie|pass\w*|secret|\w*token|api-?key|[pstu])\s*[=:].*/giu,
      REMOVED,
    )
    .replaceAll(/\bbearer\s.*/giu, REMOVED)
    .replaceAll(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{20,}/giu, REMOVED);
  // What is left of a path has no start to go by, so a title with spaces could stay in part.
  const rest = text.replaceAll(/\b(?:application|audio|text|video)\/[\w.+-]+/gu, "");
  if (/[^\s\\/][\\/][^\s\\/]/u.test(rest)) return REMOVED;
  // The same goes for a file's name. The name of a host looks like one, but that of a class in Java ends
  // in a capital.
  if (/\w\.(?:[a-z][a-z\d]+|[A-Z][A-Z\d]{1,4})(?![.\w])/u.test(rest)) return REMOVED;
  return text.slice(0, MOST);
}
