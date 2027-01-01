import {
  applyUpNextEdit,
  orderUpNext,
  SourceFailure,
  type UpNextEdit,
  type UpNextEpisode,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { type Ask, decode, list, text } from "./audiobookshelf-lists.ts";
import { reader } from "./read-items.ts";

const Marker = Schema.Struct({ description: text, libraryId: Schema.optionalKey(Schema.Unknown) });
const description = "Managed by Soundfold";
const Item = Schema.Struct({
  episodeId: Schema.NonEmptyString,
  libraryItemId: Schema.NonEmptyString,
});
const RawPlaylist = Schema.Struct({
  id: Schema.NonEmptyString,
  libraryId: Schema.NonEmptyString,
  createdAt: Schema.Finite,
  description: text,
  items: list,
});
const Playlist = Schema.Struct({ ...RawPlaylist.fields, items: Schema.Array(Item) });
type Playlist = typeof Playlist.Type;
type Item = typeof Item.Type;

const readMarkers = reader("playlist", Marker, (marker) => marker);
const readMarked = reader("marked playlist", RawPlaylist, (raw) => raw);
const readItems = reader("Up Next Episode", Item, (item) => item);
const toItem = ({ id, showId }: UpNextEpisode): Item => ({ episodeId: id, libraryItemId: showId });
const episodesOf = ({ items, libraryId }: Playlist) =>
  items.map(({ episodeId: id, libraryItemId: showId }) => ({ id, showId, libraryId }));
const sameItems = (first: ReadonlyArray<Item>, second: ReadonlyArray<Item>) =>
  first.length === second.length &&
  first.every(
    ({ episodeId, libraryItemId }, index) =>
      episodeId === second[index]?.episodeId && libraryItemId === second[index]?.libraryItemId,
  );
const changedDuringEdit = () => new SourceFailure({ reason: "invalid-reply" });
const pathOf = (id: string) => `/api/playlists/${encodeURIComponent(id)}`;
const retryIfVanished = (failure: SourceFailure) =>
  failure.reason === "missing" ? changedDuringEdit() : failure;
const allEpisodes = (playlists: ReadonlyMap<string, ReadonlyArray<Playlist>>) =>
  Array.from(playlists.values()).flatMap((group) => group.flatMap(episodesOf));

export function audiobookshelfUpNext(ask: Ask) {
  const readOne = (id: string) =>
    ask("api.playlists.get", pathOf(id)).pipe(Effect.flatMap(decode(Playlist)));
  const changeItems = (
    playlist: Playlist,
    operation: "add" | "remove",
    items: ReadonlyArray<Item>,
  ) =>
    ask(`api.playlists.batch.${operation}`, `${pathOf(playlist.id)}/batch/${operation}`, {
      items,
    }).pipe(Effect.flatMap(decode(Playlist)), Effect.mapError(retryIfVanished));

  const merge = Effect.fnUntraced(function* (primary: Playlist, duplicate: Playlist) {
    if (!duplicate.items.length) return primary;
    const already = new Set(primary.items.map(({ episodeId }) => episodeId));
    const missing = duplicate.items.filter(({ episodeId }) => {
      if (already.has(episodeId)) return false;
      already.add(episodeId);
      return true;
    });
    if (missing.length) yield* changeItems(primary, "add", missing);
    // A lost reply can leave both playlists behind. Copy first, and recheck before removing.
    const copy = yield* readOne(duplicate.id).pipe(Effect.mapError(retryIfVanished));
    const kept = yield* readOne(primary.id).pipe(Effect.mapError(retryIfVanished));
    const copied = new Set(kept.items.map(({ episodeId }) => episodeId));
    if (
      copy.description !== description ||
      kept.description !== description ||
      copy.items.some(({ episodeId }) => !copied.has(episodeId))
    )
      return yield* changedDuringEdit();
    if (copy.items.length) {
      // Let the server remove the playlist when it empties. Remove by Episode identity so an
      // Episode added to the duplicate after we read it has somewhere to stay until the next merge.
      const remaining = yield* changeItems(copy, "remove", copy.items);
      if (remaining.items.length) return yield* changedDuringEdit();
    }
    return kept;
  });

  const readPlaylists = Effect.gen(function* () {
    const { playlists } = yield* ask("api.playlists", "/api/playlists").pipe(
      Effect.flatMap(decode(Schema.Struct({ playlists: list }))),
    );
    const blocked = new Set<string | undefined>();
    const byLibrary = new Map<string, ReadonlyArray<Playlist>>();
    for (const raw of playlists) {
      const [marker] = (yield* readMarkers([raw])).items;
      if (marker?.description !== description) continue;
      const [playlist] = (yield* readMarked([raw])).items;
      if (!playlist) {
        blocked.add(typeof marker.libraryId === "string" ? marker.libraryId : undefined);
        continue;
      }
      const { items, unreadable } = yield* readItems(playlist.items);
      if (unreadable.length) blocked.add(playlist.libraryId);
      const group = byLibrary.get(playlist.libraryId) ?? [];
      byLibrary.set(playlist.libraryId, [...group, { ...playlist, items }]);
    }
    for (const [libraryId, group] of byLibrary) {
      if (group.length < 2 || blocked.has(libraryId) || blocked.has(undefined)) continue;
      const [first, ...duplicates] = [...group].sort(
        (old, next) => old.createdAt - next.createdAt || old.id.localeCompare(next.id),
      );
      if (!first) continue;
      let primary = first;
      for (const duplicate of duplicates) primary = yield* merge(primary, duplicate);
      byLibrary.set(libraryId, [primary]);
    }
    return { byLibrary, blocked };
  });

  return {
    readUpNext: Effect.map(readPlaylists, ({ byLibrary }) =>
      orderUpNext(allEpisodes(byLibrary), []),
    ),
    changeUpNext: Effect.fnUntraced(function* (
      edit: UpNextEdit,
      previous: ReadonlyArray<UpNextEpisode> = [],
    ) {
      const { byLibrary, blocked } = yield* readPlaylists;
      if (blocked.has(undefined)) return yield* changedDuringEdit();
      const fresh = orderUpNext(allEpisodes(byLibrary), previous);
      const episode =
        edit.kind === "add" ? edit.episode : fresh.find(({ id }) => id === edit.episodeId);
      const known =
        episode ??
        (edit.kind !== "add" ? previous.find(({ id }) => id === edit.episodeId) : undefined);
      if (known && blocked.has(known.libraryId)) return yield* changedDuringEdit();
      if (!episode) return fresh;
      const desired = applyUpNextEdit(fresh, edit);
      const { libraryId } = episode;
      const items = desired.filter((item) => item.libraryId === libraryId).map(toItem);
      const playlist = byLibrary.get(libraryId)?.[0];
      if (!playlist) {
        if (!items.length) return fresh;
        const created = yield* ask("api.playlists.create", "/api/playlists", {
          libraryId,
          name: "Up Next",
          description,
          items,
        }).pipe(Effect.flatMap(decode(Playlist)));
        byLibrary.set(libraryId, [created]);
      } else if (edit.kind === "remove") {
        const path = `${pathOf(playlist.id)}/item/${encodeURIComponent(episode.showId)}/${encodeURIComponent(episode.id)}`;
        // Removing one item also closes the gap in the server's order numbers.
        const remaining = yield* ask("api.playlists.item.delete", path, undefined, "DELETE").pipe(
          Effect.flatMap(decode(Playlist)),
          Effect.mapError(retryIfVanished),
        );
        byLibrary.set(libraryId, [remaining]);
      } else {
        const existing = playlist.items.some(({ episodeId }) => episodeId === episode.id);
        const updated = existing
          ? playlist
          : yield* changeItems(playlist, "add", [toItem(episode)]);
        let ordered = updated;
        if (!sameItems(updated.items, items)) {
          // A concurrent addition or removal can change membership. Read again before reordering.
          const members = new Set(items.map(({ episodeId }) => episodeId));
          if (
            updated.items.length !== items.length ||
            updated.items.some(({ episodeId }) => !members.has(episodeId))
          )
            return yield* changedDuringEdit();
          ordered = yield* ask("api.playlists.order", pathOf(playlist.id), { items }, "PATCH").pipe(
            Effect.flatMap(decode(Playlist)),
            Effect.mapError(retryIfVanished),
          );
          if (!sameItems(ordered.items, items)) return yield* changedDuringEdit();
        }
        byLibrary.set(libraryId, [ordered]);
      }
      return orderUpNext(allEpisodes(byLibrary), desired);
    }),
  };
}
