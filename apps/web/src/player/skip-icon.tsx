import { iconPaths, iconViewBox } from "@soundfold/design";

/** An arrow around the number of seconds that it skips. Its button says so in words. */
export function SkipIcon({
  name,
  seconds,
}: {
  readonly name: "arrowCounterClockwise" | "arrowClockwise";
  readonly seconds: number;
}) {
  return (
    <svg viewBox={iconViewBox} fill="currentColor" aria-hidden className="size-8">
      <path d={iconPaths[name]} />
      <text x={128} y={158} textAnchor="middle" fontSize={84} fontWeight="bold">
        {seconds}
      </text>
    </svg>
  );
}
