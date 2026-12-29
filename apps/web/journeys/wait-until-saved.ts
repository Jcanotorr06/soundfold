import type { Page } from "@playwright/test";

/** A reload in the middle of a save stops it. The browser reads only once earlier saves are done. */
export const waitUntilSaved = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("soundfold");
        opening.addEventListener("error", () => reject(opening.error ?? new Error("No database.")));
        opening.addEventListener("success", () => {
          const database = opening.result;
          const reading = database.transaction(database.objectStoreNames);
          reading.objectStore("records").count();
          reading.addEventListener("complete", () => {
            database.close();
            resolve();
          });
        });
      }),
  );
