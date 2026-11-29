
const mongoose = require("mongoose");
const User = require("../models/User");
const Block = require("../models/Block");
const Friendship = require("../models/Friendship");
const { emitToUsers } = require("../services/realtimeService");

// POST /api/users/block
const blockUser = async (req, res) => {
  const userId = req.user?.userId;
  const { userId: targetId } = req.body ?? {};

  if (!userId) {
    return res.status(401).json({
      error: "Authentication required",
    });
  }

  if (
    typeof targetId !== "string" ||
    !mongoose.isValidObjectId(targetId)
  ) {
    return res.status(400).json({
      error: "Valid user ID required",
    });
  }

  if (userId.toLowerCase() === targetId.toLowerCase()) {
    return res.status(400).json({
      error: "You cannot block yourself",
    });
  }

  try {
    const target = await User.exists({ _id: targetId });

    if (!target) {
      return res.status(404).json({
        error: "User not found",
      });
    }

    const pairKey = [
      userId.toLowerCase(),
      targetId.toLowerCase(),
    ].sort().join(":");

    const block = await mongoose.connection.transaction(
      async (session) => {
        const [createdBlock] = await Block.create(
          [{
            blocker: userId,
            blocked: targetId,
          }],
          { session }
        );

        // Remove existing friendship or pending request.
        await Friendship.deleteOne(
          { pairKey },
          { session }
        );

        return createdBlock;
      }
    );

    try {
      await emitToUsers(
        [userId, targetId],
        "friends:updated",
        {}
      );
    } catch (error) {
      console.error("Real-time friend update failed:", error);
    }

    return res.status(201).json({
      message: "User blocked",
      block,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        error: "User is already blocked",
      });
    }

    console.error("Block user error:", error.message);

    return res.status(500).json({
      error: "Server error",
    });
  }
};

// DELETE /api/users/block/:userId
const unblockUser = async (req, res) => {
  const userId = req.user?.userId;
  const targetId = req.params.userId;

  if (!userId) {
    return res.status(401).json({
      error: "Authentication required",
    });
  }

  if (!mongoose.isValidObjectId(targetId)) {
    return res.status(400).json({
      error: "Valid user ID required",
    });
  }

  try {
    const block = await Block.findOneAndDelete({
      blocker: userId,
      blocked: targetId,
    });

    if (!block) {
      return res.status(404).json({
        error: "Blocked user not found",
      });
    }

    return res.status(200).json({
      message: "User unblocked",
    });
  } catch (error) {
    console.error("Unblock user error:", error.message);

    return res.status(500).json({
      error: "Server error",
    });
  }
};

// GET /api/users/blocked
const listBlockedUsers = async (req, res) => {
  const userId = req.user?.userId;

  if (!userId) {
    return res.status(401).json({
      error: "Authentication required",
    });
  }

  try {
    const blocks = await Block.find({
      blocker: userId,
    })
      .populate(
        "blocked",
        "_id username nickname avatar status statusMessage"
      )
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      blockedUsers: blocks
        .filter((block) => block.blocked)
        .map((block) => ({
          blockId: block._id,
          user: block.blocked,
          createdAt: block.createdAt,
        })),
    });
  } catch (error) {
    console.error("List blocked users error:", error.message);

    return res.status(500).json({
      error: "Server error",
    });
  }
};

module.exports = {
  blockUser,
  unblockUser,
  listBlockedUsers,
};
