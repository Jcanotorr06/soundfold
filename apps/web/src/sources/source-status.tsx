import type { SourceStatus } from "@soundfold/core";
import { sourceStatus } from "@soundfold/text";

const toneClassNames = {
  good: "text-primary",
  quiet: "text-muted-foreground",
  bad: "text-destructive",
  none: "text-muted-foreground",
};

/** How a server is doing, in words. The dot only repeats it. */
export function SourceStatusLine({
  state,
  saysWaiting = false,
}: {
  readonly state: SourceStatus;
  readonly saysWaiting?: boolean;
}) {
  const { words, tone, waiting } = sourceStatus(state);
  return (
    <span className={`flex items-baseline gap-2 ${toneClassNames[tone]}`}>
      {tone !== "none" && (
        <span aria-hidden className="size-2 shrink-0 -translate-y-px rounded-full bg-current" />
      )}
      <span>{saysWaiting && waiting !== undefined ? `${words} · ${waiting}` : words}</span>
    </span>
  );
}
