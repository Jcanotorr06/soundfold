import { requireNativeModule } from "expo";

interface DownloadsEvents {
  readonly onProgress: {
    readonly key: string;
    readonly receivedBytes: number;
    readonly totalBytes: number | null;
  };
  /** Android starts to let the app run, or does so again. */
  readonly onRunning: unknown;
}

export type TransferResult =
  | {
      readonly result: "finished" | "connection" | "no-allowed-network" | "space" | "unavailable";
    }
  /** The server sent something other than the file. */
  | { readonly result: "reply"; readonly status: number; readonly contentType: string | null };

/** Our own Kotlin, in modules/soundfold-downloads. */
interface DownloadsModule {
  readonly addListener: <Name extends keyof DownloadsEvents>(
    event: Name,
    listener: (event: DownloadsEvents[Name]) => void,
  ) => { readonly remove: () => void };
  /** Returns whether Android already lets the app run. */
  readonly keepRunning: (work: {
    readonly finished: number;
    readonly total: number;
    readonly overCellular: boolean;
    readonly title: string;
    readonly channelName: string;
  }) => Promise<boolean>;
  readonly stopRunning: () => Promise<void>;
  /** Each attempt has its own number. */
  readonly transfer: (
    attempt: number,
    key: string,
    url: string,
    headers: Readonly<Record<string, string>>,
  ) => Promise<TransferResult>;
  readonly cancel: (attempt: number) => void;
  readonly remove: (key: string) => Promise<void>;
  readonly spaceUsed: () => Promise<number>;
  /** Where the finished file is. */
  readonly address: (key: string) => string;
}

export const downloadsModule = () =>
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is the Kotlin module's registered name.
  requireNativeModule<DownloadsModule>("SoundfoldDownloads");
