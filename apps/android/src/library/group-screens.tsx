import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { AlbumGroup } from "@soundfold/core";
import { useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Text } from "../components/text.tsx";
import { Screen } from "../shell/screen.tsx";
import { AlbumGrid } from "./album-grid.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { ItemHeader } from "./item-header.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { ArtistPageContext } from "./use-go-to.ts";
import { useMusicLibrary } from "./use-music-library.ts";

export function ArtistScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const artist = useMusicLibrary((library) => library.artist(id));
  if (!artist) return <Missing heading={t`Artist`} intro={t`This artist isn't in your library.`} />;
  return (
    <ArtistPageContext value={id}>
      <GroupScreen group={artist}>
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
  if (!genre) return <Missing heading={t`Genre`} intro={t`This genre isn't in your library.`} />;
  return <GroupScreen group={genre} />;
}

function GroupScreen({
  group: { title, coverId, pictureId, albums },
  children,
}: {
  readonly group: AlbumGroup;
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
              </>
            }
          />
          <View className="px-gutter pb-6">
            <LoadingLine />
          </View>
        </>
      }
    />
  );
}

/** It may still arrive, until the library is whole. */
export function Missing({
  heading,
  intro,
  isKnown = true,
}: {
  readonly heading: string;
  readonly intro: string;
  /** For what arrives beside the library: whether that is there. */
  readonly isKnown?: boolean;
}) {
  const { t } = useLingui();
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  if (!isWhole || !isKnown)
    return (
      <Screen heading={heading}>
        <LoadingLine />
      </Screen>
    );
  return (
    <Screen heading={heading} intro={intro}>
      <View className="mt-section">
        <ButtonLink href="/library" text={t`Go to Library`} look="primary" />
      </View>
    </Screen>
  );
}
