import "../styles.css";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";

import { Button } from "#components/ui/button.tsx";

import { useCommand } from "../use-command.ts";
import { browserChecks } from "./browser-checks.ts";

// Runs the checks of the browser's own storage, at /core-checks/ in development. The journeys press the
// button, and it isn't part of the app.

const texts = { name: "checks", run: "run", passed: "passed" };

const runChecks = Effect.forEach(Object.entries(browserChecks), ([name, check]) =>
  Effect.map(Effect.result(check(`checks-${crypto.randomUUID()}`)), (result) => ({
    name,
    outcome: Result.isSuccess(result) ? texts.passed : JSON.stringify(result.failure),
  })),
);

function ChecksPage() {
  const run = useCommand();
  const [results, setResults] = useState<Effect.Success<typeof runChecks>>([]);
  return (
    <main className="p-gutter">
      <h1 className="text-heading">{texts.name}</h1>
      <Button onClick={() => void run(runChecks).then((all) => setResults(Result.getOrThrow(all)))}>
        {texts.run}
      </Button>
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

createRoot(root).render(
  <StrictMode>
    <ChecksPage />
  </StrictMode>,
);
