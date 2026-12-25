export type SourceSignIn =
  | { method: "navidrome-key"; key: string }
  | { method: "navidrome-password"; username: string; password: string }
  | { method: "audiobookshelf-password"; username: string; password: string };

export type SourceResult = "connected" | "rejected" | "unreachable" | "unexpected-response";

type SourcePost = (
  url: string,
  headers: Record<string, string>,
  body: string,
) => Promise<{ status: number; body: unknown }>;

// These ports are forwarded to the disposable containers on the development PC.
// The prototype never takes credentials for a listener's own server.
const navidrome = "http://127.0.0.1:14533";
const audiobookshelf = "http://127.0.0.1:14378";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCredential(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 512;
}

export function readSignIn(value: unknown): SourceSignIn | undefined {
  if (!isRecord(value)) return;

  switch (value.method) {
    case "navidrome-key":
      if (isCredential(value.key)) return { method: value.method, key: value.key };
      return;
    case "navidrome-password":
    case "audiobookshelf-password":
      if (isCredential(value.username) && isCredential(value.password)) {
        return { method: value.method, username: value.username, password: value.password };
      }
  }
}

export async function connectSource(
  signIn: SourceSignIn,
  post: SourcePost,
  navidromePasswordProof: (password: string) => Promise<{ token: string; salt: string }>,
): Promise<SourceResult> {
  try {
    if (signIn.method === "audiobookshelf-password") {
      const { body, status } = await post(
        `${audiobookshelf}/login`,
        { "Content-Type": "application/json", "x-return-tokens": "true" },
        JSON.stringify({ username: signIn.username, password: signIn.password }),
      );
      if (status === 401 || status === 403) return "rejected";
      if (status !== 200 || !isRecord(body) || !isRecord(body.user)) return "unexpected-response";
      const { accessToken, refreshToken } = body.user;
      if (typeof accessToken !== "string" || !accessToken || typeof refreshToken !== "string" || !refreshToken) {
        return "unexpected-response";
      }

      // Confirm that the fresh session actually authorizes a request from the TV.
      const authorized = await post(`${audiobookshelf}/api/authorize`, { Authorization: `Bearer ${accessToken}` }, "");
      return authorized.status === 200 ? "connected" : "unexpected-response";
    }

    const form = new URLSearchParams({ v: "1.16.1", c: "Soundfold TV sign-in prototype", f: "json" });
    if (signIn.method === "navidrome-key") {
      form.set("apiKey", signIn.key);
    } else {
      const { token, salt } = await navidromePasswordProof(signIn.password);
      form.set("u", signIn.username);
      form.set("t", token);
      form.set("s", salt);
    }

    const { body, status } = await post(
      `${navidrome}/rest/ping.view`,
      { "Content-Type": "application/x-www-form-urlencoded" },
      form.toString(),
    );
    if (status === 401 || status === 403) return "rejected";
    if (status !== 200 || !isRecord(body) || !isRecord(body["subsonic-response"])) return "unexpected-response";
    const response = body["subsonic-response"];
    if (response.status === "ok") return "connected";
    if (response.status === "failed" && isRecord(response.error)) return "rejected";
    return "unexpected-response";
  } catch {
    return "unreachable";
  }
}
