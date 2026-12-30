import type { UpNextEdit, UpNextEpisode } from "./sources.ts";

/** Remembers both neighbors of the drop point, because either can leave before the edit is sent. */
export function moveUpNext(
  episodes: ReadonlyArray<UpNextEpisode>,
  from: number,
  to: number,
): Extract<UpNextEdit, { readonly kind: "move" }> | undefined {
  const episode = episodes[from];
  const near = episodes[to];
  if (!episode || !near || from === to) return undefined;
  const down = from < to;
  const fallback = episodes[to + (down ? 1 : -1)];
  return {
    kind: "move",
    episodeId: episode.id,
    nearId: near.id,
    side: down ? "after" : "before",
    ...(fallback && { fallbackId: fallback.id }),
  };
}

/** Uses the server's order inside each library and this device's order between libraries. */
export function orderUpNext(
  remote: ReadonlyArray<UpNextEpisode>,
  previous: ReadonlyArray<UpNextEpisode>,
): ReadonlyArray<UpNextEpisode> {
  const byLibrary = new Map<string, UpNextEpisode[]>();
  const present = new Map<string, string>();
  for (const episode of remote) {
    if (present.has(episode.id)) continue;
    present.set(episode.id, episode.libraryId);
    const group = byLibrary.get(episode.libraryId) ?? [];
    group.push(episode);
    byLibrary.set(episode.libraryId, group);
  }

  const kept = previous.filter(({ id, libraryId }) => present.get(id) === libraryId);
  const known = new Set(kept.map(({ id }) => id));
  const newLibraries: UpNextEpisode[][] = [];
  const groups = new Map<string, { blocks: UpNextEpisode[][]; used: number }>();
  for (const [libraryId, episodes] of byLibrary) {
    const blocks: UpNextEpisode[][] = [];
    let block: UpNextEpisode[] = [];
    for (const episode of episodes) {
      block.push(episode);
      // New Episodes travel with the next known Episode rather than taking its slot away.
      if (known.has(episode.id)) {
        blocks.push(block);
        block = [];
      }
    }
    const last = blocks.at(-1);
    if (last) {
      blocks[blocks.length - 1] = [...last, ...block];
      groups.set(libraryId, { blocks, used: 0 });
    } else newLibraries.push(block);
  }
  return [
    ...kept.flatMap(({ libraryId }) => {
      const group = groups.get(libraryId);
      return group?.blocks[group.used++] ?? [];
    }),
    ...newLibraries.flat(),
  ];
}

export function applyUpNextEdit(
  before: ReadonlyArray<UpNextEpisode>,
  edit: UpNextEdit,
): ReadonlyArray<UpNextEpisode> {
  const id = edit.kind === "add" ? edit.episode.id : edit.episodeId;
  const rest = before.filter((episode) => episode.id !== id);
  if (edit.kind === "remove") return rest;
  if (edit.kind === "add") {
    return edit.at === "first" ? [edit.episode, ...rest] : [...rest, edit.episode];
  }
  const episode = before.find((candidate) => candidate.id === id);
  if (!episode) return before;
  const near = rest.findIndex((candidate) => candidate.id === edit.nearId);
  let at = near + (edit.side === "after" ? 1 : 0);
  if (near < 0) {
    if (edit.fallbackId === undefined) at = edit.side === "before" ? 0 : rest.length;
    else {
      const fallback = rest.findIndex((candidate) => candidate.id === edit.fallbackId);
      if (fallback < 0) return before;
      at = fallback + (edit.side === "before" ? 1 : 0);
    }
  }
  return [...rest.slice(0, at), episode, ...rest.slice(at)];
}
