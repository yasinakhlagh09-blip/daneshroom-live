'use strict';

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }

  next();
});
app.get('/', (req, res) => {
  res.json({
    name: 'Daneshroom',
    status: 'online'
  });
});

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const rooms = new Map();
const TEACHER_PIN = process.env.TEACHER_PIN || '12345';
const PORT = process.env.PORT || 3000;

io.on('connection', socket => {

  socket.on('room:join', (payload = {}, ack = () => {}) => {
    const code = String(payload.roomCode || '').toLowerCase();
    const user = payload.user || {};

    const role = user.role === 'teacher' ? 'teacher' : 'guest';

    if (!code || !user.name) {
      return ack({ ok: false });
    }

    if (role === 'teacher' &&
        String(payload.teacherPin || '') !== TEACHER_PIN) {
      return ack({ ok: false, error: 'رمز استاد اشتباه است.' });
    }

    const room = `class:${code}`;

    const peers = [...(rooms.get(room)?.values() || [])];

    socket.join(room);
    socket.data.room = room;

    socket.data.user = {
      userId: socket.id,
      name: String(user.name).slice(0, 60),
      role
    };

    if (!rooms.has(room)) {
      rooms.set(room, new Map());
    }

    rooms.get(room).set(socket.id, {
      socketId: socket.id,
      user: socket.data.user
    });

    socket.to(room).emit('room:peer-joined', {
      socketId: socket.id,
      user: socket.data.user
    });

    ack({ ok: true, peers });
  });

  socket.on('room:event', payload => {
    const room = socket.data.room;

    if (!room || !payload) return;

    socket.to(room).emit('room:event', {
      ...payload,
      senderId: socket.id,
      senderName: socket.data.user?.name
    });
  });

  socket.on('rtc:signal', payload => {
    const target = io.sockets.sockets.get(payload?.to);

    if (!target || target.data.room !== socket.data.room) return;

    target.emit('rtc:signal', {
      from: socket.id,
      description: payload.description,
      candidate: payload.candidate
    });
  });

  socket.on('disconnect', () => {
    const room = socket.data.room;
    if (!room) return;

    rooms.get(room)?.delete(socket.id);

    socket.to(room).emit('room:peer-left', {
      socketId: socket.id
    });
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Daneshroom server started on port ' + PORT);
});
