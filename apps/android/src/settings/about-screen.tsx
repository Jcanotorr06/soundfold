import { Trans, useLingui } from "@lingui/react/macro";
import * as Schema from "effect/Schema";
import Constants from "expo-constants";
import { File } from "expo-file-system";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Text } from "../components/text.tsx";
import { Screen } from "../shell/screen.tsx";

const noticesFromJson = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({ name: Schema.String, licence: Schema.String, text: Schema.String }),
    ),
  ),
);
type Notices = ReturnType<typeof noticesFromJson>;

declare global {
  // Metro fills this from the modules in the bundle.
  var readSoundfoldLicences: () => Notices;
}

export function AboutScreen() {
  const { t } = useLingui();
  const version = Constants.expoConfig?.version;
  const [open, setOpen] = useState<string>();
  const [native, setNative] = useState<Notices>();
  const [showNative, setShowNative] = useState(false);
  const [[soundfold, ...notices]] = useState(globalThis.readSoundfoldLicences);
  const bundled = new Set(notices.map(({ name }) => name));

  function openAndroidLibraries() {
    if (!showNative && native === undefined) {
      try {
        setNative(noticesFromJson(new File("asset:///licences/android.json").textSync()));
      } catch {
        // The group shows the failure if the APK's list couldn't be read.
      }
    }
    setShowNative(!showNative);
  }

  return (
    <Screen heading={t`About`}>
      {version !== undefined && (
        <Text className="mt-4 text-title text-muted-foreground">
          <Trans>Version {version}</Trans>
        </Text>
      )}
      <View className="mt-section gap-3">
        <Text className="text-body text-foreground">
          <Trans>Soundfold is licensed under GPL-3.0-or-later.</Trans>
        </Text>
        <Text className="text-body text-foreground">
          <Trans>
            The App Store exception allows distribution through the Apple App Store if the other GPL
            terms are met. It excludes files borrowed under a copyleft licence.
          </Trans>
        </Text>
        <ButtonLink
          href="https://github.com/Jcanotorr06/soundfold"
          text={t`View source code`}
          look="secondary"
        />
        {soundfold !== undefined && (
          <Licence
            name={t`Soundfold licence and exception`}
            open={open === soundfold.name}
            onPress={() => setOpen(open === soundfold.name ? undefined : soundfold.name)}
          >
            {soundfold.text}
          </Licence>
        )}
      </View>
      <Text accessibilityRole="header" className="mt-section text-heading text-foreground">
        <Trans>Third-party licences</Trans>
      </Text>
      <Disclosure name={t`Android libraries`} open={showNative} onPress={openAndroidLibraries} />
      {showNative && (
        <View className="ms-4 border-s border-border ps-4">
          {native === undefined ? (
            <Text className="py-2 text-body text-muted-foreground">
              <Trans>Android library licences couldn't be read.</Trans>
            </Text>
          ) : (
            native
              .filter(({ name }) => !bundled.has(name))
              .map(({ name, licence, text }) => (
                <Licence
                  key={name}
                  name={name}
                  licence={licence}
                  open={open === name}
                  onPress={() => setOpen(open === name ? undefined : name)}
                >
                  {text}
                </Licence>
              ))
          )}
        </View>
      )}
      {notices.map(({ name, licence, text }) => (
        <Licence
          key={name}
          name={name}
          licence={licence}
          open={open === name}
          onPress={() => setOpen(open === name ? undefined : name)}
        >
          {text}
        </Licence>
      ))}
    </Screen>
  );
}

function Licence({
  name,
  licence,
  open,
  onPress,
  children,
}: {
  readonly name: string;
  readonly licence?: string;
  readonly open: boolean;
  readonly onPress: () => void;
  readonly children: string | undefined;
}) {
  return (
    <View className="border-b border-border">
      <Disclosure name={name} licence={licence} open={open} onPress={onPress} />
      {open && children !== undefined && children !== "" && (
        <Text selectable className="pb-4 text-body text-foreground">
          {children}
        </Text>
      )}
    </View>
  );
}

function Disclosure({
  name,
  licence,
  open,
  onPress,
}: {
  readonly name: string;
  readonly licence?: string | undefined;
  readonly open: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      className="min-h-12 justify-center py-2 active:opacity-80"
    >
      <Text className="text-body text-link">{name}</Text>
      {licence !== undefined && (
        <Text className="text-caption text-muted-foreground">{licence}</Text>
      )}
    </Pressable>
  );
}
