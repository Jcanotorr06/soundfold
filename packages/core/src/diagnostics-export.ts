import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import type { StoreApi } from "zustand/vanilla";
import {
  describeEntry,
  type DiagnosticsEntry,
  type RunningDiagnostics,
  timeOf,
} from "./diagnostics.ts";
import type { RunningDownloads } from "./downloads.ts";
import { currentItem, type ListeningState, parkedItem } from "./listening.ts";
import { kindOfMedium } from "./medium-of-kind.ts";
import { logOperation } from "./observability.ts";
import type { Medium } from "./player.ts";
import type { Settings } from "./settings.ts";
import { accountOf, type SourceStatus } from "./source-connection.ts";
import type { SourceKind } from "./storage.ts";
import { stripMessage } from "./strip-message.ts";

type Sizes = { readonly sizes: () => Readonly<Record<string, number>> };

/** What an export says besides the record. None of it may be private, except what `writeExport` leaves out. */
export interface ExportFacts {
  readonly app: "Android phone" | "Browser";
  readonly version: string;
  /** The device's model, and the version of its system or browser. */
  readonly system: string;
  readonly settings: Settings & { readonly saved: boolean };
  /** Missing until the app runs. */
  readonly running?: {
    readonly core: {
      readonly state: Pick<StoreApi<ListeningState>, "getState">;
      readonly audioFormat: () => string | undefined;
    };
    readonly sources: Readonly<
      Record<
        SourceKind,
        {
          readonly state: Pick<StoreApi<SourceStatus>, "getState">;
          readonly serverVersion: () => string | undefined;
        }
      >
    >;
    /** Missing where nothing can be Downloaded. */
    readonly downloads?: Pick<RunningDownloads, "summary"> | undefined;
    readonly libraries: Readonly<Record<"music" | "books" | "shows", Sizes>>;
  };
}

const servers = [
  ["music", "Navidrome server"],
  ["books-and-shows", "Audiobookshelf server"],
] as const;

/** Names of a home network, those without a dot, and the private addresses, also Tailscale's. */
const LOCAL =
  /^(?:[^.:]+|.+\.(?:local|localhost|lan|home|internal|home\.arpa)|(?:127|10|192\.168|169\.254|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))(?:\.\d{1,3}){1,3}|::1|f[cd][\da-f]{2}:.*|fe[89ab][\da-f]:.*)$/iu;

/** Says only how the server is reached. */
function describeAddress(address: string) {
  const [, scheme = "", ipv6, name = ""] =
    /^(https?):\/\/(?:\[([^\]]*)\]|([^/:]*))/iu.exec(address) ?? [];
  return `${scheme.toUpperCase()}, ${LOCAL.test(ipv6 ?? name) ? "local" : "public"} address`;
}

type Item = NonNullable<DiagnosticsEntry["item"]>;

const nouns = new Set([
  "track",
  "album",
  "artist",
  "playlist",
  "book",
  "author",
  "collection",
  "show",
  "episode",
  "library",
]);

/** Gives each item a name such as "Track 1", and the same one each time. */
function makeStandIns() {
  const names = new Map<string, string>();
  const byId = new Map<string, string>();
  const counts = new Map<string, number>();
  const nameOf = ({ kind, id }: Item) => {
    // Where it was found stands before it, as in "listed book" or "Up Next Episode".
    const noun = kind.split(" ").at(-1)?.toLowerCase() ?? "";
    const word = nouns.has(noun) ? noun : "item";
    const label = word.charAt(0).toUpperCase() + word.slice(1);
    if (id === "none") return `${label} without an ID`;
    const key = JSON.stringify([label, id]);
    const known = names.get(key);
    if (known !== undefined) return known;
    const count = (counts.get(label) ?? 0) + 1;
    counts.set(label, count);
    const name = `${label} ${count}`;
    names.set(key, name);
    byId.set(id, name);
    return name;
  };
  return {
    nameOf,
    /** Replaces the items that have a name by now. */
    replaceIn: (text: string) => text.replaceAll(/[\w-]+/gu, (word) => byId.get(word) ?? word),
  };
}

const itemOf = (medium: Medium, id: string): Item => ({ kind: kindOfMedium[medium], id });

const FORMAT =
  /^(?:(?:audio|video|application)\/)?(?:x-)?(?:aac|alac|aiff?|ape|dsf|flac|m4[ab]|matroska|mp[34]|mpeg|octet-stream|ogg|opus|pcm(?:_[a-z]\d{1,2}[lb]e)?|vorbis|wave?|wavpack|webm|wma|wv)$/iu;
/** A file's type comes from the server, so it could be anything. Only the names of formats are kept. */
const describeFormat = (format: string) =>
  format
    .split(/[\s;,="]+/u)
    .filter((word) => FORMAT.test(word))
    .join(" ") || "unknown format";

const at = (seconds: number, of: number) => `at ${seconds.toFixed(1)} s of ${of.toFixed(1)} s`;

function describeListening(
  state: ListeningState,
  audioFormat: string | undefined,
  nameOf: (item: Item) => string,
) {
  const { player, queue, parked, recentQueues, shuffled, repeat, sleepTimer } = state;
  const current = currentItem(state);
  const medium = state.book ? "audiobook" : state.episode ? "podcast" : "music";
  return [
    current
      ? [
          `Current: ${nameOf(itemOf(medium, current.id))}`,
          medium,
          ...(audioFormat === undefined ? [] : [describeFormat(audioFormat)]),
          at(player.positionSeconds, current.durationSeconds),
          player.status,
          `speed ${player.speed}`,
          ...(player.seekingLimited ? ["seeking limited"] : []),
          ...(sleepTimer ? [`sleep timer by ${sleepTimer.kind}`] : []),
        ].join(", ")
      : "Current: nothing",
    ...(queue
      ? [
          `Queue of ${queue.length} Tracks, number ${player.index + 1} is current, shuffle ${shuffled ? "on" : "off"}, repeat ${repeat}`,
        ]
      : []),
    ...parked.map((one) => {
      const item = parkedItem(one);
      const place = at(one.positionSeconds, item.durationSeconds);
      return `Parked: ${nameOf(itemOf(one.medium, item.id))}, ${one.medium}, ${place}`;
    }),
    `Recent Queues: ${recentQueues.length}`,
  ];
}

function describeSource(name: string, status: SourceStatus, version: string | undefined) {
  const account = accountOf(status);
  if (!account) return `${name}: not connected`;
  const { reachability, pendingEdits = 0, pendingPositions = 0 } = status;
  return [
    // It comes from the server, so it could be anything.
    `${name}: ${version !== undefined && /^\d[\w.+-]{0,40}(?: \([\w.-]{1,40}\))?$/u.test(version) ? `${version}, ` : ""}${describeAddress(account.address)}`,
    reachability?.failure ?? (status.source ? "connected" : "sign-in-required"),
    ...(reachability?.lastReached === undefined
      ? []
      : [`last reached ${timeOf(reachability.lastReached)}`]),
    `${pendingEdits} edits and ${pendingPositions} positions waiting`,
  ].join(", ");
}

function describeDownloads({
  count,
  unfinished,
  bytes,
}: Effect.Success<RunningDownloads["summary"]>) {
  const size = bytes === undefined ? "unknown size" : `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `Downloads: ${count}, ${unfinished} of them unfinished, ${size}`;
}

/** Each is named here, so that a new setting stays out until someone has decided that it isn't private. */
function describeSettings(settings: ExportFacts["settings"]) {
  const names = [
    "theme",
    "reduceMotion",
    "libraryMedium",
    "volume",
    "replayGain",
    "bookSpeed",
    "bookBackSeconds",
    "bookForwardSeconds",
    "showSpeed",
    "showBackSeconds",
    "showForwardSeconds",
    "goBackOnResume",
    "downloadsOverCellular",
    "downloadsLimitGigabytes",
    "saved",
  ] as const;
  const listed = names.map((name) => `${name} ${settings[name]}`);
  const leftOut = `libraries left out ${settings.hiddenLibraries.length}`;
  return `Settings: ${[...listed, leftOut].join(", ")}`;
}

/**
 * Writes what an export holds: a short summary, then the technical entries. It is for whoever looks into
 * a problem, so it isn't translated. docs/failures-and-diagnostics.md#what-an-export-holds
 */
export const writeExport = (
  diagnostics: Pick<RunningDiagnostics, "state" | "privateWords">,
  { app, version, system, settings, running }: ExportFacts,
): Effect.Effect<string> =>
  logOperation(
    "command.diagnostics.export",
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const downloads = yield* running?.downloads?.summary ?? Effect.undefined;
      const { entries } = diagnostics.state.getState();
      const { nameOf, replaceIn } = makeStandIns();
      // First of all, so that a message can also name an item of a later entry.
      for (const { item } of entries) if (item) nameOf(item);
      const words = diagnostics.privateWords();
      const sizes =
        running &&
        Object.values(running.libraries).flatMap((one) =>
          Object.entries(one.sizes()).map(([name, size]) => `${size} ${name}`),
        );
      return [
        "Soundfold diagnostics",
        `Made ${timeOf(now)}`,
        "",
        `Soundfold ${version}, ${app}`,
        system,
        ...(running
          ? [
              ...servers.map(([kind, name]) => {
                const { state, serverVersion } = running.sources[kind];
                return describeSource(name, state.getState(), serverVersion());
              }),
              `Library: ${sizes?.join(", ")}`,
              ...(downloads ? [describeDownloads(downloads)] : []),
              ...describeListening(
                running.core.state.getState(),
                running.core.audioFormat(),
                nameOf,
              ),
            ]
          : ["Soundfold hadn't started."]),
        describeSettings(settings),
        "",
        `Technical entries: ${entries.length}`,
        ...entries.map((entry) =>
          describeEntry(
            entry.detail === undefined
              ? entry
              : // Once more, because an account can be newer than the entry.
                { ...entry, detail: stripMessage(replaceIn(entry.detail), words) },
            nameOf,
          ),
        ),
        "",
      ].join("\n");
    }),
  );

/** Soundfold's issue form, `.github/ISSUE_TEMPLATE/problem.yml`, with its first two fields filled in. */
export function reportAddress({ app, version }: Pick<ExportFacts, "app" | "version">) {
  const fields = Object.entries({ template: "problem.yml", version, app });
  const query = fields.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("&");
  return `https://github.com/Jcanotorr06/soundfold/issues/new?${query}`;
}
