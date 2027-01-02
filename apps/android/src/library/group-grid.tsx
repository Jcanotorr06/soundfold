import { plural } from "@lingui/core/macro";
import type { AlbumGroup } from "@soundfold/core";
import { useRouter } from "expo-router";
import type { ReactElement } from "react";
import { Pressable } from "react-native";

import { Name, Text } from "../components/text.tsx";
import { CoverCorner, CoverGrid } from "./cover-grid.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { type LibraryKind, useFilterParam } from "./use-library.ts";

export function ArtistGrid({
  artists,
  header,
}: {
  readonly artists: ReadonlyArray<AlbumGroup>;
  readonly header: ReactElement;
}) {
  const router = useRouter();
  const filter = useFilterParam();
  return (
    <CoverGrid items={artists} header={header}>
      {(artist) => (
        <>
          <GroupLink
            group={artist}
            count={albumCount(artist)}
            onPress={() =>
              router.push({
                pathname: "/library/artists/[id]",
                params: { id: artist.id, ...filter },
              })
            }
          />
          <CoverCorner>
            <FavouriteButton kind="artist" id={artist.id} title={artist.title} />
          </CoverCorner>
        </>
      )}
    </CoverGrid>
  );
}

export function GenreGrid({
  genres,
  header,
}: {
  readonly genres: ReadonlyArray<AlbumGroup>;
  readonly header: ReactElement;
}) {
  const router = useRouter();
  const filter = useFilterParam();
  return (
    <CoverGrid items={genres} header={header}>
      {(genre) => (
        <GroupLink
          group={genre}
          count={albumCount(genre)}
          onPress={() =>
            router.push({ pathname: "/library/genres/[id]", params: { id: genre.id, ...filter } })
          }
        />
      )}
    </CoverGrid>
  );
}

const albumCount = ({ albums }: AlbumGroup) =>
  plural(albums.length, { one: "# album", other: "# albums" });

export function GroupLink({
  group: { title, pictureId },
  library,
  count,
  onPress,
}: {
  readonly group: { readonly title: string; readonly pictureId?: string };
  readonly library?: LibraryKind;
  /** How much is in it. */
  readonly count: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${title}, ${count}`}
      className="active:opacity-80"
      onPress={onPress}
    >
      <LibraryCover coverId={pictureId} library={library} />
      <Name className="mt-3 text-body text-foreground">{title}</Name>
      <Text className="text-caption text-muted-foreground">{count}</Text>
    </Pressable>
  );
}
