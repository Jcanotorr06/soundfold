import { Dialog } from "@base-ui/react/dialog";
import { backdrop } from "@soundfold/design";

/** What a dialog looks like. An alert dialog has the same parts, so it fits in both. */
export function DialogCard(props: Omit<Dialog.Popup.Props, "className">) {
  return (
    <Dialog.Portal>
      <Dialog.Backdrop
        className="fixed inset-0 z-50 bg-(--dialog-backdrop)"
        style={{ "--dialog-backdrop": backdrop }}
      />
      <Dialog.Popup
        {...props}
        className="fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border bg-card p-6 text-card-foreground shadow-lg"
      />
    </Dialog.Portal>
  );
}
