const RP_ID = "harmonyapp.us";
const IOS_BUNDLE_ID = "com.jankesmernteam.mobile";

const androidFingerprints = () =>
  (process.env.PASSKEY_ANDROID_SHA256_FINGERPRINTS || "")
    .split(",")
    .map((value) => value.trim().toUpperCase())
    .filter((value) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value));

const androidOrigins = () => androidFingerprints().map((fingerprint) =>
  `android:apk-key-hash:${Buffer.from(fingerprint.replaceAll(":", ""), "hex").toString("base64url")}`
);

const iosReady = () => /^[A-Z0-9]{10}$/.test(process.env.PASSKEY_APPLE_TEAM_ID || "");
const androidReady = () => androidFingerprints().length > 0;
const anyPlatformReady = () => iosReady() || androidReady();

const expectedOrigins = () => [
  `https://${RP_ID}`,
  ...androidOrigins(),
];

module.exports = {
  RP_ID,
  IOS_BUNDLE_ID,
  androidFingerprints,
  iosReady,
  androidReady,
  anyPlatformReady,
  expectedOrigins,
};
