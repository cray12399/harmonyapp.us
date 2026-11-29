const mongoose = require("mongoose");

const passkeySchema = new mongoose.Schema({
  credentialId: { type: String, required: true },
  // Base64URL-encoded COSE public key; the private key never reaches the server.
  publicKey: { type: String, required: true },
  counter: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },

  nickname: {
    type: String,
    required: true,
    default: function () {
      return this.username;
    },
    trim: true,
    minlength: 1,
    maxlength: 32,
  },

  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },

  passwordHash: {
    type: String,
    required: true,
  },

  passkeys: { type: [passkeySchema], default: [] },

  isVerified: {
    type: Boolean,
    default: false,
  },

  status: {
    type: Number,
    default: 1,
  },

  avatar: {
    type: String,
    default: "",
    trim: true,
    maxlength: 2048,
  },

  statusMessage: {
    type: String,
    default: "",
    trim: true,
    maxlength: 200,
  },

  authCode: {
    type: String,
  },

  authCodeExpires: {
    type: Date,
    default: null,
  },

  authCodeLastSentAt: {
    type: Date,
    default: null,
  },

  resetPasswordCode: {
    type: String,
    select: false,
  },

  resetPasswordExpires: {
    type: Date,
    select: false,
  },

  resetPasswordLastSentAt: {
    type: Date,
    default: null,
  },

  resetPasswordAttempts: {
    type: Number,
    default: 0,
  },

 resetPasswordLockedUntil: {
    type: Date,
    default: null,
  },

  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Credential IDs must not belong to two accounts. The controller also checks
// for duplicates within one user's passkeys array.
userSchema.index(
  { "passkeys.credentialId": 1 },
  { unique: true, partialFilterExpression: { "passkeys.credentialId": { $type: "string" } } }
);

module.exports = mongoose.model("User", userSchema);
