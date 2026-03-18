'use strict';

// ── 状態 ──────────────────────────────────────────────────────────────────

const roomId    = location.pathname.split('/')[2];
const hostToken = sessionStorage.getItem(`host_${roomId}`);
const isHost    = Boolean(hostToken);

let myName       = null;   // 参加者名（ホストは null）
let hasJoined    = false;  // 入室済みフラグ（再接続時の自動再入室に使う）
let participants = [];     // { name: string, pressed: boolean }[]
let pressOrder   = [];     // { name: string, rank: number }[]
let audioCtx     = null;

// ── Socket.io 接続 ────────────────────────────────────────────────────────

const socket = io();

socket.on('connect', () => {
  if (isHost) {
    joinAsHost();
  } else if (hasJoined && myName) {
    rejoinAsParticipant();
  }
  // 初回かつ参加者: モーダルが表示されているのでユーザー操作待ち
});

// ── 入室処理 ──────────────────────────────────────────────────────────────

function joinAsHost() {
  socket.emit('join_as_host', { roomId, hostToken }, (res) => {
    if (!res.ok) { showRoomNotFound(); return; }

    participants = res.participants;
    pressOrder   = res.pressOrder;

    showRoomUI(true);
    renderAll();
  });
}

function tryJoin() {
  const name = document.getElementById('nameInput').value.trim();
  if (!name) return;

  setJoinError(null);
  document.getElementById('joinBtn').disabled = true;

  socket.emit('join_room', { roomId, name }, (res) => {
    if (!res.ok) {
      document.getElementById('joinBtn').disabled = false;
      if (res.error === 'room_not_found') {
        showRoomNotFound();
      } else if (res.error === 'name_taken') {
        setJoinError('すでにその名前はこの部屋で使われています');
      } else {
        setJoinError('名前を入力してください');
      }
      return;
    }

    myName       = name;
    hasJoined    = true;
    participants = res.participants;
    pressOrder   = res.pressOrder;

    showRoomUI(false);
    renderAll();
  });
}

function rejoinAsParticipant() {
  socket.emit('join_room', { roomId, name: myName }, (res) => {
    if (!res.ok) {
      // 名前が使われているなどの理由で再入室できない場合はモーダルを再表示
      myName    = null;
      hasJoined = false;
      document.getElementById('nameModal').hidden = false;
      document.getElementById('joinBtn').disabled = false;
      return;
    }

    hasJoined    = true;
    participants = res.participants;
    pressOrder   = res.pressOrder;

    renderAll();
  });
}

// ── レンダリング ──────────────────────────────────────────────────────────

function renderAll() {
  renderPressOrder();
  renderParticipants();
  if (isHost)   renderResetBtn();
  if (!isHost)  renderBuzzer();
}

function renderResetBtn() {
  document.getElementById('resetBtn').disabled = pressOrder.length === 0;
}

function renderPressOrder() {
  const list = document.getElementById('pressOrderList');

  if (pressOrder.length === 0) {
    list.innerHTML = '<li class="empty-msg">まだ誰も押していません</li>';
    return;
  }

  list.innerHTML = pressOrder.map(({ name, rank }) => `
    <li class="press-order-item${rank === 1 ? ' rank-1' : ''}">
      <span class="rank">${rank}位</span>
      <span class="press-name">${esc(name)}</span>
    </li>
  `).join('');
}

function renderParticipants() {
  const list  = document.getElementById('participantList');
  const count = document.getElementById('participantCount');

  count.textContent = `(${participants.length}人)`;
  list.innerHTML = participants.map(({ name, pressed }) => `
    <li class="participant-item${pressed ? ' pressed' : ''}">
      <span class="dot">${pressed ? '●' : '○'}</span>
      <span class="pname">${esc(name)}</span>
      ${pressed ? '<span class="pressed-tag">押済</span>' : ''}
    </li>
  `).join('');
}

function renderBuzzer() {
  const myP     = participants.find(p => p.name === myName);
  const pressed = myP?.pressed ?? false;
  const btn     = document.getElementById('buzzerBtn');
  const label   = document.getElementById('buzzerLabel');

  btn.disabled = pressed;
  btn.classList.toggle('pressed', pressed);
  label.textContent = pressed ? '押しました！' : 'PUSH!';
}

// ── UI 表示切り替え ───────────────────────────────────────────────────────

function showRoomUI(asHost) {
  document.getElementById('nameModal').hidden = true;
  document.getElementById('roomUI').hidden    = false;

  if (asHost) {
    document.getElementById('hostBadge').hidden    = false;
    document.getElementById('hostControls').hidden = false;
    document.getElementById('hostUrlBar').hidden   = false;
    document.getElementById('roomIdSpan').hidden   = true;
    document.getElementById('roomUrlInput').value  = window.location.href;
  } else {
    document.getElementById('buzzerSection').hidden = false;
    document.getElementById('roomIdDisplay').textContent = roomId;
  }
}

function showRoomNotFound() {
  document.getElementById('nameModal').hidden    = true;
  document.getElementById('roomUI').hidden       = true;
  document.getElementById('roomNotFound').hidden = false;
}

function setJoinError(msg) {
  const el = document.getElementById('nameError');
  el.textContent = msg ?? '';
  el.hidden = !msg;
}

// ── 音声 ──────────────────────────────────────────────────────────────────

function initAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
}

function playPing() {
  try {
    // resume() を呼ぶことで iOS のセッション競合後も可能な範囲で復帰を試みる
    // 音が鳴らなくてもフラッシュ演出が主体なので、エラーは握り潰す
    audioCtx.resume().catch(() => {});
    const osc  = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.frequency.value = 880; // A5
    gain.gain.setValueAtTime(0.5, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.3);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.3);
  } catch (_) {}
}

// ── 視覚的フィードバック ──────────────────────────────────────────────────

function flashScreen() {
  const overlay = document.getElementById('flashOverlay');
  overlay.classList.remove('flash-active');
  void overlay.offsetWidth; // reflow してアニメーションをリスタート
  overlay.classList.add('flash-active');
}

// ── ユーザー操作 ──────────────────────────────────────────────────────────

document.getElementById('joinBtn').addEventListener('click', tryJoin);

document.getElementById('nameInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') tryJoin();
});

document.getElementById('buzzerBtn').addEventListener('click', () => {
  // ユーザージェスチャーのタイミングで AudioContext を初期化・再開（iOS 対策）
  initAudio();
  audioCtx.resume().catch(() => {});

  socket.emit('press_button');
});

document.getElementById('resetBtn').addEventListener('click', () => {
  socket.emit('reset_round');
});

document.getElementById('copyUrlBtn').addEventListener('click', () => {
  const input = document.getElementById('roomUrlInput');
  const btn   = document.getElementById('copyUrlBtn');
  const url   = input.value;

  const showCopied = () => {
    btn.textContent = 'コピー済！';
    btn.classList.add('copied');
    setTimeout(() => {
      btn.textContent = 'コピー';
      btn.classList.remove('copied');
    }, 2000);
  };

  // Clipboard API が使える場合（モダンブラウザ・HTTPS）
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).then(showCopied).catch(() => fallbackCopy(url, showCopied));
  } else {
    fallbackCopy(url, showCopied);
  }
});

// iOS Safari 対応フォールバック:
// readonly input では select() が効かないため一時 textarea を使う
function fallbackCopy(text, onSuccess) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0;';
  document.body.appendChild(ta);
  ta.focus();
  ta.setSelectionRange(0, text.length);
  try {
    document.execCommand('copy');
    onSuccess();
  } catch (_) {}
  document.body.removeChild(ta);
}

// ── サーバーイベント ──────────────────────────────────────────────────────

socket.on('button_pressed', ({ pressOrder: order }) => {
  pressOrder = order;

  // pressOrder から pressed 状態を導出して participants を更新
  const pressedNames = new Set(order.map(p => p.name));
  participants = participants.map(p => ({ ...p, pressed: pressedNames.has(p.name) }));

  flashScreen();
  if (audioCtx) playPing(); // AudioContext が初期化済みのときだけ鳴らす
  renderAll();
});

socket.on('round_reset', () => {
  pressOrder   = [];
  participants = participants.map(p => ({ ...p, pressed: false }));
  renderAll();
});

socket.on('participant_joined', ({ name }) => {
  if (!participants.find(p => p.name === name)) {
    participants.push({ name, pressed: false });
  }
  renderParticipants();
});

socket.on('participant_left', ({ name }) => {
  participants = participants.filter(p => p.name !== name);
  renderParticipants();
});

socket.on('host_left', () => {
  const header = document.querySelector('.room-header');
  if (header && !header.querySelector('.host-absent')) {
    const notice = document.createElement('span');
    notice.className = 'host-absent';
    notice.textContent = '⚠ ホストが退出しました';
    header.appendChild(notice);
  }
});

socket.on('room_closed', ({ reason }) => {
  const msg = reason === 'evicted'
    ? 'この部屋は新しい部屋の作成により閉じられました。'
    : 'この部屋は閉じられました。';
  alert(msg + '\nトップページに戻ります。');
  window.location.href = '/';
});

// ── ユーティリティ ────────────────────────────────────────────────────────

function esc(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
