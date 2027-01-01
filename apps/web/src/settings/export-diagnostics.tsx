import { Trans, useLingui } from "@lingui/react/macro";
import { writeExport } from "@soundfold/core";
import * as Result from "effect/Result";
import { useId, useState } from "react";

import { Button } from "#components/ui/button.tsx";

import { diagnostics } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { exportFacts } from "./export-facts.ts";

/** Long enough for the browser to have read it, however long the listener takes to choose a folder. */
const KEPT_FOR_SAVING_MILLIS = 60_000;

function saveFile(text: string) {
  const address = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = address;
  link.download = `soundfold-diagnostics-${new Date().toISOString().slice(0, 10)}.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), KEPT_FOR_SAVING_MILLIS);
}

/** Shows exactly what an export holds, and then lets it leave the browser. */
export function ExportDiagnostics() {
  const { t } = useLingui();
  const run = useCommand();
  const contents = useId();
  const [text, setText] = useState<string>();
  const [copied, setCopied] = useState<"done" | "failed">();
  const show = async () => {
    setCopied(undefined);
    const written = await run(writeExport(diagnostics, exportFacts()));
    setText(Result.getOrUndefined(written));
  };
  const copy = async (shown: string) => {
    setCopied(undefined);
    try {
      // Browsers leave it out where the app has no secure address.
      await navigator.clipboard.writeText(shown);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  };
  return (
    <div>
      <Button
        variant="secondary"
        aria-expanded={text !== undefined}
        aria-controls={contents}
        onClick={() => void (text === undefined ? show() : setText(undefined))}
      >
        <Trans>Export diagnostics</Trans>
      </Button>
      <div id={contents} hidden={text === undefined}>
        {text !== undefined && (
          <>
            <p className="mt-4 text-body text-muted-foreground">
              <Trans>
                This is all that the file holds. Addresses, names and titles are left out.
              </Trans>
            </p>
            {/* It scrolls by itself, so a keyboard has to reach it. */}
            <section
              aria-label={t`What the file holds`}
              // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- As above.
              tabIndex={0}
              className="mt-4 max-h-96 overflow-y-auto rounded-lg border border-border p-4 text-caption focus-visible:outline-2 focus-visible:outline-ring"
            >
              <pre className="font-sans whitespace-pre-wrap">{text}</pre>
            </section>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <Button onClick={() => saveFile(text)}>
                <Trans>Save file</Trans>
              </Button>
              <Button variant="secondary" onClick={() => void copy(text)}>
                <Trans>Copy text</Trans>
              </Button>
            </div>
          </>
        )}
        {/* Always there, because a screen reader announces only what changes inside it. */}
        <output className="mt-4 block text-body text-muted-foreground">
          {copied === "done" && <Trans>Copied</Trans>}
          {copied === "failed" && (
            <Trans>The browser didn't allow copying. Save the file instead.</Trans>
          )}
        </output>
      </div>
    </div>
  );
}
