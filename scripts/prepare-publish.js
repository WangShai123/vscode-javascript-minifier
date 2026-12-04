const fs = require('node:fs');
const path = require('node:path');

const manifestPath = path.join(__dirname, '..', 'package.json');
const manifest = require(manifestPath);
const publisher = process.env.VSCE_PUBLISHER || manifest.publisher;
if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(publisher ?? '')) {
  throw new Error('Set a valid Marketplace Publisher ID in package.json or in the production VSCE_PUBLISHER variable.');
}

const tag = `v${manifest.version}`;
if (process.env.GITHUB_REF !== `refs/tags/${tag}`) {
  throw new Error(`The release tag must match package.json version (${tag}).`);
}

manifest.publisher = publisher;
manifest.repository = {
  type: 'git',
  url: `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}.git`,
};
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
