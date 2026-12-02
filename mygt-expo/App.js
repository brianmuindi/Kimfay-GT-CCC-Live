/**
 * MyGTApp phone shell (Expo). Shows the Kim-Fay launcher, checks the CCC server can be reached, then opens
 * MyGTApp (/my) full screen in a web view. The server address comes from app.json (extra.serverUrl) and can be
 * changed on the "Can't reach MyGTApp" screen, e.g. when the CCC moves from the office laptop to a server.
 * Runs in Expo Go for a quick pilot, and builds into a real APK / iPhone app with EAS.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { WebView } from "react-native-webview";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";

const BLUE = "#0058B8";
const KEY = "mygt:server";
const DEFAULT = String(Constants.expoConfig?.extra?.serverUrl ?? "").replace(/\/+$/, "");

async function reachable(server, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(`${server}/mygt.webmanifest?ping=${Date.now()}`, { signal: ctl.signal, cache: "no-store" });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

export default function App() {
  const [server, setServer] = useState(null);
  const [state, setState] = useState("checking"); // checking | failed | open
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const web = useRef(null);
  const canBack = useRef(false);

  const connect = useCallback(async (s) => {
    setState("checking");
    if (!s) return setState("failed");
    setState((await reachable(s)) ? "open" : "failed");
  }, []);

  useEffect(() => {
    (async () => {
      let saved = null;
      try { saved = await AsyncStorage.getItem(KEY); } catch {}
      const s = (saved || DEFAULT).replace(/\/+$/, "");
      setServer(s);
      setDraft(s);
      connect(s);
    })();
  }, [connect]);

  // Android back button: go back inside MyGTApp first
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (state === "open" && canBack.current) { web.current?.goBack(); return true; }
      return false;
    });
    return () => sub.remove();
  }, [state]);

  const save = async () => {
    const v = draft.trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^\s/]+/i.test(v)) return setError("Enter the full address, starting with http:// or https://");
    setError("");
    try { await AsyncStorage.setItem(KEY, v); } catch {}
    setServer(v);
    setEditing(false);
    connect(v);
  };

  if (state === "open" && server) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: "#ffffff" }} edges={["top", "bottom"]}>
          <StatusBar style="dark" />
          <WebView
            ref={web}
            source={{ uri: `${server}/my` }}
            originWhitelist={["*"]}
            domStorageEnabled
            javaScriptEnabled
            sharedCookiesEnabled
            pullToRefreshEnabled
            mixedContentMode="always"
            setSupportMultipleWindows={false}
            startInLoadingState
            renderLoading={() => <View style={styles.loading}><ActivityIndicator color={BLUE} size="large" /></View>}
            onNavigationStateChange={(n) => { canBack.current = n.canGoBack; }}
            onError={() => setState("failed")}
            style={{ flex: 1 }}
          />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.screen}>
        <StatusBar style="light" />
        <View style={styles.brand}>
          <View style={styles.logoCard}><Image source={require("./assets/kimfay-logo.png")} style={styles.logo} resizeMode="contain" /></View>
          <Text style={styles.title}>MyGTApp</Text>
          <Text style={styles.sub}>KIMFAY GT CCC</Text>
        </View>
        {state === "checking" ? (
          <ActivityIndicator color="#ffffff" size="large" style={{ marginTop: 28 }} />
        ) : (
          <View style={styles.card}>
            <Text style={styles.h2}>Can&apos;t reach MyGTApp</Text>
            <Text style={styles.p}>Check that you&apos;re connected to the internet. While MyGTApp runs on the office laptop, you need to be on the office Wi-Fi.</Text>
            <Pressable style={styles.btn} onPress={() => connect(server)}><Text style={styles.btnText}>Try again</Text></Pressable>
            <Pressable onPress={() => { setEditing(!editing); setDraft(server ?? ""); }}><Text style={styles.link}>Change server address</Text></Pressable>
            {editing && (
              <View style={{ marginTop: 12 }}>
                <Text style={styles.label}>Server address</Text>
                <TextInput value={draft} onChangeText={setDraft} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://gt.kimfay.com" style={styles.input} />
                {!!error && <Text style={styles.err}>{error}</Text>}
                <Pressable style={styles.btn} onPress={save}><Text style={styles.btnText}>Save and connect</Text></Pressable>
              </View>
            )}
            <Text style={styles.addr}>Server: {server || "not set"}</Text>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BLUE, alignItems: "center", justifyContent: "center", padding: 20 },
  brand: { alignItems: "center", gap: 12 },
  logoCard: { backgroundColor: "#ffffff", borderRadius: 18, paddingVertical: 10, paddingHorizontal: 16 },
  logo: { width: 210, height: 54 },
  title: { color: "#ffffff", fontSize: 22, fontWeight: "700" },
  sub: { color: "#CFE1F7", fontSize: 13 },
  card: { marginTop: 26, width: "100%", maxWidth: 360, backgroundColor: "#ffffff", borderRadius: 16, padding: 18 },
  h2: { fontSize: 17, fontWeight: "700", color: "#0F1B2D", marginBottom: 6 },
  p: { fontSize: 14, lineHeight: 20, color: "#5B6B82", marginBottom: 14 },
  btn: { height: 46, borderRadius: 10, backgroundColor: BLUE, alignItems: "center", justifyContent: "center" },
  btnText: { color: "#ffffff", fontSize: 15, fontWeight: "600" },
  link: { color: BLUE, fontSize: 14, fontWeight: "600", textAlign: "center", marginTop: 12 },
  label: { fontSize: 13, fontWeight: "600", color: "#0F1B2D", marginBottom: 6 },
  input: { height: 44, borderWidth: 1, borderColor: "#E3E9F2", borderRadius: 10, paddingHorizontal: 12, fontSize: 15, marginBottom: 10, color: "#0F1B2D" },
  err: { fontSize: 13, color: "#B42318", backgroundColor: "#FDECEA", borderRadius: 8, padding: 8, marginBottom: 10 },
  addr: { fontSize: 12, color: "#5B6B82", marginTop: 10 },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff" },
});
