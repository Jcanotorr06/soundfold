import { Trans, useLingui } from "@lingui/react/macro";
import type { NoteBlock, NoteText, SourceFailure } from "@soundfold/core";
import { notesError } from "@soundfold/text";
import * as Result from "effect/Result";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "#components/ui/button.tsx";

import { useCommand } from "../use-command.ts";
import { useRunningLibrary } from "./use-library.ts";

/**
 * An Episode's notes, which are asked for each time that it is opened. In the player they fill the height
 * that they get, and scroll inside it.
 */
export function EpisodeNotes({
  id,
  showId,
  inPlayer = false,
  close,
}: {
  readonly id: string;
  readonly showId: string;
  readonly inPlayer?: boolean;
  /** The button that closes them, where they have one of their own. */
  readonly close?: ReactNode;
}) {
  const { t } = useLingui();
  const heading = useRef<HTMLHeadingElement>(null);
  const [attempt, setAttempt] = useState(1);
  const title = (
    <h2 ref={heading} tabIndex={-1} className={`text-title outline-none ${inPlayer ? "" : "mb-2"}`}>
      {t`Notes`}
    </h2>
  );
  const notes = (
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
  );
  if (!inPlayer)
    return (
      <section>
        {title}
        {notes}
      </section>
    );
  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-14 items-center justify-between ps-4 pe-2">
        {title}
        {close}
      </div>
      <section
        aria-label={t`Notes`}
        // Without a link in them, the keyboard couldn't scroll them otherwise.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- What scrolls must take focus.
        tabIndex={0}
        className="min-h-0 grow overflow-y-auto overscroll-contain px-4 pb-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {notes}
      </section>
    </div>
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
  const [notes, setNotes] = useState<Result.Result<ReadonlyArray<NoteBlock>, SourceFailure>>();
  useEffect(() => {
    if (!library) return;
    const left = new AbortController();
    run(library.readNotes({ id, showId }), left.signal).then(setNotes, (defect: unknown) => {
      // Leaving the page interrupts it, which is no failure.
      if (!left.signal.aborted) throw defect;
    });
    return () => left.abort();
  }, [library, run, id, showId]);
  if (notes === undefined)
    return (
      <p className="text-muted-foreground">
        <Trans>Loading the notes…</Trans>
      </p>
    );
  if (Result.isFailure(notes))
    return (
      <>
        <p role="alert">{notesError(notes.failure.reason)}</p>
        <Button className="mt-4" variant="secondary" onClick={onTryAgain}>
          <Trans>Try again</Trans>
        </Button>
      </>
    );
  if (notes.success.length === 0)
    return (
      <p className="text-muted-foreground">
        <Trans>This Episode has no notes.</Trans>
      </p>
    );
  return <Blocks blocks={notes.success} />;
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
      className={`${look} text-link underline focus-visible:outline-2 focus-visible:outline-ring`}
    >
      {text}
    </a>
  );
}
