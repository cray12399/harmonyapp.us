const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { requireAuth } = require("../middleware/authMiddleware");
const passkeys = require("../controllers/passkeyController");

const router = express.Router();
const rateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

router.get("/config", passkeys.publicConfig);
router.post("/registration/options", rateLimiter, requireAuth, passkeys.registrationOptions);
router.post("/registration/verify", rateLimiter, requireAuth, passkeys.registrationVerify);
router.post("/authentication/options", rateLimiter, passkeys.authenticationOptions);
router.post("/authentication/verify", rateLimiter, passkeys.authenticationVerify);
router.get("/", requireAuth, passkeys.listPasskeys);
router.delete("/:credentialId", rateLimiter, requireAuth, passkeys.deletePasskey);

module.exports = router;
