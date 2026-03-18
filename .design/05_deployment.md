# デプロイ設計（Fly.io）

## Fly.io 構成

| 項目 | 設定値 |
|---|---|
| リージョン | `nrt`（東京） |
| VM サイズ | `shared-cpu-1x` / 256MB RAM |
| 台数 | 1台（無料枠内） |
| ポート | アプリ: 8080 → 外部: 443 (HTTPS) |
| 永続ストレージ | 不要（オンメモリのみ） |

## fly.toml の概要

```toml
app = "quiz-buzzer"
primary_region = "nrt"

[build]
  dockerfile = "Dockerfile"

[http_service]
  internal_port = 8080
  force_https = true
  auto_stop_machines = "off"   # コールドスタートを防ぐ
  auto_start_machines = true
  min_machines_running = 1

[[vm]]
  size = "shared-cpu-1x"
  memory = "256mb"
```

> `auto_stop_machines = "off"` にすることでアイドル時でも起動し続け、
> イベント開始時に接続が遅くならないようにする。

## Dockerfile の概要

```dockerfile
FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src/ ./src/
EXPOSE 8080
CMD ["node", "src/server.js"]
```

## デプロイ手順

```bash
# 初回セットアップ
brew install flyctl        # or curl -L https://fly.io/install.sh | sh
fly auth login
fly launch --no-deploy     # fly.toml 生成（app名・region選択）

# デプロイ
fly deploy

# ログ確認
fly logs

# 再デプロイ（コード変更後）
fly deploy
```

## カスタムドメイン（任意）

デフォルトで `https://quiz-buzzer.fly.dev` が発行される。
独自ドメインは `fly certs add <domain>` で設定可能。

## コスト見積もり

Fly.io の無料枠（2024年現在）:
- shared-cpu-1x 256MB × 3台まで無料
- 転送量: 160GB/月まで無料

仲間内利用であれば **$0/月** の想定。
