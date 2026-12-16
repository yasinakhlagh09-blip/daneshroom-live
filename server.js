import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";

const app = express();
app.use(express.json());
app.use(express.static("public"));

app.get("/", (req, res) => {
  res.json({ name: "Daneshroom", status: "online" });
});

app.get("/health", (req, res) => {
  res.json({ ok: true });
});

const server = createServer(app);

const io = new Server(server, {
  // تصاویر اسلاید پس از اعتبارسنجی سمت کاربر می‌توانند تا ۸ مگابایت باشند.
  maxHttpBufferSize: 12 * 1024 * 1024,
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

const rooms = new Map();

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("room:join", (payload = {}, ack = () => {}) => {
    const code = String(payload.roomCode || "").toLowerCase();
    const user = payload.user || {};

    if (!code || !user.name) {
      return ack({ ok: false, error: "اطلاعات ورود ناقص است." });
    }

    const roomName = `class:${code}`;

    if (!rooms.has(roomName)) {
      rooms.set(roomName, new Map());
    }

    const room = rooms.get(roomName);

    const peers = [...room.values()];

    const currentUser = {
      socketId: socket.id,
      name: String(user.name).slice(0, 60),
      role: user.role === "teacher" ? "teacher" : "guest"
    };

    socket.join(roomName);
    socket.data.room = roomName;
    socket.data.user = currentUser;

    room.set(socket.id, currentUser);

    socket.to(roomName).emit("room:peer-joined", currentUser);

    ack({ ok: true, peers });

  });

  socket.on("room:event", (payload) => {
    if (!socket.data.room || !payload) return;

    socket.to(socket.data.room).emit("room:event", {
      ...payload,
      senderId: socket.id
    });
  });

  socket.on("disconnect", () => {
    const roomName = socket.data.room;

    if (!roomName) return;

    rooms.get(roomName)?.delete(socket.id);

    socket.to(roomName).emit("room:peer-left", {
      socketId: socket.id
    });

    console.log("User disconnected:", socket.id);
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Daneshroom server running on port ${PORT}`);
});
