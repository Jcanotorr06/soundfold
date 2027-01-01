import { useLocalSearchParams } from "expo-router";
import { useEffect, useEffectEvent, useState } from "react";
import { View } from "react-native";

import { Text } from "../components/text.tsx";
import { useCommand } from "../use-command.ts";
import type { DownloadsRequest } from "./downloads-development.ts";

/** Starts what the link asks for, each time that it has another "run". */
export function DownloadsDevelopmentScreen() {
  const run = useCommand();
  const params = useLocalSearchParams<DownloadsRequest>();
  const [lines, setLines] = useState("");
  const start = useEffectEvent(async () => {
    // Not at the top, so that an ordinary build doesn't start it.
    const { startDevelopmentDownloads } = await import("./downloads-development.ts");
    void run(startDevelopmentDownloads(params));
  });
  useEffect(() => {
    if (params.run !== undefined) void start();
  }, [params.run]);
  useEffect(() => {
    const timer = setInterval(() => {
      void import("./downloads-development.ts").then(({ developmentDownloads }) =>
        setLines(developmentDownloads()),
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <View className="flex-1 bg-background px-gutter pt-safe-offset-16">
      <Text className="text-foreground">{lines}</Text>
    </View>
  );
}
