import { Trans, useLingui } from "@lingui/react/macro";
import type { IconName } from "@soundfold/design";
import { Link, type LinkProps } from "@tanstack/react-router";
import { type ReactNode, useId } from "react";

import { Icon } from "#components/icon.tsx";
import { buttonVariants } from "#components/ui/button.tsx";
import { RadioGroup, RadioGroupItem } from "#components/ui/radio-group.tsx";

import { headingClassName } from "../shell/page.tsx";
import { useSetting } from "./use-setting.ts";

/** Settings, or one of the pages that open from it. */
export function SettingsFrame({
  name,
  isTop = false,
  above,
  children,
}: {
  readonly name: string;
  /** Settings itself. A wide window already has it in the navigation, so only a narrow one goes back. */
  readonly isTop?: boolean;
  /** What stands in for the heading, which then has to be in it. */
  readonly above?: ReactNode;
  readonly children: ReactNode;
}) {
  const { t } = useLingui();
  const saved = useSetting((state) => state.saved);
  return (
    <main className="mx-auto max-w-2xl px-gutter py-16 wrap-anywhere">
      <title>{t`${name} · Soundfold`}</title>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
        <Link
          to={isTop ? "/" : "/settings"}
          aria-label={isTop ? t`Back to Home` : t`Back to Settings`}
          className={buttonVariants({
            variant: "ghost",
            size: "icon",
            className: isTop ? "-ms-3 md:hidden" : "-ms-3",
          })}
        >
          <Icon name="arrowLeft" />
        </Link>
        {above === undefined && (
          <h1 tabIndex={-1} className={headingClassName}>
            {name}
          </h1>
        )}
      </div>
      {above}
      {children}
      {/* Always there, because a screen reader announces only what changes inside it. */}
      <output className="mt-section block text-body text-muted-foreground">
        {!saved && (
          <Trans>Your settings couldn't be saved. They last until you close Soundfold.</Trans>
        )}
      </output>
    </main>
  );
}

/** Some settings under a small heading. The ones that matter most can be raised off the page. */
export function Group({
  name,
  isRaised = false,
  children,
}: {
  readonly name: string;
  readonly isRaised?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <section className="@container mt-section">
      <h2 className="mb-2 text-caption text-muted-foreground">{name}</h2>
      <div
        className={`divide-y divide-border ${isRaised ? "overflow-hidden rounded-2xl border bg-card" : ""}`}
      >
        {children}
      </div>
    </section>
  );
}

/** At large text in a narrow window, the words need the room of what has this. */
export const givesWayClassName = "shrink-0 @max-[16rem]:hidden";

/** Opens a page of Settings. It says what is set there. */
export function LinkRow({
  to,
  start,
  name,
  value,
  spokenValue,
  isRaised = false,
}: {
  readonly to: NonNullable<LinkProps["to"]>;
  /** What comes before the name: an icon, or what stands for a server. */
  readonly start: IconName | { readonly element: ReactNode };
  readonly name: string;
  readonly value?: ReactNode;
  /** What a screen reader says instead of an abbreviated value. */
  readonly spokenValue?: string;
  readonly isRaised?: boolean;
}) {
  return (
    <Link
      to={to}
      className={`group flex min-h-16 items-center gap-4 text-body focus-visible:outline-2 focus-visible:outline-ring ${isRaised ? "px-4 py-3.5 @max-[16rem]:px-2 transition-colors hover:bg-secondary focus-visible:-outline-offset-2 motion-reduce:transition-none" : "py-2.5"}`}
    >
      {typeof start === "string" ? (
        <Icon name={start} className={`size-6 text-muted-foreground ${givesWayClassName}`} />
      ) : (
        <span className={givesWayClassName}>{start.element}</span>
      )}
      <span className="min-w-0 grow">
        <span className={`block ${isRaised ? "" : "underline-offset-4 group-hover:underline"}`}>
          {name}
        </span>{" "}
        {value !== undefined && (
          <span
            aria-hidden={spokenValue !== undefined}
            className="block text-caption text-muted-foreground"
          >
            {value}
          </span>
        )}
        {spokenValue !== undefined && <span className="sr-only">{spokenValue}</span>}
      </span>
      <Icon name="caretRight" className={`size-5 text-muted-foreground ${givesWayClassName}`} />
    </Link>
  );
}

/** One setting, with every value it can have. */
export function Choice<Value extends string>({
  name,
  intro,
  value,
  options,
  onChange,
}: {
  readonly name: string;
  readonly intro?: string;
  readonly value: Value;
  readonly options: ReadonlyArray<{ readonly value: Value; readonly label: string }>;
  readonly onChange: (value: Value) => void;
}) {
  const [heading, about] = [useId(), useId()];
  return (
    <section className="mt-section">
      <h2 id={heading} className="text-caption text-muted-foreground">
        {name}
      </h2>
      {intro !== undefined && (
        <p id={about} className="mt-2 text-body">
          {intro}
        </p>
      )}
      <RadioGroup<Value>
        aria-labelledby={heading}
        aria-describedby={intro === undefined ? undefined : about}
        variant="ruled"
        className="mt-2"
        value={value}
        onValueChange={(chosen) => onChange(chosen)}
      >
        {options.map((option) => (
          <label
            key={option.value}
            className="flex min-h-14 items-center justify-between gap-4 py-2 text-body"
          >
            {option.label}
            <RadioGroupItem value={option.value} />
          </label>
        ))}
      </RadioGroup>
    </section>
  );
}
