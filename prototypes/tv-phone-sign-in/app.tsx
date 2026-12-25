import { NativeModule, requireNativeModule, useEventListener } from "expo";
import { CameraView, useCameraPermissions } from "expo-camera";
import { fetch } from "expo/fetch";
import qrcode from "qrcode-generator";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  AppState, BackHandler, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";
import { connectSource, readSignIn } from "./sources";
import type { SourceResult, SourceSignIn } from "./sources";

type PairingEvent =
  | { id: string; state: "received"; payload: string }
  | { id: string; state: "expired" | "unavailable" };

type SourceName = "Navidrome" | "Audiobookshelf";
type SourceStatus = Partial<Record<SourceName, SourceResult>>;

declare class TvPairing extends NativeModule<{ onPairing(event: PairingEvent): void }> {
  begin(id: string): Promise<string | null>;
  cancel(id: string): Promise<void>;
  send(code: string, payload: string): Promise<boolean>;
  navidromePasswordProof(password: string): Promise<{ token: string; salt: string }>;
}

const pairing = requireNativeModule<TvPairing>("SoundfoldTvPairing");
// The phone emulator can exercise the prototype's TV screen with this build-time flag.
const isTv = Platform.isTV || process.env.EXPO_PUBLIC_TV_SIGN_IN_TEST_AS_TV === "1";

const resultText: Record<SourceResult, string> = {
  connected: "Connected",
  rejected: "Sign-in rejected. Check the details and try again.",
  unreachable: "Couldn’t reach the test server. Check the connection and try again.",
  "unexpected-response": "Couldn’t verify sign-in. Try again.",
};

async function post(url: string, headers: Record<string, string>, body: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      signal: controller.signal,
      headers,
      body,
    });
    const parsed: unknown = await response.json().catch(() => undefined);
    return { status: response.status, body: parsed };
  } finally {
    clearTimeout(timeout);
  }
}

function readSources(payload: string): SourceSignIn[] {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (!Array.isArray(parsed) || parsed.length > 2) return [];
    return parsed.flatMap((value: unknown) => {
      const request = readSignIn(value);
      return request ? [request] : [];
    });
  } catch {
    return [];
  }
}

function Action({ label, onPress, disabled = false, focus = false, selected }: {
  label: string;
  onPress(): void;
  disabled?: boolean;
  focus?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={selected === undefined ? { disabled } : { disabled, selected }}
      disabled={disabled}
      hasTVPreferredFocus={focus}
      onPress={onPress}
      style={({ pressed, focused }) => [
        styles.button,
        selected && styles.selected,
        (pressed || focused) && styles.focused,
        disabled && styles.disabled,
      ]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

function Screen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.screen}>
      <Text style={styles.label}>Soundfold · Test accounts</Text>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {children}
    </ScrollView>
  );
}

function Field({ label, value, onChange, secret = false }: {
  label: string;
  value: string;
  onChange(value: string): void;
  secret?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect={false}
        maxLength={512}
        onBlur={() => setFocused(false)}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        secureTextEntry={secret}
        style={[styles.input, focused && styles.focused]}
        value={value}
      />
    </View>
  );
}

function SourceForm({ submitLabel, onSubmit, onCancel }: {
  submitLabel: string;
  onSubmit(sources: SourceSignIn[]): void;
  onCancel(): void;
}) {
  const [navidrome, setNavidrome] = useState(false);
  const [audiobookshelf, setAudiobookshelf] = useState(false);
  const [useKey, setUseKey] = useState(true);
  const [navKey, setNavKey] = useState("");
  const [navUser, setNavUser] = useState("");
  const [navPassword, setNavPassword] = useState("");
  const [absUser, setAbsUser] = useState("");
  const [absPassword, setAbsPassword] = useState("");

  const navReady = !navidrome || (useKey ? !!navKey.trim() : !!navUser.trim() && !!navPassword);
  const absReady = !audiobookshelf || (!!absUser.trim() && !!absPassword);

  function submit() {
    const requests: SourceSignIn[] = [];
    if (navidrome) {
      if (useKey) requests.push({ method: "navidrome-key", key: navKey.trim() });
      else requests.push({ method: "navidrome-password", username: navUser.trim(), password: navPassword });
    }
    if (audiobookshelf) {
      requests.push({ method: "audiobookshelf-password", username: absUser.trim(), password: absPassword });
    }
    onSubmit(requests);
  }

  return (
    <>
      <View style={styles.actions}>
        <Action label="Navidrome" selected={navidrome} onPress={() => setNavidrome(!navidrome)} />
        <Action label="Audiobookshelf" selected={audiobookshelf} onPress={() => setAudiobookshelf(!audiobookshelf)} />
      </View>
      {navidrome && (
        <View style={styles.group}>
          <Text accessibilityRole="header" style={styles.heading}>Navidrome</Text>
          <View style={styles.actions}>
            <Action label="API key" selected={useKey} onPress={() => setUseKey(true)} />
            <Action label="Password" selected={!useKey} onPress={() => setUseKey(false)} />
          </View>
          {useKey ? (
            <Field label="TV API key" value={navKey} onChange={setNavKey} secret />
          ) : (
            <>
              <Field label="Navidrome account name" value={navUser} onChange={setNavUser} />
              <Field label="Navidrome password" value={navPassword} onChange={setNavPassword} secret />
            </>
          )}
        </View>
      )}
      {audiobookshelf && (
        <View style={styles.group}>
          <Text accessibilityRole="header" style={styles.heading}>Audiobookshelf</Text>
          <Field label="Audiobookshelf account name" value={absUser} onChange={setAbsUser} />
          <Field label="Audiobookshelf password" value={absPassword} onChange={setAbsPassword} secret />
        </View>
      )}
      <View style={styles.actions}>
        <Action label={submitLabel} onPress={submit} disabled={!(navidrome || audiobookshelf) || !navReady || !absReady} />
        <Action label="Cancel" onPress={onCancel} />
      </View>
    </>
  );
}

function Tv() {
  const [screen, setScreen] = useState<"setup" | "qr" | "manual">("setup");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const [results, setResults] = useState<SourceStatus>({});
  const [busy, setBusy] = useState(false);
  const [manualFocus, setManualFocus] = useState(false);
  const active = useRef<string | null>(null);
  const nextId = useRef(0);

  function cancel() {
    const id = active.current;
    active.current = null;
    if (id) void pairing.cancel(id);
    setCode("");
    setNotice("Pairing cancelled.");
    setScreen("setup");
  }

  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (screen === "setup") return false;
      if (screen === "manual") {
        setScreen("setup");
        return true;
      }
      cancel();
      return true;
    });
    const app = AppState.addEventListener("change", (state) => {
      if (state === "background" && active.current) cancel();
    });
    return () => { back.remove(); app.remove(); };
  }, [screen]);

  async function verify(sources: SourceSignIn[]) {
    setScreen("setup");
    if (sources.length === 0) {
      setNotice("No Source details were received. Try again.");
      return;
    }
    setBusy(true);
    setNotice("Signing in to the selected Sources…");
    for (const source of sources) {
      const name = source.method === "audiobookshelf-password" ? "Audiobookshelf" : "Navidrome";
      const result = await connectSource(source, post, (password) => pairing.navidromePasswordProof(password));
      setResults((previous) => ({ ...previous, [name]: result }));
    }
    setNotice("");
    setBusy(false);
  }

  useEventListener(pairing, "onPairing", (event) => {
    if (event.id !== active.current) return;
    active.current = null;
    setCode("");
    setScreen("setup");
    if (event.state === "received") {
      void verify(readSources(event.payload));
    } else {
      setNotice(event.state === "expired" ? "The code expired. Start again to show a new code." : "Pairing ended. Try again.");
    }
  });

  async function begin() {
    const id = String(++nextId.current);
    active.current = id;
    setManualFocus(false);
    setNotice("");
    setScreen("qr");
    const next = await pairing.begin(id).catch(() => null);
    if (active.current !== id) {
      void pairing.cancel(id);
      return;
    }
    if (!next) {
      active.current = null;
      setNotice("Couldn’t start pairing. Connect the TV to your local network and try again.");
      setScreen("setup");
      return;
    }
    setCode(next);
  }

  if (screen === "qr") {
    const qr = code ? qrcode(0, "M") : null;
    qr?.addData(code);
    qr?.make();
    return (
      <Screen title="Connect with your phone">
        <View style={styles.tvPairing}>
          {qr && <Image accessibilityLabel="One-time pairing QR code" source={{ uri: qr.createDataURL(5, 20) }} style={styles.qr} />}
          <View style={styles.group}>
            <Text style={styles.text}>{code ? "Open this prototype on your Android phone. Scan the code while both devices are on the same network." : "Getting a code…"}</Text>
            {code && <Text style={styles.label}>This code expires after 2 minutes.</Text>}
            <Action label="Cancel pairing" onPress={cancel} focus />
          </View>
        </View>
      </Screen>
    );
  }

  if (screen === "manual") {
    return (
      <Screen title="Enter details on TV">
        <SourceForm submitLabel="Connect Sources" onSubmit={(sources) => void verify(sources)} onCancel={() => setScreen("setup")} />
      </Screen>
    );
  }

  return (
    <Screen title="Connect a Source">
      <View accessibilityLiveRegion="polite" style={styles.group}>
        {notice && <Text style={styles.text}>{notice}</Text>}
        {results.Navidrome && <Text style={styles.text}>Navidrome · {resultText[results.Navidrome]}</Text>}
        {results.Audiobookshelf && <Text style={styles.text}>Audiobookshelf · {resultText[results.Audiobookshelf]}</Text>}
      </View>
      <View style={styles.actions}>
        <Action label={Object.keys(results).length ? "Connect again with phone" : "Connect with phone"} disabled={busy} onPress={() => void begin()} focus={!busy && !manualFocus} />
        <Action label="Enter details on TV" disabled={busy} onPress={() => { setManualFocus(true); setNotice(""); setScreen("manual"); }} focus={!busy && manualFocus} />
      </View>
    </Screen>
  );
}

function Phone() {
  const [permission, requestPermission] = useCameraPermissions();
  const [screen, setScreen] = useState<"start" | "scan" | "choose" | "sending" | "received" | "failed">("start");
  const [code, setCode] = useState("");
  const scanned = useRef(false);

  async function startScan() {
    const access = permission?.granted ? permission : await requestPermission();
    if (access.granted) {
      scanned.current = false;
      setScreen("scan");
    }
  }

  function reset() {
    setCode("");
    setScreen("start");
  }

  async function approve(sources: SourceSignIn[]) {
    setScreen("sending");
    setCode("");
    const sent = await pairing.send(code, JSON.stringify(sources)).catch(() => false);
    setScreen(sent ? "received" : "failed");
  }

  if (screen === "scan") {
    return (
      <Screen title="Scan the TV’s code">
        <CameraView
          accessibilityLabel="Pairing code scanner"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={({ data }) => {
            if (scanned.current || !/^1\|[\d.]+\|\d{1,5}\|[0-9a-f]{64}\|[0-9a-f]{64}$/.test(data)) return;
            scanned.current = true;
            setCode(data);
            setScreen("choose");
          }}
          style={styles.camera}
        />
        <Action label="Cancel" onPress={reset} />
      </Screen>
    );
  }

  if (screen === "choose") {
    return (
      <Screen title="Choose Sources for the TV">
        <Text style={styles.text}>Enter the test account details for each Source you want to connect.</Text>
        <SourceForm submitLabel="Approve and send" onSubmit={(sources) => void approve(sources)} onCancel={reset} />
      </Screen>
    );
  }

  const status = {
    start: "Choose Connect with phone on the TV, then scan its code.",
    sending: "Sending the selected Source details…",
    received: "The TV received the details. Check the TV to see which Sources connected.",
    failed: "Couldn’t send the details. Show a fresh code on the TV and try again.",
  }[screen];

  return (
    <Screen title="Connect Sources on TV">
      <Text accessibilityLiveRegion="polite" style={styles.text}>{status}</Text>
      {screen !== "sending" && <Action label="Scan TV code" onPress={() => void startScan()} />}
      {permission?.canAskAgain === false && !permission.granted && (
        <Text style={styles.text}>Allow camera access in Android Settings to scan the code.</Text>
      )}
    </Screen>
  );
}

export function App() {
  return isTv ? <Tv /> : <Phone />;
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, gap: 20, padding: isTv ? 52 : 24, paddingTop: 52, backgroundColor: "#111418" },
  title: { fontSize: isTv ? 40 : 32, fontWeight: "600", color: "#f7f3ea" },
  heading: { fontSize: 24, fontWeight: "600", color: "#f7f3ea" },
  text: { fontSize: isTv ? 22 : 17, color: "#f7f3ea" },
  label: { fontSize: 16, color: "#c0c9c9" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  button: { alignSelf: "flex-start", backgroundColor: "#253033", borderColor: "#4a6162", borderWidth: 2, borderRadius: 8, justifyContent: "center", minHeight: 48, paddingHorizontal: 16, paddingVertical: 10 },
  selected: { backgroundColor: "#37564d", borderColor: "#9bd3bd" },
  focused: { borderColor: "#fff2b4" },
  disabled: { opacity: 0.55 },
  buttonText: { fontSize: isTv ? 20 : 16, color: "#f7f3ea" },
  group: { gap: 12, flexShrink: 1 },
  field: { gap: 6 },
  input: { minHeight: 48, paddingHorizontal: 12, fontSize: 18, color: "#f7f3ea", backgroundColor: "#253033", borderRadius: 8, borderColor: "#4a6162", borderWidth: 2 },
  camera: { height: 330, backgroundColor: "#253033", borderRadius: 8, overflow: "hidden" },
  tvPairing: { flexDirection: "row", alignItems: "center", gap: 36 },
  qr: { width: 320, height: 320, resizeMode: "contain" },
});
