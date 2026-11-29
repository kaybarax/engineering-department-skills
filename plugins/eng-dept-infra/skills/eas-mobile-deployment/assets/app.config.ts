// Merge into the existing app config. Three variants install side by side because each has its own identifier.
import type { ConfigContext, ExpoConfig } from "expo/config";

const VARIANTS = {
  development: { suffix: ".dev", label: " (Dev)" },
  preview: { suffix: ".preview", label: " (Preview)" },
  production: { suffix: "", label: "" },
} as const;

const BASE_ID = "com.example.app"; // set once; store identifiers cannot be changed after the first release
const PROJECT_ID = "00000000-0000-0000-0000-000000000000"; // printed by `eas init`

const name = process.env.APP_VARIANT ?? "development";
if (!(name in VARIANTS)) throw new Error(`APP_VARIANT must be one of ${Object.keys(VARIANTS).join(", ")}`);
const variant = VARIANTS[name as keyof typeof VARIANTS];

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: `Example${variant.label}`,
  slug: config.slug ?? "example",
  // A hash of everything native: an update can only reach a binary it is compatible with.
  runtimeVersion: { policy: "fingerprint" },
  updates: { url: `https://u.expo.dev/${PROJECT_ID}` },
  ios: { ...config.ios, bundleIdentifier: `${BASE_ID}${variant.suffix}` },
  android: { ...config.android, package: `${BASE_ID}${variant.suffix}` },
  extra: { ...config.extra, eas: { projectId: PROJECT_ID } },
});
