'use strict';

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
app.use(express.json());

app.get('/', (_req, res) => {
  res.json({ name: 'Daneshroom realtime server', status: 'online' });
});

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 12 * 1024 * 1024,
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const rooms = new Map();
const roomStates = new Map();

function getRoomState(roomName) {
  if (!roomStates.has(roomName)) {
    roomStates.set(roomName, { chatLocked: false, boardLocked: false });
  }
  return roomStates.get(roomName);
}

function getTeacherPin(code) {
  return process.env[`TEACHER_PIN_${code.toUpperCase()}`] || process.env.TEACHER_PIN || '';
}

io.on('connection', socket => {
  console.log('User connected:', socket.id);

  socket.on('room:join', (payload = {}, ack = () => {}) => {
    const code = String(payload.roomCode || '').trim().toLowerCase();
    const user = payload.user || {};

    if (!code || !user.name) {
      return ack({ ok: false, error: 'اطلاعات ورود ناقص است.' });
    }

    const requestedRole = user.role === 'teacher' ? 'teacher' : 'guest';
    let verifiedRole = 'guest';

    if (requestedRole === 'teacher') {
      const expectedPin = getTeacherPin(code);
      if (!expectedPin) {
        return ack({ ok: false, error: 'رمز استاد هنوز در تنظیمات امن سرور ثبت نشده است.' });
      }
      if (String(payload.teacherPin || '') !== expectedPin) {
        return ack({ ok: false, error: 'رمز مدیریت کلاس اشتباه است.' });
      }
      verifiedRole = 'teacher';
    }

    const roomName = `class:${code}`;
    if (!rooms.has(roomName)) rooms.set(roomName, new Map());
    const room = rooms.get(roomName);
    const peers = [...room.values()];

    const currentUser = {
      name: String(user.name).slice(0, 60),
      role: verifiedRole
    };

    socket.join(roomName);
    socket.data.room = roomName;
    socket.data.user = currentUser;
    room.set(socket.id, { socketId: socket.id, user: currentUser });

    socket.to(roomName).emit('room:peer-joined', {
      socketId: socket.id,
      user: currentUser
    });

    ack({
      ok: true,
      role: verifiedRole,
      locks: getRoomState(roomName),
      peers
    });
  });

  socket.on('room:event', (payload, ack = () => {}) => {
    const roomName = socket.data.room;
    const user = socket.data.user;

    if (!roomName || !payload || typeof payload.type !== 'string' || !user) {
      return ack({ ok: false, error: 'رویداد نامعتبر است.' });
    }

    const state = getRoomState(roomName);
    const isTeacher = user.role === 'teacher';
    const type = payload.type;
    const teacherOnly = [
      'chat-lock',
      'board-lock',
      'class-meta',
      'poll-create',
      'teacher-mute-user',
      'teacher-lower-hand'
    ];

    if (teacherOnly.includes(type) && !isTeacher) {
      return ack({ ok: false, error: 'این عملیات فقط در اختیار استاد است.' });
    }
    if (type === 'chat' && state.chatLocked && !isTeacher) {
      return ack({ ok: false, error: 'گفت‌وگوی کلاس توسط استاد قفل شده است.' });
    }
    if (
      ['board-stroke', 'board-undo', 'board-clear'].includes(type) &&
      state.boardLocked &&
      !isTeacher
    ) {
      return ack({ ok: false, error: 'تخته سفید توسط استاد قفل شده است.' });
    }

    if (type === 'chat-lock') state.chatLocked = Boolean(payload.locked);
    if (type === 'board-lock') state.boardLocked = Boolean(payload.locked);

    socket.to(roomName).emit('room:event', {
      ...payload,
      senderId: socket.id
    });

    ack({ ok: true, locks: state });
  });

  socket.on('disconnect', () => {
    const roomName = socket.data.room;
    if (!roomName) return;

    rooms.get(roomName)?.delete(socket.id);
    if (rooms.get(roomName)?.size === 0) {
      rooms.delete(roomName);
      roomStates.delete(roomName);
    }

    socket.to(roomName).emit('room:peer-left', {
      socketId: socket.id
    });

    console.log('User disconnected:', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log('Daneshroom server running on port ' + PORT);
});
