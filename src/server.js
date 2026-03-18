import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as rm from './roomManager.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT      = process.env.PORT ?? 4000;

const app        = express();
const httpServer = createServer(app);
const io         = new Server(httpServer);

// ホスト切断から host_left 通知までの猶予タイマー（リロード誤検知防止）
const hostLeftTimers = new Map(); // roomId → TimeoutId

// ── 静的ファイル配信 ──────────────────────────────────────────────────────
app.use(express.static(join(__dirname, 'public')));

// /room/:roomId は room.html を返す（クライアントサイドでIDを読む）
app.get('/room/:roomId', (_req, res) =>
  res.sendFile(join(__dirname, 'public', 'room.html'))
);

// ── Socket.io ─────────────────────────────────────────────────────────────
io.on('connection', (socket) => {

  // ---- 部屋を作る --------------------------------------------------------
  socket.on('create_room', (callback) => {
    const { roomId, hostToken, evictedRoomId } = rm.createRoom();

    if (evictedRoomId) {
      io.to(evictedRoomId).emit('room_closed', { reason: 'evicted' });
    }

    callback({ roomId, hostToken });
  });

  // ---- ホストとして入室 ---------------------------------------------------
  socket.on('join_as_host', ({ roomId, hostToken }, callback) => {
    // 再接続の場合は host_left 通知のタイマーをキャンセル
    if (hostLeftTimers.has(roomId)) {
      clearTimeout(hostLeftTimers.get(roomId));
      hostLeftTimers.delete(roomId);
    }

    const result = rm.joinAsHost(roomId, socket.id, hostToken);
    if (!result.ok) { callback(result); return; }

    socket.join(roomId);
    socket.data.roomId = roomId;

    callback({ ok: true, participants: result.participants, pressOrder: result.pressOrder });
  });

  // ---- 参加者として入室 ---------------------------------------------------
  socket.on('join_room', ({ roomId, name }, callback) => {
    const result = rm.joinRoom(roomId, socket.id, name);
    if (!result.ok) { callback(result); return; }

    socket.join(roomId);
    socket.data.roomId = roomId;

    // 既存メンバーに新規参加を通知（自分自身には送らない）
    socket.to(roomId).emit('participant_joined', { name: result.name });

    callback({
      ok: true,
      isHost: false,
      participants: result.participants,
      pressOrder: result.pressOrder,
    });
  });

  // ---- ボタンを押す -------------------------------------------------------
  socket.on('press_button', () => {
    const { roomId } = socket.data;
    if (!roomId) return;

    const pressOrder = rm.pressButton(roomId, socket.id);
    if (!pressOrder) return;

    io.to(roomId).emit('button_pressed', { pressOrder });
  });

  // ---- ラウンドリセット ---------------------------------------------------
  socket.on('reset_round', () => {
    const { roomId } = socket.data;
    if (!roomId) return;

    if (rm.resetRound(roomId, socket.id)) {
      io.to(roomId).emit('round_reset');
    }
  });

  // ---- 切断 --------------------------------------------------------------
  socket.on('disconnect', () => {
    const { roomId } = socket.data;
    if (!roomId) return;

    const result = rm.removeSocket(socket.id, roomId);
    if (!result) return;

    const { name, wasHost } = result;

    if (wasHost) {
      // 5秒の猶予を設ける（リロードによる誤検知を防ぐ）
      const timer = setTimeout(() => {
        hostLeftTimers.delete(roomId);
        io.to(roomId).emit('host_left');
      }, 5000);
      hostLeftTimers.set(roomId, timer);
    } else if (name) {
      io.to(roomId).emit('participant_left', { name });
    }
  });
});

// ── 起動 ─────────────────────────────────────────────────────────────────
httpServer.listen(PORT, () => {
  console.log(`Quiz Buzzer server running on http://localhost:${PORT}`);
});
