import { nanoid } from 'nanoid';

const MAX_ROOMS = 10;

/** @type {Map<string, RoomState>} */
const rooms = new Map();

/**
 * @typedef {{ name: string, pressedAt: number|null }} Participant
 * @typedef {{
 *   roomId: string,
 *   hostSocketId: string|null,
 *   hostToken: string,
 *   createdAt: number,
 *   participants: Map<string, Participant>,
 *   pressOrder: string[],
 *   isLocked: boolean,
 * }} RoomState
 */

/**
 * 部屋を作成する。上限超過時は最古の部屋を削除して evictedRoomId を返す。
 * @returns {{ roomId: string, hostToken: string, evictedRoomId: string|null }}
 */
export function createRoom() {
  let evictedRoomId = null;

  if (rooms.size >= MAX_ROOMS) {
    evictedRoomId = rooms.keys().next().value;
    rooms.delete(evictedRoomId);
  }

  const roomId    = nanoid(8);
  const hostToken = nanoid(24);

  rooms.set(roomId, {
    roomId,
    hostSocketId: null,
    hostToken,
    createdAt: Date.now(),
    participants: new Map(),
    pressOrder: [],
    isLocked: false,
  });

  return { roomId, hostToken, evictedRoomId };
}

/**
 * ホストとして入室する。
 * @param {string} roomId
 * @param {string} socketId
 * @param {string} hostToken
 */
export function joinAsHost(roomId, socketId, hostToken) {
  const room = rooms.get(roomId);
  if (!room) return { ok: false, error: 'room_not_found' };
  if (room.hostToken !== hostToken) return { ok: false, error: 'invalid_token' };

  room.hostSocketId = socketId;

  return {
    ok: true,
    participants: getParticipantsList(room),
    pressOrder: getPressOrderList(room),
  };
}

/**
 * 参加者として入室する。
 * @param {string} roomId
 * @param {string} socketId
 * @param {string|undefined} name
 */
export function joinRoom(roomId, socketId, name) {
  const room = rooms.get(roomId);
  if (!room) return { ok: false, error: 'room_not_found' };

  const trimmed = name?.trim() ?? '';
  if (!trimmed) return { ok: false, error: 'name_required' };

  for (const p of room.participants.values()) {
    if (p.name === trimmed) return { ok: false, error: 'name_taken' };
  }

  room.participants.set(socketId, { name: trimmed, pressedAt: null });

  return {
    ok: true,
    name: trimmed,
    participants: getParticipantsList(room),
    pressOrder: getPressOrderList(room),
  };
}

/**
 * ボタンを押す。押せた場合は更新後の pressOrder を返し、押せない場合は null を返す。
 * @param {string} roomId
 * @param {string} socketId
 * @returns {{ name: string, rank: number }[]|null}
 */
export function pressButton(roomId, socketId) {
  const room = rooms.get(roomId);
  if (!room) return null;

  const p = room.participants.get(socketId);
  if (!p || p.pressedAt !== null) return null;

  p.pressedAt = Date.now();
  room.pressOrder.push(socketId);

  return getPressOrderList(room);
}

/**
 * ラウンドをリセットする。ホスト以外が呼んだ場合は false を返す。
 * @param {string} roomId
 * @param {string} socketId
 */
export function resetRound(roomId, socketId) {
  const room = rooms.get(roomId);
  if (!room || room.hostSocketId !== socketId || room.isLocked) return false;

  room.isLocked = true;
  for (const p of room.participants.values()) {
    p.pressedAt = null;
  }
  room.pressOrder = [];
  room.isLocked = false;

  return true;
}

/**
 * ソケットが切断したとき、そのソケットを部屋から取り除く。
 * @param {string} socketId
 * @param {string} roomId - socket.data.roomId から渡す
 * @returns {{ roomId: string, name: string|null, wasHost: boolean }|null}
 */
export function removeSocket(socketId, roomId) {
  const room = rooms.get(roomId);
  if (!room) return null;

  const isHost        = room.hostSocketId === socketId;
  const isParticipant = room.participants.has(socketId);

  if (!isHost && !isParticipant) return null;

  let name = null;

  if (isHost) {
    room.hostSocketId = null;
  }

  if (isParticipant) {
    name = room.participants.get(socketId).name;
    room.participants.delete(socketId);
    room.pressOrder = room.pressOrder.filter(id => id !== socketId);
  }

  return { roomId, name, wasHost: isHost };
}

// ── 内部ヘルパー ──────────────────────────────────────────────────────────

function getParticipantsList(room) {
  return Array.from(room.participants.values()).map(p => ({
    name: p.name,
    pressed: p.pressedAt !== null,
  }));
}

function getPressOrderList(room) {
  return room.pressOrder.map((id, i) => ({
    name: room.participants.get(id)?.name ?? '(退出済)',
    rank: i + 1,
  }));
}
