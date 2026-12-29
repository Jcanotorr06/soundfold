import type { APIRequestContext, Page } from "@playwright/test";

/** The disposable server of tools/source-fixtures. */
export const audiobookshelf = "http://127.0.0.1:14378";
export const listener = { username: "fixture", password: "soundfold-test" };

export async function openFixtureSettings(request: APIRequestContext) {
  const login = await request.post(`${audiobookshelf}/login`, {
    data: { ...listener, username: "fixture-admin" },
  });
  if (!login.ok()) throw new Error(`Audiobookshelf answered ${login.status()}.`);
  const reply: unknown = await login.json();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The fixture's version never changes.
  const { user, serverSettings } = reply as {
    user: { accessToken: string };
    serverSettings: { allowedOrigins: Array<string> };
  };
  return {
    allowedOrigins: serverSettings.allowedOrigins,
    allowOrigins: async (allowedOrigins: ReadonlyArray<string>) => {
      const response = await request.patch(`${audiobookshelf}/api/settings`, {
        headers: { Authorization: `Bearer ${user.accessToken}` },
        data: { allowedOrigins },
      });
      if (!response.ok()) throw new Error(`Audiobookshelf answered ${response.status()}.`);
    },
  };
}

export async function fillSignIn(page: Page) {
  await page.getByRole("textbox", { name: "Server address" }).fill(audiobookshelf);
  await page.getByLabel("Username").fill(listener.username);
  await page.getByLabel("Password", { exact: true }).fill(listener.password);
  const connect = page.getByRole("button", { name: "Connect", exact: true });
  await connect.click();
  await page.getByRole("checkbox", { name: /confirm that http:/i }).check();
  await connect.click();
}
