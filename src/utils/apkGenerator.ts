import { BROWSER_MODULES, SEARCH_ENGINES } from '../data/modules.ts';
import type { BrowserConfig } from '../types/browser.ts';
import { calculateMetrics } from './browserEngine.ts';
import { MODULA_LAUNCHER_ICON_PNG_B64 } from './modulaIconData.ts';
import type { ZipFileEntry } from './zipBuilder.ts';

function decodeBase64ToBytes(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return Uint8Array.from(Buffer.from(b64, 'base64'));
}

export interface GeneratedProjectFile extends ZipFileEntry {
  language: 'kotlin' | 'xml' | 'bash' | 'markdown' | 'proguard' | 'yaml' | 'json' | 'javascript' | 'html';
  summary: string;
}

function escapeKotlinString(input: string): string {
  return input
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/\r?\n/g, '\\n');
}

function escapeXmlString(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, "\\'");
}

export function generateAndroidProjectFiles(config: BrowserConfig): GeneratedProjectFile[] {
  const pkg = config.packageId.trim() || 'com.modula.browser';
  const pkgPath = pkg.replace(/\./g, '/');
  const appName = config.appName.trim() || 'Modula Browser';
  const safeXmlAppName = escapeXmlString(appName);
  const search = SEARCH_ENGINES[config.searchEngine];
  const metrics = calculateMetrics(config.enabledModules);

  const buildConfigFlags = BROWSER_MODULES.map(
    (m) => `        buildConfigField("boolean", "${m.buildFlag}", "${Boolean(config.enabledModules[m.id])}")`
  ).join('\n');

  const enabledModulesList = BROWSER_MODULES.filter((m) => config.enabledModules[m.id]);
  const disabledModulesList = BROWSER_MODULES.filter((m) => !config.enabledModules[m.id]);

  const realShortcuts = config.shortcuts.filter((s) => {
    try {
      return !new URL(s.url).hostname.toLowerCase().endsWith('.demo');
    } catch {
      return false;
    }
  });
  const shortcutsJson = JSON.stringify(
    realShortcuts.map((s) => ({
      title: s.title,
      url: s.url,
      accent: s.accent,
      letter: s.letter,
    }))
  );

  const appBuildGradle = `plugins {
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

        // Compile-time Module Flags — disabled modules are dead-code stripped by R8
${buildConfigFlags}
        buildConfigField("String", "APP_DISPLAY_NAME", "\\"${escapeKotlinString(appName)}\\"")
        buildConfigField("String", "DEFAULT_SEARCH_NAME", "\\"${escapeKotlinString(search.name)}\\"")
        buildConfigField("String", "DEFAULT_SEARCH_URL", "\\"${search.queryUrl}\\"")
        buildConfigField("String", "THEME_MODE", "\\"${config.themeMode}\\"")
        buildConfigField("String", "ACCENT_HEX", "\\"${config.accentColor}\\"")
        buildConfigField("String", "CORNER_RADIUS", "\\"${config.cornerRadius}\\"")
        buildConfigField("String", "UI_DENSITY", "\\"${config.density}\\"")
        buildConfigField("int", "FONT_SCALE_PCT", "${config.fontScale}")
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
            // R8 strips every unreachable module branch where BuildConfig.MODULE_* == false
            isMinifyEnabled = true
            isShrinkResources = true
            if (!System.getenv("MODULA_KEYSTORE_PATH").isNullOrBlank()) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            isMinifyEnabled = false
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    // Uses Android System WebView (Chromium Blink + V8) so APK stays lightweight
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")
}
`;

  const moduleRegistryKt = `package ${pkg}.modules

import ${pkg}.BuildConfig

/**
 * Compile-time Module Registry generated by Modula Browser Studio.
 *
 * Active Modules (${enabledModulesList.length}/${BROWSER_MODULES.length}):
${enabledModulesList.map((m) => ` *  - [ON]  ${m.name} (${m.chromiumLayer})`).join('\n') || ' *  - None'}
 *
 * Stripped Modules (${disabledModulesList.length}/${BROWSER_MODULES.length} — eliminated by R8 in release APK):
${disabledModulesList.map((m) => ` *  - [OFF] ${m.name}`).join('\n') || ' *  - None'}
 */
object ModuleRegistry {
    const val AD_TRACKER_SHIELD: Boolean = BuildConfig.MODULE_AD_SHIELD
    const val HTTPS_UPGRADE: Boolean = BuildConfig.MODULE_HTTPS_UPGRADE
    const val COOKIE_BANNER_ZAP: Boolean = BuildConfig.MODULE_COOKIE_ZAP
    const val SCRIPT_LITE: Boolean = BuildConfig.MODULE_SCRIPT_LITE
    const val IMAGE_LAZY: Boolean = BuildConfig.MODULE_IMAGE_LAZY
    const val TAB_FREEZER: Boolean = BuildConfig.MODULE_TAB_FREEZER
    const val BOTTOM_OMNIBOX: Boolean = BuildConfig.MODULE_BOTTOM_OMNIBOX
    const val MULTI_TAB_STRIP: Boolean = BuildConfig.MODULE_MULTI_TAB
    const val SPEED_DIAL: Boolean = BuildConfig.MODULE_SPEED_DIAL
    const val GESTURE_BAR: Boolean = BuildConfig.MODULE_GESTURE_BAR
    const val FLOATING_FAB: Boolean = BuildConfig.MODULE_FLOATING_FAB
    const val QUICK_SHARE: Boolean = BuildConfig.MODULE_QUICK_SHARE
    const val THEME_ENGINE: Boolean = BuildConfig.MODULE_THEME_ENGINE
    const val FORCE_DARK_WEB: Boolean = BuildConfig.MODULE_FORCE_DARK
    const val READER_MODE: Boolean = BuildConfig.MODULE_READER_MODE
    const val CUSTOM_CSS_INJECTOR: Boolean = BuildConfig.MODULE_CUSTOM_CSS
    const val QUICK_FIND: Boolean = BuildConfig.MODULE_QUICK_FIND
    const val PRIVACY_VAULT: Boolean = BuildConfig.MODULE_PRIVACY_VAULT
    const val DESKTOP_UA: Boolean = BuildConfig.MODULE_DESKTOP_UA
    const val DOWNLOAD_SHELF: Boolean = BuildConfig.MODULE_DOWNLOAD_SHELF
    const val EXTENSION_ENGINE: Boolean = BuildConfig.MODULE_EXTENSIONS
    const val PAGE_TRANSLATOR: Boolean = BuildConfig.MODULE_TRANSLATOR

    // All ${BROWSER_MODULES.length} compile-time module flags
    val ALL_FLAGS: Map<String, Boolean> = mapOf(
${BROWSER_MODULES.map((m) => `        "${m.id}" to BuildConfig.${m.buildFlag}`).join(',\n')}
    )

    const val CUSTOM_USER_CSS: String = "${escapeKotlinString(config.enabledModules['custom-css-injector'] ? config.customCss : '')}"
    const val SPEED_DIAL_JSON: String = "${escapeKotlinString(config.enabledModules['speed-dial'] ? shortcutsJson : '[]')}"
}
`;

  const chromiumEngineKt = `package ${pkg}.engine

import android.annotation.SuppressLint
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import ${pkg}.BuildConfig
import ${pkg}.modules.ModuleRegistry
import java.io.ByteArrayInputStream
import java.net.URLEncoder

/**
 * Modular Chromium WebView Engine Controller.
 * Only initializes subsystems enabled in ModuleRegistry.
 */
class ChromiumEngine(private val webView: WebView) {

    var desktopModeEnabled: Boolean = false
        private set

    private val mobileUa: String = webView.settings.userAgentString
    private val desktopUa: String =
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

    private val blockedHosts = hashSetOf(
        "doubleclick.net",
        "googlesyndication.com",
        "google-analytics.com",
        "googletagmanager.com",
        "connect.facebook.net",
        "ads.twitter.com",
        "taboola.com",
        "outbrain.com",
        "scorecardresearch.com",
        "adservice.google.com"
    )

    @SuppressLint("SetJavaScriptEnabled")
    fun initialize(
        onPageStarted: (String) -> Unit = {},
        onBlockedRequest: () -> Unit = {}
    ) {
        webView.settings.apply {
            javaScriptEnabled = !ModuleRegistry.SCRIPT_LITE
            domStorageEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = true
            textZoom = if (ModuleRegistry.THEME_ENGINE) BuildConfig.FONT_SCALE_PCT else 100
            loadsImagesAutomatically = !ModuleRegistry.IMAGE_LAZY
        }

        if (ModuleRegistry.FORCE_DARK_WEB &&
            WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)
        ) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(webView.settings, true)
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                if (ModuleRegistry.AD_TRACKER_SHIELD) {
                    val host = request?.url?.host?.lowercase().orEmpty()
                    if (blockedHosts.any { host == it || host.endsWith(".$it") }) {
                        onBlockedRequest()
                        return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
                    }
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (!url.isNullOrBlank() && !url.startsWith("data:")) {
                    onPageStarted(url)
                }
                if (ModuleRegistry.CUSTOM_CSS_INJECTOR && ModuleRegistry.CUSTOM_USER_CSS.isNotBlank()) {
                    val escapedCss = ModuleRegistry.CUSTOM_USER_CSS
                        .replace("\\\\", "\\\\\\\\")
                        .replace("'", "\\\\'")
                        .replace("\\n", " ")
                    view?.evaluateJavascript(
                        "(function(){var s=document.createElement('style');s.innerHTML='$escapedCss';document.head.appendChild(s);})();",
                        null
                    )
                }
            }
        }
    }

    fun navigate(input: String) {
        val trimmed = input.trim()
        if (trimmed.isEmpty() || trimmed == "modula://start") {
            loadStartPage()
            return
        }
        val targetUrl = when {
            trimmed.startsWith("http://") || trimmed.startsWith("https://") -> trimmed
            trimmed.contains(".") && !trimmed.contains(" ") -> "https://$trimmed"
            else -> BuildConfig.DEFAULT_SEARCH_URL + URLEncoder.encode(trimmed, "UTF-8")
        }
        webView.loadUrl(targetUrl)
    }

    fun loadStartPage() {
        val dark = ModuleRegistry.THEME_ENGINE && BuildConfig.THEME_MODE != "light" && BuildConfig.THEME_MODE != "sepia"
        val bg = when {
            !ModuleRegistry.THEME_ENGINE -> "#FFFFFF"
            BuildConfig.THEME_MODE == "amoled" -> "#000000"
            BuildConfig.THEME_MODE == "midnight" -> "#091124"
            BuildConfig.THEME_MODE == "graphite" -> "#0F172A"
            BuildConfig.THEME_MODE == "sepia" -> "#F7F1E3"
            else -> "#FFFFFF"
        }
        val fg = when {
            dark -> "#F8FAFC"
            BuildConfig.THEME_MODE == "sepia" -> "#2D2418"
            else -> "#0F172A"
        }
        val cardBg = when {
            BuildConfig.THEME_MODE == "amoled" -> "#0E0E11"
            BuildConfig.THEME_MODE == "midnight" -> "#12203E"
            dark -> "#111827"
            BuildConfig.THEME_MODE == "sepia" -> "#EDE3CE"
            else -> "#F8FAFC"
        }
        val border = when {
            BuildConfig.THEME_MODE == "midnight" -> "#243B67"
            dark -> "#1F2937"
            BuildConfig.THEME_MODE == "sepia" -> "#D6C7A9"
            else -> "#E2E8F0"
        }

        val dialScript = if (ModuleRegistry.SPEED_DIAL) {
            """
            const items = \${ModuleRegistry.SPEED_DIAL_JSON};
            const grid = document.getElementById('dial');
            items.forEach(item => {
              const a = document.createElement('a');
              a.href = item.url;
              a.className = 'card';
              a.innerHTML = '<div class="dot" style="background:' + item.accent + '">' + item.letter + '</div><div class="t">' + item.title + '</div>';
              grid.appendChild(a);
            });
            """.trimIndent()
        } else {
            ""
        }

        val html = """
            <!doctype html>
            <html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>
              body { margin:0; padding:28px 20px; font-family:sans-serif; background:$bg; color:$fg; }
              h1 { font-size:22px; margin:0 0 6px; }
              p { font-size:13px; opacity:0.65; margin:0 0 22px; }
              #dial { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
              .card { display:block; padding:14px; border-radius:12px; background:$cardBg; border:1px solid $border; color:$fg; text-decoration:none; }
              .dot { width:30px; height:30px; border-radius:8px; color:#fff; font-weight:700; display:flex; align-items:center; justify-content:center; margin-bottom:8px; }
              .t { font-size:13px; font-weight:600; }
            </style></head><body>
              <h1>${escapeXmlString(appName)}</h1>
              <p>Modular Chromium Engine · ${search.name}</p>
              <div id="dial"></div>
              <script>$dialScript</script>
            </body></html>
        """.trimIndent()
        webView.loadDataWithBaseURL("https://modula.local/", html, "text/html", "utf-8", null)
    }

    fun toggleReaderMode() {
        if (!ModuleRegistry.READER_MODE) return
        webView.evaluateJavascript(
            "(function(){var p=Array.from(document.querySelectorAll('h1,h2,p')).map(e=>e.outerHTML).join('');document.body.innerHTML='<article style=\"max-width:640px;margin:24px auto;padding:0 18px;font:18px/1.7 Georgia,serif\">'+p+'</article>';})();",
            null
        )
    }

    fun toggleDesktopMode(): Boolean {
        if (!ModuleRegistry.DESKTOP_UA) return false
        desktopModeEnabled = !desktopModeEnabled
        webView.settings.userAgentString = if (desktopModeEnabled) desktopUa else mobileUa
        webView.reload()
        return desktopModeEnabled
    }

    fun burnSession() {
        if (!ModuleRegistry.PRIVACY_VAULT) return
        webView.clearCache(true)
        webView.clearHistory()
        CookieManager.getInstance().removeAllCookies(null)
        WebStorage.getInstance().deleteAllData()
        loadStartPage()
    }

    fun freezeBackgroundTab() {
        if (!ModuleRegistry.TAB_FREEZER) return
        webView.onPause()
        webView.pauseTimers()
    }

    fun resumeTab() {
        webView.onResume()
        webView.resumeTimers()
    }
}
`;

  const mainActivityKt = `package ${pkg}

import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.webkit.WebView
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import ${pkg}.engine.ChromiumEngine
import ${pkg}.modules.ModuleRegistry

class MainActivity : AppCompatActivity() {

    private val tabs = mutableListOf<WebView>()
    private val engines = mutableListOf<ChromiumEngine>()
    private var activeIndex = 0

    private lateinit var webContainer: FrameLayout
    private lateinit var omnibox: EditText
    private var findBar: LinearLayout? = null
    private var tabCountBtn: Button? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val dark = ModuleRegistry.THEME_ENGINE && BuildConfig.THEME_MODE != "light" && BuildConfig.THEME_MODE != "sepia"
        val bgColor = Color.parseColor(
            when {
                !ModuleRegistry.THEME_ENGINE -> "#FFFFFF"
                BuildConfig.THEME_MODE == "amoled" -> "#000000"
                BuildConfig.THEME_MODE == "midnight" -> "#091124"
                BuildConfig.THEME_MODE == "graphite" -> "#0F172A"
                BuildConfig.THEME_MODE == "sepia" -> "#F7F1E3"
                else -> "#FFFFFF"
            }
        )
        val fgColor = when {
            dark -> Color.WHITE
            BuildConfig.THEME_MODE == "sepia" -> Color.parseColor("#2D2418")
            else -> Color.parseColor("#0F172A")
        }
        val accentColor = Color.parseColor(
            if (ModuleRegistry.THEME_ENGINE) BuildConfig.ACCENT_HEX else "#2563EB"
        )

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(bgColor)
        }

        webContainer = FrameLayout(this)

        val toolbar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(16, 12, 16, 12)
            setBackgroundColor(bgColor)
        }

        val backBtn = Button(this).apply {
            text = "<"
            setTextColor(fgColor)
            setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener {
                val wv = currentWebView()
                if (wv.canGoBack()) wv.goBack()
            }
        }
        toolbar.addView(backBtn, LinearLayout.LayoutParams(108, LinearLayout.LayoutParams.WRAP_CONTENT))

        omnibox = EditText(this).apply {
            hint = "Search ${search.name} or URL"
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_GO
            setTextColor(fgColor)
            setHintTextColor(Color.parseColor("#64748B"))
            setPadding(24, 18, 24, 18)
            setOnEditorActionListener { v, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_GO) {
                    currentEngine().navigate(v.text.toString())
                    true
                } else false
            }
        }
        toolbar.addView(omnibox, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

        if (ModuleRegistry.READER_MODE) {
            val readerBtn = Button(this).apply {
                text = "Aa"
                setTextColor(accentColor)
                setBackgroundColor(Color.TRANSPARENT)
                setOnClickListener { currentEngine().toggleReaderMode() }
            }
            toolbar.addView(readerBtn, LinearLayout.LayoutParams(116, LinearLayout.LayoutParams.WRAP_CONTENT))
        }

        if (ModuleRegistry.QUICK_FIND) {
            val findInput = EditText(this).apply {
                hint = "Find in page..."
                setSingleLine(true)
                setTextColor(fgColor)
                setHintTextColor(Color.parseColor("#64748B"))
            }
            val findNextBtn = Button(this).apply {
                text = "Find"
                setTextColor(accentColor)
                setBackgroundColor(Color.TRANSPARENT)
                setOnClickListener { currentWebView().findAllAsync(findInput.text.toString()) }
            }
            findBar = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                visibility = View.GONE
                setPadding(20, 8, 20, 8)
                addView(findInput, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
                addView(findNextBtn)
            }
            val toggleFindBtn = Button(this).apply {
                text = "?"
                setTextColor(fgColor)
                setBackgroundColor(Color.TRANSPARENT)
                setOnClickListener {
                    findBar?.visibility = if (findBar?.visibility == View.VISIBLE) View.GONE else View.VISIBLE
                }
            }
            toolbar.addView(toggleFindBtn, LinearLayout.LayoutParams(96, LinearLayout.LayoutParams.WRAP_CONTENT))
        }

        if (ModuleRegistry.MULTI_TAB_STRIP) {
            tabCountBtn = Button(this).apply {
                text = "1"
                setTextColor(fgColor)
                setBackgroundColor(Color.TRANSPARENT)
                setOnClickListener { openNewTab() }
            }
            toolbar.addView(tabCountBtn, LinearLayout.LayoutParams(96, LinearLayout.LayoutParams.WRAP_CONTENT))
        }

        if (ModuleRegistry.PRIVACY_VAULT) {
            val burnBtn = Button(this).apply {
                text = "X"
                setTextColor(Color.parseColor("#DC2626"))
                setBackgroundColor(Color.TRANSPARENT)
                setOnClickListener {
                    currentEngine().burnSession()
                    Toast.makeText(this@MainActivity, "Session wiped", Toast.LENGTH_SHORT).show()
                }
            }
            toolbar.addView(burnBtn, LinearLayout.LayoutParams(96, LinearLayout.LayoutParams.WRAP_CONTENT))
        }

        val webParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f)
        val barParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        )

        if (ModuleRegistry.BOTTOM_OMNIBOX) {
            findBar?.let { root.addView(it, barParams) }
            root.addView(webContainer, webParams)
            root.addView(toolbar, barParams)
        } else {
            root.addView(toolbar, barParams)
            findBar?.let { root.addView(it, barParams) }
            root.addView(webContainer, webParams)
        }

        setContentView(root)
        openNewTab()
    }

    private fun openNewTab() {
        if (tabs.isNotEmpty() && !ModuleRegistry.MULTI_TAB_STRIP) {
            currentEngine().loadStartPage()
            return
        }
        if (tabs.isNotEmpty()) {
            currentEngine().freezeBackgroundTab()
            currentWebView().visibility = View.GONE
        }
        val wv = WebView(this)
        val eng = ChromiumEngine(wv)
        eng.initialize(onPageStarted = { url ->
            runOnUiThread { omnibox.setText(url) }
        })
        tabs.add(wv)
        engines.add(eng)
        activeIndex = tabs.lastIndex
        webContainer.addView(
            wv,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        tabCountBtn?.text = tabs.size.toString()
        eng.loadStartPage()
    }

    private fun currentWebView(): WebView = tabs[activeIndex]
    private fun currentEngine(): ChromiumEngine = engines[activeIndex]

    override fun onPause() {
        super.onPause()
        if (engines.isNotEmpty()) currentEngine().freezeBackgroundTab()
    }

    override fun onResume() {
        super.onResume()
        if (engines.isNotEmpty()) currentEngine().resumeTab()
    }
}
`;

  const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />

    <application
        android:allowBackup="false"
        android:hardwareAccelerated="true"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.ModulaBrowser">

        <activity
            android:name=".MainActivity"
            android:configChanges="orientation|screenSize|keyboardHidden"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="http" />
                <data android:scheme="https" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;

  const stringsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${safeXmlAppName}</string>
</resources>
`;

  const themesXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.ModulaBrowser" parent="Theme.Material3.DayNight.NoActionBar" />
</resources>
`;

  const gradleProperties = `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
kotlin.code.style=official
`;

  const rootBuildGradle = `plugins {
    id("com.android.application") version "8.7.2" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
`;

  const settingsGradle = `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "${appName.replace(/[^a-zA-Z0-9_-]/g, '') || 'ModulaBrowser'}"
include(":app")
`;

  const proguardRules = `# Keep Chromium WebView JavaScript interfaces while stripping disabled modules
-optimizationpasses 5
-allowaccessmodification
-assumenosideeffects class android.util.Log {
    public static *** d(...);
    public static *** v(...);
}
`;

  const githubWorkflowYml = `name: Build Signed Modula APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout project
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17

      - name: Set up Gradle 8.9
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.9'

      - name: Generate signing keystore
        run: |
          keytool -genkeypair -v \\
            -keystore modula-release.jks \\
            -alias modula \\
            -keyalg RSA -keysize 2048 -validity 10000 \\
            -storepass modula123 -keypass modula123 \\
            -dname "CN=Modula Browser, OU=Mobile, O=Modula, C=US"

      - name: Build R8-stripped signed Release APK
        env:
          MODULA_KEYSTORE_PATH: \${{ github.workspace }}/modula-release.jks
          MODULA_KEYSTORE_PASSWORD: modula123
          MODULA_KEY_ALIAS: modula
          MODULA_KEY_PASSWORD: modula123
        run: gradle assembleRelease

      - name: Upload installable APK
        uses: actions/upload-artifact@v4
        with:
          name: ModulaBrowser-Signed-APK
          path: app/build/outputs/apk/release/*.apk
`;

  const windowsBuildBat = `@echo off
echo Building ${appName} (${pkg}) APK on Windows 11...
echo Active Modules: ${metrics.enabledCount}/${metrics.totalCount}
where gradle >nul 2>nul
if %errorlevel% neq 0 (
  echo Gradle not found in PATH. Open this folder in Android Studio and click Build ^> Build APK^(s^).
  pause
  exit /b 1
)
gradle assembleDebug
echo.
echo APK ready: app\\build\\outputs\\apk\\debug\\app-debug.apk
pause
`;

  const buildScript = `#!/usr/bin/env bash
set -euo pipefail

echo "Building ${appName} (${pkg}) release APK..."
echo "Active Modules: ${metrics.enabledCount}/${metrics.totalCount} | Est. APK Size: ${metrics.apkSizeMb} MB"

if [ ! -f "./gradlew" ]; then
  gradle assembleDebug
  echo "Debug APK ready: app/build/outputs/apk/debug/app-debug.apk"
else
  ./gradlew assembleDebug
  echo "Debug APK ready: app/build/outputs/apk/debug/app-debug.apk"
fi
`;

  const readmeMd = `# ${appName} — Modular Chromium Android APK Project

Generated by **Modula Browser Studio**.

## Configuration Summary
- **Package ID**: \`${pkg}\`
- **Engine**: Android System WebView (Chromium Blink + V8 via \`androidx.webkit\`)
- **Active Modules**: ${metrics.enabledCount} of ${metrics.totalCount}
- **Estimated Footprint**: ${metrics.apkSizeMb} MB APK · ~${metrics.coldStartMs} ms Cold Start · ~${metrics.baseRamMb} MB Base RAM
- **Default Search**: ${search.name}
- **Omnibox Position**: ${config.enabledModules['bottom-omnibox'] ? 'Bottom Thumb Zone' : 'Classic Top Bar'}

## Option 1: Build Your .apk in the Cloud (Zero Install — Works from Windows 11 or Phone)
1. Upload the unzipped files from this folder to a free repository on **github.com**.
2. Open the **Actions** tab on GitHub — the included \`.github/workflows/build-apk.yml\` workflow runs automatically.
3. Wait ~2 minutes, then download **ModulaBrowser-Signed-APK** and install the \`.apk\` on your Android phone.

## Option 2: Build Locally on Windows 11 (Android Studio)
1. Unzip this folder and open it in **Android Studio** on Windows 11.
2. Click **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or double-click \`build-apk-windows.bat\` if Gradle is installed).
3. Copy the generated \`.apk\` to your Android phone and tap to install.
`;

  return [
    {
      path: '.github/workflows/build-apk.yml',
      language: 'yaml',
      summary: 'Zero-install cloud builder: upload to GitHub and download a signed, R8-stripped installable .apk in 2 minutes.',
      content: githubWorkflowYml,
    },
    {
      path: 'app/build.gradle.kts',
      language: 'kotlin',
      summary: 'Gradle build config with compile-time module BuildConfig flags and R8 dead-code stripping.',
      content: appBuildGradle,
    },
    {
      path: `app/src/main/java/${pkgPath}/modules/ModuleRegistry.kt`,
      language: 'kotlin',
      summary: 'Compile-time registry of enabled vs stripped browser modules.',
      content: moduleRegistryKt,
    },
    {
      path: `app/src/main/java/${pkgPath}/engine/ChromiumEngine.kt`,
      language: 'kotlin',
      summary: 'AndroidX Chromium WebView controller with ad/tracker blocking, Speed Dial, Reader Mode, and dark web.',
      content: chromiumEngineKt,
    },
    {
      path: `app/src/main/java/${pkgPath}/MainActivity.kt`,
      language: 'kotlin',
      summary: 'Modular Android Activity assembling omnibox, tabs, reader mode, find bar, and session burn.',
      content: mainActivityKt,
    },
    {
      path: 'app/src/main/AndroidManifest.xml',
      language: 'xml',
      summary: 'Android manifest declaring browser intent filters (http/https) and hardware acceleration.',
      content: manifestXml,
    },
    {
      path: 'app/src/main/res/values/strings.xml',
      language: 'xml',
      summary: 'Android launcher label resource.',
      content: stringsXml,
    },
    {
      path: 'app/src/main/res/values/colors.xml',
      language: 'xml',
      summary: 'Modula adaptive launcher icon pure black background color.',
      content: `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#000000</color>\n</resources>\n`,
    },
    {
      path: 'app/src/main/res/drawable/ic_launcher_foreground.xml',
      language: 'xml',
      summary: 'Inset wrapper centering the Modula M logo inside Android adaptive icon safe zone.',
      content: `<?xml version="1.0" encoding="utf-8"?>\n<inset xmlns:android="http://schemas.android.com/apk/res/android"\n    android:drawable="@drawable/ic_launcher_artwork"\n    android:inset="16%" />\n`,
    },
    {
      path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
      language: 'xml',
      summary: 'Android 8+ Adaptive Launcher Icon pointing to Modula artwork.',
      content: `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background" />\n    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n</adaptive-icon>\n`,
    },
    {
      path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml',
      language: 'xml',
      summary: 'Android 8+ Round Adaptive Launcher Icon pointing to Modula artwork.',
      content: `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background" />\n    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n</adaptive-icon>\n`,
    },
    {
      path: 'app/src/main/res/drawable-nodpi/ic_launcher_artwork.png',
      language: 'xml',
      summary: 'Custom Modula M launcher logo PNG (256x256 RGBA).',
      content: '[Binary PNG: 256x256 Modula launcher logo]',
      binaryBytes: decodeBase64ToBytes(MODULA_LAUNCHER_ICON_PNG_B64),
    },
    {
      path: 'app/src/main/res/mipmap-xxxhdpi/ic_launcher.png',
      language: 'xml',
      summary: 'Legacy Android launcher icon PNG.',
      content: '[Binary PNG: 256x256 Modula launcher logo]',
      binaryBytes: decodeBase64ToBytes(MODULA_LAUNCHER_ICON_PNG_B64),
    },
    {
      path: 'app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png',
      language: 'xml',
      summary: 'Legacy round Android launcher icon PNG.',
      content: '[Binary PNG: 256x256 Modula launcher logo]',
      binaryBytes: decodeBase64ToBytes(MODULA_LAUNCHER_ICON_PNG_B64),
    },
    {
      path: 'app/src/main/res/values/themes.xml',
      language: 'xml',
      summary: 'Material 3 DayNight NoActionBar theme definition.',
      content: themesXml,
    },
    {
      path: 'gradle.properties',
      language: 'proguard',
      summary: 'Gradle JVM and AndroidX build flags.',
      content: gradleProperties,
    },
    {
      path: 'build.gradle.kts',
      language: 'kotlin',
      summary: 'Top-level Android Gradle plugin configuration.',
      content: rootBuildGradle,
    },
    {
      path: 'settings.gradle.kts',
      language: 'kotlin',
      summary: 'Gradle project repositories and module registration.',
      content: settingsGradle,
    },
    {
      path: 'app/proguard-rules.pro',
      language: 'proguard',
      summary: 'R8 optimizer rules for stripping disabled module bytecode.',
      content: proguardRules,
    },
    {
      path: 'build-apk-windows.bat',
      language: 'bash',
      summary: 'Windows 11 command-line APK build script.',
      content: windowsBuildBat,
    },
    {
      path: 'build-apk.sh',
      language: 'bash',
      summary: 'Linux/macOS command-line APK build script.',
      content: buildScript,
    },
    {
      path: 'README.md',
      language: 'markdown',
      summary: 'Cloud APK build guide and Windows 11 / Android Studio instructions.',
      content: readmeMd,
    },
  ];
}
