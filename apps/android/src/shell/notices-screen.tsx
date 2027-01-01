import * as Effect from "effect/Effect";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Text } from "../components/text.tsx";
import { notices } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { Screen } from "./screen.tsx";

// Shows made-up notices in the real frame, at soundfold://notices in builds made with
// EXPO_PUBLIC_NOTICES=1. It isn't part of the app.

const texts = {
  name: "notices",
  replace: "replace",
  move: "move",
  skip: "skip",
  clear: "clear",
  crash: "crash",
};
const skipped = { type: "track-skipped", cause: "track", title: "halogen" } as const;

export function NoticesScreen() {
  const run = useCommand();
  const [taken, setTaken] = useState("none");
  const [isCrashing, setCrashing] = useState(false);
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- Made up, to check what the record takes in.
  if (isCrashing) throw new TypeError("made-up crash at https://private.test/song");
  const take = (name: string) => Effect.sync(() => setTaken(name));
  const buttons = [
    {
      name: texts.replace,
      command: notices.show({ type: "queue-replaced", action: take("undone") }),
    },
    {
      name: texts.move,
      command: notices.show({
        type: "continued",

        device: "laptop",
        action: take("back"),
      }),
    },
    { name: texts.skip, command: notices.show(skipped) },
    { name: texts.clear, command: notices.clear(skipped.cause) },
    { name: texts.crash, command: Effect.sync(() => setCrashing(true)) },
  ];
  return (
    <Screen heading={texts.name}>
      <Text className="text-title text-muted-foreground">{taken}</Text>
      <View className="mt-4 flex-row flex-wrap gap-4">
        {buttons.map(({ name, command }) => (
          <Pressable
            key={name}
            accessibilityRole="button"
            className="min-h-12 justify-center rounded-full bg-primary px-6"
            onPress={() => void run(command)}
          >
            <Text className="text-body text-primary-foreground">{name}</Text>
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}
