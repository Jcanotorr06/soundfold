import { useLingui } from "@lingui/react/macro";
import { accountOf, type SourceKind, type SourceStatus } from "@soundfold/core";
import { sourceRemoval, sourceSettingsStatus } from "@soundfold/text";
import * as Result from "effect/Result";
import { useState } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";

import { Text } from "../components/text.tsx";
import { useCommand } from "../use-command.ts";
import { ConnectForm } from "./connect-screen.tsx";
import { RemovalDialog } from "./removal-dialog.tsx";
import { ServerLibraries } from "./server-libraries.tsx";
import { useSource } from "./use-source.ts";

export function SourceSettings() {
  const { t } = useLingui();
  return (
    <View className="mt-section">
      <Text accessibilityRole="header" className="text-heading text-foreground">{t`Sources`}</Text>
      <Source kind="music" />
      <Source kind="books-and-shows" />
    </View>
  );
}

/** Whether the Source can be reached, and when it last was. */
export function SourceState({
  kind,
  state,
}: {
  readonly kind: SourceKind;
  readonly state: SourceStatus;
}) {
  const { message, last } = sourceSettingsStatus(kind, state);
  return (
    <>
      <Text accessibilityLiveRegion="polite" className="text-body text-muted-foreground">
        {message}
      </Text>
      <Text className="text-body text-muted-foreground">{last}</Text>
    </>
  );
}

function Source({ kind }: { readonly kind: SourceKind }) {
  const { t } = useLingui();
  const run = useCommand();
  const { connection, state } = useSource(kind);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [removal, setRemoval] = useState<"asking" | "removing" | "failed">();
  if (!connection || !state) return null;

  const { source, remembered } = state;
  const name = kind === "music" ? t`Navidrome` : t`Audiobookshelf`;
  const account = accountOf(state);
  const status = account && sourceSettingsStatus(kind, state);
  const label = editing
    ? t`Cancel ${name} sign-in`
    : remembered
      ? t`Sign in again to ${name}`
      : t`Connect ${name}`;
  const action = source ? t`Try again` : label;
  const words = sourceRemoval(kind, state);
  const disconnect = async () => {
    setRemoval("removing");
    const result = await run(connection.disconnect);
    if (Result.isFailure(result)) return setRemoval("failed");
    setRemoval(undefined);
    setEditing(false);
    AccessibilityInfo.announceForAccessibility(words.done);
  };
  return (
    <View className="mt-4">
      {account && (
        <>
          <Text className="text-body text-foreground">{t`${name} · ${account.username}`}</Text>
          <Text className="text-body text-muted-foreground">{account.address}</Text>
        </>
      )}
      {status && (
        <View className="mt-2">
          <SourceState kind={kind} state={state} />
          {status.edits && <Text className="text-body text-muted-foreground">{status.edits}</Text>}
          {status.positions && (
            <Text className="text-body text-muted-foreground">{status.positions}</Text>
          )}
        </View>
      )}
      <View className="mt-2 flex-row flex-wrap gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={(source && status?.retryLabel) || action}
          accessibilityState={source ? {} : { expanded: editing, disabled: pending }}
          className="min-h-12 justify-center rounded-full bg-secondary px-6 py-2 active:opacity-80"
          onPress={() => (source ? void run(connection.retry) : setEditing(!editing))}
          disabled={!source && pending}
        >
          <Text className="text-lg text-foreground">{action}</Text>
        </Pressable>
        {account && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={words.action}
            accessibilityState={{ disabled: pending }}
            disabled={pending}
            onPress={() => setRemoval("asking")}
            className="min-h-12 justify-center rounded-full px-6 py-2 active:bg-secondary disabled:opacity-50"
          >
            <Text className="text-lg text-destructive">{t`Disconnect`}</Text>
          </Pressable>
        )}
      </View>
      {removal && (
        <RemovalDialog
          words={words}
          pending={removal === "removing"}
          failed={removal === "failed"}
          confirm={() => void disconnect()}
          close={() => setRemoval(undefined)}
        />
      )}
      {source && <ServerLibraries kind={kind} />}
      {!source && editing && (
        <ConnectForm
          kind={kind}
          connection={connection}
          remembered={remembered}
          pending={pending}
          setPending={setPending}
          onConnected={() => {
            setPending(false);
            setEditing(false);
          }}
        />
      )}
    </View>
  );
}
