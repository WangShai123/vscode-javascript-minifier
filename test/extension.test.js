const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { compileFunction, runInNewContext } = require('node:vm');
const manifest = require('../package.json');

function configurationValue(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  return new Proxy(value, {
    get(target, key) {
      return configurationValue(Reflect.get(target, key));
    },
  });
}

test('the command and save hook generate JavaScript next to the source', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'javascript-minifier-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const settings = new Map(Object.entries(manifest.contributes.configuration.properties)
    .map(([name, schema]) => [name, schema.default]));
  const informationMessages = [];
  const statusMessages = [];
  const outputLines = [];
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
      getConfiguration: (section) => ({ get: (name) => configurationValue(settings.get(`${section}.${name}`)) }),
      onDidSaveTextDocument: (callback) => { save.run = callback; },
    },
    window: {
      createOutputChannel: () => ({ appendLine: (message) => outputLines.push(message) }),
      setStatusBarMessage: (message, timeout) => statusMessages.push({ message, timeout }),
      showInformationMessage: (message) => informationMessages.push(message),
      showErrorMessage: (message) => errors.push(message),
    },
  };
  const entry = require.resolve('../src/extension');
  const loadDependency = createRequire(entry);
  const loadExtension = compileFunction(await fs.readFile(entry, 'utf8'), ['require', 'module', '__dirname']);
  const extension = { exports: {} };
  loadExtension((name) => name === 'vscode' ? vscode : loadDependency(name), extension, path.dirname(entry));
  extension.exports.activate({ subscriptions: [] });
  assert.equal(command.name, 'JavaScriptMinifier.minify');
  assert.equal(command.name, manifest.contributes.commands[0].command);

  const original = 'debugger; console.log("remove me"); globalThis.result = 42;';
  const input = path.join(directory, 'app.js');
  const output = path.join(directory, 'app.min.js');
  await fs.writeFile(input, original);
  let content = original;
  const document = { uri: uri(input), getText: () => content };
  vscode.window.activeTextEditor = { document };

  await save.run(document);
  assert.deepEqual(errors, []);
  const success = { message: 'JavaScript minified.', timeout: 2500 };
  assert.deepEqual(statusMessages, [success]);
  const generated = await fs.readFile(output, 'utf8');
  assert.doesNotMatch(generated, /remove me|debugger/);
  const globals = {};
  runInNewContext(generated, globals, { timeout: 1000 });
  assert.equal(globals.result, 42);
  assert.equal(await fs.readFile(input, 'utf8'), original);

  settings.set('JavaScriptMinifier.enableAutoSave', false);
  settings.set('JavaScriptMinifier.suffix', '.prod');
  const customOutput = path.join(directory, 'app.prod.js');
  await save.run(document);
  await assert.rejects(fs.access(customOutput), { code: 'ENOENT' });
  assert.deepEqual(statusMessages, [success]);

  content = 'globalThis.result = 43;';
  await command.run();
  assert.equal(await fs.readFile(customOutput, 'utf8'), 'globalThis.result=43;');
  assert.deepEqual(statusMessages, [success, success]);
  assert.deepEqual(informationMessages, []);

  content = 'function {';
  await command.run();
  assert.equal(await fs.readFile(customOutput, 'utf8'), 'globalThis.result=43;');
  assert.match(errors.at(-1), /^JavaScript Minifier: app\.js: .+/);

  settings.set('JavaScriptMinifier.enableAutoSave', true);
  await save.run(document);
  assert.equal(errors.length, 2);
  assert.equal(errors[1], errors[0]);
  assert.equal(errors[1], `JavaScript Minifier: ${outputLines.at(-1)}`);
  assert.deepEqual(statusMessages, [success, success]);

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
  assert.deepEqual(statusMessages, [success, success, success]);

  settings.set('JavaScriptMinifier.suffix', '.min');
  content = 'function printLabel(longValue) { debugger; console.log(longValue); return globalThis.prefix + longValue; } globalThis.use = printLabel;';
  await save.run(document);
  const mangledCode = await fs.readFile(output, 'utf8');
  assert.doesNotMatch(mangledCode, /printLabel|longValue|debugger|console/);
  globals.prefix = 'Prefix ';
  runInNewContext(mangledCode, globals, { timeout: 1000 });
  assert.equal(globals.use('value'), 'Prefix value');

  settings.set('JavaScriptMinifier.config', {
    ...settings.get('JavaScriptMinifier.config'),
    mangle: false,
  });
  content = content.replace('globalThis.prefix', 'globalThis.label');
  await command.run();
  const unmangledCode = 'function printLabel(longValue){return globalThis.label+longValue}globalThis.use=printLabel;';
  assert.equal(await fs.readFile(output, 'utf8'), unmangledCode);

  settings.set('JavaScriptMinifier.enableMinify', false);
  content = content.replace('globalThis.label', 'globalThis.changed');
  await save.run(document);
  await command.run();
  assert.equal(await fs.readFile(output, 'utf8'), unmangledCode);
  assert.equal(informationMessages.at(-1), 'Enable minification to process JavaScript.');
  assert.deepEqual((await fs.readdir(directory)).sort(), ['app.js', 'app.min.js', 'app.prod.js']);
});
