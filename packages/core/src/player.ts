import * as Context from "effect/Context";
import * as Data from "effect/Data";
import type * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";

export const mediums = ["music", "audiobook", "podcast"] as const;
/** @public */
export type Medium = (typeof mediums)[number];

/** How far one press goes. docs/listening.md#settings */
export type SkipLengths = {
  readonly backSeconds: number;
  readonly forwardSeconds: number;
};

export type PlaybackItem = {
  readonly id: string;
  readonly medium: Medium;
  readonly title: string;
  readonly secondLine?: string;
  readonly cover?: Redacted.Redacted;
  readonly durationSeconds: number;
  readonly albumId?: string;
  /** Of an Episode, which can't be found without it. */
  readonly showId?: string;
  /** Layout for a multi-file Book, available before any media addresses are resolved. */
  readonly parts?: BookParts;
  readonly gainDb: number;
  readonly speed: number;
  /** For a Book or an Episode. Without it, the default lengths apply. */
  readonly skips?: SkipLengths;
};

/** @public */
export type BookParts = readonly [number, number, ...number[]];

/** The type of what Audiobookshelf converts, which comes in pieces. */
export const HLS = "application/vnd.apple.mpegurl";

export type PlaybackFile = {
  readonly url: Redacted.Redacted;
  readonly headers?: Redacted.Redacted<Readonly<Record<string, string>>>;
  readonly durationSeconds: number;
  readonly contentType?: string;
  readonly codec?: string;
  /** How large it is, if the server says. It can't for a conversion. */
  readonly bytes?: number;
};

export type PlaybackMedia = {
  /** Files in playback order. Even with several files, the Book is one item. */
  readonly files: readonly [PlaybackFile, ...PlaybackFile[]];
};

export type PlaybackStart = {
  readonly index: number;
  /** Logical seconds from the beginning of the item, including earlier Book files. */
  readonly positionSeconds: number;
};

export class PlayerFailure extends Data.TaggedError("PlayerFailure")<{
  readonly reason:
    | "unavailable"
    | "invalid-position"
    | "connection"
    | "media-missing"
    | "unsupported-media"
    | "sign-in-required"
    /** It isn't Downloaded, and its Source can't be reached. Only a client with Downloads has this. */
    | "not-downloaded";
  /** What the browser or a library said about it, which can hold an address or a title. */
  readonly detail?: Redacted.Redacted;
  /** What it is about, if that isn't the current item but one that is loaded ahead. */
  readonly item?: PlaybackItem;
}> {}

/** Whether its Source couldn't be reached. */
export const isOutOfReach = ({ reason }: PlayerFailure) =>
  reason === "connection" || reason === "not-downloaded";

export const playerFailure = (reason: PlayerFailure["reason"], detail?: string) =>
  new PlayerFailure({ reason, ...(detail && { detail: Redacted.make(detail) }) });

export type PlaybackPlan = {
  readonly items: ReadonlyArray<PlaybackItem>;
  readonly start: PlaybackStart;
  /**
   * Resolve just before an item is loaded or preloaded. The player owns transitions.
   * A player may resolve again when opening a Book part or retrying a request.
   */
  readonly resolve: (item: PlaybackItem) => Effect.Effect<PlaybackMedia, PlayerFailure>;
};

/** What follows the last item, or every item. */
export type Repeat = "off" | "queue" | "track";

export type SleepTimerEnd = "chapter" | "episode" | "track";
export type SleepTimerChoice = number | SleepTimerEnd | "off";

/** An absolute deadline, or a Place in the item that is current when the timer is set. */
export type SleepTimer =
  | { readonly kind: "time"; readonly deadline: number }
  | {
      readonly kind: SleepTimerEnd;
      readonly item: PlaybackItem;
      readonly positionSeconds: number;
    };

export const sleepFadeSeconds = 30;

/** A restored Place can give the player a fresh copy of the same item. */
export const isSleepItem = (target: PlaybackItem, item: PlaybackItem | undefined) =>
  target.id === item?.id && target.medium === item.medium && target.showId === item.showId;

export type PlayerSnapshot = {
  readonly status: "idle" | "paused" | "playing" | "reconnecting" | "ended" | "failed";
  readonly index: number;
  readonly item: PlaybackItem | undefined;
  readonly positionSeconds: number;
  readonly seekingLimited: boolean;
  /** What it plays at now, which `setSpeed` can have changed since the item was loaded. */
  readonly speed: number;
  /** A new value marks a discontinuous position, such as a seek or a reload. */
  readonly positionRevision?: number;
  /** A timer interrupted playback here. It stays set until playback moves or is started again. */
  readonly sleepPaused?: boolean;
};

/** The core knows what a press means, such as how far it skips and what Next does in a Book. */
export type RemoteCommand =
  | {
      readonly type:
        | "play"
        | "pause"
        | "next"
        | "previous"
        | "skip-back"
        | "skip-forward"
        | "shuffle"
        | "repeat"
        | "change-speed"
        | "previous-chapter"
        | "next-chapter"
        | "bookmark";
    }
  | { readonly type: "seek"; readonly positionSeconds: number };

export type PlayerEvent =
  | { readonly type: "state"; readonly state: PlayerSnapshot }
  | { readonly type: "sleep-timer"; readonly timer: SleepTimer | undefined }
  /** It gave up. If that is about what plays, a state that says so comes first. */
  | { readonly type: "failure"; readonly error: PlayerFailure }
  | { readonly type: "remote"; readonly command: RemoteCommand };

export type AudioCapabilities = ReadonlyArray<{
  readonly contentType: string;
  readonly codec?: string;
}>;

/** Whether a device plays a file as it is, going by what the server says that it is. */
export const canPlay = (
  capabilities: AudioCapabilities,
  {
    contentType,
    codec,
  }: {
    readonly contentType?: string | null | undefined;
    readonly codec?: string | null | undefined;
  },
) =>
  capabilities.some(
    (able) =>
      able.contentType === contentType &&
      // Audiobookshelf has many names for WAV's one codec, such as "pcm_s16le".
      (!able.codec || !codec || codec === able.codec || codec.startsWith(`${able.codec}_`)),
  );

/**
 * Commands take effect in the order they are given, and never wait for an earlier one. Playing can take
 * minutes while the connection is down, and the listener must be able to pause or choose something else.
 */
export interface PlayerService {
  /** What it plays as it is. A Source converts anything else. */
  readonly capabilities: AudioCapabilities;
  /** Replace the current list and load its starting Place, paused. */
  readonly prepare: (plan: PlaybackPlan) => Effect.Effect<void, PlayerFailure>;
  /**
   * Replace every item but the current one, which goes on as it is and is now at `index`. An item with
   * the same ID and gain as before counts as the same one, so what is loaded of it can stay.
   */
  readonly changeList: (
    items: ReadonlyArray<PlaybackItem>,
    index: number,
  ) => Effect.Effect<void, PlayerFailure>;
  /** Lasts until it is changed, also with another list. The player owns these joins too. */
  readonly setRepeat: (repeat: Repeat) => Effect.Effect<void, PlayerFailure>;
  /** Ends once something is heard, it gives up, or another command takes over. */
  readonly play: Effect.Effect<void, PlayerFailure>;
  readonly pause: Effect.Effect<void, PlayerFailure>;
  /**
   * Stop, and keep nothing of the list, also not for after a restart or in the system's own controls.
   * The sleep timer goes too.
   */
  readonly unload: Effect.Effect<void, PlayerFailure>;
  readonly seek: (positionSeconds: number) => Effect.Effect<void, PlayerFailure>;
  readonly skipTo: (index: number) => Effect.Effect<void, PlayerFailure>;
  /**
   * For the current item, also when it loads again. Another item, or another list, plays at its own
   * speed. The pitch stays the same.
   */
  readonly setSpeed: (speed: number) => Effect.Effect<void, PlayerFailure>;
  /** A multiplier from zero to one, separate from per-item ReplayGain. */
  readonly setVolume: (volume: number) => Effect.Effect<void, PlayerFailure>;
  /** Arm, replace, or turn off the timer. The player owns the fade and the stop. */
  readonly setSleepTimer: (timer: SleepTimer | undefined) => Effect.Effect<void, PlayerFailure>;
  readonly snapshot: Effect.Effect<PlayerSnapshot>;
  /** Subscribe before issuing commands. Each subscriber gets subsequent events. */
  readonly observe: Effect.Effect<Stream.Stream<PlayerEvent>, never, Scope.Scope>;
}

export const Player = Context.Service<PlayerService>("@soundfold/core/Player");

/** Whether it is a Book or an Episode, which have skips and a speed. */
export const isSpoken = (item: PlaybackItem | undefined) =>
  item !== undefined && item.medium !== "music";

export const defaultSkips: SkipLengths = { backSeconds: 15, forwardSeconds: 30 };

export const idlePlayer: PlayerSnapshot = {
  status: "idle",
  index: -1,
  item: undefined,
  positionSeconds: 0,
  seekingLimited: false,
  speed: 1,
};

/** How long every player goes on trying in silence. docs/failures-and-diagnostics.md#the-connection-drops */
export const silenceLimits = {
  /** For an item that never started. */
  neverStarted: 12_000,
  /** For one that had been playing. */
  stopped: 120_000,
  /** This much shows as "Reconnecting…", even if no request has failed yet. */
  noticeable: 3000,
  /** A server that sends nothing for this long counts as gone. */
  server: 10_000,
} as const;

/**
 * Why a server's reply to a request for audio is no audio, if it isn't. Every player and download has to
 * ask this, because Navidrome also answers "200 OK" when something went wrong, with a document that says
 * what.
 */
export function audioReplyFailure(
  status: number,
  contentType: string | null | undefined,
): PlayerFailure | undefined {
  const failure = (reason: PlayerFailure["reason"]) => new PlayerFailure({ reason });
  if (status === 401 || status === 403) return failure("sign-in-required");
  if (status === 404 || status === 410) return failure("media-missing");
  // The last two ask to try again later, which says nothing about the file.
  if (status >= 500 || status === 408 || status === 429) return failure("connection");
  if (status < 200 || status > 299 || /json|xml|^text\//u.test(contentType ?? ""))
    return failure("unavailable");
  return undefined;
}
