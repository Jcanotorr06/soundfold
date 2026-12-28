import { expect, it } from "vite-plus/test";

import { type NoteBlock, readNotes } from "./notes.ts";

const paragraph = (text: string): NoteBlock => ({ kind: "paragraph", content: [{ text }] });

it("notes keep their paragraphs, lists, emphasis and links", () => {
  expect(
    readNotes(
      `<p>With <b>Ana <i>Núñez</i></b> &amp; Ben.<br>Read\n  <a href="https://example.com/a?b=1&amp;c=2">more</a>.</p>
      <ol><li>One</li><li><p>Two</p><ul><li>Inside</li></ul></li></ol>After`,
    ),
  ).toEqual([
    {
      kind: "paragraph",
      content: [
        { text: "With " },
        { text: "Ana ", bold: true },
        { text: "Núñez", bold: true, italic: true },
        { text: " & Ben.\nRead " },
        { text: "more", href: "https://example.com/a?b=1&c=2" },
        { text: "." },
      ],
    },
    {
      kind: "list",
      ordered: true,
      items: [
        [paragraph("One")],
        [paragraph("Two"), { kind: "list", ordered: false, items: [[paragraph("Inside")]] }],
      ],
    },
    paragraph("After"),
  ]);
});

it("notes without any markup keep their lines", () => {
  expect(readNotes("First line\r\nSecond & last\n\n\n\nNext <3")).toEqual([
    paragraph("First line\nSecond & last\n\nNext <3"),
  ]);
});

it("nothing in notes can run, load or reach anything but a web page or an address", () => {
  expect(
    readNotes(
      `<script>alert(1)</script><style>* { display: none }</style><iframe src="https://example.com">in</iframe>
      <p onclick="alert(1)" style="position: fixed">Safe<img src="x" onerror="alert(1)"><svg><script>alert(1)</script></svg></p>
      <a href="javascript:alert(1)">one</a> <a href=" JAVA&#10;SCRIPT:alert(1)">two</a> <a href="data:text/html,x">three</a>
      <a href="//example.com">four</a> <a href="mailto:ana@example.com">five</a>`,
    ),
  ).toEqual([
    paragraph("Safe"),
    {
      kind: "paragraph",
      content: [{ text: "one two three four " }, { text: "five", href: "mailto:ana@example.com" }],
    },
  ]);
});

it("no amount of empty lines, or of lists in lists, breaks the page", () => {
  expect(readNotes(`<p>One${"<br>&nbsp;".repeat(500)}Two</p>`)).toEqual([paragraph("One\n\nTwo")]);
  expect(readNotes(`<p>One${"<br> ".repeat(500)}Two</p>${"<p>&nbsp;</p>".repeat(500)}`)).toEqual([
    paragraph("One\n\nTwo"),
  ]);
  const deep = readNotes(`${"<ul><li>".repeat(5000)}Deep`);
  const depthOf = (blocks: ReadonlyArray<NoteBlock>): number =>
    Math.max(
      0,
      ...blocks.map((block) => (block.kind === "list" ? 1 + depthOf(block.items.flat()) : 0)),
    );
  expect(depthOf(deep)).toBeLessThan(6);
  expect(JSON.stringify(deep)).toContain("Deep");
  expect(readNotes("<p> </p><ul><li></li></ul>")).toEqual([]);
});

it("only the start of endless notes is read, because they are read while the listener waits", () => {
  const [first, second, ...others] = readNotes(`<p>One</p><p>${"Two ".repeat(1_000_000)}</p>`);
  expect(first).toEqual(paragraph("One"));
  expect(JSON.stringify(second).length).toBeLessThan(110_000);
  expect(others).toEqual([]);
});
