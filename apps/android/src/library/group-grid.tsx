import { plural } from "@lingui/core/macro";
import type { AlbumGroup } from "@soundfold/core";
import { useRouter } from "expo-router";
import type { ReactElement } from "react";
import { Pressable } from "react-native";

import { Text } from "../components/text.tsx";
import { CoverCorner, CoverGrid } from "./cover-grid.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { LibraryCover } from "./library-cover.tsx";

export function ArtistGrid({
  artists,
  header,
}: {
  readonly artists: ReadonlyArray<AlbumGroup>;
  readonly header: ReactElement;
}) {
  const router = useRouter();
  return (
    <CoverGrid items={artists} header={header}>
      {(artist) => (
        <>
          <GroupLink
            group={artist}
            onPress={() =>
              router.push({ pathname: "/library/artists/[id]", params: { id: artist.id } })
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
  return (
    <CoverGrid items={genres} header={header}>
      {(genre) => (
        <GroupLink
          group={genre}
          onPress={() =>
            router.push({ pathname: "/library/genres/[id]", params: { id: genre.id } })
          }
        />
      )}
    </CoverGrid>
  );
}

function GroupLink({
  group: { title, pictureId, albums },
  onPress,
}: {
  readonly group: AlbumGroup;
  readonly onPress: () => void;
}) {
  const count = plural(albums.length, { one: "# album", other: "# albums" });
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${title}, ${count}`}
      className="active:opacity-80"
      onPress={onPress}
    >
      <LibraryCover coverId={pictureId} />
      <Text className="mt-3 text-body text-foreground">{title}</Text>
      <Text className="text-caption text-muted-foreground">{count}</Text>
    </Pressable>
  );
}
