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

async function setupExtension(t) {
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
      getWorkspaceFolder: () => ({ uri: uri(directory) }),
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

  return { directory, settings, informationMessages, statusMessages, outputLines, errors, uri, command, save, vscode };
}

test('the command and save hook generate JavaScript next to the source', async (t) => {
  const { directory, settings, informationMessages, statusMessages, outputLines, errors, uri, command, save, vscode } =
    await setupExtension(t);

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

  settings.set('JavaScriptMinifier.config', {
    compress: false,
    mangle: false,
    format: { beautify: true, comments: 'all' },
    sourceMap: { url: 'inline', includeSources: true },
  });
  content = '// keep this comment\ndebugger; console.log("keep this call");';
  await command.run();
  const formatted = await fs.readFile(output, 'utf8');
  assert.match(formatted, /^\/\/ keep this comment\ndebugger;\n\nconsole\.log\("keep this call"\);/);
  const encodedMap = formatted.match(/sourceMappingURL=data:application\/json[^,]*,([^\n]+)/)[1];
  const sourceMap = JSON.parse(Buffer.from(encodedMap, 'base64').toString('utf8'));
  assert.deepEqual(sourceMap.sources, ['app.js']);
  assert.deepEqual(sourceMap.sourcesContent, [content]);

  settings.set('JavaScriptMinifier.enabled', false);
  const successfulRuns = statusMessages.length;
  const reportedErrors = errors.length;
  content = 'globalThis.changed = true;';
  await save.run(document);
  await command.run();
  assert.equal(await fs.readFile(output, 'utf8'), formatted);
  assert.equal(statusMessages.length, successfulRuns);
  assert.equal(errors.length, reportedErrors);
  assert.equal(informationMessages.at(-1), 'JavaScript Minifier is disabled for this file.');
  assert.deepEqual((await fs.readdir(directory)).sort(), ['app.js', 'app.min.js', 'app.prod.js']);
});

test('explicit folder mappings select matching inputs and preserve relative paths', async (t) => {
  const { directory, settings, informationMessages, errors, uri, command, save, vscode } = await setupExtension(t);
  settings.set('JavaScriptMinifier.folders', [
    { input: 'src', output: 'dist' },
    { input: 'src2', output: 'dist2' },
    { input: 'src/special', output: 'special-dist' },
  ]);

  const original = 'globalThis.result = 42;';
  for (const [input, output, useCommand] of [
    ['src/lib/app.js', 'dist/lib/app.min.js', false],
    ['src2/app.cjs', 'dist2/app.min.cjs', true],
    ['src/special/app.mjs', 'special-dist/app.min.mjs', false],
    ['src-other/app.js', null, true],
  ]) {
    const source = path.join(directory, input);
    await fs.mkdir(path.dirname(source), { recursive: true });
    await fs.writeFile(source, original);
    const document = { uri: uri(source), getText: () => original };
    vscode.window.activeTextEditor = { document };
    await (useCommand ? command.run() : save.run(document));
    if (output) {
      assert.equal(await fs.readFile(path.join(directory, output), 'utf8'), 'globalThis.result=42;');
    }
    assert.equal(await fs.readFile(source, 'utf8'), original);
    await assert.rejects(fs.access(source.replace(/\.(\w+)$/, '.min.$1')), { code: 'ENOENT' });
  }
  assert.deepEqual(informationMessages, ['This file does not match a configured input folder.']);
  assert.deepEqual(errors, []);
});

test('a wildcard mapping writes directly into one output folder', async (t) => {
  const { directory, settings, errors, uri, command, save, vscode } = await setupExtension(t);
  settings.set('JavaScriptMinifier.folders', [{ input: '*', output: 'dist' }]);

  for (const [input, output, value] of [
    ['app.js', 'app.min.js', 1],
    ['src/app.js', 'app.min.js', 2],
    ['src/lib/utils.mjs', 'utils.min.mjs', 3],
  ]) {
    const source = path.join(directory, input);
    const content = `globalThis.result = ${value};`;
    await fs.mkdir(path.dirname(source), { recursive: true });
    await fs.writeFile(source, content);
    const document = { uri: uri(source), getText: () => content };
    if (input === 'src/app.js') {
      vscode.window.activeTextEditor = { document };
      await command.run();
    } else {
      await save.run(document);
    }
    assert.equal(await fs.readFile(path.join(directory, 'dist', output), 'utf8'), `globalThis.result=${value};`);
  }

  await save.run({ uri: uri(path.join(directory, 'dist/app.min.js')), getText: () => 'globalThis.result=2;' });
  assert.deepEqual((await fs.readdir(path.join(directory, 'dist'))).sort(), ['app.min.js', 'utils.min.mjs']);
  assert.deepEqual(errors, []);
});

test('a wildcard must be the only mapping', async (t) => {
  const { directory, settings, errors, uri, save } = await setupExtension(t);
  settings.set('JavaScriptMinifier.folders', [
    { input: 'src', output: 'dist' },
    { input: '*', output: 'other-dist' },
  ]);

  const source = path.join(directory, 'src/app.js');
  const content = 'globalThis.result = 42;';
  await fs.mkdir(path.dirname(source));
  await fs.writeFile(source, content);
  await save.run({ uri: uri(source), getText: () => content });

  assert.deepEqual(errors, ['JavaScript Minifier: app.js: The * input must be the only folder mapping.']);
  assert.deepEqual(await fs.readdir(directory), ['src']);
});
