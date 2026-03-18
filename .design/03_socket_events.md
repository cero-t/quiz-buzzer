# Socket.io イベント設計

## 凡例

- `C → S` : クライアント → サーバー
- `S → C` : サーバー → クライアント（emit / broadcast）
- `S → Room` : 部屋全員へブロードキャスト

---

## 部屋作成・入室

### `create_room` C → S
部屋を新規作成する。

```json
// 送信データ: なし
```

**サーバー処理:**
1. ランダムな `roomId`（8文字）を生成
2. 部屋数が上限（10）に達している場合、最古の部屋を削除してからその部屋の全接続に `room_closed` を emit
3. RoomState を作成、送信者を host として登録
4. Socket.io の room（`roomId`）に join

```json
// 応答 (callback)
{ "roomId": "abc12345" }
```

---

### `join_room` C → S
参加者として部屋に入る。

```json
// 送信データ
{ "roomId": "abc12345", "name": "山田太郎" }
```

**サーバー処理:**
1. `roomId` が存在するか確認
2. 名前が空でないか確認
3. 名前の重複チェック（同名は `name_taken` エラーを返す）
4. participants に追加
5. Socket.io の room に join

```json
// 応答 (callback)
{
  "ok": true,
  "isHost": false,          // ホストかどうか
  "participants": [         // 現在の参加者一覧
    { "name": "山田太郎", "pressed": false }
  ],
  "pressOrder": []          // 現在の押した順リスト
}

// エラー時
{ "ok": false, "error": "room_not_found" }
{ "ok": false, "error": "name_required" }
{ "ok": false, "error": "name_taken" }   // ← 同名が既に入室中
```

```json
// S → Room : 新規参加者を全員に通知
// event: "participant_joined"
{ "name": "山田太郎" }
```

---

## ボタン押下

### `press_button` C → S
参加者がボタンを押す。

```json
// 送信データ: なし（socket自身が誰かはサーバーが把握）
```

**サーバー処理:**
1. 既に押済み (`pressedAt !== null`) の場合は無視
2. `pressedAt` にタイムスタンプをセット
3. `pressOrder` に追加
4. 部屋全員に通知

```json
// S → Room
// event: "button_pressed"
{
  "pressOrder": [
    { "name": "山田太郎", "rank": 1 },
    { "name": "鈴木花子",  "rank": 2 }
  ]
}
```

---

## リセット

### `reset_round` C → S
ホストが「次の問題」を押す。

```json
// 送信データ: なし
```

**サーバー処理:**
1. 送信者が hostSocketId と一致するか確認（一致しない場合は無視）
2. 全参加者の `pressedAt` を null に戻す
3. `pressOrder` を空にする
4. 部屋全員に通知

```json
// S → Room
// event: "round_reset"
{}
```

---

## 切断

### `disconnect` (Socket.io 組み込み)

**サーバー処理:**
1. 切断した socketId を participants から削除
2. ホストが切断した場合はホスト不在を通知（部屋は残す）
3. 部屋全員に通知

```json
// S → Room
// event: "participant_left"
{ "name": "山田太郎" }
```

---

## サーバー → クライアント 単方向イベント

### `room_closed` S → C
部屋が強制削除されたときに、その部屋の全接続に通知する。

```json
// event: "room_closed"
{ "reason": "evicted" }   // 上限超過による強制削除
```

クライアント側はこのイベントを受け取ったらトップページへリダイレクトする。

---

## エラーコード一覧

| コード | 意味 |
|---|---|
| `room_not_found` | 指定の roomId が存在しない |
| `name_required` | 名前が空 |
| `name_taken` | その名前は既にこの部屋で使われている |
| `not_host` | ホスト専用操作を非ホストが実行 |
