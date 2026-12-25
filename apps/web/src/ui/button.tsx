// Adapted from shadcn/ui. MIT, Copyright (c) 2023 shadcn. See LICENSE.shadcn.
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";

// No className or style, because a screen never restyles a primitive.
type ButtonProps = Omit<useRender.ComponentProps<"button">, "className" | "style">;

/** For something that goes to a page, pass a link: `<Button render={<Link to="/" />}>`. */
export function Button({ render, ...props }: ButtonProps) {
  return useRender({
    defaultTagName: "button",
    render,
    props: mergeProps<"button">(
      {
        className:
          "inline-flex min-h-11 items-center justify-center rounded-full border border-transparent bg-primary px-6 py-2 text-primary-foreground transition-colors select-none hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none",
      },
      props,
    ),
  });
}
