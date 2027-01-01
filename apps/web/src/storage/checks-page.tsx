import "../styles.css";
import { loadText } from "@soundfold/text";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";

import { Button } from "#components/ui/button.tsx";

import { checkWebPlayer } from "../player/player-checks.ts";
import { useCommand } from "../use-command.ts";
import { browserChecks } from "./browser-checks.ts";

// Runs the checks of the browser's own storage and player, at /core-checks/ in development. The journeys
// press the buttons, and it isn't part of the app. The player takes its sound from ?audio=<server>.

const texts = { name: "checks", run: "run", passed: "passed" };
const audio = new URLSearchParams(location.search).get("audio");

const playerChecks = (["flac", "wav"] as const).flatMap((type) => [
  { name: type, type, kind: "music" as const },
  { name: `${type}-book`, type, kind: "spoken" as const },
]);

const report = <Failure,>(name: string, check: Effect.Effect<void, Failure>) =>
  Effect.map(Effect.result(check), (result) => ({
    name,
    outcome: Result.isSuccess(result) ? texts.passed : JSON.stringify(result.failure),
  }));

const runChecks = Effect.forEach(Object.entries(browserChecks), ([name, check]) =>
  report(name, check(`checks-${crypto.randomUUID()}`)),
);

function ChecksPage() {
  const run = useCommand();
  const [results, setResults] = useState<Effect.Success<typeof runChecks>>([]);
  const show = (checks: typeof runChecks) =>
    void run(checks).then((all) => setResults(Result.getOrThrow(all)));
  return (
    <main className="p-gutter">
      <h1 className="text-heading">{texts.name}</h1>
      <Button onClick={() => show(runChecks)}>{texts.run}</Button>
      {audio !== null &&
        playerChecks.map(({ name, type, kind }) => (
          <Button
            key={name}
            onClick={() => show(Effect.all([report(name, checkWebPlayer(audio, type, kind))]))}
          >
            {name}
          </Button>
        ))}
      <ul>
        {results.map(({ name, outcome }) => (
          <li key={name}>{`${name}: ${outcome}`}</li>
        ))}
      </ul>
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("core-checks/index.html has no #root.");

// The player gives the browser's controls some words.
loadText();
createRoot(root).render(
  <StrictMode>
    <ChecksPage />
  </StrictMode>,
);
