const fs = require('node:fs');
const path = require('node:path');

const manifestPath = path.join(__dirname, '..', 'package.json');
const manifest = require(manifestPath);
const publisher = process.env.VSCE_PUBLISHER ?? '';
if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(publisher) || publisher === manifest.publisher) {
  throw new Error('Set VSCE_PUBLISHER to your Marketplace Publisher ID in the production environment.');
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
