import { useLingui } from "@lingui/react/macro";
import type { IconName } from "@soundfold/design";
import { type Href, useRouter } from "expo-router";
import { Children, type ReactNode, useEffect } from "react";
import { AccessibilityInfo, Pressable, useWindowDimensions, View } from "react-native";

import { CappedHeading } from "../components/capped-heading.tsx";
import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";
import { Screen } from "../shell/screen.tsx";
import { useSetting } from "./use-setting.ts";

/** At large text, the words need the room of an icon beside them. */
export const useHasRoomForIcons = () => useWindowDimensions().fontScale < 1.5;

/** Settings, or one of the screens that open from it. */
export function SettingsFrame({
  name,
  children,
}: {
  /** Left out where the screen has a heading of its own. */
  readonly name?: string;
  readonly children: ReactNode;
}) {
  const { t } = useLingui();
  const router = useRouter();
  const saved = useSetting((state) => state.saved);
  return (
    <Screen>
      <View className="-ms-3 flex-row flex-wrap items-center gap-x-1 gap-y-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Back`}
          className="size-12 items-center justify-center rounded-full active:bg-secondary"
          // A link from outside the app can open this screen first.
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        >
          <Icon name="arrowLeft" />
        </Pressable>
        {name !== undefined && <CappedHeading>{name}</CappedHeading>}
      </View>
      {children}
      {!saved && <NotSaved />}
    </Screen>
  );
}

function NotSaved() {
  const { t } = useLingui();
  const message = t`Your settings couldn't be saved. They last until you close Soundfold.`;
  // TalkBack stays silent when a live region appears together with its text, so this says it instead.
  useEffect(() => AccessibilityInfo.announceForAccessibility(message), [message]);
  return <Text className="mt-section text-body text-muted-foreground">{message}</Text>;
}

/** The small heading over some settings. */
export const GroupHeading = ({ text }: { readonly text: string }) => (
  <Text accessibilityRole="header" className="text-caption text-muted-foreground">
    {text}
  </Text>
);

/** One below the other, with a line between them. */
export const Ruled = ({ children }: { readonly children: ReactNode }) =>
  Children.toArray(children).map((child, index) => (
    // oxlint-disable-next-line react/no-array-index-key -- They never change places.
    <View key={index} className={index > 0 ? "border-t border-border" : ""}>
      {child}
    </View>
  ));

/** Some settings under a small heading. The ones that matter most can be raised off the screen. */
export function Group({
  name,
  isRaised = false,
  children,
}: {
  readonly name: string;
  readonly isRaised?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <View className="mt-section gap-2">
      <GroupHeading text={name} />
      <View className={isRaised ? "overflow-hidden rounded-2xl border border-border bg-card" : ""}>
        <Ruled>{children}</Ruled>
      </View>
    </View>
  );
}

/** Opens a screen of Settings. It says what is set there. */
export function LinkRow({
  to,
  start,
  name,
  value,
  spokenValue = typeof value === "string" ? value : undefined,
  isRaised = false,
}: {
  readonly to: Href;
  /** What comes before the name: an icon, or what stands for a server. */
  readonly start: IconName | { readonly element: ReactNode };
  readonly name: string;
  readonly value?: ReactNode;
  /** What TalkBack says instead of an abbreviated value, or of one that isn't only words. */
  readonly spokenValue?: string | undefined;
  readonly isRaised?: boolean;
}) {
  const { t } = useLingui();
  const router = useRouter();
  const hasRoom = useHasRoomForIcons();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spokenValue === undefined ? name : t`${name}, ${spokenValue}`}
      onPress={() => router.push(to)}
      className={`min-h-16 flex-row items-center gap-4 ${isRaised ? `${hasRoom ? "px-4" : "px-2"} py-3.5 active:bg-secondary` : "py-2.5 active:opacity-80"}`}
    >
      {hasRoom &&
        (typeof start === "string" ? (
          <Icon name={start} color="--muted-foreground" />
        ) : (
          start.element
        ))}
      <View className="shrink grow">
        <Text className="text-body text-foreground">{name}</Text>
        {typeof value === "string" ? (
          <Text className="text-caption text-muted-foreground">{value}</Text>
        ) : (
          value
        )}
      </View>
      {hasRoom && <Icon name="caretRight" color="--muted-foreground" size={20} />}
    </Pressable>
  );
}

/** A setting that is on or off. */
export function SwitchRow({
  icon,
  name,
  about,
  hint = about,
  checked,
  onChange,
}: {
  readonly icon?: IconName;
  readonly name: string;
  readonly about: string;
  /** What TalkBack says instead, where that has abbreviations. */
  readonly hint?: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}) {
  const hasRoom = useHasRoomForIcons();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={name}
      accessibilityHint={hint}
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      className="min-h-16 flex-row items-center gap-4 py-2.5 active:opacity-80"
    >
      {icon !== undefined && hasRoom && <Icon name={icon} color="--muted-foreground" />}
      <View className="shrink grow">
        <Text className="text-body text-foreground">{name}</Text>
        <Text className="text-caption text-muted-foreground">{about}</Text>
      </View>
      <View
        className={`h-8 w-13 shrink-0 justify-center rounded-full border-2 px-1 ${checked ? "items-end border-primary bg-primary" : "items-start border-input bg-background"}`}
      >
        <View
          className={`size-4.5 rounded-full ${checked ? "bg-primary-foreground" : "bg-input"}`}
        />
      </View>
    </Pressable>
  );
}

/** A setting on one line. Its button says the name too, so TalkBack skips this one. */
export function SettingRow({
  name,
  intro,
  children,
}: {
  readonly name: string;
  readonly intro?: string;
  readonly children: ReactNode;
}) {
  return (
    <View className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4">
      <View className="min-w-40 shrink grow basis-0">
        <Text importantForAccessibility="no" className="text-body text-foreground">
          {name}
        </Text>
        {intro !== undefined && <Text className="text-caption text-muted-foreground">{intro}</Text>}
      </View>
      {children}
    </View>
  );
}

/** One setting, with every value it can have. */
export function Choice<Value extends string>({
  name,
  intro,
  value,
  options,
  onChange,
}: {
  readonly name: string;
  readonly intro?: string;
  readonly value: Value;
  readonly options: ReadonlyArray<{ readonly value: Value; readonly label: string }>;
  readonly onChange: (value: Value) => void;
}) {
  return (
    <View className="mt-section gap-2">
      <GroupHeading text={name} />
      {intro !== undefined && <Text className="text-body text-foreground">{intro}</Text>}
      <View accessibilityRole="radiogroup" accessibilityLabel={name}>
        <Ruled>
          {options.map((option) => {
            const checked = option.value === value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityLabel={option.label}
                accessibilityState={{ checked }}
                className="min-h-14 flex-row items-center justify-between gap-4 py-2 active:opacity-80"
                onPress={() => onChange(option.value)}
              >
                <Text className="shrink text-body text-foreground">{option.label}</Text>
                <View
                  className={`size-6 items-center justify-center rounded-full border-2 ${checked ? "border-primary" : "border-input"}`}
                >
                  {checked && <View className="size-3 rounded-full bg-primary" />}
                </View>
              </Pressable>
            );
          })}
        </Ruled>
      </View>
    </View>
  );
}
