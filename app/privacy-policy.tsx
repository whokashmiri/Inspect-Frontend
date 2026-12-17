// app/privacy-policy.tsx
// Public route: lives outside the (auth) and (app) groups so no auth guard applies.

import React from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { privacyPolicy, PRIVACY_LAST_UPDATED } from "./data/privacyPolicy";

export default function PrivacyPolicyScreen() {
  const router = useRouter();
  const { i18n } = useTranslation();
  const isAr = i18n.language?.startsWith("ar");
  const content = isAr ? privacyPolicy.ar : privacyPolicy.en;
  const align = isAr ? "right" : "left";

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/login");
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, isAr && styles.rowReverse]}>
        <TouchableOpacity onPress={goBack} hitSlop={12} style={styles.backBtn}>
          <Text style={styles.backText}>{isAr ? "→" : "←"}</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{content.title}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.updated, { textAlign: align }]}>
          {content.lastUpdatedLabel}: {PRIVACY_LAST_UPDATED}
        </Text>
        <Text style={[styles.paragraph, { textAlign: align }]}>
          {content.intro}
        </Text>

        {content.sections.map((section) => (
          <View key={section.heading} style={styles.section}>
            <Text style={[styles.heading, { textAlign: align }]}>
              {section.heading}
            </Text>
            {section.body.map((line, i) => (
              <Text key={i} style={[styles.paragraph, { textAlign: align }]}>
                {section.body.length > 1 ? "• " : ""}
                {line}
              </Text>
            ))}
          </View>
        ))}

        <TouchableOpacity
          onPress={() => router.push("/delete-account")}
          style={styles.deleteLinkWrap}
        >
          <Text style={styles.deleteLink}>
            {isAr ? "طلب حذف الحساب" : "Request account deletion"}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const ACC = "#2A324B";
const TEXT = "#2A324B";
const MUTED = "#767B91";
const BORDER = "#C7CCDB";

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
  updated: { fontSize: 12, color: MUTED, marginBottom: 12 },
  section: { marginTop: 18 },
  heading: { fontSize: 15, fontWeight: "700", color: TEXT, marginBottom: 6 },
  paragraph: { fontSize: 14, lineHeight: 22, color: TEXT, marginBottom: 6 },
  deleteLinkWrap: { alignSelf: "center", marginTop: 24, padding: 4 },
  deleteLink: {
    fontSize: 14,
    color: "#B3261E",
    textDecorationLine: "underline",
  },
});
