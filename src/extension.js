const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const vscode = require('vscode');

const namespace = 'JavaScriptMinifier';
const javascriptExtensions = new Set(['.js', '.mjs', '.cjs']);
const suffixPattern = new RegExp(
  require('../package.json').contributes.configuration.properties[`${namespace}.suffix`].pattern,
);

function activate(context) {
  const output = vscode.window.createOutputChannel('JavaScript Minifier');
  const pending = new Map();
  let queue = Promise.resolve();

  async function processDocument(document, onSave) {
    const notify = (message) => {
      if (!onSave) void vscode.window.showInformationMessage(message);
    };

    const source = document?.uri;
    const extension = source?.scheme === 'file' ? path.extname(source.fsPath) : '';
    if (!javascriptExtensions.has(extension.toLowerCase())) {
      notify('Open a saved JavaScript file to minify it.');
      return;
    }

    const config = vscode.workspace.getConfiguration(namespace, source);
    if (!config.get('enabled')) {
      notify('JavaScript Minifier is disabled for this file.');
      return;
    }
    if (onSave && !config.get('enableAutoSave')) return;

    let target;
    let task;
    try {
      const suffix = config.get('suffix');
      if (!suffixPattern.test(suffix)) {
        throw new Error('The suffix must start with a dot and contain only letters, numbers, dots, hyphens, or underscores.');
      }
      const stem = source.fsPath.slice(0, -extension.length);
      if (stem.toLowerCase().endsWith(suffix.toLowerCase())) {
        notify('This file already has the configured output suffix.');
        return;
      }
      const outputName = path.basename(stem) + suffix + extension;
      target = resolveOutput(source, outputName, config.get('folders'));
      if (!target) {
        notify('This file does not match a configured input folder.');
        return;
      }
      const sourceCode = document.getText();
      const options = {
        filename: path.basename(source.fsPath),
        module: extension.toLowerCase() === '.mjs',
        enableTemplateStrings: config.get('enableTemplateStrings'),
        singleLineTemplateTags: config.get('singleLineTemplateTags'),
        trimTemplateTags: config.get('trimTemplateTags'),
        minifyConfig: config.get('config'),
      };

      const isCurrent = () => pending.get(target) === task;
      task = queue.then(async () => {
        if (!isCurrent()) return;
        const code = await transform(sourceCode, options);
        if (!isCurrent()) return;
        if (await writeOutput(target, code, isCurrent)) {
          vscode.window.setStatusBarMessage('JavaScript minified.', 2500);
        }
      });
      pending.set(target, task);
      queue = task.catch(() => {});
      await task;
    } catch (error) {
      const message = `${path.basename(source.fsPath)}: ${error.message}`;
      output.appendLine(message);
      void vscode.window.showErrorMessage(`JavaScript Minifier: ${message}`);
    } finally {
      if (task && pending.get(target) === task) pending.delete(target);
    }
  }

  context.subscriptions.push(
    output,
    vscode.commands.registerCommand(`${namespace}.minify`, () =>
      processDocument(vscode.window.activeTextEditor?.document, false),
    ),
    vscode.workspace.onDidSaveTextDocument((document) => processDocument(document, true)),
  );
}

function resolveOutput(source, outputName, folders) {
  if (!Array.isArray(folders)) throw new Error('The folders setting must be an array.');
  const sourceDirectory = path.dirname(source.fsPath);
  if (folders.length === 0) return path.join(sourceDirectory, outputName);

  const workspace = vscode.workspace.getWorkspaceFolder(source)?.uri.fsPath;
  if (!workspace) return;

  let match;
  for (const rule of folders) {
    const { input, output } = rule ?? {};
    if (typeof input !== 'string' || !input.trim() || typeof output !== 'string' || !output.trim()) {
      throw new Error('Each folder mapping must have a non-empty input and output path.');
    }

    const outputDirectory = path.resolve(workspace, output);
    if (input === '*') {
      if (folders.length !== 1) throw new Error('The * input must be the only folder mapping.');
      return path.join(outputDirectory, outputName);
    }

    const inputDirectory = path.resolve(workspace, input);
    const relativeDirectory = relativePathWithin(inputDirectory, sourceDirectory);
    if (relativeDirectory !== undefined && (!match || inputDirectory.length > match.inputDirectory.length)) {
      match = { inputDirectory, target: path.join(outputDirectory, relativeDirectory, outputName) };
    }
  }

  return match?.target;
}

function relativePathWithin(directory, filePath) {
  const relative = path.relative(directory, filePath);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return;
  return relative;
}

function transform(sourceCode, options) {
  return new Promise((resolve, reject) => {
    // VS Code can return nested configuration proxies that Worker cannot clone.
    const worker = new Worker(path.join(__dirname, 'transform.js'), {
      workerData: { sourceCode, optionsJSON: JSON.stringify(options) },
    });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error(`The JavaScript worker exited before returning code (exit ${code}).`)));
  });
}

async function writeOutput(target, code, isCurrent) {
  const directory = path.dirname(target);
  await fs.mkdir(directory, { recursive: true });
  const uri = vscode.Uri.file(target).toString();
  const existing = await fs.lstat(target).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (existing && !existing.isFile()) {
    throw new Error(`Cannot replace ${path.basename(target)} because it is not a regular file.`);
  }

  const temporary = path.join(directory, `.javascript-minifier-${randomUUID()}.tmp`);
  const file = await fs.open(temporary, 'wx');
  try {
    try {
      await file.writeFile(code, 'utf8');
      if (existing) await file.chmod(existing.mode & 0o777);
    } finally {
      await file.close();
    }
    if (!isCurrent()) return false;
    if (vscode.workspace.textDocuments.some((document) => document.isDirty && document.uri.toString() === uri)) {
      throw new Error(`Save or close the unsaved changes in ${path.basename(target)} first.`);
    }
    await fs.rename(temporary, target);
    return true;
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

module.exports = { activate };
