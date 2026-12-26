import { useLingui } from "@lingui/react/macro";
import type { SourceKind } from "@soundfold/core";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Text } from "../components/text.tsx";
import { ConnectForm } from "./connect-screen.tsx";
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

function Source({ kind }: { readonly kind: SourceKind }) {
  const { t } = useLingui();
  const { connection, state } = useSource(kind);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  if (!connection || !state) return null;

  const { source, remembered } = state;
  const name = kind === "music" ? t`Navidrome` : t`Audiobookshelf`;
  const account = source ?? remembered;
  const label = editing
    ? t`Cancel ${name} sign-in`
    : remembered
      ? t`Sign in again to ${name}`
      : t`Connect ${name}`;
  return (
    <View className="mt-4">
      {account && (
        <>
          <Text className="text-body text-foreground">{t`${name} · ${account.username}`}</Text>
          <Text className="text-body text-muted-foreground">{account.address}</Text>
        </>
      )}
      {!source && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ expanded: editing, disabled: pending }}
            className="mt-2 min-h-12 justify-center self-start rounded-full bg-secondary px-6 py-2 active:opacity-80"
            onPress={() => setEditing(!editing)}
            disabled={pending}
          >
            <Text className="text-lg text-secondary-foreground">{label}</Text>
          </Pressable>
          {editing && (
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
        </>
      )}
    </View>
  );
}
