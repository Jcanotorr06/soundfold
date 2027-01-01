import { coversOf, type Medium, type Parked, parkedLine } from "@soundfold/core";
import { resumeText } from "@soundfold/text";
import { Pressable, type PressableProps, View } from "react-native";

import { LibraryCover } from "../library/library-cover.tsx";
import { useCommand } from "../use-command.ts";
import { useCore, useListening } from "./use-player.ts";

const nothing: ReadonlyArray<Parked> = [];

export const useParked = () => useListening(({ parked }) => parked) ?? nothing;

/** A small cover for each Parked Medium, which resumes it. */
export function ParkedCovers() {
  return useParked().map((parked, place) => {
    const { medium, title, coverId } = parkedLine(parked);
    return (
      <ResumeButton
        // oxlint-disable-next-line react/no-array-index-key -- What was current takes this place, and focus stays.
        key={place}
        medium={medium}
        label={resumeText(title)}
        className="size-12 items-center justify-center"
      >
        <View className="w-10">
          <LibraryCover coverId={coverId} library={coversOf(medium)} />
        </View>
      </ResumeButton>
    );
  });
}

/** Goes on with a Parked Medium or an offer. What it shows is up to its parent. */
export function ResumeButton({
  medium,
  label,
  className = "",
  ...props
}: Omit<PressableProps, "accessibilityRole" | "accessibilityLabel" | "onPress"> & {
  readonly medium: Medium;
  readonly label: string;
}) {
  const run = useCommand();
  const core = useCore();
  return (
    <Pressable
      {...props}
      accessibilityRole="button"
      accessibilityLabel={label}
      className={`active:opacity-80 ${className}`}
      onPress={() => {
        if (core) void run(core.commands.player.resume(medium));
      }}
    />
  );
}
