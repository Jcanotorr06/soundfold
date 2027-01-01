import { coversOf, type Medium, type Parked, parkedLine } from "@soundfold/core";
import { resumeText } from "@soundfold/text";
import type { ComponentProps } from "react";

import { LibraryCover } from "../library/library-cover.tsx";
import { useKeptFocus } from "../shell/page.tsx";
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
        className="flex size-11 items-center justify-center"
      >
        <span className="w-10">
          <LibraryCover coverId={coverId} library={coversOf(medium)} />
        </span>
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
}: Omit<ComponentProps<"button">, "type" | "ref" | "onClick"> & {
  readonly medium: Medium;
  readonly label: string;
}) {
  const run = useCommand();
  const core = useCore();
  const button = useKeptFocus<HTMLButtonElement>();
  return (
    <button
      {...props}
      ref={button}
      type="button"
      aria-label={label}
      className={`shrink-0 rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${className}`}
      onClick={() => {
        if (core) void run(core.commands.player.resume(medium));
      }}
    />
  );
}
