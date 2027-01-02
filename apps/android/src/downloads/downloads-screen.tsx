import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type DownloadItem, mediumOfKind } from "@soundfold/core";
import { kindText, namesText } from "@soundfold/text";
import { type Href, useRouter } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";

import { Button } from "../components/button.tsx";
import { Icon } from "../components/icon.tsx";
import { Name, Text } from "../components/text.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { libraryOf, useLibrary } from "../library/use-library.ts";
import { KindLine } from "../playback/medium-mark.tsx";
import { LinkRow, Ruled, SettingsFrame } from "../settings/settings-parts.tsx";
import { useCommand } from "../use-command.ts";
import { stateIcons } from "./download-mark.tsx";
import {
  useDownloadProgress,
  useDownloads,
  useProgressWords,
  useUnfinishedDownloads,
} from "./use-downloads.ts";

/** Each Track can be a Download of its own, so there can be many. */
const AT_A_TIME = 50;

/** Opens the page of unfinished Downloads from Settings, and says how many there are. */
export function DownloadsRow() {
  const { t } = useLingui();
  const downloads = useDownloads();
  const { length } = useUnfinishedDownloads();
  if (!downloads) return null;
  return (
    <LinkRow
      to="/settings/downloads"
      start="arrowCircleDown"
      name={t`Downloads`}
      value={
        length === 0
          ? t`None unfinished`
          : plural(length, { one: "# unfinished", other: "# unfinished" })
      }
    />
  );
}

/** Every unfinished Download with its state. docs/failures-and-diagnostics.md#a-download-stalls */
export function DownloadsScreen() {
  const { t } = useLingui();
  const unfinished = useUnfinishedDownloads();
  const [shown, setShown] = useState(AT_A_TIME);
  return (
    <SettingsFrame name={t`Downloads`}>
      {unfinished.length === 0 ? (
        <Text className="mt-4 text-body text-muted-foreground">
          {t`Nothing is unfinished. What you Downloaded is in your library.`}
        </Text>
      ) : (
        <View className="mt-section">
          <Ruled>
            {unfinished.slice(0, shown).map((item) => (
              <DownloadRow key={`${item.kind} ${item.id}`} item={item} />
            ))}
          </Ruled>
        </View>
      )}
      {unfinished.length > shown && (
        <View className="mt-4">
          <Button
            look="secondary"
            text={t`Show more Downloads`}
            onPress={() => setShown(shown + AT_A_TIME)}
          />
        </View>
      )}
    </SettingsFrame>
  );
}

interface Found {
  readonly title: string;
  readonly coverId: string | undefined;
  /** Who made it, or its Show. */
  readonly detail: string;
  readonly opens: Href;
}

/** What the library says of it. Nothing if it is no longer there, which can be why it failed. */
function useFound({ kind, id }: DownloadItem): Found | undefined {
  const idOf = (wanted: DownloadItem["kind"]) => (kind === wanted ? id : "");
  const track = useLibrary("music", (library) => library.track(idOf("track")));
  const album = useLibrary("music", (library) => library.album(idOf("album"))?.album);
  const playlist = useLibrary("music", (library) => library.playlist(idOf("playlist")));
  const book = useLibrary("books", (library) => library.book(idOf("book")));
  const episode = useLibrary("shows", (library) => library.episode(idOf("episode")));
  if (track)
    return {
      title: track.title,
      coverId: track.coverId,
      detail: track.artist,
      // A Track has no page of its own.
      opens: { pathname: "/library/albums/[id]", params: { id: track.albumId } },
    };
  if (album)
    return {
      title: album.title,
      coverId: album.coverId,
      detail: album.artist,
      opens: { pathname: "/library/albums/[id]", params: { id } },
    };
  if (playlist)
    return {
      title: playlist.title,
      coverId: playlist.coverId,
      detail: "",
      opens: { pathname: "/library/playlists/[id]", params: { id } },
    };
  if (book)
    return {
      title: book.title,
      coverId: book.coverId,
      detail: namesText(book.authors),
      opens: { pathname: "/library/books/[id]", params: { id } },
    };
  if (episode)
    return {
      title: episode.title,
      coverId: episode.show.coverId,
      detail: episode.show.title,
      opens: { pathname: "/library/episodes/[id]", params: { id } },
    };
  return undefined;
}

function DownloadRow({ item }: { readonly item: DownloadItem }) {
  const { t } = useLingui();
  const run = useCommand();
  const router = useRouter();
  const downloads = useDownloads();
  const found = useFound(item);
  const progress = useDownloadProgress(item);
  const words = useProgressWords(item);
  // It has just finished, and the list is about to leave it out.
  if (!downloads || !progress || words === undefined) return null;
  const title = found?.title ?? t`No longer in your library`;
  const remove = async () => {
    await run(downloads.remove(item));
    // The row goes, and TalkBack's focus with it.
    AccessibilityInfo.announceForAccessibility(t`Removed the Download of ${title}`);
  };
  const isFailed = progress.state === "failed";
  return (
    <View className="py-3">
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={[title, kindText(item.kind, found?.detail ?? ""), words].join(", ")}
        disabled={!found}
        className="min-h-14 flex-row items-center gap-4 active:bg-secondary"
        onPress={() => found && router.push(found.opens)}
      >
        <View className="w-12">
          <LibraryCover coverId={found?.coverId} library={libraryOf[mediumOfKind[item.kind]]} />
        </View>
        <View className="shrink grow">
          <Name className="text-body text-foreground">{title}</Name>
          <KindLine kind={item.kind} more={found?.detail ?? ""} />
          <View className="mt-1 flex-row items-center gap-2">
            <Icon
              name={stateIcons[progress.state]}
              size={18}
              color={isFailed ? "--destructive" : "--muted-foreground"}
            />
            <Text
              className={`shrink text-caption ${isFailed ? "text-foreground" : "text-muted-foreground"}`}
            >
              {words}
            </Text>
          </View>
        </View>
      </Pressable>
      <View className="mt-2 flex-row flex-wrap gap-2">
        {isFailed && (
          <RowButton
            text={t`Try again`}
            spoken={t`Try again: ${title}`}
            onPress={() => void run(downloads.tryAgain(item))}
          />
        )}
        <RowButton text={t`Remove`} spoken={t`Remove: ${title}`} onPress={() => void remove()} />
      </View>
    </View>
  );
}

function RowButton({
  text,
  spoken,
  onPress,
}: {
  readonly text: string;
  /** Several rows have the same buttons. */
  readonly spoken: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      className="min-h-12 justify-center rounded-full bg-secondary px-5 py-2 active:opacity-80"
      onPress={onPress}
    >
      <Text className="text-body text-foreground">{text}</Text>
    </Pressable>
  );
}
