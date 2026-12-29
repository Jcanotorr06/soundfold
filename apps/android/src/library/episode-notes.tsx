import { useLingui } from "@lingui/react/macro";
import type { NoteBlock, NoteText, SourceFailure } from "@soundfold/core";
import { notesError } from "@soundfold/text";
import * as Result from "effect/Result";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { AccessibilityInfo, Linking, Pressable, ScrollView, View } from "react-native";

import { Text } from "../components/text.tsx";
import { notices } from "../start-up.ts";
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
}: {
  readonly id: string;
  readonly showId: string;
  readonly inPlayer?: boolean;
}) {
  const { t } = useLingui();
  const [attempt, setAttempt] = useState(1);
  const title = (
    <Text
      accessibilityRole="header"
      className={`text-title text-foreground ${inPlayer ? "py-2" : "mb-2"}`}
    >
      {t`Notes`}
    </Text>
  );
  const notes = (
    <Notes key={attempt} id={id} showId={showId} onTryAgain={() => setAttempt(attempt + 1)} />
  );
  if (!inPlayer)
    return (
      <>
        {title}
        {notes}
      </>
    );
  return (
    <View className="flex-1">
      {title}
      <ScrollView nestedScrollEnabled className="flex-1">
        {notes}
      </ScrollView>
    </View>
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
  const { t } = useLingui();
  const library = useRunningLibrary("shows");
  const run = useCommand();
  const [notes, setNotes] = useState<Result.Result<ReadonlyArray<NoteBlock>, SourceFailure>>();
  useEffect(() => {
    if (!library) return;
    const left = new AbortController();
    run(library.readNotes({ id, showId }), left.signal).then(
      (result) => {
        setNotes(result);
        // TalkBack stays silent when a live region appears together with its text.
        if (Result.isFailure(result))
          AccessibilityInfo.announceForAccessibility(notesError(result.failure.reason));
      },
      (defect: unknown) => {
        // Leaving the page interrupts it, which is no failure.
        if (!left.signal.aborted) throw defect;
      },
    );
    return () => left.abort();
  }, [library, run, id, showId]);
  if (notes === undefined)
    return <Text className="text-body text-muted-foreground">{t`Loading the notes…`}</Text>;
  if (Result.isFailure(notes))
    return (
      <>
        <Text className="text-body text-foreground">{notesError(notes.failure.reason)}</Text>
        <Pressable
          accessibilityRole="button"
          className="mt-4 min-h-12 justify-center self-start rounded-full bg-secondary px-6 py-2 active:opacity-80"
          onPress={onTryAgain}
        >
          <Text className="text-lg text-foreground">{t`Try again`}</Text>
        </Pressable>
      </>
    );
  if (notes.success.length === 0)
    return <Text className="text-body text-muted-foreground">{t`This Episode has no notes.`}</Text>;
  return <Blocks blocks={notes.success} />;
}

function each<Part>(parts: ReadonlyArray<Part>, draw: (part: Part, place: number) => ReactNode) {
  return parts.map((part, place) => (
    // oxlint-disable-next-line react/no-array-index-key -- Notes never change while they are shown.
    <Fragment key={place}>{draw(part, place)}</Fragment>
  ));
}

const Blocks = ({ blocks }: { readonly blocks: ReadonlyArray<NoteBlock> }) => (
  <View className="gap-4">
    {each(blocks, (block) =>
      block.kind === "paragraph" ? (
        <Text className="text-body text-foreground">
          {each(block.content, (piece) => (
            <Piece piece={piece} />
          ))}
        </Text>
      ) : (
        <View className="gap-2">
          {each(block.items, (item, place) => (
            <View className="flex-row gap-2">
              <Text className="min-w-6 text-end text-body text-foreground">
                {block.ordered ? `${place + 1}.` : "•"}
              </Text>
              <View className="flex-1">
                <Blocks blocks={item} />
              </View>
            </View>
          ))}
        </View>
      ),
    )}
  </View>
);

function Piece({ piece: { text, bold, italic, href } }: { readonly piece: NoteText }) {
  const run = useCommand();
  const look = `${bold ? "font-bold" : ""} ${italic ? "italic" : ""}`;
  if (href === undefined) return <Text className={look}>{text}</Text>;
  return (
    <Text
      accessibilityRole="link"
      className={`${look} text-link underline`}
      onPress={() =>
        // It fails without an app for it, such as one for email.
        void Linking.openURL(href).catch(() => run(notices.show({ type: "link-unopened" })))
      }
    >
      {text}
    </Text>
  );
}
