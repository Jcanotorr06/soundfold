import { useLingui } from "@lingui/react/macro";
import type { Settings } from "@soundfold/core";
import { basePalette, type Theme } from "@soundfold/design";
import { themeText } from "@soundfold/text";
import { Pressable, View } from "react-native";
import Svg, { ClipPath, Defs, G, Path, Rect } from "react-native-svg";

import { Text } from "../components/text.tsx";
import { Choice, GroupHeading, SettingsFrame, useHasRoomForIcons } from "./settings-parts.tsx";
import { useChange } from "./use-change.ts";
import { useSetting } from "./use-setting.ts";

const themes: ReadonlyArray<Settings["theme"]> = ["device", "light", "dark"];

export function AppearanceScreen() {
  const { t } = useLingui();
  const change = useChange();
  const theme = useSetting((state) => state.theme);
  const reduceMotion = useSetting((state) => state.reduceMotion);
  const isSideBySide = useHasRoomForIcons();
  return (
    <SettingsFrame name={t`Appearance`}>
      <View className="mt-section gap-2">
        <GroupHeading text={t`Theme`} />
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t`Theme`}
          className={`gap-2 ${isSideBySide ? "flex-row" : ""}`}
        >
          {themes.map((one) => {
            const checked = one === theme;
            return (
              <Pressable
                key={one}
                accessibilityRole="radio"
                accessibilityLabel={themeText(one)}
                accessibilityState={{ checked }}
                onPress={() => change({ theme: one })}
                // The thicker border of the chosen one takes its room from the padding.
                className={`items-center rounded-2xl bg-card active:bg-secondary ${isSideBySide ? "grow basis-0 gap-2.5" : "flex-row gap-4 px-2"} ${checked ? "border-2 border-primary p-[11px]" : "border border-border p-3"}`}
              >
                <ThemePreview theme={one} />
                <Text className={`text-caption text-foreground ${checked ? "font-bold" : ""}`}>
                  {themeText(one)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <Choice
        name={t`Reduce motion`}
        value={reduceMotion}
        options={[
          { value: "device", label: t`Follow the device` },
          { value: "always", label: t`Always on` },
        ]}
        onChange={(value) => change({ reduceMotion: value })}
      />
    </SettingsFrame>
  );
}

/** A tiny screen in the colors of a theme, or in both when the device chooses. */
function ThemePreview({ theme }: { readonly theme: Settings["theme"] }) {
  return (
    <View className="overflow-hidden rounded-lg border border-input">
      <Svg viewBox="0 0 66 76" width={66} height={76}>
        <Defs>
          <ClipPath id="half">
            <Path d="m66,0v76h-66z" />
          </ClipPath>
        </Defs>
        {theme !== "dark" && <PreviewScreen theme="light" />}
        {theme === "dark" && <PreviewScreen theme="dark" />}
        {theme === "device" && (
          <G clipPath="url(#half)">
            <PreviewScreen theme="dark" />
          </G>
        )}
      </Svg>
    </View>
  );
}

function PreviewScreen({ theme }: { readonly theme: Theme }) {
  const { background, mutedForeground, primary } = basePalette[theme];
  return (
    <>
      <Rect width="66" height="76" fill={background} />
      <Rect x="9" y="13" width="35" height="9" rx="4.5" fill={mutedForeground} />
      <Rect x="9" y="29" width="48" height="6" rx="3" fill={mutedForeground} />
      <Rect x="9" y="42" width="22" height="6" rx="3" fill={primary} />
    </>
  );
}
