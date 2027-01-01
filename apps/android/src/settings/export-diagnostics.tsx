import { useLingui } from "@lingui/react/macro";
import { writeExport } from "@soundfold/core";
import * as Result from "effect/Result";
import { File, Paths } from "expo-file-system";
import { shareAsync } from "expo-sharing";
import { useState } from "react";
import { View } from "react-native";

import { Button } from "../components/button.tsx";
import { Text } from "../components/text.tsx";
import { diagnostics, notices } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { exportFacts } from "./export-facts.ts";

const LINES_IN_A_PART = 50;

/** An export can have thousands of lines, which a screen can't draw as one text. */
function inParts(text: string) {
  const lines = text.trimEnd().split("\n");
  return Array.from({ length: Math.ceil(lines.length / LINES_IN_A_PART) }, (_, index) => {
    const from = index * LINES_IN_A_PART;
    return { from, text: lines.slice(from, from + LINES_IN_A_PART).join("\n") };
  });
}
const PARTS_AT_A_TIME = 4;

/** Shows exactly what an export holds, and then shares it as a text file. */
export function ExportDiagnostics() {
  const { t } = useLingui();
  const run = useCommand();
  const [text, setText] = useState<string>();
  const [shown, setShown] = useState(PARTS_AT_A_TIME);
  const parts = text === undefined ? [] : inParts(text);
  const show = async () => {
    setShown(PARTS_AT_A_TIME);
    setText(Result.getOrUndefined(await run(writeExport(diagnostics, await exportFacts()))));
  };
  const share = async (written: string) => {
    try {
      // The app that gets it can still be reading, so it stays until the next one takes its place.
      const file = new File(Paths.cache, "soundfold-diagnostics.txt");
      file.create({ overwrite: true });
      await file.write(written);
      await shareAsync(file.uri, { mimeType: "text/plain" });
      void run(notices.clear("export-unshared"));
    } catch {
      void run(notices.show({ type: "export-unshared" }));
    }
  };
  return (
    <View className="gap-4">
      <Button
        look="secondary"
        text={t`Export diagnostics`}
        expanded={text !== undefined}
        onPress={() => void (text === undefined ? show() : setText(undefined))}
      />
      {text !== undefined && (
        <>
          <Text className="text-body text-muted-foreground">
            {t`This is all that the file holds. Addresses, names and titles are left out.`}
          </Text>
          {/* Before the contents, which can be long. */}
          <Button look="primary" text={t`Share file`} onPress={() => void share(text)} />
          <View className="gap-4 rounded-lg border border-border p-4">
            {parts.slice(0, shown).map((part) => (
              <Text selectable key={part.from} className="text-caption text-foreground">
                {part.text}
              </Text>
            ))}
            {parts.length > shown && (
              <Button
                look="secondary"
                text={t`Show more lines`}
                onPress={() => setShown(shown + PARTS_AT_A_TIME)}
              />
            )}
          </View>
        </>
      )}
    </View>
  );
}
