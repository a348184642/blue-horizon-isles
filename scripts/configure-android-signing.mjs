import fs from 'fs';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const versionName = String(pkg.version || '8.5.5');
const versionCode = Math.max(1, parseInt(process.env.ANDROID_VERSION_CODE || '101', 10) || 101);
const gradlePath = 'android/app/build.gradle';

if (!fs.existsSync(gradlePath)) {
  throw new Error(`build.gradle not found at ${gradlePath}`);
}

let gradle = fs.readFileSync(gradlePath, 'utf8');

// 1. Update versionCode & versionName inside defaultConfig
if (/versionCode\s+\d+/.test(gradle)) {
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
} else {
  gradle = gradle.replace(/defaultConfig\s*\{/, `defaultConfig {\n        versionCode ${versionCode}`);
}

if (/versionName\s+"[^"]*"/.test(gradle)) {
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);
} else {
  gradle = gradle.replace(/defaultConfig\s*\{/, `defaultConfig {\n        versionName "${versionName}"`);
}

// 2. Inject persistent release signingConfig (PKCS#12) reading credentials from env
const signingBlock = `    signingConfigs {
        release {
            storeFile file("release-keystore.p12")
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            storeType "PKCS12"
            v1SigningEnabled true
            v2SigningEnabled true
        }
    }
`;

if (!gradle.includes('signingConfigs {')) {
  gradle = gradle.replace(/buildTypes\s*\{/, `${signingBlock}    buildTypes {`);
}

// 3. Ensure buildTypes.release uses signingConfigs.release and keeps minifyEnabled false
gradle = gradle.replace(
  /(buildTypes\s*\{[\s\S]*?release\s*\{)([\s\S]*?)(\n\s*\})/,
  (match, head, body, tail) => {
    let updated = body;
    if (!/signingConfig\s+signingConfigs\.release/.test(updated)) {
      updated = `\n            signingConfig signingConfigs.release${updated}`;
    }
    if (/minifyEnabled\s+true/.test(updated)) {
      updated = updated.replace(/minifyEnabled\s+true/, 'minifyEnabled false');
    }
    return `${head}${updated}${tail}`;
  }
);

fs.writeFileSync(gradlePath, gradle, 'utf8');
console.log(`[signing] Configured ${gradlePath}: versionName=${versionName}, versionCode=${versionCode}, signingConfig=release (PKCS12)`);
