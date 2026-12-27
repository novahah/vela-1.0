# Vela — Execução local

Use Node.js 22.24.0 e npm na raiz do projeto. Não instale o Vela pelo registro público.

Use uma porta livre e uma nova pasta `DATA_DIR`. Faça uma cópia das configurações do cliente antes de alterar a URL, a chave e o modelo.

```sh
npm install
npm run build
npm start
```

- [Painel](http://127.0.0.1:20127/dashboard) · API: `http://127.0.0.1:20127/v1`
- [Perfis de agente](http://127.0.0.1:20127/dashboard/agent-profiles) · `AGENTS.md` + System Prompt
- [Manual em inglês](../gitbook/content/en/index.md) · [English](../README.md) · [MIT](../LICENSE)
