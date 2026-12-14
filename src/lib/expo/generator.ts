import zlib from "node:zlib";

export interface ExpoExportConfig {
  appName: string;
  slug: string;
  appUrl: string;
  androidPackage: string;
  iosBundleId: string;
  version: string;
  themeColor: string;
  orientation: "portrait" | "default";
}

export interface GeneratedExpoFile {
  path: string;
  data: Buffer;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [79, 70, 229]; // indigo-600 fallback
}

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function pngCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = PNG_CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(pngCrc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Generates a valid opaque RGB PNG icon (required by Apple App Store & Google Play Store)
 * with a crisp geometric center diamond emblem in pure Node.js.
 */
function createStoreIconPng(size: number, hexColor: string): Buffer {
  const [r, g, b] = parseHexRgb(hexColor);
  const rowBytes = 1 + size * 3;
  const raw = Buffer.alloc(rowBytes * size);
  const half = size / 2;
  const outerRadius = size * 0.28;
  const innerRadius = size * 0.14;

  for (let y = 0; y < size; y++) {
    const rowStart = y * rowBytes;
    raw[rowStart] = 0; // filter: None
    const dy = Math.abs(y - half);
    for (let x = 0; x < size; x++) {
      const dx = Math.abs(x - half);
      const manhattan = dx + dy;
      const px = rowStart + 1 + x * 3;
      if (manhattan <= outerRadius && manhattan >= innerRadius) {
        // Crisp white emblem ring
        raw[px] = 255;
        raw[px + 1] = 255;
        raw[px + 2] = 255;
      } else if (manhattan < innerRadius * 0.55) {
        // Subtle light center accent
        raw[px] = Math.min(255, r + 90);
        raw[px + 1] = Math.min(255, g + 90);
        raw[px + 2] = Math.min(255, b + 90);
      } else {
        raw[px] = r;
        raw[px + 1] = g;
        raw[px + 2] = b;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB (opaque — passes Apple App Store alpha check)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export function sanitizeExpoSlug(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "appforge-mobile";
}

export function sanitizeBundleId(raw: string, fallbackSlug: string): string {
  const parts = raw
    .trim()
    .toLowerCase()
    .split(".")
    .map((p) => p.replace(/[^a-z0-9]/g, ""))
    .filter(Boolean);

  if (parts.length >= 2) {
    return parts
      .map((p) => (/^[a-z]/.test(p) ? p : `a${p}`))
      .join(".");
  }

  const safeLeaf = fallbackSlug.replace(/[^a-z0-9]/g, "") || "app";
  const leaf = /^[a-z]/.test(safeLeaf) ? safeLeaf : `app${safeLeaf}`;
  return `com.appforge.${leaf}`;
}

export function generateExpoStoreProject(
  config: ExpoExportConfig
): GeneratedExpoFile[] {
  const slug = sanitizeExpoSlug(config.slug || config.appName);
  const scheme = slug.replace(/[^a-z0-9]/g, "") || "appforge";
  const androidPackage = sanitizeBundleId(config.androidPackage, slug);
  const iosBundleId = sanitizeBundleId(config.iosBundleId, slug);
  const version = /^\d+\.\d+\.\d+$/.test(config.version.trim())
    ? config.version.trim()
    : "1.0.0";
  const themeColor = /^#[0-9a-fA-F]{6}$/.test(config.themeColor.trim())
    ? config.themeColor.trim()
    : "#0f172a";

  const packageJson = JSON.stringify(
    {
      name: slug,
      version,
      main: "index.ts",
      private: true,
      scripts: {
        start: "expo start",
        android: "expo start --android",
        ios: "expo start --ios",
        web: "expo start --web",
        "build:android:apk": "eas build --platform android --profile preview",
        "build:android:store":
          "eas build --platform android --profile production",
        "build:ios:store": "eas build --platform ios --profile production",
        "build:all": "eas build --platform all --profile production",
        "submit:android": "eas submit --platform android",
        "submit:ios": "eas submit --platform ios",
      },
      dependencies: {
        expo: "~52.0.37",
        "expo-splash-screen": "~0.29.22",
        "expo-status-bar": "~2.0.1",
        react: "18.3.1",
        "react-native": "0.76.7",
        "react-native-safe-area-context": "4.12.0",
        "react-native-webview": "13.12.5",
      },
      devDependencies: {
        "@babel/core": "^7.25.2",
        "@types/react": "~18.3.12",
        typescript: "^5.3.3",
      },
    },
    null,
    2
  );

  const appJson = JSON.stringify(
    {
      expo: {
        name: config.appName.trim().slice(0, 50) || "AppForge Mobile",
        slug,
        version,
        orientation: config.orientation,
        scheme,
        icon: "./assets/icon.png",
        userInterfaceStyle: "automatic",
        newArchEnabled: true,
        backgroundColor: themeColor,
        splash: {
          image: "./assets/splash-icon.png",
          resizeMode: "contain",
          backgroundColor: themeColor,
        },
        ios: {
          supportsTablet: true,
          bundleIdentifier: iosBundleId,
          buildNumber: "1",
          infoPlist: {
            ITSAppUsesNonExemptEncryption: false,
          },
        },
        android: {
          package: androidPackage,
          versionCode: 1,
          adaptiveIcon: {
            foregroundImage: "./assets/adaptive-icon.png",
            backgroundColor: themeColor,
          },
        },
        plugins: [
          [
            "expo-splash-screen",
            {
              backgroundColor: themeColor,
              image: "./assets/splash-icon.png",
              imageWidth: 200,
            },
          ],
        ],
        extra: {
          appUrl: config.appUrl,
        },
      },
    },
    null,
    2
  );

  const easJson = JSON.stringify(
    {
      cli: {
        version: ">= 14.0.0",
        appVersionSource: "remote",
      },
      build: {
        development: {
          developmentClient: true,
          distribution: "internal",
        },
        preview: {
          distribution: "internal",
          android: {
            buildType: "apk",
          },
        },
        production: {
          autoIncrement: true,
          android: {
            buildType: "app-bundle",
          },
        },
      },
      submit: {
        production: {},
      },
    },
    null,
    2
  );

  const appTsx = `import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { WebView, type WebViewNavigation } from "react-native-webview";

const APP_URL = ${JSON.stringify(config.appUrl)};
const APP_HOST = (() => {
  try {
    return new URL(APP_URL).host;
  } catch {
    return "";
  }
})();

function MainApp() {
  const webViewRef = useRef<WebView>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canGoBack && webViewRef.current) {
        webViewRef.current.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [canGoBack]);

  const handleNavChange = useCallback((navState: WebViewNavigation) => {
    setCanGoBack(navState.canGoBack);
  }, []);

  const handleRetry = useCallback(() => {
    setLoadError(null);
    setLoading(true);
    webViewRef.current?.reload();
  }, []);

  return (
    <SafeAreaView style={styles.container} edges={["top", "left", "right", "bottom"]}>
      <StatusBar style="light" />

      {loadError ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorTitle}>Unable to Connect</Text>
          <Text style={styles.errorText}>{loadError}</Text>
          <Pressable style={styles.retryButton} onPress={handleRetry}>
            <Text style={styles.retryLabel}>Retry Connection</Text>
          </Pressable>
        </View>
      ) : (
        <WebView
          ref={webViewRef}
          source={{ uri: APP_URL }}
          style={styles.webview}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsBackForwardNavigationGestures
          pullToRefreshEnabled
          startInLoadingState
          onNavigationStateChange={handleNavChange}
          onLoadEnd={() => setLoading(false)}
          onError={(e) => {
            setLoading(false);
            setLoadError(
              e.nativeEvent.description ||
                "Please check your internet connection and try again."
            );
          }}
          onShouldStartLoadWithRequest={(req) => {
            if (!req.url || req.url.startsWith("about:")) return true;
            if (req.url.startsWith("mailto:") || req.url.startsWith("tel:")) {
              Linking.openURL(req.url).catch(() => {});
              return false;
            }
            try {
              const targetHost = new URL(req.url).host;
              if (APP_HOST && targetHost && targetHost !== APP_HOST && req.navigationType === "click") {
                Linking.openURL(req.url).catch(() => {});
                return false;
              }
            } catch {
              // Allow relative or non-standard URLs inside WebView
            }
            return true;
          }}
        />
      )}

      {loading && !loadError && (
        <View style={styles.loaderOverlay} pointerEvents="none">
          <ActivityIndicator size="large" color="#818cf8" />
        </View>
      )}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: ${JSON.stringify(themeColor)},
  },
  webview: {
    flex: 1,
    backgroundColor: ${JSON.stringify(themeColor)},
  },
  loaderOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ${JSON.stringify(themeColor)},
  },
  errorBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  errorTitle: {
    color: "#ffffff",
    fontSize: 20,
    fontWeight: "700",
    marginBottom: 8,
  },
  errorText: {
    color: "#cbd5e1",
    fontSize: 14,
    textAlign: "center",
    marginBottom: 20,
    lineHeight: 20,
  },
  retryButton: {
    backgroundColor: "#4f46e5",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
  },
  retryLabel: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "600",
  },
});
`;

  const indexTs = `import { registerRootComponent } from "expo";
import App from "./App";

registerRootComponent(App);
`;

  const tsconfigJson = JSON.stringify(
    {
      extends: "expo/tsconfig.base",
      compilerOptions: {
        strict: true,
      },
    },
    null,
    2
  );

  const babelConfigJs = `module.exports = function (api) {
  api.cache(true);
  return {
    presets: ["babel-preset-expo"],
  };
};
`;

  const gitignore = `node_modules/
.expo/
dist/
web-build/
*.jks
*.p8
*.p12
*.key
*.mobileprovision
*.orig.*
.DS_Store
`;

  const readmeMd = `# ${config.appName} — Expo Mobile App (Google Play & Apple App Store)

Generated by **AppForge Studio** for Android (\`${androidPackage}\`) and iOS (\`${iosBundleId}\`).

- **Live Web App URL:** ${config.appUrl}
- **Instant Updates:** Any changes you deploy on Vercel automatically appear inside your installed Android & iOS apps without waiting for app-store re-review.
- **Custom Icons:** Replace \`assets/icon.png\` (1024×1024), \`assets/adaptive-icon.png\` (1024×1024), and \`assets/splash-icon.png\` (512×512) with your own brand artwork before store submission.

---

## 1. Test Locally on Your Phone (Expo Go)
\`\`\`bash
npm install
npx expo start
\`\`\`
Scan the QR code in the terminal using the **Expo Go** app on Android or iOS.

---

## 2. Build for Google Play Store (.aab) & Apple App Store (.ipa)
Install and sign in to Expo Application Services (EAS):
\`\`\`bash
npm install -g eas-cli
eas login
eas init
\`\`\`

### Test Android APK directly on a phone:
\`\`\`bash
npx eas build --platform android --profile preview
\`\`\`

### Production Store Builds (Play Store .aab + iOS .ipa):
\`\`\`bash
npx eas build --platform android --profile production
npx eas build --platform ios --profile production
\`\`\`
*(Or build both at once: \`npx eas build --platform all --profile production\`)*

---

## 3. Submit Directly to Google Play & Apple App Store
\`\`\`bash
npx eas submit --platform android
npx eas submit --platform ios
\`\`\`
`;

  // Store-compliant PNG icons (1024x1024 opaque RGB for Apple/Google Play + 512x512 splash)
  const iconPng = createStoreIconPng(1024, themeColor);
  const splashPng = createStoreIconPng(512, themeColor);

  return [
    { path: "package.json", data: Buffer.from(packageJson, "utf8") },
    { path: "app.json", data: Buffer.from(appJson, "utf8") },
    { path: "eas.json", data: Buffer.from(easJson, "utf8") },
    { path: "App.tsx", data: Buffer.from(appTsx, "utf8") },
    { path: "index.ts", data: Buffer.from(indexTs, "utf8") },
    { path: "tsconfig.json", data: Buffer.from(tsconfigJson, "utf8") },
    { path: "babel.config.js", data: Buffer.from(babelConfigJs, "utf8") },
    { path: ".gitignore", data: Buffer.from(gitignore, "utf8") },
    { path: "README.md", data: Buffer.from(readmeMd, "utf8") },
    { path: "assets/icon.png", data: iconPng },
    { path: "assets/adaptive-icon.png", data: iconPng },
    { path: "assets/splash-icon.png", data: splashPng },
  ];
}
