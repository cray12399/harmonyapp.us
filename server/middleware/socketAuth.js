const { requireAuth } = require("./authMiddleware");

const socketAuth = async (socket, next) => {
  const token = socket.handshake.auth?.token;

  if (typeof token !== "string" || !token) {
    return next(new Error("Authentication token required"));
  }

  const req = {
    headers: {
      authorization: `Bearer ${token}`,
    },
  };

  const res = {
    status() {
      return this;
    },
    json(body) {
      return next(new Error(body.error || "Authentication failed"));
    },
  };

  await requireAuth(req, res, () => {
    socket.data.user = req.user;
    socket.data.tokenHash = req.tokenHash;
    socket.data.tokenExpiresAt = req.tokenExpiresAt;

    return next();
  });
};

module.exports = socketAuth;
