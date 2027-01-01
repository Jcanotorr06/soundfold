import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import { cn } from "cn";

export function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "flex h-8 w-13 shrink-0 items-center rounded-full border-2 border-input bg-background px-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-checked:border-primary data-checked:bg-primary data-disabled:opacity-50 motion-reduce:transition-none",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="size-4.5 rounded-full border border-transparent bg-input transition-transform data-checked:translate-x-[1.375rem] data-checked:bg-primary-foreground rtl:data-checked:-translate-x-[1.375rem] motion-reduce:transition-none"
      />
    </SwitchPrimitive.Root>
  );
}
