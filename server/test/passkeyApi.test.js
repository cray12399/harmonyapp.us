const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/User");
const RevokedToken = require("../models/RevokedToken");
const PasskeyChallenge = require("../models/PasskeyChallenge");
const app = require("../server");

const userId = new mongoose.Types.ObjectId();
const user = {
  _id: userId,
  username: "passkey_user",
  nickname: "Passkey User",
  email: "passkey@example.com",
  passwordHash: bcrypt.hashSync("correct-password", 4),
  status: 1,
  isVerified: true,
  passkeys: [],
};
const envBefore = {
  JWT_SECRET: process.env.JWT_SECRET,
  PASSKEY_APPLE_TEAM_ID: process.env.PASSKEY_APPLE_TEAM_ID,
  PASSKEY_ANDROID_SHA256_FINGERPRINTS: process.env.PASSKEY_ANDROID_SHA256_FINGERPRINTS,
};
process.env.JWT_SECRET = "passkey-api-test-secret";
process.env.PASSKEY_APPLE_TEAM_ID = "ABCDEFGHIJ";
delete process.env.PASSKEY_ANDROID_SHA256_FINGERPRINTS;

const token = jwt.sign({ userId: String(userId) }, process.env.JWT_SECRET, { expiresIn: "1h" });
const originalMethods = [];
const replace = (object, method, value) => {
  originalMethods.push([object, method, object[method]]);
  object[method] = value;
};
const query = (value) => ({
  select() { return this; },
  lean: async () => value,
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
});
const challenges = new Map();
let server;

before(async () => {
  replace(User, "findById", () => query(user));
  replace(User, "findOne", async () => null);
  replace(RevokedToken, "findOne", async () => null);
  replace(PasskeyChallenge, "create", async (challenge) => {
    challenges.set(challenge.flowId, challenge);
    return challenge;
  });
  replace(PasskeyChallenge, "findOneAndDelete", async (filter) => {
    const challenge = challenges.get(filter.flowId);
    if (!challenge || challenge.type !== filter.type ||
        (filter.userId && String(challenge.userId) !== String(filter.userId)) ||
        challenge.expiresAt <= filter.expiresAt.$gt) return null;
    challenges.delete(filter.flowId);
    return challenge;
  });
  await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
});

after(async () => {
  for (const [object, method, original] of originalMethods.reverse()) object[method] = original;
  for (const [key, value] of Object.entries(envBefore)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  if (server) await new Promise((resolve) => server.close(resolve));
});

const request = async (path, { method = "GET", body, authenticated = false } = {}) => {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: {
      ...(authenticated ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
};

test("passkey endpoints remain unavailable until an app identity is configured", async () => {
  delete process.env.PASSKEY_APPLE_TEAM_ID;
  const config = await request("/api/auth/passkeys/config");
  assert.equal(config.body.iosReady, false);
  const result = await request("/api/auth/passkeys/authentication/options", { method: "POST" });
  assert.equal(result.status, 503);
  process.env.PASSKEY_APPLE_TEAM_ID = "ABCDEFGHIJ";
});

test("registration requires a token and the current password", async () => {
  const path = "/api/auth/passkeys/registration/options";
  assert.equal((await request(path, { method: "POST", body: { password: "correct-password" } })).status, 401);
  assert.equal((await request(path, { method: "POST", body: { password: "wrong" }, authenticated: true })).status, 401);
  const result = await request(path, { method: "POST", body: { password: "correct-password" }, authenticated: true });
  assert.equal(result.status, 200);
  assert.equal(result.body.options.rp.id, "harmonyapp.us");
  assert.equal(result.body.options.authenticatorSelection.userVerification, "required");
  assert.equal(challenges.get(result.body.flowId).userId.toString(), String(userId));
});

test("authentication uses a discoverable passkey and a single-use challenge", async () => {
  const issued = await request("/api/auth/passkeys/authentication/options", { method: "POST" });
  assert.equal(issued.status, 200);
  assert.equal(issued.body.options.rpId, "harmonyapp.us");
  assert.equal(issued.body.options.userVerification, "required");
  assert.equal(issued.body.options.allowCredentials?.length ?? 0, 0);

  const payload = {
    flowId: issued.body.flowId,
    credential: { id: "AAAAAAAAAA", response: {} },
  };
  const rejected = await request("/api/auth/passkeys/authentication/verify", { method: "POST", body: payload });
  assert.equal(rejected.status, 401);
  assert.equal(challenges.has(issued.body.flowId), false);
  const replayed = await request("/api/auth/passkeys/authentication/verify", { method: "POST", body: payload });
  assert.equal(replayed.status, 400);
});

test("registration responses consume their challenge even when verification fails", async () => {
  const issued = await request("/api/auth/passkeys/registration/options", {
    method: "POST", body: { password: "correct-password" }, authenticated: true,
  });
  assert.equal(issued.status, 200);
  const payload = { flowId: issued.body.flowId, credential: { id: "AAAAAAAAAA", response: {} } };
  const path = "/api/auth/passkeys/registration/verify";
  assert.equal((await request(path, { method: "POST", body: payload, authenticated: true })).status, 400);
  assert.equal(challenges.has(issued.body.flowId), false);
  assert.equal((await request(path, { method: "POST", body: payload, authenticated: true })).status, 400);
});

test("members can list and remove their own passkey with their password", async () => {
  const credentialId = "AAAAAAAAAA";
  user.passkeys = [{ credentialId, createdAt: new Date() }];
  replace(User, "updateOne", async (_filter, update) => {
    if (update.$pull?.passkeys?.credentialId !== credentialId) return { modifiedCount: 0 };
    user.passkeys = [];
    return { modifiedCount: 1 };
  });
  const path = `/api/auth/passkeys/${credentialId}`;
  assert.equal((await request("/api/auth/passkeys/", { authenticated: true })).body.passkeys.length, 1);
  assert.equal((await request(path, { method: "DELETE", body: { password: "wrong" }, authenticated: true })).status, 401);
  assert.equal(user.passkeys.length, 1);
  assert.equal((await request(path, { method: "DELETE", body: { password: "correct-password" }, authenticated: true })).status, 200);
  assert.equal(user.passkeys.length, 0);
});
