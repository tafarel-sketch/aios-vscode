"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = require("vscode");
const DEFAULT_BASE = 'http://localhost:9001';
function getBase() {
    return vscode.workspace.getConfiguration('aios').get('baseUrl') || DEFAULT_BASE;
}
function getModel() {
    return vscode.workspace.getConfiguration('aios').get('model') || 'medium';
}
function getSelection() {
    const editor = vscode.window.activeTextEditor;
    if (!editor)
        return '';
    const sel = editor.selection;
    if (sel.isEmpty)
        return '';
    return editor.document.getText(sel);
}
async function callChat(payload) {
    const url = `${getBase()}/api/chat`;
    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    return resp.json();
}
function activate(context) {
    context.subscriptions.push(vscode.commands.registerCommand('aios.chat', async () => {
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
    }));
    context.subscriptions.push(vscode.commands.registerCommand('aios.prompt', async () => {
        const sel = getSelection();
        const prompt = await vscode.window.showInputBox({
            prompt: 'Prompt para o AI OS',
            placeHolder: 'Ex: encontre e corrija o bug desta função',
        });
        if (!prompt)
            return;
        const msg = sel ? `${prompt}\n\nContexto (seleção):\n${sel.slice(0, 4000)}` : prompt;
        vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'AI OS: processando...' }, async () => {
            const data = await callChat({ message: msg, model: getModel() });
            const content = data.content || data.error || 'Sem resposta';
            const panel = vscode.window.createWebviewPanel('aiosResult', 'AI OS - Resultado', vscode.ViewColumn.Beside, { enableScripts: true });
            panel.webview.html = `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:16px"><h3>Resposta</h3><pre style="white-space:pre-wrap">${escapeHtml(content)}</pre><p style="color:#888">custo: $${data.cost || 0}</p></body></html>`;
        });
    }));
    context.subscriptions.push(vscode.commands.registerCommand('aios.status', async () => {
        try {
            const resp = await fetch(`${getBase()}/api/status`);
            const data = await resp.json();
            const agents = (data.agents || []).map((a) => a.name).join(', ');
            vscode.window.showInformationMessage(`AI OS ativo · agentes: ${agents} · custo total: $${data.cost?.total_cost || 0}`);
        }
        catch (e) {
            vscode.window.showErrorMessage(`AI OS offline: ${e.message}`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('aios.evals', async () => {
        const resp = await fetch(`${getBase()}/api/evals`);
        const data = await resp.json();
        vscode.window.showInformationMessage(`AI OS evals: score ${data.score}% (${data.passed}/${data.total})`);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('aios.watchdog', async () => {
        const root = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath;
        if (!root) {
            vscode.window.showWarningMessage('Abra uma pasta para rodar o watchdog.');
            return;
        }
        const resp = await fetch(`${getBase()}/api/watchdog?path=${encodeURIComponent(root)}`);
        const data = await resp.json();
        const s = data.summary || {};
        vscode.window.showInformationMessage(`Watchdog: ${data.tests_ok ? 'OK ✓' : 'FALHOU ✗'} · ${s.passed} passou, ${s.failed} falhou`);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('aios.marketplace.list', async () => {
        try {
            const resp = await fetch(`${getBase()}/api/marketplace`);
            const data = await resp.json();
            const skills = data.skills || [];
            if (!skills.length) {
                vscode.window.showInformationMessage('Marketplace vazio — publique a primeira skill.');
                return;
            }
            const picked = await vscode.window.showQuickPick(skills.map((s) => ({
                label: `${s.name} ${s.rating ? '★'.repeat(Math.round(s.rating)) : ''}`,
                description: `${s.author} · downloads ${s.downloads}`,
                detail: s.description,
                skill: s,
            })), { placeHolder: 'Skills no marketplace' });
            if (!picked)
                return;
            const s = picked.skill;
            const action = await vscode.window.showQuickPick(['Instalar', 'Votar 👍', 'Votar 👎', 'Ver instruções'], { placeHolder: s.name });
            if (action === 'Instalar') {
                await fetch(`${getBase()}/api/marketplace/${encodeURIComponent(s.name)}/install`, { method: 'POST' });
                vscode.window.showInformationMessage(`Skill ${s.name} instalada.`);
            }
            else if (action && action.startsWith('Votar')) {
                await fetch(`${getBase()}/api/marketplace/${encodeURIComponent(s.name)}/vote`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ up: action.includes('👍') }),
                });
                vscode.window.showInformationMessage(`Voto registrado em ${s.name}.`);
            }
            else if (action === 'Ver instruções') {
                const panel = vscode.window.createWebviewPanel('aiosSkill', s.name, vscode.ViewColumn.Beside, { enableScripts: false });
                panel.webview.html = `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:16px"><h2>${escapeHtml(s.name)}</h2><p><b>${escapeHtml(s.author)}</b> · ${escapeHtml(s.description)}</p><pre style="white-space:pre-wrap">${escapeHtml(s.instructions)}</pre></body></html>`;
            }
        }
        catch (e) {
            vscode.window.showErrorMessage(`Erro no marketplace: ${e.message}`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('aios.marketplace.publish', async () => {
        const editor = vscode.window.activeTextEditor;
        const name = await vscode.window.showInputBox({ prompt: 'Nome da skill (kebab-case)', validateInput: (v) => v && v.length >= 3 ? null : 'Mín. 3 chars' });
        if (!name)
            return;
        const desc = await vscode.window.showInputBox({ prompt: 'Descrição curta' });
        if (!desc)
            return;
        const instructions = editor ? editor.document.getText().slice(0, 6000) : await vscode.window.showInputBox({ prompt: 'Instruções (ou selecione um arquivo com o conteúdo)' });
        if (!instructions)
            return;
        const author = vscode.workspace.getConfiguration('aios').get('publisher') || 'anon';
        const resp = await fetch(`${getBase()}/api/marketplace`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, description: desc, author, instructions }),
        });
        const data = await resp.json();
        if (data.ok)
            vscode.window.showInformationMessage(`Skill ${name} publicada!`);
        else
            vscode.window.showErrorMessage(data.error || 'Falha ao publicar');
    }));
}
function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function deactivate() { }
//# sourceMappingURL=extension.js.map