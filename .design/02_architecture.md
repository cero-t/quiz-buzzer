# アーキテクチャ設計

## 技術スタック

| レイヤー | 技術 | 理由 |
|---|---|---|
| バックエンド | Node.js (LTS) + Express | 枯れていて情報が多い |
| リアルタイム通信 | Socket.io | WebSocket + フォールバック自動処理、ルーム機能が内蔵 |
| フロントエンド | バニラ HTML / CSS / JS | ビルドステップ不要、シンプルに保つ |
| 状態管理 | オンメモリ (Map) | 永続化不要。部屋は使い捨て |
| デプロイ | Fly.io (Tokyo / nrt リージョン) | 無料枠で常時起動 |

## ディレクトリ構成

```
quiz-buzzer/
├── .design/               # 設計ドキュメント（本フォルダ）
├── fly.toml               # Fly.io 設定
├── Dockerfile             # コンテナ定義
├── package.json
├── src/
│   ├── server.js          # Express + Socket.io サーバー
│   ├── roomManager.js     # 部屋の状態管理ロジック
│   └── public/            # 静的ファイル (Express で配信)
│       ├── index.html     # トップページ（部屋作成）
│       ├── room.html      # 部屋ページ（ホスト・参加者共通）
│       ├── style.css
│       ├── client.js      # Socket.io クライアント
│       └── (audio ファイル不要: Web Audio API で生成)
└── .gitignore
```

## データフロー概略

```
Browser (Socket.io client)
    │
    │  WebSocket (Socket.io)
    ▼
src/server.js
    │  roomId をキーに
    ▼
src/roomManager.js  ←→  Map<roomId, RoomState> (オンメモリ)
```

## 状態管理（オンメモリ）

サーバー再起動で全部屋がリセットされる仕様とする（仲間内利用のため許容）。

### 部屋数の上限

メモリリーク防止のため、**同時に保持できる部屋は最大 10 個**とする。
11 個目が作成されたとき、最も古い部屋（作成日時が最も早いもの）を自動削除する。

```js
// roomManager 内部の管理構造
rooms: Map<roomId, RoomState>  // 挿入順を保持する Map を利用
// → rooms.keys().next() で最古の roomId を取得して削除

const MAX_ROOMS = 10;
```

### RoomState の構造

```js
{
  roomId: string,         // ランダム生成 (nanoid 8文字)
  hostSocketId: string,   // 部屋作成者のソケットID（不在時は null）
  createdAt: number,      // 作成タイムスタンプ（最古部屋の特定に使用）
  participants: Map<socketId, { name: string, pressedAt: number | null }>,
  pressOrder: string[],   // 押した順の socketId 配列
  isLocked: boolean,      // リセット中の二重送信防止用
}
```

## ネットワーク構成（Fly.io）

```
Internet
    │ HTTPS (443)
    ▼
Fly.io Edge (TLS 終端)
    │ HTTP (8080)
    ▼
fly machine (1台 / shared-cpu-1x / 256MB)
    └─ Node.js process (port 8080)
```

- WebSocket のアップグレードは Fly.io が自動でプロキシする
- スティッキーセッション: Fly.io はデフォルトで同一マシンへのルーティングを行うため、
  シングルマシン構成では問題なし
- スケールアウト時は Redis アダプター（socket.io-redis）で対応可能だが、
  現時点では不要
