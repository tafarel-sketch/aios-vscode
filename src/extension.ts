import * as vscode from 'vscode';

const DEFAULT_BASE = 'http://localhost:9001';

function getBase(): string {
  return vscode.workspace.getConfiguration('aios').get<string>('baseUrl') || DEFAULT_BASE;
}

function getModel(): string {
  return vscode.workspace.getConfiguration('aios').get<string>('model') || 'medium';
}

function getSelection(): string {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return '';
  const sel = editor.selection;
  if (sel.isEmpty) return '';
  return editor.document.getText(sel);
}

async function callChat(payload: any): Promise<any> {
  const url = `${getBase()}/api/chat`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return resp.json();
}

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('aios.chat', async () => {
      const sel = getSelection();
      if (!sel) {
        vscode.window.showWarningMessage('Selecione um trecho de código primeiro.');
        return;
      }
      vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'AI OS: consultando...' }, async () => {
        const data = await callChat({ message: `Explique este código:\n\n${sel.slice(0, 4000)}`, model: getModel() });
        const content = data.content || data.error || 'Sem resposta';
        vscode.window.showInformationMessage(content.slice(0, 500));
      });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aios.prompt', async () => {
      const sel = getSelection();
      const prompt = await vscode.window.showInputBox({
        prompt: 'Prompt para o AI OS',
        placeHolder: 'Ex: encontre e corrija o bug desta função',
      });
      if (!prompt) return;
      const msg = sel ? `${prompt}\n\nContexto (seleção):\n${sel.slice(0, 4000)}` : prompt;
      vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'AI OS: processando...' }, async () => {
        const data = await callChat({ message: msg, model: getModel() });
        const content = data.content || data.error || 'Sem resposta';
        const panel = vscode.window.createWebviewPanel('aiosResult', 'AI OS - Resultado', vscode.ViewColumn.Beside, { enableScripts: true });
        panel.webview.html = `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:16px"><h3>Resposta</h3><pre style="white-space:pre-wrap">${escapeHtml(content)}</pre><p style="color:#888">custo: $${data.cost || 0}</p></body></html>`;
      });
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aios.status', async () => {
      try {
        const resp = await fetch(`${getBase()}/api/status`);
        const data = await resp.json();
        const agents = (data.agents || []).map((a: any) => a.name).join(', ');
        vscode.window.showInformationMessage(`AI OS ativo · agentes: ${agents} · custo total: $${data.cost?.total_cost || 0}`);
      } catch (e: any) {
        vscode.window.showErrorMessage(`AI OS offline: ${e.message}`);
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aios.evals', async () => {
      const resp = await fetch(`${getBase()}/api/evals`);
      const data = await resp.json();
      vscode.window.showInformationMessage(`AI OS evals: score ${data.score}% (${data.passed}/${data.total})`);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('aios.watchdog', async () => {
      const root = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath;
      if (!root) {
        vscode.window.showWarningMessage('Abra uma pasta para rodar o watchdog.');
        return;
      }
      const resp = await fetch(`${getBase()}/api/watchdog?path=${encodeURIComponent(root)}`);
      const data = await resp.json();
      const s = data.summary || {};
      vscode.window.showInformationMessage(`Watchdog: ${data.tests_ok ? 'OK ✓' : 'FALHOU ✗'} · ${s.passed} passou, ${s.failed} falhou`);
    }),
  );
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function deactivate() {}
