import {
  currentChapter,
  currentTrack,
  type ListeningState,
  type RunningCore,
  shownStatus,
} from "@soundfold/core";
import { chapterText, playbackStatusText } from "@soundfold/text";
import { createContext, useContext, useSyncExternalStore } from "react";

export const CoreContext = createContext<RunningCore | undefined>(undefined);

const emptySubscribe = () => () => {};

export const useCore = () => useContext(CoreContext);

/** Reads what is listened to. `select` must give the same value until something in it changes. */
export function useListening<Value>(select: (state: ListeningState) => Value) {
  const core = useCore();
  return useSyncExternalStore(core?.state.subscribe ?? emptySubscribe, () =>
    core ? select(core.state.getState()) : undefined,
  );
}

/** The Book that is played instead of a Queue. */
export const useCurrentBook = () => useListening(({ book }) => book);

/** The Book's saved and pending bookmarks. */
export function useBookmarks(bookId: string) {
  const bookmarks = useCore()?.bookmarks?.state;
  return useSyncExternalStore(bookmarks?.subscribe ?? emptySubscribe, () =>
    bookmarks?.getState()?.get(bookId),
  );
}

export function useUpNext() {
  const state = useCore()?.upNext?.state;
  return useSyncExternalStore(state?.subscribe ?? emptySubscribe, () => state?.getState());
}

/** The Episode that is played instead of a Queue. */
export const useCurrentEpisode = () => useListening(({ episode }) => episode);

/** What the current Chapter is called, or nothing while there is none. */
export function useChapterName() {
  const book = useCurrentBook();
  const index = useListening(currentChapter) ?? -1;
  const chapter = book?.chapters[index];
  return chapter && chapterText(chapter.title, index + 1);
}

export const useCurrentTrack = () => useListening(currentTrack);

/** What stands in place of the artist, the author or the Show while playback has a problem. */
export const useStatusText = () =>
  useListening((state) => playbackStatusText(shownStatus(state), state.playbackFailure?.reason));
