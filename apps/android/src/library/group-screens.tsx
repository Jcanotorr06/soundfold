import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { AlbumGroup } from "@soundfold/core";
import { useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";

import { Text } from "../components/text.tsx";
import { AlbumGrid } from "./album-grid.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { NothingDownloaded, PageFilter } from "./downloaded-filter.tsx";
import { ItemHeader } from "./item-header.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingScreen } from "./missing-screen.tsx";
import { ArtistPageContext } from "./use-go-to.ts";
import { useShownLibrary } from "./use-library.ts";
import { useMusicLibrary } from "./use-music-library.ts";

export function ArtistScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const artist = useMusicLibrary((library) => library.artist(id));
  const shown = useShownLibrary("music", (library) => library.artist(id));
  if (!artist)
    return <MissingScreen heading={t`Artist`} intro={t`This artist isn't in your library.`} />;
  return (
    <ArtistPageContext value={id}>
      <GroupScreen group={artist} albums={shown?.albums ?? []}>
        <View className="-ms-3 mt-6 flex-row">
          <FavouriteButton kind="artist" id={id} title={artist.title} />
        </View>
      </GroupScreen>
    </ArtistPageContext>
  );
}

export function GenreScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const genre = useMusicLibrary((library) => library.genre(id));
  const shown = useShownLibrary("music", (library) => library.genre(id));
  if (!genre)
    return <MissingScreen heading={t`Genre`} intro={t`This genre isn't in your library.`} />;
  return <GroupScreen group={genre} albums={shown?.albums ?? []} />;
}

function GroupScreen({
  group: { title, coverId, pictureId },
  albums,
  children,
}: {
  readonly group: AlbumGroup;
  /** Those of it that are shown. */
  readonly albums: AlbumGroup["albums"];
  readonly children?: ReactNode;
}) {
  return (
    <AlbumGrid
      albums={albums}
      header={
        <>
          <ItemHeader
            name={title}
            coverId={pictureId}
            // The cover of one of its albums says nothing about the others.
            colorless={coverId === undefined}
            about={
              <>
                <Text className="mt-2 text-body text-muted-foreground">
                  {plural(albums.length, { one: "# album", other: "# albums" })}
                </Text>
                {children}
                <PageFilter />
              </>
            }
          />
          <View className="px-gutter pb-6">
            <LoadingLine />
            <NothingDownloaded of={albums} />
          </View>
        </>
      }
    />
  );
}
