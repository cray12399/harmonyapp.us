const DEFAULT_RP_ID = "harmonyapp.us";
const DEFAULT_ORIGIN = `https://${DEFAULT_RP_ID}`;
const IOS_BUNDLE_ID = "com.jankesmernteam.mobile";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

const parseOriginUrl = (req) => {
  const originHeader = req?.get?.("origin") || req?.headers?.origin || "";
  if (!originHeader) return null;
  try {
    return new URL(originHeader);
  } catch {
    return null;
  }
};

const extractHostHostname = (req) => {
  if (!req) return "";
  const hostHeader = req.hostname || req.get?.("host") || req.headers?.host || "";
  return String(hostHeader).split(":")[0].trim().toLowerCase();
};

const extractHostname = (req) => {
  if (!req) return "";
  const parsedOrigin = parseOriginUrl(req);
  if (parsedOrigin) {
    return parsedOrigin.hostname.toLowerCase();
  }
  return extractHostHostname(req);
};

const isLocalRequest = (req) => {
  const parsedOrigin = parseOriginUrl(req);
  if (parsedOrigin) {
    return LOCAL_HOSTS.has(parsedOrigin.hostname.toLowerCase());
  }
  // Treat explicit localhost as local; keep 127.0.0.1 loopback test traffic on default RP ID
  return extractHostHostname(req) === "localhost";
};

const resolveRpId = (req) => {
  if (isLocalRequest(req)) {
    return "localhost";
  }
  return process.env.PASSKEY_RP_ID || DEFAULT_RP_ID;
};

const resolveExpectedOrigin = (req) => {
  if (isLocalRequest(req)) {
    const parsedOrigin = parseOriginUrl(req);
    if (parsedOrigin && LOCAL_HOSTS.has(parsedOrigin.hostname.toLowerCase())) {
      return `${parsedOrigin.protocol}//${parsedOrigin.host}`;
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