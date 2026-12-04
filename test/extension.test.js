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
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'javascript-compress-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const settings = new Map(Object.entries(manifest.contributes.configuration.properties)
    .map(([name, schema]) => [name.split('.')[1], schema.default]));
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
      getConfiguration: () => ({ get: (name) => configurationValue(settings.get(name)) }),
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
  assert.equal(command.name, 'javascriptCompress.compress');

  const original = 'debugger; console.log("remove me"); globalThis.result = 42;';
  const input = path.join(directory, 'app.js');
  const output = path.join(directory, 'app.min.js');
  await fs.writeFile(input, original);
  let content = original;
  const document = { uri: uri(input), getText: () => content };
  vscode.window.activeTextEditor = { document };

  await save.run(document);
  assert.deepEqual(errors, []);
  const success = { message: 'JavaScript Compressed.', timeout: 2500 };
  assert.deepEqual(statusMessages, [success]);
  const generated = await fs.readFile(output, 'utf8');
  assert.doesNotMatch(generated, /remove me|debugger/);
  const globals = {};
  runInNewContext(generated, globals, { timeout: 1000 });
  assert.equal(globals.result, 42);
  assert.equal(await fs.readFile(input, 'utf8'), original);

  settings.set('enableAutoSave', false);
  settings.set('enableObfuscator', false);
  settings.set('suffix', '.prod');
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
  assert.match(errors.at(-1), /^JavaScript Compress: app\.js: .+/);

  settings.set('enableAutoSave', true);
  await save.run(document);
  assert.equal(errors.length, 2);
  assert.equal(errors[1], errors[0]);
  assert.equal(errors[1], `JavaScript Compress: ${outputLines.at(-1)}`);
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

  settings.set('enableMinify', false);
  settings.set('enableObfuscator', true);
  settings.set('obfuscatorLevel', 'custom');
  settings.set('customObfuscatorConfig', {
    renameGlobals: true,
    reservedNames: ['^keepName$'],
    stringArray: false,
  });
  settings.set('suffix', '.custom');
  content = 'function keepName() { return 42; } function renameMe() { return keepName(); } globalThis.result = renameMe();';
  await command.run();
  const customCode = await fs.readFile(path.join(directory, 'app.custom.js'), 'utf8');
  assert.match(customCode, /\bkeepName\b/);
  assert.doesNotMatch(customCode, /\brenameMe\b/);
  runInNewContext(customCode, globals, { timeout: 1000 });
  assert.equal(globals.result, 42);
  assert.deepEqual((await fs.readdir(directory)).sort(), ['app.custom.js', 'app.js', 'app.min.js', 'app.prod.js']);
});
