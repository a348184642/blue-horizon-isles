import fs from 'fs';
import path from 'path';

// 1. Update AndroidManifest.xml: allow portrait + landscape (fullUser), configChanges without reload, resizeableActivity
const manifestPath = 'android/app/src/main/AndroidManifest.xml';
let manifest = fs.readFileSync(manifestPath, 'utf8');

if (manifest.includes('android:screenOrientation=')) {
  manifest = manifest.replace(/android:screenOrientation="[^"]*"/g, 'android:screenOrientation="fullUser"');
} else {
  manifest = manifest.replace(
    'android:name=".MainActivity"',
    'android:screenOrientation="fullUser"\n            android:name=".MainActivity"'
  );
}

if (manifest.includes('android:configChanges=')) {
  manifest = manifest.replace(
    /android:configChanges="[^"]*"/g,
    'android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|density"'
  );
}

if (!manifest.includes('android:resizeableActivity=')) {
  manifest = manifest.replace(
    'android:name=".MainActivity"',
    'android:resizeableActivity="true"\n            android:name=".MainActivity"'
  );
}
fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('[v7.0] AndroidManifest.xml updated (fullUser + seamless orientation configChanges)');

// 2. Update styles.xml + values-v28 + values-v30 for TRUE edge-to-edge fullscreen & punch-hole cutout (OPPO Find X9 Pro / ColorOS / HyperOS / OneUI)
const resDir = 'android/app/src/main/res';
const stylesPath = path.join(resDir, 'values', 'styles.xml');
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  const injectItems = `
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowBackground">#041226</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowTranslucentStatus">false</item>
        <item name="android:windowTranslucentNavigation">false</item>`;
  if (!styles.includes('android:windowFullscreen')) {
    styles = styles.replace(
      /(<style\s+name="AppTheme\.NoActionBar"[^>]*>)/,
      `$1${injectItems}`
    );
    fs.writeFileSync(stylesPath, styles, 'utf8');
  }
}

const v28Dir = path.join(resDir, 'values-v28');
fs.mkdirSync(v28Dir, { recursive: true });
fs.writeFileSync(
  path.join(v28Dir, 'styles.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowBackground">#041226</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLayoutInDisplayCutoutMode">shortEdges</item>
    </style>
</resources>
`,
  'utf8'
);

const v30Dir = path.join(resDir, 'values-v30');
fs.mkdirSync(v30Dir, { recursive: true });
fs.writeFileSync(
  path.join(v30Dir, 'styles.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowBackground">#041226</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLayoutInDisplayCutoutMode">always</item>
    </style>
</resources>
`,
  'utf8'
);
console.log('[v7.0] styles.xml + values-v28/v30 cutout fullscreen styles written');

// 3. Upgrade MainActivity.java: immersive sticky fullscreen + cutout always + JS bridge for orientation switching
const mainActivityPath = 'android/app/src/main/java/com/bluehorizon/floatingisles/MainActivity.java';
if (fs.existsSync(mainActivityPath)) {
  const javaCode = `package com.bluehorizon.floatingisles;

import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyImmersiveFullscreen();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.setBackgroundColor(Color.parseColor("#041226"));
            webView.addJavascriptInterface(new AndroidNativeBridge(), "AndroidNative");
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
        }
    }

    private void applyImmersiveFullscreen() {
        Window window = getWindow();
        if (window == null) return;

        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);

        WindowManager.LayoutParams lp = window.getAttributes();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        window.setAttributes(lp);

        View decorView = window.getDecorView();
        decorView.setBackgroundColor(Color.parseColor("#041226"));
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    private class AndroidNativeBridge {
        @JavascriptInterface
        public boolean isNative() {
            return true;
        }

        @JavascriptInterface
        public void applyFullscreen() {
            runOnUiThread(() -> applyImmersiveFullscreen());
        }

        @JavascriptInterface
        public void setOrientation(String mode) {
            runOnUiThread(() -> {
                if ("landscape".equals(mode)) {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                } else if ("portrait".equals(mode)) {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
                } else {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_USER);
                }
                applyImmersiveFullscreen();
            });
        }
    }
}
`;
  fs.writeFileSync(mainActivityPath, javaCode, 'utf8');
  console.log('[v7.0] MainActivity.java upgraded with edge-to-edge cutout fullscreen & AndroidNative orientation bridge');
} else {
  console.warn('[v7.0] MainActivity.java not found at', mainActivityPath);
}
