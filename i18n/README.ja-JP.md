# Vela — ローカルで起動する

プロジェクトのルートで Node.js 22.24.0 と npm を使用します。公開レジストリから Vela をインストールしないでください。

空いているポートと新しい `DATA_DIR` を使用してください。URL、キー、モデルを変更する前にクライアント設定をバックアップしてください。

```sh
npm install
npm run build
npm start
```

- [ダッシュボード](http://127.0.0.1:20127/dashboard) · API: `http://127.0.0.1:20127/v1`
- [エージェントプロファイル](http://127.0.0.1:20127/dashboard/agent-profiles) · `AGENTS.md` + System Prompt
- [日本語マニュアル](../gitbook/content/ja/index.md) · [English](../README.md) · [MIT](../LICENSE)
