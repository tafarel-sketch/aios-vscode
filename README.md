# AI OS VS Code Extension

Extensão que conecta o VS Code ao servidor AI OS (`http://localhost:9001`).

## Comandos
- **AI OS: Enviar seleção para o chat** — explica o código selecionado
- **AI OS: Enviar prompt com seleção** — prompt custom + seleção como contexto
- **AI OS: Ver status** — agentes ativos e custo total
- **AI OS: Rodar evals** — score do benchmark dos agentes
- **AI OS: Rodar watchdog** — roda a suíte do repo atual e reporta

## Configuração
- `aios.baseUrl` — URL do servidor (default `http://localhost:9001`)
- `aios.model` — tier padrão: free/low/medium/premium

## Build
```bash
npm install
npm run compile
```
