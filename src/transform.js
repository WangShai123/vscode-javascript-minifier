const { parentPort, workerData } = require('node:worker_threads');
const { minify } = require('terser');

async function transform(sourceCode, options) {
  const sourceMap = options.minifyConfig.sourceMap;
  if (sourceMap && sourceMap.url !== 'inline') {
    throw new Error('Use an inline source map for single-file output.');
  }

  const { code } = await minify({ [options.filename]: sourceCode }, {
    module: options.module,
    ...options.minifyConfig,
  });
  if (typeof code !== 'string') throw new Error('Terser did not emit JavaScript code.');
  return code;
}

if (parentPort) {
  transform(workerData.sourceCode, JSON.parse(workerData.optionsJSON)).then(
    (code) => parentPort.postMessage(code),
    (error) => { throw error; },
  );
}

module.exports = { transform };
