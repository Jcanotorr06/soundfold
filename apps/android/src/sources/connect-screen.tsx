import { useLingui } from "@lingui/react/macro";
import type { MusicConnectionState, SourceFailure } from "@soundfold/core";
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

export function ConnectScreen({
  connection,
  remembered,
  openHome,
}: {
  readonly connection: MusicConnectionState;
  readonly remembered: ReturnType<MusicConnectionState["state"]["getState"]>["remembered"];
  readonly openHome: () => void;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const [address, setAddress] = useState(remembered?.address ?? "");
  const [username, setUsername] = useState(remembered?.username ?? "");
  const [passwordMode, setPasswordMode] = useState(false);
  const [secret, setSecret] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<SourceFailure["reason"]>();
  const [confirmedAddress, setConfirmedAddress] = useState<string>();

  const addressLabel = t`Server address`;
  const usernameLabel = t`Username`;
  const secretLabel = passwordMode ? t`Password` : t`API key (recommended)`;
  const modeLabel = t`Use a password`;
  const consentLabel = t`I confirm that ${address} is my local server and want to connect without HTTPS.`;
  const connectLabel = pending ? t`Connecting…` : t`Connect`;
  const message = failure && sourceSignInError(failure, "android");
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
          ? { kind: "password", username: username.trim(), password: Redacted.make(secret) }
          : { kind: "api-key", key: Redacted.make(secret.trim()) },
        confirmedAddress,
      ),
    );
    if (Result.isFailure(result)) {
      const reason = result.failure.reason;
      const announcement = sourceSignInError(reason, "android") ?? consentLabel;
      setFailure(reason);
      setPending(false);
      AccessibilityInfo.announceForAccessibility(announcement);
    } else {
      setSecret("");
      openHome();
    }
  }

  return (
    <Screen
      heading={remembered ? t`Sign in again` : t`Connect a Source`}
      intro={t`Connect to your Navidrome server.`}
    >
      <View className="mt-section gap-5">
        <View>
          <Text className="text-body text-foreground">{addressLabel}</Text>
          <TextInput
            className={inputClassName}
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
        <Choice
          label={modeLabel}
          checked={passwordMode}
          disabled={pending}
          onPress={() => {
            setPasswordMode(!passwordMode);
            setSecret("");
            setFailure(undefined);
          }}
        />
        {passwordMode && (
          <View>
            <Text className="text-body text-foreground">{usernameLabel}</Text>
            <TextInput
              className={inputClassName}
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
    </Screen>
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
      <View
        className={
          checked
            ? "size-6 shrink-0 rounded-md border-2 border-primary bg-primary"
            : "size-6 shrink-0 rounded-md border-2 border-input"
        }
      />
      <Text className="shrink text-body text-foreground">{label}</Text>
    </Pressable>
  );
}
