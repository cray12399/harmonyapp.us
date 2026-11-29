const bcrypt = require("bcryptjs");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} = require("@simplewebauthn/server");
const User = require("../models/User");
const PasskeyChallenge = require("../models/PasskeyChallenge");
const {
  resolveRpId,
  resolveExpectedOrigin,
  iosReady,
  androidReady,
  anyPlatformReady,
  expectedOrigins,
} = require("../config/passkeys");

const CHALLENGE_LIFETIME_MS = 5 * 60 * 1000;
const credentialIdIsValid = (id) =>
  typeof id === "string" && /^[A-Za-z0-9_-]{8,1024}$/.test(id);

const issueLoginResponse = (user) => ({
  message: "Login successful",
  token: jwt.sign(
    { userId: String(user._id) },
    process.env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: "1h" }
  ),
  user: {
    _id: user._id,
    username: user.username,
    nickname: user.nickname,
    email: user.email,
    isVerified: user.isVerified,
    status: user.status,
    createdAt: user.createdAt,
  },
});

const saveChallenge = async (type, challenge, userId) => {
  const flowId = crypto.randomBytes(32).toString("base64url");
  await PasskeyChallenge.create({
    flowId,
    challenge,
    type,
    ...(userId ? { userId } : {}),
    expiresAt: new Date(Date.now() + CHALLENGE_LIFETIME_MS),
  });
  return flowId;
};

// Deleting before verification makes every attempt single-use, even on failure.
const consumeChallenge = (flowId, type, userId) => {
  if (typeof flowId !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(flowId)) {
    return null;
  }
  return PasskeyChallenge.findOneAndDelete({
    flowId,
    type,
    ...(userId ? { userId } : {}),
    expiresAt: { $gt: new Date() },
  });
};

const requireConfiguredPlatform = (res) => {
  if (anyPlatformReady()) return false;
  res.status(503).json({ error: "Passkey sign-in is not configured yet" });
  return true;
};

const publicConfig = (req, res) => res.status(200).json({
  rpId: resolveRpId(req),
  iosReady: iosReady(),
  androidReady: androidReady(),
});

const registrationOptions = async (req, res) => {
  if (requireConfiguredPlatform(res)) return;
  const password = req.body?.password;
  if (typeof password !== "string" || password.length === 0) {
    return res.status(400).json({ error: "Current password is required" });
  }
  try {
    const user = await User.findById(req.user._id);
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: "Current password is incorrect" });
    }
    const rpID = resolveRpId(req);
    const options = await generateRegistrationOptions({
      rpName: "Harmony",
      rpID,
      userID: Buffer.from(String(user._id), "hex"),
      userName: user.email,
      userDisplayName: user.nickname || user.username,
      attestationType: "none",
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
      },
      excludeCredentials: (user.passkeys || []).map((passkey) => ({
        id: passkey.credentialId,
      })),
    });
    const flowId = await saveChallenge("registration", options.challenge, user._id);
    return res.status(200).json({ flowId, options });
  } catch (error) {
    console.error("Passkey registration options error:", error);
    return res.status(500).json({ error: "Server error" });
  }
};

const registrationVerify = async (req, res) => {
  if (requireConfiguredPlatform(res)) return;
  const { flowId, credential } = req.body || {};
  if (!credentialIdIsValid(credential?.id) || !credential?.response) {
    return res.status(400).json({ error: "Valid passkey response required" });
  }
  try {
    const flow = await consumeChallenge(flowId, "registration", req.user._id);
    if (!flow) return res.status(400).json({ error: "Passkey challenge expired or already used" });

    const rpID = resolveRpId(req);
    const origins = expectedOrigins(req);

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: {
          ...credential,
          type: "public-key",
          rawId: credential.rawId || credential.id,
          clientExtensionResults: credential.clientExtensionResults || {},
        },
        expectedChallenge: flow.challenge,
        expectedOrigin: origins,
        expectedRPID: rpID,
        requireUserVerification: true,
      });
    } catch {
      return res.status(400).json({ error: "Passkey registration failed" });
    }
    if (!verification.verified) {
      return res.status(400).json({ error: "Passkey registration failed" });
    }
    const passkey = verification.registrationInfo.credential;
    if (passkey.id !== credential.id) {
      return res.status(400).json({ error: "Passkey credential mismatch" });
    }
    const result = await User.updateOne(
      {
        _id: req.user._id,
        isVerified: true,
        status: { $in: [1, 2] },
        "passkeys.credentialId": { $ne: passkey.id },
      },
      {
        $push: {
          passkeys: {
            credentialId: passkey.id,
            publicKey: Buffer.from(passkey.publicKey).toString("base64url"),
            counter: passkey.counter,
          },
        },
      }
    );
    if (result.modifiedCount !== 1) {
      return res.status(409).json({ error: "Passkey already registered or account unavailable" });
    }
    return res.status(201).json({ message: "Passkey registered", credentialId: passkey.id });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: "Passkey already registered" });
    }
    console.error("Passkey registration error:", error);
    return res.status(500).json({ error: "Server error" });
  }
};

const authenticationOptions = async (req, res) => {
  if (requireConfiguredPlatform(res)) return;
  try {
    const rpID = resolveRpId(req);
    // No username is needed: the authenticator can offer discoverable passkeys.
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "required",
    });
    const flowId = await saveChallenge("authentication", options.challenge);
    return res.status(200).json({ flowId, options });
  } catch (error) {
    console.error("Passkey authentication options error:", error);
    return res.status(500).json({ error: "Server error" });
  }
};

const authenticationVerify = async (req, res) => {
  if (requireConfiguredPlatform(res)) return;
  const { flowId, credential } = req.body || {};
  if (!credentialIdIsValid(credential?.id) || !credential?.response) {
    return res.status(400).json({ error: "Valid passkey response required" });
  }
  try {
    const flow = await consumeChallenge(flowId, "authentication");
    if (!flow) return res.status(400).json({ error: "Passkey challenge expired or already used" });

    const user = await User.findOne({ "passkeys.credentialId": credential.id });
    const passkey = user?.passkeys?.find((item) => item.credentialId === credential.id);
    if (!user || !passkey || !user.isVerified || ![1, 2].includes(user.status)) {
      return res.status(401).json({ error: "Passkey sign-in failed" });
    }

    const rpID = resolveRpId(req);
    const origins = expectedOrigins(req);

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: {
          ...credential,
          type: "public-key",
          rawId: credential.rawId || credential.id,
          clientExtensionResults: credential.clientExtensionResults || {},
        },
        expectedChallenge: flow.challenge,
        expectedOrigin: origins,
        expectedRPID: rpID,
        credential: {
          id: passkey.credentialId,
          publicKey: new Uint8Array(Buffer.from(passkey.publicKey, "base64url")),
          counter: passkey.counter,
        },
        requireUserVerification: true,
      });
    } catch {
      return res.status(401).json({ error: "Passkey sign-in failed" });
    }
    if (!verification.verified) {
      return res.status(401).json({ error: "Passkey sign-in failed" });
    }
    // Compare-and-set prevents a concurrent request from overwriting a newer counter.
    const updated = await User.updateOne(
      {
        _id: user._id,
        isVerified: true,
        status: { $in: [1, 2] },
        passkeys: { $elemMatch: { credentialId: passkey.credentialId, counter: passkey.counter } },
      },
      { $set: { "passkeys.$.counter": verification.authenticationInfo.newCounter } }
    );
    // Synced passkeys commonly keep a counter of zero, so a matched update is
    // valid even when MongoDB has no changed value to write.
    if (updated.matchedCount !== 1) {
      return res.status(401).json({ error: "Passkey sign-in failed" });
    }
    return res.status(200).json(issueLoginResponse(user));
  } catch (error) {
    console.error("Passkey authentication error:", error);
    return res.status(500).json({ error: "Server error" });
  }
};

const listPasskeys = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("passkeys").lean();
    return res.status(200).json({
      passkeys: (user?.passkeys || []).map((passkey) => ({
        credentialId: passkey.credentialId,
        createdAt: passkey.createdAt,
      })),
    });
  } catch (error) {
    console.error("List passkeys error:", error);
    return res.status(500).json({ error: "Server error" });
  }
};

const deletePasskey = async (req, res) => {
  const credentialId = req.params.credentialId;
  const password = req.body?.password;
  if (!credentialIdIsValid(credentialId) || typeof password !== "string") {
    return res.status(400).json({ error: "Passkey ID and current password required" });
  }
  try {
    const user = await User.findById(req.user._id);
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: "Current password is incorrect" });
    }
    const result = await User.updateOne(
      { _id: user._id, "passkeys.credentialId": credentialId },
      { $pull: { passkeys: { credentialId } } }
    );
    if (result.modifiedCount !== 1) {
      return res.status(404).json({ error: "Passkey not found" });
    }
    return res.status(200).json({ message: "Passkey removed" });
  } catch (error) {
    console.error("Delete passkey error:", error);
    return res.status(500).json({ error: "Server error" });
  }
};

module.exports = {
  publicConfig,
  registrationOptions,
  registrationVerify,
  authenticationOptions,
  authenticationVerify,
  listPasskeys,
  deletePasskey,
};