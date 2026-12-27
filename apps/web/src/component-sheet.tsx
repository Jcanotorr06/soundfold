import "./styles.css";
import type { VariantProps } from "class-variance-authority";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { Button, buttonVariants } from "#components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";
import { RadioGroup, RadioGroupItem } from "#components/ui/radio-group.tsx";
import { Slider } from "#components/ui/slider.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs.tsx";

// Every component in every look, at /component-sheet/ in development. The journeys check it, and
// it isn't part of the app. The records fail to compile when a variant or size is missing.

type Variant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;
type Size = NonNullable<VariantProps<typeof buttonVariants>["size"]>;

const icon = (
  <svg viewBox="0 0 24 24" fill="currentColor" data-icon="inline-start" aria-hidden>
    <path d="M6 4l14 8-14 8z" />
  </svg>
);

function ButtonsInEverySize({ variant }: { variant: Variant }) {
  const text = (size: Size) => (
    <Button key={size} variant={variant} size={size}>
      {icon}
      {variant}
    </Button>
  );
  const iconOnly = (size: Size) => (
    <Button key={size} variant={variant} size={size} aria-label={size}>
      {icon}
    </Button>
  );
  const bySize: Record<Size, ReactNode> = {
    xs: text("xs"),
    sm: text("sm"),
    default: text("default"),
    lg: text("lg"),
    "icon-xs": iconOnly("icon-xs"),
    "icon-sm": iconOnly("icon-sm"),
    icon: iconOnly("icon"),
    "icon-lg": iconOnly("icon-lg"),
  };
  return (
    // Too narrow for the row, because a full row is what squeezes an icon button out of shape.
    <div className="flex w-80 items-center gap-3">
      {Object.values(bySize)}
      <Button variant={variant} disabled>
        {variant}
      </Button>
      <a href="/" className={buttonVariants({ variant })}>
        {variant}
      </a>
    </div>
  );
}

const buttons: Record<Variant, ReactNode> = {
  default: <ButtonsInEverySize key="default" variant="default" />,
  outline: <ButtonsInEverySize key="outline" variant="outline" />,
  secondary: <ButtonsInEverySize key="secondary" variant="secondary" />,
  ghost: <ButtonsInEverySize key="ghost" variant="ghost" />,
  destructive: <ButtonsInEverySize key="destructive" variant="destructive" />,
  link: <ButtonsInEverySize key="link" variant="link" />,
};

const radioStates = {
  chosen: {},
  other: {},
  invalid: { "aria-invalid": true },
  off: { disabled: true },
};
const radios = (
  <RadioGroup aria-label={Object.keys(radioStates).join(" ")} defaultValue="chosen">
    {Object.entries(radioStates).map(([name, state]) => (
      <RadioGroupItem key={name} value={name} aria-label={name} {...state} />
    ))}
  </RadioGroup>
);

const tabNames = ["active", "waiting"];
const tabs = (
  <Tabs defaultValue="active">
    <TabsList aria-label={tabNames.join(" ")}>
      {tabNames.map((name) => (
        <TabsTrigger key={name} value={name}>
          {name}
        </TabsTrigger>
      ))}
    </TabsList>
    {tabNames.map((name) => (
      <TabsContent key={name} value={name}>
        {name}
      </TabsContent>
    ))}
  </Tabs>
);

const selects = [false, true].map((disabled) => (
  <NativeSelect key={String(disabled)} aria-label={String(disabled)} disabled={disabled}>
    <NativeSelectOption>{String(disabled)}</NativeSelectOption>
  </NativeSelect>
));

const sliders = [false, true].map((disabled) => (
  <Slider
    key={String(disabled)}
    aria-label={String(disabled)}
    defaultValue={40}
    disabled={disabled}
    valueText={String}
  />
));

const root = document.getElementById("root");
if (!root) throw new Error("component-sheet/index.html has no #root.");

createRoot(root).render(
  <StrictMode>
    <div className="flex flex-col gap-4 p-6">
      {Object.values(buttons)}
      {radios}
      {tabs}
      {selects}
      {sliders}
    </div>
  </StrictMode>,
);
