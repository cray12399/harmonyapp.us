const DEFAULT_RP_ID = "harmonyapp.us";
const DEFAULT_ORIGIN = `https://${DEFAULT_RP_ID}`;
const IOS_BUNDLE_ID = "com.jankesmernteam.mobile";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

const extractHostname = (req) => {
  if (!req) return "";
  const originHeader = req.get?.("origin") || req.headers?.origin || "";
  if (originHeader) {
    try {
      return new URL(originHeader).hostname.toLowerCase();
    } catch {
      // Fall through to host/hostname
    }
  }
  const hostHeader = req.hostname || req.get?.("host") || req.headers?.host || "";
  return String(hostHeader).split(":")[0].trim().toLowerCase();
};

const isLocalRequest = (req) => LOCAL_HOSTS.has(extractHostname(req));

const resolveRpId = (req) => {
  if (isLocalRequest(req)) {
    return "localhost";
  }
  return process.env.PASSKEY_RP_ID || DEFAULT_RP_ID;
};

const resolveExpectedOrigin = (req) => {
  if (isLocalRequest(req)) {
    const originHeader = req?.get?.("origin") || req?.headers?.origin || "";
    if (originHeader) {
      try {
        const parsed = new URL(originHeader);
        if (LOCAL_HOSTS.has(parsed.hostname.toLowerCase())) {
          return `${parsed.protocol}//${parsed.host}`;
        }
      } catch {
        // Fall through to default local origin
      }
    }
    return "http://localhost:5173";
  }
  return process.env.PASSKEY_ORIGIN || DEFAULT_ORIGIN;
};

const androidFingerprints = () =>
  (process.env.PASSKEY_ANDROID_SHA256_FINGERPRINTS || "")
    .split(",")
    .map((value) => value.trim().toUpperCase())
    .filter((value) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value));

const androidOrigins = () =>
  androidFingerprints().map(
    (fingerprint) =>
      `android:apk-key-hash:${Buffer.from(
        fingerprint.replaceAll(":", ""),
        "hex"
      ).toString("base64url")}`
  );

const iosReady = () => /^[A-Z0-9]{10}$/.test(process.env.PASSKEY_APPLE_TEAM_ID || "");
const androidReady = () => androidFingerprints().length > 0;
const anyPlatformReady = () => iosReady() || androidReady();

const expectedOrigins = (req) => {
  const origins = new Set([
    resolveExpectedOrigin(req),
    DEFAULT_ORIGIN,
    "http://localhost:5173",
    ...androidOrigins(),
  ]);
  return Array.from(origins);
};

module.exports = {
  RP_ID: DEFAULT_RP_ID,
  IOS_BUNDLE_ID,
  resolveRpId,
  resolveExpectedOrigin,
  androidFingerprints,
  iosReady,
  androidReady,
  anyPlatformReady,
  expectedOrigins,
};