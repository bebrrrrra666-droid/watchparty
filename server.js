const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.static(path.join(__dirname, 'public')));

const rooms = new Map();

function getRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      videoUrl: '',
      currentTime: 0,
      isPlaying: false,
      users: new Map()
    });
  }
  return rooms.get(roomId);
}

function broadcastUsers(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  io.to(roomId).emit('room:users', Array.from(room.users.values()));
}

io.on('connection', (socket) => {
  let currentRoomId = null;

  socket.on('room:join', ({ roomId, user }) => {
    currentRoomId = roomId || 'default';
    socket.join(currentRoomId);

    const room = getRoom(currentRoomId);
    const userInfo = {
      id: socket.id,
      name: user?.name || 'Гость',
      avatar: user?.avatar || ''
    };
    room.users.set(socket.id, userInfo);

    socket.emit('room:state', {
      videoUrl: room.videoUrl,
      currentTime: room.currentTime,
      isPlaying: room.isPlaying
    });

    io.to(currentRoomId).emit('chat:system', `${userInfo.name} зашёл в комнату`);
    broadcastUsers(currentRoomId);
  });

  socket.on('video:change', ({ url }) => {
    if (!currentRoomId) return;
    const room = getRoom(currentRoomId);
    room.videoUrl = url;
    room.currentTime = 0;
    room.isPlaying = false;

    socket.to(currentRoomId).emit('video:change', { url });
    const user = room.users.get(socket.id);
    io.to(currentRoomId).emit('chat:system', `${user?.name || 'Кто-то'} сменил видео`);
  });

  socket.on('video:play', ({ currentTime }) => {
    if (!currentRoomId) return;
    const room = getRoom(currentRoomId);
    room.isPlaying = true;
    room.currentTime = currentTime ?? room.currentTime;
    socket.to(currentRoomId).emit('video:play', { currentTime: room.currentTime });
  });

  socket.on('video:pause', ({ currentTime }) => {
    if (!currentRoomId) return;
    const room = getRoom(currentRoomId);
    room.isPlaying = false;
    room.currentTime = currentTime ?? room.currentTime;
    socket.to(currentRoomId).emit('video:pause', { currentTime: room.currentTime });
  });

  socket.on('video:seek', ({ currentTime }) => {
    if (!currentRoomId) return;
    const room = getRoom(currentRoomId);
    room.currentTime = currentTime;
    socket.to(currentRoomId).emit('video:seek', { currentTime });
  });

  socket.on('video:sync', ({ currentTime, isPlaying }) => {
    if (!currentRoomId) return;
    const room = getRoom(currentRoomId);
    room.currentTime = currentTime;
    room.isPlaying = isPlaying;
    socket.to(currentRoomId).emit('video:sync', { currentTime, isPlaying });

    const user = room.users.get(socket.id);
    io.to(currentRoomId).emit('chat:system', `${user?.name || 'Кто-то'} синхронизировал всех`);
  });

  socket.on('chat:message', ({ text }) => {
    if (!currentRoomId || !text?.trim()) return;
    const room = getRoom(currentRoomId);
    const user = room.users.get(socket.id);
    io.to(currentRoomId).emit('chat:message', {
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      user: user || { name: 'Гость' },
      text: text.trim(),
      time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    });
  });

  socket.on('chat:reaction', ({ emoji }) => {
    if (!currentRoomId || !emoji) return;
    io.to(currentRoomId).emit('chat:reaction', { emoji });
  });

  socket.on('disconnect', () => {
    if (!currentRoomId) return;
    const room = rooms.get(currentRoomId);
    if (!room) return;

    const user = room.users.get(socket.id);
    room.users.delete(socket.id);
    broadcastUsers(currentRoomId);

    if (user) {
      io.to(currentRoomId).emit('chat:system', `${user.name} вышел`);
    }
    if (room.users.size === 0) {
      rooms.delete(currentRoomId);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
});
