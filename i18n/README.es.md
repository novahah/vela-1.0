# Vela — Guía de inicio local

Desde la raíz del proyecto, con Node.js 22.24.0 y npm. No instales Vela desde el registro público.

Usa un puerto libre y un directorio `DATA_DIR` nuevo. Haz una copia de la configuración de tu cliente antes de cambiar la URL, la clave y el modelo.

```sh
npm install
npm run build
npm start
```

- [Panel](http://127.0.0.1:20127/dashboard) · API: `http://127.0.0.1:20127/v1`
- [Perfiles de agente](http://127.0.0.1:20127/dashboard/agent-profiles) · `AGENTS.md` + System Prompt
- [Guía en español](../gitbook/content/es/index.md) · [English](../README.md) · [MIT](../LICENSE)
