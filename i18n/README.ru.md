# Vela — Локальный запуск

Из корня проекта с Node.js 22.24.0 и npm. Не устанавливайте Vela из публичного реестра.

Выберите свободный порт и новый каталог `DATA_DIR`. Сохраните настройки клиента перед изменением адреса, ключа и модели.

```sh
npm install
npm run build
npm start
```

- [Панель управления](http://127.0.0.1:20127/dashboard) · API: `http://127.0.0.1:20127/v1`
- [Профили агентов](http://127.0.0.1:20127/dashboard/agent-profiles) · `AGENTS.md` + System Prompt
- [Руководство на английском](../gitbook/content/en/index.md) · [English](../README.md) · [MIT](../LICENSE)
