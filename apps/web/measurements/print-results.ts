import type {
  FullResult,
  Reporter,
  TestCase,
  TestError,
  TestResult,
} from "@playwright/test/reporter";

/** Prints what each measurement found as a table, to paste into a PR. */
// oxlint-disable-next-line import/no-default-export -- Playwright asks for one.
export default class PrintResults implements Reporter {
  readonly #rows: Array<string> = [];

  onTestEnd(test: TestCase, { status, annotations, error }: TestResult) {
    const [, browser] = test.titlePath();
    const found = annotations.map(({ description }) => description).join("<br>");
    const result = status === "passed" ? found : `${status}: ${error?.message ?? ""}`;
    this.#rows.push(`| ${test.title} | ${browser} | ${result} |`);
  }

  onError({ message }: TestError) {
    console.error(message);
  }

  onEnd({ status }: FullResult) {
    const rows = this.#rows.toSorted((a, b) => a.localeCompare(b));
    console.log(["| Measurement | Browser | Result |", "| --- | --- | --- |", ...rows].join("\n"));
    console.log(`Measuring ${status}.`);
  }
}
