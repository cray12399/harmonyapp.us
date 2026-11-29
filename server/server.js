console.log("TEST LOG: Server file is actively executing!");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const passkeyRoutes = require("./routes/passkeyRoutes");
const userRoutes = require("./routes/userRoutes");
const friendRoutes = require("./routes/friendRoutes");
const { requireAuth, requireAdmin } = require("./middleware/authMiddleware");
const socketAuth = require("./middleware/socketAuth");
const { initializeRealtime } = require("./services/realtimeService");
const createAdminRouter = require("./routes/adminRoutes");
const createConversationRouter = require("./routes/conversationRoutes");
const app = express();
app.set("trust proxy", "loopback");
const server = http.createServer(app);
const allowedOrigins = [
  "https://harmonyapp.us",
  "http://localhost:5173",
  "http://localhost:3000",
  "http://localhost:8081",
];

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
  },
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;

    callback(
      null,
      !origin || allowedOrigins.includes(origin)
    );
  },
});
io.use(socketAuth);

app.use(cors());
app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/auth/passkeys", passkeyRoutes);
app.use("/api/users", userRoutes);
app.use("/api/friends", friendRoutes);
app.use("/api/admin", createAdminRouter({ requireAuth, requireAdmin }));
app.use("/api/conversations", createConversationRouter({ requireAuth }));

app.get("/api/ping", (req, res) => {
  res.status(200).json({
    message: "Harmony API is running",
  });
});

const PORT = process.env.PORT || 4000;

const startServer = async () => {
  await connectDB();

  initializeRealtime(io);

  server.listen(PORT, () => {
    console.log(`Harmony API running on port ${PORT}`);
  });
};

// Importing the app for tests must not connect to the production database.
if (require.main === module) {
  startServer();
}

module.exports = app;
