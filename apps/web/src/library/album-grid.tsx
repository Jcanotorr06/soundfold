import type { Album } from "@soundfold/core";
import { Link } from "@tanstack/react-router";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { WithMenu } from "#components/with-menu.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useMusicLibrary } from "./use-music-library.ts";
import { AddToQueueItems } from "./add-to-queue-items.tsx";

declare module "react" {
  // React's types leave CSS variables out.
  interface CSSProperties {
    readonly [variable: `--${string}`]: string;
  }
}

/** Between two rows, in pixels. */
const GAP = 32;

/** How high the rows were when the grid was last left, so that coming back finds the same place. */
let lastLayout:
  | {
      readonly albums: ReadonlyArray<Album>;
      readonly columns: number;
      readonly width: number;
      readonly heights: ReadonlyMap<number, number>;
    }
  | undefined;

/** Albums side by side. Only the rows near the window are drawn, so that a large library stays quick. */
export function AlbumGrid({ albums }: { readonly albums: ReadonlyArray<Album> }) {
  // React Compiler would keep the first rows, because the virtualizer is the same object every time.
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- It is a directive, not text.
  "use no memo";

  const library = useMusicLibrary((running) => running);
  const list = useRef<HTMLUListElement>(null);
  const [layout, setLayout] = useState({ columns: 0, width: 0, top: 0 });

  // The CSS decides how many columns fit, which also depends on the text size.
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return undefined;
    function measure() {
      if (!element) return;
      const columns = getComputedStyle(element).gridTemplateColumns.split(" ");
      const top = Math.round(element.getBoundingClientRect().top + scrollY);
      const next = { columns: columns.length, width: Number.parseFloat(columns[0] ?? "0"), top };
      setLayout((last) =>
        last.columns === next.columns && last.width === next.width && last.top === next.top
          ? last
          : next,
      );
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { columns, width, top } = layout;
  const known =
    lastLayout?.albums === albums && lastLayout.columns === columns && lastLayout.width === width
      ? lastLayout.heights
      : undefined;
  // oxlint-disable-next-line react/incompatible-library -- The directive above deals with this.
  const virtualizer = useWindowVirtualizer({
    count: columns === 0 ? 0 : Math.ceil(albums.length / columns),
    // A cover, and about three lines of text. Each row is measured once it is drawn.
    estimateSize: (row) => known?.get(row) ?? width + 80,
    gap: GAP,
    overscan: 3,
    scrollMargin: top,
    initialOffset: () => scrollY,
  });
  useEffect(
    () => () => {
      const heights = virtualizer.takeSnapshot().map(({ index, size }) => [index, size] as const);
      lastLayout = { albums, columns, width, heights: new Map(heights) };
    },
    [virtualizer, albums, columns, width],
  );
  const rows = virtualizer.getVirtualItems();
  const [first, last] = [rows[0], rows.at(-1)];
  const start = (first?.index ?? 0) * columns;
  const shown = last ? albums.slice(start, (last.index + 1) * columns) : [];
  return (
    <ul
      ref={list}
      className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(min(9.5rem,100%),1fr))] gap-x-covers gap-y-8 pt-(--above) pb-(--below)"
      style={{
        // The room that the other rows take.
        "--above": `${first ? first.start - top : 0}px`,
        "--below": `${last ? virtualizer.getTotalSize() + top - last.end : 0}px`,
      }}
    >
      {shown.map((album, index) => (
        <li
          key={album.id}
          className="relative"
          aria-setsize={albums.length}
          aria-posinset={start + index + 1}
          {...(index % columns === 0
            ? {
                ref: virtualizer.measureElement,
                "data-index": (start + index) / columns,
              }
            : {})}
        >
          <WithMenu
            name={album.title}
            className="relative"
            // Beside the text. The margin is as large as the item is wide, and so is the cover.
            buttonClassName="absolute -end-3 top-1 mt-[100%]"
            items={<AddToQueueItems tracks={() => library?.album(album.id)?.tracks ?? []} />}
          >
            <Link
              to="/library/albums/$albumId"
              params={{ albumId: album.id }}
              className="block rounded-xs focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <LibraryCover coverId={album.coverId} />
              <span className="mt-3 block pe-8 text-body">{album.title}</span>
              <span className="block pe-8 text-caption text-muted-foreground">{album.artist}</span>
            </Link>
            <div className="absolute end-2 top-2 rounded-full bg-background">
              <FavouriteButton kind="album" id={album.id} title={album.title} />
            </div>
          </WithMenu>
        </li>
      ))}
    </ul>
  );
}
