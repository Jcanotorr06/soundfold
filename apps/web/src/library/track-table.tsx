import { Plural, Trans, useLingui } from "@lingui/react/macro";
import {
  currentTrack,
  type PlaylistOrder,
  rowKeys,
  type Track,
  type TrackOrder,
} from "@soundfold/core";
import { dateText } from "@soundfold/text";
import { defaultRangeExtractor, useWindowVirtualizer } from "@tanstack/react-virtual";
import {
  type DragEvent,
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";
import { Checkbox } from "#components/ui/checkbox.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "#components/ui/context-menu.tsx";
import {
  createDropdownMenuHandle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu.tsx";

import { useListening } from "../player/use-player.ts";
import { PlaylistItems, usePlaylistsToExtend } from "./add-to-playlist-items.tsx";
import { useAddToQueue } from "./add-to-queue-items.tsx";
import { endTrackDrag, startTrackDrag } from "./dragged-tracks.ts";
import { FavouriteButton } from "./favourite-button.tsx";
import { keepHeights, keptHeights } from "./kept-heights.ts";
import { Length } from "./length.tsx";
import { TrackMenuItems } from "./track-menu-items.tsx";
import { useMusicLibrary } from "./use-music-library.ts";
import { usePlace } from "./use-place.ts";
import { useSteadyPlace } from "./use-steady-place.ts";

/** One line of text, in pixels. Each row is measured once it is drawn. */
const ROW = 57;

const none: ReadonlySet<string> = new Set();

/** One menu for the buttons of every row. */
const rowMenu = createDropdownMenuHandle<TableRow>();

// A column appears once the table is wide enough for the names to have room beside it.
const selectClassName = "w-11 @max-xl:hidden";
const artistClassName = "w-1/5 @max-xl:hidden";
const albumClassName = "w-1/5 @max-3xl:hidden";
const lengthClassName = "w-20 @max-xs:hidden";
const dateClassName = "w-28 @max-5xl:hidden";

interface Sorting<Order = TrackOrder> {
  readonly order: Order;
  readonly reversed: boolean;
}

/** A playlist can have the same Track in several rows, so what is selected goes by a key of the row. */
interface TableRow {
  readonly key: string;
  readonly track: Track;
}

/**
 * Tracks in columns. A click or Enter plays from that Track. Ctrl, Shift, Space and the boxes select, and
 * the arrows move from row to row. The menus and dragging work on the selection when they start in it.
 */
export function TrackTable({
  name,
  tracks,
  sorting,
  onSort,
  onPlay,
}: {
  readonly name: string;
  readonly tracks: ReadonlyArray<Track>;
  /** A playlist's own order isn't that of a column. */
  readonly sorting: Sorting<PlaylistOrder>;
  readonly onSort: (sorting: Sorting) => void;
  readonly onPlay: (index: number) => void;
}) {
  const { t } = useLingui();
  const keys = rowKeys(tracks);
  const [selected, select] = useState(none);
  /** Where a selected range starts. */
  const [anchorKey, setAnchor] = useState<string>();
  /** The one row that Tab goes to. */
  const [activeKey, setActive] = useState<string>();
  const [menuRow, setMenuRow] = useState<TableRow>();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const toFocus = useRef<number>(undefined);
  const dragLabel = useRef<HTMLDivElement>(null);
  const indexOf = (key: string | undefined) =>
    Math.max(0, key === undefined ? 0 : keys.indexOf(key));
  const active = indexOf(activeKey);
  const chosen =
    selected.size === 0 ? [] : tracks.filter((_, index) => selected.has(keys[index] ?? ""));
  const actedOn = ({ key, track }: TableRow) => (selected.has(key) ? chosen : [track]);
  function rowAt(event: { readonly target: EventTarget }): TableRow | undefined {
    const index = rowOf(event) ?? -1;
    const [key, track] = [keys[index], tracks[index]];
    return key !== undefined && track ? { key, track } : undefined;
  }
  // Without a Queue there is nowhere to drop them. A finger holds a row for its menu instead.
  const canDrag =
    useListening(({ queue }) => queue !== undefined) === true &&
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- A media query, which nobody reads.
    matchMedia("(pointer: fine)").matches;

  function toggle(index: number) {
    const key = keys[index];
    if (key === undefined) return;
    const next = new Set(selected);
    if (!next.delete(key)) next.add(key);
    select(next);
    setAnchor(key);
    setActive(key);
  }
  function selectTo(index: number, from = indexOf(anchorKey ?? activeKey)) {
    select(new Set(keys.slice(Math.min(from, index), Math.max(from, index) + 1)));
    setAnchor(keys[from]);
    setActive(keys[index]);
  }
  function clear() {
    select(none);
    setAnchor(undefined);
  }

  /** A menu for one row that isn't selected would be mistaken for one for those that are. */
  function letGoUnlessIn({ key }: TableRow) {
    if (selected.size > 0 && !selected.has(key)) clear();
  }

  function onClick(event: MouseEvent) {
    const index = rowOf(event);
    if (index === undefined || isOnControl(event)) return;
    if (event.shiftKey) selectTo(index);
    else if (event.ctrlKey || event.metaKey) toggle(index);
    else {
      setActive(keys[index]);
      onPlay(index);
    }
  }
  function onKeyDown(event: KeyboardEvent) {
    const index = rowOf(event);
    if (index === undefined || event.altKey) return;
    const { key, shiftKey } = event;
    const isCommand = event.ctrlKey || event.metaKey;
    const to = rowReached(key, index, tracks.length);
    if (to !== undefined) {
      const row = event.currentTarget.querySelector<HTMLElement>(`[data-index="${to}"]`);
      if (row) row.focus();
      else toFocus.current = to;
      // A selection grows from where it started, and a new one starts at this row.
      if (shiftKey) selectTo(to, selected.has(keys[index] ?? "") ? undefined : index);
      else setActive(keys[to]);
    } else if (key.toLowerCase() === "a" && isCommand) {
      select(new Set(keys));
      setAnchor(undefined);
    } else if (key === "Escape" && selected.size > 0) {
      clear();
    } else if (isOnControl(event)) {
      return;
    } else if (key === "Enter") {
      onPlay(index);
    } else if (key === " ") {
      if (shiftKey) selectTo(index);
      else toggle(index);
    } else {
      return;
    }
    event.preventDefault();
  }
  function onContextMenu(event: MouseEvent) {
    const row = rowAt(event);
    // The headings have no menu.
    if (!row) return false;
    letGoUnlessIn(row);
    setMenuRow(row);
    setActive(row.key);
    return true;
  }
  function onDragStart(event: DragEvent) {
    const row = rowAt(event);
    const label = dragLabel.current;
    if (!row || !label) return;
    const dragged = actedOn(row);
    const [{ title }, count] = [row.track, dragged.length];
    label.textContent = count === 1 ? title : t`${count} Tracks`;
    startTrackDrag(event, dragged, label);
    // The active row stays drawn. Without its row, a drag would never say that it ended.
    setActive(row.key);
  }

  return (
    <div className="@container mt-4">
      <ContextMenu open={isMenuOpen} onOpenChange={setIsMenuOpen}>
        <ContextMenuTrigger
          render={
            <table
              // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-to-interactive-role -- The rows can be selected, and the arrows move between them.
              role="grid"
              className="w-full table-fixed border-separate border-spacing-0 text-start"
              aria-label={name}
              aria-multiselectable
              aria-rowcount={tracks.length + 1}
            />
          }
          onClick={onClick}
          onKeyDown={onKeyDown}
          onDragStart={onDragStart}
          onDragEnd={endTrackDrag}
          // On an iPhone, holding a row opens the menu without a contextmenu event.
          onTouchStart={(event) => setMenuRow(rowAt(event))}
          onContextMenu={(event) => {
            if (!onContextMenu(event)) event.preventBaseUIHandler();
          }}
        >
          <Headings sorting={sorting} onSort={onSort} />
          <Rows
            tracks={tracks}
            keys={keys}
            active={active}
            toFocus={toFocus}
            selected={selected}
            menuKey={isMenuOpen ? menuRow?.key : undefined}
            canDrag={canDrag}
            onSelect={(index, isRange) => (isRange ? selectTo(index) : toggle(index))}
          />
        </ContextMenuTrigger>
        <ContextMenuContent>
          {menuRow && <TrackMenuItems tracks={actedOn(menuRow)} />}
        </ContextMenuContent>
      </ContextMenu>
      <DropdownMenu
        handle={rowMenu}
        onOpenChange={(isOpen, { trigger }) => {
          const row = isOpen && trigger ? rowAt({ target: trigger }) : undefined;
          if (row) letGoUnlessIn(row);
        }}
      >
        {({ payload }) => (
          <DropdownMenuContent>
            {payload && <TrackMenuItems tracks={actedOn(payload)} />}
          </DropdownMenuContent>
        )}
      </DropdownMenu>
      <div
        ref={dragLabel}
        aria-hidden
        className="pointer-events-none fixed start-0 -top-96 max-w-80 truncate rounded-full border bg-card px-4 py-2 text-body"
      />
      {chosen.length > 0 && <SelectionBar tracks={chosen} clear={clear} />}
    </div>
  );
}

/** The index of the row that an event is in. The headings have none. */
function rowOf({ target }: { readonly target: EventTarget }) {
  const row = target instanceof Element ? target.closest<HTMLElement>("[data-index]") : null;
  return row ? Number(row.dataset["index"]) : undefined;
}

const isOnControl = ({ target }: { readonly target: EventTarget }) =>
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- A selector, which nobody reads.
  target instanceof Element && target.closest("button, a, [role=checkbox]") !== null;

/** How many rows a page is, with one that stays in view. */
const rowsInWindow = () => Math.max(1, Math.floor(innerHeight / ROW / 1.5));

function rowReached(key: string, from: number, count: number) {
  const reached: Readonly<Record<string, number>> = {
    ArrowDown: from + 1,
    ArrowUp: from - 1,
    PageDown: from + rowsInWindow(),
    PageUp: from - rowsInWindow(),
    Home: 0,
    End: count - 1,
  };
  const to = reached[key];
  return to === undefined ? undefined : Math.max(0, Math.min(count - 1, to));
}

function Headings({
  sorting,
  onSort,
}: {
  readonly sorting: Sorting<PlaylistOrder>;
  readonly onSort: (sorting: Sorting) => void;
}) {
  return (
    <thead>
      <tr aria-rowindex={1}>
        <Heading className={selectClassName}>
          <span className="sr-only">
            <Trans>Select</Trans>
          </span>
        </Heading>
        <SortedHeading order="name" sorting={sorting} onSort={onSort}>
          <Trans>Title</Trans>
        </SortedHeading>
        <SortedHeading order="artist" sorting={sorting} onSort={onSort} className={artistClassName}>
          <Trans>Artist</Trans>
        </SortedHeading>
        <SortedHeading order="album" sorting={sorting} onSort={onSort} className={albumClassName}>
          <Trans>Album</Trans>
        </SortedHeading>
        <SortedHeading order="length" sorting={sorting} onSort={onSort} className={lengthClassName}>
          <Trans>Time</Trans>
        </SortedHeading>
        <SortedHeading
          order="recently-added"
          sorting={sorting}
          onSort={onSort}
          className={dateClassName}
        >
          <Trans>Added</Trans>
        </SortedHeading>
        <SortedHeading
          order="recently-played"
          sorting={sorting}
          onSort={onSort}
          className={dateClassName}
        >
          <Trans>Played</Trans>
        </SortedHeading>
        <Heading className="w-11">
          <span className="sr-only">
            <Trans>Favourite</Trans>
          </span>
        </Heading>
        <Heading className="w-11">
          <span className="sr-only">
            <Trans>More</Trans>
          </span>
        </Heading>
      </tr>
    </thead>
  );
}

const headingClassName =
  "sticky top-[var(--covered-top,0px)] z-1 border-b bg-background py-1 text-start text-caption font-normal text-muted-foreground";

function Heading({
  className = "",
  children,
}: {
  readonly className?: string;
  readonly children: React.ReactNode;
}) {
  return (
    <th scope="col" className={`${headingClassName} ${className}`}>
      {children}
    </th>
  );
}

/** Sorts by its column, and the other way round when pressed again. */
function SortedHeading({
  order,
  sorting,
  onSort,
  className = "",
  children,
}: {
  readonly order: TrackOrder;
  readonly sorting: Sorting<PlaylistOrder>;
  readonly onSort: (sorting: Sorting) => void;
  readonly className?: string;
  readonly children: React.ReactNode;
}) {
  const isSorted = sorting.order === order;
  // Dates usually have the newest first.
  const isUp = order.startsWith("recently") === sorting.reversed;
  return (
    <th
      scope="col"
      aria-sort={isSorted ? (isUp ? "ascending" : "descending") : undefined}
      className={`${headingClassName} ${className}`}
    >
      <Button
        variant="ghost"
        size="sm"
        className="-ms-4 max-w-full"
        onClick={() => onSort({ order, reversed: isSorted && !sorting.reversed })}
      >
        {children}
        {isSorted && <Icon name={isUp ? "caretUp" : "caretDown"} data-icon="inline-end" />}
      </Button>
    </th>
  );
}

function Rows({
  tracks,
  keys,
  active,
  toFocus,
  selected,
  menuKey,
  canDrag,
  onSelect,
}: {
  readonly tracks: ReadonlyArray<Track>;
  readonly keys: ReadonlyArray<string>;
  readonly active: number;
  /** The row that the keyboard went to, when it is only drawn from now on. */
  readonly toFocus: RefObject<number | undefined>;
  readonly selected: ReadonlySet<string>;
  readonly menuKey: string | undefined;
  readonly canDrag: boolean;
  readonly onSelect: (index: number, isRange: boolean) => void;
}) {
  // React Compiler would keep the first rows, because the virtualizer is the same object every time.
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- It is a directive, not text.
  "use no memo";

  const [today] = useState(() => Date.now());
  const body = useRef<HTMLTableSectionElement>(null);
  const { top, width } = usePlace(body);
  const shape = String(width);
  const known = keptHeights(tracks, shape);
  // oxlint-disable-next-line react/incompatible-library -- The directive above deals with this.
  const virtualizer = useWindowVirtualizer({
    count: tracks.length,
    estimateSize: (index) => known?.get(index) ?? ROW,
    overscan: 8,
    scrollMargin: top,
    initialOffset: () => scrollY,
    // The active one stays, so that focus isn't lost when the listener scrolls away from it.
    rangeExtractor: (range) => {
      const drawn = defaultRangeExtractor(range);
      return drawn.includes(active) || active >= range.count
        ? drawn
        : [...drawn, active].toSorted((one, other) => one - other);
    },
  });
  useEffect(() => () => keepHeights(tracks, shape, virtualizer), [virtualizer, tracks, shape]);
  useSteadyPlace(virtualizer, { items: keys, keyOf: (key) => key, columns: 1, top });
  useLayoutEffect(() => {
    if (toFocus.current === undefined) return;
    body.current?.querySelector<HTMLElement>(`[data-index="${toFocus.current}"]`)?.focus();
    toFocus.current = undefined;
  });

  const rows = virtualizer.getVirtualItems();
  return (
    <tbody ref={body}>
      {rows.map(({ index, start }, position) => {
        const [track, rowKey = ""] = [tracks[index], keys[index]];
        const above = start - (rows[position - 1]?.end ?? top);
        return (
          track && (
            <Fragment key={rowKey}>
              {above > 0 && <Room height={above} />}
              <Row
                track={track}
                rowKey={rowKey}
                index={index}
                today={today}
                isActive={index === active}
                isSelected={selected.has(rowKey)}
                hasMenu={rowKey === menuKey}
                canDrag={canDrag}
                measure={virtualizer.measureElement}
                onSelect={onSelect}
              />
            </Fragment>
          )
        );
      })}
      <Room height={virtualizer.getTotalSize() + top - (rows.at(-1)?.end ?? top)} />
    </tbody>
  );
}

/** Where rows are that aren't drawn. */
function Room({ height }: { readonly height: number }) {
  return (
    <tr aria-hidden>
      <td aria-hidden className="h-(--room) p-0" style={{ "--room": `${height}px` }} />
    </tr>
  );
}

const cellClassName = "border-b py-2 pe-4 align-middle";

function Row({
  track,
  rowKey,
  index,
  today,
  isActive,
  isSelected,
  hasMenu,
  canDrag,
  measure,
  onSelect,
}: {
  readonly track: Track;
  readonly rowKey: string;
  readonly index: number;
  readonly today: number;
  readonly isActive: boolean;
  readonly isSelected: boolean;
  readonly hasMenu: boolean;
  readonly canDrag: boolean;
  readonly measure: (row: HTMLTableRowElement | null) => void;
  readonly onSelect: (index: number, isRange: boolean) => void;
}) {
  const { t } = useLingui();
  const { id, albumId, title, artist, durationSeconds, addedAt } = track;
  const isCurrent = useListening((listening) => currentTrack(listening)?.id === id);
  const album = useMusicLibrary((library) => library.album(albumId)?.album.title);
  const playedAt = useMusicLibrary((library) => library.lastPlayedAt(track));
  // Tab goes through the controls of one row, and the arrows to the other rows.
  const tabIndex = isActive ? 0 : -1;
  return (
    <tr
      ref={measure}
      data-index={index}
      data-menu={hasMenu || undefined}
      tabIndex={tabIndex}
      aria-rowindex={index + 2}
      aria-selected={isSelected}
      aria-current={isCurrent || undefined}
      draggable={canDrag}
      className="h-14 cursor-default scroll-mt-[calc(var(--covered-top,0px)+4rem)] scroll-mb-[calc(var(--covered-bottom,0px)+6rem)] select-none hover:bg-foreground/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring has-aria-expanded:bg-foreground/10 aria-selected:bg-secondary aria-[current=true]:font-bold data-menu:bg-foreground/10"
    >
      <td className={`border-b py-2 ps-2 ${selectClassName}`}>
        <Checkbox
          checked={isSelected}
          tabIndex={tabIndex}
          aria-label={t`Select ${title}`}
          onCheckedChange={(_, { event }) =>
            onSelect(index, "shiftKey" in event && event.shiftKey === true)
          }
        />
      </td>
      <td className={cellClassName}>
        {title}
        <span className="block text-caption text-muted-foreground @xl:hidden">
          {artist}
          <span className="@xs:hidden">
            {" · "}
            <Length seconds={durationSeconds} />
          </span>
        </span>
      </td>
      <td className={`${cellClassName} text-muted-foreground ${artistClassName}`}>{artist}</td>
      <td className={`${cellClassName} text-muted-foreground ${albumClassName}`}>{album}</td>
      <td className={`${cellClassName} text-muted-foreground tabular-nums ${lengthClassName}`}>
        <Length seconds={durationSeconds} />
      </td>
      <td className={`${cellClassName} text-muted-foreground ${dateClassName}`}>
        {addedAt !== undefined && dateText(addedAt, today)}
      </td>
      <td className={`${cellClassName} text-muted-foreground ${dateClassName}`}>
        {playedAt !== undefined && dateText(playedAt, today)}
      </td>
      <td className="border-b">
        <FavouriteButton kind="track" id={id} title={title} tabIndex={tabIndex} />
      </td>
      <td className="border-b">
        <DropdownMenuTrigger
          handle={rowMenu}
          payload={{ key: rowKey, track }}
          tabIndex={tabIndex}
          render={<Button variant="ghost" size="icon" aria-label={t`More for ${title}`} />}
        >
          <Icon name="dotsThreeVertical" />
        </DropdownMenuTrigger>
      </td>
    </tr>
  );
}

/** What can be done with the selected Tracks. It stays in view under a long table. */
function SelectionBar({
  tracks,
  clear,
}: {
  readonly tracks: ReadonlyArray<Track>;
  readonly clear: () => void;
}) {
  const { t } = useLingui();
  const add = useAddToQueue();
  const playlists = usePlaylistsToExtend();
  return (
    <section
      aria-label={t`Selection`}
      className="sticky bottom-[calc(var(--covered-bottom,0px)+1rem)] z-1 mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center gap-2 rounded-2xl border bg-card py-2 ps-5 pe-2 shadow-lg"
    >
      <p className="me-2">
        <Plural value={tracks.length} one="# Track selected" other="# Tracks selected" />
      </p>
      <Button variant="secondary" onClick={() => void add(tracks, "next")}>
        <Trans>Play next</Trans>
      </Button>
      <Button variant="secondary" onClick={() => void add(tracks, "last")}>
        <Trans>Add to Queue</Trans>
      </Button>
      {playlists.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="secondary" />}>
            <Trans>Add to playlist</Trans>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <PlaylistItems playlists={playlists} tracks={() => tracks} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Button variant="ghost" size="icon" aria-label={t`Clear the selection`} onClick={clear}>
        <Icon name="x" />
      </Button>
    </section>
  );
}
