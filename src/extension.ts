import * as vscode from 'vscode';
import { formatAsp } from './formatter';

function getEolSetting(): string | undefined {
  const cfg = vscode.workspace.getConfiguration('aspFormatter');
  const eol = cfg.get<'auto' | 'lf' | 'crlf'>('endOfLine', 'auto');
  if (eol === 'lf') return '\n';
  if (eol === 'crlf') return '\r\n';
  return undefined; // auto
}

export function activate(context: vscode.ExtensionContext) {
  const selector: vscode.DocumentSelector = { language: 'asp', scheme: 'file' };

  const formatCommand = vscode.commands.registerCommand('aspFormatter.formatDocument', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) { return; }
    const doc = editor.document;
    const fullRange = new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length));
    const options: vscode.FormattingOptions = {
      insertSpaces: editor.options.insertSpaces === true,
      tabSize: (typeof editor.options.tabSize === 'number' ? editor.options.tabSize : 4)
    };
    const newText = formatAsp(doc.getText(), doc, getEolSetting(), options);
    await editor.edit((builder: vscode.TextEditorEdit) => builder.replace(fullRange, newText));
  });

  const formatSelectionCommand = vscode.commands.registerCommand('aspFormatter.formatSelection', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) { return; }
    const doc = editor.document;
    const sel = editor.selection;
    if (sel.isEmpty) { return; }
    const text = doc.getText(sel);
    const options: vscode.FormattingOptions = {
      insertSpaces: editor.options.insertSpaces === true,
      tabSize: (typeof editor.options.tabSize === 'number' ? editor.options.tabSize : 4)
    };
    const newText = formatAsp(text, doc, getEolSetting(), options);
  await editor.edit((builder: vscode.TextEditorEdit) => builder.replace(sel, newText));
  });

  const provider: vscode.DocumentFormattingEditProvider & vscode.DocumentRangeFormattingEditProvider = {
  provideDocumentFormattingEdits(document: vscode.TextDocument, options: vscode.FormattingOptions) {
      const fullRange = new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));
    const newText = formatAsp(document.getText(), document, getEolSetting(), options);
      return [vscode.TextEdit.replace(fullRange, newText)];
    },
  provideDocumentRangeFormattingEdits(document: vscode.TextDocument, range: vscode.Range, options: vscode.FormattingOptions) {
      const text = document.getText(range);
    const newText = formatAsp(text, document, getEolSetting(), options);
      return [vscode.TextEdit.replace(range, newText)];
    }
  };

  context.subscriptions.push(
    formatCommand,
    formatSelectionCommand,
    vscode.languages.registerDocumentFormattingEditProvider(selector, provider),
    vscode.languages.registerDocumentRangeFormattingEditProvider(selector, provider)
  );
}

export function deactivate() {}
