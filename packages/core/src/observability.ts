import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

const noted = new WeakSet<object>();
/** Whether a problem was already logged with this error. */
export const isNoted = (error: unknown) =>
  typeof error === "object" && error !== null && noted.has(error);

/** Something that went wrong, as the diagnostics record takes it. It has nothing private in the open. */
export class Problem {
  /** What was being done. It is always a fixed name. */
  readonly operation: string;
  readonly error: string | undefined;
  readonly reason: string | undefined;
  /** What a server answered. */
  readonly status: number | undefined;
  readonly item: ProblemItem | undefined;
  /** A library's own message. The record strips it before it is written. */
  readonly detail: Redacted.Redacted<ProblemDetail> | undefined;

  constructor(operation: string, { error, status, item, detail }: AboutProblem = {}) {
    if (typeof error === "object" && error !== null) noted.add(error);
    this.operation = operation;
    this.status = status;
    this.item = item;
    this.detail = detail && Redacted.make(detail);
    this.error = fixedName(error instanceof Error ? error.name : undefined);
    this.reason = fixedName(error instanceof Error && "reason" in error ? error.reason : undefined);
  }
}

/** By the server's ID. Its title is private, and is looked up only to show it. */
type ProblemItem = { readonly kind: string; readonly id: string };
type ProblemDetail = {
  readonly message: string;
  /** Words that must not be in it, such as a title. */
  readonly hide: ReadonlyArray<string>;
};
type AboutProblem = {
  readonly error?: unknown;
  readonly status?: number | undefined;
  readonly item?: ProblemItem | undefined;
  readonly detail?: ProblemDetail | undefined;
};

/** Errors name themselves and their reasons with one word. Anything else could be text from elsewhere. */
const fixedName = (name: unknown) =>
  typeof name === "string" && /^[\w-]{1,40}$/u.test(name) ? name : undefined;

const codeErrors = new Set(["TypeError", "RangeError", "ReferenceError"]);

/** Puts a problem in the diagnostics record. Give the operation a fixed name, without any data in it. */
export const logProblem = (operation: string, about?: AboutProblem) =>
  Effect.logWarning(new Problem(operation, about));

/** An error with its message, if that names code. Any other can hold what a library was given. */
const aboutError = (error: unknown): AboutProblem => ({
  error,
  ...(error instanceof Error && codeErrors.has(error.name)
    ? { detail: { message: error.message, hide: [] } }
    : {}),
});

/** For a screen that stopped because drawing it failed. */
export const logCrash = (error: unknown) => logProblem("screen.crashed", aboutError(error));

/**
 * Supply a fixed operation name. Request data does not enter this log. A failure goes into the
 * diagnostics record, with a message only if it is of a mistake in code.
 */
export function logOperation<A, E, R>(
  name: string,
  operation: Effect.Effect<A, E, R>,
  /** Looked up after a failure. */
  about: () => Pick<AboutProblem, "status" | "item"> = () => ({}),
) {
  return operation.pipe(
    Effect.tap(() => Effect.logInfo("completed")),
    Effect.tapCause((cause) => {
      // Something else took over, which is no failure.
      if (Cause.hasInterruptsOnly(cause)) return Effect.void;
      const error = Cause.squash(cause);
      return logProblem(name, { ...about(), ...aboutError(error) });
    }),
    Effect.withLogSpan(name),
    Effect.withSpan(name),
  );
}
