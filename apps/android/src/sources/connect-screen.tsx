import { useLingui } from "@lingui/react/macro";
import type {
  RunningSourceConnection,
  SourceDetails,
  SourceFailure,
  SourceKind,
} from "@soundfold/core";
import { sourceSignInError } from "@soundfold/text";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import { useState } from "react";
import { AccessibilityInfo, Pressable, TextInput, View } from "react-native";

import { Text } from "../components/text.tsx";
import { Screen } from "../shell/screen.tsx";
import { useCommand } from "../use-command.ts";

const inputClassName =
  "mt-2 min-h-12 rounded-xl border border-input bg-background px-3 py-2 text-body text-foreground";

type ConnectProps = {
  readonly kind: SourceKind;
  readonly connection: RunningSourceConnection;
  readonly remembered: SourceDetails | undefined;
  readonly onConnected: () => void;
};

export function ConnectScreen({
  kind,
  connection,
  remembered,
  onConnected,
  chooseOther,
}: ConnectProps & {
  readonly chooseOther: () => void;
}) {
  const { t } = useLingui();
  const [pending, setPending] = useState(false);
  const other = kind === "music" ? t`Connect Audiobookshelf` : t`Connect Navidrome`;
  return (
    <Screen
      heading={remembered ? t`Sign in again` : t`Connect a Source`}
      intro={
        kind === "music"
          ? t`Connect to your Navidrome server.`
          : t`Connect to your Audiobookshelf server.`
      }
    >
      <ConnectForm
        kind={kind}
        connection={connection}
        remembered={remembered}
        onConnected={onConnected}
        pending={pending}
        setPending={setPending}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={other}
        className="mt-5 min-h-12 justify-center self-start rounded-full bg-secondary px-6 py-2 active:opacity-80"
        onPress={chooseOther}
        disabled={pending}
        accessibilityState={{ disabled: pending }}
      >
        <Text className="text-lg text-foreground">{other}</Text>
      </Pressable>
    </Screen>
  );
}

export function ConnectForm({
  kind,
  connection,
  remembered,
  onConnected,
  pending,
  setPending,
}: ConnectProps & {
  readonly pending: boolean;
  readonly setPending: (pending: boolean) => void;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const [address, setAddress] = useState(remembered?.address ?? "");
  const [username, setUsername] = useState(remembered?.username ?? "");
  const [usePassword, setUsePassword] = useState(false);
  const passwordMode = kind === "books-and-shows" || usePassword;
  const [secret, setSecret] = useState("");
  const [failure, setFailure] = useState<SourceFailure["reason"]>();
  const [confirmedAddress, setConfirmedAddress] = useState<string>();

  const addressLabel = t`Server address`;
  const usernameLabel = t`Username`;
  const secretLabel = passwordMode ? t`Password` : t`API key (recommended)`;
  const modeLabel = t`Use a password`;
  const consentLabel = t`I confirm that ${address} is my local server and want to connect without HTTPS.`;
  const connectLabel = pending ? t`Connecting…` : t`Connect`;
  const message = failure && sourceSignInError(failure, kind);
  const needsConsent = failure === "http-confirmation-required";
  const canConnect =
    Boolean(address.trim() && secret && (!passwordMode || username.trim())) &&
    !pending &&
    (!needsConsent || confirmedAddress === address);

  async function connect() {
    if (!canConnect) return;
    setFailure(undefined);
    setPending(true);
    const result = await run(
      connection.signIn(
        address,
        passwordMode
          ? { kind: "password", username, password: Redacted.make(secret) }
          : { kind: "api-key", key: Redacted.make(secret) },
        confirmedAddress,
      ),
    );
    if (Result.isFailure(result)) {
      const reason = result.failure.reason;
      const announcement = sourceSignInError(reason, kind) ?? consentLabel;
      setFailure(reason);
      setPending(false);
      AccessibilityInfo.announceForAccessibility(announcement);
    } else {
      setSecret("");
      onConnected();
    }
  }

  return (
    <View className="mt-section gap-5">
      <View>
        <Text className="text-body text-foreground">{addressLabel}</Text>
        <TextInput
          className={`${inputClassName} font-sans`}
          testID="server-address"
          accessibilityLabel={addressLabel}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          editable={!pending}
          value={address}
          onChangeText={(value) => {
            setAddress(value);
            setConfirmedAddress(undefined);
            setFailure(undefined);
          }}
        />
      </View>
      {kind === "music" && (
        <Choice
          label={modeLabel}
          checked={passwordMode}
          disabled={pending}
          onPress={() => {
            setUsePassword(!usePassword);
            setSecret("");
            setFailure(undefined);
          }}
        />
      )}
      {passwordMode && (
        <View>
          <Text className="text-body text-foreground">{usernameLabel}</Text>
          <TextInput
            className={`${inputClassName} font-sans`}
            accessibilityLabel={usernameLabel}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!pending}
            value={username}
            onChangeText={setUsername}
          />
        </View>
      )}
      <View>
        <Text className="text-body text-foreground">{secretLabel}</Text>
        <TextInput
          // The device's font, whose narrower dots let a long key fit at large text (#142).
          className={inputClassName}
          testID="source-secret"
          accessibilityLabel={secretLabel}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          editable={!pending}
          value={secret}
          onChangeText={setSecret}
        />
      </View>
      {!passwordMode && (
        <Text className="text-body text-muted-foreground">
          {t`Create a key for Soundfold in Navidrome under Players & API keys.`}
        </Text>
      )}
      {needsConsent && (
        <Choice
          label={consentLabel}
          checked={confirmedAddress === address}
          disabled={pending}
          onPress={() => setConfirmedAddress(confirmedAddress === address ? undefined : address)}
        />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={connectLabel}
        accessibilityState={{ disabled: !canConnect }}
        disabled={!canConnect}
        className="min-h-12 justify-center self-start rounded-full bg-primary px-6 py-2 active:opacity-80 disabled:opacity-50"
        onPress={() => void connect()}
      >
        <Text className="text-lg text-primary-foreground">{connectLabel}</Text>
      </Pressable>
      {message && <Text className="text-body text-destructive">{message}</Text>}
    </View>
  );
}

function Choice({
  label,
  checked,
  disabled,
  onPress,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      className="min-h-12 flex-row items-center gap-3 py-2 active:opacity-80"
    >
      <View className="size-6 shrink-0 items-center justify-center rounded-md border-2 border-input">
        {checked && <View className="size-3 rounded-sm bg-primary" />}
      </View>
      <Text className="shrink text-body text-foreground">{label}</Text>
    </Pressable>
  );
}
