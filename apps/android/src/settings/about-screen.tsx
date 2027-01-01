import { Trans, useLingui } from "@lingui/react/macro";
import * as Schema from "effect/Schema";
import Constants from "expo-constants";
import { File } from "expo-file-system";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Text } from "../components/text.tsx";
import { Wordmark } from "../components/wordmark.tsx";
import { notices as appNotices } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { SettingsFrame } from "./settings-parts.tsx";

const noticesFromJson = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        licence: Schema.String,
        text: Schema.String,
        links: Schema.optional(Schema.Array(Schema.String)),
      }),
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
  const run = useCommand();
  const version = Constants.expoConfig?.version;
  const [open, setOpen] = useState<string>();
  const [native, setNative] = useState<Notices>();
  const [showNative, setShowNative] = useState(false);
  const [[soundfold, ...notices]] = useState(globalThis.readSoundfoldLicences);
  const bundled = new Set(notices.map(({ name }) => name));
  const licenceRow = ({ name, licence, text, links }: Notices[number]) => (
    <Licence
      key={name}
      name={name}
      licence={licence}
      links={links}
      open={open === name}
      onPress={() => setOpen(open === name ? undefined : name)}
    >
      {text}
    </Licence>
  );

  function openAndroidLibraries() {
    if (!showNative && native === undefined) {
      try {
        setNative(noticesFromJson(new File("asset:///licences/android.json").textSync()));
        void run(appNotices.clear("licences-unreadable"));
      } catch {
        void run(appNotices.show({ type: "licences-unreadable" }));
        return;
      }
    }
    setShowNative(!showNative);
  }

  return (
    <SettingsFrame name={t`About`}>
      <View className="mt-section">
        <Wordmark />
      </View>
      {version !== undefined && (
        <Text className="mt-1 text-body text-muted-foreground">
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
      {showNative && native !== undefined && (
        <View className="ms-4 border-s border-border ps-4">
          {native.filter(({ name }) => !bundled.has(name)).map(licenceRow)}
        </View>
      )}
      {notices.map(licenceRow)}
    </SettingsFrame>
  );
}

function Licence({
  name,
  licence,
  links,
  open,
  onPress,
  children,
}: {
  readonly name: string;
  readonly licence?: string;
  readonly links?: readonly string[] | undefined;
  readonly open: boolean;
  readonly onPress: () => void;
  readonly children: string | undefined;
}) {
  const { t } = useLingui();
  return (
    <View className="border-b border-border">
      <Disclosure name={name} licence={licence} open={open} onPress={onPress} />
      {open && children !== undefined && children !== "" && (
        <Text selectable className="pb-4 text-body text-foreground">
          {children}
        </Text>
      )}
      {open &&
        links?.map((href, index) => (
          <View className="mb-2" key={href}>
            <ButtonLink
              href={href}
              text={links.length === 1 ? t`Read licence` : t`Read licence ${index + 1}`}
              look="secondary"
            />
          </View>
        ))}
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
