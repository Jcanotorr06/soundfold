import { Trans, useLingui } from "@lingui/react/macro";
import { clockText, spokenPosition } from "@soundfold/text";
import { type KeyboardEvent, useEffect, useEffectEvent, useId, useRef, useState } from "react";

import { useCommand } from "../use-command.ts";
import { Arches } from "./arches.tsx";
import { Swells } from "./swells.tsx";
import { useCore, useListening } from "./use-player.ts";
import { Wave } from "./wave.tsx";

const ARROW_SECONDS = 5;
const arrows: Readonly<Record<string, number>> = {
  ArrowRight: ARROW_SECONDS,
  ArrowUp: ARROW_SECONDS,
  ArrowLeft: -ARROW_SECONDS,
  ArrowDown: -ARROW_SECONDS,
};

/** Where the Track, the Book or the Episode is, as a line in its shape. It is a slider to seek with. */
export function ProgressLine() {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const item = useListening(({ player }) => player.item);
  const book = useListening((state) => state.book);
  const isEpisode = useListening(({ episode }) => episode !== undefined);
  const isLimited = useListening(({ player }) => player.seekingLimited) ?? false;
  const limits = useId();
  const total = item?.durationSeconds ?? 0;
  const position = useListening(({ player }) => player.positionSeconds) ?? 0;
  const isMoving = useListening(({ player }) => player.status === "playing") ?? false;
  /** Where the listener is taking it, until the player is there. */
  const [target, setTarget] = useState<number>();
  /**
   * Holds still while the slider has focus, until a seek or another Track. A screen reader would
   * otherwise read every second of the progress over the music.
   */
  const [said, setSaid] = useState<{ readonly text: string; readonly item: typeof item }>();
  const slider = useRef<HTMLInputElement>(null);

  const shown = Math.min(target ?? position, total);
  const say = (seconds: number) => setSaid({ text: spokenPosition(seconds, total), item });
  function preview(seconds: number) {
    setTarget(seconds);
    say(seconds);
  }
  function seek(seconds: number) {
    if (!core) return;
    preview(seconds);
    void run(core.commands.player.seek(seconds)).then(() =>
      setTarget((latest) => (latest === seconds ? undefined : latest)),
    );
  }

  // React calls the input event "change". The browser's own change event comes when it is let go.
  const onLetGo = useEffectEvent(() => {
    if (slider.current) seek(slider.current.valueAsNumber);
  });
  useEffect(() => {
    const element = slider.current;
    element?.addEventListener("change", onLetGo);
    return () => element?.removeEventListener("change", onLetGo);
  }, []);

  function onKeyDown(event: KeyboardEvent) {
    const step = arrows[event.key];
    if (step === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    // One second at a time, as the browser would do it, takes too long.
    event.preventDefault();
    seek(Math.min(total, Math.max(0, shown + step)));
  }

  const timeClassName = "min-w-[5ch] text-caption text-muted-foreground tabular-nums";
  const shape = (className: string) =>
    book ? (
      <Arches chapters={book.chapters} total={total} className={className} />
    ) : isEpisode ? (
      <Swells className={className} />
    ) : (
      <Wave playing={isMoving} className={className} />
    );
  const line = (
    <div className="flex items-center gap-3">
      {/* The slider says both. */}
      <span aria-hidden className={`text-end ${timeClassName}`}>
        {clockText(shown)}
      </span>
      <div
        // As far in as the middle of the slider's thumb is at each end.
        className="relative mx-2 h-6 min-w-0 grow"
        style={{ "--played": `${total > 0 ? (shown / total) * 100 : 0}%` }}
      >
        <div className="absolute inset-0 overflow-hidden text-input [clip-path:inset(0_0_0_var(--played))]">
          {shape("stroke-2")}
        </div>
        <div className="absolute inset-0 overflow-hidden text-primary [clip-path:inset(0_calc(100%-var(--played))_0_0)]">
          {shape("stroke-4")}
        </div>
        <input
          ref={slider}
          type="range"
          min={0}
          max={total}
          step={1}
          value={Math.round(shown)}
          aria-label={t`Position`}
          aria-describedby={isLimited ? limits : undefined}
          aria-valuetext={said && said.item === item ? said.text : spokenPosition(shown, total)}
          onChange={({ target: { valueAsNumber } }) => preview(valueAsNumber)}
          onKeyDown={onKeyDown}
          onFocus={() => say(shown)}
          onBlur={() => setSaid(undefined)}
          className="peer absolute inset-y-0 -start-2 m-0 w-[calc(100%+1rem)] cursor-pointer appearance-none opacity-0 [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:border-0 [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none"
        />
        {/* The Place. */}
        <div className="pointer-events-none absolute inset-y-0.5 start-(--played) w-1 -translate-x-1/2 rounded-full bg-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring" />
      </div>
      <span aria-hidden className={timeClassName}>
        {clockText(total)}
      </span>
    </div>
  );
  return (
    <>
      {line}
      {isLimited && (
        <p id={limits} className="mt-1 text-center text-caption text-muted-foreground">
          <Trans>Jumps are limited here, and may not land exactly.</Trans>
        </p>
      )}
    </>
  );
}
