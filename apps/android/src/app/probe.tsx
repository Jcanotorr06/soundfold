import * as Effect from "effect/Effect";
import { requireNativeModule } from "expo";
import { useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { AppRegistry, ScrollView, Text, View } from "react-native";

import { plurals } from "../probe/facts.ts";
import { program } from "../probe/program.ts";
import { facts, startUp } from "../start-up.ts";

AppRegistry.registerHeadlessTask("LockProbe", () => () => new Promise(() => {}));
let started = false;

function Sides() {
  return (
    <View className="bg-muted-foreground w-72 my-2">
      <View className="ms-16 h-6 bg-primary" />
      <View className="me-16 h-6 bg-background" />
      <View className="ps-16">
        <View className="h-6 bg-primary" />
      </View>
      <View className="pe-16">
        <View className="h-6 bg-background" />
      </View>
      <View className="h-6">
        <View className="absolute start-0 w-16 h-6 bg-primary" />
        <View className="absolute end-0 w-8 h-6 bg-primary" />
      </View>
      <View className="h-10 border-s-8 border-primary rounded-e-3xl bg-background" />
      <Text className="text-start text-background">text-start</Text>
      <Text className="text-end text-background">text-end</Text>
    </View>
  );
}

export default function Probe() {
  const { keep, host, mode } = useLocalSearchParams<{
    keep?: string;
    host?: string;
    mode?: string;
  }>();
  useEffect(() => {
    if (started || mode === undefined) return;
    started = true;
    if (keep === "1") requireNativeModule("LockProbe").keepAlive();
    Effect.runFork(program(mode, host ?? "127.0.0.1"));
  }, [keep, host, mode]);
  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="px-6 pt-safe-offset-4">
      <Text className="text-foreground">{plurals().join(" | ")}</Text>
      <Text className="text-foreground">{JSON.stringify(startUp)}</Text>
      <Text className="text-foreground">
        Lacks:{" "}
        {Object.entries(facts)
          .filter(([, has]) => !has)
          .map(([name]) => name)
          .join(", ")}
      </Text>
      <Sides />
      <View style={{ direction: "rtl" }}>
        <Sides />
      </View>
    </ScrollView>
  );
}
