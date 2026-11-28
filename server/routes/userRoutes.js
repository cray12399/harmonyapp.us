
const express = require("express");
const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const { searchUsers } = require("../controllers/userController");

const {
  blockUser,
  unblockUser,
  listBlockedUsers,
} = require("../controllers/blockController");

router.get("/search", authMiddleware, searchUsers);

router.post("/block", authMiddleware, blockUser);
router.delete("/block/:userId", authMiddleware, unblockUser);
router.get("/blocked", authMiddleware, listBlockedUsers);

module.exports = router;
