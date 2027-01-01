import "./styles.css";
import type { VariantProps } from "class-variance-authority";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { Icon } from "#components/icon.tsx";
import { Button, buttonVariants } from "#components/ui/button.tsx";
import { Checkbox } from "#components/ui/checkbox.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "#components/ui/context-menu.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu.tsx";
import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";
import {
  RadioGroup,
  RadioGroupCard,
  RadioGroupItem,
  RadioGroupSegment,
} from "#components/ui/radio-group.tsx";
import { Slider } from "#components/ui/slider.tsx";
import { Switch } from "#components/ui/switch.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs.tsx";

// Every component in every look, at /component-sheet/ in development. The journeys check it, and
// it isn't part of the app. The records fail to compile when a variant or size is missing.

type Variant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;
type Size = NonNullable<VariantProps<typeof buttonVariants>["size"]>;

const icon = <Icon name="playFill" data-icon="inline-start" />;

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
    "icon-inset": iconOnly("icon-inset"),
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
  toggle: <ButtonsInEverySize key="toggle" variant="toggle" />,
  destructive: <ButtonsInEverySize key="destructive" variant="destructive" />,
  "destructive-outline": (
    <ButtonsInEverySize key="destructive-outline" variant="destructive-outline" />
  ),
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
const segments = [false, true].map((disabled) => (
  <RadioGroup
    key={String(disabled)}
    variant="segmented"
    aria-label={String(disabled)}
    defaultValue="chosen"
    disabled={disabled}
  >
    {["chosen", "other"].map((name) => (
      <RadioGroupSegment key={name} value={name}>
        {name}
      </RadioGroupSegment>
    ))}
  </RadioGroup>
));

const cards = [false, true].map((disabled) => (
  <RadioGroup
    key={String(disabled)}
    variant="cards"
    aria-label={`cards ${disabled}`}
    defaultValue="chosen"
    disabled={disabled}
  >
    {["chosen", "other"].map((name) => (
      <RadioGroupCard key={name} value={name}>
        {icon}
        {name}
      </RadioGroupCard>
    ))}
  </RadioGroup>
));

const checkboxStates = {
  on: { defaultChecked: true },
  empty: {},
  offAndOn: { defaultChecked: true, disabled: true },
  off: { disabled: true },
};
const checkboxes = (
  <div className="flex gap-6">
    {Object.entries(checkboxStates).map(([name, state]) => (
      <Checkbox key={name} aria-label={name} {...state} />
    ))}
  </div>
);

const switches = (
  <div className="flex gap-6">
    {Object.entries(checkboxStates).map(([name, state]) => (
      <Switch key={name} aria-label={`switch ${name}`} {...state} />
    ))}
  </div>
);

const tabNames = ["active", "waiting"];
const tabs = (["default", "underline"] as const).map((variant) => (
  <Tabs key={variant} defaultValue="active">
    <TabsList aria-label={variant} variant={variant}>
      {tabNames.map((name) => (
        <TabsTrigger key={name} value={name} variant={variant}>
          {variant === "default" && <Icon name="musicNotes" className="size-5 shrink-0" />}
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
));

const selects = (["default", "sort"] as const).flatMap((variant) =>
  [false, true].map((disabled) => {
    const name = `${variant} ${disabled}`;
    return (
      <NativeSelect key={name} variant={variant} aria-label={name} disabled={disabled}>
        <NativeSelectOption>{name}</NativeSelectOption>
      </NativeSelect>
    );
  }),
);

const sliders = [false, true].map((disabled) => (
  <Slider
    key={String(disabled)}
    aria-label={String(disabled)}
    defaultValue={40}
    disabled={disabled}
    valueText={String}
  />
));

const plainItems = ["one", "two"].map((name) => (
  <DropdownMenuItem key={name}>{name}</DropdownMenuItem>
));
const menuItems = (
  <>
    {plainItems}
    <DropdownMenuItem variant="destructive">{"delete"}</DropdownMenuItem>
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>{"more"}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent>{plainItems}</DropdownMenuSubContent>
    </DropdownMenuSub>
  </>
);
const menus = (
  <>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" aria-label={String(true)} />}>
        {icon}
      </DropdownMenuTrigger>
      <DropdownMenuContent>{menuItems}</DropdownMenuContent>
    </DropdownMenu>
    <ContextMenu>
      <ContextMenuTrigger>{icon}</ContextMenuTrigger>
      <ContextMenuContent>{menuItems}</ContextMenuContent>
    </ContextMenu>
  </>
);

const root = document.getElementById("root");
if (!root) throw new Error("component-sheet/index.html has no #root.");

createRoot(root).render(
  <StrictMode>
    <div className="flex flex-col gap-4 p-6">
      {Object.values(buttons)}
      <Button variant="toggle" size="icon" aria-pressed aria-label={String(true)}>
        {icon}
      </Button>
      {radios}
      {segments}
      {cards}
      {checkboxes}
      {switches}
      {tabs}
      {selects}
      {sliders}
      {menus}
    </div>
  </StrictMode>,
);
