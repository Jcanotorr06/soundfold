import { Slider as SliderPrimitive } from "@base-ui/react/slider";

/** A slider with one thumb. The name belongs to the thumb, which is what takes focus. */
export function Slider({
  "aria-label": name,
  valueText,
  ...props
}: Omit<SliderPrimitive.Root.Props<number>, "className"> & {
  /** What a screen reader says for a value. */
  readonly valueText: (value: number) => string;
}) {
  return (
    <SliderPrimitive.Root data-slot="slider" className="w-full" thumbAlignment="edge" {...props}>
      <SliderPrimitive.Control className="relative flex min-h-6 w-full touch-none items-center select-none data-disabled:opacity-50">
        <SliderPrimitive.Track
          data-slot="slider-track"
          className="h-1 w-full grow rounded-full bg-input select-none"
        >
          <SliderPrimitive.Indicator
            data-slot="slider-range"
            className="h-full rounded-full bg-primary select-none"
          />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          aria-label={name}
          getAriaValueText={(_text, value) => valueText(value)}
          className="block size-4 shrink-0 rounded-full bg-foreground select-none after:absolute after:-inset-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
        />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  );
}
