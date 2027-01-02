import type { Show } from "@soundfold/core";
import { useRouter } from "expo-router";
import type { ReactElement } from "react";
import { Pressable } from "react-native";

import { Name } from "../components/text.tsx";
import { CoverGrid } from "./cover-grid.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useFilterParam } from "./use-library.ts";

export function ShowGrid({
  shows,
  header,
}: {
  readonly shows: ReadonlyArray<Show>;
  readonly header: ReactElement;
}) {
  const router = useRouter();
  const filter = useFilterParam();
  return (
    <CoverGrid items={shows} header={header}>
      {({ id, title, author, coverId }) => (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={author === undefined ? title : `${title}, ${author}`}
          className="active:opacity-80"
          onPress={() =>
            router.push({ pathname: "/library/shows/[id]", params: { id, ...filter } })
          }
        >
          <LibraryCover coverId={coverId} library="shows" />
          <Name className="mt-3 text-body text-foreground">{title}</Name>
          {author !== undefined && (
            <Name className="text-caption text-muted-foreground">{author}</Name>
          )}
        </Pressable>
      )}
    </CoverGrid>
  );
}
