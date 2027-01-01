import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useLingui } from "@lingui/react/macro";
import type { sourceRemoval } from "@soundfold/text";
import { type RefObject, useRef } from "react";

import { DialogCard } from "#components/dialog-card.tsx";
import { Button } from "#components/ui/button.tsx";

/** How far it got, for one that isn't over once the listener has agreed. */
export type Removal = "asking" | "removing" | "failed";

/** Asks before a Source's data is removed from this device. */
export function RemovalDialog({
  words,
  progress = "asking",
  confirm,
  close,
  focusAfter,
}: {
  readonly words: ReturnType<typeof sourceRemoval>;
  readonly progress?: Removal;
  readonly confirm: () => void;
  readonly close: () => void;
  /** What takes focus, because the button that opened this can be gone by then. */
  readonly focusAfter: RefObject<HTMLElement | null>;
}) {
  const { t } = useLingui();
  const pending = progress === "removing";
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
    >
      <DialogCard initialFocus={cancel} finalFocus={focusAfter}>
        <AlertDialog.Title className="text-title wrap-anywhere">{words.title}</AlertDialog.Title>
        <AlertDialog.Description render={<div />} className="mt-4 grid gap-2 text-body">
          <p>{words.removes}</p>
          {words.unsent.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </AlertDialog.Description>
        <div role="alert" className="mt-2 text-body text-destructive">
          {progress === "failed" && words.error}
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <AlertDialog.Close
            render={<Button ref={cancel} variant="secondary" disabled={pending} />}
          >{t`Cancel`}</AlertDialog.Close>
          <Button variant="destructive" disabled={pending} onClick={confirm}>
            {words.action}
          </Button>
        </div>
      </DialogCard>
    </AlertDialog.Root>
  );
}
