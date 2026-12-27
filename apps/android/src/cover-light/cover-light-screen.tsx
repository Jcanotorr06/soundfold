import { madeUpCover, madeUpCovers, pngAddress } from "@soundfold/design";
import { useState } from "react";
import { Image, Pressable, ScrollView, View } from "react-native";
import { useCSSVariable } from "uniwind";

import icon from "../../icons/foreground.png";
import { Text } from "../components/text.tsx";
import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { CoverLight, ScreenLight } from "./cover-light.tsx";
import { Cover } from "./cover.tsx";

// A screen lit by made-up covers, at soundfold://cover-light in builds made with
// EXPO_PUBLIC_COVER_LIGHT=1. It isn't part of the app.

function madeUp(): ReadonlyArray<readonly [name: string, address: string]> {
  const drawn = madeUpCovers.map((name) => [name, pngAddress(madeUpCover(name).png)] as const);
  // In a release build this is a picture inside the app, which can be shown but not read.
  return [["unreadable", Image.resolveAssetSource(icon)?.uri ?? ""], ...drawn];
}

const texts = { noCover: "none", playing: "drifting", dark: "dark", still: "still" };

export function CoverLightScreen() {
  const run = useCommand();
  const [covers] = useState(madeUp);
  const [name, setName] = useState<string>("busy");
  const [playing, setPlaying] = useState(true);
  const textColor = String(useCSSVariable("--foreground"));
  const cover = covers.find(([other]) => other === name)?.[1];
  return (
    <CoverLight
      cover={cover === undefined ? cover : { id: name, address: cover }}
      drifting={playing}
    >
      <View className="flex-1 bg-background">
        <ScreenLight />
        <ScrollView contentContainerClassName="gap-6 pt-safe-offset-6 pb-safe-offset-6">
          <View className="items-start gap-4 px-gutter">
            {cover !== undefined && <Cover source={cover} name="" className="h-72" />}
            <Text accessibilityRole="header" className="text-display text-foreground">
              {name}
            </Text>
            <Text className="text-title text-muted-foreground">{textColor}</Text>
            <View className="flex-row flex-wrap gap-4">
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: playing }}
                className="min-h-12 justify-center rounded-full bg-primary px-6"
                onPress={() => setPlaying(!playing)}
              >
                <Text className="text-body text-primary-foreground">{texts.playing}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                className="min-h-12 justify-center rounded-full bg-secondary px-6"
                onPress={() => setName(texts.noCover)}
              >
                <Text className="text-body text-foreground">{texts.noCover}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                className="min-h-12 justify-center rounded-full bg-secondary px-6"
                onPress={() => void run(settings.change({ theme: "dark" }))}
              >
                <Text className="text-body text-foreground">{texts.dark}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                className="min-h-12 justify-center rounded-full bg-secondary px-6"
                onPress={() => void run(settings.change({ reduceMotion: "always" }))}
              >
                <Text className="text-body text-foreground">{texts.still}</Text>
              </Pressable>
            </View>
          </View>
          <ScrollView horizontal contentContainerClassName="gap-covers px-gutter">
            {covers.map(([other, source]) => (
              <Pressable
                key={other}
                accessibilityRole="button"
                accessibilityLabel={other}
                accessibilityState={{ selected: other === name }}
                onPress={() => setName(other)}
              >
                <Cover source={source} name="" className="h-40" />
              </Pressable>
            ))}
          </ScrollView>
        </ScrollView>
      </View>
    </CoverLight>
  );
}
