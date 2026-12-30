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

const Marker = Schema.Struct({ description: text });
const description = "Managed by Soundfold";
const Item = Schema.Struct({
  episodeId: Schema.NonEmptyString,
  libraryItemId: Schema.NonEmptyString,
});
const Playlist = Schema.Struct({
  id: Schema.NonEmptyString,
  libraryId: Schema.NonEmptyString,
  createdAt: Schema.Finite,
  description: text,
  items: Schema.Array(Item),
});
type Playlist = typeof Playlist.Type;
type Item = typeof Item.Type;

const readMarkers = reader("playlist", Marker, (marker) => marker.description);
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

export function audiobookshelfUpNext(ask: Ask) {
  const readOne = (id: string) =>
    ask("api.playlists.get", pathOf(id)).pipe(Effect.flatMap(decode(Playlist)));
  const addTo = (playlist: Playlist, items: ReadonlyArray<Item>) =>
    ask("api.playlists.batch.add", `${pathOf(playlist.id)}/batch/add`, { items }).pipe(
      Effect.flatMap(decode(Playlist)),
      Effect.mapError(retryIfVanished),
    );

  const readPlaylists = Effect.gen(function* () {
    const { playlists } = yield* ask("api.playlists", "/api/playlists").pipe(
      Effect.flatMap(decode(Schema.Struct({ playlists: list }))),
    );
    const marked: Playlist[] = [];
    for (const raw of playlists) {
      const { items } = yield* readMarkers([raw]);
      if (items[0] === description) marked.push(yield* decode(Playlist)(raw));
    }
    marked.sort(
      (first, second) => first.createdAt - second.createdAt || first.id.localeCompare(second.id),
    );
    const byLibrary = new Map<string, Playlist>();
    for (const duplicate of marked) {
      const primary = byLibrary.get(duplicate.libraryId);
      if (!primary) {
        byLibrary.set(duplicate.libraryId, duplicate);
        continue;
      }
      const already = new Set(primary.items.map(({ episodeId }) => episodeId));
      const missing = duplicate.items.filter(({ episodeId }) => {
        if (already.has(episodeId)) return false;
        already.add(episodeId);
        return true;
      });
      const merged = missing.length ? yield* addTo(primary, missing) : primary;
      // A lost reply can leave both playlists behind. Copy first, and recheck before deleting.
      const copy = yield* readOne(duplicate.id).pipe(Effect.mapError(retryIfVanished));
      const kept = yield* readOne(merged.id).pipe(Effect.mapError(retryIfVanished));
      const copied = new Set(kept.items.map(({ episodeId }) => episodeId));
      if (
        copy.description !== description ||
        kept.description !== description ||
        copy.items.some(({ episodeId }) => !copied.has(episodeId))
      )
        return yield* changedDuringEdit();
      yield* ask("api.playlists.delete", pathOf(duplicate.id), undefined, "DELETE").pipe(
        Effect.mapError(retryIfVanished),
      );
      byLibrary.set(duplicate.libraryId, kept);
    }
    return byLibrary;
  });

  return {
    readUpNext: Effect.map(readPlaylists, (playlists) =>
      Array.from(playlists.values()).flatMap(episodesOf),
    ),
    changeUpNext: Effect.fnUntraced(function* (
      edit: UpNextEdit,
      previous: ReadonlyArray<UpNextEpisode> = [],
    ) {
      const playlists = yield* readPlaylists;
      const fresh = orderUpNext(Array.from(playlists.values()).flatMap(episodesOf), previous);
      const episode =
        edit.kind === "add" ? edit.episode : fresh.find(({ id }) => id === edit.episodeId);
      if (!episode) return fresh;
      const desired = applyUpNextEdit(fresh, edit);
      const { libraryId } = episode;
      const items = desired.filter((item) => item.libraryId === libraryId).map(toItem);
      const playlist = playlists.get(libraryId);
      if (!playlist) {
        if (!items.length) return fresh;
        const created = yield* ask("api.playlists.create", "/api/playlists", {
          libraryId,
          name: "Up Next",
          description,
          items,
        }).pipe(Effect.flatMap(decode(Playlist)));
        playlists.set(libraryId, created);
      } else if (edit.kind === "remove") {
        const path = `${pathOf(playlist.id)}/item/${encodeURIComponent(episode.showId)}/${encodeURIComponent(episode.id)}`;
        // Removing one item also closes the gap in the server's order numbers.
        const remaining = yield* ask("api.playlists.item.delete", path, undefined, "DELETE").pipe(
          Effect.flatMap(decode(Playlist)),
          Effect.mapError(retryIfVanished),
        );
        playlists.set(libraryId, remaining);
      } else {
        const existing = playlist.items.some(({ episodeId }) => episodeId === episode.id);
        const updated = existing ? playlist : yield* addTo(playlist, [toItem(episode)]);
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
        playlists.set(libraryId, ordered);
      }
      return orderUpNext(Array.from(playlists.values()).flatMap(episodesOf), desired);
    }),
  };
}
