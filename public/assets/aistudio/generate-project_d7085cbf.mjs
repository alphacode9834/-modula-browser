import fs from 'node:fs/promises';
import path from 'node:path';

const SEARCH_URLS = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=' },
  startpage: { name: 'Startpage', url: 'https://www.startpage.com/do/search?q=' },
  kagi: { name: 'Kagi', url: 'https://kagi.com/search?q=' },
};

const MODULE_FLAGS = [
  ['ad-tracker-shield', 'MODULE_AD_SHIELD'],
  ['script-lite', 'MODULE_SCRIPT_LITE'],
  ['image-lazy', 'MODULE_IMAGE_LAZY'],
  ['tab-freezer', 'MODULE_TAB_FREEZER'],
  ['bottom-omnibox', 'MODULE_BOTTOM_OMNIBOX'],
  ['multi-tab-strip', 'MODULE_MULTI_TAB_STRIP'],
  ['speed-dial', 'MODULE_SPEED_DIAL'],
  ['gesture-bar', 'MODULE_GESTURE_BAR'],
  ['floating-fab', 'MODULE_FLOATING_FAB'],
  ['theme-engine', 'MODULE_THEME_ENGINE'],
  ['force-dark-web', 'MODULE_FORCE_DARK_WEB'],
  ['reader-mode', 'MODULE_READER_MODE'],
  ['custom-css-injector', 'MODULE_CUSTOM_CSS'],
  ['quick-find', 'MODULE_QUICK_FIND'],
  ['privacy-vault', 'MODULE_PRIVACY_VAULT'],
  ['desktop-ua', 'MODULE_DESKTOP_UA'],
  ['download-shelf', 'MODULE_DOWNLOAD_SHELF'],
];

const DEFAULT_SHORTCUTS = [
  { title: 'Wikipedia', url: 'https://en.wikipedia.org', accent: '#2563EB', letter: 'W' },
  { title: 'DuckDuckGo', url: 'https://duckduckgo.com', accent: '#EA580C', letter: 'D' },
  { title: 'GitHub', url: 'https://github.com', accent: '#0F172A', letter: 'G' },
  { title: 'News', url: 'https://news.ycombinator.com', accent: '#16A34A', letter: 'N' },
];

const PACKAGE_ID_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const APP_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,31}$/;
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function escKotlin(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$').replace(/\r?\n/g, '\\n');
}

function escXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, "\\'");
}

async function writeConfined(baseDir, relPath, content) {
  const root = path.resolve(baseDir);
  const target = path.resolve(root, relPath.replace(/^\/+/, ''));
  if (!target.startsWith(root + path.sep)) {
    throw new Error(`Refusing to write outside build dir: ${relPath}`);
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

async function main() {
  const b64 = process.env.CONFIG_B64 || '';
  if (!b64) throw new Error('CONFIG_B64 environment variable is required.');
  const raw = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));

  const appName = typeof raw.appName === 'string' && APP_NAME_RE.test(raw.appName.trim()) ? raw.appName.trim() : 'Modula';
  const pkg = typeof raw.packageId === 'string' && PACKAGE_ID_RE.test(raw.packageId.trim()) ? raw.packageId.trim() : 'com.modula.browser';
  const pkgPath = pkg.replace(/\./g, '/');
  const search = SEARCH_URLS[raw.searchEngine] || SEARCH_URLS.duckduckgo;
  const themeMode = ['light', 'graphite', 'amoled'].includes(raw.themeMode) ? raw.themeMode : 'graphite';
  const accentColor = typeof raw.accentColor === 'string' && HEX_RE.test(raw.accentColor) ? raw.accentColor : '#2563EB';
  const cornerRadius = ['sharp', 'balanced', 'pill'].includes(raw.cornerRadius) ? raw.cornerRadius : 'balanced';
  const density = ['compact', 'standard', 'comfortable'].includes(raw.density) ? raw.density : 'standard';
  const fontScale = Math.min(125, Math.max(85, Number(raw.fontScale) || 100));
  const customCss = typeof raw.customCss === 'string' ? raw.customCss.slice(0, 4096) : '';
  const mods = raw.enabledModules && typeof raw.enabledModules === 'object' ? raw.enabledModules : {};

  // Support both exact module IDs and any older alias keys from previous workers
  const resolveFlag = (id) => {
    if (mods[id] !== undefined) return Boolean(mods[id]);
    const aliases = {
      'multi-tab-strip': 'tab-strip',
      'gesture-bar': 'swipe-gestures',
      'theme-engine': 'amoled-theme-engine',
      'quick-find': 'find-in-page',
      'privacy-vault': 'session-burn',
      'download-shelf': 'download-queue',
      'image-lazy': 'image-lazy-defer',
    };
    const alt = aliases[id];
    return alt ? Boolean(mods[alt]) : false;
  };

  let activeCount = 0;
  const buildConfigFlags = MODULE_FLAGS.map(([id, flag]) => {
    const enabled = resolveFlag(id);
    if (enabled) activeCount += 1;
    return `        buildConfigField("boolean", "${flag}", "${enabled}")`;
  }).join('\n');

  const shortcuts = [];
  if (Array.isArray(raw.shortcuts)) {
    for (const sc of raw.shortcuts.slice(0, 12)) {
      if (!sc || typeof sc !== 'object') continue;
      const title = typeof sc.title === 'string' ? sc.title.trim().slice(0, 28) : '';
      const rawUrl = typeof sc.url === 'string' ? sc.url.trim().slice(0, 256) : '';
      if (!title || !rawUrl) continue;
      try {
        const u = new URL(rawUrl);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
        shortcuts.push({
          title,
          url: u.toString(),
          accent: typeof sc.accent === 'string' && HEX_RE.test(sc.accent) ? sc.accent : accentColor,
          letter: title.charAt(0).toUpperCase(),
        });
      } catch {
        // skip invalid shortcut
      }
    }
  }
  const finalShortcuts = shortcuts.length > 0 ? shortcuts : DEFAULT_SHORTCUTS;
  const shortcutsB64 = Buffer.from(JSON.stringify(finalShortcuts), 'utf8').toString('base64');
  const customCssB64 = Buffer.from(customCss, 'utf8').toString('base64');

  const outDir = path.resolve('android-build');
  await fs.rm(outDir, { recursive: true, force: true });

  const slug = appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'modula';
  await writeConfined(outDir, '.apk-slug', slug);

  await writeConfined(outDir, 'settings.gradle.kts', `pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "${escKotlin(appName)}"
include(":app")
`);

  await writeConfined(outDir, 'build.gradle.kts', `plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
`);

  await writeConfined(outDir, 'gradle.properties', `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
`);

  await writeConfined(outDir, 'app/build.gradle.kts', `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "${pkg}"
    compileSdk = 35

    defaultConfig {
        applicationId = "${pkg}"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

${buildConfigFlags}
        buildConfigField("int", "ACTIVE_MODULE_COUNT", "${activeCount}")
        buildConfigField("String", "APP_DISPLAY_NAME", "\\"${escKotlin(appName)}\\"")
        buildConfigField("String", "DEFAULT_SEARCH_NAME", "\\"${escKotlin(search.name)}\\"")
        buildConfigField("String", "DEFAULT_SEARCH_URL", "\\"${search.url}\\"")
        buildConfigField("String", "THEME_MODE", "\\"${themeMode}\\"")
        buildConfigField("String", "ACCENT_HEX", "\\"${accentColor}\\"")
        buildConfigField("String", "CORNER_RADIUS", "\\"${cornerRadius}\\"")
        buildConfigField("String", "UI_DENSITY", "\\"${density}\\"")
        buildConfigField("int", "FONT_SCALE_PCT", "${fontScale}")
        buildConfigField("String", "SHORTCUTS_B64", "\\"${shortcutsB64}\\"")
        buildConfigField("String", "CUSTOM_CSS_B64", "\\"${customCssB64}\\"")
    }

    signingConfigs {
        create("release") {
            val ksPath = System.getenv("MODULA_KEYSTORE_PATH")
            if (!ksPath.isNullOrBlank()) {
                storeFile = file(ksPath)
                storePassword = System.getenv("MODULA_KEYSTORE_PASSWORD") ?: "modula123"
                keyAlias = System.getenv("MODULA_KEY_ALIAS") ?: "modula"
                keyPassword = System.getenv("MODULA_KEY_PASSWORD") ?: "modula123"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            if (!System.getenv("MODULA_KEYSTORE_PATH").isNullOrBlank()) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")
}
`);

  await writeConfined(outDir, 'app/proguard-rules.pro', `-optimizationpasses 5
-assumenosideeffects class android.util.Log { public static *** d(...); public static *** v(...); }
`);

  await writeConfined(outDir, 'app/src/main/AndroidManifest.xml', `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:allowBackup="false"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.Modula"
        android:hardwareAccelerated="true">
        <meta-data android:name="android.webkit.WebView.MetricsOptOut" android:value="true" />
        <meta-data android:name="android.webkit.WebView.EnableSafeBrowsing" android:value="true" />
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:windowSoftInputMode="adjustResize"
            android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" />
                <data android:scheme="http" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`);

  await writeConfined(outDir, 'app/src/main/res/values/strings.xml', `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${escXml(appName)}</string>
</resources>
`);

  await writeConfined(outDir, 'app/src/main/res/values/themes.xml', `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.Modula" parent="Theme.Material3.DayNight.NoActionBar" />
</resources>
`);

  await writeConfined(outDir, `app/src/main/java/${pkgPath}/MainActivity.kt`, `package ${pkg}

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.text.Editable
import android.text.TextUtils
import android.text.TextWatcher
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.net.URLEncoder
import java.util.concurrent.atomic.AtomicInteger

class MainActivity : AppCompatActivity() {

    private data class BrowserTab(
        val id: Long,
        val webView: WebView,
        var title: String = "New Tab",
        var url: String = START_URL,
        var frozen: Boolean = false,
        val blockedCount: AtomicInteger = AtomicInteger(0)
    )

    private data class DownloadEntry(
        val filename: String,
        val url: String
    )

    companion object {
        private const val START_URL = "modula://start"
        private const val DESKTOP_UA =
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    }

    private val tabs = mutableListOf<BrowserTab>()
    private val downloads = mutableListOf<DownloadEntry>()
    private var activeTabIndex = 0
    private var nextTabId = 1L

    private var desktopModeActive = false
    private var readerModeActive = false
    private var findBarVisible = false
    private var tabTrayVisible = false
    private var downloadsVisible = false
    private var fabMenuVisible = false

    private lateinit var webContainer: FrameLayout
    private lateinit var progressBar: ProgressBar
    private lateinit var urlInput: EditText
    private lateinit var shieldText: TextView
    private lateinit var backBtn: TextView
    private var forwardBtn: TextView? = null
    private lateinit var reloadBtn: TextView
    private var readerBtn: TextView? = null
    private var findBtn: TextView? = null
    private var tabCountBtn: TextView? = null
    private var tabStripContainer: LinearLayout? = null
    private var findBarView: LinearLayout? = null
    private var findInput: EditText? = null
    private var findMatchLabel: TextView? = null
    private var burnBanner: TextView? = null
    private var tabTrayOverlay: LinearLayout? = null
    private var tabTrayList: LinearLayout? = null
    private var tabTrayHeader: TextView? = null
    private var downloadsOverlay: LinearLayout? = null
    private var downloadsList: LinearLayout? = null
    private var downloadsToggleLabel: TextView? = null
    private var desktopToggleLabel: TextView? = null
    private var fabMenuCard: LinearLayout? = null

    private val effectiveTheme: String
        get() = if (BuildConfig.MODULE_THEME_ENGINE) BuildConfig.THEME_MODE else "light"

    private val isDarkTheme: Boolean
        get() = effectiveTheme != "light"

    private val accentColor: Int by lazy {
        val hex = if (BuildConfig.MODULE_THEME_ENGINE) BuildConfig.ACCENT_HEX else "#2563EB"
        try { Color.parseColor(hex) } catch (_: Exception) { Color.parseColor("#2563EB") }
    }

    private val chromeBgColor: Int by lazy {
        when (effectiveTheme) {
            "amoled" -> Color.parseColor("#000000")
            "graphite" -> Color.parseColor("#0F172A")
            else -> Color.parseColor("#FFFFFF")
        }
    }

    private val chromeTextColor: Int by lazy {
        if (isDarkTheme) Color.parseColor("#F8FAFC") else Color.parseColor("#0F172A")
    }

    private val chromeMutedColor: Int by lazy {
        if (isDarkTheme) Color.parseColor("#94A3B8") else Color.parseColor("#64748B")
    }

    private val chromeBorderColor: Int by lazy {
        when (effectiveTheme) {
            "amoled" -> Color.parseColor("#1F2937")
            "graphite" -> Color.parseColor("#1E293B")
            else -> Color.parseColor("#E4E7EC")
        }
    }

    private val inputBgColor: Int by lazy {
        when (effectiveTheme) {
            "amoled" -> Color.parseColor("#111111")
            "graphite" -> Color.parseColor("#1E293B")
            else -> Color.parseColor("#F1F5F9")
        }
    }

    private val inputBorderColor: Int by lazy {
        when (effectiveTheme) {
            "amoled" -> Color.parseColor("#262626")
            "graphite" -> Color.parseColor("#334155")
            else -> Color.parseColor("#E2E8F0")
        }
    }

    private val pageBgHex: String by lazy {
        val pageDark = BuildConfig.MODULE_FORCE_DARK_WEB || isDarkTheme
        when {
            effectiveTheme == "amoled" && pageDark -> "#000000"
            pageDark -> "#0B1120"
            else -> "#FFFFFF"
        }
    }

    private val cardRadiusDp: Float by lazy {
        if (!BuildConfig.MODULE_THEME_ENGINE) 10f
        else when (BuildConfig.CORNER_RADIUS) {
            "sharp" -> 4f
            "pill" -> 22f
            else -> 12f
        }
    }

    private val omniboxRadiusDp: Float by lazy {
        if (!BuildConfig.MODULE_THEME_ENGINE) 10f
        else when (BuildConfig.CORNER_RADIUS) {
            "sharp" -> 4f
            "pill" -> 99f
            else -> 12f
        }
    }

    private val customCssText: String by lazy {
        try {
            String(Base64.decode(BuildConfig.CUSTOM_CSS_B64, Base64.DEFAULT), Charsets.UTF_8)
        } catch (_: Exception) {
            ""
        }
    }

    private val blockedHosts = setOf(
        "doubleclick.net", "googlesyndication.com", "google-analytics.com",
        "googletagmanager.com", "googleadservices.com", "adservice.google.com",
        "facebook.net", "connect.facebook.net", "adnxs.com", "taboola.com",
        "outbrain.com", "scorecardresearch.com", "hotjar.com", "mixpanel.com",
        "amazon-adsystem.com", "criteo.com", "pubmatic.com", "rubiconproject.com",
        "openx.net", "casalemedia.com", "adsrvr.org", "quantserve.com",
        "segment.io", "amplitude.com", "fullstory.com", "clarity.ms",
        "sentry.io", "newrelic.com", "tiktokw.us", "analytics.tiktok.com"
    )

    private val heavyWidgetHosts = setOf(
        "intercom.io", "widget.intercom.io", "drift.com", "js.driftt.com",
        "zendesk.com", "static.zdassets.com", "crisp.chat", "client.crisp.chat",
        "hubspot.com", "js.hs-scripts.com", "snap.licdn.com", "bat.bing.com",
        "platform.twitter.com", "connect.facebook.net"
    )

    private fun dp(v: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics).toInt()

    private fun dpF(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)

    private fun roundedBox(fill: Int, stroke: Int = Color.TRANSPARENT, radiusDp: Float = cardRadiusDp, strokeDp: Float = 1f): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            setColor(fill)
            cornerRadius = dpF(radiusDp)
            if (stroke != Color.TRANSPARENT) {
                setStroke(dp(strokeDp), stroke)
            }
        }
    }

    private fun hairline(): View = View(this).apply {
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1f))
        setBackgroundColor(chromeBorderColor)
    }

    private fun makeIconBtn(label: String, color: Int = chromeTextColor, sizeSp: Float = 16f, onClick: () -> Unit): TextView {
        return TextView(this).apply {
            text = label
            setTextColor(color)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
            gravity = Gravity.CENTER
            minWidth = dp(34f)
            minHeight = dp(36f)
            setPadding(dp(6f), dp(4f), dp(6f), dp(4f))
            background = roundedBox(Color.TRANSPARENT, Color.TRANSPARENT, 8f)
            setOnClickListener { onClick() }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Match Android system bars to the chosen Modula theme
        window.statusBarColor = chromeBgColor
        window.navigationBarColor = chromeBgColor
        val insets = WindowCompat.getInsetsController(window, window.decorView)
        insets.isAppearanceLightStatusBars = !isDarkTheme
        insets.isAppearanceLightNavigationBars = !isDarkTheme

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(chromeBgColor)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        // Respect Android 15+ edge-to-edge status bar, camera cutout, nav bar, and IME keyboard
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, windowInsets ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        // Loading progress hairline
        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(2.5f))
            max = 100
            progress = 0
            visibility = View.INVISIBLE
            progressDrawable.setTint(accentColor)
        }
        root.addView(progressBar)

        // Multi-Tab Strip (if enabled)
        if (BuildConfig.MODULE_MULTI_TAB_STRIP) {
            val stripScroll = HorizontalScrollView(this).apply {
                isHorizontalScrollBarEnabled = false
                setBackgroundColor(chromeBgColor)
                setPadding(dp(8f), dp(6f), dp(8f), dp(6f))
            }
            val strip = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            tabStripContainer = strip
            stripScroll.addView(strip)
            root.addView(stripScroll)
            root.addView(hairline())
        }

        val omnibox = buildOmniboxView()
        if (!BuildConfig.MODULE_BOTTOM_OMNIBOX) {
            root.addView(omnibox)
            root.addView(hairline())
        }

        // Find in Page Bar (if enabled)
        if (BuildConfig.MODULE_QUICK_FIND) {
            val findBar = buildFindBarView().apply { visibility = View.GONE }
            findBarView = findBar
            root.addView(findBar)
        }

        // Session Burn status banner
        val banner = TextView(this).apply {
            visibility = View.GONE
            setBackgroundColor(Color.parseColor("#DC2626"))
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            gravity = Gravity.CENTER
            setPadding(dp(12f), dp(6f), dp(12f), dp(6f))
            text = "Session cookies, cache, and tabs wiped."
        }
        burnBanner = banner
        root.addView(banner)

        // Main Viewport Container (WebViews + Floating FAB + Tab Tray + Downloads Drawer)
        val viewportStack = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
            setBackgroundColor(Color.parseColor(pageBgHex))
        }

        webContainer = FrameLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        viewportStack.addView(webContainer)

        // Floating Quick Action FAB (if enabled)
        if (BuildConfig.MODULE_FLOATING_FAB) {
            viewportStack.addView(buildFloatingFabOverlay())
        }

        // Tab Tray Overlay (if enabled)
        if (BuildConfig.MODULE_MULTI_TAB_STRIP) {
            val tray = buildTabTrayOverlay().apply { visibility = View.GONE }
            tabTrayOverlay = tray
            viewportStack.addView(tray)
        }

        // Downloads Drawer Overlay (if enabled)
        if (BuildConfig.MODULE_DOWNLOAD_SHELF) {
            val dlOverlay = buildDownloadsOverlay().apply { visibility = View.GONE }
            downloadsOverlay = dlOverlay
            viewportStack.addView(dlOverlay)
        }

        root.addView(viewportStack)

        // Bottom Omnibox (when enabled)
        if (BuildConfig.MODULE_BOTTOM_OMNIBOX) {
            root.addView(hairline())
            root.addView(omnibox)
        }

        // Edge Swipe Gesture Bar (when enabled)
        if (BuildConfig.MODULE_GESTURE_BAR) {
            root.addView(hairline())
            root.addView(buildGestureBar())
        }

        setContentView(root)

        // Open initial tab (either incoming intent URL or Modula Start Page)
        val incomingUrl = intent?.dataString
        openNewTab(if (!incomingUrl.isNullOrBlank()) incomingUrl else START_URL)
    }

    private fun buildOmniboxView(): LinearLayout {
        val padV = when {
            !BuildConfig.MODULE_THEME_ENGINE -> dp(8f)
            BuildConfig.UI_DENSITY == "compact" -> dp(6f)
            BuildConfig.UI_DENSITY == "comfortable" -> dp(12f)
            else -> dp(8f)
        }
        val padH = when {
            !BuildConfig.MODULE_THEME_ENGINE -> dp(10f)
            BuildConfig.UI_DENSITY == "compact" -> dp(8f)
            BuildConfig.UI_DENSITY == "comfortable" -> dp(14f)
            else -> dp(10f)
        }

        val wrapper = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(chromeBgColor)
            setPadding(padH, padV, padH, padV)
        }

        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        backBtn = makeIconBtn("←", chromeTextColor, 17f) {
            currentTab()?.let { tab ->
                if (tab.webView.canGoBack()) {
                    tab.webView.goBack()
                } else if (tab.url != START_URL) {
                    loadStartPage(tab)
                }
            }
        }
        row.addView(backBtn)

        // Rounded Omnibox Capsule matching LiveBrowserPreview
        val capsule = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = roundedBox(inputBgColor, inputBorderColor, omniboxRadiusDp, 1f)
            setPadding(dp(10f), dp(2f), dp(8f), dp(2f))
            layoutParams = LinearLayout.LayoutParams(0, dp(40f), 1f).apply {
                marginStart = dp(4f)
                marginEnd = dp(4f)
            }
        }

        shieldText = TextView(this).apply {
            visibility = if (BuildConfig.MODULE_AD_SHIELD) View.VISIBLE else View.GONE
            text = "🛡"
            setTextColor(Color.parseColor("#16A34A"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.MONOSPACE
            setPadding(0, 0, dp(6f), 0)
            setOnClickListener {
                val count = currentTab()?.blockedCount?.get() ?: 0
                Toast.makeText(
                    this@MainActivity,
                    "Ad Shield active · " + count + " trackers blocked on this tab",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
        capsule.addView(shieldText)

        urlInput = EditText(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f)
            background = null
            setTextColor(chromeTextColor)
            setHintTextColor(chromeMutedColor)
            hint = "Search " + BuildConfig.DEFAULT_SEARCH_NAME + " or URL"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.MONOSPACE
            setSingleLine(true)
            ellipsize = TextUtils.TruncateAt.END
            imeOptions = EditorInfo.IME_ACTION_GO
            setOnFocusChangeListener { _, hasFocus ->
                val tab = currentTab() ?: return@setOnFocusChangeListener
                if (hasFocus) {
                    setText(if (tab.url == START_URL) "" else tab.url)
                    setSelection(text.length)
                } else {
                    updateAddressDisplay(tab)
                }
            }
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE || actionId == EditorInfo.IME_ACTION_SEARCH) {
                    navigateCurrent(text.toString())
                    hideKeyboard()
                    clearFocus()
                    true
                } else false
            }
        }
        capsule.addView(urlInput)

        reloadBtn = TextView(this).apply {
            text = "↻"
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            gravity = Gravity.CENTER
            setPadding(dp(6f), dp(4f), dp(2f), dp(4f))
            setOnClickListener {
                currentTab()?.let { tab ->
                    if (tab.url == START_URL) loadStartPage(tab) else tab.webView.reload()
                }
            }
        }
        capsule.addView(reloadBtn)
        row.addView(capsule)

        // Reader Mode Button
        if (BuildConfig.MODULE_READER_MODE) {
            val btn = makeIconBtn("▤", chromeTextColor, 15f) { toggleReaderMode() }
            readerBtn = btn
            row.addView(btn)
        }

        // Quick Find Button
        if (BuildConfig.MODULE_QUICK_FIND) {
            val btn = makeIconBtn("⌕", chromeTextColor, 17f) { toggleFindBar() }
            findBtn = btn
            row.addView(btn)
        }

        // Multi-Tab Counter Box
        if (BuildConfig.MODULE_MULTI_TAB_STRIP) {
            val btn = TextView(this).apply {
                text = "1"
                setTextColor(chromeTextColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(dp(28f), dp(28f)).apply {
                    marginStart = dp(4f)
                    marginEnd = dp(2f)
                }
                background = roundedBox(Color.TRANSPARENT, chromeMutedColor, 6f, 1.5f)
                setOnClickListener { toggleTabTray() }
            }
            tabCountBtn = btn
            row.addView(btn)
        }

        // One-Tap Session Burn Button
        if (BuildConfig.MODULE_PRIVACY_VAULT) {
            val burnBtn = makeIconBtn("🔥", Color.parseColor("#DC2626"), 15f) { burnSession() }
            row.addView(burnBtn)
        }

        wrapper.addView(row)

        // Secondary compact tool row when Desktop UA or Download Shelf are enabled
        if (BuildConfig.MODULE_DESKTOP_UA || BuildConfig.MODULE_DOWNLOAD_SHELF) {
            val sep = View(this).apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1f)).apply {
                    topMargin = dp(8f)
                    bottomMargin = dp(6f)
                }
                setBackgroundColor(chromeBorderColor)
            }
            wrapper.addView(sep)

            val toolRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }

            val homeLink = TextView(this).apply {
                text = "⌂ Home"
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(dp(4f), dp(2f), dp(12f), dp(2f))
                setOnClickListener { currentTab()?.let { loadStartPage(it) } }
            }
            toolRow.addView(homeLink)

            if (BuildConfig.MODULE_DESKTOP_UA) {
                val uaLabel = TextView(this).apply {
                    text = "Mobile UA"
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    setPadding(dp(4f), dp(2f), dp(12f), dp(2f))
                    setOnClickListener { toggleDesktopUa() }
                }
                desktopToggleLabel = uaLabel
                toolRow.addView(uaLabel)
            }

            val spacer = View(this).apply {
                layoutParams = LinearLayout.LayoutParams(0, 1, 1f)
            }
            toolRow.addView(spacer)

            if (BuildConfig.MODULE_DOWNLOAD_SHELF) {
                val dlLabel = TextView(this).apply {
                    text = "↓ Downloads (0)"
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    typeface = Typeface.MONOSPACE
                    setPadding(dp(4f), dp(2f), dp(4f), dp(2f))
                    setOnClickListener { toggleDownloadsDrawer() }
                }
                downloadsToggleLabel = dlLabel
                toolRow.addView(dlLabel)
            }

            wrapper.addView(toolRow)
        }

        return wrapper
    }

    private fun buildFindBarView(): LinearLayout {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(chromeBgColor)
            setPadding(dp(10f), dp(6f), dp(10f), dp(6f))
        }

        val input = EditText(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(34f), 1f)
            background = roundedBox(inputBgColor, inputBorderColor, 8f, 1f)
            setPadding(dp(10f), 0, dp(10f), 0)
            setTextColor(chromeTextColor)
            setHintTextColor(chromeMutedColor)
            hint = "Find in page..."
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setSingleLine(true)
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                    val q = s?.toString() ?: ""
                    currentTab()?.webView?.let { wv ->
                        if (q.isEmpty()) {
                            wv.clearMatches()
                            findMatchLabel?.text = "0 matches"
                        } else {
                            wv.findAllAsync(q)
                        }
                    }
                }
                override fun afterTextChanged(s: Editable?) {}
            })
        }
        findInput = input
        bar.addView(input)

        val matchLabel = TextView(this).apply {
            text = "0 matches"
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = Typeface.MONOSPACE
            setPadding(dp(8f), 0, dp(6f), 0)
        }
        findMatchLabel = matchLabel
        bar.addView(matchLabel)

        bar.addView(makeIconBtn("↓", chromeTextColor, 14f) { currentTab()?.webView?.findNext(true) })
        bar.addView(makeIconBtn("✕", chromeMutedColor, 14f) { toggleFindBar(forceClose = true) })
        return bar
    }

    private fun buildGestureBar(): LinearLayout {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(chromeBgColor)
            setPadding(dp(16f), dp(6f), dp(16f), dp(8f))
        }

        val backLink = TextView(this).apply {
            text = "← Swipe Back"
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = Typeface.MONOSPACE
            setOnClickListener {
                currentTab()?.let { if (it.webView.canGoBack()) it.webView.goBack() else loadStartPage(it) }
            }
        }
        bar.addView(backLink)

        val handleHolder = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(12f), 1f)
        }
        val handle = View(this).apply {
            layoutParams = FrameLayout.LayoutParams(dp(56f), dp(4f), Gravity.CENTER)
            background = roundedBox(chromeMutedColor, Color.TRANSPARENT, 99f)
            alpha = 0.45f
        }
        handleHolder.addView(handle)
        bar.addView(handleHolder)

        val fwd = TextView(this).apply {
            text = "Forward →"
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = Typeface.MONOSPACE
            setOnClickListener {
                currentTab()?.let { if (it.webView.canGoForward()) it.webView.goForward() }
            }
        }
        forwardBtn = fwd
        bar.addView(fwd)
        return bar
    }

    private fun buildFloatingFabOverlay(): LinearLayout {
        val holder = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.END
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM or Gravity.END
            ).apply {
                marginEnd = dp(14f)
                bottomMargin = dp(14f)
            }
        }

        val menuCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            background = roundedBox(chromeBgColor, chromeBorderColor, 12f, 1f)
            elevation = dpF(6f)
            setPadding(dp(6f), dp(6f), dp(6f), dp(6f))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(8f)
            }
        }
        fabMenuCard = menuCard

        fun addFabAction(label: String, action: () -> Unit) {
            val item = TextView(this).apply {
                text = label
                setTextColor(chromeTextColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setPadding(dp(12f), dp(8f), dp(16f), dp(8f))
                setOnClickListener {
                    fabMenuVisible = false
                    menuCard.visibility = View.GONE
                    action()
                }
            }
            menuCard.addView(item)
        }

        addFabAction("Reload Page") { currentTab()?.webView?.reload() }
        addFabAction("New Tab") { openNewTab(START_URL) }
        addFabAction("Home") { currentTab()?.let { loadStartPage(it) } }
        holder.addView(menuCard)

        val fabBtn = TextView(this).apply {
            text = "✦"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(dp(46f), dp(46f))
            background = roundedBox(accentColor, Color.TRANSPARENT, 99f)
            elevation = dpF(8f)
            setOnClickListener {
                fabMenuVisible = !fabMenuVisible
                menuCard.visibility = if (fabMenuVisible) View.VISIBLE else View.GONE
            }
        }
        holder.addView(fabBtn)
        return holder
    }

    private fun buildTabTrayOverlay(): LinearLayout {
        val overlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(chromeBgColor)
            setPadding(dp(16f), dp(14f), dp(16f), dp(14f))
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            isClickable = true
        }

        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, 0, 0, dp(10f))
        }

        val trayHeader = TextView(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            text = "Open Tabs (1)"
            setTextColor(chromeTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(null, Typeface.BOLD)
        }
        tabTrayHeader = trayHeader
        headerRow.addView(trayHeader)

        val newTabBtn = TextView(this).apply {
            text = "+ New Tab"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTypeface(null, Typeface.BOLD)
            background = roundedBox(accentColor, Color.TRANSPARENT, 8f)
            setPadding(dp(12f), dp(6f), dp(12f), dp(6f))
            setOnClickListener {
                tabTrayVisible = false
                tabTrayOverlay?.visibility = View.GONE
                openNewTab(START_URL)
            }
        }
        headerRow.addView(newTabBtn)

        val closeTrayBtn = makeIconBtn("✕", chromeMutedColor, 16f) { toggleTabTray(forceClose = true) }
        headerRow.addView(closeTrayBtn)
        overlay.addView(headerRow)
        overlay.addView(hairline())

        val scroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        }
        val trayList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(12f), 0, dp(12f))
        }
        tabTrayList = trayList
        scroll.addView(trayList)
        overlay.addView(scroll)
        return overlay
    }

    private fun buildDownloadsOverlay(): LinearLayout {
        val drawer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(chromeBgColor)
            setPadding(dp(16f), dp(12f), dp(16f), dp(14f))
            elevation = dpF(10f)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            )
            isClickable = true
        }

        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val title = TextView(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            text = "Download Queue"
            setTextColor(chromeTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setTypeface(null, Typeface.BOLD)
        }
        headerRow.addView(title)
        headerRow.addView(makeIconBtn("✕", chromeMutedColor, 14f) { toggleDownloadsDrawer(forceClose = true) })
        drawer.addView(headerRow)

        val dlList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(6f), 0, 0)
        }
        downloadsList = dlList
        drawer.addView(dlList)
        return drawer
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createConfiguredWebView(tabProvider: () -> BrowserTab?): WebView {
        val webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor(pageBgHex))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.textZoom = if (BuildConfig.MODULE_THEME_ENGINE) BuildConfig.FONT_SCALE_PCT else 100
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.safeBrowsingEnabled = true
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.builtInZoomControls = true
            settings.displayZoomControls = false
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            if (desktopModeActive) {
                settings.userAgentString = DESKTOP_UA
            }
        }

        // Privacy-hardened cookie defaults: block 3rd-party tracking cookies
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, false)
        }

        if (BuildConfig.MODULE_FORCE_DARK_WEB && WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(webView.settings, true)
        }

        webView.setFindListener { activeMatchOrdinal, numberOfMatches, _ ->
            runOnUiThread {
                val label = if (numberOfMatches == 0) {
                    "0 matches"
                } else {
                    (activeMatchOrdinal + 1).toString() + "/" + numberOfMatches.toString()
                }
                findMatchLabel?.text = label
            }
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimetype, _ ->
            try {
                val filename = URLUtil.guessFileName(url, contentDisposition, mimetype)
                val req = DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mimetype)
                    addRequestHeader("User-Agent", userAgent)
                    setTitle(filename)
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
                }
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(req)
                downloads.add(0, DownloadEntry(filename, url))
                refreshDownloadsUi()
                Toast.makeText(this@MainActivity, "Downloading " + filename, Toast.LENGTH_SHORT).show()
            } catch (_: Exception) {
                Toast.makeText(this@MainActivity, "Could not start download", Toast.LENGTH_SHORT).show()
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (tabProvider() == currentTab()) {
                    progressBar.progress = newProgress
                    progressBar.visibility = if (newProgress in 1..99) View.VISIBLE else View.INVISIBLE
                }
            }

            override fun onReceivedTitle(view: WebView?, title: String?) {
                val tab = tabProvider() ?: return
                if (!title.isNullOrBlank() && tab.url != START_URL) {
                    tab.title = title
                    refreshTabUi()
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val target = request?.url?.toString() ?: return false
                if (target.startsWith("modula://search?q=")) {
                    val q = Uri.parse(target).getQueryParameter("q") ?: ""
                    navigateCurrent(q)
                    return true
                }
                if (target == START_URL) {
                    tabProvider()?.let { loadStartPage(it) }
                    return true
                }
                return false
            }

            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val host = request?.url?.host?.lowercase() ?: return null
                if (BuildConfig.MODULE_AD_SHIELD) {
                    if (blockedHosts.any { host == it || host.endsWith("." + it) }) {
                        tabProvider()?.let { tab ->
                            val count = tab.blockedCount.incrementAndGet()
                            if (tab == currentTab()) {
                                runOnUiThread { shieldText.text = "🛡 " + count }
                            }
                        }
                        return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
                    }
                }
                if (BuildConfig.MODULE_SCRIPT_LITE) {
                    if (heavyWidgetHosts.any { host == it || host.endsWith("." + it) }) {
                        return WebResourceResponse("application/javascript", "utf-8", ByteArrayInputStream(ByteArray(0)))
                    }
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                val tab = tabProvider() ?: return
                if (!url.isNullOrBlank() && !url.startsWith("about:blank") && !url.startsWith("data:")) {
                    tab.url = url
                    if (tab.title == "New Tab") {
                        tab.title = Uri.parse(url).host ?: url
                    }
                }
                if (tab == currentTab()) {
                    updateAddressDisplay(tab)
                    refreshTabUi()
                }
                if (tab.url != START_URL) {
                    if (BuildConfig.MODULE_IMAGE_LAZY) {
                        view?.evaluateJavascript(
                            "(function(){document.querySelectorAll('img:not([loading])').forEach(function(i){i.loading='lazy';});})();",
                            null
                        )
                    }
                    if (BuildConfig.MODULE_CUSTOM_CSS && customCssText.isNotBlank()) {
                        val jsCss = JSONObject.quote(customCssText)
                        view?.evaluateJavascript(
                            "(function(){var s=document.createElement('style');s.textContent=" + jsCss + ";document.head.appendChild(s);})();",
                            null
                        )
                    }
                    if (readerModeActive && BuildConfig.MODULE_READER_MODE) {
                        applyReaderJs(view)
                    }
                }
            }
        }

        return webView
    }

    private fun buildStartPageHtml(): String {
        val pageDark = BuildConfig.MODULE_FORCE_DARK_WEB || isDarkTheme
        val bg = pageBgHex
        val fg = if (pageDark) "#F8FAFC" else "#0F172A"
        val muted = if (pageDark) "#94A3B8" else "#64748B"
        val cardBg = if (effectiveTheme == "amoled" && pageDark) "#0D0D0F" else if (pageDark) "#111827" else "#F8FAFC"
        val cardBorder = if (pageDark) "#1F2937" else "#E2E8F0"
        val rad = when {
            !BuildConfig.MODULE_THEME_ENGINE -> "10px"
            BuildConfig.CORNER_RADIUS == "sharp" -> "4px"
            BuildConfig.CORNER_RADIUS == "pill" -> "20px"
            else -> "12px"
        }
        val accentHex = if (BuildConfig.MODULE_THEME_ENGINE) BuildConfig.ACCENT_HEX else "#2563EB"

        val shortcutsHtml = StringBuilder()
        if (BuildConfig.MODULE_SPEED_DIAL) {
            shortcutsHtml.append("<div class='section-label'>Speed Dial</div><div class='grid'>")
            try {
                val json = String(Base64.decode(BuildConfig.SHORTCUTS_B64, Base64.DEFAULT), Charsets.UTF_8)
                val arr = JSONArray(json)
                for (i in 0 until arr.length()) {
                    val obj = arr.getJSONObject(i)
                    val title = TextUtils.htmlEncode(obj.optString("title", "Site"))
                    val url = obj.optString("url", "https://duckduckgo.com")
                    val host = TextUtils.htmlEncode(url.replace("https://", "").replace("http://", ""))
                    val badge = TextUtils.htmlEncode(obj.optString("letter", "M"))
                    val col = obj.optString("accent", accentHex)
                    shortcutsHtml.append(
                        "<a class='card' href='" + TextUtils.htmlEncode(url) + "'>" +
                            "<div class='badge' style='background:" + TextUtils.htmlEncode(col) + "'>" + badge + "</div>" +
                            "<div class='card-title'>" + title + "</div>" +
                            "<div class='card-url'>" + host + "</div>" +
                        "</a>"
                    )
                }
            } catch (_: Exception) {}
            shortcutsHtml.append("</div>")
        } else {
            shortcutsHtml.append(
                "<div class='bare-box'>" +
                    "<div class='bare-title'>Bare-Metal Launch Active</div>" +
                    "<p class='bare-desc'>Speed Dial module is disabled for fastest startup and minimal RAM. Enter any search or URL above.</p>" +
                "</div>"
            )
        }

        return "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'/>" +
            "<style>" +
            "*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}" +
            "body{margin:0;padding:24px 20px 80px;background:" + bg + ";color:" + fg + ";font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}" +
            "h1{margin:12px 0 4px;font-size:26px;font-weight:700;letter-spacing:-0.02em;}" +
            ".sub{margin:0 0 22px;font-size:12px;color:" + muted + ";font-family:ui-monospace,monospace;}" +
            ".search-form{display:flex;align-items:center;gap:10px;padding:12px 14px;background:" + cardBg + ";border:1px solid " + cardBorder + ";border-radius:" + rad + ";margin-bottom:24px;}" +
            ".search-form input{flex:1;border:0;outline:0;background:transparent;color:" + fg + ";font-size:14px;}" +
            ".search-form button{border:0;background:" + accentHex + ";color:#fff;font-weight:600;font-size:12px;padding:7px 14px;border-radius:8px;}" +
            ".section-label{font-size:12px;font-weight:600;color:" + muted + ";margin-bottom:10px;}" +
            ".grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}" +
            ".card{display:block;text-decoration:none;color:inherit;padding:14px;background:" + cardBg + ";border:1px solid " + cardBorder + ";border-radius:" + rad + ";}" +
            ".badge{width:30px;height:30px;border-radius:8px;color:#fff;font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center;margin-bottom:10px;}" +
            ".card-title{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}" +
            ".card-url{font-size:11px;color:" + muted + ";font-family:ui-monospace,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;}" +
            ".bare-box{padding:16px;border:1px dashed " + cardBorder + ";border-radius:" + rad + ";}" +
            ".bare-title{font-size:13px;font-weight:600;margin-bottom:4px;}" +
            ".bare-desc{margin:0;font-size:12px;color:" + muted + ";line-height:1.5;}" +
            "</style></head><body>" +
            "<h1>" + TextUtils.htmlEncode(BuildConfig.APP_DISPLAY_NAME) + "</h1>" +
            "<p class='sub'>" + BuildConfig.ACTIVE_MODULE_COUNT + " active modules · privacy hardened</p>" +
            "<form class='search-form' action='modula://search' method='GET'>" +
            "<svg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='" + muted + "' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><circle cx='11' cy='11' r='8'/><path d='m21 21-4.3-4.3'/></svg>" +
            "<input name='q' type='text' placeholder='Search " + TextUtils.htmlEncode(BuildConfig.DEFAULT_SEARCH_NAME) + "...' autocomplete='off'/>" +
            "<button type='submit'>Go</button></form>" +
            shortcutsHtml.toString() +
            "</body></html>"
    }

    private fun loadStartPage(tab: BrowserTab) {
        tab.url = START_URL
        tab.title = "New Tab"
        tab.blockedCount.set(0)
        tab.webView.loadDataWithBaseURL("https://modula.local/", buildStartPageHtml(), "text/html", "UTF-8", null)
        if (tab == currentTab()) {
            updateAddressDisplay(tab)
            refreshTabUi()
        }
    }

    private fun openNewTab(initialUrl: String) {
        if (!BuildConfig.MODULE_MULTI_TAB_STRIP && tabs.isNotEmpty()) {
            val existing = tabs[0]
            if (initialUrl == START_URL) loadStartPage(existing) else navigateTab(existing, initialUrl)
            return
        }
        lateinit var tab: BrowserTab
        val wv = createConfiguredWebView { tab }
        tab = BrowserTab(id = nextTabId++, webView = wv)
        tabs.add(tab)
        webContainer.addView(wv)
        switchToTab(tabs.size - 1)
        if (initialUrl == START_URL) {
            loadStartPage(tab)
        } else {
            navigateTab(tab, initialUrl)
        }
    }

    private fun switchToTab(index: Int) {
        if (index !in tabs.indices) return
        activeTabIndex = index
        tabs.forEachIndexed { idx, tab ->
            if (idx == activeTabIndex) {
                tab.webView.visibility = View.VISIBLE
                if (tab.frozen) {
                    tab.webView.onResume()
                    tab.frozen = false
                }
            } else {
                tab.webView.visibility = View.GONE
                if (BuildConfig.MODULE_TAB_FREEZER && !tab.frozen) {
                    tab.webView.onPause()
                    tab.frozen = true
                }
            }
        }
        currentTab()?.let { updateAddressDisplay(it) }
        refreshTabUi()
    }

    private fun closeTab(index: Int) {
        if (index !in tabs.indices) return
        if (tabs.size == 1) {
            loadStartPage(tabs[0])
            return
        }
        val removed = tabs.removeAt(index)
        webContainer.removeView(removed.webView)
        removed.webView.destroy()
        val nextIdx = if (activeTabIndex >= tabs.size) tabs.size - 1 else activeTabIndex
        switchToTab(nextIdx)
    }

    private fun currentTab(): BrowserTab? = tabs.getOrNull(activeTabIndex)

    private fun navigateCurrent(raw: String) {
        val tab = currentTab() ?: return
        navigateTab(tab, raw)
    }

    private fun navigateTab(tab: BrowserTab, raw: String) {
        val trimmed = raw.trim()
        if (trimmed.isEmpty() || trimmed == START_URL) {
            loadStartPage(tab)
            return
        }
        val target = when {
            trimmed.startsWith("https://") || trimmed.startsWith("http://") -> trimmed
            trimmed.contains(".") && !trimmed.contains(" ") -> "https://" + trimmed
            else -> BuildConfig.DEFAULT_SEARCH_URL + URLEncoder.encode(trimmed, "UTF-8")
        }
        tab.url = target
        tab.blockedCount.set(0)
        tab.webView.loadUrl(target)
        updateAddressDisplay(tab)
    }

    private fun updateAddressDisplay(tab: BrowserTab) {
        if (!urlInput.hasFocus()) {
            val shown = if (tab.url == START_URL) "" else tab.url.replace("https://", "").replace("http://", "")
            urlInput.setText(shown)
        }
        val blocked = tab.blockedCount.get()
        shieldText.text = if (blocked > 0) "🛡 " + blocked else "🛡"
        backBtn.alpha = if (tab.webView.canGoBack() || tab.url != START_URL) 1f else 0.35f
    }

    private fun refreshTabUi() {
        tabCountBtn?.text = tabs.size.toString()
        tabTrayHeader?.text = "Open Tabs (" + tabs.size + ")"

        tabStripContainer?.let { strip ->
            strip.removeAllViews()
            tabs.forEachIndexed { idx, tab ->
                val isCurrent = idx == activeTabIndex
                val chip = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    background = roundedBox(
                        if (isCurrent) inputBgColor else Color.TRANSPARENT,
                        if (isCurrent) inputBorderColor else Color.TRANSPARENT,
                        8f,
                        1f
                    )
                    setPadding(dp(10f), dp(4f), dp(6f), dp(4f))
                    layoutParams = LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    ).apply { marginEnd = dp(4f) }
                }
                val titleView = TextView(this).apply {
                    text = tab.title
                    setTextColor(if (isCurrent) chromeTextColor else chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    if (isCurrent) setTypeface(null, Typeface.BOLD)
                    maxWidth = dp(125f)
                    setSingleLine(true)
                    ellipsize = TextUtils.TruncateAt.END
                    setOnClickListener { switchToTab(idx) }
                }
                val closeView = TextView(this).apply {
                    text = " ✕"
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                    setPadding(dp(4f), 0, dp(2f), 0)
                    setOnClickListener { closeTab(idx) }
                }
                chip.addView(titleView)
                chip.addView(closeView)
                strip.addView(chip)
            }
            val addBtn = makeIconBtn("+", chromeTextColor, 16f) { openNewTab(START_URL) }
            strip.addView(addBtn)
        }

        if (tabTrayVisible) {
            refreshTabTrayList()
        }
    }

    private fun refreshTabTrayList() {
        val list = tabTrayList ?: return
        list.removeAllViews()
        tabs.forEachIndexed { idx, tab ->
            val isCurrent = idx == activeTabIndex
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                background = roundedBox(
                    if (isCurrent) inputBgColor else Color.TRANSPARENT,
                    if (isCurrent) accentColor else chromeBorderColor,
                    10f,
                    1f
                )
                setPadding(dp(12f), dp(10f), dp(8f), dp(10f))
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = dp(8f) }
            }
            val textCol = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                setOnClickListener {
                    switchToTab(idx)
                    toggleTabTray(forceClose = true)
                }
            }
            textCol.addView(TextView(this).apply {
                text = tab.title
                setTextColor(chromeTextColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setTypeface(null, Typeface.BOLD)
                setSingleLine(true)
                ellipsize = TextUtils.TruncateAt.END
            })
            textCol.addView(TextView(this).apply {
                text = tab.url + if (tab.frozen) " · Frozen (RAM reclaimed)" else ""
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                typeface = Typeface.MONOSPACE
                setSingleLine(true)
                ellipsize = TextUtils.TruncateAt.END
            })
            card.addView(textCol)
            card.addView(makeIconBtn("✕", chromeMutedColor, 14f) { closeTab(idx) })
            list.addView(card)
        }
    }

    private fun refreshDownloadsUi() {
        downloadsToggleLabel?.text = "↓ Downloads (" + downloads.size + ")"
        val list = downloadsList ?: return
        list.removeAllViews()
        if (downloads.isEmpty()) {
            list.addView(TextView(this).apply {
                text = "No downloads yet. Tap any downloadable file on the web to save it here."
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(0, dp(6f), 0, dp(6f))
            })
        } else {
            downloads.take(8).forEach { dl ->
                val item = TextView(this).apply {
                    text = "✓ " + dl.filename
                    setTextColor(chromeTextColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    typeface = Typeface.MONOSPACE
                    setPadding(0, dp(4f), 0, dp(4f))
                }
                list.addView(item)
            }
        }
    }

    private fun toggleReaderMode() {
        readerModeActive = !readerModeActive
        readerBtn?.background = roundedBox(
            if (readerModeActive) accentColor else Color.TRANSPARENT,
            Color.TRANSPARENT,
            8f
        )
        readerBtn?.setTextColor(if (readerModeActive) Color.WHITE else chromeTextColor)
        val tab = currentTab() ?: return
        if (tab.url == START_URL) return
        if (readerModeActive) {
            applyReaderJs(tab.webView)
        } else {
            tab.webView.reload()
        }
    }

    private fun applyReaderJs(view: WebView?) {
        val bg = if (isDarkTheme) "#0B1120" else "#FFFFFF"
        val fg = if (isDarkTheme) "#E2E8F0" else "#0F172A"
        view?.evaluateJavascript(
            "(function(){var a=document.querySelector('article,main')||document.body;var d=document.createElement('div');d.style.cssText='max-width:660px;margin:0 auto;padding:24px 18px;font:17px/1.75 Georgia,serif;background:" + bg + ";color:" + fg + "';d.innerHTML=a.innerHTML;document.body.innerHTML='';document.body.appendChild(d);document.body.style.background='" + bg + "';})();",
            null
        )
    }

    private fun toggleFindBar(forceClose: Boolean = false) {
        findBarVisible = if (forceClose) false else !findBarVisible
        findBarView?.visibility = if (findBarVisible) View.VISIBLE else View.GONE
        findBtn?.background = roundedBox(
            if (findBarVisible) accentColor else Color.TRANSPARENT,
            Color.TRANSPARENT,
            8f
        )
        findBtn?.setTextColor(if (findBarVisible) Color.WHITE else chromeTextColor)
        if (!findBarVisible) {
            findInput?.setText("")
            currentTab()?.webView?.clearMatches()
            hideKeyboard()
        } else {
            findInput?.requestFocus()
        }
    }

    private fun toggleTabTray(forceClose: Boolean = false) {
        tabTrayVisible = if (forceClose) false else !tabTrayVisible
        tabTrayOverlay?.visibility = if (tabTrayVisible) View.VISIBLE else View.GONE
        if (tabTrayVisible) refreshTabTrayList()
    }

    private fun toggleDownloadsDrawer(forceClose: Boolean = false) {
        downloadsVisible = if (forceClose) false else !downloadsVisible
        downloadsOverlay?.visibility = if (downloadsVisible) View.VISIBLE else View.GONE
        if (downloadsVisible) refreshDownloadsUi()
    }

    private fun toggleDesktopUa() {
        desktopModeActive = !desktopModeActive
        desktopToggleLabel?.text = if (desktopModeActive) "Desktop UA" else "Mobile UA"
        desktopToggleLabel?.setTextColor(if (desktopModeActive) accentColor else chromeMutedColor)
        tabs.forEach { tab ->
            tab.webView.settings.userAgentString = if (desktopModeActive) DESKTOP_UA else null
        }
        currentTab()?.let { if (it.url != START_URL) it.webView.reload() }
    }

    private fun burnSession() {
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        WebStorage.getInstance().deleteAllData()
        tabs.forEach {
            it.webView.clearHistory()
            it.webView.clearCache(true)
            webContainer.removeView(it.webView)
            it.webView.destroy()
        }
        tabs.clear()
        downloads.clear()
        refreshDownloadsUi()
        readerModeActive = false
        toggleFindBar(forceClose = true)
        toggleTabTray(forceClose = true)
        toggleDownloadsDrawer(forceClose = true)
        openNewTab(START_URL)

        burnBanner?.visibility = View.VISIBLE
        burnBanner?.postDelayed({ burnBanner?.visibility = View.GONE }, 2400)
    }

    private fun hideKeyboard() {
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        imm.hideSoftInputFromWindow(window.decorView.windowToken, 0)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            tabTrayVisible -> toggleTabTray(forceClose = true)
            downloadsVisible -> toggleDownloadsDrawer(forceClose = true)
            findBarVisible -> toggleFindBar(forceClose = true)
            currentTab()?.webView?.canGoBack() == true -> currentTab()?.webView?.goBack()
            currentTab()?.url != START_URL -> currentTab()?.let { loadStartPage(it) }
            else -> super.onBackPressed()
        }
    }
}
`);

  console.log(`Generated full modular Android project for ${appName} (${pkg}) -> android-build`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
