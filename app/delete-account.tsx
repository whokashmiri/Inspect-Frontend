// app/delete-account.tsx

import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { useAuth } from "../api/AuthContext";
import { ApiError, authApi } from "../api/api";

export default function DeleteAccountScreen() {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const isAr = i18n.language?.startsWith("ar");
  const align = isAr ? "right" : "left";

  const [phone, setPhone] = useState(user?.phone ?? "");
  const [password, setPassword] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);

  const canSubmit = confirmed && phone.trim() && password && !loading;

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/login");
  };

  const doDelete = async () => {
    setLoading(true);
    try {
      await authApi.deleteAccount({ phone: phone.trim(), password });
      if (user) await logout();
      Alert.alert(t("deleteAccount.doneTitle"), t("deleteAccount.doneMessage"));
      router.replace("/login");
    } catch (err: any) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err?.message || t("common.somethingWentWrong");
      Alert.alert(t("deleteAccount.failedTitle"), msg);
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = () => {
    if (!canSubmit) return;
    Alert.alert(
      t("deleteAccount.confirmTitle"),
      t("deleteAccount.confirmMessage"),
      [
        { text: t("deleteAccount.cancel"), style: "cancel" },
        {
          text: t("deleteAccount.submit"),
          style: "destructive",
          onPress: doDelete,
        },
      ],
    );
  };

  const bullets = (keys: string[]) =>
    keys.map((k) => (
      <Text key={k} style={[styles.paragraph, { textAlign: align }]}>
        • {t(k)}
      </Text>
    ));

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={[styles.header, isAr && styles.rowReverse]}>
        <TouchableOpacity onPress={goBack} hitSlop={12} style={styles.backBtn}>
          <Text style={styles.backText}>{isAr ? "→" : "←"}</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t("deleteAccount.title")}</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={[styles.paragraph, { textAlign: align }]}>
          {t("deleteAccount.intro")}
        </Text>

        <View style={styles.box}>
          <Text style={[styles.heading, { textAlign: align }]}>
            {t("deleteAccount.deletedTitle")}
          </Text>
          {bullets([
            "deleteAccount.d1",
            "deleteAccount.d2",
            "deleteAccount.d3",
          ])}
          <Text style={[styles.heading, styles.mt, { textAlign: align }]}>
            {t("deleteAccount.keptTitle")}
          </Text>
          {bullets(["deleteAccount.k1", "deleteAccount.k2"])}
        </View>

        <Text style={[styles.label, { textAlign: align }]}>
          {t("deleteAccount.phone")}
        </Text>
        <TextInput
          style={[styles.input, { textAlign: align }]}
          value={phone}
          onChangeText={setPhone}
          placeholder="05XXXXXXXX"
          placeholderTextColor={MUTED}
          keyboardType="phone-pad"
          autoCapitalize="none"
        />

        <Text style={[styles.label, { textAlign: align }]}>
          {t("deleteAccount.password")}
        </Text>
        <TextInput
          style={[styles.input, { textAlign: align }]}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
        />

        <TouchableOpacity
          style={[styles.checkRow, isAr && styles.rowReverse]}
          onPress={() => setConfirmed((v) => !v)}
          activeOpacity={0.7}
        >
          <View style={[styles.checkbox, confirmed && styles.checkboxOn]}>
            {confirmed ? <Text style={styles.checkMark}>✓</Text> : null}
          </View>
          <Text style={[styles.checkText, { textAlign: align }]}>
            {t("deleteAccount.confirm")}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.btn, !canSubmit && styles.btnDisabled]}
          onPress={onSubmit}
          disabled={!canSubmit}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.btnText}>{t("deleteAccount.submit")}</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => router.push("/privacy-policy")}
          style={styles.linkWrap}
        >
          <Text style={styles.link}>{t("auth.privacyPolicy")}</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const ACC = "#2A324B";
const TEXT = "#2A324B";
const MUTED = "#767B91";
const BORDER = "#C7CCDB";
const DANGER = "#B3261E";

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 52,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
  },
  rowReverse: { flexDirection: "row-reverse" },
  backBtn: { padding: 4 },
  backText: { fontSize: 22, color: ACC, fontWeight: "600" },
  headerTitle: { fontSize: 18, fontWeight: "700", color: TEXT },
  scroll: { padding: 20, paddingBottom: 48 },
  box: {
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 12,
    backgroundColor: "#F8F9FC",
    padding: 14,
    marginVertical: 12,
  },
  heading: { fontSize: 14, fontWeight: "700", color: TEXT, marginBottom: 4 },
  mt: { marginTop: 10 },
  paragraph: { fontSize: 14, lineHeight: 21, color: TEXT, marginBottom: 4 },
  label: {
    fontSize: 14,
    fontWeight: "600",
    color: TEXT,
    marginTop: 14,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 15,
    color: TEXT,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginTop: 18,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: ACC,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  checkboxOn: { backgroundColor: ACC },
  checkMark: { color: "#fff", fontSize: 14, fontWeight: "700" },
  checkText: { flex: 1, fontSize: 14, lineHeight: 21, color: TEXT },
  btn: {
    marginTop: 22,
    backgroundColor: DANGER,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  btnDisabled: { opacity: 0.45 },
  btnText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  linkWrap: { alignSelf: "center", marginTop: 18, padding: 4 },
  link: { fontSize: 13, color: MUTED, textDecorationLine: "underline" },
});
