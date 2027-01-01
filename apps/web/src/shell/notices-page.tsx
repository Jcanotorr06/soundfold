import type { Notice } from "@soundfold/core";
import * as Effect from "effect/Effect";
import { useState } from "react";

import { Button } from "#components/ui/button.tsx";

import { notices } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { Page } from "./page.tsx";

// Shows made-up notices in the real frame, at /notices/ in development. The journeys check it, and it
// isn't part of the app.

const texts = {
  name: "notices",
  replace: "replace",
  move: "move",
  skip: "skip",
  clear: "clear",
  crash: "crash",
};
const skipped = { type: "track-skipped", cause: "track", title: "halogen" } as const;

export function NoticesPage() {
  const run = useCommand();
  const [taken, setTaken] = useState("none");
  const [isCrashing, setCrashing] = useState(false);
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- Made up, to check what the record takes in.
  if (isCrashing) throw new TypeError("made-up crash at https://private.test/song");
  const take = (name: string) => Effect.sync(() => setTaken(name));
  const show = (notice: Notice) => void run(notices.show(notice));
  return (
    <Page name={texts.name}>
      <p data-testid="taken">{taken}</p>
      <div className="mt-4 flex flex-wrap gap-4">
        <Button onClick={() => show({ type: "queue-replaced", action: take("undone") })}>
          {texts.replace}
        </Button>
        <Button onClick={() => show({ type: "continued", device: "laptop", action: take("back") })}>
          {texts.move}
        </Button>
        <Button onClick={() => show(skipped)}>{texts.skip}</Button>
        <Button onClick={() => void run(notices.clear(skipped.cause))}>{texts.clear}</Button>
        <Button onClick={() => setCrashing(true)}>{texts.crash}</Button>
      </div>
      {/* Longer than the window, as most pages will be. */}
      <ul className="mt-section flex flex-col gap-4">
        {Array.from({ length: 40 }, (_, index) => (
          <li key={index}>
            <Button variant="secondary">{index + 1}</Button>
          </li>
        ))}
      </ul>
    </Page>
  );
}
