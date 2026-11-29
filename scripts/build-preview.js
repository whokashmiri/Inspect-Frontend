// scripts/build-preview.js
// The Android versionCode is managed remotely by EAS ("appVersionSource": "remote"
// + "autoIncrement": true in eas.json), and the app reads it at runtime via
// expo-application, so no local version bump is needed here.

import { execSync } from "child_process";

execSync("eas build -p android --profile preview", {
  stdio: "inherit",
});
