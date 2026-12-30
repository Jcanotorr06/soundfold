import type { UpNextEdit, UpNextEpisode } from "./sources.ts";

/** Uses the server's order inside each library and this device's order between libraries. */
export function orderUpNext(
  remote: ReadonlyArray<UpNextEpisode>,
  previous: ReadonlyArray<UpNextEpisode>,
): ReadonlyArray<UpNextEpisode> {
  const byLibrary = new Map<string, { episodes: UpNextEpisode[]; used: number }>();
  const present = new Set<string>();
  for (const episode of remote) {
    if (present.has(episode.id)) continue;
    present.add(episode.id);
    const group = byLibrary.get(episode.libraryId) ?? { episodes: [], used: 0 };
    group.episodes.push(episode);
    byLibrary.set(episode.libraryId, group);
  }
  const ordered: UpNextEpisode[] = [];
  for (const { id, libraryId } of previous) {
    if (!present.has(id)) continue;
    const group = byLibrary.get(libraryId);
    const episode = group?.episodes[group.used];
    if (group && episode) {
      ordered.push(episode);
      group.used += 1;
    }
  }
  for (const { episodes, used } of byLibrary.values()) ordered.push(...episodes.slice(used));
  return ordered;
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
  const near = rest.findIndex((candidate) => candidate.id === edit.nearId);
  if (!episode || near < 0) return before;
  const at = near + (edit.side === "after" ? 1 : 0);
  return [...rest.slice(0, at), episode, ...rest.slice(at)];
}
