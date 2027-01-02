// What Soundfold does on every client: the running core, the listening and library rules, and the
// interfaces that apps and Sources fill in. Apps read its state and send it commands.
export {
  type BookmarkSpot,
  type EpisodeInShow,
  isBegun,
  isFinished,
  SpokenOnDevice,
} from "./spoken-places.ts";
export { type BookGroup, chaptersOf, type UnfinishedBook } from "./book-views.ts";
export * from "./books-and-shows-library.ts";
export { albumItems } from "./album-items.ts";
export * from "./contract-checks.ts";
export * from "./core.ts";
export * from "./covers.ts";
export {
  accountWords,
  describeEntry,
  type DiagnosticsEntry,
  makeDiagnostics,
  type RunMark,
} from "./diagnostics.ts";
export { type ExportFacts, reportAddress, writeExport } from "./diagnostics-export.ts";
export * from "./recent-problems.ts";
export { startAutomaticDownloads } from "./automatic-downloads.ts";
export * from "./downloader.ts";
export * from "./downloads.ts";
export { followGoneDownloads } from "./gone-downloads.ts";
export {
  type JustAddedItem,
  makeHome,
  MOST_ADDED,
  type PickUpItem,
  type RunningHome,
} from "./home.ts";
export {
  currentChapter,
  currentItem,
  currentSpoken,
  currentTrack,
  hasFailed,
  shownStatus,
  isLastTrack,
  isPlaying,
  placeToRecover,
  type RecoverablePlace,
  willPause,
  LastListening,
  type ListeningLine,
  listeningLine,
  type ListeningState,
  type Offer,
  type Parked,
  parkedLine,
  playedShare,
  shareOf,
  hasLines,
  coversOf,
  playerCover,
  sleepMinutesAllowed,
  sleepSecondsLeft,
  sleepTimerEnd,
  sleepTimerMinutes,
} from "./listening.ts";
export {
  albumOrders,
  type AlbumOrder,
  episodeOrders,
  type EpisodeOrder,
  libraryOrders,
  type LibraryOrder,
  playlistOrders,
  type PlaylistOrder,
  trackOrders,
  type TrackOrder,
} from "./sorting.ts";
export { type AlbumGroup, type AlbumWithTracks, type PlaylistWithTracks } from "./library-views.ts";
export { mediumOfKind } from "./medium-of-kind.ts";
export * from "./music-library.ts";
export { MusicOnDevice, type RecentQueue } from "./music-queue.ts";
export { droppedAt, type RowDrag, rowKeys } from "./queue-order.ts";
export type { NoteBlock, NoteText } from "./notes.ts";
export { type EpisodeOfShow, isEpisodeBegun } from "./show-views.ts";
export * from "./network.ts";
export * from "./source-connection.ts";
export { followSourceRetries, makeRefresh } from "./source-recovery.ts";
export * from "./notices.ts";
export { logCrash, logOperation, logProblem } from "./observability.ts";
export * from "./player.ts";
export { pretendChecks } from "./pretend-checks.ts";
export * from "./pretend-core.ts";
export * from "./pretend-player.ts";
export * from "./pretend-server.ts";
export * from "./pretend-storage.ts";
export { openRecoverableStorage } from "./recoverable-storage.ts";
export {
  fromItsAlbum,
  makeSearch,
  type RunningSearch,
  type SearchResult,
  type SearchState,
} from "./search.ts";
export { withLibraryHidden } from "./server-libraries.ts";
export * from "./settings.ts";
export * from "./sources.ts";
export { bookItem, episodeItem } from "./spoken-items.ts";
export * from "./storage.ts";
export { applyUpNextEdit, moveUpNext, orderUpNext } from "./up-next-order.ts";
