const fs = require("node:fs");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const {
  IOS_BUNDLE_ID,
  androidFingerprints,
  iosReady,
} = require("../config/passkeys");

const outputRoot = process.argv[2];
if (!outputRoot) {
  console.error("Usage: node writePasskeyAssociations.js <web-dist-directory>");
  process.exit(1);
}

const wellKnown = path.join(outputRoot, ".well-known");
fs.mkdirSync(wellKnown, { recursive: true });

if (iosReady()) {
  fs.writeFileSync(
    path.join(wellKnown, "apple-app-site-association"),
    JSON.stringify({
      webcredentials: {
        apps: [`${process.env.PASSKEY_APPLE_TEAM_ID}.${IOS_BUNDLE_ID}`],
      },
    })
  );
  console.log("Apple passkey association file is ready");
} else {
  fs.rmSync(path.join(wellKnown, "apple-app-site-association"), { force: true });
  console.log("Apple passkey association skipped: Team ID is not configured");
}

const fingerprints = androidFingerprints();
if (fingerprints.length) {
  fs.writeFileSync(
    path.join(wellKnown, "assetlinks.json"),
    JSON.stringify([{
      relation: ["delegate_permission/common.get_login_creds"],
      target: {
        namespace: "android_app",
        package_name: IOS_BUNDLE_ID,
        sha256_cert_fingerprints: fingerprints,
      },
    }])
  );
  console.log("Android passkey association file is ready");
} else {
  fs.rmSync(path.join(wellKnown, "assetlinks.json"), { force: true });
  console.log("Android passkey association skipped: signing fingerprint is not configured");
}
