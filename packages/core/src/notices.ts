import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { createStore } from "zustand/vanilla";
import { logOperation, logProblem } from "./observability.ts";
import type { Medium, PlayerFailure } from "./player.ts";

interface Offer {
  /** Does what the notice offers. If that can fail, it shows a notice of its own. */
  readonly action: Effect.Effect<void>;
  /** Runs when the listener doesn't want it. */
  readonly onDismiss?: Effect.Effect<void>;
}

interface Failure {
  /** Names the problem, such as one Track's file. It gives one notice until it has cleared. */
  readonly cause: string;
}

/** What to tell the listener, as facts. The apps turn them into words. */
export type Notice =
  | ({ readonly type: "queue-replaced" } & Offer)
  /** From a Place that another device left. Audiobookshelf doesn't say which one that was. */
  | ({ readonly type: "continued"; readonly device?: string } & Offer)
  /** To a Chapter or bookmark of the Book. */
  | ({ readonly type: "jumped"; readonly to?: "bookmark" } & Offer)
  | {
      readonly type:
        | "favourite-refused"
        | "favourite-unsaved"
        | "favourites-damaged"
        | "playlist-refused"
        | "playlist-unsaved"
        | "playlists-damaged"
        | "recent-queues-unreadable"
        | "places-damaged"
        | "completion-unsaved"
        | "download-unsaved"
        | "bookmark-refused"
        | "bookmark-unsaved"
        | "bookmarks-damaged"
        | "up-next-damaged"
        | "up-next-refused"
        | "up-next-unsaved"
        | "saved-data-damaged"
        | "link-unopened"
        | "export-unshared"
        | "export-uncopied"
        | "licences-unreadable";
    }
  /** So many Tracks couldn't be added. */
  | { readonly type: "queue-full"; readonly leftOut: number }
  /** What played or was Parked. */
  | { readonly type: "gone-from-server"; readonly title: string }
  | ({ readonly type: "play-refused" | "play-unsaved" | "plays-damaged" } & Failure)
  | ({ readonly type: "track-skipped"; readonly title: string } & Failure)
  /** The action tries again. The title is missing if the library has no such item any more. */
  | ({
      readonly type: "download-failed";
      readonly title: string | undefined;
      /** The server no longer has the file. */
      readonly isGone: boolean;
    } & Offer &
      Failure)
  /** Downloads wait for room. */
  | ({
      readonly type: "download-waits";
      /** The storage limit is reached, or the device is low on storage. */
      readonly of: "limit" | "device";
    } & Pick<Offer, "onDismiss"> &
      Failure)
  /** What a rejected sign-in stopped can go on, because the listener has signed in again. */
  | ({ readonly type: "resume-offered"; readonly medium: Medium; readonly title: string } & Offer &
      Failure)
  /** It stays at its Place. The action tries again, and is missing where that can't help. */
  | ({
      readonly type: "playback-stopped";
      readonly reason: PlayerFailure["reason"] | "several-broken";
      readonly medium: Medium;
      readonly title: string;
      /** The title of the next one that is Downloaded. The action plays that instead of trying again. */
      readonly next?: string;
    } & Partial<Offer> &
      Failure);

/** What names a notice to take it away again. */
export type NoticeCause =
  | Notice["type"]
  | "playback"
  | "download-room"
  | `track:${string}`
  | `download:${string}`;

/** Those that say more than their type, so whoever shows them logs what that is. */
const withDetails = [
  "track-skipped",
  "playback-stopped",
  "download-failed",
  "download-waits",
] as const;

/** Those that only say what happened. */
const news = ["queue-full", "gone-from-server"] as const;

/** Those that say that something went wrong, all with their type. */
export type ProblemNotice = Exclude<
  Notice,
  Offer | { readonly type: (typeof news)[number] | (typeof withDetails)[number] }
>;

const isProblem = (notice: Notice): notice is ProblemNotice =>
  !("action" in notice) &&
  !news.some((type) => type === notice.type) &&
  !withDetails.some((type) => type === notice.type);

export type ShownNotice = Notice & { readonly id: number };

/** Why a notice gets more time: it has focus or the pointer, or a screen reader is on. */
type Hold = "focus" | "pointer" | "screen-reader";

const UNDO_MILLIS = 10_000;

interface Entry {
  readonly notice: ShownNotice;
  /** What is left of its time limit. Without one, it stays until dismissed or cleared. */
  millisLeft: number | undefined;
}

/** When several of these wait, one that says it of all of them takes their place. */
const damage = new Set<Notice["type"]>([
  "saved-data-damaged",
  "places-damaged",
  "bookmarks-damaged",
  "up-next-damaged",
  "favourites-damaged",
  "playlists-damaged",
  "plays-damaged",
]);
const isDamage = ({ notice }: Entry) => damage.has(notice.type);

const isUndo = ({ type }: Notice) => type === "queue-replaced";
/** What isn't a failure has its type as its cause, so a second Undo takes the place of the first. */
const causeOf = (notice: Notice) => ("cause" in notice ? notice.cause : notice.type);

/**
 * Decides which notice the strip shows, by the rules in docs/failures-and-diagnostics.md#notices. It
 * needs nothing else, so that the strip works even when the rest of the core couldn't start.
 */
export const makeNotices = Effect.gen(function* () {
  const scope = yield* Effect.scope;
  const store = createStore(() => ({ notice: undefined as ShownNotice | undefined }));
  const failuresTold = new Set<string>();
  const holds = new Set<Hold>();
  let entries: ReadonlyArray<Entry> = [];
  let countdown: { readonly on: Entry; readonly since: number } | undefined;
  let lastId = 0;

  function choose() {
    // A press meant for the notice in use mustn't land on another.
    if (holds.has("focus") || holds.has("pointer")) {
      const inUse = entries.find(({ notice }) => notice.id === store.getState().notice?.id);
      if (inUse) return inUse;
    }
    const newest = entries.at(-1);
    // With a screen reader on, an Undo doesn't count down, so waiting for it could take forever.
    if (holds.has("screen-reader")) return newest;
    return entries.find(({ notice }) => isUndo(notice)) ?? newest;
  }

  /** What is shown for it, which speaks for everything that was damaged. */
  function shownFor(entry: Entry | undefined): ShownNotice | undefined {
    if (!entry || !isDamage(entry) || entries.filter(isDamage).length < 2) return entry?.notice;
    const { id } = entry.notice;
    const shown = store.getState().notice;
    if (shown?.id === id && shown.type === "saved-data-damaged") return shown;
    return { type: "saved-data-damaged", id };
  }

  function change(update: () => void): Effect.Effect<void> {
    return Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      if (countdown?.on.millisLeft !== undefined) countdown.on.millisLeft -= now - countdown.since;
      countdown = undefined;
      update();

      const top = choose();
      store.setState({ notice: shownFor(top) });
      if (top?.millisLeft === undefined || holds.size > 0) return;
      const started = { on: top, since: now };
      countdown = started;
      yield* Effect.sleep(top.millisLeft).pipe(
        // An earlier countdown is left to run out, and then changes nothing.
        Effect.andThen(
          Effect.suspend(() => (countdown === started ? remove(top.notice.id) : Effect.void)),
        ),
        // It counts from `since`, not from whenever the fiber gets its turn.
        Effect.forkIn(scope, { startImmediately: true }),
      );
    });
  }

  const remove = (id: number) =>
    change(() => {
      const isForAll = entries.some((entry) => entry.notice.id === id && isDamage(entry));
      entries = entries.filter((entry) => entry.notice.id !== id && !(isForAll && isDamage(entry)));
    });

  function add(notice: Notice) {
    const cause = causeOf(notice);
    if ("cause" in notice) {
      if (failuresTold.has(cause)) return;
      failuresTold.add(cause);
    }
    lastId += 1;
    entries = [
      ...entries.filter((entry) => causeOf(entry.notice) !== cause),
      {
        notice: { ...notice, id: lastId },
        millisLeft: isUndo(notice) ? UNDO_MILLIS : undefined,
      },
    ];
  }

  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    /** Whether a notice's time limit is paused by an accessibility hold. */
    isHeld: (type: Notice["type"]) =>
      holds.has("screen-reader") ||
      (store.getState().notice?.type === type && (holds.has("focus") || holds.has("pointer"))),
    /** A failure is left out if its cause was told before and hasn't been cleared since. */
    show: (notice: Notice) =>
      logOperation(
        "command.notices.show",
        Effect.andThen(
          isProblem(notice) ? logProblem(`notice.${notice.type}`) : Effect.void,
          change(() => add(notice)),
        ),
      ),
    /** Call this once a cause is over. It takes the notice away, and lets a failure be told again. */
    clear: (cause: string) =>
      logOperation(
        "command.notices.clear",
        change(() => {
          failuresTold.delete(cause);
          entries = entries.filter(({ notice }) => causeOf(notice) !== cause);
        }),
      ),
    dismiss: (id: number) =>
      logOperation(
        "command.notices.dismiss",
        Effect.suspend(() => {
          const notice = entries.find((entry) => entry.notice.id === id)?.notice;
          const onDismiss = notice && "onDismiss" in notice ? notice.onDismiss : undefined;
          return Effect.andThen(remove(id), onDismiss ?? Effect.void);
        }),
      ),
    /** Does what the notice offers and takes it away, unless it has already gone. */
    act: (id: number) =>
      logOperation(
        "command.notices.act",
        Effect.suspend(() => {
          const notice = entries.find((entry) => entry.notice.id === id)?.notice;
          if (notice === undefined || !("action" in notice)) return Effect.void;
          return Effect.andThen(remove(id), notice.action);
        }),
      ),
    /** Stops time limits until every reason to is over. Not logged, as the pointer often passes by. */
    hold: (why: Hold, on: boolean) =>
      change(() => {
        if (on) holds.add(why);
        else holds.delete(why);
      }).pipe(Effect.withSpan("command.notices.hold")),
  };
});
