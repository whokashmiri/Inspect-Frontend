// app/components/ForceUpdateGate.tsx
// Blocks the app with an update screen when a newer version is live on Google Play.

import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Image,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import * as InAppUpdates from "expo-in-app-updates";
import { useTranslation } from "react-i18next";

const PACKAGE_NAME = "com.valuetech.app";
const PLAY_STORE_MARKET_URL = `market://details?id=${PACKAGE_NAME}`;
const PLAY_STORE_WEB_URL = `https://play.google.com/store/apps/details?id=${PACKAGE_NAME}`;

export default function ForceUpdateGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [updateRequired, setUpdateRequired] = useState(false);
  const [starting, setStarting] = useState(false);
  const checking = useRef(false);

  const openStore = useCallback(async () => {
    try {
      await Linking.openURL(PLAY_STORE_MARKET_URL);
    } catch {
      await Linking.openURL(PLAY_STORE_WEB_URL).catch(() => {});
    }
  }, []);

  const startUpdate = useCallback(async () => {
    setStarting(true);
    try {
      // Google Play's full-screen "immediate" update flow.
      const started = await InAppUpdates.startUpdate(true);
      if (!started) await openStore();
    } catch {
      await openStore();
    } finally {
      setStarting(false);
    }
  }, [openStore]);

  const checkForUpdate = useCallback(async () => {
    if (Platform.OS !== "android" || __DEV__ || checking.current) return;
    checking.current = true;
    try {
      const info = await InAppUpdates.checkForUpdate();
      const required = info.updateAvailable || !!info.updateInProgress;
      setUpdateRequired(required);
      if (required) startUpdate();
    } catch (e) {
      // Not installed from Play, offline, etc. — never block the user on a failed check.
      console.log("[ForceUpdate] check failed", e);
    } finally {
      checking.current = false;
    }
  }, [startUpdate]);

  useEffect(() => {
    checkForUpdate();
    // Re-check whenever the app comes back to the foreground (e.g. user backed out of the update).
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") checkForUpdate();
    });
    return () => sub.remove();
  }, [checkForUpdate]);

  return (
    <>
      {children}
      <Modal
        visible={updateRequired}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          /* block the back button */
        }}
      >
        <View style={styles.container}>
          <Image
            source={require("../../assets/Logo.png")}
            style={styles.logo}
            resizeMode="contain"
          />
          <Text style={styles.title}>{t("forceUpdate.title")}</Text>
          <Text style={styles.message}>{t("forceUpdate.message")}</Text>
          <TouchableOpacity
            style={styles.button}
            onPress={startUpdate}
            disabled={starting}
            activeOpacity={0.8}
          >
            {starting ? (
              <ActivityIndicator color="#0c0c0c" />
            ) : (
              <Text style={styles.buttonText}>{t("forceUpdate.button")}</Text>
            )}
          </TouchableOpacity>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0c0c0c",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  logo: {
    width: 110,
    height: 110,
    marginBottom: 28,
  },
  title: {
    color: "#ffffff",
    fontSize: 24,
    fontWeight: "700",
    marginBottom: 12,
    textAlign: "center",
  },
  message: {
    color: "#b5b5b5",
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
    marginBottom: 36,
  },
  button: {
    backgroundColor: "#8AA39B",
    borderRadius: 12,
    paddingVertical: 15,
    width: "100%",
    alignItems: "center",
  },
  buttonText: {
    color: "#0c0c0c",
    fontSize: 16,
    fontWeight: "700",
  },
});
