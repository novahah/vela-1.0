# Vela — Démarrage local

À la racine du projet, utilisez Node.js 22.24.0 et npm. Ne téléchargez pas Vela depuis le registre public.

Utilisez un port libre et un nouveau dossier `DATA_DIR`. Sauvegardez la configuration du client avant de changer l’URL, la clé et le modèle.

```sh
npm install
npm run build
npm start
```

- [Tableau de bord](http://127.0.0.1:20127/dashboard) · API: `http://127.0.0.1:20127/v1`
- [Profils d’agents](http://127.0.0.1:20127/dashboard/agent-profiles) · `AGENTS.md` + System Prompt
- [Manuel en anglais](../gitbook/content/en/index.md) · [English](../README.md) · [MIT](../LICENSE)
