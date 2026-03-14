const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const GameRoom = require('./server/GameRoom');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname, 'public')));

// Room management
const rooms = new Map();

function getOrCreatePublicRoom(mode) {
  // Find a public room with this mode that isn't full and hasn't started
  for (const [id, room] of rooms) {
    if (room.mode === mode && !room.started && room.players.size < 8 && !room.isPrivate) {
      return room;
    }
  }
  const room = new GameRoom(uuidv4(), mode, false);
  rooms.set(room.id, room);
  return room;
}

wss.on('connection', (ws) => {
  ws.id = uuidv4();
  ws.alive = true;

  ws.on('pong', () => { ws.alive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {
      case 'join_public': {
        const mode = msg.mode || 'ffa';
        const room = getOrCreatePublicRoom(mode);
        room.addPlayer(ws, msg.name || 'Player', msg.ability || 'impel', msg.weapons || [], msg.skin || 0, msg.team || null);
        ws.roomId = room.id;
        break;
      }
      case 'create_private': {
        const room = new GameRoom(uuidv4(), msg.mode || 'ffa', true);
        rooms.set(room.id, room);
        room.addPlayer(ws, msg.name || 'Player', msg.ability || 'impel', msg.weapons || [], msg.skin || 0, msg.team || null);
        ws.roomId = room.id;
        ws.send(JSON.stringify({ type: 'room_created', roomId: room.id }));
        break;
      }
      case 'join_private': {
        const room = rooms.get(msg.roomId);
        if (!room) { ws.send(JSON.stringify({ type: 'error', msg: 'Room not found' })); return; }
        if (room.started && !room.isPrivate) { ws.send(JSON.stringify({ type: 'error', msg: 'Game already started' })); return; }
        room.addPlayer(ws, msg.name || 'Player', msg.ability || 'impel', msg.weapons || [], msg.skin || 0, msg.team || null);
        ws.roomId = room.id;
        break;
      }
      case 'ready': {
        const room = rooms.get(ws.roomId);
        if (room) room.setReady(ws.id, msg.ready);
        break;
      }
      case 'input': {
        const room = rooms.get(ws.roomId);
        if (room) room.handleInput(ws.id, msg);
        break;
      }
      case 'chat': {
        const room = rooms.get(ws.roomId);
        if (room && room.isPrivate) room.broadcast({ type: 'chat', from: ws.playerName || 'anon', msg: (msg.msg || '').substring(0, 100) });
        break;
      }
      case 'kick': {
        const room = rooms.get(ws.roomId);
        if (room && room.hostId === ws.id) room.kickPlayer(msg.targetId);
        break;
      }
      case 'settings': {
        const room = rooms.get(ws.roomId);
        if (room && room.hostId === ws.id && !room.started) room.applySettings(msg.settings);
        break;
      }
    }
  });

  ws.on('close', () => {
    const room = rooms.get(ws.roomId);
    if (room) {
      room.removePlayer(ws.id);
      if (room.players.size === 0) {
        room.stop();
        rooms.delete(room.id);
      }
    }
  });
});

// Heartbeat
const heartbeat = setInterval(() => {
  wss.clients.forEach(ws => {
    if (!ws.alive) return ws.terminate();
    ws.alive = false;
    ws.ping();
  });
}, 15000);

wss.on('close', () => clearInterval(heartbeat));

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`SUPREM TEAMS running on http://localhost:${PORT}`);
});
