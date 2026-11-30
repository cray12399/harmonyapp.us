const User = require("../models/User");
const RevokedToken = require("../models/RevokedToken");
const Friendship = require("../models/Friendship");

let io = null;

// userId -> Set<socket.id>
const userSockets = new Map();

function normalizeId(value) {
  if (!value) {
    return "";
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "object" && value._id) {
    return String(value._id);
  }
  return String(value);
}

function getSocketUserId(socket) {
  return normalizeId(socket?.data?.user?._id || socket?.data?.user?.id);
}

async function getAcceptedFriendIds(userId) {
  const id = normalizeId(userId);
  if (!id) {
    return [];
  }

  try {
    const friendships = await Friendship.find({
      status: 1,
      $or: [{ requester: id }, { recipient: id }],
    })
      .select("requester recipient")
      .lean();

    const friendIds = new Set();
    for (const friendship of friendships) {
      const reqId = normalizeId(friendship.requester);
      const recId = normalizeId(friendship.recipient);
      if (reqId && reqId !== id) {
        friendIds.add(reqId);
      }
      if (recId && recId !== id) {
        friendIds.add(recId);
      }
    }

    return Array.from(friendIds);
  } catch (err) {
    console.warn("Failed to load accepted friends for presence:", err);
    return [];
  }
}

function isUserOnline(userId) {
  const id = normalizeId(userId);
  const sockets = userSockets.get(id);
  return Boolean(sockets && sockets.size > 0);
}

async function getOnlineFriendIds(userId) {
  const friendIds = await getAcceptedFriendIds(userId);
  return friendIds.filter((friendId) => isUserOnline(friendId));
}

async function syncPresenceToSocket(socket) {
  const userId = getSocketUserId(socket);
  if (!userId) {
    return;
  }

  const onlineFriendIds = await getOnlineFriendIds(userId);
  socket.emit("presence:sync", { onlineUserIds: onlineFriendIds });
}

async function emitPresenceToFriends(targetUserId, eventName, payload) {
  if (!io) {
    return;
  }

  const friendIds = await getAcceptedFriendIds(targetUserId);
  if (friendIds.length === 0) {
    return;
  }

  await emitToUsers(friendIds, eventName, payload);
}

const isSocketAuthorized = async (socket) => {
  const { user, tokenHash, tokenExpiresAt } = socket.data;

  if (
    !user ||
    !tokenHash ||
    !tokenExpiresAt ||
    new Date(tokenExpiresAt).getTime() <= Date.now()
  ) {
    return false;
  }

  const account = await User.findById(user._id)
    .select("status isVerified")
    .lean();

  if (
    !account ||
    !account.isVerified ||
    ![1, 2].includes(account.status)
  ) {
    return false;
  }

  const revoked = await RevokedToken.exists({ tokenHash });

  return !revoked;
};

const emitToUsers = async (userIds, event, payload) => {
  if (!io) {
    return;
  }

  const rooms = [...new Set(userIds.map((id) => `user:${String(id)}`))];

  if (rooms.length === 0) {
    return;
  }

  const sockets = await io.in(rooms).fetchSockets();

  for (const socket of sockets) {
    if (await isSocketAuthorized(socket)) {
      socket.emit(event, payload);
    } else {
      socket.disconnect(true);
    }
  }
};

const initializeRealtime = (socketServer) => {
  io = socketServer;

  io.on("connection", (socket) => {
    void (async () => {
      const authorized = await isSocketAuthorized(socket);
      if (!authorized) {
        socket.disconnect(true);
        return;
      }

      const userId = getSocketUserId(socket);
      if (!userId) {
        socket.disconnect(true);
        return;
      }

      socket.join(`user:${userId}`);

      const existingSockets = userSockets.get(userId) || new Set();
      const wasOffline = existingSockets.size === 0;

      existingSockets.add(socket.id);
      userSockets.set(userId, existingSockets);

      await syncPresenceToSocket(socket);

      if (wasOffline) {
        await emitPresenceToFriends(userId, "presence:online", { userId });
      }

      socket.on("presence:refresh", () => {
        void syncPresenceToSocket(socket);
      });

      socket.on("disconnect", () => {
        void (async () => {
          const currentSockets = userSockets.get(userId);
          if (!currentSockets) {
            return;
          }

          currentSockets.delete(socket.id);

          if (currentSockets.size === 0) {
            userSockets.delete(userId);
            await emitPresenceToFriends(userId, "presence:offline", { userId });
          } else {
            userSockets.set(userId, currentSockets);
          }
        })();
      });
    })();
  });
};

module.exports = {
  initializeRealtime,
  emitToUsers,
  isUserOnline,
  getOnlineFriendIds,
  syncPresenceToSocket,
};