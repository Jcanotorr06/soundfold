import { type ListeningLine, shareOf } from "@soundfold/core";

import { Arches } from "./arches.tsx";
import { Swells } from "./swells.tsx";
import { Wave } from "./wave.tsx";

/** The progress line in the shape of its Medium, 24 pixels high. What was heard is thicker, in the main color. */
export function PlayedShape({
  medium,
  chapters,
  durationSeconds,
  positionSeconds,
  playing = false,
}: Pick<ListeningLine, "medium" | "chapters" | "durationSeconds" | "positionSeconds"> & {
  readonly playing?: boolean;
}) {
  const share = shareOf(positionSeconds, durationSeconds);
  const shape = (className: string) => {
    switch (medium) {
      case "music":
        return <Wave playing={playing} className={className} />;
      case "audiobook":
        return <Arches chapters={chapters} total={durationSeconds} className={className} />;
      case "podcast":
        return <Swells className={className} />;
    }
  };
  return (
    <div aria-hidden className="relative h-6" style={{ "--played": `${share * 100}%` }}>
      <div className="absolute inset-0 overflow-hidden text-input [clip-path:inset(0_0_0_var(--played))]">
        {shape("stroke-2")}
      </div>
      <div className="absolute inset-0 overflow-hidden text-primary [clip-path:inset(0_calc(100%-var(--played))_0_0)]">
        {shape("stroke-4")}
      </div>
    </div>
  );
}
