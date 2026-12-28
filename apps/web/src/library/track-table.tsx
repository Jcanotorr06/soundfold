import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { currentTrack, type Track, type TrackOrder } from "@soundfold/core";
import { clockText, dateText, spokenClock } from "@soundfold/text";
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
import { useAddToQueue } from "./add-to-queue-items.tsx";
import { endTrackDrag, startTrackDrag } from "./dragged-tracks.ts";
import { FavouriteButton } from "./favourite-button.tsx";
import { keepHeights, keptHeights } from "./kept-heights.ts";
import { TrackMenuItems } from "./track-menu-items.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

/** One line of text, in pixels. Each row is measured once it is drawn. */
const ROW = 57;

const none: ReadonlySet<string> = new Set();

/** One menu for the buttons of every row. */
const rowMenu = createDropdownMenuHandle<Track>();

// A column appears once the table is wide enough for the names to have room beside it.
const selectClassName = "w-11 @max-xl:hidden";
const artistClassName = "w-1/5 @max-xl:hidden";
const albumClassName = "w-1/5 @max-3xl:hidden";
const lengthClassName = "w-20 @max-xs:hidden";
const dateClassName = "w-28 @max-5xl:hidden";

interface Sorting {
  readonly order: TrackOrder;
  readonly reversed: boolean;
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
  readonly sorting: Sorting;
  readonly onSort: (sorting: Sorting) => void;
  readonly onPlay: (index: number) => void;
}) {
  const { t } = useLingui();
  const [selected, select] = useState(none);
  /** Where a selected range starts. */
  const [anchorId, setAnchor] = useState<string>();
  /** The one row that Tab goes to. */
  const [activeId, setActive] = useState<string>();
  const [menuTrack, setMenuTrack] = useState<Track>();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const toFocus = useRef<number>(undefined);
  const dragLabel = useRef<HTMLDivElement>(null);
  const indexOf = (id: string | undefined) =>
    Math.max(
      0,
      tracks.findIndex((track) => track.id === id),
    );
  const active = indexOf(activeId);
  const chosen = selected.size === 0 ? [] : tracks.filter(({ id }) => selected.has(id));
  const actedOn = (track: Track) => (selected.has(track.id) ? chosen : [track]);
  // Without a Queue there is nowhere to drop them. A finger holds a row for its menu instead.
  const canDrag =
    useListening(({ queue }) => queue !== undefined) === true &&
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- A media query, which nobody reads.
    matchMedia("(pointer: fine)").matches;

  function toggle(index: number) {
    const id = tracks[index]?.id;
    if (id === undefined) return;
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    select(next);
    setAnchor(id);
    setActive(id);
  }
  function selectTo(index: number) {
    const from = indexOf(anchorId ?? activeId);
    const range = tracks.slice(Math.min(from, index), Math.max(from, index) + 1);
    select(new Set(range.map(({ id }) => id)));
    setAnchor(tracks[from]?.id);
    setActive(tracks[index]?.id);
  }
  function clear() {
    select(none);
    setAnchor(undefined);
  }

  function onClick(event: MouseEvent) {
    const index = rowOf(event);
    if (index === undefined || isOnControl(event)) return;
    if (event.shiftKey) selectTo(index);
    else if (event.ctrlKey || event.metaKey) toggle(index);
    else {
      setActive(tracks[index]?.id);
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
      toFocus.current = to;
      if (shiftKey) selectTo(to);
      else setActive(tracks[to]?.id);
    } else if (key.toLowerCase() === "a" && isCommand) {
      select(new Set(tracks.map(({ id }) => id)));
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
    const track = tracks[rowOf(event) ?? -1];
    // The headings have no menu.
    if (!track) return false;
    // A menu for one row that isn't selected would be mistaken for one for those that are.
    if (selected.size > 0 && !selected.has(track.id)) clear();
    setMenuTrack(track);
    setActive(track.id);
    return true;
  }
  function onDragStart(event: DragEvent) {
    const track = tracks[rowOf(event) ?? -1];
    const label = dragLabel.current;
    if (!track || !label) return;
    const dragged = actedOn(track);
    const [{ title }, count] = [track, dragged.length];
    label.textContent = count === 1 ? title : t`${count} Tracks`;
    startTrackDrag(event, dragged, label);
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
          onTouchStart={(event) => setMenuTrack(tracks[rowOf(event) ?? -1])}
          onContextMenu={(event) => {
            if (!onContextMenu(event)) event.preventBaseUIHandler();
          }}
        >
          <Headings sorting={sorting} onSort={onSort} />
          <Rows
            tracks={tracks}
            active={active}
            toFocus={toFocus}
            selected={selected}
            menuId={isMenuOpen ? menuTrack?.id : undefined}
            canDrag={canDrag}
            onSelect={(index, isRange) => (isRange ? selectTo(index) : toggle(index))}
          />
        </ContextMenuTrigger>
        <ContextMenuContent>
          {menuTrack && <TrackMenuItems tracks={actedOn(menuTrack)} />}
        </ContextMenuContent>
      </ContextMenu>
      <DropdownMenu handle={rowMenu}>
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
  readonly sorting: Sorting;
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
  readonly sorting: Sorting;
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
  active,
  toFocus,
  selected,
  menuId,
  canDrag,
  onSelect,
}: {
  readonly tracks: ReadonlyArray<Track>;
  readonly active: number;
  /** The row that the keyboard went to. It may only be drawn from now on. */
  readonly toFocus: RefObject<number | undefined>;
  readonly selected: ReadonlySet<string>;
  readonly menuId: string | undefined;
  readonly canDrag: boolean;
  readonly onSelect: (index: number, isRange: boolean) => void;
}) {
  // React Compiler would keep the first rows, because the virtualizer is the same object every time.
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- It is a directive, not text.
  "use no memo";

  const body = useRef<HTMLTableSectionElement>(null);
  const [{ top, width }, setPlace] = useState({ top: 0, width: 0 });
  const [today] = useState(() => Date.now());
  useLayoutEffect(() => {
    function measure() {
      const bounds = body.current?.getBoundingClientRect();
      if (!bounds) return;
      const next = { top: Math.round(bounds.top + scrollY), width: Math.round(bounds.width) };
      setPlace((last) => (last.top === next.top && last.width === next.width ? last : next));
    }
    measure();
    // Also what is above the table can change its place.
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, []);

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
  useLayoutEffect(() => {
    if (toFocus.current === undefined) return;
    body.current?.querySelector<HTMLElement>(`[data-index="${toFocus.current}"]`)?.focus();
    toFocus.current = undefined;
  });

  const rows = virtualizer.getVirtualItems();
  return (
    <tbody ref={body}>
      {rows.map(({ index, start }, position) => {
        const track = tracks[index];
        const above = start - (rows[position - 1]?.end ?? top);
        return (
          track && (
            <Fragment key={track.id}>
              {above > 0 && <Room height={above} />}
              <Row
                track={track}
                index={index}
                today={today}
                isActive={index === active}
                isSelected={selected.has(track.id)}
                hasMenu={track.id === menuId}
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
          payload={track}
          tabIndex={tabIndex}
          render={<Button variant="ghost" size="icon" aria-label={t`More for ${title}`} />}
        >
          <Icon name="dotsThreeVertical" />
        </DropdownMenuTrigger>
      </td>
    </tr>
  );
}

function Length({ seconds }: { readonly seconds: number }) {
  return (
    <>
      <span aria-hidden>{clockText(seconds)}</span>
      <span className="sr-only">{spokenClock(seconds)}</span>
    </>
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
      <Button variant="ghost" size="icon" aria-label={t`Clear the selection`} onClick={clear}>
        <Icon name="x" />
      </Button>
    </section>
  );
}
