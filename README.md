# AI OS VS Code Extension

Extensão que conecta o VS Code ao servidor AI OS (`http://localhost:9001`).

## Comandos
- **AI OS: Enviar seleção para o chat** — explica o código selecionado
- **AI OS: Enviar prompt com seleção** — prompt custom + seleção como contexto
- **AI OS: Ver status** — agentes ativos e custo total (barra de status ao vivo)
- **AI OS: Rodar evals** — score do benchmark dos agentes
- **AI OS: Rodar watchdog** — roda a suíte do repo atual e reporta
- **AI OS: Revisar arquivo ativo** — review de bugs/segurança/melhorias
- **AI OS: Ver diff do repo** — navega nos arquivos alterados e mostra o patch
- **AI OS: Salvar solução como aprendizado** — registra trajetória no AI OS
- **AI OS: Marketplace** — listar, instalar, votar, publicar skills

## Status bar
Mostra custo em tempo real + agentes ativos (`AI OS · $0.0042 · 4 ag`). Fica vermelho quando o servidor está offline.

## Configuração
- `aios.baseUrl` — URL do servidor (default `http://localhost:9001`)
- `aios.model` — tier padrão: free/low/medium/premium
- `aios.publisher` — autor ao publicar skills

## Build
```bash
npm install
npm run compile
```

## Publicar (VS Code Marketplace)
```bash
npm install -g @vscode/vsce
vsce package          # gera .vsix
vsce publish          # requer token do marketplace (Personal Access Token)
```

