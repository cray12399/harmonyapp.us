const User = require("../models/User");
const RevokedToken = require("../models/RevokedToken");

let io = null;

const initializeRealtime = (socketServer) => {
  io = socketServer;

  io.on("connection", (socket) => {
    const userId = String(socket.data.user._id);

    socket.join(`user:${userId}`);
  });
};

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

  const rooms = [...new Set(userIds.map(
    (id) => `user:${String(id)}`
  ))];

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

module.exports = {
  initializeRealtime,
  emitToUsers,
};
