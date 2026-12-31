import { Dialog } from "@base-ui/react/dialog";
import { useLingui } from "@lingui/react/macro";
import {
  sleepMinutesAllowed,
  sleepSecondsLeft,
  sleepTimerEnd,
  sleepTimerMinutes,
  type SleepTimerChoice,
} from "@soundfold/core";
import { backdrop } from "@soundfold/design";
import { clockText, sleepEndText, sleepMinutesText, sleepRemainingText } from "@soundfold/text";
import * as Result from "effect/Result";
import { useId, useState } from "react";

import { Button } from "#components/ui/button.tsx";
import { useCommand } from "../use-command.ts";
import { useCore, useListening } from "./use-player.ts";

export function SleepTimerButton() {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const [failed, setFailed] = useState(false);
  const description = useId();
  const customError = useId();
  const end = useListening(({ book, player }) => sleepTimerEnd(book, player));
  const left = useListening(sleepSecondsLeft);
  if (!core) return null;

  const choose = async (choice: SleepTimerChoice) => {
    const result = await run(core.commands.player.setSleepTimer(choice));
    if (Result.isSuccess(result)) setOpen(false);
    else setFailed(true);
  };
  const name = t`Sleep timer`;
  const minutes = Number(custom);
  const invalid = custom !== "" && !sleepMinutesAllowed(minutes);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(shown) => {
        setOpen(shown);
        if (shown) {
          setCustom("");
          setFailed(false);
        }
      }}
    >
      <Dialog.Trigger
        render={<Button variant={left === undefined ? "ghost" : "secondary"} />}
        aria-label={name}
        aria-describedby={left === undefined ? undefined : description}
      >
        {name}
        {left !== undefined && (
          <>
            <span aria-hidden className="tabular-nums">
              {clockText(left)}
            </span>
            <span id={description} className="sr-only">
              {sleepRemainingText(left)}
            </span>
          </>
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop
          className="fixed inset-0 z-50 bg-(--sleep-backdrop)"
          style={{ "--sleep-backdrop": backdrop }}
        />
        <Dialog.Popup className="fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border bg-card p-6 text-card-foreground shadow-lg">
          <Dialog.Title className="text-title">{name}</Dialog.Title>
          <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
            {sleepTimerMinutes.map((preset) => (
              <Button
                key={preset}
                variant="secondary"
                className="min-h-11"
                onClick={() => void choose(preset)}
              >
                {sleepMinutesText(preset)}
              </Button>
            ))}
            {end && (
              <Button
                variant="secondary"
                className="col-span-full min-h-11"
                onClick={() => void choose(end)}
              >
                {sleepEndText(end)}
              </Button>
            )}
          </div>
          <form
            className="mt-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (sleepMinutesAllowed(minutes)) void choose(minutes);
            }}
          >
            <label className="block text-body">
              {t`Custom time in minutes`}
              <input
                type="number"
                value={custom}
                required
                min={1}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? customError : undefined}
                onChange={(event) => setCustom(event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              />
            </label>
            {invalid && (
              <p id={customError} className="mt-2 text-body text-destructive">
                {t`Enter a positive whole number of minutes.`}
              </p>
            )}
            {failed && (
              <p role="alert" className="mt-2 text-body text-destructive">
                {t`The sleep timer could not be changed.`}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-between gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => void choose("off")}
              >{t`Off`}</Button>
              <Button type="submit" disabled={!sleepMinutesAllowed(minutes)}>{t`Set timer`}</Button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
