// Preloaded only for `expo prebuild` in scripts/capture-screenshots.sh.
// Expo CLI 0.22 (SDK 52) reads `tar.default.extract`, but the workspace
// overrides tar to 7.x, whose CommonJS build has no default export. Adding
// one lets prebuild download its template. Later Expo CLIs skip this.
const path = require('path');

let tarPath;
try {
  const cli = path.dirname(require.resolve('@expo/cli/package.json', { paths: [process.cwd()] }));
  tarPath = require.resolve('tar', { paths: [cli] });
} catch {
  tarPath = undefined;
}

if (tarPath !== undefined) {
  const tar = require(tarPath);
  if (tar.__esModule === true && tar.default === undefined) {
    Object.defineProperty(tar, 'default', { value: tar, enumerable: false });
  }
}
