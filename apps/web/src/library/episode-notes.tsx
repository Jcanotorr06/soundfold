import { Trans } from "@lingui/react/macro";
import type { NoteBlock, NoteText } from "@soundfold/core";
import * as Result from "effect/Result";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "#components/ui/button.tsx";

import { useCommand } from "../use-command.ts";
import { useRunningLibrary } from "./use-library.ts";

/** An Episode's notes, which are asked for each time that it is opened. */
export function EpisodeNotes({ id, showId }: { readonly id: string; readonly showId: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [attempt, setAttempt] = useState(1);
  return (
    <section>
      <h2 ref={heading} tabIndex={-1} className="mb-2 text-title outline-none">
        <Trans>Notes</Trans>
      </h2>
      <Notes
        key={attempt}
        id={id}
        showId={showId}
        onTryAgain={() => {
          setAttempt(attempt + 1);
          // The button goes, and focus would go with it.
          heading.current?.focus();
        }}
      />
    </section>
  );
}

function Notes({
  id,
  showId,
  onTryAgain,
}: {
  readonly id: string;
  readonly showId: string;
  readonly onTryAgain: () => void;
}) {
  const library = useRunningLibrary("shows");
  const run = useCommand();
  const [notes, setNotes] = useState<ReadonlyArray<NoteBlock> | "failed">();
  useEffect(() => {
    if (!library) return;
    const left = new AbortController();
    run(library.readNotes({ id, showId }), left.signal).then(
      (result) => setNotes(Result.isSuccess(result) ? result.success : "failed"),
      (defect: unknown) => {
        // Leaving the page interrupts it, which is no failure.
        if (!left.signal.aborted) throw defect;
      },
    );
    return () => left.abort();
  }, [library, run, id, showId]);
  if (notes === undefined)
    return (
      <p className="text-muted-foreground">
        <Trans>Loading the notes…</Trans>
      </p>
    );
  if (notes === "failed")
    return (
      <>
        <p role="alert">
          <Trans>The notes couldn't be loaded.</Trans>
        </p>
        <Button className="mt-4" variant="secondary" onClick={onTryAgain}>
          <Trans>Try again</Trans>
        </Button>
      </>
    );
  if (notes.length === 0)
    return (
      <p className="text-muted-foreground">
        <Trans>This Episode has no notes.</Trans>
      </p>
    );
  return <Blocks blocks={notes} />;
}

function each<Part>(parts: ReadonlyArray<Part>, draw: (part: Part) => ReactNode) {
  return parts.map((part, place) => (
    // oxlint-disable-next-line react/no-array-index-key -- Notes never change while they are shown.
    <Fragment key={place}>{draw(part)}</Fragment>
  ));
}

const Blocks = ({ blocks }: { readonly blocks: ReadonlyArray<NoteBlock> }) => (
  <div className="flex flex-col gap-4 text-body">
    {each(blocks, (block) => {
      if (block.kind === "paragraph")
        return (
          <p className="whitespace-pre-line">
            {each(block.content, (piece) => (
              <Piece piece={piece} />
            ))}
          </p>
        );
      const items = each(block.items, (item) => (
        <li>
          <Blocks blocks={item} />
        </li>
      ));
      return block.ordered ? (
        <ol className="list-decimal space-y-2 ps-8">{items}</ol>
      ) : (
        <ul className="list-disc space-y-2 ps-8">{items}</ul>
      );
    })}
  </div>
);

function Piece({ piece: { text, bold, italic, href } }: { readonly piece: NoteText }) {
  const look = `${bold ? "font-bold" : ""} ${italic ? "italic" : ""}`;
  return href === undefined ? (
    <span className={look}>{text}</span>
  ) : (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`${look} underline focus-visible:outline-2 focus-visible:outline-ring`}
    >
      {text}
    </a>
  );
}
