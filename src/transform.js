const { parentPort, workerData } = require('node:worker_threads');
const { posix: path } = require('node:path');
const { parse } = require('acorn');
const { minify } = require('terser');

const inlineSourceMap = /\/\/# sourceMappingURL=data:application\/json[^,\r\n]*;base64,([A-Za-z0-9+/=]+)\s*$/;

async function transform(sourceCode, options) {
  const minifyOptions = { module: options.module, ...options.minifyConfig };
  const { sourceMap } = minifyOptions;
  if (sourceMap && sourceMap.url !== 'inline') {
    throw new Error('Use an inline source map for single-file output.');
  }

  const { filename } = options;
  let input = { [filename]: sourceCode };
  let restoreSourceContent = false;
  if (options.enableTemplateStrings === true && sourceCode.includes('`')) {
    const singleLineTags = new Set(options.singleLineTemplateTags);
    const trimTags = new Set(options.trimTemplateTags);
    const { hasObservableInterpolation, corrections, hasOptionalChainTag } =
      inspectTemplates(sourceCode, minifyOptions, singleLineTags, trimTags);
    if (hasObservableInterpolation) {
      // Terser can discard observable string coercion even with side_effects disabled.
      minifyOptions.compress = false;
    }
    if (corrections.length || hasOptionalChainTag) {
      input = await parseWithCorrectedTemplates(sourceCode, filename, minifyOptions, corrections);
      if (sourceMap) {
        restoreSourceContent = sourceMap.includeSources;
        minifyOptions.sourceMap = { ...sourceMap, includeSources: false };
        if (sourceMap.content === 'inline') {
          const encoded = sourceCode.match(inlineSourceMap)?.[1];
          minifyOptions.sourceMap.content = encoded ? Buffer.from(encoded, 'base64').toString('utf8') : null;
        }
      }
    }
  }

  const { code, map } = await minify(input, minifyOptions);
  if (typeof code !== 'string') throw new Error('Terser did not emit JavaScript code.');
  if (restoreSourceContent) {
    return includeOriginalSource(code, map, minifyOptions.sourceMap.content, filename, sourceCode);
  }
  return code;
}

function inspectTemplates(source, options, singleLineTags, trimTags) {
  const module = options.parse?.module ?? options.module;
  const ast = parse(source, {
    ecmaVersion: 'latest',
    sourceType: module ? 'module' : 'script',
    // A .js file can contain ESM syntax even though the Terser module option is off.
    allowImportExportEverywhere: !module,
    allowAwaitOutsideFunction: !module,
    allowReturnOutsideFunction: options.parse?.bare_returns,
  });
  const corrections = [];
  const singleLineTemplates = new WeakMap();
  let hasObservableInterpolation = false;
  let hasOptionalChainTag = false;
  const pending = [ast];
  while (pending.length) {
    const node = pending.pop();
    if (node.type === 'TaggedTemplateExpression') {
      hasObservableInterpolation = true;
      if (node.tag.type === 'ChainExpression') hasOptionalChainTag = true;
      if (node.tag.type === 'Identifier') {
        const { name } = node.tag;
        const trim = trimTags.has(name);
        if (trim || singleLineTags.has(name)) singleLineTemplates.set(node.quasi, trim);
      }
    } else if (node.type === 'TemplateLiteral') {
      if (node.expressions.some((expression) => !isStaticPrimitive(expression))) {
        hasObservableInterpolation = true;
      }
      const trim = singleLineTemplates.get(node);
      for (const [index, quasi] of node.quasis.entries()) {
        const { raw, cooked } = quasi.value;
        let value = cooked;
        if (trim && value !== null) {
          if (index === 0) value = value.trimStart();
          if (index === node.quasis.length - 1) value = value.trimEnd();
        }
        if (trim !== undefined && value !== null && (value !== cooked || /[\n\r\u2028\u2029]/.test(raw))) {
          corrections.push({ ...quasi, value: { cooked: value, raw: escapeTemplateSegment(value) } });
        } else if (cooked === null || source.slice(quasi.start, quasi.end).includes('\\\r')) {
          corrections.push(quasi);
        }
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const item of child) if (item?.type) pending.push(item);
      } else if (child?.type) {
        pending.push(child);
      }
    }
  }
  return { hasObservableInterpolation, corrections, hasOptionalChainTag };
}

function escapeTemplateSegment(value) {
  return JSON.stringify(value).slice(1, -1)
    .replaceAll('\\"', '"')
    .replaceAll('`', '\\`')
    .replaceAll('${', '\\${')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

function isStaticPrimitive(expression) {
  if (expression.type === 'Literal') return !expression.regex;
  return expression.type === 'BinaryExpression'
    && typeof expression.left.value === 'number'
    && typeof expression.right.value === 'number'
    && expression.operator !== 'in'
    && expression.operator !== 'instanceof';
}

async function parseWithCorrectedTemplates(source, filename, options, corrections) {
  // Use equal-length placeholders so Terser retains comments, offsets, and line numbers.
  let masked = '';
  let end = 0;
  const segments = new Map();
  for (const quasi of corrections.sort((left, right) => left.start - right.start)) {
    masked += source.slice(end, quasi.start) + source.slice(quasi.start, quasi.end).replace(/[^\r\n\u2028\u2029]/g, 'x');
    segments.set(quasi.start - 1, quasi.value);
    end = quasi.end;
  }
  masked += source.slice(end);
  const { ast } = await minify({ [filename]: masked }, {
    module: options.module,
    parse: { ...options.parse },
    compress: false,
    mangle: false,
    format: { ast: true, code: false },
  });
  ast.walk({
    _visit(node, descend) {
      if (node.TYPE === 'PrefixedTemplateString' && node.prefix.TYPE === 'Chain') {
        // Parentheses are required here and preserve the receiver for property access.
        node.prefix.needs_parens = () => true;
      }
      const value = node.TYPE === 'TemplateSegment' && segments.get(node.start.pos);
      if (value) {
        node.raw = value.raw;
        node.value = value.cooked;
        segments.delete(node.start.pos);
      }
      descend?.call(node);
    },
  });
  if (segments.size) throw new Error('Terser could not restore a template literal.');
  return ast;
}

function includeOriginalSource(code, map, inputMap, filename, source) {
  const outputMap = typeof map === 'string' ? JSON.parse(map) : map;
  const originalMap = typeof inputMap === 'string' ? JSON.parse(inputMap) : inputMap;
  const sources = new Map();
  if (originalMap) {
    collectSourceContent(originalMap, sources);
  } else {
    sources.set(filename, source);
  }
  outputMap.sourcesContent = outputMap.sources.map((name) => sources.get(name) ?? null);
  const encoded = Buffer.from(JSON.stringify(outputMap)).toString('base64');
  return code.replace(inlineSourceMap, '//# sourceMappingURL=data:application/json;charset=utf-8;base64,' + encoded);
}

function collectSourceContent(map, sources) {
  if (map.sections) {
    for (const section of map.sections) {
      if (section.map) collectSourceContent(section.map, sources);
    }
    return;
  }
  if (!map.sourcesContent) return;
  const root = map.sourceRoot;
  for (const [index, name] of map.sources.entries()) {
    const content = map.sourcesContent[index];
    if (content == null || typeof name !== 'string') continue;
    if (/^[a-z][\w+.-]*:/i.test(name) || name.startsWith('//')) {
      sources.set(name, content);
    } else if (root && /^[a-z][\w+.-]*:\/\//i.test(root)) {
      const directory = root.endsWith('/') ? root : root + '/';
      sources.set(new URL(name, directory).href, content);
    } else {
      sources.set(path.isAbsolute(name) ? path.normalize(name) : path.join(root ?? '', name), content);
    }
  }
}

if (parentPort) {
  transform(workerData.sourceCode, JSON.parse(workerData.optionsJSON)).then(
    (code) => parentPort.postMessage(code),
    (error) => { throw error; },
  );
}

module.exports = { transform };
