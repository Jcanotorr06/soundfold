import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type DownloadItem, downloadsLimitChoices, GIGABYTE, mediumOfKind } from "@soundfold/core";
import { kindText, namesText, sizeText } from "@soundfold/text";
import * as Result from "effect/Result";
import { type Href, useRouter } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";

import { Button } from "../components/button.tsx";
import { Icon } from "../components/icon.tsx";
import { Select } from "../components/select.tsx";
import { Name, Text } from "../components/text.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { libraryOf, useLibrary } from "../library/use-library.ts";
import { KindLine } from "../playback/medium-mark.tsx";
import {
  Group,
  LinkRow,
  Ruled,
  SettingRow,
  SettingsFrame,
  SwitchRow,
} from "../settings/settings-parts.tsx";
import { useChange } from "../settings/use-change.ts";
import { useSetting } from "../settings/use-setting.ts";
import { useCommand } from "../use-command.ts";
import { stateIcons } from "./download-mark.tsx";
import {
  useDownloadProgress,
  useDownloads,
  useProgressWords,
  useSpaceUsed,
  useUnfinishedDownloads,
} from "./use-downloads.ts";

/** Each Track can be a Download of its own, so there can be many. */
const AT_A_TIME = 50;

/** Opens the page of Downloads from Settings. Says how much space they take, and how many are unfinished. */
export function DownloadsRow() {
  const { t } = useLingui();
  const downloads = useDownloads();
  const { length } = useUnfinishedDownloads();
  const used = useSpaceUsed();
  if (!downloads) return null;
  const unfinished = plural(length, { one: "# unfinished", other: "# unfinished" });
  return (
    <LinkRow
      to="/settings/downloads"
      start="arrowCircleDown"
      name={t`Downloads`}
      value={length === 0 ? t`${used} used` : t`${used} used · ${unfinished}`}
    />
  );
}

/** How much space Downloads take and may take, and which network they use. */
function DownloadSettings() {
  const { t } = useLingui();
  const change = useChange();
  const used = useSpaceUsed();
  const limit = useSetting((state) => state.downloadsLimitGigabytes);
  const limits = downloadsLimitChoices.map((value) => ({
    value,
    label: sizeText(value * GIGABYTE),
  }));
  return (
    <View className="mt-4">
      <Ruled>
        <SettingRow name={t`Storage limit`} intro={t`Downloads use ${used} now.`}>
          <Select
            name={t`Storage limit`}
            value={limit}
            options={limits}
            onChange={(value) => change({ downloadsLimitGigabytes: value })}
          />
        </SettingRow>
        <SwitchRow
          name={t`Downloads over cellular`}
          about={t`Otherwise Downloads wait for Wi-Fi.`}
          checked={useSetting((state) => state.downloadsOverCellular)}
          onChange={(downloadsOverCellular) => change({ downloadsOverCellular })}
        />
      </Ruled>
    </View>
  );
}

/**
 * The settings of Downloads, then every unfinished one with its state.
 * docs/failures-and-diagnostics.md#a-download-stalls
 */
export function DownloadsScreen() {
  const { t } = useLingui();
  const unfinished = useUnfinishedDownloads();
  const [shown, setShown] = useState(AT_A_TIME);
  return (
    <SettingsFrame name={t`Downloads`}>
      <DownloadSettings />
      <Group name={t`Unfinished`}>
        {unfinished.length === 0 ? (
          <Text className="text-body text-muted-foreground">
            {t`Nothing is unfinished. What you Downloaded is in your library.`}
          </Text>
        ) : (
          unfinished
            .slice(0, shown)
            .map((item) => <DownloadRow key={`${item.kind} ${item.id}`} item={item} />)
        )}
      </Group>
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

interface LibraryDetails {
  readonly title: string;
  readonly coverId: string | undefined;
  /** Who made it, or its Show. */
  readonly detail: string;
  readonly opens: Href;
}

/** What the library says of it. Nothing if it is no longer there, which can be why it failed. */
function useLibraryDetails({ kind, id }: DownloadItem): LibraryDetails | undefined {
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
  const found = useLibraryDetails(item);
  const progress = useDownloadProgress(item);
  const words = useProgressWords(item);
  // It has just finished, and the list is about to leave it out.
  if (!downloads || !progress || words === undefined) return null;
  const title = found?.title ?? t`No longer in your library`;
  const remove = async () => {
    const result = await run(downloads.remove(item));
    // Otherwise a notice says that it couldn't be saved.
    if (!Result.isSuccess(result) || !result.success) return;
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
          <Button
            look="secondary"
            text={t`Try again`}
            spoken={t`Try again: ${title}`}
            onPress={() => void run(downloads.tryAgain(item))}
          />
        )}
        <Button
          look="secondary"
          text={t`Remove`}
          spoken={t`Remove: ${title}`}
          onPress={() => void remove()}
        />
      </View>
    </View>
  );
}
