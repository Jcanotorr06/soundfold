import { useLingui } from "@lingui/react/macro";
import { accountOf, type SourceKind } from "@soundfold/core";
import { sourceName, sourceRemoval, sourceSettingsStatus, sourceStatus } from "@soundfold/text";
import * as Result from "effect/Result";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";

import { CappedHeading } from "../components/capped-heading.tsx";
import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";
import { useDownloadCount } from "../downloads/use-downloads.ts";
import {
  GroupHeading,
  Ruled,
  SettingsFrame,
  useHasRoomForIcons,
} from "../settings/settings-parts.tsx";
import { useCommand } from "../use-command.ts";
import { ConnectScreen } from "./connect-screen.tsx";
import { type Removal, RemovalDialog } from "./removal-dialog.tsx";
import { ServerLibraries } from "./server-libraries.tsx";
import { sourcePaths } from "./source-paths.ts";
import { SourceStatusLine } from "./source-status.tsx";
import { SourceTile } from "./source-tile.tsx";
import { useSource } from "./use-source.ts";

/** Goes back to Settings itself once there is nothing left to do here. */
function useLeave(isDone: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (isDone) router.dismissTo("/settings");
  }, [isDone, router]);
}

/** Everything about one server: how it is doing, its account, what waits for it, and the way out. */
export function SourceScreen({ kind }: { readonly kind: SourceKind }) {
  const { t } = useLingui();
  const run = useCommand();
  const router = useRouter();
  const { connection, state } = useSource(kind);
  const hasRoom = useHasRoomForIcons();
  const [removal, setRemoval] = useState<Removal>();
  const downloads = useDownloadCount(kind);
  const account = accountOf(state);
  useLeave(state !== undefined && !account);
  if (!connection || !state || !account) return null;

  const name = sourceName(kind);
  const failure = state.reachability?.failure;
  const { message, reachedAt, waiting } = sourceSettingsStatus(kind, state);
  const words = sourceRemoval(kind, state, false, downloads);
  const disconnect = async () => {
    setRemoval("removing");
    const result = await run(connection.disconnect);
    if (Result.isFailure(result)) return setRemoval("failed");
    setRemoval(undefined);
    AccessibilityInfo.announceForAccessibility(words.done);
  };
  const action = !state.source
    ? t`Sign in again`
    : failure === undefined
      ? t`Check connection`
      : t`Try again`;
  return (
    <SettingsFrame>
      <View className="mt-2 flex-row flex-wrap items-center gap-4">
        <SourceTile kind={kind} />
        <View className="shrink">
          <CappedHeading>{name}</CappedHeading>
          <SourceStatusLine state={state} text={sourceStatus(state).words} />
        </View>
      </View>
      {failure !== undefined && (
        <Text accessibilityLiveRegion="polite" className="mt-5 text-body text-foreground">
          {message}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={action}
        className={`mt-5 min-h-12 flex-row items-center gap-2 self-start rounded-full px-6 py-2 active:opacity-80 ${state.source ? "bg-secondary" : "bg-primary"}`}
        onPress={() =>
          state.source ? void run(connection.retry) : router.push(sourcePaths[kind].signIn)
        }
      >
        {state.source && <Icon name="arrowsClockwise" size={20} />}
        <Text
          className={`shrink text-lg ${state.source ? "text-foreground" : "text-primary-foreground"}`}
        >
          {action}
        </Text>
      </Pressable>
      <Facts
        name={t`Connection`}
        facts={[
          { name: t`Account`, value: account.username },
          { name: t`Server address`, value: account.address },
          { name: t`Last reached`, value: reachedAt },
        ]}
      />
      {waiting && (
        <Facts
          name={t`Sync`}
          facts={[
            { name: t`Edits waiting`, value: String(waiting.edits) },
            { name: t`Positions waiting`, value: String(waiting.positions) },
          ]}
        />
      )}
      {state.source && <ServerLibraries kind={kind} />}
      <View className="mt-section gap-3">
        <GroupHeading text={t`Manage connection`} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={words.action}
          onPress={() => setRemoval("asking")}
          className="min-h-12 flex-row items-center justify-center gap-2 rounded-full border border-destructive px-6 py-2 active:bg-secondary"
        >
          {hasRoom && <Icon name="linkBreak" color="--destructive" size={20} />}
          <Text className="shrink text-center text-lg text-destructive">{words.action}</Text>
        </Pressable>
      </View>
      {removal && (
        <RemovalDialog
          words={words}
          progress={removal}
          confirm={() => void disconnect()}
          close={() => setRemoval(undefined)}
        />
      )}
    </SettingsFrame>
  );
}

function Facts({
  name,
  facts,
}: {
  readonly name: string;
  readonly facts: ReadonlyArray<{ readonly name: string; readonly value: string }>;
}) {
  return (
    <View className="mt-section gap-2">
      <GroupHeading text={name} />
      <View className="border-y border-border">
        <Ruled>
          {facts.map((fact) => (
            <Fact key={fact.name} {...fact} />
          ))}
        </Ruled>
      </View>
    </View>
  );
}

function Fact({ name, value }: { readonly name: string; readonly value: string }) {
  const { t } = useLingui();
  return (
    // TalkBack reads the name and the value together.
    <View
      accessible
      accessibilityLabel={t`${name}, ${value}`}
      className="flex-row flex-wrap justify-between gap-x-4 gap-y-0.5 py-3"
    >
      <Text className="text-body text-muted-foreground">{name}</Text>
      <Text className="shrink text-body text-foreground">{value}</Text>
    </View>
  );
}

/** Connects a server from Settings, or signs in to it again, in the same form as the welcome. */
export function SourceSignInScreen({ kind }: { readonly kind: SourceKind }) {
  const { t } = useLingui();
  const router = useRouter();
  const { connection, state } = useSource(kind);
  const isConnected = state?.source !== undefined;
  useLeave(isConnected);
  if (!connection || !state || isConnected) return null;
  return (
    <ConnectScreen
      kind={kind}
      connection={connection}
      remembered={state.remembered}
      from={state.remembered ? sourceName(kind) : t`Settings`}
      back={() => (router.canGoBack() ? router.back() : router.replace("/settings"))}
      onConnected={() => {}}
    />
  );
}
