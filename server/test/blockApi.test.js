const { before, after, beforeEach, test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const User = require("../models/User");
const Block = require("../models/Block");
const Friendship = require("../models/Friendship");

const {
  blockUser,
  unblockUser,
  listBlockedUsers,
} = require("../controllers/blockController");

const callerId = String(new mongoose.Types.ObjectId());
const otherId = String(new mongoose.Types.ObjectId());

let blocks = [];
let friendship;
const originals = [];

const replace = (object, name, value) => {
  originals.push([object, name, object[name]]);
  object[name] = value;
};

const response = () => ({
  statusCode: 200,
  body: null,

  status(code) {
    this.statusCode = code;
    return this;
  },

  json(body) {
    this.body = body;
    return this;
  },
});

before(() => {
  replace(User, "exists", async ({ _id }) =>
    [callerId, otherId].includes(String(_id))
      ? { _id }
      : null
  );

  replace(Block, "create", async (data) => {
    const payload = Array.isArray(data) ? data[0] : data;
    if (
      blocks.some(
        (block) =>
          block.blocker === payload.blocker &&
          block.blocked === payload.blocked
      )
    ) {
      const error = new Error("Duplicate block");
      error.code = 11000;
      throw error;
    }

    const block = {
      _id: new mongoose.Types.ObjectId(),
      ...payload,
      createdAt: new Date(),
    };

    blocks.push(block);
    return Array.isArray(data) ? [block] : block;
  });

  replace(Friendship, "deleteOne", async ({ pairKey }) => {
    const matched = friendship?.pairKey === pairKey;

    if (matched) friendship = null;

    return { deletedCount: matched ? 1 : 0 };
  });

  replace(Block, "findOneAndDelete", async (filter) => {
    const index = blocks.findIndex(
      (block) =>
        block.blocker === filter.blocker &&
        block.blocked === filter.blocked
    );

    if (index === -1) return null;

    return blocks.splice(index, 1)[0];
  });

  replace(Block, "find", ({ blocker }) => ({
    populate() { return this; },
    sort() { return this; },
    lean: async () =>
      blocks
        .filter((block) => block.blocker === blocker)
        .map((block) => ({
          ...block,
          blocked: {
            _id: block.blocked,
            username: "testuser",
          },
        })),
  }));
});

beforeEach(() => {
  blocks = [];

  friendship = {
    pairKey: [callerId, otherId].sort().join(":"),
  };
});

after(() => {
  for (const [object, name, original] of originals.reverse()) {
    object[name] = original;
  }
});

const blockRequest = (targetId = otherId) => ({
  user: { userId: callerId },
  body: { userId: targetId },
});

test("blocking a user preserves the existing friendship", async () => {
  const res = response();

  await blockUser(blockRequest(), res);

  assert.equal(res.statusCode, 201);
  assert.equal(blocks.length, 1);
  assert.ok(friendship);
});

test("duplicate blocks are rejected", async () => {
  await blockUser(blockRequest(), response());

  const res = response();
  await blockUser(blockRequest(), res);

  assert.equal(res.statusCode, 409);
  assert.equal(blocks.length, 1);
});

test("users cannot block themselves", async () => {
  const res = response();

  await blockUser(blockRequest(callerId), res);

  assert.equal(res.statusCode, 400);
  assert.equal(blocks.length, 0);
});

test("invalid user IDs are rejected", async () => {
  const res = response();

  await blockUser(blockRequest("invalid-id"), res);

  assert.equal(res.statusCode, 400);
});

test("blocking a nonexistent user returns 404", async () => {
  const res = response();

  await blockUser(
    blockRequest(String(new mongoose.Types.ObjectId())),
    res
  );

  assert.equal(res.statusCode, 404);
});

test("blocked users can be listed", async () => {
  await blockUser(blockRequest(), response());

  const res = response();

  await listBlockedUsers(
    { user: { userId: callerId } },
    res
  );

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.blockedUsers.length, 1);
  assert.equal(res.body.blockedUsers[0].user._id, otherId);
});

test("unblocking removes the block while keeping friendship", async () => {
  await blockUser(blockRequest(), response());

  const res = response();

  await unblockUser({
    user: { userId: callerId },
    params: { userId: otherId },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(blocks.length, 0);
  assert.ok(friendship);
});

test("unblocking a user who is not blocked returns 404", async () => {
  const res = response();

  await unblockUser({
    user: { userId: callerId },
    params: { userId: otherId },
  }, res);

  assert.equal(res.statusCode, 404);
});