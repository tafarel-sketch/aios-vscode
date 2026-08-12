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
    const data = await resp.json();
    // /api/chat retorna { response, cost, ... }; normaliza para content
    if (data.content === undefined && data.response !== undefined) {
        data.content = data.response;
    }
    return data;
}
function activate(context) {
    // ---- Status bar: custo + status do servidor ----
    const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBar.text = '$(sync) AI OS…';
    statusBar.tooltip = 'AI OS: clique para ver status';
    statusBar.command = 'aios.status';
    statusBar.show();
    context.subscriptions.push(statusBar);
    async function refreshStatusBar() {
        try {
            const resp = await fetch(`${getBase()}/api/status`);
            const data = await resp.json();
            const cost = data.cost?.total_cost || 0;
            const agents = (data.agents || []).length;
            statusBar.text = `$(server) AI OS · $${Number(cost).toFixed(4)} · ${agents} ag`;
            statusBar.backgroundColor = undefined;
        }
        catch {
            statusBar.text = '$(circle-slash) AI OS offline';
            statusBar.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
        }
    }
    void refreshStatusBar();
    const statusTimer = setInterval(refreshStatusBar, 30000);
    context.subscriptions.push({ dispose: () => clearInterval(statusTimer) });
    // ---- Contexto do editor ativo ----
    function getEditorContext() {
        const editor = vscode.window.activeTextEditor;
        if (!editor)
            return { path: '', language: '', selection: '' };
        const sel = editor.selection;
        return {
            path: editor.document.uri.fsPath || '',
            language: editor.document.languageId || '',
            selection: sel.isEmpty ? '' : editor.document.getText(sel),
            lineCount: editor.document.lineCount,
        };
    }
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
    // ---- Review: analisa o arquivo ativo ----
    context.subscriptions.push(vscode.commands.registerCommand('aios.review', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showWarningMessage('Abra um arquivo para revisar.');
            return;
        }
        const code = editor.document.getText().slice(0, 6000);
        const path = editor.document.uri.fsPath;
        vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'AI OS: revisando código...' }, async () => {
            const data = await callChat({ message: `Revise este código (${path}). Liste bugs, problemas de segurança e melhorias, em pt-BR:\n\n${code}`, model: getModel() });
            const content = data.content || data.error || 'Sem resposta';
            showResultPanel('AI OS - Review', content, data.cost);
        });
    }));
    // ---- Diff: mostra mudanças do repo e explica ----
    context.subscriptions.push(vscode.commands.registerCommand('aios.diff', async () => {
        const root = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath;
        if (!root) {
            vscode.window.showWarningMessage('Abra uma pasta para ver o diff.');
            return;
        }
        const resp = await fetch(`${getBase()}/api/git/diff?path=${encodeURIComponent(root)}`);
        const data = await resp.json();
        if (data.error) {
            vscode.window.showErrorMessage(`Erro: ${data.error}`);
            return;
        }
        const files = data.files || [];
        if (!files.length) {
            vscode.window.showInformationMessage('Trabalho limpo — sem mudanças.');
            return;
        }
        const picked = await vscode.window.showQuickPick(files.map((f) => ({ label: f.path, description: `+${f.added} −${f.deleted}`, f })), { placeHolder: 'Arquivos com mudanças' });
        if (!picked)
            return;
        const patch = (data.patches || []).find((p) => p.path === picked.f.path);
        const panel = vscode.window.createWebviewPanel('aiosDiff', `Diff: ${picked.f.path}`, vscode.ViewColumn.Beside, { enableScripts: false });
        panel.webview.html = `<!DOCTYPE html><html><body style="font-family:monospace;padding:16px;background:#0d1117;color:#c9d1d9"><h3 style="font-family:sans-serif">${escapeHtml(picked.f.path)}</h3><pre style="white-space:pre-wrap">${escapeHtml(patch?.patch || 'Sem patch (arquivo novo)')}</pre></body></html>`;
    }));
    // ---- Trajetória: registra a solução atual como aprendizado ----
    context.subscriptions.push(vscode.commands.registerCommand('aios.trajectory.save', async () => {
        const editor = vscode.window.activeTextEditor;
        const desc = await vscode.window.showInputBox({ prompt: 'O que este código resolve? (para aprendizado futuro)' });
        if (!desc)
            return;
        const code = editor ? editor.document.getText().slice(0, 6000) : '';
        const path = editor ? editor.document.uri.fsPath : '';
        const resp = await fetch(`${getBase()}/api/trajectory`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ description: desc, solution: code, path }),
        });
        const data = await resp.json();
        if (data.stored)
            vscode.window.showInformationMessage('Trajetória salva — vou lembrar esta solução.');
        else
            vscode.window.showErrorMessage(data.error || 'Falha ao salvar trajetória');
    }));
    // ---- Fix: revisa o arquivo ativo e aplica a correção ----
    context.subscriptions.push(vscode.commands.registerCommand('aios.fix', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showWarningMessage('Abra um arquivo para corrigir.');
            return;
        }
        const code = editor.document.getText().slice(0, 6000);
        const path = editor.document.uri.fsPath;
        const confirm = await vscode.window.showQuickPick(['Sim, corrigir o arquivo', 'Não, só mostrar'], { placeHolder: 'Aplicar correções no arquivo?' });
        if (!confirm)
            return;
        const apply = confirm.startsWith('Sim');
        vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'AI OS: corrigindo código...' }, async () => {
            const data = await callChat({
                message: `Corrija este código (${path}). Retorne APENAS o código completo corrigido em um bloco markdown \`\`\`, sem explicação. Código:\n\n${code}`,
                model: getModel(),
            });
            const content = data.content || data.error || '';
            const match = content.match(/```(?:python|javascript|typescript|java|go|rust|html|css|json|bash|sh)?\n([\s\S]*?)```/);
            const fixed = match ? match[1].trim() : content.trim();
            if (!fixed || fixed === code) {
                vscode.window.showInformationMessage('Nenhuma correção necessária ou falha ao gerar.');
                return;
            }
            if (apply) {
                const edit = new vscode.WorkspaceEdit();
                const fullRange = new vscode.Range(editor.document.positionAt(0), editor.document.positionAt(editor.document.getText().length));
                edit.replace(editor.document.uri, fullRange, fixed);
                const ok = await vscode.workspace.applyEdit(edit);
                await editor.document.save();
                vscode.window.showInformationMessage(ok ? '✓ Correções aplicadas ao arquivo.' : 'Falha ao aplicar edição.');
            }
            else {
                showResultPanel('AI OS - Correção proposta', fixed, data.cost);
            }
        });
    }));
}
function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function showResultPanel(title, content, cost) {
    const panel = vscode.window.createWebviewPanel('aiosResult', title, vscode.ViewColumn.Beside, { enableScripts: false });
    panel.webview.html = `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:16px"><h3>${title}</h3><pre style="white-space:pre-wrap">${escapeHtml(content)}</pre>${cost !== undefined ? `<p style="color:#888">custo: $${cost}</p>` : ''}</body></html>`;
}
function deactivate() { }
//# sourceMappingURL=extension.js.map