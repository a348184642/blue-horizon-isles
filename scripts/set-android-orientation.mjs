import fs from 'fs';
const p = 'android/app/src/main/AndroidManifest.xml';
let s = fs.readFileSync(p, 'utf8');
if (s.includes('android:screenOrientation=')) {
  s = s.replace(/android:screenOrientation="[^"]*"/g, 'android:screenOrientation="sensorLandscape"');
} else {
  s = s.replace('android:name=".MainActivity"', 'android:screenOrientation="sensorLandscape"\n            android:name=".MainActivity"');
}
fs.writeFileSync(p, s);
console.log('Android orientation set to sensorLandscape');
