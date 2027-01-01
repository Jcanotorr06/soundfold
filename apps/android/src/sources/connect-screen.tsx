import { useLingui } from "@lingui/react/macro";
import {
  lacksScheme,
  type RunningSourceConnection,
  type SourceDetails,
  type SourceFailure,
  type SourceKind,
} from "@soundfold/core";
import { sourceName, sourceRemoval, sourceSignInError } from "@soundfold/text";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  BackHandler,
  Pressable,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

import { CheckBox } from "../components/check-box.tsx";
import { Icon } from "../components/icon.tsx";
import { Segmented } from "../components/segmented.tsx";
import { Text } from "../components/text.tsx";
import { Screen } from "../shell/screen.tsx";
import { useCommand } from "../use-command.ts";
import { RemovalDialog } from "./removal-dialog.tsx";
import { SourceTile } from "./source-tile.tsx";
import { useSource } from "./use-source.ts";

const inputClassName =
  "mt-2 min-h-12 rounded-xl border border-input bg-background px-3 py-2 text-body text-foreground placeholder:text-muted-foreground";

type ConnectProps = {
  readonly kind: SourceKind;
  readonly connection: RunningSourceConnection;
  readonly remembered: SourceDetails | undefined;
  readonly onConnected: () => void;
};

/** Connects one Source, or signs in to it again. */
export function ConnectScreen({
  kind,
  connection,
  remembered,
  onConnected,
  back,
}: ConnectProps & {
  /** Goes to the choice of a Source. */
  readonly back: () => void;
}) {
  const { t } = useLingui();
  const { width } = useWindowDimensions();
  const [pending, setPending] = useState(false);
  const name = sourceName(kind);
  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!pending) back();
      return true;
    });
    return () => listener.remove();
  }, [pending, back]);
  return (
    <Screen>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t`Back to Sources`}
        accessibilityState={{ disabled: pending }}
        disabled={pending}
        onPress={back}
        className="-ms-3 min-h-12 flex-row items-center gap-2 self-start rounded-full px-3 active:bg-secondary disabled:opacity-50"
      >
        <Icon name="arrowLeft" color="--muted-foreground" />
        <Text className="text-body text-muted-foreground">{t`Sources`}</Text>
      </Pressable>
      <View className="mt-5">
        <SourceTile kind={kind} />
      </View>
      <Text
        accessibilityRole="header"
        // At large text, it stops growing before its longest word would break.
        maxFontSizeMultiplier={Math.max(1, (width * 0.11) / 32)}
        className="mt-4 text-heading text-foreground"
      >
        {remembered ? t`Sign in again to ${name}` : t`Connect ${name}`}
      </Text>
      <ConnectForm
        kind={kind}
        connection={connection}
        remembered={remembered}
        onConnected={onConnected}
        pending={pending}
        setPending={setPending}
      />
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
  const { state } = useSource(kind);
  const [address, setAddress] = useState(remembered?.address ?? "");
  const [username, setUsername] = useState(remembered?.username ?? "");
  const [usePassword, setUsePassword] = useState(false);
  const passwordMode = kind === "books-and-shows" || usePassword;
  const [secret, setSecret] = useState("");
  const [failure, setFailure] = useState<SourceFailure["reason"]>();
  const [confirmedAddress, setConfirmedAddress] = useState<string>();

  const addressLabel = t`Server address`;
  const usernameLabel = t`Username`;
  const secretLabel = passwordMode ? t`Password` : t`API key`;
  const authenticationLabel = t`Authentication`;
  const consentLabel = t`I confirm that ${address} is my local server and want to connect without HTTPS.`;
  const connectLabel = pending ? t`Connecting…` : t`Connect`;
  const wordsFor = (reason: SourceFailure["reason"]) =>
    sourceSignInError(reason, kind, { isHttpsAssumed: lacksScheme(address) });
  const message = failure && wordsFor(failure);
  const needsConsent = failure === "http-confirmation-required";
  const canConnect =
    Boolean(address.trim() && secret && (!passwordMode || username.trim())) &&
    !pending &&
    (!needsConsent || confirmedAddress === address);

  /** `replaces` is the account whose data the listener agreed to remove. */
  async function connect(replaces?: SourceDetails) {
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
        replaces,
      ),
    );
    if (Result.isFailure(result)) {
      const reason = result.failure.reason;
      setFailure(reason);
      setPending(false);
      // TalkBack reads a dialog by itself.
      if (reason !== "replacement-confirmation-required")
        AccessibilityInfo.announceForAccessibility(wordsFor(reason) ?? consentLabel);
    } else {
      setSecret("");
      onConnected();
    }
  }

  return (
    <View className="mt-8 gap-5">
      <View>
        <Text className="text-body text-foreground">{addressLabel}</Text>
        <TextInput
          className={`${inputClassName} font-sans`}
          testID="server-address"
          accessibilityLabel={addressLabel}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder={kind === "music" ? "https://music.example.com" : "https://books.example.com"}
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
        <View className="gap-2">
          <Text importantForAccessibility="no" className="text-body text-foreground">
            {authenticationLabel}
          </Text>
          <Segmented
            name={authenticationLabel}
            value={passwordMode ? "password" : "api-key"}
            options={[
              { value: "api-key", label: t`API key` },
              { value: "password", label: t`Password` },
            ]}
            disabled={pending}
            onChange={(chosen) => {
              setUsePassword(chosen === "password");
              setSecret("");
              setFailure(undefined);
            }}
          />
        </View>
      )}
      {passwordMode && (
        <View>
          <Text className="text-body text-foreground">{usernameLabel}</Text>
          <TextInput
            className={`${inputClassName} font-sans`}
            accessibilityLabel={usernameLabel}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={t`Your username`}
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
          placeholder={passwordMode ? t`Your password` : t`Paste your API key`}
          editable={!pending}
          value={secret}
          onChangeText={setSecret}
        />
        {!passwordMode && (
          <Text className="mt-2 text-caption text-muted-foreground">
            {t`Recommended. Create a key in Navidrome under Players & API keys.`}
          </Text>
        )}
      </View>
      {needsConsent && (
        <CheckBox
          label={consentLabel}
          checked={confirmedAddress === address}
          disabled={pending}
          onPress={() => setConfirmedAddress(confirmedAddress === address ? undefined : address)}
        />
      )}
      {message !== undefined && <Text className="text-body text-destructive">{message}</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={connectLabel}
        accessibilityState={{ disabled: !canConnect }}
        disabled={!canConnect}
        className={`min-h-12 items-center justify-center rounded-full px-6 py-2 active:opacity-80 disabled:opacity-50 ${canConnect || pending ? "bg-primary" : "bg-secondary"}`}
        onPress={() => void connect()}
      >
        <Text
          className={`text-lg ${canConnect || pending ? "text-primary-foreground" : "text-foreground"}`}
        >
          {connectLabel}
        </Text>
      </Pressable>
      {failure === "replacement-confirmation-required" && state && (
        <RemovalDialog
          words={sourceRemoval(kind, state, true)}
          confirm={() => void connect(remembered)}
          close={() => setFailure(undefined)}
        />
      )}
    </View>
  );
}
