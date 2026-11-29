const mongoose = require("mongoose");

const passkeyChallengeSchema = new mongoose.Schema({
  flowId: { type: String, required: true, unique: true },
  challenge: { type: String, required: true },
  type: { type: String, enum: ["registration", "authentication"], required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  expiresAt: { type: Date, required: true },
});

passkeyChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("PasskeyChallenge", passkeyChallengeSchema);
