const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { compileFunction, runInNewContext } = require('node:vm');
const manifest = require('../package.json');

test('the command and save hook generate JavaScript next to the source', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'javascript-compress-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const settings = new Map(Object.entries(manifest.contributes.configuration.properties)
    .map(([name, schema]) => [name.split('.')[1], schema.default]));
  const messages = [];
  const errors = [];

  const uri = (fsPath) => ({
    fsPath,
    scheme: 'file',
    toString: () => pathToFileURL(fsPath).toString(),
  });
  const command = {};
  const save = {};
  const vscode = {
    Uri: { file: uri },
    commands: {
      registerCommand(name, callback) {
        command.name = name;
        command.run = callback;
      },
    },
    workspace: {
      textDocuments: [],
      getConfiguration: () => ({ get: (name) => settings.get(name) }),
      onDidSaveTextDocument: (callback) => { save.run = callback; },
    },
    window: {
      createOutputChannel: () => ({ appendLine: (message) => errors.push(message) }),
      showInformationMessage: (message) => messages.push(message),
      showErrorMessage: (message) => errors.push(message),
    },
  };
  const entry = require.resolve('../src/extension');
  const loadDependency = createRequire(entry);
  const loadExtension = compileFunction(await fs.readFile(entry, 'utf8'), ['require', 'module', '__dirname']);
  const extension = { exports: {} };
  loadExtension((name) => name === 'vscode' ? vscode : loadDependency(name), extension, path.dirname(entry));
  extension.exports.activate({ subscriptions: [] });
  assert.equal(command.name, 'javascriptCompress.compress');

  const original = 'debugger; console.log("remove me"); globalThis.result = 42;';
  const input = path.join(directory, 'app.js');
  const output = path.join(directory, 'app.min.js');
  await fs.writeFile(input, original);
  let content = original;
  const document = { uri: uri(input), getText: () => content };
  vscode.window.activeTextEditor = { document };

  await save.run(document);
  const generated = await fs.readFile(output, 'utf8');
  assert.doesNotMatch(generated, /remove me|debugger/);
  const globals = {};
  runInNewContext(generated, globals, { timeout: 1000 });
  assert.equal(globals.result, 42);
  assert.equal(await fs.readFile(input, 'utf8'), original);
  assert.deepEqual(errors, []);

  settings.set('enableAutoSave', false);
  settings.set('enableObfuscator', false);
  settings.set('suffix', '.prod');
  const customOutput = path.join(directory, 'app.prod.js');
  await save.run(document);
  await assert.rejects(fs.access(customOutput), { code: 'ENOENT' });
  content = 'globalThis.result = 43;';
  await command.run();
  assert.equal(await fs.readFile(customOutput, 'utf8'), 'globalThis.result=43;');
  assert.equal(messages.at(-1), 'Generated app.prod.js.');

  content = 'function {';
  await command.run();
  assert.equal(await fs.readFile(customOutput, 'utf8'), 'globalThis.result=43;');
  assert.match(errors.at(-1), /JavaScript Compress: app\.js/);

  settings.set('enableAutoSave', true);
  content = 'globalThis.result = 44;';
  const firstSave = save.run(document);
  content = 'globalThis.result = 45;';
  await Promise.all([firstSave, save.run(document)]);
  assert.equal(await fs.readFile(customOutput, 'utf8'), 'globalThis.result=45;');

  vscode.workspace.textDocuments = [{ isDirty: true, uri: uri(customOutput) }];
  content = 'globalThis.result = 46;';
  await command.run();
  assert.equal(await fs.readFile(customOutput, 'utf8'), 'globalThis.result=45;');
  assert.match(errors.at(-1), /unsaved changes/);

  await save.run({ uri: uri(customOutput), getText: () => 'globalThis.result = 44;' });
  await assert.rejects(fs.access(path.join(directory, 'app.prod.prod.js')), { code: 'ENOENT' });
  assert.deepEqual((await fs.readdir(directory)).sort(), ['app.js', 'app.min.js', 'app.prod.js']);
});
