import fs from 'node:fs';
import path from 'node:path';

const src = path.resolve('www/icon.png');
const resDir = path.resolve('android/app/src/main/res');

if (!fs.existsSync(src) || !fs.existsSync(resDir)) {
  console.log('Skipping icon copy: source or android res dir not found.');
  process.exit(0);
}

const mipmaps = ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi'];
for (const dir of mipmaps) {
  const targetDir = path.join(resDir, dir);
  if (fs.existsSync(targetDir)) {
    fs.copyFileSync(src, path.join(targetDir, 'ic_launcher.png'));
    fs.copyFileSync(src, path.join(targetDir, 'ic_launcher_round.png'));
    fs.copyFileSync(src, path.join(targetDir, 'ic_launcher_foreground.png'));
  }
}

const anydpi = path.join(resDir, 'mipmap-anydpi-v26');
if (fs.existsSync(anydpi)) {
  fs.rmSync(anydpi, { recursive: true, force: true });
}
console.log('Applied Blue Horizon Isles icon to Android project.');
