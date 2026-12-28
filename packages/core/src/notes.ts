import { Parser } from "htmlparser2";

// Anyone can write what is in an Episode's notes. The apps never get their HTML: only text, and what
// little is known here about how it looks.

export type NoteText = {
  /** A new line in it is one on the screen too. */
  readonly text: string;
  readonly bold?: true;
  readonly italic?: true;
  /** Always the address of a web page or an email address. */
  readonly href?: string;
};
export type NoteBlock =
  | { readonly kind: "paragraph"; readonly content: ReadonlyArray<NoteText> }
  | {
      readonly kind: "list";
      readonly ordered: boolean;
      readonly items: ReadonlyArray<ReadonlyArray<NoteBlock>>;
    };

const listed = (names: string) => new Set(names.split(" "));
/** What is in these isn't text to read. */
const UNREAD = listed("script style iframe noscript object svg template title");
const BOLD = listed("b strong h1 h2 h3 h4 h5 h6");
const ITALIC = listed("i em");
/** These are part of a line. Any other starts a paragraph, and so does what follows it. */
const INLINE = listed(
  "a abbr b br code del em font i img s small span strong sub sup time u script style iframe noscript object svg template title",
);

/** Without any of these, the lines are as somebody typed them. */
const MARKUP = /<(?:br|p|div|[ou]l|li|h[1-6])\b/iu;
/** In characters, with their markup. Tags that nobody closes take longer the more of them there are. */
const LONGEST = 100_000;
/** Lists inside one another, after which the rest stays in the last one. */
const DEEPEST = 4;

/** Reads notes, which can be HTML or only text, into what a screen can show safely. */
export function readNotes(notes: string): ReadonlyArray<NoteBlock> {
  const hasOwnLines = !MARKUP.test(notes);
  const root: Array<NoteBlock> = [];
  const lists: Array<{ readonly ordered: boolean; readonly items: Array<Array<NoteBlock>> }> = [];
  /** The lists that are open in the HTML, also those too deep to be shown. */
  let depth = 0;
  /** The paragraph so far, in pieces. They are only joined at its end, because notes can be long. */
  let content: Array<NoteText> = [];
  let [unread, bold, italic] = [0, 0, 0];
  const links: Array<string | undefined> = [];

  function endParagraph() {
    while (content.at(-1)?.text.trim() === "") content.pop();
    const pieces = content;
    content = [];
    if (pieces.length === 0) return;
    const list = lists.at(-1);
    if (list?.items.length === 0) list.items.push([]);
    (list?.items.at(-1) ?? root).push({ kind: "paragraph", content: joined(pieces) });
  }

  function add(text: string) {
    // As a browser does, one space at most, and none where a line starts.
    const collapsed = text.replace(/[ \t\n\r\f]+/gu, " ");
    const startsLine = /\s$/u.test(content.at(-1)?.text ?? "\n");
    const added = startsLine && collapsed.startsWith(" ") ? collapsed.slice(1) : collapsed;
    if (added === "" || (startsLine && added.trim() === "")) return;
    const href = links.at(-1);
    content.push({
      text: added,
      ...(bold > 0 ? { bold: true } : {}),
      ...(italic > 0 ? { italic: true } : {}),
      ...(href === undefined ? {} : { href }),
    });
  }

  function startLine() {
    // None where a paragraph starts, and one empty line at most.
    const [before, last] = content.slice(-2);
    if (!before || (before.text === "\n" && last?.text === "\n")) return;
    content.push({ text: "\n" });
  }

  const parser = new Parser(
    {
      onopentag(name, { href }) {
        if (UNREAD.has(name)) unread += 1;
        if (!INLINE.has(name)) endParagraph();
        if (name === "br") startLine();
        if (BOLD.has(name)) bold += 1;
        if (ITALIC.has(name)) italic += 1;
        if (name === "a") links.push(safeAddress(href));
        if (name === "li") lists.at(-1)?.items.push([]);
        if (name === "ul" || name === "ol") {
          depth += 1;
          if (depth <= DEEPEST) lists.push({ ordered: name === "ol", items: [] });
        }
      },
      ontext(text) {
        if (unread > 0) return;
        if (!hasOwnLines) return add(text);
        for (const [index, line] of text.split(/\r\n?|\n/u).entries()) {
          if (index > 0) startLine();
          add(line);
        }
      },
      onclosetag(name) {
        if (UNREAD.has(name)) unread -= 1;
        if (!INLINE.has(name)) endParagraph();
        if (BOLD.has(name)) bold -= 1;
        if (ITALIC.has(name)) italic -= 1;
        if (name === "a") links.pop();
        if (name === "ul" || name === "ol") {
          depth -= 1;
          if (depth >= DEEPEST) return;
          const list = lists.pop();
          const items = list?.items.filter((item) => item.length > 0) ?? [];
          if (list && items.length > 0)
            (lists.at(-1)?.items.at(-1) ?? root).push({ kind: "list", ...list, items });
        }
      },
    },
    { decodeEntities: true },
  );
  parser.end(notes.slice(0, LONGEST));
  endParagraph();
  return root;
}

/** Joins neighbors that look the same. A new line has no look of its own. */
function joined(pieces: ReadonlyArray<NoteText>) {
  const spans: Array<{ readonly look: Omit<NoteText, "text">; readonly texts: Array<string> }> = [];
  for (const { text, ...look } of pieces) {
    const last = spans.at(-1);
    const isSame =
      text === "\n" ||
      (last?.look.bold === look.bold &&
        last?.look.italic === look.italic &&
        last?.look.href === look.href);
    if (last && isSame) last.texts.push(text);
    else spans.push({ look, texts: [text] });
  }
  return spans.map(({ look, texts }, index) => {
    const text = texts.join("").replaceAll(" \n", "\n");
    return Object.assign({ text: index === spans.length - 1 ? text.trimEnd() : text }, look);
  });
}

const safeAddress = (href: string | undefined) => {
  const address = href?.trim();
  return address !== undefined && /^(?:https?:\/\/|mailto:)[^\s]+$/iu.test(address)
    ? address
    : undefined;
};
