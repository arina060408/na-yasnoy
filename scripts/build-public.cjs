const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const outputRoot = path.join(root, 'dist');
fs.mkdirSync(outputRoot, { recursive: true });
const output = fs.mkdtempSync(path.join(outputRoot, 'site-'));

const publicFiles = [
  'index.html',
  'robots.txt',
  'sitemap.xml',
  'google7c82f85cf5079b43.html',
  'yandex_ddb7c815160c405d.html',
];
const publicAssets = [
  ['css', /\.css$/i],
  ['js', /\.js$/i],
  ['img', /\.(?:avif|gif|jpe?g|png|svg|webp|mov|mp4)$/i],
];

for (const name of publicFiles) {
  fs.copyFileSync(path.join(root, name), path.join(output, name));
}

for (const [directory, extension] of publicAssets) {
  const source = path.join(root, directory);
  const target = path.join(output, directory);
  fs.mkdirSync(target);
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (entry.isFile() && extension.test(entry.name)) {
      fs.copyFileSync(path.join(source, entry.name), path.join(target, entry.name));
    }
  }
}

console.log(path.relative(root, output));
