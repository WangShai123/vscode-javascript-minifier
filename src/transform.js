const { parentPort, workerData } = require('node:worker_threads');

const presets = new Map([
  ['default', 'default'],
  ['low', 'low-obfuscation'],
  ['medium', 'medium-obfuscation'],
  ['high', 'high-obfuscation'],
]);

async function transform(sourceCode, options) {
  const custom = options.obfuscatorLevel === 'custom';
  const obfuscatorOptions = custom
    ? options.customObfuscatorConfig
    : { optionsPreset: presets.get(options.obfuscatorLevel) };
  const terserMap = options.minify && options.minifyConfig.sourceMap;
  const obfuscatorMap = options.obfuscate && obfuscatorOptions.sourceMap;
  if ((terserMap || obfuscatorMap) && options.minify && options.obfuscate) {
    throw new Error('Enable only one processing stage to generate a source map.');
  }
  if ((terserMap && terserMap.url !== 'inline') ||
      (obfuscatorMap && obfuscatorOptions.sourceMapMode !== 'inline')) {
    throw new Error('Use an inline source map for single-file output.');
  }

  let code = sourceCode;
  if (options.minify) {
    const { minify } = require('terser');
    const result = await minify({ [options.filename]: code }, {
      module: options.module,
      ...options.minifyConfig,
    });
    if (typeof result.code !== 'string') throw new Error('Terser did not emit JavaScript code.');
    code = result.code;
  }
  if (options.obfuscate && code.trim()) {
    const { obfuscate } = require('javascript-obfuscator');
    code = obfuscate(code, {
      inputFileName: options.filename,
      ...obfuscatorOptions,
    }).getObfuscatedCode();
  }
  return code;
}

if (parentPort) {
  transform(workerData.sourceCode, JSON.parse(workerData.optionsJSON)).then(
    (code) => parentPort.postMessage(code),
    (error) => { throw error; },
  );
}

module.exports = { transform };
