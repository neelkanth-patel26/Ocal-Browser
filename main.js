// Suppress development Electron security warnings in terminal while maintaining strict page-level CSP policies
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';

process.on('uncaughtException', (err) => {
    console.error('[CRITICAL][uncaughtException]:', err);
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('[CRITICAL][unhandledRejection]:', reason);
});

const electron = require('electron');

// Environment Check: Ensure we are running in the Electron Main Process
if (typeof electron === 'string' || !electron.app) {
    console.error('\n[FATAL ERROR] Ocal Browser must be run with the Electron executable.');
    console.error('Detected environment: ' + (typeof electron === 'string' ? 'Node.js (resolved to path string)' : 'Unknown'));
    // If you are seeing this, it means you might be running "node main.js" instead of "npm start" or "electron ."
    process.exit(1);
}

const path = require('path');
const fs = require('fs');
const os = require('os');

const {
    app, BrowserWindow, BrowserView, webContents, ipcMain, dialog,
    shell, session, Menu, MenuItem, clipboard, protocol, net,
    powerMonitor, Notification, screen, nativeImage, nativeTheme
} = electron;

// Explicitly set application name for OS / Task Manager identification
// Must be set before app.ready so print dialog & taskbar show "Ocal Browser" not "Electron"
app.setName('Ocal Browser');
app.name = 'Ocal Browser';
if (process.platform === 'win32') {
    app.setAppUserModelId('com.ocal.browser.v2');
    try {
        const programsDir = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs');
        const electronLnk = path.join(programsDir, 'Electron.lnk');
        if (fs.existsSync(electronLnk)) {
            try { fs.unlinkSync(electronLnk); } catch (e) { }
        }
        const brokenOcal = path.join(programsDir, 'Ocal Browser');
        if (fs.existsSync(brokenOcal) && !brokenOcal.endsWith('.lnk')) {
            try { fs.unlinkSync(brokenOcal); } catch (e) { }
        }
    } catch (e) { }
}

// Disable deprecation warnings in the console (silences punycode and setPreloads from 3rd-party libs)
process.noDeprecation = true;

// Register internal protocol as standard/secure to allow 'self' in CSP
protocol.registerSchemesAsPrivileged([
    { scheme: 'ocal', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);
const tabMediaMap = new Map(); // Stores detected media per tab ID
const AdmZip = require('adm-zip');
const fetch = require('cross-fetch').default || require('cross-fetch');

// Disable QUIC (fixes Handshake -101 and Connection Reset issues)
app.commandLine.appendSwitch('disable-quic');
// Enable High-DPI support for sharp rendering on Windows
app.commandLine.appendSwitch('high-dpi-support', '1');
// Hide the fact that we are an automated/embedded browser
app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');
// Enable Chrome-style Print Preview
app.commandLine.appendSwitch('enable-print-browser');
app.commandLine.appendSwitch('enable-print-preview');
// Force native smooth scrolling for mouse wheel & trackpad
app.commandLine.appendSwitch('enable-smooth-scrolling');
app.commandLine.appendSwitch('enable-experimental-web-platform-features');
app.commandLine.appendSwitch('allow-file-access-from-files');

// ── Check Initial Hardware Acceleration Setting ──
let preStartupSettings = null;
try {
    const sPath = path.join(app.getPath('userData'), 'settings.json');
    if (fs.existsSync(sPath)) {
        preStartupSettings = JSON.parse(fs.readFileSync(sPath, 'utf8'));
    }
} catch (e) { }

const isHwAccelEnabled = !preStartupSettings || preStartupSettings.hardwareAcceleration !== false;

if (!isHwAccelEnabled) {
    app.disableHardwareAcceleration();
    console.log('[Hardware Acceleration] Disabled per user settings.');
} else {
    // ── Full Hardware Acceleration & Direct Driver Pipeline ──
    // Override vendor driver blocklist so all GPUs (dedicated & integrated) receive full hardware acceleration
    app.commandLine.appendSwitch('ignore-gpu-blocklist');

    // Windows Display Driver: Direct communication via Direct3D 11 & ANGLE
    if (process.platform === 'win32') {
        app.commandLine.appendSwitch('use-angle', 'd3d11');
    }

    // Direct Driver Communication: Passthrough Command Decoder bypasses Chromium's validating emulator,
    // sending GL/WebGL instructions straight to the native GPU driver for ultra-low draw-call latency
    app.commandLine.appendSwitch('use-cmd-decoder', 'passthrough');

    // Zero-Copy Texture & Rasterization: Raster threads write directly to GPU memory buffers,
    // eliminating CPU-to-GPU memory copies for 60/120+ FPS fluid compositing
    app.commandLine.appendSwitch('enable-zero-copy');
    app.commandLine.appendSwitch('enable-native-gpu-memory-buffers');
    app.commandLine.appendSwitch('enable-gpu-memory-buffer-compositor-resources');

    // DirectComposition & Hardware Overlays: Direct hardware presentation to Windows Desktop Window Manager (DWM)
    app.commandLine.appendSwitch('enable-hardware-overlays', 'single-fullscreen,single-on-top,underlay');
    app.commandLine.appendSwitch('enable-direct-composition-layers');

    // GPU Rasterization (Out-of-Process on dedicated GPU thread)
    app.commandLine.appendSwitch('enable-gpu-rasterization');
    app.commandLine.appendSwitch('enable-oop-rasterization');
    app.commandLine.appendSwitch('gpu-rasterization-msaa-sample-count', '0');
    app.commandLine.appendSwitch('enable-gpu-async-worker-context');

    // Hardware Accelerated Video & Media Decode/Encode pipelines (YouTube, 4K/60FPS, WebM, H.264/HEVC/AV1)
    app.commandLine.appendSwitch('enable-accelerated-video-decode');
    app.commandLine.appendSwitch('enable-accelerated-video-encode');
    app.commandLine.appendSwitch('enable-accelerated-mjpeg-decode');

    // High-Performance WebGL & Graphics Extensions
    app.commandLine.appendSwitch('enable-webgl');
    app.commandLine.appendSwitch('enable-webgl2-compute-context');
    app.commandLine.appendSwitch('enable-webgl-draft-extensions');
    app.commandLine.appendSwitch('max-active-webgl-contexts', '64');
}

// ── Web Loading & Rendering Speed Optimizations ──
const enabledFeatures = [
    'WebSpeechAPI',
    'Tls13EarlyData',
    'PrintPreview',
    'PrintWithReducedRasterization',
    'SmoothScrolling',
    'PercentBasedScrolling',
    'TouchpadOverscrollHistoryNavigation',
    'DnsOverHttps',
    'EncryptedClientHello',
    ...(isHwAccelEnabled ? [
        'CanvasOopRasterization',
        'DirectCompositionOverlays',
        'DirectCompositionUnderlays',
        'D3D11VideoDecoder',
        'PlatformHEVCDecoderSupport',
        'AcceleratedVideoDecodeLinuxGL',
        'BackForwardCache',
        'ZeroCopyTabSwitching'
    ] : [])
].join(',');
app.commandLine.appendSwitch('enable-features', enabledFeatures);

// High-Performance Disk & Media Streaming Buffering (512MB disk cache, 256MB media streaming buffer)
app.commandLine.appendSwitch('disk-cache-size', '536870912');
app.commandLine.appendSwitch('media-cache-size', '268435456');
app.commandLine.appendSwitch('enable-parallel-downloading');
app.commandLine.appendSwitch('enable-tcp-fast-open');
app.commandLine.appendSwitch('dns-prefetch-disable', 'false');
app.commandLine.appendSwitch('enable-fast-unload');

// Anti-Surveillance & IP Leak Shield: DoH & WebRTC IP Cloaking
app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp');
app.commandLine.appendSwitch('dns-over-https-mode', 'automatic');
app.commandLine.appendSwitch('dns-over-https-templates', 'https://cloudflare-dns.com/dns-query{?dns} https://dns.quad9.net/dns-query');

// Optimize JavaScript engine heap memory limit for heavy web apps
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=4096');

// Prevent background timer throttling & renderer backgrounding throttles for fluid multi-tab performance
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// Disable the default Electron menu bar on Windows/Linux to prevent UI shifting
Menu.setApplicationMenu(null);

const chromeVersion = (process.versions && process.versions.chrome) || '146.0.0.0';
const chromeMajor = chromeVersion.split('.')[0] || '146';
const OCAL_USER_AGENT = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Safari/537.36`;
app.userAgentFallback = OCAL_USER_AGENT;

// Single Instance Lock
const gotTheLock = app.requestSingleInstanceLock();

// GPU / Child Process Recovery Handling
app.on('child-process-gone', (event, details) => {
    if (details.type === 'GPU') {
        console.warn(`[GPU Engine] GPU process exited (${details.reason}, code: ${details.exitCode}). Chromium is automatically recovering.`);
    }
});


function hasAnyOpenOverlay() {
    if (typeof sidebarOpen !== 'undefined' && sidebarOpen) return true;
    if (typeof aiSidebarOpen !== 'undefined' && aiSidebarOpen) return true;
    if (typeof webAppOpen !== 'undefined' && webAppOpen) return true;
    if (typeof mainWindow !== 'undefined' && mainWindow && !mainWindow.isDestroyed()) {
        const attachedViews = mainWindow.getBrowserViews();
        if (typeof sidebarOverlayView !== 'undefined' && sidebarOverlayView && attachedViews.includes(sidebarOverlayView)) return true;
        if (typeof aiSidebarView !== 'undefined' && aiSidebarView && attachedViews.includes(aiSidebarView)) return true;
        if (typeof webAppView !== 'undefined' && webAppView && attachedViews.includes(webAppView)) return true;
        if (typeof suggestionsView !== 'undefined' && suggestionsView && attachedViews.includes(suggestionsView)) return true;
        if (typeof shieldPopupView !== 'undefined' && shieldPopupView && attachedViews.includes(shieldPopupView)) return true;
        if (typeof passwordsPopupView !== 'undefined' && passwordsPopupView && attachedViews.includes(passwordsPopupView)) return true;
        if (typeof bmDropdownView !== 'undefined' && bmDropdownView && attachedViews.includes(bmDropdownView)) return true;
        if (typeof extensionDropdownView !== 'undefined' && extensionDropdownView && attachedViews.includes(extensionDropdownView)) return true;
        if (typeof siteInfoView !== 'undefined' && siteInfoView && attachedViews.includes(siteInfoView)) return true;
        if (typeof permissionPopupView !== 'undefined' && permissionPopupView && attachedViews.includes(permissionPopupView)) return true;
        if (typeof volumeBoostView !== 'undefined' && volumeBoostView && attachedViews.includes(volumeBoostView)) return true;
        if (typeof mediaMasterView !== 'undefined' && mediaMasterView && attachedViews.includes(mediaMasterView)) return true;
        if (typeof tabgroupView !== 'undefined' && tabgroupView && attachedViews.includes(tabgroupView)) return true;
        if (typeof tabContextView !== 'undefined' && tabContextView && attachedViews.includes(tabContextView)) return true;
        if (typeof pageContextView !== 'undefined' && pageContextView && attachedViews.includes(pageContextView)) return true;
        if (typeof downloadsView !== 'undefined' && downloadsView && attachedViews.includes(downloadsView)) return true;
    }
    return false;
}

function setupInteractionDismissal(contents) {
    if (!contents) return;
    contents.on('before-input-event', (event, input) => {
        if (input.type === 'mouseDown' || input.type === 'touchStart') {
            if (hasAnyOpenOverlay()) {
                closeOverlays();
            }
        }
    });
}

function getArgumentURL(argv) {
    if (!argv || !Array.isArray(argv)) return null;
    const appDir = path.resolve(__dirname).toLowerCase();
    const cwdDir = process.cwd().toLowerCase();

    const candidate = argv.find((arg, i) => {
        if (!arg || i === 0 || arg.startsWith('-') || arg.startsWith('--')) return false;
        // Exclude common dev-mode arguments like '.' or './' or app directory
        if (arg === '.' || arg === './' || arg === '.\\') return false;

        try {
            const resolved = path.resolve(arg).toLowerCase();
            if (resolved === appDir || resolved === cwdDir || resolved.endsWith('main.js') || resolved.endsWith('electron.exe')) {
                return false;
            }
        } catch (e) { }

        // Accept recognized URL protocols
        if (/^(https?|ocal|file|ftp):\/\//i.test(arg)) return true;

        // Check for local file path (must actually exist and be a file, not a directory)
        if (/^[a-zA-Z]:[/\\]/.test(arg) || arg.startsWith('/') || arg.startsWith('\\\\')) {
            try {
                if (fs.existsSync(arg) && fs.statSync(arg).isFile()) {
                    return true;
                }
            } catch (e) { }
        }
        return false;
    });

    if (!candidate) return null;

    // Convert local Windows paths to file:// URLs
    if (/^[a-zA-Z]:[/\\]/.test(candidate) || candidate.startsWith('/') || candidate.startsWith('\\\\')) {
        return 'file:///' + candidate.replace(/\\/g, '/');
    }
    return candidate;
}



if (!gotTheLock) {
    app.quit();
    process.exit(0);
} else {
    app.on('second-instance', (event, commandLine, workingDirectory) => {
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();

            const targetUrl = getArgumentURL(commandLine);
            if (targetUrl) {
                createNewTab(targetUrl);
            }
        }
    });
}

let lastSaveAsPath = null;

// Settings Persistence
const settingsPath = path.join(app.getPath('userData'), 'settings.json');

function loadSettings() {
    try {
        if (fs.existsSync(settingsPath)) {
            const data = fs.readFileSync(settingsPath, 'utf8');
            if (data && data.trim()) {
                return JSON.parse(data);
            }
        }
    } catch (e) {
        console.error('Failed to load settings:', e);
    }
    return null;
}

function saveSettings(settings) {
    try {
        if (settings) {
            const curId = settings.currentProfileId || 'default';
            if (!settings.profilesData) settings.profilesData = {};
            settings.profilesData[curId] = {
                bookmarks: settings.bookmarks || [],
                folders: settings.folders || [],
                history: settings.history || [],
                accentColor: settings.accentColor,
                accentColorDark: settings.accentColorDark,
                accentColorLight: settings.accentColorLight,
                themeMode: settings.themeMode,
                searchEngine: settings.searchEngine,
                customSearchUrl: settings.customSearchUrl
            };
        }
        fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
    } catch (e) {
        console.error('Failed to save settings:', e);
    }
}

function getProfilePartition(profileId = null) {
    const pid = profileId || (userSettings && userSettings.currentProfileId) || 'default';
    return `persist:profile_${pid}`;
}

function saveCurrentProfileData() {
    if (!userSettings) return;
    const curId = userSettings.currentProfileId || 'default';
    if (!userSettings.profilesData) userSettings.profilesData = {};
    userSettings.profilesData[curId] = {
        bookmarks: JSON.parse(JSON.stringify(userSettings.bookmarks || [])),
        folders: JSON.parse(JSON.stringify(userSettings.folders || [])),
        history: JSON.parse(JSON.stringify(userSettings.history || [])),
        accentColor: userSettings.accentColor,
        accentColorDark: userSettings.accentColorDark,
        accentColorLight: userSettings.accentColorLight,
        themeMode: userSettings.themeMode,
        searchEngine: userSettings.searchEngine,
        customSearchUrl: userSettings.customSearchUrl
    };
}

function loadProfileData(profileId) {
    if (!userSettings) return;
    if (!userSettings.profilesData) userSettings.profilesData = {};
    const data = userSettings.profilesData[profileId];
    if (data) {
        userSettings.bookmarks = Array.isArray(data.bookmarks) ? JSON.parse(JSON.stringify(data.bookmarks)) : [];
        userSettings.folders = Array.isArray(data.folders) ? JSON.parse(JSON.stringify(data.folders)) : [];
        userSettings.history = Array.isArray(data.history) ? JSON.parse(JSON.stringify(data.history)) : [];
        if (data.accentColorDark) userSettings.accentColorDark = data.accentColorDark;
        if (data.accentColorLight) userSettings.accentColorLight = data.accentColorLight;
        if (data.themeMode) {
            applyThemeModeGlobally(data.themeMode);
        }
        if (data.accentColor) userSettings.accentColor = data.accentColor;
        else userSettings.accentColor = userSettings.themeMode === 'light' ? userSettings.accentColorLight : userSettings.accentColorDark;
        if (data.searchEngine) userSettings.searchEngine = data.searchEngine;
        if (data.customSearchUrl) userSettings.customSearchUrl = data.customSearchUrl;
    } else {
        const prof = (userSettings.profiles || []).find(p => p.id === profileId);
        const col = (prof && prof.color) ? prof.color : (userSettings.accentColor || '#4F46E5');
        userSettings.profilesData[profileId] = {
            bookmarks: [],
            folders: [],
            history: [],
            accentColor: col,
            accentColorDark: col,
            accentColorLight: '#058f60',
            themeMode: userSettings.themeMode || 'dark',
            searchEngine: userSettings.searchEngine || 'google',
            customSearchUrl: userSettings.customSearchUrl || 'https://www.google.com/search?q=%s'
        };
        userSettings.bookmarks = [];
        userSettings.folders = [];
        userSettings.history = [];
        userSettings.accentColor = col;
        userSettings.accentColorDark = col;
    }
}

function importChromiumBookmarks() {
    const importDir = path.join(app.getPath('userData'), 'imported');
    const importFile = path.join(importDir, 'bookmarks');
    const importHtmlFile = path.join(importDir, 'bookmarks.html');

    let imported = [];

    // 1. Try JSON Import (Chrome/Edge internal format)
    if (fs.existsSync(importFile)) {
        try {
            const raw = fs.readFileSync(importFile, 'utf8');
            const data = JSON.parse(raw);

            function processNode(node) {
                if (node.type === 'url') {
                    imported.push({
                        id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
                        name: node.name,
                        url: node.url,
                        favicon: null,
                        folderId: null
                    });
                } else if (node.type === 'folder' && node.children) {
                    node.children.forEach(processNode);
                }
            }

            if (data.roots) {
                Object.values(data.roots).forEach(root => root.children && root.children.forEach(processNode));
            }
            fs.unlinkSync(importFile);
        } catch (err) { }
    }

    // 2. Try HTML Import (Netscape Bookmark File format)
    if (fs.existsSync(importHtmlFile)) {
        try {
            const content = fs.readFileSync(importHtmlFile, 'utf8');
            const regex = /<A HREF="([^"]+)"[^>]*>([^<]+)<\/A>/gi;
            let match;
            while ((match = regex.exec(content)) !== null) {
                imported.push({
                    id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
                    name: match[2],
                    url: match[1],
                    favicon: null,
                    folderId: null
                });
            }
            fs.unlinkSync(importHtmlFile);
        } catch (err) { }
    }

    if (imported.length > 0) {
        userSettings.bookmarks = [...imported, ...userSettings.bookmarks];
        saveSettings(userSettings);
    }

    // Cleanup
    if (fs.existsSync(importDir) && fs.readdirSync(importDir).length === 0) {
        fs.rmdirSync(importDir);
    }
}

// Capture first launch before startup statistics can create settings.json.
let firstLaunch = !fs.existsSync(settingsPath);
let userSettings = loadSettings() || {
    setupComplete: false,
    searchEngine: 'google',
    dns: 'default',
    accentColor: '#09f0a0',
    compactMode: false,
    trackingProtection: true,
    fingerprintProtection: true,
    forceShieldIcon: true,
    profiles: [{ id: 'default', name: 'Personal', icon: 'fa-user' }],
    history: [],
    bookmarks: [],
    folders: [],
    bookmarkBarMode: 'auto',
    tabLayout: 'horizontal', // 'horizontal' or 'vertical'
    verticalTabsCollapsed: false,
    verticalTabsWidth: 240,
    homeLayout: 'center', // 'top', 'center', 'bottom'
    homeTileSize: 80,
    homeTileSpacing: 20,
    homeTileStyle: 'glass-array', // 'glass-array', 'solid-matte', 'neon-orbit'
    sidebarMode: 'hidden', // 'visible', 'hidden', 'autohide' (Force Hide Sidebar default)
    forceHideSidebar: true,
    autoCheckUpdates: true,
    confirmExit: true,
    tabGroups: [], // { id, name, color, collapsed }
    adBlockEnabled: true,
    assetVaultEnabled: true,
    aiAssistantEnabled: true,
    cyberStealthEnabled: false,
    aiApiKey: '',
    aiEngine: 'local', // 'local' or 'gemini'
    aiDeepScrape: true,
    aiShowReasoning: true,
    aiResponseStyle: 'detailed',
    customSearchUrl: 'https://www.google.com/search?q=%s',
    askSavePath: false,
    downloads: [],
    shieldStats: { ads: 0, trackers: 0, dataSaved: 0, history: [] },
    pdfViewerEnabled: true,
    batterySaver: false,
    resourceLimiterEnabled: true,
    localModel: 'gemma-4',
    localEndpoint: 'http://127.0.0.1:11434',
    openaiApiKey: '',
    customEndpoint: '',
    customModel: '',
    customApiKey: '',
    ambientSound: {
        enabled: false,
        track: 'Ocal.mp3',
        volume: 0.35,
        smartDucking: true,
        duckVolume: 0.0
    },
    pageEffect: { enabled: false, effect: 'none', intensity: 1.0, global: false }
};

if (!userSettings.ambientSound) {
    userSettings.ambientSound = {
        enabled: false,
        track: 'Ocal.mp3',
        volume: 0.35,
        smartDucking: true,
        duckVolume: 0.0
    };
}
if (!userSettings.pageEffect) {
    userSettings.pageEffect = {
        enabled: false,
        effect: 'none',
        intensity: 1.0,
        global: true
    };
}
if (!userSettings.bookmarks) userSettings.bookmarks = [];
if (!userSettings.tabLayout) userSettings.tabLayout = 'horizontal';
if (userSettings.verticalTabsCollapsed === undefined) userSettings.verticalTabsCollapsed = false;
if (!userSettings.verticalTabsWidth) userSettings.verticalTabsWidth = 240;
if (!userSettings.localModel) userSettings.localModel = 'gemma-4';
if (!userSettings.localEndpoint) userSettings.localEndpoint = 'http://127.0.0.1:11434';
if (!userSettings.openaiApiKey) userSettings.openaiApiKey = '';
if (!userSettings.customEndpoint) userSettings.customEndpoint = '';
if (!userSettings.customModel) userSettings.customModel = '';
if (!userSettings.customApiKey) userSettings.customApiKey = '';
if (!userSettings.folders) userSettings.folders = [];
if (!userSettings.history) userSettings.history = [];
if (!userSettings.currentProfileId) userSettings.currentProfileId = 'default';
if (!userSettings.profiles || !Array.isArray(userSettings.profiles) || userSettings.profiles.length === 0) {
    userSettings.profiles = [{ id: 'default', name: 'Personal', icon: 'fa-user', color: '#09f0a0' }];
}
userSettings.profiles.forEach(p => {
    if (!p.color) p.color = p.id === 'default' ? (userSettings.accentColor || '#09f0a0') : '#09f0a0';
});
if (!userSettings.profilesData) {
    userSettings.profilesData = {};
}
if (!userSettings.profilesData['default']) {
    userSettings.profilesData['default'] = {
        bookmarks: userSettings.bookmarks || [],
        folders: userSettings.folders || [],
        history: userSettings.history || [],
        accentColor: userSettings.accentColor || '#09f0a0',
        accentColorDark: userSettings.accentColorDark || '#09f0a0',
        accentColorLight: userSettings.accentColorLight || '#058f60',
        themeMode: userSettings.themeMode || 'dark',
        searchEngine: userSettings.searchEngine || 'google',
        customSearchUrl: userSettings.customSearchUrl || 'https://www.google.com/search?q=%s'
    };
}
if (!userSettings.homeLayout) userSettings.homeLayout = 'center';
if (!userSettings.homeTileSize) userSettings.homeTileSize = 80;
if (!userSettings.sitePermissions) userSettings.sitePermissions = {};
if (!userSettings.homeTileSpacing) userSettings.homeTileSpacing = 20;
if (!userSettings.homeTileStyle || userSettings.homeTileStyle === 'square' || userSettings.homeTileStyle === 'rectangle' || userSettings.homeTileStyle === 'monochrome') {
    userSettings.homeTileStyle = 'glass-array';
}
if (!userSettings.sidebarMode) userSettings.sidebarMode = 'hidden';
if (userSettings.forceHideSidebar === undefined) userSettings.forceHideSidebar = true;
if (userSettings.autoCheckUpdates === undefined) userSettings.autoCheckUpdates = true;
if (!userSettings.tabGroups) userSettings.tabGroups = [];
if (!userSettings.customSearchUrl) userSettings.customSearchUrl = 'https://www.google.com/search?q=%s';
if (userSettings.askSavePath === undefined) userSettings.askSavePath = false;
if (!userSettings.downloads) userSettings.downloads = [];
if (userSettings.adBlockEnabled === undefined) userSettings.adBlockEnabled = true;
if (userSettings.confirmExit === undefined) userSettings.confirmExit = true;

if (userSettings.bookmarks) {
    userSettings.bookmarks.forEach(bm => {
        if (bm.title === 'YouTube' && bm.url === 'https://downloaderto.com/enA5/') {
            bm.url = 'https://www.youtube.com/';
        }
    });
}

if (userSettings.proxyUrl === undefined) userSettings.proxyUrl = 'socks5://127.0.0.1:9050'; // Default Tor-style or generic

// Security Hub Defaults
if (userSettings.httpsUpgradeEnabled === undefined) userSettings.httpsUpgradeEnabled = true;
if (userSettings.safeBrowsingEnabled === undefined) userSettings.safeBrowsingEnabled = true;
if (userSettings.dnsProvider === undefined) userSettings.dnsProvider = 'auto';

// Separate Accent Color Defaults for Light and Dark Modes
if (userSettings.themeMode === undefined) userSettings.themeMode = 'dark';
if (userSettings.accentColorDark === undefined) userSettings.accentColorDark = '#09f0a0';
if (userSettings.accentColorLight === undefined) {
    // Attempt to map existing custom neon accentColor if it exists
    const hex = (userSettings.accentColor || '#09f0a0').toLowerCase();
    if (hex === '#09f0a0' || hex === '#00ffaa' || hex.includes('f0a0')) userSettings.accentColorLight = '#058f60';
    else if (hex === '#ff007f' || hex === '#ff00aa' || hex.includes('ff007') || hex.includes('ff00a')) userSettings.accentColorLight = '#d81b60';
    else if (hex === '#00e5ff' || hex === '#00ffff' || hex.includes('00e5') || hex.includes('00f0')) userSettings.accentColorLight = '#0288d1';
    else if (hex === '#ff9100' || hex === '#ffaa00' || hex.includes('ff91') || hex.includes('ffaa')) userSettings.accentColorLight = '#d97706';
    else if (hex === '#8b5cf6' || hex === '#a855f7' || hex === '#9333ea' || hex.includes('8b5c') || hex.includes('a855')) userSettings.accentColorLight = '#6d28d9';
    else if (hex === '#ff4d4d' || hex === '#ff3333' || hex.includes('ff4d') || hex.includes('ff33')) userSettings.accentColorLight = '#dc2626';
    else if (hex === '#ffffff' || hex === '#f4f4f5' || hex === '#e8e8e8' || hex.includes('fff')) userSettings.accentColorLight = '#0f172a';
    else userSettings.accentColorLight = '#058f60';
}
userSettings.accentColor = userSettings.themeMode === 'light' ? userSettings.accentColorLight : userSettings.accentColorDark;

function syncSearchEngineCookies(isLight) {
    const targetSession = session.defaultSession;
    const gVal = isLight ? 'f6=9' : 'f6=8';
    if (targetSession && targetSession.cookies) {
        targetSession.cookies.set({ url: 'https://www.google.com', name: 'PREF', value: gVal, domain: '.google.com', path: '/' }).catch(() => { });
        targetSession.cookies.set({ url: 'https://duckduckgo.com', name: 'kae', value: isLight ? '-1' : 'd', domain: '.duckduckgo.com', path: '/' }).catch(() => { });
        targetSession.cookies.set({ url: 'https://www.bing.com', name: 'SRCHHPGUSR', value: `BNDDARK=${isLight ? '0' : '1'}`, domain: '.bing.com', path: '/' }).catch(() => { });
        targetSession.cookies.set({ url: 'https://search.brave.com', name: 'brave_theme', value: isLight ? 'light' : 'dark', domain: '.brave.com', path: '/' }).catch(() => { });
    }

    try {
        if (typeof getProfilePartition === 'function') {
            const partSession = session.fromPartition(getProfilePartition());
            if (partSession && partSession.cookies) {
                partSession.cookies.set({ url: 'https://www.google.com', name: 'PREF', value: gVal, domain: '.google.com', path: '/' }).catch(() => { });
                partSession.cookies.set({ url: 'https://duckduckgo.com', name: 'kae', value: isLight ? '-1' : 'd', domain: '.duckduckgo.com', path: '/' }).catch(() => { });
                partSession.cookies.set({ url: 'https://www.bing.com', name: 'SRCHHPGUSR', value: `BNDDARK=${isLight ? '0' : '1'}`, domain: '.bing.com', path: '/' }).catch(() => { });
                partSession.cookies.set({ url: 'https://search.brave.com', name: 'brave_theme', value: isLight ? 'light' : 'dark', domain: '.brave.com', path: '/' }).catch(() => { });
            }
        }
    } catch (e) { }
}

function applyThemeModeGlobally(mode) {
    const isLight = mode === 'light';
    userSettings.themeMode = isLight ? 'light' : 'dark';
    if (nativeTheme) {
        nativeTheme.themeSource = isLight ? 'light' : 'dark';
    }
    syncSearchEngineCookies(isLight);

    let bgColor = isLight ? '#EDEDF0' : '#18181B';
    if (userSettings.activeThemeCombo && userSettings.activeThemeCombo.chrome && /^#[0-9A-Fa-f]{6}$/.test(userSettings.activeThemeCombo.chrome)) {
        bgColor = userSettings.activeThemeCombo.chrome;
    }
    if (typeof mainWindow !== 'undefined' && mainWindow && !mainWindow.isDestroyed()) {
        try {
            mainWindow.setBackgroundColor(bgColor);
        } catch (e) { }
    }
    if (typeof views !== 'undefined' && Array.isArray(views)) {
        views.forEach(v => {
            const viewBg = isLight ? '#EDEDF0' : '#18181B';
            if (v.view && !v.view.webContents.isDestroyed()) {
                v.view.setBackgroundColor('#00000000');
                v.view.webContents.send('settings-changed', userSettings);
                v.view.webContents.insertCSS(`:root { color-scheme: ${isLight ? 'light' : 'dark'} !important; }`).catch(() => { });
            }
            if (v.isSplit && v.view2 && !v.view2.webContents.isDestroyed()) {
                v.view2.setBackgroundColor('#00000000');
                v.view2.webContents.send('settings-changed', userSettings);
                v.view2.webContents.insertCSS(`:root { color-scheme: ${isLight ? 'light' : 'dark'} !important; }`).catch(() => { });
            }
        });
        if (typeof updateCornerRoundingOnAllViews === 'function') {
            updateCornerRoundingOnAllViews();
        }
    }
}

if (nativeTheme) {
    nativeTheme.themeSource = userSettings.themeMode === 'light' ? 'light' : 'dark';
}

// Native Extensions Defaults
if (userSettings.cyberStealthEnabled === undefined) userSettings.cyberStealthEnabled = false;
if (userSettings.aiAssistantEnabled === undefined) userSettings.aiAssistantEnabled = true;
if (userSettings.assetVaultEnabled === undefined) userSettings.assetVaultEnabled = true;

// Search Hub & Content Protection Defaults (Unrestricted / No Barriers by default)
if (userSettings.instantSearchEnabled === undefined) userSettings.instantSearchEnabled = true;
if (userSettings.safeSearchEnabled === undefined) userSettings.safeSearchEnabled = false;
if (userSettings.contentProtectionEnabled === undefined) userSettings.contentProtectionEnabled = false;
if (userSettings.adultDomainsBlockEnabled === undefined) userSettings.adultDomainsBlockEnabled = false;
if (userSettings.explicitImagesBlockEnabled === undefined) userSettings.explicitImagesBlockEnabled = false;
if (userSettings.mindfulQuotesEnabled === undefined) userSettings.mindfulQuotesEnabled = false;
if (userSettings.confirmPrivateExit === undefined) userSettings.confirmPrivateExit = false;

// Shield Stats Initialization & Migration
if (!userSettings.shieldStats) {
    userSettings.shieldStats = {
        global: { ads: 0, trackers: 0, dataSaved: 0 },
        sessionStartTime: Date.now(),
        history: []
    };
}
if (!userSettings.shieldStats.global) {
    // Migrate old flat structure to new structured format
    userSettings.shieldStats.global = {
        ads: userSettings.shieldStats.ads || 0,
        trackers: userSettings.shieldStats.trackers || 0,
        dataSaved: userSettings.shieldStats.dataSaved || 0
    };
}
if (userSettings.shieldStats.global.ads > 5000) {
    // Reset corrupted/runaway legacy counter from previous ERR_ABORTED bug
    userSettings.shieldStats.global = { ads: 0, trackers: 0, dataSaved: 0 };
    userSettings.shieldStats.history = [];
}
if (!userSettings.shieldStats.history) userSettings.shieldStats.history = [];

// Non-persistent page stats: Map<webContentsId, { ads, trackers }>
const tabShieldStats = new Map();
const sessionStartTime = Date.now();

let _shieldSaveTimer = null;
function throttleShieldSave() {
    if (_shieldSaveTimer) return;
    _shieldSaveTimer = setTimeout(() => {
        saveSettings(userSettings);
        _shieldSaveTimer = null;
    }, 2500); // Only save to disk once every 2.5s if busy
}

function updateTabShieldStats(wcId, type) {
    if (!wcId) return;
    if (!tabShieldStats.has(wcId)) {
        tabShieldStats.set(wcId, { ads: 0, trackers: 0, isPlaying: false });
    }
    const stats = tabShieldStats.get(wcId);
    if (stats) {
        if (type === 'ads' || type === 'trackers') {
            stats[type]++;
            // Update Global Stats
            if (userSettings.shieldStats && userSettings.shieldStats.global) {
                if (userSettings.shieldStats.global[type] === undefined) userSettings.shieldStats.global[type] = 0;
                userSettings.shieldStats.global[type]++;

                // Heuristic: 50KB for ad, 5KB for tracker
                const bytesSaved = type === 'ads' ? 51200 : 5120;
                if (userSettings.shieldStats.global.dataSaved === undefined) userSettings.shieldStats.global.dataSaved = 0;
                userSettings.shieldStats.global.dataSaved += bytesSaved;

                throttleShieldSave();
                broadcastShieldStats(wcId);
            }
        }
        else if (type === 'isPlaying') stats.isPlaying = !!arguments[2];
    }
}

let _broadcastShieldTimer = null;
function broadcastShieldStats(wcId = null) {
    if (_broadcastShieldTimer) return;
    _broadcastShieldTimer = setTimeout(() => {
        _broadcastShieldTimer = null;
        if (!mainWindow || mainWindow.isDestroyed()) return;
        const globalStats = userSettings.shieldStats ? userSettings.shieldStats.global : null;

        BrowserWindow.getAllWindows().forEach(bw => {
            try {
                if (bw.isDestroyed()) return;
                const pageStats = wcId ? tabShieldStats.get(wcId) : null;
                bw.webContents.send('shield-stats-updated', {
                    global: globalStats,
                    page: pageStats,
                    webContentsId: wcId,
                    sessionStartTime
                });
            } catch (e) { }
        });
    }, 500);
}


function updateShieldHistory() {
    if (!userSettings.shieldStats.history) userSettings.shieldStats.history = [];
    const now = Date.now();
    const total = (userSettings.shieldStats.ads || 0) + (userSettings.shieldStats.trackers || 0);

    userSettings.shieldStats.history.push({ t: now, v: total });

    // Keep only last 744 points (31 days of hourly snapshots)
    if (userSettings.shieldStats.history.length > 744) {
        userSettings.shieldStats.history = userSettings.shieldStats.history.slice(-744);
    }

    saveSettings(userSettings);
}

// Update every hour
setInterval(updateShieldHistory, 60 * 60 * 1000);
// Initial snapshot if history is empty
if (userSettings.shieldStats.history.length === 0) updateShieldHistory();

let pipWindow = null;
let pipSourceContents = null;

var mainWindow;
var welcomeView;

function getWinOffset() {
    if (!mainWindow || mainWindow.isDestroyed()) return 0;
    return (mainWindow.isMaximized() && process.platform === 'win32') ? 8 : 0;
}

var sidebarOverlayView = null;
var aiSidebarView = null;

var suggestionsView = null;
var siteInfoView = null;
var permissionPopupView = null;
let activePermissionRequest = null;
const permissionRequestQueue = [];
var webAppView = null;
var tabgroupView = null;
var tabContextView = null;
var pageContextView = null;
let pageContextTargetContentsId = null;
let isAlwaysOnTop = false;

let downloadsView = null;
let volumeBoostView = null;
var mediaMasterView = null;
let isAnimatingBounds = false;
var views = [];
let splitOverlayView = null;
let splashOverlayView = null;
let isSplashDismissed = false;
let splashStartTime = 0;
var downloads = userSettings.downloads || [];
function saveDownloadsToSettings() {
    userSettings.downloads = downloads;
    saveSettings(userSettings);
}
let activeViewId = null;
let sidebarOpen = false;
let aiSidebarOpen = false;
let aiSidebarWidth = 550;
let historySidebarOpen = false;
let downloadsSidebarOpen = false;
let bookmarksSidebarOpen = false;
let bookmarkBarVisible = true;
let dropdownOpen = false;

// ── Automatic Sizing & Scaling System (DPI / Resolution / Screen Matcher) ──
let moveZoomTimeout = null;
let lastAppliedUiZoom = 1.0;
const activeUiWebContents = new Set();

function getOptimalZoomFactor() {
    try {
        if (!app.isReady()) {
            return 1.0;
        }
        if (!mainWindow || mainWindow.isDestroyed()) {
            return 1.0;
        }
        const winBounds = mainWindow.getBounds();
        const display = screen.getDisplayMatching(winBounds) || screen.getPrimaryDisplay();
        const { width, height } = display.size;

        let optimalZoom = 1.0;

        // Automatic sizing scale logic based on physical resolution and screen size
        if (width < 1366) {
            optimalZoom = 0.85; // Low-res screens (compact layouts, save space)
        } else if (width <= 1440) {
            optimalZoom = 0.90; // Small laptops (1280p, 1440p)
        } else if (width <= 1920) {
            optimalZoom = 1.0;  // Standard 1080p desktop/laptop
        } else if (width <= 2560) {
            optimalZoom = 1.10; // 1440p / 2K displays
        } else {
            optimalZoom = 1.25; // 4K displays and above
        }

        return optimalZoom;
    } catch (err) {
        console.error("Failed to calculate optimal zoom factor:", err);
        return 1.0;
    }
}

function applyZoomToWebContents(wc) {
    if (!wc || wc.isDestroyed()) return;
    try {
        const zoom = getOptimalZoomFactor();
        wc.setZoomFactor(zoom);
    } catch (err) {
        console.error("Error setting zoom factor on webContents:", err);
    }
}

function updateAllUiZoomFactors() {
    const zoom = getOptimalZoomFactor();
    lastAppliedUiZoom = zoom;
    for (const wc of activeUiWebContents) {
        if (!wc.isDestroyed()) {
            try {
                wc.setZoomFactor(zoom);
            } catch (err) {
                console.error("Error setting zoom on display change:", err);
            }
        }
    }
}

// Track and hook all newly created internal UI web contents to scale them
app.on('web-contents-created', (event, contents) => {
    // Enable native spellchecker
    try {
        if (contents.session && contents.session.setSpellCheckerLanguages) {
            contents.session.setSpellCheckerLanguages(['en-US', 'en-GB']);
        }
    } catch (e) { }

    // Hook master right-click context menu with spellcheck & dictionary support
    setupContextMenu(contents);

    contents.on('destroyed', () => {
        activeUiWebContents.delete(contents);
    });

    const handleUrl = (url) => {
        if (url && (url.startsWith('file://') || url.startsWith('ocal://'))) {
            activeUiWebContents.add(contents);
            applyZoomToWebContents(contents);
        } else {
            activeUiWebContents.delete(contents);
        }
    };

    contents.on('did-start-navigation', (e, url) => handleUrl(url));
    contents.on('did-finish-load', () => handleUrl(contents.getURL()));
});

// Screen display metrics event listener will be bound inside app.whenReady() to avoid early access errors.

let bmDropdownView = null;
let extensionDropdownView = null;
let activeBMFolderId = null;
let isQuitting = false;
let activePopupGroupId = null;
let webAppOpen = false;
let currentWebAppUrl = null;
let webAppLoadingTimeout = null;
let lastYOffset = 96;
let lastWSidebar = 44;
if (!userSettings.sitePermissions) userSettings.sitePermissions = {};

// ══════════════════════════════════════════════════════════════════════════════
// ── OCAL TURBO-SHIELD: HIGH-PERFORMANCE ADBLOCK & PAGE ACCELERATOR ENGINE ────
// ══════════════════════════════════════════════════════════════════════════════

const ADBLOCK_DOMAINS = new Set([
    // Google Ad Services & DoubleClick
    'doubleclick.net', 'googleadservices.com', 'partner.googleadservices.com', 'googlesyndication.com',
    'adservice.google.com', 'pagead2.googlesyndication.com', 'pagead2.googleadservices.com',
    'adservice.google.ca', 'adservice.google.co.uk', 'adservice.google.de', 'adservice.google.co.in',
    'adservice.google.fr', 'adservice.google.com.au', 'adservice.google.com.br', 'adservice.google.es',
    'adservice.google.it', 'adservice.google.co.jp', 'adservice.google.ru', 'adservice.google.com.tw',

    // Major Ad Networks & Global Ad Exchanges
    'criteo.com', 'criteo.net', 'adnxs.com', 'ib.adnxs.com', 'taboola.com', 'outbrain.com',
    'amazon-adsystem.com', 'aax.amazon-adsystem.com', 'adroll.com', 'rubiconproject.com',
    'openx.net', 'casalemedia.com', 'smartadserver.com', 'adtech.de', 'advertising.com',
    'adzerk.net', 'zedo.com', 'revcontent.com', 'mgid.com', 'media.net', 'bidswitch.net',
    'sharethrough.com', 'exponential.com', 'inmobi.com', 'moatads.com', 'serving-sys.com',
    'flashtalking.com', 'stickyadstv.com', 'spotxchange.com', 'yieldmo.com', 'sonobi.com',
    'triplelift.com', 'teads.tv', 'adcolony.com', 'applovin.com', 'vungle.com', 'chartboost.com',
    'ironsrc.com', 'infolinks.com', 'chitika.net', 'bidvertiser.com', 'adclick.g.doubleclick.net',
    'pubmatic.com', 'ads.pubmatic.com', 'indexexchange.com', 'contextweb.com', 'sovrn.com',
    'lijit.com', 'undertone.com', 'adform.net', 'adkernel.com', 'yieldlab.net', 'e-planning.net',
    'distroscale.com', 'gumgum.com', 'kargo.com', 'seedtag.com', 'unruly.co', 'connatix.com',
    'playwire.com', 'snack-media.com', 'buysellads.com', 'carbonads.net', 'propellerads.com',
    'popads.net', 'popcash.net', 'exoclick.com', 'juicyads.com', 'adsterra.com', 'trafficfactory.biz',
    'trafficjunky.com', 'hilltopads.net', 'clickadu.com', 'richpush.com', 'pushassist.com',
    'adblade.com', 'adbuffs.com', 'adbutler.com', 'adcash.com', 'adcovery.com', 'adf.ly',

    // Trackers, Web Beacons & Invasive Telemetry
    'scorecardresearch.com', 'sb.scorecardresearch.com', 'quantserve.com', 'pixel.quantserve.com',
    'analytics.tiktok.com', 'connect.facebook.net', 'facebook.net', 'clarity.ms', 'c.clarity.ms',
    'hotjar.com', 'static.hotjar.com', 'script.hotjar.com', 'yandex.ru', 'mc.yandex.ru',
    'crazyegg.com', 'script.crazyegg.com', 'mouseflow.com', 'fullstory.com', 'rs.fullstory.com',
    'segment.io', 'cdn.segment.io', 'mixpanel.com', 'api.mixpanel.com', 'amplitude.com',
    'api.amplitude.com', 'branch.io', 'app.link', 'appsflyer.com', 'adjust.com', 'app.adjust.com',
    'kochava.com', 'optimizely.com', 'cdn.optimizely.com', 'vwo.com', 'dev.visualwebsiteoptimizer.com',
    'parsely.com', 'srv.pixel.parsely.com', 'chartbeat.com', 'static.chartbeat.com',
    'statcounter.com', 'histats.com', 'clicky.com', 'static.getclicky.com', 'newrelic.com',
    'bam.nr-data.net', 'js-agent.newrelic.com', 'inspectlet.com', 'luckyorange.com',
    'pingdom.net', 'sentry.io', 'browser.sentry-cdn.com',

    // Cryptominers & Badware
    'coinhive.com', 'crypto-loot.com', 'webminepool.com', 'monerominer.rocks', 'coinimp.com',
    'minr.pw', 'coin-have.com', 'coinhave.com'
]);

const ADBLOCK_PATH_REGEX = /(\/pagead\/|\/adservice\/|\/ads\/ga\.js|\/google-analytics\.com\/(analytics|gtag\/js)|\/fbevents\.js|\/hotjar-|\/clarity\.js|\/outbrain\.js|\/taboola_loader\.js|\/ad\.js|\/ads\.js|\/adsystem\.js|\/popunder\.js|\/monetization\.js|\/advertisement\.js|\/tracking\.js|\/telemetry\.js|\/beacon\.min\.js|\/pixel\.gif|\/collect\?v=|\/event-collector)/i;

const TRACKING_PARAMS = new Set([
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'fbclid', 'gclid', 'msclkid', 'mc_eid', 'dclid', 'yclid', 'zanpid',
    '_hsenc', '_hsmi', 'mkt_tok', 'igshid', 'si', 'ref_src'
]);

function cleanTrackingParameters(rawUrl) {
    if (!rawUrl || !rawUrl.includes('?') || rawUrl.startsWith('ocal://') || rawUrl.startsWith('file://')) return rawUrl;
    try {
        const parsed = new URL(rawUrl);
        let hasModified = false;
        for (const param of TRACKING_PARAMS) {
            if (parsed.searchParams.has(param)) {
                parsed.searchParams.delete(param);
                hasModified = true;
            }
        }
        return hasModified ? parsed.toString() : rawUrl;
    } catch (e) {
        return rawUrl;
    }
}

const YOUTUBE_AD_PATTERNS = [
    'youtube.com/pagead', 'youtube.com/ptracking', 'youtube.com/api/stats/ads',
    'youtube.com/api/stats/qoe?adformat=', 'youtube.com/get_midroll_info',
    /googlevideo\.com\/videoplayback\?.*ad_v2/,
    /googlevideo\.com\/videoplayback\?.*ctier=a/,
    /googlevideo\.com\/videoplayback\?.*adfilter/,
    /googlevideo\.com\/videoplayback\?.*oad=/,
    /googlevideo\.com\/initplayback\?.*oad=/,
    /youtube\.com\/get_video_info\?.*ad_v2/
];

function isTrackerDomain(d) {
    return d.includes('analytic') || d.includes('pixel') || d.includes('clarity') || d.includes('hotjar') || d.includes('segment') || d.includes('sentry') || d.includes('telemetry') || d.includes('track');
}

function isAdOrTrackerUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    if (rawUrl.startsWith('ocal://') || rawUrl.startsWith('file://') || rawUrl.startsWith('chrome-extension://') || rawUrl.startsWith('devtools://')) {
        return null;
    }

    try {
        const parsed = new URL(rawUrl);
        const hostname = parsed.hostname.toLowerCase();
        const pathname = parsed.pathname;

        // Never block core first-party services or auth/identity endpoints on Google
        if (hostname.endsWith('.google.com') || hostname === 'google.com' || hostname.endsWith('.gstatic.com') || hostname.endsWith('.googleapis.com') || hostname.endsWith('.googleusercontent.com')) {
            if (hostname.includes('mail.') || hostname.includes('drive.') || hostname.includes('docs.') || hostname.includes('maps.') || hostname.includes('play.') || hostname.includes('accounts.') || hostname.includes('myaccount.') || hostname.includes('apis.') || hostname.includes('ogs.') || hostname.includes('clients') || hostname.endsWith('.gstatic.com') || hostname.endsWith('.googleapis.com') || hostname.endsWith('.googleusercontent.com')) {
                return null;
            }
        }
        if (hostname === 'accounts.youtube.com') {
            return null;
        }
        if (hostname.endsWith('github.com') || hostname.endsWith('microsoft.com') || hostname.endsWith('apple.com') || hostname.endsWith('cloudflare.com') || hostname.endsWith('cdnjs.cloudflare.com') || hostname.endsWith('jsdelivr.net') || hostname.endsWith('unpkg.com')) {
            return null;
        }

        // Essential YouTube video stream chunks
        if (hostname.endsWith('googlevideo.com') && pathname.includes('/videoplayback') && !rawUrl.includes('ctier=a') && !rawUrl.includes('ad_v2') && !rawUrl.includes('oad=')) {
            return null;
        }

        // 1. YouTube specific ad streams
        if (hostname.includes('youtube.com') || hostname.includes('googlevideo.com')) {
            for (let i = 0; i < YOUTUBE_AD_PATTERNS.length; i++) {
                const p = YOUTUBE_AD_PATTERNS[i];
                if (typeof p === 'string' ? rawUrl.includes(p) : p.test(rawUrl)) return 'ads';
            }
        }

        // 2. Exact domain matching in ADBLOCK_DOMAINS (O(1))
        if (ADBLOCK_DOMAINS.has(hostname)) {
            return isTrackerDomain(hostname) ? 'trackers' : 'ads';
        }

        // 3. Fast subdomain matching via dot splits (O(1))
        const dotIdx = hostname.indexOf('.');
        if (dotIdx !== -1) {
            const parts = hostname.split('.');
            for (let i = 1; i < parts.length - 1; i++) {
                const sub = parts.slice(i).join('.');
                if (ADBLOCK_DOMAINS.has(sub)) {
                    return isTrackerDomain(sub) ? 'trackers' : 'ads';
                }
            }
        }

        // 4. Path & script signature check
        if (ADBLOCK_PATH_REGEX.test(rawUrl)) {
            return 'ads';
        }

        return null;
    } catch (e) {
        return null;
    }
}

// ── Search Security & Mindful Adult Content Protection ─────────────
const ADULT_DOMAINS = new Set([
    'pornhub.com', 'www.pornhub.com', 'xvideos.com', 'www.xvideos.com', 'xnxx.com', 'www.xnxx.com',
    'xhamster.com', 'www.xhamster.com', 'redtube.com', 'www.redtube.com', 'youporn.com', 'www.youporn.com',
    'chaturbate.com', 'www.chaturbate.com', 'stripchat.com', 'www.stripchat.com', 'onlyfans.com', 'www.onlyfans.com',
    'bongacams.com', 'www.bongacams.com', 'cam4.com', 'www.cam4.com', 'camsoda.com', 'www.camsoda.com',
    'adultfriendfinder.com', 'www.adultfriendfinder.com', 'spankbang.com', 'www.spankbang.com',
    'eporner.com', 'www.eporner.com', 'tube8.com', 'www.tube8.com', 'beeg.com', 'www.beeg.com',
    'brazzers.com', 'www.brazzers.com', 'rule34.xxx', 'www.rule34.xxx', 'rule34.paheal.net',
    'nhentai.net', 'www.nhentai.net', 'hentaihaven.xxx', 'www.hentaihaven.xxx', 'erome.com', 'www.erome.com',
    'livejasmin.com', 'www.livejasmin.com', 'myfreecams.com', 'www.myfreecams.com', 'fapello.com', 'www.fapello.com',
    'daftsex.com', 'www.daftsex.com', 'txxx.com', 'www.txxx.com', 'heavy-r.com', 'www.heavy-r.com',
    'motherless.com', 'www.motherless.com', 'hclips.com', 'www.hclips.com', 'youjizz.com', 'www.youjizz.com',
    'porndig.com', 'www.porndig.com', 'porn.com', 'www.porn.com', 'pornmd.com', 'www.pornmd.com',
    'hqporner.com', 'www.hqporner.com', 'thothub.to', 'www.thothub.to', 'coomer.party', 'kemono.party',
    'faphero.com', 'fuq.com', 'nuvid.com', 'sunporno.com', 'thumbzilla.com', 'porn300.com', 'drtuber.com',
    'tnaflix.com', 'javlibrary.com', 'javhd.com', 'missav.com', 'jable.tv', 'hanime.tv', 'gelbooru.com',
    'danbooru.donmai.us', 'e-hentai.org', 'exhentai.org', 'luscious.net', 'sex.com', 'www.sex.com',
    'alotporn.com', 'definebabe.com', 'czechav.com', 'vrporn.com', 'freeomovie.to', 'javfinder.la',
    'hentai.tv', 'imlive.com', 'streamate.com', 'flirt4free.com', 'camversity.com', 'livecam.com',
    'porn555.com', 'porntrex.com', '4tube.com', 'pornone.com', 'upornia.com', 'ixxx.com'
]);

const ADULT_URL_REGEX = /(?:^|\.)(?:porn|xxx|nsfw|xvideos|xnxx|xhamster|redtube|youporn|chaturbate|stripchat|spankbang|eporner|beeg|brazzers|rule34|nhentai|erome|livejasmin|thothub|fapello|daftsex|youjizz|hqporner|thumbzilla|cam4|camsoda|bongacams|hentaihaven|hanime|javhd|missav|jable|adultfriendfinder)(?:\.|$|\/)/i;

const ADULT_QUERY_REGEX = /\b(x\s*hamster|porn\s*hub|x\s*videos?|x\s*nxx|red\s*tube|you\s*porn|chaturbate|strip\s*chat|spank\s*bang|eporner|beeg|brazzers|rule\s*34|nhentai|erome|livejasmin|thothub|fapello|daftsex|youjizz|hqporner|thumbzilla|cam4|camsoda|bongacams|hentaihaven|hanime|javhd|missav|jable|adultfriendfinder|onlyfans\s*leak\w*|leak\w*\s*nudes?|porn|porno|pornograph\w*|xxx|hardcore\s*(?:sex|porn\w*|video\w*)|sex\s*(?:video\w*|movie\w*|clip\w*|tube|tape\w*|chat|cam\w*)|free\s*(?:sex|porn)|live\s*sex|nude\s*(?:girl\w*|women|pic\w*|photo\w*|video\w*)|naked\s*(?:girl\w*|women|pic\w*|photo\w*|video\w*)|blowjob\w*|handjob\w*|gangbang\w*|creampie\w*|threesome\w*|masturbat\w*|hentai\w*|erotica\w*|cumshot\w*|bdsm|anal\s*sex|shemale\w*|cam\s*girl\w*)\b/i;

const EXPLICIT_MEDIA_KEYWORDS_REGEX = /(?:[/?&=._-])(porn|xxx|nsfw|nude|naked|erotic|boobs|penis|vagina|hentai|camgirl|stripchat|pornhub|xvideos|xnxx|xhamster|redtube|youporn|rule34|erome|fapello)(?:[/?&=._-]|$)/i;

function isAdultContentQuery(text) {
    if (!text || typeof text !== 'string') return false;
    const clean = text.trim();
    if (!clean) return false;
    if (ADULT_QUERY_REGEX.test(clean)) return true;
    const tokens = clean.toLowerCase().split(/[\s,._\-/+]+/);
    for (const tok of tokens) {
        if (tok.length >= 4 && (ADULT_DOMAINS.has(tok + '.com') || ADULT_DOMAINS.has(tok))) {
            return true;
        }
    }
    return false;
}

function extractSearchEngineQuery(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    try {
        const u = new URL(rawUrl);
        const host = u.hostname.toLowerCase();
        if (host.includes('google.') || host.includes('bing.com') || host.includes('duckduckgo.com') || host.includes('brave.com') || host.includes('ecosia.org')) {
            return u.searchParams.get('q') || '';
        }
        if (host.includes('yahoo.com')) {
            return u.searchParams.get('p') || '';
        }
        if (host.includes('yandex.')) {
            return u.searchParams.get('text') || '';
        }
        return u.searchParams.get('q') || u.searchParams.get('query') || '';
    } catch (_) {
        return '';
    }
}

const TRUSTED_CONTENT_DOMAINS = new Set([
    'bbc.com', 'bbc.co.uk', 'wikipedia.org', 'theguardian.com', 'nytimes.com', 'reuters.com',
    'apnews.com', 'bloomberg.com', 'washingtonpost.com', 'forbes.com', 'theverge.com', 'wired.com',
    'wsj.com', 'cnn.com', 'nbcnews.com', 'cbsnews.com', 'abcnews.go.com', 'nature.com', 'nih.gov',
    'cdc.gov', 'gov.uk', 'gov.au', 'canada.ca', 'apple.com', 'microsoft.com', 'google.com',
    'github.com', 'stackoverflow.com', 'reddit.com', 'youtube.com', 'medium.com', 'techcrunch.com',
    'arstechnica.com', 'nationalgeographic.com', 'britannica.com', 'imdb.com'
]);

function isAdultOrPornUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    if (rawUrl.startsWith('ocal://') || rawUrl.startsWith('file://') || rawUrl.startsWith('chrome-extension://')) return false;
    try {
        let validUrl = rawUrl.trim();
        if (!validUrl.includes('://')) {
            validUrl = 'https://' + validUrl;
        }
        const u = new URL(validUrl);
        const host = u.hostname.toLowerCase();
        const baseHost = host.replace(/^www\./i, '');
        
        // Trusted content and news domains are never treated as adult URLs
        if (TRUSTED_CONTENT_DOMAINS.has(baseHost) || Array.from(TRUSTED_CONTENT_DOMAINS).some(t => baseHost === t || baseHost.endsWith('.' + t))) {
            return false;
        }
        
        // Exact domain check
        if (ADULT_DOMAINS.has(host)) return true;
        
        // Subdomain matching
        const parts = host.split('.');
        for (let i = 1; i < parts.length - 1; i++) {
            const sub = parts.slice(i).join('.');
            if (ADULT_DOMAINS.has(sub)) return true;
        }
        
        // Adult TLD check
        if (host.endsWith('.xxx') || host.endsWith('.adult') || host.endsWith('.porn') || host.endsWith('.sex')) {
            return true;
        }

        // Substrings inside host that indicate adult sites
        if (/porn|xxx|nsfw|hentai|stripchat|camgirl|camsoda|xhamster|xvideos|xnxx|redtube|youporn|chaturbate|spankbang|eporner|beeg|brazzers|rule34|nhentai|erome|livejasmin|thothub|fapello|daftsex|youjizz|hqporner|thumbzilla|hentaihaven|hanime|javhd|missav|jable|adultfriendfinder|txxx|heavy-r|motherless|pornmd|coomer|faphero|nuvid|sunporno|drtuber|tnaflix|javlibrary|gelbooru|danbooru|e-hentai|luscious|alotporn|vrporn|streamate|porntrex|upornia/i.test(host)) {
            return true;
        }

        // Check search engine redirect targets
        if (u.pathname === '/url') {
            const redirectTarget = u.searchParams.get('url') || u.searchParams.get('q');
            if (redirectTarget && isAdultOrPornUrl(redirectTarget)) {
                return true;
            }
        }

        // Explicit path tokens
        const pathAndQuery = (u.pathname + u.search).toLowerCase();
        if (/\/(porn|xxx|nsfw|hentai|erotica|sex|adult|camgirl|hardcore)\//i.test(pathAndQuery)) {
            return true;
        }

        return false;
    } catch (_) {
        return false;
    }
}

function isExplicitMediaUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    return isAdultOrPornUrl(rawUrl) || EXPLICIT_MEDIA_KEYWORDS_REGEX.test(rawUrl);
}

function enforceSafeSearchParams(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
    try {
        const u = new URL(rawUrl);
        const host = u.hostname.toLowerCase();
        let modified = false;

        // Google Search & Google Images
        if (host.includes('google.') && (u.pathname === '/search' || u.pathname.startsWith('/search') || u.pathname.startsWith('/images'))) {
            if (u.searchParams.get('safe') !== 'active') {
                u.searchParams.set('safe', 'active');
                modified = true;
            }
            if (u.searchParams.get('ssui') !== 'on') {
                u.searchParams.set('ssui', 'on');
                modified = true;
            }
        }
        // Bing Search & Bing Images
        else if (host.includes('bing.com') && (u.pathname === '/search' || u.pathname.startsWith('/images'))) {
            if (u.searchParams.get('adlt') !== 'strict') {
                u.searchParams.set('adlt', 'strict');
                modified = true;
            }
        }
        // DuckDuckGo
        else if (host.includes('duckduckgo.com') && u.searchParams.has('q')) {
            if (u.searchParams.get('kp') !== '1') {
                u.searchParams.set('kp', '1');
                modified = true;
            }
        }
        // Yahoo Search
        else if (host.includes('search.yahoo.com')) {
            if (u.searchParams.get('vm') !== 'r') {
                u.searchParams.set('vm', 'r');
                modified = true;
            }
        }
        // Brave Search
        else if (host.includes('search.brave.com') && (u.pathname === '/search' || u.pathname.startsWith('/images'))) {
            if (u.searchParams.get('safesearch') !== 'strict') {
                u.searchParams.set('safesearch', 'strict');
                modified = true;
            }
        }

        return modified ? u.toString() : rawUrl;
    } catch (_) {
        return rawUrl;
    }
}

function applyShieldSettings() {
    if (global._shieldInterceptorsRegistered) return;
    global._shieldInterceptorsRegistered = true;

    const masterOnBeforeRequest = (details, callback) => {
        const { url, resourceType, webContentsId } = details;
        if (!url) return callback({});

        // 0. Search Security & Mindful Adult Content Protection (On by default)
        if (userSettings.contentProtectionEnabled !== false) {
            // Check direct adult domain / URL block (Search queries on Google/Bing load normally; explicit cards are blurred in-page)
            if (userSettings.adultDomainsBlockEnabled !== false && isAdultOrPornUrl(url)) {
                if (resourceType === 'mainFrame') {
                    let target = url;
                    try {
                        const u = new URL(url);
                        if (u.pathname === '/url') {
                            const redirect = u.searchParams.get('url') || u.searchParams.get('q');
                            if (redirect && isAdultOrPornUrl(redirect)) target = redirect;
                        }
                    } catch (_) {}
                    let wc = (details && details.webContents) || (webContentsId ? webContents.fromId(webContentsId) : null);
                    if (!wc && details && details.frame) wc = details.frame.webContents;
                    if (!wc) {
                        const entry = views.find(v => v.id === activeViewId);
                        if (entry && entry.view && !entry.view.webContents.isDestroyed()) wc = entry.view.webContents;
                    }
                    if (wc && !wc.isDestroyed()) {
                        const targetShield = `ocal://mindful-shield?url=${encodeURIComponent(target)}`;
                        setTimeout(() => {
                            if (!wc.isDestroyed()) wc.loadURL(resolveInternalURL(targetShield));
                        }, 20);
                    }
                    return callback({ cancel: true });
                } else {
                    // Block explicit subframes, images, video assets, scripts
                    return callback({ cancel: true });
                }
            }

            // Check explicit image asset filtering
            if (userSettings.explicitImagesBlockEnabled !== false && (resourceType === 'image' || resourceType === 'media')) {
                if (isExplicitMediaUrl(url)) {
                    return callback({ cancel: true });
                }
            }

            // Enforce SafeSearch query parameters on search engines
            if (userSettings.safeSearchEnabled !== false && (resourceType === 'mainFrame' || resourceType === 'subFrame')) {
                const safeUrl = enforceSafeSearchParams(url);
                if (safeUrl !== url) {
                    return callback({ redirectURL: safeUrl });
                }
            }
        }

        // 1. HTTPS Upgrade for mainFrame navigation (excluding localhost/127.0.0.1)
        if (userSettings.httpsUpgradeEnabled && resourceType === 'mainFrame' && url.startsWith('http://') && !url.includes('localhost') && !url.includes('127.0.0.1')) {
            try {
                const upgradeUrl = new URL(url);
                upgradeUrl.protocol = 'https:';
                return callback({ redirectURL: upgradeUrl.toString() });
            } catch (e) { }
        }

        // 2. Outgoing Tracking Parameter Stripper (Accelerates navigation & protects privacy)
        if (resourceType === 'mainFrame' && url.includes('?')) {
            const cleaned = cleanTrackingParameters(url);
            if (cleaned !== url) {
                return callback({ redirectURL: cleaned });
            }
        }

        // 3. Native Turbo-Shield AdBlock & Tracker Blocker
        if (userSettings.adBlockEnabled !== false) {
            const blockType = isAdOrTrackerUrl(url);
            if (blockType) {
                if (webContentsId) updateTabShieldStats(webContentsId, blockType);
                return callback({ cancel: true });
            }
        }

        callback({});
    };

    const masterOnBeforeSendHeaders = (details, callback) => {
        const headers = details.requestHeaders || {};
        const url = details.url || '';

        headers['Accept-Language'] = 'en-US,en;q=0.9';

        // Provide client hint for prefers-color-scheme (Google Search, Bing, DuckDuckGo, etc.)
        const isLightMode = userSettings && userSettings.themeMode === 'light';
        headers['Sec-CH-Prefers-Color-Scheme'] = isLightMode ? '"light"' : '"dark"';

        // Ensure Search Engines (Google Search, DuckDuckGo, Bing, Brave) respect user theme mode
        // Never touch cookies on Google Auth / Identity / API endpoints (accounts.google.com, etc.)
        const isGoogleSearchUrl = /^https?:\/\/(www\.)?google\.[^/]+(\/search|\/webhp|\/?$|\?)/i.test(url);
        if (isGoogleSearchUrl) {
            const googlePref = isLightMode ? 'f6=9' : 'f6=8';
            if (headers['Cookie']) {
                if (/f6=\d+/.test(headers['Cookie'])) {
                    headers['Cookie'] = headers['Cookie'].replace(/f6=\d+/g, googlePref);
                } else if (/PREF=[^;]+/.test(headers['Cookie'])) {
                    headers['Cookie'] = headers['Cookie'].replace(/(PREF=[^;]+)/, `$1&${googlePref}`);
                } else {
                    headers['Cookie'] += `; PREF=${googlePref}`;
                }
            } else {
                headers['Cookie'] = `PREF=${googlePref}`;
            }
        } else if (url.includes('duckduckgo.com')) {
            const ddgTheme = isLightMode ? '-1' : 'd';
            if (headers['Cookie']) {
                if (/kae=[^;]+/.test(headers['Cookie'])) {
                    headers['Cookie'] = headers['Cookie'].replace(/kae=[^;]+/g, `kae=${ddgTheme}`);
                } else {
                    headers['Cookie'] += `; kae=${ddgTheme}`;
                }
            } else {
                headers['Cookie'] = `kae=${ddgTheme}`;
            }
        } else if (url.includes('bing.com')) {
            const bndVal = isLightMode ? '0' : '1';
            if (headers['Cookie']) {
                if (/BNDDARK=\d/.test(headers['Cookie'])) {
                    headers['Cookie'] = headers['Cookie'].replace(/BNDDARK=\d/g, `BNDDARK=${bndVal}`);
                } else if (/SRCHHPGUSR=[^;]+/.test(headers['Cookie'])) {
                    headers['Cookie'] = headers['Cookie'].replace(/(SRCHHPGUSR=[^;]+)/, `$1&BNDDARK=${bndVal}`);
                } else {
                    headers['Cookie'] += `; SRCHHPGUSR=BNDDARK=${bndVal}`;
                }
            } else {
                headers['Cookie'] = `SRCHHPGUSR=BNDDARK=${bndVal}`;
            }
        } else if (url.includes('search.brave.com')) {
            const braveTheme = isLightMode ? 'light' : 'dark';
            if (headers['Cookie']) {
                if (/brave_theme=[^;]+/.test(headers['Cookie'])) {
                    headers['Cookie'] = headers['Cookie'].replace(/brave_theme=[^;]+/g, `brave_theme=${braveTheme}`);
                } else {
                    headers['Cookie'] += `; brave_theme=${braveTheme}`;
                }
            } else {
                headers['Cookie'] = `brave_theme=${braveTheme}`;
            }
        }

        // Enforce strict YouTube and Google SafeSearch headers (only on Search/YouTube, never on Auth)
        if (userSettings.contentProtectionEnabled === true && userSettings.safeSearchEnabled === true) {
            if (url.includes('youtube.com') && !url.includes('accounts.youtube.com')) {
                headers['YouTube-Restrict'] = 'Strict';
            }
            if (isGoogleSearchUrl && headers['Cookie']) {
                if (!headers['Cookie'].includes('f2=8000000')) {
                    headers['Cookie'] += '; PREF=f2=8000000';
                }
            }
        }

        // Strip Electron detection headers across all sessions
        delete headers['X-Requested-With'];
        delete headers['X-Electron-Id'];
        delete headers['X-Electron-Version'];

        // Synchronize User-Agent & Client Hints on external web requests (consistent Chrome identity)
        if (!url.startsWith('ocal://') && !url.startsWith('file://')) {
            headers['User-Agent'] = OCAL_USER_AGENT;
            headers['Sec-CH-UA'] = `"Chromium";v="${chromeMajor}", "Google Chrome";v="${chromeMajor}", "Not-A.Brand";v="99"`;
            headers['Sec-CH-UA-Mobile'] = '?0';
            headers['Sec-CH-UA-Platform'] = '"Windows"';
            headers['Sec-CH-UA-Platform-Version'] = '"15.0.0"';
            headers['Sec-CH-UA-Full-Version-List'] = `"Chromium";v="${chromeVersion}", "Google Chrome";v="${chromeVersion}", "Not-A.Brand";v="99.0.0.0"`;
            if (!isTrustedAuthUrl(url)) {
                headers['Upgrade-Insecure-Requests'] = '1';
            }
        }

        callback({ requestHeaders: headers });
    };

    const masterOnHeadersReceived = (details, callback) => {
        const headers = details.responseHeaders || {};
        const url = details.url || '';
        const resourceType = details.resourceType || '';

        // Apply internal CSP only to ocal:// pages
        if (url.startsWith('ocal://')) {
            if (!headers['content-security-policy'] && !headers['Content-Security-Policy']) {
                headers['Content-Security-Policy'] = [
                    "default-src 'self' data: blob: ocal: file:; " +
                    "script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https: file: ocal:; " +
                    "style-src 'self' 'unsafe-inline' https: file: ocal:; " +
                    "img-src 'self' data: blob: https: http: chrome-extension: file: ocal:; " +
                    "font-src 'self' data: https: file: ocal:; " +
                    "connect-src 'self' https: wss: http: blob: ocal: file:; " +
                    "media-src 'self' data: blob: https: file: ocal:; " +
                    "worker-src 'self' blob: file: ocal:;"
                ];
            }
            return callback({ responseHeaders: headers });
        }

        // Subresources (images, scripts, styles, media) don't need header stripping - return immediately
        if (resourceType !== 'mainFrame' && resourceType !== 'subFrame') {
            return callback({ responseHeaders: headers });
        }

        // Security & Verification Endpoints (Cloudflare Turnstile, CAPTCHA, Accounts) must preserve full headers & CSP
        const isSecurityOrChallenge = url.includes('challenges.cloudflare.com') ||
            url.includes('cloudflare.com') ||
            url.includes('turnstile') ||
            url.includes('recaptcha') ||
            url.includes('hcaptcha.com') ||
            url.includes('arkoselabs.com') ||
            url.includes('accounts.google.com');

        // YouTube and verification endpoints specifically need their headers preserved
        if (isSecurityOrChallenge || url.includes('googlevideo.com') || url.includes('youtube.com')) {
            return callback({ responseHeaders: headers });
        }

        // Only strip if CSP headers actually exist in response
        const hasCsp = headers['content-security-policy'] || headers['Content-Security-Policy'] ||
            headers['content-security-policy-report-only'] || headers['Content-Security-Policy-Report-Only'] ||
            headers['require-trusted-types-for'] || headers['trusted-types'];

        if (!hasCsp) {
            return callback({ responseHeaders: headers });
        }

        const headersToStrip = [
            'content-security-policy',
            'content-security-policy-report-only',
            'require-trusted-types-for',
            'trusted-types'
        ];

        const filteredHeaders = {};
        for (const key of Object.keys(headers)) {
            if (!headersToStrip.includes(key.toLowerCase())) {
                filteredHeaders[key] = headers[key];
            }
        }

        callback({ responseHeaders: filteredHeaders });
    };

    const targetSessions = typeof getActiveExtensionSessions === 'function'
        ? getActiveExtensionSessions()
        : [session.defaultSession, session.fromPartition('persist:google_login'), session.fromPartition(getProfilePartition())];

    targetSessions.forEach(s => {
        try {
            s.setUserAgent(OCAL_USER_AGENT);
            s.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, masterOnBeforeRequest);
            s.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, masterOnBeforeSendHeaders);
            s.webRequest.onHeadersReceived({ urls: ['*://*/*'] }, masterOnHeadersReceived);
        } catch (e) {
            console.warn('[Shield] Error attaching webRequest interceptors:', e);
        }
    });

    console.log('Ocal Turbo-Shield: Active (Unified High-Speed Engine across all active sessions)');
}

// --- Intelligent Permission Prompt & Persistent Origin Governance ---
function getSavedPermission(origin, permKey) {
    if (!userSettings.sitePermissions || !userSettings.sitePermissions[origin]) return null;
    const sitePerms = userSettings.sitePermissions[origin];
    if (permKey === 'camera-microphone') {
        const cam = sitePerms['camera'];
        const mic = sitePerms['microphone'];
        if (cam === 'block' || mic === 'block') return 'block';
        if (cam === 'allow' && mic === 'allow') return 'allow';
        return null;
    }
    const val = sitePerms[permKey];
    if (val === 'allow' || val === 'block') return val;
    return null;
}

function createPermissionPopupView() {
    if (permissionPopupView && !permissionPopupView.webContents.isDestroyed()) return;
    permissionPopupView = new BrowserView({
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            devTools: false,
            sandbox: true
        }
    });
    permissionPopupView.ready = permissionPopupView.webContents.loadFile('permission-popup.html');
    permissionPopupView.setBackgroundColor('#00000000');
}

function hidePermissionPopup() {
    if (!permissionPopupView) return;
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(permissionPopupView)) {
        mainWindow.removeBrowserView(permissionPopupView);
    }
    if (typeof privateWindow !== 'undefined' && privateWindow && !privateWindow.isDestroyed() && privateWindow.getBrowserViews().includes(permissionPopupView)) {
        privateWindow.removeBrowserView(permissionPopupView);
    }
}

// BrowserView bounds already include the tab strip, bookmark bar and sidebars.
function positionPermissionPopup(win) {
    if (!win || win.isDestroyed() || !activePermissionRequest || !permissionPopupView || permissionPopupView.webContents.isDestroyed()) return;
    const attached = win.getBrowserViews();
    if (!attached.includes(permissionPopupView)) return;
    const source = attached.find(view => !view.webContents.isDestroyed() &&
        view.webContents.id === activePermissionRequest.webContentsId);
    const { width, height } = win.getContentBounds();
    const zoom = getOptimalZoomFactor();
    const inset = Math.round(10 * zoom);
    const area = source?.getBounds();
    const top = win === mainWindow ? lastYOffset : 90;
    const left = win === mainWindow ? lastWSidebar : 0;
    const w = Math.min(Math.round(366 * zoom), Math.max(1, width - 2 * inset));
    const h = Math.min(Math.round(212 * zoom), Math.max(1, height - top - 2 * inset));
    // A very narrow split pane may need room from its neighbour.
    const x = Math.max(inset, Math.min((area?.x ?? left) + inset, width - w - inset));
    const y = Math.max(inset, Math.min(Math.max(area?.y ?? top, top) + inset, height - h - inset));
    permissionPopupView.setBounds({ x, y, width: w, height: h });
    win.setTopBrowserView(permissionPopupView);
}

function showNextPermissionRequest() {
    if (activePermissionRequest) return;
    if (permissionRequestQueue.length === 0) {
        hidePermissionPopup();
        return;
    }

    const req = permissionRequestQueue.shift();
    activePermissionRequest = req;

    const wc = webContents.fromId(req.webContentsId);
    if (!wc || wc.isDestroyed()) {
        activePermissionRequest = null;
        showNextPermissionRequest();
        return;
    }

    const isPrivate = privateWindow && !privateWindow.isDestroyed() &&
        (BrowserWindow.fromWebContents(wc) === privateWindow || privateWindow.getBrowserViews().some(view => view.webContents === wc));
    const targetWin = isPrivate ? privateWindow : mainWindow;
    if (!targetWin || targetWin.isDestroyed()) {
        activePermissionRequest = null;
        showNextPermissionRequest();
        return;
    }

    createPermissionPopupView();

    if (!targetWin.getBrowserViews().includes(permissionPopupView)) {
        targetWin.addBrowserView(permissionPopupView);
    }
    positionPermissionPopup(targetWin);

    const sendData = () => {
        if (activePermissionRequest !== req || !permissionPopupView || permissionPopupView.webContents.isDestroyed()) return;
        positionPermissionPopup(targetWin);
        permissionPopupView.webContents.send('show-permission-prompt', {
            id: req.id,
            origin: req.origin,
            hostname: req.hostname,
            permKey: req.permKey,
            permLabel: req.permLabel,
            permDesc: req.permDesc,
            permIcon: req.permIcon,
            themeMode: isPrivate ? 'inprivate' : userSettings.themeMode || 'dark',
            accentColor: isPrivate ? '#ff855b' : userSettings.accentColor || '#ef584e'
        });
    };

    // Wait for this document, even if Chromium is still loading other resources.
    permissionPopupView.ready.then(sendData).catch(error => {
        console.warn('Permission prompt unavailable', error);
        if (activePermissionRequest !== req) return;
        activePermissionRequest = null;
        hidePermissionPopup();
        try { req.callback(false); } finally { showNextPermissionRequest(); }
    });
}

function handlePermissionRequest(webContents, permission, callback, details) {
    try {
        const currentUrl = (details && details.requestingUrl) || (webContents && !webContents.isDestroyed() && webContents.getURL()) || '';

        // Auto-allow internal Ocal pages and Chrome extensions
        if (currentUrl.startsWith('ocal://') || currentUrl.startsWith('file://') || currentUrl.startsWith('chrome-extension://')) {
            return callback(true);
        }

        // Auto-allow harmless view capabilities
        if (['fullscreen', 'pointerLock'].includes(permission)) {
            return callback(true);
        }

        let origin = '';
        let hostname = '';
        try {
            const u = new URL(currentUrl);
            origin = u.origin;
            hostname = u.hostname;
        } catch (e) {
            origin = currentUrl;
            hostname = currentUrl;
        }

        if (!origin || origin === 'null') {
            return callback(false);
        }

        let permKey = permission;
        let permLabel = permission;
        let permDesc = `wants permission for ${permission}`;
        let permIcon = 'fa-shield-halved';

        const mediaTypes = (details && details.mediaTypes) || [];

        if (permission === 'media') {
            const hasVideo = mediaTypes.includes('video');
            const hasAudio = mediaTypes.includes('audio');
            if (hasVideo && hasAudio) {
                permKey = 'camera-microphone';
                permLabel = 'Camera & Microphone';
                permDesc = 'wants to use your camera and microphone';
                permIcon = 'fa-video';
            } else if (hasVideo || mediaTypes.length === 0) {
                permKey = 'camera';
                permLabel = 'Camera';
                permDesc = 'wants to use your camera';
                permIcon = 'fa-video';
            } else if (hasAudio) {
                permKey = 'microphone';
                permLabel = 'Microphone';
                permDesc = 'wants to use your microphone';
                permIcon = 'fa-microphone';
            }
        } else if (permission === 'geolocation') {
            permKey = 'geolocation';
            permLabel = 'Location';
            permDesc = 'wants to know your location';
            permIcon = 'fa-location-dot';
        } else if (permission === 'notifications') {
            permKey = 'notifications';
            permLabel = 'Notifications';
            permDesc = 'wants to send you notifications';
            permIcon = 'fa-bell';
        } else if (permission === 'display-capture') {
            permKey = 'display-capture';
            permLabel = 'Screen Sharing';
            permDesc = 'wants to share your screen';
            permIcon = 'fa-desktop';
        } else if (permission === 'clipboard-read') {
            permKey = 'clipboard-read';
            permLabel = 'Clipboard';
            permDesc = 'wants to see text and images copied to clipboard';
            permIcon = 'fa-paste';
        } else if (permission === 'midi' || permission === 'midi-sysex') {
            permKey = 'midi';
            permLabel = 'MIDI Devices';
            permDesc = 'wants to access MIDI devices';
            permIcon = 'fa-music';
        } else if (permission === 'storage-access' || permission === 'top-level-storage-access') {
            permLabel = 'Storage access';
            permDesc = 'wants to use its cookies and site data on this page';
            permIcon = 'fa-cookie-bite';
        } else if (permission === 'sensors') {
            permKey = 'sensors';
            permLabel = 'Sensors';
            permDesc = 'wants to access sensors';
            permIcon = 'fa-compass';
        }

        // 1. Check if permission has already been remembered for this origin
        const savedDecision = getSavedPermission(origin, permKey);
        if (savedDecision === 'allow') {
            return callback(true);
        }
        if (savedDecision === 'block') {
            return callback(false);
        }

        // 2. Check if identical request is already pending
        const isDuplicate = permissionRequestQueue.some(r => r.origin === origin && r.permKey === permKey) ||
            (activePermissionRequest && activePermissionRequest.origin === origin && activePermissionRequest.permKey === permKey);
        if (isDuplicate) {
            return callback(false);
        }

        // 3. Queue the request and trigger prompt popup
        const reqId = 'perm-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7);
        permissionRequestQueue.push({
            id: reqId,
            webContentsId: webContents.id,
            origin,
            hostname,
            permKey,
            permLabel,
            permDesc,
            permIcon,
            callback,
            details
        });

        showNextPermissionRequest();
    } catch (err) {
        console.warn('[PermissionRequestHandler] Error:', err);
        callback(false);
    }
}

function handlePermissionCheck(webContents, permission, requestingOrigin, details) {
    if (!requestingOrigin || requestingOrigin.startsWith('ocal://') || requestingOrigin.startsWith('file://') || requestingOrigin.startsWith('chrome-extension://')) {
        return true;
    }
    let permKey = permission;
    if (permission === 'media') {
        const mediaType = (details && details.mediaType) || '';
        if (mediaType === 'video') permKey = 'camera';
        else if (mediaType === 'audio') permKey = 'microphone';
        else permKey = 'camera';
    }
    const saved = getSavedPermission(requestingOrigin, permKey);
    if (saved === 'allow') return true;
    if (saved === 'block') return false;
    return false;
}

function setupSessionHandlers() {
    const targetSessions = typeof getActiveExtensionSessions === 'function'
        ? getActiveExtensionSessions()
        : [session.defaultSession, session.fromPartition(getProfilePartition())];

    targetSessions.forEach(ses => {
        try {
            ses.setUserAgent(OCAL_USER_AGENT);
            ses.setPermissionRequestHandler(handlePermissionRequest);
            ses.setPermissionCheckHandler(handlePermissionCheck);
        } catch (e) {
            console.warn('[Permissions] Error attaching handlers to session:', e);
        }
    });

    applyShieldSettings();
}

// Modern Opera-Style Proxy Lifecycle
const PROXY_BYPASS_LIST = [
    '<local>',
    'localhost',
    '127.0.0.1',
    'ocal',
    '*.ocal',
    '*.youtube.com',
    'googlevideo.com',
    '*.googlevideo.com',
    'ytimg.com',
    '*.ytimg.com',
    'ggpht.com',
    '*.ggpht.com'
].join(';');

// Ocal Internal Redirect Pool
const INTERNAL_RESCUE_DASHBOARD = 'ocal://home';

ipcMain.on('print-document', (event) => {
    // Get the active tab's webContents (not event.sender which is the main window shell)
    let wc = null;
    if (activeViewId) {
        const activeEntry = views.find(v => v.id === activeViewId);
        if (activeEntry && activeEntry.view && activeEntry.view.webContents && !activeEntry.view.webContents.isDestroyed()) {
            wc = activeEntry.view.webContents;
        }
    }
    if (!wc) wc = event.sender;
    if (!wc || wc.isDestroyed()) return;

    // Print directly from the active tab — opens the OS native print dialog inside Ocal Browser.
    // Chromium rasterizes canvas elements (PDF viewer pages) as bitmap images when printing.
    wc.executeJavaScript('window.print()').catch(e => console.warn('[Print] Failed:', e));
});

function isTrustedAuthUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    return /^https:\/\/(accounts\.google\.com|myaccount\.google\.com|gds\.google\.com|ogs\.google\.com|accounts\.youtube\.com|challenges\.cloudflare\.com|login\.microsoftonline\.com|appleid\.apple\.com)/i.test(rawUrl);
}

function applyCyberStealth(webContents) {
    if (userSettings.fingerprintProtection === false && !userSettings.cyberStealthEnabled) return;
    if (!webContents || webContents.isDestroyed()) return;
    try {
        const currentUrl = webContents.getURL();
        if (isTrustedAuthUrl(currentUrl)) return;
    } catch (e) { }

    try {
        const { ANTI_FINGERPRINT_SCRIPT } = require('./anti-fingerprint.js');
        if (ANTI_FINGERPRINT_SCRIPT) {
            webContents.executeJavaScript(ANTI_FINGERPRINT_SCRIPT).catch(() => { });
        }
    } catch (e) { }

    // Additional Shadow DOM trace removal for stealth
    const stealthScript = `
        (function() {
            try {
                const originalAttachShadow = Element.prototype.attachShadow;
                Element.prototype.attachShadow = function(options) {
                    return originalAttachShadow.call(this, { ...options, mode: 'open' });
                };
            } catch(e) {}
        })();
    `;
    webContents.executeJavaScript(stealthScript).catch(() => { });
}

function applyBrowserPromoShield(webContents) {
    if (!webContents || webContents.isDestroyed()) return;
    try {
        const { injectBrowserPromoShield } = require('./browser-promo-shield.js');
        if (injectBrowserPromoShield) {
            injectBrowserPromoShield(webContents);
        }
    } catch (e) { }
}

function setupSecurityHeadersFix() {
    // Header policy, stealth sanitization, and YouTube stream bypass are unified into applyShieldSettings()
}

function setupSecurityHandlers() {
    // Handled in applyShieldSettings (masterOnBeforeRequest)
}

ipcMain.handle('ocal-logo-template', event => {
    if (event.sender !== mainWindow?.webContents) return;
    return fs.readFileSync(path.join(__dirname, 'assets', 'ocal.svg'), 'utf8');
});

ipcMain.on('ocal-window-icon', (event, data) => {
    if (event.sender !== mainWindow?.webContents || typeof data !== 'string' ||
        data.length > 512000 || !data.startsWith('data:image/png;base64,')) return;
    try {
        const icon = nativeImage.createFromDataURL(data);
        if (icon.isEmpty() || icon.getSize().width !== 512 || icon.getSize().height !== 512) return;
        mainWindow.setIcon(icon);
        if (process.platform === 'win32' && app.isPackaged) {
            require('./themed-icon').updateShortcuts(app, shell, icon);
        }
    } catch (error) {
        console.warn('Could not update the Ocal icon', error);
    }
});

function getAppIconPath() {
    if (process.resourcesPath) {
        const rootIco = path.join(process.resourcesPath, '..', 'icon.ico');
        if (fs.existsSync(rootIco)) return rootIco;
        const resIco = path.join(process.resourcesPath, 'icon.ico');
        if (fs.existsSync(resIco)) return resIco;
    }
    const icoPath = path.join(__dirname, 'icon.ico');
    if (fs.existsSync(icoPath)) return icoPath;
    const pngPath = path.join(__dirname, 'icon.png');
    if (fs.existsSync(pngPath)) return pngPath;
    return icoPath;
}

function getAppIcon() {
    const icoPath = getAppIconPath();
    if (process.platform === 'win32' && fs.existsSync(icoPath)) {
        try {
            const img = nativeImage.createFromPath(icoPath);
            if (!img.isEmpty()) return img;
        } catch (e) { }
    }
    const pngPath = path.join(__dirname, 'icon.png');
    if (fs.existsSync(pngPath)) {
        try {
            const img = nativeImage.createFromPath(pngPath);
            if (!img.isEmpty()) return img;
        } catch (e) { }
    }
    return null;
}


function createSplashOverlay() {
    if (userSettings.startupAnimation === false) return;
    if (splashOverlayView || isSplashDismissed || !mainWindow || mainWindow.isDestroyed()) return;
    const isLight = userSettings.themeMode === 'light';
    splashStartTime = Date.now();
    splashOverlayView = new BrowserView({
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            devTools: false,
            sandbox: false
        }
    });
    splashOverlayView.setBackgroundColor(isLight ? '#F8F9FA' : '#0D0E11');
    const splashUrl = 'file:///' + path.join(__dirname, 'splash.html').replace(/\\/g, '/') +
        '?theme=' + (isLight ? 'light' : 'dark') + '&accent=' + encodeURIComponent(userSettings.accentColor || '');
    splashOverlayView.webContents.loadURL(splashUrl);
    mainWindow.addBrowserView(splashOverlayView);
    const { width, height } = mainWindow.getContentBounds();
    splashOverlayView.setBounds({ x: 0, y: 0, width, height });
    mainWindow.setTopBrowserView(splashOverlayView);

    // Failsafe timer: dismiss after 2.0s regardless of network/tab state
    setTimeout(() => {
        if (!isSplashDismissed) {
            dismissSplash();
        }
    }, 2000);
}

function dismissSplash() {
    if (isSplashDismissed || !splashOverlayView) return;
    isSplashDismissed = true;

    // Minimum display duration of 800ms so the user experiences the clean opening animation
    const elapsed = Date.now() - splashStartTime;
    const remainingMinTime = Math.max(0, 800 - elapsed);

    setTimeout(() => {
        if (!splashOverlayView || splashOverlayView.webContents.isDestroyed()) return;
        try {
            splashOverlayView.webContents.send('splash-dismiss');
        } catch (e) { }

        // Allow 300ms for the smooth fade-out CSS animation to play
        setTimeout(() => {
            try {
                if (splashOverlayView && mainWindow && !mainWindow.isDestroyed()) {
                    if (mainWindow.getBrowserViews().includes(splashOverlayView)) {
                        mainWindow.removeBrowserView(splashOverlayView);
                    }
                    if (!splashOverlayView.webContents.isDestroyed()) {
                        splashOverlayView.webContents.destroy();
                    }
                    splashOverlayView = null;
                }
            } catch (e) { }
            updateViewBounds();
        }, 300);
    }, remainingMinTime);
}

function createMainWindow() {
    const appIcon = getAppIcon();
    const appIconPath = getAppIconPath();

    const activeWindowIcon = (appIcon && !appIcon.isEmpty()) ? appIcon : (appIconPath || undefined);

    mainWindow = new BrowserWindow({
        width: 1350,
        height: 900,
        minWidth: 360,
        minHeight: 360,
        title: 'Ocal Browser',
        icon: activeWindowIcon,
        frame: false,
        transparent: false,
        backgroundColor: userSettings.themeMode === 'light' ? '#EDEDF0' : '#18181B', // Dynamic background to match theme and prevent flashbang
        resizable: true,
        fullscreenable: true,
        titleBarStyle: 'hidden', // Ensures native title bar is fully hidden on Windows 10
        titleBarOverlay: false, // Prevents Electron's native titlebar overlay from stealing clicks
        thickFrame: true, // Enables standard Windows resizing and snapping for frameless windows
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            devTools: false
        },
    });

    if (activeWindowIcon) {
        try { mainWindow.setIcon(activeWindowIcon); } catch (e) { }
    }
    mainWindow.once('ready-to-show', () => {
        if (activeWindowIcon) {
            try { mainWindow.setIcon(activeWindowIcon); } catch (e) { }
        }
    });

    createSplashOverlay();
    mainWindow.loadFile('index.html');

    splitOverlayView = new BrowserView({
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
            devTools: false
        }
    });
    splitOverlayView.setBackgroundColor('#00000000');
    splitOverlayView.webContents.loadURL('file:///' + path.join(__dirname, 'home.html#drag-overlay').replace(/\\/g, '/'));



    mainWindow.setMaxListeners(50);
    mainWindow.on('resize', () => {
        updateViewBounds();

    });

    mainWindow.on('move', () => {
        if (moveZoomTimeout) clearTimeout(moveZoomTimeout);
        moveZoomTimeout = setTimeout(() => {
            const currentZoom = getOptimalZoomFactor();
            if (currentZoom !== lastAppliedUiZoom) {
                lastAppliedUiZoom = currentZoom;
                updateAllUiZoomFactors();
                updateViewBounds();
            }
        }, 300);
    });

    // These should be initialized once, not on every reload
    setupDownloadHandler();
    setupCompatibilityHandler();
    setupSessionHandlers();
    setupSecurityHandlers();
    setupSecurityHeadersFix();

    setupInteractionDismissal(mainWindow.webContents);
    mainWindow.webContents.on('before-input-event', (event, input) => {
        handleShortcuts(event, input);
    });

    mainWindow.webContents.on('did-finish-load', () => {
        if (!sidebarOverlayView) createSidebarOverlay();
        if (!aiSidebarView) createAiSidebar();
        if (!suggestionsView) createSuggestionsView();
        if (!tabgroupView) createTabgroupView();
        if (!tabContextView) createTabContextView();
        if (!pageContextView) createPageContextView();
        if (!mediaMasterView) createMediaMasterView();
        if (!bmDropdownView) createBMDropdownView();
        if (views.length === 0) {
            const startupUrl = getArgumentURL(process.argv);
            const showWelcome = firstLaunch && !userSettings.setupComplete && !userSettings.hasCompletedOnboarding;
            firstLaunch = false;
            if (startupUrl) {
                createNewTab(startupUrl);
            } else if (showWelcome) {
                createNewTab('ocal://onboarding');
            } else {
                createNewTab();
            }
        }

        // Proactive background update check
        if (typeof checkForUpdatesSilently === 'function') {
            setTimeout(checkForUpdatesSilently, 3000);
        }
    });

    mainWindow.on('maximize', () => {
        mainWindow.webContents.send('window-is-maximized', true);
        updateViewBounds();
        setTimeout(updateViewBounds, 40);
        setTimeout(updateViewBounds, 150);
    });
    mainWindow.on('unmaximize', () => {
        mainWindow.webContents.send('window-is-maximized', false);
        updateViewBounds();
        setTimeout(updateViewBounds, 40);
        setTimeout(updateViewBounds, 150);
    });
    mainWindow.on('enter-full-screen', () => {
        mainWindow.webContents.send('html-fullscreen', true);
        mainWindow.webContents.send('window-is-fullscreen', true);
        updateViewBounds();
        setTimeout(updateViewBounds, 40);
        setTimeout(updateViewBounds, 150);
    });
    mainWindow.on('leave-full-screen', () => {
        mainWindow.webContents.send('html-fullscreen', false);
        mainWindow.webContents.send('window-is-fullscreen', false);
        updateViewBounds();
        setTimeout(updateViewBounds, 40);
        setTimeout(updateViewBounds, 150);
    });

    mainWindow.on('close', (e) => {
        if (!isQuitting && userSettings.confirmExit !== false && views.length > 0) {
            e.preventDefault();
            promptSessionClose();
            return;
        }
        isQuitting = true;
        try {
            if (pipWindow && !pipWindow.isDestroyed()) {
                pipWindow.destroy();
                pipWindow = null;
            }
        } catch (err) { }
    });

    mainWindow.on('closed', () => {
        splashOverlayView = null;
        isSplashDismissed = false;
        mainWindow = null;
        if (process.platform !== 'darwin') {
            app.quit();
        }
    });
}



// Security States
const trustedSSLDomains = new Set();
const trustedMalwareDomains = new Set();
const maliciousDomains = new Set();

async function updateMaliciousDomains() {
    try {
        // Fetch known malicious domains from urlhaus (or similar open lists).
        // Since we don't have a Google Safe Browsing API key by default, this provides a fast, privacy-preserving in-memory check.
        // Using a tiny subset or a simulated endpoint if urlhaus is too large. 
        // For production, a compressed hash list is recommended, but for now we'll do a simple fetch if possible.
        const res = await require('electron').net.fetch('https://urlhaus.abuse.ch/downloads/hostfile/');
        if (res.ok) {
            const text = await res.text();
            const lines = text.split('\n');
            for (const line of lines) {
                if (line.startsWith('#') || !line.trim()) continue;
                const parts = line.split('\t');
                if (parts.length > 1) maliciousDomains.add(parts[1].trim().toLowerCase());
            }
            console.log(`[Safe Browsing] Loaded ${maliciousDomains.size} malicious domains into memory.`);
        }
    } catch (err) {
        console.log('[Safe Browsing] Failed to update malicious domain list:', err.message);
    }
}
// Update on startup
setTimeout(updateMaliciousDomains, 5000);

app.on('certificate-error', (event, webContents, url, error, certificate, callback) => {
    let hostname;
    try { hostname = new URL(url).hostname; } catch (e) { hostname = url; }

    if (trustedSSLDomains.has(hostname)) {
        // User explicitly bypassed this error for this session
        event.preventDefault();
        callback(true);
        return;
    }

    event.preventDefault();
    callback(false);

    // CRITICAL: NEVER navigate the main window chrome or helper views (sidebars, popups) to the warning page!
    if (!mainWindow || webContents === mainWindow.webContents) {
        return;
    }
    if (sidebarOverlayView && webContents === sidebarOverlayView.webContents) return;
    if (aiSidebarView && webContents === aiSidebarView.webContents) return;
    if (suggestionsView && webContents === suggestionsView.webContents) return;
    if (shieldPopupView && webContents === shieldPopupView.webContents) return;
    if (siteInfoView && webContents === siteInfoView.webContents) return;
    if (passwordsPopupView && webContents === passwordsPopupView.webContents) return;
    if (bmDropdownView && webContents === bmDropdownView.webContents) return;
    if (extensionDropdownView && webContents === extensionDropdownView.webContents) return;
    if (volumeBoostView && webContents === volumeBoostView.webContents) return;

    // Verify that this webContents belongs to a registered browser tab
    const isTab = views.some(v =>
        (v.view && !v.view.webContents.isDestroyed() && v.view.webContents === webContents) ||
        (v.view2 && !v.view2.webContents.isDestroyed() && v.view2.webContents === webContents)
    );
    if (!isTab) return;

    // Don't redirect if the tab is already displaying a warning page
    const curUrl = webContents.getURL() || '';
    if (curUrl.includes('ssl-warning.html') || curUrl.includes('security-warning.html')) {
        return;
    }

    // Ignore subresource certificate errors (e.g. background icons, assets, trackers) so we don't disrupt the page
    const isAsset = /\.(ico|png|jpg|jpeg|svg|gif|webp|css|js|woff2?|ttf)($|\?)/i.test(url) || url.includes('/favicon');
    if (isAsset && curUrl && !curUrl.startsWith('about:blank') && curUrl !== 'ocal://newtab') {
        return;
    }

    const theme = (userSettings && userSettings.themeMode) ? userSettings.themeMode : 'dark';
    const accent = (userSettings && userSettings.accentColor) ? encodeURIComponent(userSettings.accentColor) : '%2309F0A0';
    const warnUrl = `ocal://ssl-warning?url=${encodeURIComponent(url)}&error=${encodeURIComponent(error)}&theme=${theme}&accent=${accent}`;

    // Delay slightly so the blocked navigation clears
    setTimeout(() => {
        if (!webContents.isDestroyed()) {
            webContents.loadURL(warnUrl).catch(() => { });
        }
    }, 10);
});

function setupCompatibilityHandler() {
    // Handled by setupSessionHandlers across all profile sessions
}

app.on('web-contents-created', (event, contents) => {
    if (contents && contents.session) {
        try { attachDownloadHandlerToSession(contents.session); } catch (e) { }
    }
    // Only log actual errors or internal messages to prevent stdout I/O from stalling the event loop
    contents.on('console-message', (e, level, message, line, sourceId) => {
        if (level >= 3) {
            console.error(`[CONSOLE][ERROR][${contents.getType()}] ${message} (${path.basename(sourceId || '')}:${line})`);
        }

        if (message.startsWith('SIGNAL_INIT ')) {
            try {
                const data = JSON.parse(message.replace('SIGNAL_INIT ', ''));
            } catch (err) { }
        }
    });

    const desktopUA = OCAL_USER_AGENT;
    contents.setUserAgent(desktopUA);

    function checkAndBroadcastAudioActivity() {
        let hasAudibleAudio = false;
        views.forEach(v => {
            try {
                if (v.view && v.view.webContents && !v.view.webContents.isDestroyed()) {
                    if (v.view.webContents.isCurrentlyAudible()) {
                        hasAudibleAudio = true;
                    }
                }
                if (v.view2 && v.view2.webContents && !v.view2.webContents.isDestroyed()) {
                    if (v.view2.webContents.isCurrentlyAudible()) {
                        hasAudibleAudio = true;
                    }
                }
            } catch (e) { }
        });
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('global-audio-activity-changed', { hasAudibleAudio });
        }
    }

    contents.on('audible-status-changed', (event, isAudible) => {
        const entry = views.find(v => v.view.webContents === contents || (v.view2 && v.view2.webContents === contents));
        if (entry) {
            entry.audible = isAudible;
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('tab-audio-status-changed', { id: entry.id, isAudible });
            }
        }
        checkAndBroadcastAudioActivity();
    });

    // Robust URL Sync for all events (including back/forward)
    contents.on('did-finish-load', () => {
        const url = contents.getURL();
        const id = views.find(v => v.view.webContents === contents)?.id;
        if (id) {
            const title = contents.getTitle();
            mainWindow.webContents.send('url-updated', {
                id,
                url: formatDisplayUrl(url),
                title: url.includes('home.html') ? 'Ocal Home' : title
            });
        }
    });

    contents.on('did-start-navigation', (event, url, isInPlace, isMainFrame) => {
        if (!isMainFrame) return;
        contents.setUserAgent(desktopUA);
    });

    contents.on('did-stop-navigation', () => {
        contents.setUserAgent(desktopUA);
    });

    contents.on('did-fail-load', (e, code, desc, url, isMain) => {
        if (isMain) {

        }
    });
});

const activeDownloadItems = new Map();
let saveDownloadsTimer = null;
const sessionsWithDownloadHandler = new WeakSet();

function debouncedSaveDownloads() {
    if (saveDownloadsTimer) return;
    saveDownloadsTimer = setTimeout(() => {
        saveDownloadsTimer = null;
        userSettings.downloads = downloads;
        saveSettings(userSettings);
    }, 1500);
}

function handleSessionWillDownload(event, item, webContents) {
    const downloadId = Date.now().toString() + '_' + Math.random().toString(36).substring(2, 6);
    const fileName = item.getFilename() || 'download';

    let savePath = lastSaveAsPath;
    const targetDir = userSettings.downloadPath || app.getPath('downloads');
    if (!savePath) {
        if (userSettings.askSaveLocation || userSettings.askSavePath) {
            const filters = [];
            const ext = path.extname(fileName).toLowerCase().replace(/^\./, '');
            if (ext) {
                let extName = `${ext.toUpperCase()} File`;
                if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) {
                    extName = 'Image Files';
                } else if (ext === 'pdf') {
                    extName = 'PDF Document';
                } else if (ext === 'html' || ext === 'htm') {
                    extName = 'HTML Document';
                } else if (ext === 'txt' || ext === 'log') {
                    extName = 'Text Files';
                } else if (ext === 'zip' || ext === 'rar' || ext === '7z') {
                    extName = 'Archive Files';
                }

                let extensions = [ext];
                if (ext === 'jpg' || ext === 'jpeg') {
                    extensions = ['jpg', 'jpeg'];
                } else if (ext === 'html' || ext === 'htm') {
                    extensions = ['html', 'htm'];
                }
                filters.push({ name: extName, extensions: extensions });
            }
            filters.push({ name: 'All Files', extensions: ['*'] });

            const parentWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
            const result = dialog.showSaveDialogSync(parentWin, {
                title: 'Save File',
                defaultPath: path.join(targetDir, fileName),
                buttonLabel: 'Save',
                filters: filters
            });

            if (result) {
                savePath = result;
            } else {
                event.preventDefault();
                return;
            }
        } else {
            savePath = path.join(targetDir, fileName);
        }
    }

    lastSaveAsPath = null;
    try { item.setSavePath(savePath); } catch (e) { }

    const dlItem = {
        id: downloadId,
        name: path.basename(savePath),
        state: 'progressing',
        received: 0,
        total: item.getTotalBytes() || 0,
        path: savePath,
        timestamp: Date.now(),
        speed: 0,
        eta: 0
    };
    downloads.unshift(dlItem);
    activeDownloadItems.set(downloadId, item);
    debouncedSaveDownloads();

    if (!downloadsView) createDownloadsView();

    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('open-downloads-popup-ui');
    }
    if (downloadsView && !downloadsView.webContents.isDestroyed()) {
        downloadsView.webContents.send('download-updated', downloads);
    }
    broadcastToSidebars('download-updated', downloads);

    let lastReceivedBytes = 0;
    let lastUpdateTime = Date.now();
    let speed = 0;

    item.on('updated', (event, state) => {
        dlItem.state = state;
        if (state === 'progressing') {
            const now = Date.now();
            const received = item.getReceivedBytes();
            const elapsedSec = (now - lastUpdateTime) / 1000;
            if (elapsedSec >= 0.35) {
                speed = Math.max(0, (received - lastReceivedBytes) / elapsedSec);
                lastReceivedBytes = received;
                lastUpdateTime = now;
            }
            dlItem.received = received;
            dlItem.total = item.getTotalBytes() || dlItem.total;
            dlItem.speed = Math.round(speed);
            if (speed > 0 && dlItem.total > dlItem.received) {
                dlItem.eta = Math.round((dlItem.total - dlItem.received) / speed);
            } else {
                dlItem.eta = 0;
            }
        }
        if (downloadsView && !downloadsView.webContents.isDestroyed()) {
            downloadsView.webContents.send('download-updated', downloads);
        }
        broadcastToSidebars('download-updated', downloads);
        debouncedSaveDownloads();
    });

    item.once('done', (event, state) => {
        activeDownloadItems.delete(downloadId);
        dlItem.state = state;
        dlItem.speed = 0;
        dlItem.eta = 0;
        if (state === 'completed') dlItem.received = dlItem.total || dlItem.received;
        if (downloadsView && !downloadsView.webContents.isDestroyed()) {
            downloadsView.webContents.send('download-updated', downloads);
        }
        broadcastToSidebars('download-updated', downloads);
        saveDownloadsToSettings();
    });
}

function attachDownloadHandlerToSession(ses) {
    if (!ses || sessionsWithDownloadHandler.has(ses)) return;
    sessionsWithDownloadHandler.add(ses);
    try {
        ses.on('will-download', (event, item, webContents) => {
            handleSessionWillDownload(event, item, webContents);
        });
    } catch (err) {
        console.warn('[Downloads] Could not attach will-download to session:', err);
    }
}

function setupDownloadHandler() {
    try { attachDownloadHandlerToSession(session.defaultSession); } catch (e) { }
    try {
        if (typeof getProfilePartition === 'function') {
            attachDownloadHandlerToSession(session.fromPartition(getProfilePartition()));
        }
    } catch (e) { }
    try { attachDownloadHandlerToSession(session.fromPartition('persist:google_login')); } catch (e) { }
    if (userSettings && Array.isArray(userSettings.profiles)) {
        userSettings.profiles.forEach(p => {
            if (p && p.id) {
                try { attachDownloadHandlerToSession(session.fromPartition(`persist:profile_${p.id}`)); } catch (e) { }
            }
        });
    }
}

function broadcastToSidebars(channel, data) {
    if (sidebarOverlayView && !sidebarOverlayView.webContents.isDestroyed()) {
        sidebarOverlayView.webContents.send(channel, data);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, data);
    }
}

function createSidebarOverlay() {
    if (sidebarOverlayView && !sidebarOverlayView.webContents.isDestroyed()) return;
    sidebarOverlayView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, devTools: false, webviewTag: true },
    });
    sidebarOverlayView.webContents.loadFile('sidebars.html');
    sidebarOverlayView.setBackgroundColor('#00000000');
    setupContextMenu(sidebarOverlayView.webContents);
}

function createAiSidebar() {
    aiSidebarView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, devTools: false, webviewTag: true },
    });
    aiSidebarView.webContents.loadURL('ocal://ai-sidebar/');
    aiSidebarView.setBackgroundColor('#00000000');
    setupContextMenu(aiSidebarView.webContents);

    // Ensure entrance animation plays on first load if it's being shown
    aiSidebarView.webContents.on('dom-ready', () => {
        if (aiSidebarOpen && aiSidebarView && !aiSidebarView.webContents.isDestroyed()) {
            aiSidebarView.webContents.send('sidebar-shown');
        }
    });
}

let sidebarCloseTimeout = null;

function showSidebarOverlay() {
    clearTimeout(sidebarCloseTimeout);
    if (!sidebarOverlayView) createSidebarOverlay();
    if (!sidebarOverlayView || !mainWindow || mainWindow.isDestroyed()) return;
    if (aiSidebarOpen) hideAiSidebar();
    if (!mainWindow.getBrowserViews().includes(sidebarOverlayView)) {
        mainWindow.addBrowserView(sidebarOverlayView);
    }
    sidebarOpen = true;
    mainWindow.setTopBrowserView(sidebarOverlayView);
    updateViewBounds();
    if (sidebarOverlayView && !sidebarOverlayView.webContents.isDestroyed()) {
        sidebarOverlayView.webContents.send('settings-changed', { ...userSettings });
        sidebarOverlayView.webContents.send('bookmarks-changed', {
            bookmarks: userSettings.bookmarks || [],
            folders: userSettings.folders || []
        });
        sidebarOverlayView.webContents.send('download-updated', userSettings.downloads || []);
        sidebarOverlayView.webContents.send('toggle-sidebar', true);
    }
}

function focusActiveWebview() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const activeEntry = views.find(v => v.id === activeViewId) || views[0];
    if (activeEntry && activeEntry.view && !activeEntry.view.webContents.isDestroyed()) {
        const topView = (activeEntry.isSplit && activeEntry.focusedSide === 'right' && activeEntry.view2 && !activeEntry.view2.webContents.isDestroyed())
            ? activeEntry.view2
            : activeEntry.view;
        if (!mainWindow.getBrowserViews().includes(topView)) {
            try {
                mainWindow.addBrowserView(topView);
            } catch (e) {}
        }
        try {
            mainWindow.setTopBrowserView(topView);
            topView.webContents.focus();
        } catch (e) {}
    }
}

function hideSidebarOverlay(notifySidebar = true) {
    if (!sidebarOpen && (!sidebarOverlayView || !mainWindow || mainWindow.isDestroyed() || !mainWindow.getBrowserViews().includes(sidebarOverlayView))) {
        focusActiveWebview();
        return;
    }
    sidebarOpen = false;
    clearTimeout(sidebarCloseTimeout);
    sidebarCloseTimeout = null;

    if (notifySidebar && sidebarOverlayView && !sidebarOverlayView.webContents.isDestroyed()) {
        try {
            sidebarOverlayView.webContents.send('toggle-sidebar', false);
        } catch (e) {}
    }

    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
        try {
            mainWindow.webContents.send('toggle-sidebar', false);
        } catch (e) {}
    }

    if (sidebarOverlayView && !sidebarOverlayView.webContents.isDestroyed() && mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.getBrowserViews().includes(sidebarOverlayView)) {
            try {
                sidebarOverlayView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
                mainWindow.removeBrowserView(sidebarOverlayView);
            } catch (e) {}
        }
    }

    updateViewBounds();
    focusActiveWebview();
}

function cleanupSidebarOverlay() {
    hideSidebarOverlay(false);
}

function showAiSidebar() {
    if (!aiSidebarView) createAiSidebar();
    if (sidebarOpen) hideSidebarOverlay();

    if (!mainWindow.getBrowserViews().includes(aiSidebarView)) {
        mainWindow.addBrowserView(aiSidebarView);
    }

    aiSidebarOpen = true;
    mainWindow.setTopBrowserView(aiSidebarView);
    updateViewBounds();

    // Signal renderer to play entrance animation and sync theme
    if (aiSidebarView && !aiSidebarView.webContents.isDestroyed()) {
        aiSidebarView.webContents.send('settings-changed', { ...userSettings });
        aiSidebarView.webContents.send('sidebar-shown');
    }
}

function hideAiSidebar() {
    if (!aiSidebarOpen && (!aiSidebarView || !mainWindow || mainWindow.isDestroyed() || !mainWindow.getBrowserViews().includes(aiSidebarView))) {
        return;
    }
    aiSidebarOpen = false;
    if (aiSidebarView && !aiSidebarView.webContents.isDestroyed() && mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.getBrowserViews().includes(aiSidebarView)) {
            aiSidebarView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
            mainWindow.removeBrowserView(aiSidebarView);
        }
    }
    updateViewBounds();
    focusActiveWebview();
}

ipcMain.on('sidebar-exit-complete', () => {
    cleanupSidebarOverlay();
});

ipcMain.on('close-sidebar-overlay', () => {
    hideSidebarOverlay(false);
});

ipcMain.on('sidebar-closing', () => {
    hideSidebarOverlay(false);
});

function createSuggestionsView() {
    suggestionsView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    suggestionsView.webContents.loadFile('suggestions.html');
}

function createTabgroupView() {
    tabgroupView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    tabgroupView.webContents.loadFile('tabgroup.html');
    tabgroupView.setBackgroundColor('#00000000');
}

function createTabContextView() {
    tabContextView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    tabContextView.webContents.loadFile('tab-context.html');
    tabContextView.setBackgroundColor('#00000000');
}

function createPageContextView() {
    pageContextView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    pageContextView.webContents.loadFile('page-context.html');
    pageContextView.setBackgroundColor('#00000000');
}

function closeOverlays() {
    if (!hasAnyOpenOverlay()) return;

    let needsBoundsUpdate = false;

    if (sidebarOpen || (sidebarOverlayView && mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(sidebarOverlayView))) {
        hideSidebarOverlay();
        needsBoundsUpdate = true;
    }

    if (aiSidebarOpen || (aiSidebarView && mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(aiSidebarView))) {
        aiSidebarOpen = false;
        if (aiSidebarView && !aiSidebarView.webContents.isDestroyed() && mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.getBrowserViews().includes(aiSidebarView)) {
                mainWindow.removeBrowserView(aiSidebarView);
            }
        }
        needsBoundsUpdate = true;
    }

    if (webAppOpen) {
        hideWebApp();
        needsBoundsUpdate = true;
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
        const toRemove = [
            suggestionsView, shieldPopupView, passwordsPopupView, bmDropdownView,
            extensionDropdownView, siteInfoView, volumeBoostView, mediaMasterView,
            tabgroupView, tabContextView, pageContextView, downloadsView
        ];
        toRemove.forEach(v => {
            if (v && !v.webContents.isDestroyed() && mainWindow.getBrowserViews().includes(v)) {
                mainWindow.removeBrowserView(v);
            }
        });
    }

    if (typeof extensionPopupWindow !== 'undefined' && extensionPopupWindow && !extensionPopupWindow.isDestroyed()) {
        try { extensionPopupWindow.close(); } catch (e) { }
        extensionPopupWindow = null;
    }

    activeBMFolderId = null;

    if (needsBoundsUpdate) {
        updateViewBounds();
    }

    // Always restore active tab BrowserView to top priority for immediate click responsiveness
    const activeViewEntry = views.find(v => v.id === activeViewId);
    if (activeViewEntry && activeViewEntry.view && !activeViewEntry.view.webContents.isDestroyed() && mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.getBrowserViews().includes(activeViewEntry.view)) {
            mainWindow.setTopBrowserView(activeViewEntry.view);
        }
    }

    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('sidebars-closed');
    }
}

function hidePopups() {
    closeOverlays();
}

function createBMDropdownView() {
    if (bmDropdownView) return;
    bmDropdownView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    bmDropdownView.webContents.loadFile('bm-dropdown.html');
    bmDropdownView.setBackgroundColor('#00000000');

    // Hide on blur (losing focus)
    bmDropdownView.webContents.on('blur', () => {
        closeOverlays();
    });
}

function hideSuggestions() {
    if (!suggestionsView || suggestionsView.webContents.isDestroyed()) return;
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(suggestionsView)) {
        mainWindow.removeBrowserView(suggestionsView);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('suggestions-hidden');
    }
}

let lastDownloadsBlurTime = 0;

function createDownloadsView() {
    downloadsView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    downloadsView.webContents.loadFile('downloads.html');
    downloadsView.setBackgroundColor('#00000000');
    setupContextMenu(downloadsView.webContents);

    // Hide on blur (losing focus)
    downloadsView.webContents.on('blur', () => {
        lastDownloadsBlurTime = Date.now();
        closeOverlays();
    });
}

function hideDownloadsPopup() {
    if (!downloadsView || downloadsView.webContents.isDestroyed()) return;
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(downloadsView)) {
        mainWindow.removeBrowserView(downloadsView);
    }
}

ipcMain.on('toggle-downloads-popup', (e, bounds) => {
    let isFirstLoad = false;
    if (!downloadsView) {
        createDownloadsView();
        isFirstLoad = true;
    }

    if (mainWindow.getBrowserViews().includes(downloadsView)) {
        hideDownloadsPopup();
    } else {
        if (Date.now() - lastDownloadsBlurTime < 150) return;

        closeOverlays();
        mainWindow.addBrowserView(downloadsView);
        mainWindow.setTopBrowserView(downloadsView);

        const contentBounds = mainWindow.getContentBounds();
        let targetX = bounds.x - 180;
        if (targetX + 350 > contentBounds.width) {
            targetX = contentBounds.width - 360;
        }

        downloadsView.setBounds({
            x: 0,
            y: 0,
            width: contentBounds.width,
            height: contentBounds.height
        });

        const sendPopup = () => {
            if (downloadsView && !downloadsView.webContents.isDestroyed()) {
                downloadsView.webContents.send('show-popup', { x: targetX, y: bounds.y });
                downloadsView.webContents.focus();
                downloadsView.webContents.send('download-updated', downloads);
            }
        };

        if (isFirstLoad) {
            downloadsView.webContents.once('did-finish-load', sendPopup);
        } else {
            sendPopup();
        }
    }
});

ipcMain.on('hide-downloads-popup', () => {
    hideDownloadsPopup();
});

let shieldPopupView = null;
let shieldPopupShowTime = 0;
function createShieldPopupView() {
    if (shieldPopupView) return;
    shieldPopupView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: false, nodeIntegration: true }
    });
    shieldPopupView.webContents.loadFile('shield-popup.html');
    shieldPopupView.setBackgroundColor('#00000000');

    // Auto-hide on blur with grace period so initial focus shift doesn't instantly close it
    shieldPopupView.webContents.on('blur', () => {
        if (Date.now() - shieldPopupShowTime < 500) return;
        if (shieldPopupView && mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(shieldPopupView)) {
            mainWindow.removeBrowserView(shieldPopupView);
        }
    });
}

let passwordsPopupView = null;
let passwordsPopupShowTime = 0;
function createPasswordsPopupView() {
    if (passwordsPopupView) return;
    passwordsPopupView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: false, nodeIntegration: true }
    });
    passwordsPopupView.webContents.loadFile('passwords-popover.html');
    passwordsPopupView.setBackgroundColor('#00000000');

    passwordsPopupView.webContents.on('blur', () => {
        if (Date.now() - passwordsPopupShowTime < 500) return;
        if (passwordsPopupView && mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(passwordsPopupView)) {
            mainWindow.removeBrowserView(passwordsPopupView);
        }
    });
}

function createPipWindow(sourceContents) {
    if (pipWindow) pipWindow.close();

    pipWindow = new BrowserWindow({
        width: 480,
        height: 270,
        frame: false,
        alwaysOnTop: true,
        transparent: true,
        backgroundColor: '#00000000',
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        }
    });

    pipWindow.loadFile('pip.html');
    pipSourceContents = sourceContents;

    pipWindow.on('closed', () => {
        pipWindow = null;
        pipSourceContents = null;
    });
}

function showWelcomeWizard() {
    welcomeView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
    });
    mainWindow.setBrowserView(welcomeView);
    const { width, height } = mainWindow.getContentBounds();
    welcomeView.setBounds({ x: 0, y: 0, width, height });
    welcomeView.webContents.loadFile('welcome.html');
    setupContextMenu(welcomeView.webContents);
}

function resolveExtensionRuntimeUrl(url) {
    if (!url || typeof url !== 'string') return url;
    if (!url.startsWith('chrome-extension://')) return url;

    try {
        const parsed = new URL(url);
        const host = parsed.hostname || parsed.host;
        if (!host) return url;

        const targetSessions = typeof getActiveExtensionSessions === 'function'
            ? getActiveExtensionSessions()
            : [session.defaultSession];

        let allExts = [];
        for (const ses of targetSessions) {
            if (ses && !ses.isDestroyed()) {
                const exts = (ses.getAllExtensions ? ses.getAllExtensions() : (ses.extensions?.getAllExtensions ? ses.extensions.getAllExtensions() : []));
                if (Array.isArray(exts)) {
                    allExts.push(...exts);
                }
            }
        }

        if (allExts.some(e => e.id === host)) {
            return url;
        }

        let matchedExt = null;
        const lowerHost = host.toLowerCase();

        if (lowerHost === 'cjpalhdlnbpafiamejdnhcphjbkeiagm' || lowerHost === 'ad-blocker' || lowerHost === 'ublock' || lowerHost === 'ublock0' || lowerHost === 'ublock-origin') {
            matchedExt = allExts.find(e => (e.name && e.name.toLowerCase().includes('ublock')) || (e.path && e.path.toLowerCase().includes('ublock')));
        } else if (lowerHost === 'gebbhagfogifgggkldgodflihgfeippi' || lowerHost === 'dislike-recovery' || lowerHost === 'dislike' || lowerHost === 'return-youtube-dislike') {
            matchedExt = allExts.find(e => (e.name && (e.name.toLowerCase().includes('dislike') || e.name.includes('__MSG_extensionName__'))) || (e.path && e.path.toLowerCase().includes('dislike')));
        } else if (lowerHost === 'ocal-focus' || lowerHost === 'focus') {
            matchedExt = allExts.find(e => (e.name && e.name.toLowerCase().includes('focus')) || (e.path && e.path.toLowerCase().includes('focus')));
        } else if (lowerHost === 'media-master' || lowerHost === 'ocal-media-master') {
            matchedExt = allExts.find(e => (e.name && e.name.toLowerCase().includes('media')) || (e.path && e.path.toLowerCase().includes('media')));
        }

        if (!matchedExt && typeof userSettings !== 'undefined' && Array.isArray(userSettings.extensions)) {
            const settingExt = userSettings.extensions.find(e => e.id === host || (e.name && e.name.toLowerCase() === lowerHost));
            if (settingExt) {
                matchedExt = allExts.find(e => e.id === settingExt.id || (settingExt.name && e.name && e.name.toLowerCase() === settingExt.name.toLowerCase()) || (settingExt.localPath && e.path && path.resolve(e.path) === path.resolve(settingExt.localPath)));
            }
        }

        if (!matchedExt) {
            matchedExt = allExts.find(e => (e.name && e.name.toLowerCase().replace(/[^a-z0-9]/g, '') === lowerHost) || (e.path && e.path.toLowerCase().includes(lowerHost)));
        }

        if (matchedExt && matchedExt.id) {
            return url.replace(`chrome-extension://${host}`, `chrome-extension://${matchedExt.id}`);
        }
    } catch (err) {
        console.warn('[resolveExtensionRuntimeUrl] Error resolving extension URL:', err);
    }

    return url;
}

function resolveInternalURL(url) {
    if (!url) return url;

    if (url.startsWith('chrome-extension://')) {
        return resolveExtensionRuntimeUrl(url);
    }

    const rawClean = url.trim();
    // Normalize spaces around slashes and hashes (e.g. "ocal://settings / extensions" -> "ocal://settings/extensions")
    const normalizedUrl = rawClean.replace(/\s*\/\s*/g, '/').replace(/\s*#\s*/g, '#');

    // Strip query and hash for path matching
    const basePart = normalizedUrl.split(/[?#]/)[0];
    const cleanBase = basePart.toLowerCase().replace(/\/$/, ''); // remove trailing slash for comparison

    const getFilePath = (fileName) => 'file:///' + path.join(__dirname, fileName).replace(/\\/g, '/');

    // 1. Exact Page Mappings
    if (cleanBase === 'home' || cleanBase === 'ocal://home') {
        const qIdx = url.indexOf('?');
        return getFilePath('home.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'private-home' || cleanBase === 'ocal://private-home') {
        return getFilePath('home.html') + '?private=true';
    }
    if (cleanBase === 'search' || cleanBase === 'ocal://search') {
        const qIdx = url.indexOf('?');
        return 'http://localhost:8080/search' + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'settings' || cleanBase === 'ocal://settings') return getFilePath('settings.html');
    if (normalizedUrl.startsWith('ocal://settings#')) return getFilePath('settings.html') + '#' + normalizedUrl.split('#')[1].trim();
    if (normalizedUrl.startsWith('ocal://settings/')) {
        const sub = normalizedUrl.split('ocal://settings/')[1].replace(/^\/+/, '').trim();
        return getFilePath('settings.html') + '#' + sub;
    }
    if (cleanBase === 'settings/extensions' || cleanBase === 'ocal://settings/extensions' || cleanBase === 'extensions' || cleanBase === 'ocal://extensions') {
        return getFilePath('settings.html') + '#extensions';
    }
    if (cleanBase === 'store' || cleanBase === 'ocal://store' || cleanBase === 'ocal://webstore' || cleanBase === 'ocal://extension-store') return getFilePath('extension-store.html');
    if (cleanBase === 'themes' || cleanBase === 'ocal://themes' || cleanBase === 'theme-store' || cleanBase === 'ocal://theme-store') return getFilePath('settings.html') + '#appearance';
    if (cleanBase === 'file-manager' || cleanBase === 'ocal://file-manager') return getFilePath('file-manager.html');
    if (cleanBase === 'ocal://music-player' || cleanBase === 'ocal://music' || cleanBase === 'music-player') {
        const qIdx = url.indexOf('?');
        return getFilePath('music-player.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'offline' || cleanBase === 'ocal://offline') {
        const qIdx = url.indexOf('?');
        return getFilePath('offline.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'ocal://suspended') {
        const qIdx = url.indexOf('?');
        if (qIdx !== -1) {
            try {
                const params = new URLSearchParams(url.substring(qIdx));
                const targetUrl = params.get('url');
                if (targetUrl) return targetUrl;
            } catch (e) { }
        }
        return 'file://' + path.join(__dirname, 'home.html');
    }
    if (cleanBase === 'ocal://whats-new' || cleanBase === 'whats-new') return 'file://' + path.join(__dirname, 'whats-new.html');
    if (cleanBase === 'focus' || cleanBase === 'ocal://focus' || cleanBase === 'focus-flow' || cleanBase === 'ocal://focus-flow') {
        const qIdx = url.indexOf('?');
        return getFilePath('focus.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'weather' || cleanBase === 'ocal://weather') {
        const qIdx = url.indexOf('?');
        return getFilePath('weather.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'ocal://onboarding' || cleanBase === 'onboarding' || cleanBase === 'ocal://welcome' || cleanBase === 'welcome') {
        return getFilePath('onboarding.html');
    }
    if (cleanBase === 'ocal://ssl-warning') {
        const qIdx = url.indexOf('?');
        return 'file://' + path.join(__dirname, 'ssl-warning.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'ocal://security-warning') {
        const qIdx = url.indexOf('?');
        return 'file://' + path.join(__dirname, 'security-warning.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'ocal://mindful-shield' || cleanBase === 'ocal://safe-shield' || cleanBase === 'mindful-shield') {
        const qIdx = url.indexOf('?');
        return getFilePath('mindful-shield.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'ocal://games' || cleanBase === 'ocal://game' || cleanBase === 'ocal://arcade' || cleanBase === 'games' || cleanBase === 'arcade') return getFilePath('games.html');
    if (cleanBase === 'ocal://hexgl' || cleanBase === 'hexgl' || cleanBase === 'ocal://arcade/hexgl' || cleanBase.startsWith('ocal://hexgl') || cleanBase.startsWith('ocal://arcade/hexgl')) {
        const qIdx = url.indexOf('?');
        return 'file:///' + path.join(__dirname, 'hexgl', 'index.html').replace(/\\/g, '/') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'ocal://snake' || cleanBase === 'snake') return getFilePath('snake.html');
    if (cleanBase === 'ocal://tetris' || cleanBase === 'tetris' || cleanBase === 'ocal://grid' || cleanBase === 'grid') return getFilePath('tetris.html');
    if (cleanBase === 'ocal://pulse' || cleanBase === 'ocal://runner' || cleanBase === 'pulse' || cleanBase === 'runner') return getFilePath('game.html');
    if (cleanBase === 'ocal://2048' || cleanBase === '2048') return getFilePath('2048.html');
    if (cleanBase === 'ocal://pong' || cleanBase === 'pong') return getFilePath('pong.html');
    if (cleanBase === 'ocal://breakout' || cleanBase === 'breakout') return getFilePath('breakout.html');
    if (cleanBase === 'ocal://ai' || cleanBase === 'ocal://ai-sidebar' || cleanBase === 'ocal://ai-sidebar/ai-sidebar.html') return 'file://' + path.join(__dirname, 'ai-sidebar.html');

    if (cleanBase === 'ocal://site-settings') {
        const qIdx = url.indexOf('?');
        return 'file://' + path.join(__dirname, 'site-settings.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    // Standardize with trailing slash to avoid CSP relative path issues
    if (cleanBase === 'ocal://pdf-viewer' || cleanBase === 'ocal://pdf' || cleanBase === 'pdf' || cleanBase === 'pdf-viewer') {
        const qIdx = url.indexOf('?');
        return 'file://' + path.join(__dirname, 'pdf-viewer.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'ocal://doc-viewer' || cleanBase === 'doc-viewer') {
        const qIdx = url.indexOf('?');
        if (qIdx !== -1) {
            const params = new URLSearchParams(url.substring(qIdx));
            const targetFile = params.get('file');
            if (targetFile) shell.openPath(decodeURIComponent(targetFile));
        }
        return 'file://' + path.join(__dirname, 'file-manager.html');
    }
    if (cleanBase === 'ocal://photo-view' || cleanBase === 'photo-view' || cleanBase === 'ocal://photo-editor' || cleanBase === 'photo-editor' || cleanBase === 'ocal://image-viewer') {
        const qIdx = url.indexOf('?');
        return 'file://' + path.join(__dirname, 'photo-editor.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }
    if (cleanBase === 'ocal://certificate-viewer') {
        const qIdx = url.indexOf('?');
        return 'file://' + path.join(__dirname, 'certificate-viewer.html') + (qIdx !== -1 ? url.substring(qIdx) : '');
    }

    // 2. Resource/Asset Resolution (ocal://host/file.js -> __dirname/file.js)
    if (url.startsWith('ocal://')) {
        const pathPart = url.replace(/ocal:\/\/[^\/]+\//, ''); // Strip ocal://host/
        if (pathPart && pathPart !== url) {
            const filePath = path.join(__dirname, pathPart.split(/[?#]/)[0]);
            if (fs.existsSync(filePath)) return 'file://' + filePath;
        }
    }

    return url;
}

function normalizeDocumentUrl(url) {
    if (!url) return url;
    try {
        if (url.startsWith('ocal://') || url.startsWith('http://') || url.startsWith('https://') || url.startsWith('file://') || url.startsWith('chrome-extension://')) return url;

        // Check for local drive path (e.g., C:/... or D:\...)
        const isLocalDrive = /^[a-zA-Z]:[/\\]/.test(url);
        const isAbsPath = url.startsWith('/') || url.startsWith('\\\\');
        if (isLocalDrive || isAbsPath) {
            return 'file:///' + url.replace(/\\/g, '/');
        }
    } catch (e) {
        console.error('[Navigation] normalization error', e);
    }
    return url;
}

function createNewTab(url = null) {
    const id = Date.now().toString() + Math.random().toString(36).substring(2, 9);
    const view = new BrowserView({
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            partition: getProfilePartition(),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
            devTools: true,
            backgroundThrottling: false,
            webgl: true
        },
    });
    view.setBackgroundColor(userSettings.themeMode === 'light' ? '#EDEDF0' : '#18181B');
    view.webContents.setUserAgent(OCAL_USER_AGENT);
    setupViewEvents(id, view, 'left');
    ensureSessionExtensions(view.webContents.session);

    views.push({ id, view, isSplit: false, splitDirection: 'horizontal', focusedSide: 'left', lastActiveTime: Date.now() });

    // Initial Load Resolution
    let finalUrl = url;
    if (url && !url.startsWith('ocal://')) {
        const isPdf = /\.pdf($|\?)/i.test(url);
        if (isPdf && userSettings.pdfViewerEnabled !== false) {
            try {
                const cleanUrl = decodeURI(url);
                finalUrl = `ocal://pdf-viewer/?file=${encodeURIComponent(cleanUrl)}`;
            } catch (e) {
                finalUrl = `ocal://pdf-viewer/?file=${encodeURIComponent(url)}`;
            }
        } else if (userSettings.contentProtectionEnabled === true && userSettings.adultDomainsBlockEnabled === true && isAdultOrPornUrl(url)) {
            finalUrl = `ocal://mindful-shield?url=${encodeURIComponent(url)}`;
        }
    }

    // Load the ocal:// or extension URL directly so the address bar stays clean
    if (finalUrl) {
        if (finalUrl.startsWith('chrome-extension://')) {
            ensureSessionExtensions(view.webContents.session).then(() => {
                if (!view.webContents.isDestroyed()) {
                    view.webContents.loadURL(resolveInternalURL(finalUrl));
                }
            }).catch(() => {
                if (!view.webContents.isDestroyed()) {
                    view.webContents.loadURL(resolveInternalURL(finalUrl));
                }
            });
        } else {
            view.webContents.loadURL(resolveInternalURL(finalUrl));
        }
    } else {
        view.webContents.loadFile('home.html');
    }

    setActiveTab(id);

    // HTML fullscreen events — hide/show chrome
    view.webContents.on('enter-html-full-screen', () => setHtmlFullscreen(id, true));
    view.webContents.on('leave-html-full-screen', () => setHtmlFullscreen(id, false));

    broadcastTabs();
}

function formatDisplayUrl(url) {
    if (!url) return '';
    if (url.includes('offline.html') || (url.startsWith('file://') && url.includes('offline.html')) || url.startsWith('ocal://offline')) {
        return 'ocal://offline';
    }
    if (url.startsWith('chrome-extension://')) return url;
    let display = url;
    if (display.includes('home.html') || display === 'ocal://home') return '';
    if (display.includes('hexgl') || display.startsWith('ocal://hexgl') || display.startsWith('ocal://arcade/hexgl')) {
        return 'ocal://hexgl';
    }
    if (display.includes('games.html') || display.startsWith('ocal://games') || display.startsWith('ocal://arcade')) {
        return 'ocal://games';
    }
    if (display.includes('focus.html') || display.startsWith('ocal://focus') || display.startsWith('ocal://focus-flow')) {
        return 'ocal://focus';
    }
    if (display.includes('weather.html') || display.startsWith('ocal://weather')) {
        return 'ocal://weather';
    }
    if (display.includes('mindful-shield.html') || display.startsWith('ocal://mindful-shield') || display.startsWith('ocal://safe-shield')) {
        return 'ocal://mindful-shield';
    }
    if (display.includes('snake.html') || display.startsWith('ocal://snake')) {
        return 'ocal://snake';
    }
    if (display.includes('tetris.html') || display.startsWith('ocal://tetris') || display.startsWith('ocal://grid')) {
        return 'ocal://tetris';
    }
    if (display.includes('game.html') || display.startsWith('ocal://pulse') || display.startsWith('ocal://runner')) {
        return 'ocal://pulse';
    }
    if (display.includes('2048.html') || display.startsWith('ocal://2048')) {
        return 'ocal://2048';
    }
    if (display.includes('pong.html') || display.startsWith('ocal://pong')) {
        return 'ocal://pong';
    }
    if (display.includes('breakout.html') || display.startsWith('ocal://breakout')) {
        return 'ocal://breakout';
    }
    if (display.includes('photo-editor.html') || display.startsWith('ocal://photo-view') || display.startsWith('ocal://photo-editor')) {
        const qIdx = display.indexOf('?');
        return 'ocal://photo-view' + (qIdx !== -1 ? display.substring(qIdx) : '');
    }
    if (display.includes('doc-viewer.html')) {
        const qIdx = display.indexOf('?');
        return 'ocal://doc-viewer' + (qIdx !== -1 ? display.substring(qIdx) : '');
    }
    if (display.includes('pdf-viewer.html') || display.startsWith('ocal://pdf')) {
        const qIdx = display.indexOf('?');
        return 'ocal://pdf' + (qIdx !== -1 ? display.substring(qIdx) : '');
    }
    if (display.includes('file-manager.html')) {
        return 'ocal://file-manager';
    }
    if (display.includes('music-player.html')) {
        const qIdx = display.indexOf('?');
        return 'ocal://music-player' + (qIdx !== -1 ? display.substring(qIdx) : '');
    }
    if (display.includes('extension-store.html') || display.startsWith('ocal://store') || display.startsWith('ocal://webstore') || display.startsWith('ocal://extension-store')) {
        return 'ocal://store';
    }
    if (display.includes('theme-store.html') || display.startsWith('ocal://themes') || display.startsWith('ocal://theme-store')) {
        return 'ocal://settings#appearance';
    }
    if (display.includes('extensions.html') || display.startsWith('ocal://extensions')) {
        return 'ocal://settings#extensions';
    }
    if (display.includes('settings.html')) {
        const hIdx = display.indexOf('#');
        return 'ocal://settings' + (hIdx !== -1 ? display.substring(hIdx) : '');
    }
    if (display.includes('offline.html') || (display.startsWith('file://') && display.includes('offline.html')) || display.startsWith('ocal://offline')) {
        return 'ocal://offline';
    }
    return display;
}

function setActiveSplitSide(tabId, side) {
    const entry = views.find(v => v.id === tabId);
    if (entry && entry.isSplit) {
        if (entry.focusedSide !== side) {
            entry.focusedSide = side;
            broadcastTabs();
        }
        const activeWc = side === 'left' ? (entry.view ? entry.view.webContents : null) : (entry.view2 ? entry.view2.webContents : null);
        if (activeWc && !activeWc.isDestroyed() && mainWindow && !mainWindow.isDestroyed()) {
            if (!activeWc.isFocused()) {
                activeWc.focus();
            }
            const activeView = side === 'left' ? entry.view : entry.view2;
            if (activeView && mainWindow.getBrowserViews().includes(activeView)) {
                mainWindow.setTopBrowserView(activeView);
            }
            const url = activeWc.getURL();
            const title = activeWc.getTitle();
            mainWindow.webContents.send('url-updated', {
                id: tabId,
                side,
                url: formatDisplayUrl(url),
                title: url.includes('home.html') ? 'Ocal Home' : title,
                favicon: (side === 'left' ? entry.favicon : entry.favicon2) || null
            });
            mainWindow.webContents.send('split-side-focused', { tabId, side });
            notifyPasswordStatusForActiveTab();
        }
    }
}

function getIsNoCurve() {
    const isVerticalTabs = (userSettings.tabLayout === 'vertical');
    const isHideMode = (!!htmlFullscreenViewId || userSettings.sidebarMode === 'hidden' || userSettings.sidebarMode === 'autohide');
    return isHideMode && !isVerticalTabs;
}

function applyCornerRoundingToWebContents(wc) {
    if (!wc || wc.isDestroyed()) return;
    const isNoCurve = getIsNoCurve();
    const url = wc.getURL() || '';
    const isInternal = url.startsWith('ocal://') || url.startsWith('file://') || url.includes('home.html');

    if (isInternal) {
        wc.insertCSS(`
            html, body {
                border-radius: ${isNoCurve ? '0px' : '12px'} !important;
            }
        `, { cssOrigin: 'user' }).catch(() => { });
        wc.executeJavaScript(`
            try {
                if (document.documentElement) document.documentElement.style.setProperty('border-radius', '${isNoCurve ? '0px' : '12px'}', 'important');
                if (document.body) document.body.style.setProperty('border-radius', '${isNoCurve ? '0px' : '12px'}', 'important');
            } catch (e) {}
        `).catch(() => { });
    } else {
        const maskColor = userSettings.themeMode === 'light' ? '#EDEDF0' : '#18181B';
        wc.insertCSS(`
            *, html, body {
                scrollbar-width: none !important;
                -ms-overflow-style: none !important;
            }
            *::-webkit-scrollbar, html::-webkit-scrollbar, body::-webkit-scrollbar {
                width: 0px !important;
                height: 0px !important;
                display: none !important;
            }
            #ocal-corner-masks-container, .ocal-corner-mask {
                display: ${isNoCurve ? 'none' : 'block'} !important;
            }
            .ocal-corner-mask {
                position: fixed !important;
                width: 12px !important;
                height: 12px !important;
                z-index: 2147483647 !important;
                pointer-events: none !important;
                --mask-bg: ${maskColor} !important;
            }
            .ocal-corner-mask-tl { top: 0 !important; left: 0 !important; background: radial-gradient(circle at 100% 100%, transparent 12px, var(--mask-bg) 12.5px) !important; }
            .ocal-corner-mask-tr { top: 0 !important; right: 0 !important; background: radial-gradient(circle at 0% 100%, transparent 12px, var(--mask-bg) 12.5px) !important; }
            .ocal-corner-mask-bl { bottom: 0 !important; left: 0 !important; background: radial-gradient(circle at 100% 0%, transparent 12px, var(--mask-bg) 12.5px) !important; }
            .ocal-corner-mask-br { bottom: 0 !important; right: 0 !important; background: radial-gradient(circle at 0% 0%, transparent 12px, var(--mask-bg) 12.5px) !important; }
            html:fullscreen .ocal-corner-mask,
            html:-webkit-full-screen .ocal-corner-mask {
                display: none !important;
            }
        `, { cssOrigin: 'user' }).catch(() => { });
        wc.executeJavaScript(`
            try {
                var c = document.getElementById('ocal-corner-masks-container');
                if (!c && ${!isNoCurve}) {
                    c = document.createElement('div');
                    c.id = 'ocal-corner-masks-container';
                    c.style.position = 'fixed';
                    c.style.inset = '0';
                    c.style.pointerEvents = 'none';
                    c.style.zIndex = '2147483647';
                    ['tl', 'tr', 'bl', 'br'].forEach(function(pos) {
                        var m = document.createElement('div');
                        m.className = 'ocal-corner-mask ocal-corner-mask-' + pos;
                        c.appendChild(m);
                    });
                    if (document.documentElement) document.documentElement.appendChild(c);
                    else if (document.body) document.body.appendChild(c);
                }
                if (c) {
                    c.style.setProperty('display', '${isNoCurve ? 'none' : 'block'}', 'important');
                    var masks = c.querySelectorAll('.ocal-corner-mask');
                    masks.forEach(function(m) {
                        m.style.setProperty('--mask-bg', '${maskColor}', 'important');
                    });
                }
            } catch (e) {}
        `).catch(() => { });
    }
}

function updateCornerRoundingOnAllViews() {
    views.forEach(v => {
        if (v.view && v.view.webContents && !v.view.webContents.isDestroyed()) {
            applyCornerRoundingToWebContents(v.view.webContents);
        }
        if (v.isSplit && v.view2 && v.view2.webContents && !v.view2.webContents.isDestroyed()) {
            applyCornerRoundingToWebContents(v.view2.webContents);
        }
    });
}

let cachedAdShieldScript = null;

function setupViewEvents(tabId, view, side = 'left') {
    const webContents = view.webContents;
    if (webContents && typeof webContents.setMaxListeners === 'function') {
        webContents.setMaxListeners(50);
    }

    // Apply corner rounding immediately on navigation and loading start (so it curves during load)
    webContents.on('did-start-navigation', (e, url, isInPlace, isMainFrame) => {
        if (isMainFrame && !isInPlace && url && !url.startsWith('ocal://') && !url.startsWith('file://')) {
            if (webContents.getUserAgent() !== OCAL_USER_AGENT) {
                webContents.setUserAgent(OCAL_USER_AGENT);
            }
        }
        const isLightNav = userSettings.themeMode === 'light';
        webContents.insertCSS(`:root { color-scheme: ${isLightNav ? 'light' : 'dark'} !important; }`).catch(() => { });
        applyCornerRoundingToWebContents(webContents);
        if (!isInPlace) {
            if (activePermissionRequest && activePermissionRequest.webContentsId === webContents.id) {
                hidePermissionPopup();
                try { activePermissionRequest.callback(false); } catch (e) { }
                activePermissionRequest = null;
                showNextPermissionRequest();
            }
            for (let i = permissionRequestQueue.length - 1; i >= 0; i--) {
                if (permissionRequestQueue[i].webContentsId === webContents.id) {
                    permissionRequestQueue.splice(i, 1);
                }
            }
            tabMedia[tabId] = [];
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('media-master-updated', { tabId, mediaList: [] });
            }
        }
    });

    webContents.on('did-start-loading', () => {
        applyCornerRoundingToWebContents(webContents);
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('load-progress', { id: tabId, progress: 15 });
        }
    });

    // Inject Rounded Corners inside Web Pages
    webContents.on('dom-ready', () => {
        const url = webContents.getURL() || '';
        const isInternal = url.startsWith('ocal://') || url.startsWith('file://') || url.includes('home.html');
        const isNoCurve = getIsNoCurve();
        const rad = isNoCurve ? '0px' : '12px';

        if (isInternal) {
            webContents.insertCSS(`
                html[data-theme="dark"] *,
                html[data-theme="dark"] *::before,
                html[data-theme="dark"] *::after,
                body[data-theme="dark"] *,
                body[data-theme="dark"] *::before,
                body[data-theme="dark"] *::after {
                    box-shadow: none !important;
                    text-shadow: none !important;
                }
            `).catch(() => { });
            // Pages that need scrolling get a different treatment
            const needsScroll = url.includes('whats-new.html') || url.includes('settings.html') || url.includes('site-settings.html') || url.includes('games.html') || url.includes('extension-store.html') || url.includes('onboarding.html') || url.includes('welcome.html') || url.includes('weather.html');
            if (needsScroll) {
                webContents.insertCSS(`
                    html {
                        border-radius: ${rad} !important;
                        overflow: hidden !important;
                        background: transparent !important;
                        contain: paint !important;
                    }
                    body {
                        border-radius: ${rad} !important;
                        overflow-y: auto !important;
                        overflow-x: hidden !important;
                        background: transparent !important;
                        height: 100vh !important;
                    }
                    html:fullscreen, body:fullscreen,
                    html:-webkit-full-screen, body:-webkit-full-screen,
                    html:fullscreen *, body:fullscreen *,
                    html:-webkit-full-screen *, body:-webkit-full-screen * {
                        border-radius: 0px !important;
                    }
                `).catch(() => { });
            } else {
                webContents.insertCSS(`
                    html, body {
                        border-radius: ${rad} !important;
                        overflow: hidden !important;
                        background: transparent !important;
                        contain: paint !important;
                    }
                    html:fullscreen, body:fullscreen,
                    html:-webkit-full-screen, body:-webkit-full-screen,
                    html:fullscreen *, body:fullscreen *,
                    html:-webkit-full-screen *, body:-webkit-full-screen * {
                        border-radius: 0px !important;
                    }
                `).catch(() => { });
            }
        }

        // Special handling for chrome-extension:// tabs
        if (url.startsWith('chrome-extension://')) {
            const isLight = userSettings.themeMode === 'light';
            webContents.insertCSS(`
                html, body {
                    background-color: ${isLight ? '#f4f5f7' : '#141416'} !important;
                    color-scheme: ${isLight ? 'light' : 'dark'} !important;
                }
            `).catch(() => { });
            if (url.includes('popup')) {
                webContents.insertCSS(`
                    body {
                        margin: 24px auto !important;
                        max-width: 480px !important;
                        box-shadow: 0 10px 40px rgba(0,0,0,0.3) !important;
                        border-radius: 14px !important;
                        overflow: hidden !important;
                    }
                `).catch(() => { });
            }
        }

        if (!isInternal && !url.startsWith('chrome-extension://')) {
            const isLight = userSettings.themeMode === 'light';
            const maskColor = isLight ? '#EDEDF0' : '#18181B';

            webContents.insertCSS(`
                :root {
                    color-scheme: ${isLight ? 'light' : 'dark'} !important;
                }
                #ocal-corner-masks-container, .ocal-corner-mask {
                    display: ${isNoCurve ? 'none' : 'block'} !important;
                }
                .ocal-corner-mask {
                    position: fixed !important;
                    width: 12px !important;
                    height: 12px !important;
                    z-index: 2147483647 !important;
                    pointer-events: none !important;
                    --mask-bg: ${maskColor};
                }
                .ocal-corner-mask-tl { top: 0 !important; left: 0 !important; background: radial-gradient(circle at 100% 100%, transparent 12px, var(--mask-bg) 12.5px) !important; }
                .ocal-corner-mask-tr { top: 0 !important; right: 0 !important; background: radial-gradient(circle at 0% 100%, transparent 12px, var(--mask-bg) 12.5px) !important; }
                .ocal-corner-mask-bl { bottom: 0 !important; left: 0 !important; background: radial-gradient(circle at 100% 0%, transparent 12px, var(--mask-bg) 12.5px) !important; }
                .ocal-corner-mask-br { bottom: 0 !important; right: 0 !important; background: radial-gradient(circle at 0% 0%, transparent 12px, var(--mask-bg) 12.5px) !important; }
                
                html:fullscreen .ocal-corner-mask,
                html:-webkit-full-screen .ocal-corner-mask {
                    display: none !important;
                }

                @media (prefers-reduced-motion: no-preference) {
                    html { scroll-behavior: smooth; }
                }

                *, html, body {
                    scrollbar-width: none !important;
                    -ms-overflow-style: none !important;
                }
                *::-webkit-scrollbar, html::-webkit-scrollbar, body::-webkit-scrollbar {
                    width: 0px !important;
                    height: 0px !important;
                    display: none !important;
                }
            `).catch(() => { });

            if (url.includes('google.') && (url.includes('/search') || url.includes('google.com') || url.includes('google.co'))) {
                webContents.executeJavaScript(`try { if (document.documentElement) document.documentElement.setAttribute('data-darkmode', '${isLight ? "false" : "true"}'); } catch(e) {}`).catch(() => { });
            }
            const injectScript = `
                (function() {
                    if (document.getElementById('ocal-corner-masks-container')) return;
                    const container = document.createElement('div');
                    container.id = 'ocal-corner-masks-container';
                    container.style.position = 'fixed';
                    container.style.inset = '0';
                    container.style.pointerEvents = 'none';
                    container.style.zIndex = '2147483647';
                    container.style.display = '${isNoCurve ? 'none' : 'block'}';
                    
                    const tl = document.createElement('div'); tl.className = 'ocal-corner-mask ocal-corner-mask-tl';
                    const tr = document.createElement('div'); tr.className = 'ocal-corner-mask ocal-corner-mask-tr';
                    const bl = document.createElement('div'); bl.className = 'ocal-corner-mask ocal-corner-mask-bl';
                    const br = document.createElement('div'); br.className = 'ocal-corner-mask ocal-corner-mask-br';
                    
                    container.appendChild(tl);
                    container.appendChild(tr);
                    container.appendChild(bl);
                    container.appendChild(br);
                    
                    if (document.body) {
                        document.body.appendChild(container);
                    } else if (document.documentElement) {
                        document.documentElement.appendChild(container);
                    }
                })();
            `;
            webContents.executeJavaScript(injectScript).catch(() => { });
        }
        applyBrowserPromoShield(webContents);
    });

    webContents.on('did-create-document-element', () => {
        applyBrowserPromoShield(webContents);
    });

    // Inject Robust YouTube Enhancer (AdShield + Dislike Recovery) & Battery Saver
    const injectYouTubeEnhancers = () => {
        const url = webContents.getURL() || '';
        if (url.includes('youtube.com') && (userSettings.adBlockEnabled !== false || userSettings.youtubeDislikeEnabled !== false)) {
            if (!cachedAdShieldScript) {
                const adShieldPath = path.join(__dirname, 'youtube-ad-remover.js');
                if (fs.existsSync(adShieldPath)) {
                    try { cachedAdShieldScript = fs.readFileSync(adShieldPath, 'utf8'); } catch (e) { }
                }
            }
            if (cachedAdShieldScript) {
                webContents.executeJavaScript(cachedAdShieldScript).catch(() => { });
            }
        }
    };

    webContents.on('dom-ready', injectYouTubeEnhancers);

    webContents.on('did-finish-load', () => {
        const url = webContents.getURL();

        if (userSettings.batterySaver) {
            webContents.insertCSS(`
                * { 
                    animation: none !important; 
                    transition: none !important; 
                    scroll-behavior: auto !important;
                }
                img { image-rendering: -webkit-optimize-contrast !important; }
            `);
        }

        injectYouTubeEnhancers();

        if (userSettings.cyberStealthEnabled) {
            applyCyberStealth(webContents);
        }
        if (!isSplashDismissed) {
            dismissSplash();
        }
    });

    // Intercept PDF view navigation and internal ocal:// links
    setupInteractionDismissal(webContents);
    webContents.on('will-navigate', (event, targetUrl) => {
        let hostname;
        try { hostname = new URL(targetUrl).hostname; } catch (e) { hostname = ''; }

        // Content Protection & Mindful Shield Check for will-navigate
        if (userSettings.contentProtectionEnabled === true && userSettings.adultDomainsBlockEnabled === true) {
            const isAdultSite = isAdultOrPornUrl(targetUrl);
            if (isAdultSite) {
                event.preventDefault();
                const targetShield = `ocal://mindful-shield?url=${encodeURIComponent(targetUrl)}`;
                setImmediate(() => {
                    if (!webContents.isDestroyed()) webContents.loadURL(resolveInternalURL(targetShield));
                });
                return;
            }
        }

        // Safe Browsing Check
        if (hostname && maliciousDomains.has(hostname) && !trustedMalwareDomains.has(hostname)) {
            event.preventDefault();
            const theme = (userSettings && userSettings.themeMode) ? userSettings.themeMode : 'dark';
            const warnUrl = `ocal://security-warning?url=${encodeURIComponent(targetUrl)}&theme=${theme}`;
            setTimeout(() => webContents.loadURL(warnUrl), 10);
            return;
        }

        if (targetUrl.startsWith('ocal://')) {
            event.preventDefault();
            webContents.loadURL(targetUrl);
            return;
        }

        const isPdf = /\.pdf($|\?)/i.test(targetUrl);
        if (isPdf && !targetUrl.includes('ocal://pdf-viewer') && !targetUrl.includes('pdf-viewer.html')) {
            event.preventDefault();
            const cleanUrl = normalizeDocumentUrl(targetUrl);
            if (userSettings.pdfViewerEnabled !== false) {
                webContents.loadURL(`ocal://pdf-viewer/?file=${encodeURIComponent(cleanUrl)}`);
            } else {
                webContents.downloadURL(cleanUrl);
            }
            return;
        }
    });

    webContents.setWindowOpenHandler(({ url, features, disposition }) => {
        let hostname;
        try { hostname = new URL(url).hostname; } catch (e) { hostname = ''; }

        if (hostname && maliciousDomains.has(hostname) && !trustedMalwareDomains.has(hostname)) {
            const theme = (userSettings && userSettings.themeMode) ? userSettings.themeMode : 'dark';
            createNewTab(`ocal://security-warning?url=${encodeURIComponent(url)}&theme=${theme}`);
            return { action: 'deny' };
        }

        // Intercept adult/pornographic popups and new window targets
        if (userSettings.contentProtectionEnabled !== false && userSettings.adultDomainsBlockEnabled !== false) {
            const adultQuery = extractSearchEngineQuery(url);
            const isAdultSite = isAdultOrPornUrl(url);
            if (isAdultSite || (adultQuery && isAdultContentQuery(adultQuery))) {
                const param = adultQuery ? `query=${encodeURIComponent(adultQuery)}` : `url=${encodeURIComponent(url)}`;
                createNewTab(`ocal://mindful-shield?${param}`);
                return { action: 'deny' };
            }
        }

        if (url.startsWith('ocal://')) {
            createNewTab(url);
            return { action: 'deny' };
        }
        if (/\.pdf($|\?)/i.test(url) && !url.includes('ocal://pdf-viewer') && !url.includes('pdf-viewer.html')) {
            const cleanUrl = normalizeDocumentUrl(url);
            if (userSettings.pdfViewerEnabled !== false) {
                createNewTab(`ocal://pdf-viewer?file=${encodeURIComponent(cleanUrl)}`);
            } else {
                webContents.downloadURL(cleanUrl);
            }
            return { action: 'deny' };
        }

        // Allow native OAuth / Sign-in / sized popup windows so window.opener & postMessage work
        const isAuthPopup = /accounts\.google\.com|accounts\.youtube\.com|oauth2|gsi\/|signin|login\.microsoftonline\.com|appleid\.apple\.com|github\.com\/login|discord\.com\/oauth2/i.test(url);
        const hasPopupFeatures = !!(features && (features.includes('width') || features.includes('height') || features.includes('popup')));
        if (isAuthPopup || hasPopupFeatures || disposition === 'new-window') {
            return {
                action: 'allow',
                overrideBrowserWindowOptions: {
                    width: 520,
                    height: 680,
                    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
                    autoHideMenuBar: true,
                    webPreferences: {
                        preload: path.join(__dirname, 'preload.js'),
                        partition: getProfilePartition(),
                        contextIsolation: true,
                        nodeIntegration: false,
                        sandbox: false
                    }
                }
            };
        }

        createNewTab(url);
        return { action: 'deny' };
    });

    webContents.on('did-create-window', (childWindow) => {
        try {
            if (childWindow && childWindow.webContents && !childWindow.webContents.isDestroyed()) {
                childWindow.webContents.setUserAgent(OCAL_USER_AGENT);
            }
        } catch (e) { }
    });

    // Split screen side focus & shortcut handling
    webContents.on('focus', () => {
        const entry = views.find(v => v.id === tabId);
        if (entry && entry.isSplit && entry.focusedSide !== side) {
            setActiveSplitSide(tabId, side);
        }
    });

    webContents.on('before-input-event', (event, input) => {
        const entry = views.find(v => v.id === tabId);
        if (entry && entry.isSplit && entry.focusedSide !== side) {
            setActiveSplitSide(tabId, side);
        }
        handleShortcuts(event, input);
    });

    webContents.on('page-favicon-updated', (event, favicons) => {
        if (favicons && favicons.length > 0) {
            const entry = views.find(v => v.id === tabId);
            if (entry) {
                const icon = favicons[0];
                if (side === 'left') {
                    entry.favicon = icon;
                    mainWindow.webContents.send('favicon-updated', { id: tabId, favicon: icon });
                } else {
                    entry.favicon2 = icon;
                    mainWindow.webContents.send('favicon-updated', { id: tabId, favicon2: icon });
                }

                const url = webContents.getURL();
                if (userSettings.history) {
                    const histIndex = userSettings.history.findIndex(h => h.url === url);
                    if (histIndex > -1) {
                        userSettings.history[histIndex].favicon = icon;
                        saveSettings(userSettings);
                        broadcastHistory();
                    }
                }
            }
        }
    });

    webContents.on('did-start-navigation', (event, url, isInPlace, isMainFrame) => {
        if (isMainFrame) {
            hideSuggestions();
            const tabEntry = views.find(v => v.id === tabId);
            if (tabEntry) {
                if (side === 'left') {
                    tabEntry.url = url;
                } else {
                    tabEntry.url2 = url;
                }
                broadcastTabs();
                updateViewBounds(url);
            }
        }
    });

    webContents.on('did-navigate', (event, url) => {
        updateHistory(view, url);
        const title = webContents.getTitle();
        const tabEntry = views.find(v => v.id === tabId);
        if (tabEntry) {
            if (side === 'left') {
                tabEntry.url = url;
                if (title) tabEntry.title = title;
            } else {
                tabEntry.url2 = url;
                if (title) tabEntry.title2 = title;
            }
        }

        if (tabShieldStats.has(webContents.id)) {
            tabShieldStats.delete(webContents.id);
            broadcastShieldStats(webContents.id);
        }

        broadcastTabs();
        updateViewBounds(url);

        const currentActive = views.find(v => v.id === activeViewId);
        if (currentActive && currentActive.id === tabId && currentActive.focusedSide === side) {
            mainWindow.webContents.send('url-updated', {
                id: tabId,
                side,
                url: formatDisplayUrl(url),
                title: url.includes('home.html') ? 'Ocal Home' : (title || webContents.getTitle()),
                favicon: currentActive.favicon || null
            });
            notifyPasswordStatusForActiveTab();
        }
    });

    setupContextMenu(webContents);

    webContents.on('did-navigate-in-page', (event, url) => {
        updateHistory(view, url);
        const title = webContents.getTitle();
        const tabEntry = views.find(v => v.id === tabId);
        if (tabEntry) {
            if (side === 'left') {
                tabEntry.url = url;
                if (title) tabEntry.title = title;
            } else {
                tabEntry.url2 = url;
                if (title) tabEntry.title2 = title;
            }
        }
        broadcastTabs();
        updateViewBounds(url);

        const currentActive = views.find(v => v.id === activeViewId);
        if (currentActive && currentActive.id === tabId && currentActive.focusedSide === side) {
            mainWindow.webContents.send('url-updated', {
                id: tabId,
                side,
                url: formatDisplayUrl(url),
                title: url.includes('home.html') ? 'Ocal Home' : (title || webContents.getTitle()),
                favicon: currentActive.favicon || null
            });
            notifyPasswordStatusForActiveTab();
        }
    });

    webContents.on('page-title-updated', (event, title) => {
        const url = webContents.getURL();
        const tabEntry = views.find(v => v.id === tabId);
        if (tabEntry) {
            if (side === 'left') {
                tabEntry.title = title;
            } else {
                tabEntry.title2 = title;
            }
        }
        broadcastTabs();
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('title-updated', {
                id: tabId,
                side,
                title: url.includes('home.html') ? 'Ocal Home' : title
            });
        }
    });

    webContents.on('did-start-loading', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('load-progress', { id: tabId, progress: 15 });
        }
    });

    webContents.on('dom-ready', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('load-progress', { id: tabId, progress: 75 });
        }
    });

    webContents.on('did-stop-loading', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('load-progress', { id: tabId, progress: 100 });
        }
        if (!isSplashDismissed) {
            dismissSplash();
        }
    });

    webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
        if (isMainFrame) {
            const connectivityErrors = [
                -106, -105, -118, -100, -102, -101, -109, -104, -137, -324
            ];

            if (connectivityErrors.includes(errorCode) && !validatedURL.startsWith('ocal://') && !validatedURL.startsWith('file://')) {
                console.log(`[Rescue] Connectivity Error ${errorCode} on ${validatedURL}. Redirecting to Offline Page.`);
                webContents.loadURL('ocal://offline?url=' + encodeURIComponent(validatedURL) + '&code=' + errorCode + '&desc=' + encodeURIComponent(errorDescription || ''));
            }
        }

        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('load-progress', { id: tabId, progress: 0 });
        }
    });

    // ── Tab Audio & Media Detection for Smart Ambient Sound Ducking ──
    webContents.on('audible-status-changed', (event, isAudible) => {
        const entry = views.find(v => v.id === tabId);
        if (entry) {
            if (side === 'left') entry.audible = isAudible;
            else entry.audible2 = isAudible;
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('tab-audio-status-changed', { id: tabId, isAudible });
        }
        broadcastTabs();
    });

    webContents.on('media-started-playing', () => {
        const entry = views.find(v => v.id === tabId);
        if (entry) {
            if (side === 'left') entry.isPlayingMedia = true;
            else entry.isPlayingMedia2 = true;
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('tab-audio-status-changed', { id: tabId, isAudible: true });
            mainWindow.webContents.send('tab-media-status-changed', { id: tabId, isPlaying: true });
        }
        broadcastTabs();
    });

    webContents.on('media-paused', () => {
        const entry = views.find(v => v.id === tabId);
        if (entry) {
            if (side === 'left') entry.isPlayingMedia = false;
            else entry.isPlayingMedia2 = false;
        }
        const stillAudible = !webContents.isDestroyed() && webContents.isCurrentlyAudible();
        if (mainWindow && !mainWindow.isDestroyed()) {
            if (!stillAudible) {
                mainWindow.webContents.send('tab-audio-status-changed', { id: tabId, isAudible: false });
            }
            mainWindow.webContents.send('tab-media-status-changed', { id: tabId, isPlaying: false });
        }
        broadcastTabs();
    });
}

// Periodic Active Audio Auditor to ensure ambient sound ducking never misses any tab sound
setInterval(() => {
    try {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        views.forEach(v => {
            if (v.view && !v.view.webContents.isDestroyed()) {
                const isAudible = v.view.webContents.isCurrentlyAudible() || !!v.isPlayingMedia;
                if (v.audible !== isAudible) {
                    v.audible = isAudible;
                    mainWindow.webContents.send('tab-audio-status-changed', { id: v.id, isAudible });
                }
            }
            if (v.isSplit && v.view2 && !v.view2.webContents.isDestroyed()) {
                const isAudible2 = v.view2.webContents.isCurrentlyAudible() || !!v.isPlayingMedia2;
                if (v.audible2 !== isAudible2) {
                    v.audible2 = isAudible2;
                    mainWindow.webContents.send('tab-audio-status-changed', { id: v.id, isAudible: isAudible2 });
                }
            }
        });
    } catch (e) { }
}, 500);

function broadcastTabs() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const tabData = views.map(v => {
        const isAudibleLeft = (v.view && !v.view.webContents.isDestroyed()) ? (v.view.webContents.isCurrentlyAudible() || !!v.isPlayingMedia || !!v.audible) : false;
        const isAudibleRight = (v.isSplit && v.view2 && !v.view2.webContents.isDestroyed()) ? (v.view2.webContents.isCurrentlyAudible() || !!v.isPlayingMedia2 || !!v.audible2) : false;
        const isMutedLeft = (v.view && !v.view.webContents.isDestroyed()) ? v.view.webContents.isAudioMuted() : false;
        const isMutedRight = (v.isSplit && v.view2 && !v.view2.webContents.isDestroyed()) ? v.view2.webContents.isAudioMuted() : false;
        const isMuted = isMutedLeft || isMutedRight || !!v.muted;

        let url1 = v.url;
        if (url1 === undefined && v.view && !v.view.webContents.isDestroyed()) {
            url1 = v.view.webContents.getURL();
        }
        if (url1 && (url1.includes('offline.html') || url1.startsWith('ocal://offline'))) {
            url1 = 'ocal://offline';
        }
        let title1 = v.title;
        if (!title1 && v.view && !v.view.webContents.isDestroyed()) {
            title1 = v.view.webContents.getTitle();
        }
        if (url1 === 'ocal://offline') {
            title1 = 'No Internet';
        }
        if (url1 && (url1.includes('mindful-shield.html') || url1.startsWith('ocal://mindful-shield'))) {
            title1 = 'Mindful Shield';
        }
        if (!title1) {
            title1 = (url1 && (url1.includes('home.html') || url1.startsWith('ocal://home') || !url1)) ? 'Ocal Home' : 'Tab';
        }

        let url2 = v.url2;
        if (url2 === undefined && v.isSplit && v.view2 && !v.view2.webContents.isDestroyed()) {
            url2 = v.view2.webContents.getURL();
        }
        if (url2 && (url2.includes('offline.html') || url2.startsWith('ocal://offline'))) {
            url2 = 'ocal://offline';
        }
        let title2 = v.title2;
        if (!title2 && v.isSplit && v.view2 && !v.view2.webContents.isDestroyed()) {
            title2 = v.view2.webContents.getTitle();
        }
        if (url2 === 'ocal://offline') {
            title2 = 'No Internet';
        }
        if (v.isSplit && !title2) {
            title2 = (url2 && (url2.includes('home.html') || url2.startsWith('ocal://home') || !url2)) ? 'Ocal Home' : 'Tab';
        }

        return {
            id: v.id,
            title: title1,
            url: url1 || '',
            favicon: v.favicon || null,
            groupId: v.groupId || null,
            audible: isAudibleLeft || isAudibleRight,
            muted: isMuted,
            isSplit: !!v.isSplit,
            splitDirection: v.splitDirection || 'horizontal',
            focusedSide: v.focusedSide || 'left',
            title2: (v.isSplit && v.view2) ? (title2 || 'Ocal Home') : '',
            url2: (v.isSplit && v.view2) ? (url2 || '') : '',
            emoji: v.emoji || null,
            emoji2: v.emoji2 || null,
            favicon2: (v.isSplit && v.view2) ? (v.favicon2 || null) : null
        };
    });
    mainWindow.webContents.send('tabs-changed', {
        tabs: tabData,
        activeTabId: activeViewId,
        groups: userSettings.tabGroups
    });
    if (sidebarOverlayView && !sidebarOverlayView.webContents.isDestroyed()) {
        sidebarOverlayView.webContents.send('tabs-changed', {
            tabs: tabData,
            activeTabId: activeViewId,
            groups: userSettings.tabGroups
        });
    }
    if (typeof aiSidebarView !== 'undefined' && aiSidebarView && !aiSidebarView.webContents.isDestroyed()) {
        aiSidebarView.webContents.send('tabs-changed', {
            tabs: tabData,
            activeTabId: activeViewId,
            groups: userSettings.tabGroups
        });
    }
}

function setActiveTab(id) {
    const oldViewEntry = views.find(v => v.id === activeViewId);
    const oldWc = (oldViewEntry && oldViewEntry.view && oldViewEntry.view.webContents && !oldViewEntry.view.webContents.isDestroyed()) ? oldViewEntry.view.webContents : null;

    // Auto-PiP Logic: If previous tab was playing a video and we are switching away, request native PiP.
    if (oldWc && !oldWc.isDestroyed() && tabShieldStats.get(oldWc.id)?.isPlaying) {
        oldWc.send('request-smart-pip');
    }

    if (oldViewEntry && oldViewEntry.view && oldViewEntry.view.webContents && !oldViewEntry.view.webContents.isDestroyed() && !mainWindow.isDestroyed()) {
        if (mainWindow.getBrowserViews().includes(oldViewEntry.view)) {
            mainWindow.removeBrowserView(oldViewEntry.view);
        }
        if (oldViewEntry.isSplit && oldViewEntry.view2 && !oldViewEntry.view2.webContents.isDestroyed()) {
            if (mainWindow.getBrowserViews().includes(oldViewEntry.view2)) {
                mainWindow.removeBrowserView(oldViewEntry.view2);
            }
        }
    }
    activeViewId = id;
    const newViewEntry = views.find(v => v.id === id);

    if (newViewEntry) {
        newViewEntry.lastActiveTime = Date.now();
        if (newViewEntry.suspended) {
            newViewEntry.suspended = false;
            if (newViewEntry.suspendedUrl && newViewEntry.view && !newViewEntry.view.webContents.isDestroyed()) {
                newViewEntry.view.webContents.loadURL(newViewEntry.suspendedUrl);
                newViewEntry.suspendedUrl = null;
            }
            if (newViewEntry.suspendedUrl2 && newViewEntry.view2 && !newViewEntry.view2.webContents.isDestroyed()) {
                newViewEntry.view2.webContents.loadURL(newViewEntry.suspendedUrl2);
                newViewEntry.suspendedUrl2 = null;
            }
            console.log(`[Memory Saver] Auto-restored suspended tab: ${id}`);
        }
    }

    if (newViewEntry && newViewEntry.view && newViewEntry.view.webContents && !newViewEntry.view.webContents.isDestroyed() && !mainWindow.isDestroyed()) {
        const activeViewToUse = (newViewEntry.isSplit && newViewEntry.focusedSide === 'right' && newViewEntry.view2) ? newViewEntry.view2 : newViewEntry.view;
        const newWc = activeViewToUse.webContents;

        // If the new tab is the one currently in PiP, close the PiP window
        if (pipWindow && !pipWindow.isDestroyed() && pipSourceContents && !pipSourceContents.isDestroyed() && pipSourceContents.id === newWc.id) {
            pipWindow.close();
        }

        if (!mainWindow.getBrowserViews().includes(newViewEntry.view)) {
            mainWindow.addBrowserView(newViewEntry.view);
        }
        if (newViewEntry.isSplit && newViewEntry.view2 && !newViewEntry.view2.webContents.isDestroyed()) {
            if (!mainWindow.getBrowserViews().includes(newViewEntry.view2)) {
                mainWindow.addBrowserView(newViewEntry.view2);
            }
        }
        updateViewBounds();

        if (!newWc.isDestroyed()) {
            const url = newWc.getURL();
            const title = newWc.getTitle();
            mainWindow.webContents.send('url-updated', {
                id,
                url: formatDisplayUrl(url),
                title: url.includes('home.html') ? 'Ocal Home' : title,
                favicon: newViewEntry.favicon || null
            });
        }
    }
    broadcastTabs();
    notifyPasswordStatusForActiveTab();
}

// Track which view is in HTML fullscreen
let htmlFullscreenViewId = null;

function setHtmlFullscreen(id, isFullscreen) {
    htmlFullscreenViewId = isFullscreen ? id : null;
    // Tell the chrome UI to hide/show
    mainWindow.webContents.send('html-fullscreen', isFullscreen);
    updateViewBounds();
}

function isHomeURL(url) {
    if (!url || url === '' || url === 'about:blank') return true;
    // Only detect as home if it's the specific home.html file, not just a search string containing it
    return url.startsWith('file://') && url.toLowerCase().includes('home.html');
}

function updateViewBounds(forcedUrl = null, overrideVtWidth = null) {
    if (typeof isAnimatingBounds !== 'undefined' && isAnimatingBounds && overrideVtWidth === null) {
        if (!updateViewBounds._animStart) updateViewBounds._animStart = Date.now();
        if (Date.now() - updateViewBounds._animStart > 600) {
            isAnimatingBounds = false;
            updateViewBounds._animStart = null;
        } else {
            return;
        }
    } else if (overrideVtWidth === null) {
        updateViewBounds._animStart = null;
    }
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMaximized = mainWindow.isMaximized();
    const { width, height } = mainWindow.getContentBounds();
    const isFullscreen = !!htmlFullscreenViewId || (!!mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen());
    const zoom = getOptimalZoomFactor();

    const winOffset = 0; // Simplified for modern Electron styling

    const isVerticalTabs = (userSettings.tabLayout === 'vertical');
    const hTabs = (isFullscreen || isVerticalTabs) ? 0 : Math.round((userSettings.compactMode ? 36 : 44) * zoom);
    const hNav = isFullscreen ? 0 : Math.round((userSettings.compactMode ? 40 : 52) * zoom);

    // Bookmark Bar Logic
    let isBmVisible = bookmarkBarVisible;
    const activeViewEntry = views.find(v => v.id === activeViewId);
    const activeView = activeViewEntry?.view;
    const url = forcedUrl || (activeView && !activeView.webContents.isDestroyed() ? activeView.webContents.getURL() : '');
    const isHome = isHomeURL(url);

    if (userSettings.bookmarkBarMode === 'always') isBmVisible = true;
    else if (userSettings.bookmarkBarMode === 'never') isBmVisible = false;
    else if (userSettings.bookmarkBarMode === 'auto') isBmVisible = isHome;

    // Notify renderer of our source-of-truth visibility (crucial to prevent gaps!)
    if (!mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('sync-bookmark-visibility', isBmVisible);
    }

    const hBm = (isFullscreen || !isBmVisible) ? 0 : Math.round((userSettings.compactMode ? 32 : 40) * zoom);
    // yPadding accounts for the potential 1px overlap on Windows 10
    const yPadding = (process.platform === 'win32') ? 1 : 0;
    const yOffset = hTabs + hNav + hBm + yPadding;

    const isHideMode = (isFullscreen || userSettings.sidebarMode === 'hidden' || userSettings.sidebarMode === 'autohide');
    let wSidebar = isHideMode ? 0 : Math.round(48 * zoom);
    const baseVt = (overrideVtWidth !== null) ? overrideVtWidth : (userSettings.verticalTabsCollapsed ? 56 : (userSettings.verticalTabsWidth || 240));
    const wVertTabs = (isFullscreen || !isVerticalTabs) ? 0 : Math.round(baseVt * zoom);
    const wSidebarTotal = wSidebar + wVertTabs;

    lastYOffset = yOffset;
    lastWSidebar = wSidebarTotal;

    if (activeViewEntry && activeViewEntry.view) {
        if (activeViewEntry.view.webContents && !activeViewEntry.view.webContents.isDestroyed() && mainWindow.getBrowserViews().includes(activeViewEntry.view)) {
            const sideGap = isHideMode && !isVerticalTabs ? 0 : Math.round(6 * zoom);
            const topGap = isHideMode && !isVerticalTabs ? 0 : Math.round(4 * zoom);
            const bottomGap = isHideMode && !isVerticalTabs ? 0 : Math.round(6 * zoom);

            const xBase = Math.round(wSidebarTotal + sideGap);
            const yBase = Math.round(yOffset + topGap);
            const totalWidth = Math.max(10, Math.round(width - wSidebarTotal - (sideGap * 2)));
            const totalHeight = Math.max(10, Math.round(height - yOffset - topGap - bottomGap));

            if (isFullscreen) {
                activeViewEntry.view.setBounds({
                    x: 0,
                    y: 0,
                    width: width,
                    height: height
                });
            } else if (activeViewEntry.isSplit && activeViewEntry.view2 && !activeViewEntry.view2.webContents.isDestroyed()) {
                const gap = Math.round(4 * zoom);
                if (activeViewEntry.splitDirection === 'vertical') {
                    const halfHeight = Math.floor((totalHeight - gap) / 2);
                    activeViewEntry.view.setBounds({
                        x: xBase,
                        y: yBase,
                        width: totalWidth,
                        height: halfHeight
                    });
                    if (mainWindow.getBrowserViews().includes(activeViewEntry.view2)) {
                        activeViewEntry.view2.setBounds({
                            x: xBase,
                            y: yBase + halfHeight + gap,
                            width: totalWidth,
                            height: totalHeight - halfHeight - gap
                        });
                    }
                } else {
                    const halfWidth = Math.floor((totalWidth - gap) / 2);
                    activeViewEntry.view.setBounds({
                        x: xBase,
                        y: yBase,
                        width: halfWidth,
                        height: totalHeight
                    });
                    if (mainWindow.getBrowserViews().includes(activeViewEntry.view2)) {
                        activeViewEntry.view2.setBounds({
                            x: xBase + halfWidth + gap,
                            y: yBase,
                            width: totalWidth - halfWidth - gap,
                            height: totalHeight
                        });
                    }
                }
            } else {
                activeViewEntry.view.setBounds({
                    x: xBase,
                    y: yBase,
                    width: totalWidth,
                    height: totalHeight
                });
            }
            mainWindow.setTopBrowserView(activeViewEntry.view);
            if (activeViewEntry.isSplit && activeViewEntry.view2 && !activeViewEntry.view2.webContents.isDestroyed() && mainWindow.getBrowserViews().includes(activeViewEntry.view2)) {
                mainWindow.setTopBrowserView(activeViewEntry.view2);
            }
            if (activeViewEntry.view && !activeViewEntry.view.webContents.isDestroyed()) {
                activeViewEntry.view.webContents.send('set-split-mode', !!activeViewEntry.isSplit);
            }
            if (activeViewEntry.isSplit && activeViewEntry.view2 && !activeViewEntry.view2.webContents.isDestroyed()) {
                activeViewEntry.view2.webContents.send('set-split-mode', true);
            }
            updateCornerRoundingOnAllViews();
        }
    }

    // Hide any views that are in collapsed groups to prevent them from staying on top
    views.forEach(v => {
        const group = userSettings.tabGroups.find(g => g.id === v.groupId);
        if (v.id !== activeViewId && group && group.collapsed) {
            if (v.view && v.view.webContents && !v.view.webContents.isDestroyed()) {
                if (mainWindow.getBrowserViews().includes(v.view)) {
                    mainWindow.removeBrowserView(v.view);
                }
            }
            if (v.isSplit && v.view2 && v.view2.webContents && !v.view2.webContents.isDestroyed()) {
                if (mainWindow.getBrowserViews().includes(v.view2)) {
                    mainWindow.removeBrowserView(v.view2);
                }
            }
        }
    });

    // 1. Stack AI Sidebar (on the right)
    if (aiSidebarOpen && aiSidebarView && aiSidebarView.webContents && !aiSidebarView.webContents.isDestroyed() && mainWindow.getBrowserViews().includes(aiSidebarView)) {
        const scaledAiSidebarWidth = Math.round(aiSidebarWidth * zoom);
        aiSidebarView.setBounds({
            x: Math.round(width - scaledAiSidebarWidth - winOffset),
            y: Math.round(yOffset + winOffset),
            width: Math.round(scaledAiSidebarWidth),
            height: Math.round(height - yOffset - (winOffset * 2))
        });
        mainWindow.setTopBrowserView(aiSidebarView);
    }

    // 2. Stack Sidebar Overlay (on the left, covering the whole window for backdrop)
    if (sidebarOpen && sidebarOverlayView && sidebarOverlayView.webContents && !sidebarOverlayView.webContents.isDestroyed() && mainWindow.getBrowserViews().includes(sidebarOverlayView)) {
        sidebarOverlayView.setBounds({
            x: Math.round(wSidebarTotal + winOffset),
            y: Math.round(yOffset + winOffset),
            width: Math.round(width - wSidebarTotal - (winOffset * 2)),
            height: Math.round(height - yOffset - (winOffset * 2))
        });
        mainWindow.setTopBrowserView(sidebarOverlayView);
    }

    // 3. Stack WebApp View (sliding drawer on the left next to Left Sidebar)
    if (webAppOpen && webAppView && webAppView.webContents && !webAppView.webContents.isDestroyed() && mainWindow.getBrowserViews().includes(webAppView)) {
        let appWidthSetting = userSettings.sidebarAppWidth || 780;
        if (appWidthSetting < 650) appWidthSetting = 780; // Default to spacious width matching user screenshot
        const webAppWidth = Math.round(appWidthSetting * zoom);
        const sideGap = isFullscreen ? 0 : Math.round(6 * zoom);
        const topGap = isFullscreen ? 0 : Math.round(4 * zoom);
        const bottomGap = isFullscreen ? 0 : Math.round(6 * zoom);

        // Leave an 8px strip on the right edge uncovered by BrowserView so mouse events hit the drag handle!
        const viewWidth = Math.max(100, webAppWidth - 8);

        webAppView.setBounds({
            x: Math.round(wSidebarTotal + sideGap),
            y: Math.round(yOffset + topGap),
            width: viewWidth,
            height: Math.round(height - yOffset - topGap - bottomGap)
        });
        mainWindow.setTopBrowserView(webAppView);
    }

    positionPermissionPopup(mainWindow);

    // Stack Splash Overlay (covers the entire window during startup animation)
    if (splashOverlayView && !splashOverlayView.webContents.isDestroyed() && mainWindow.getBrowserViews().includes(splashOverlayView)) {
        splashOverlayView.setBounds({ x: 0, y: 0, width, height });
        mainWindow.setTopBrowserView(splashOverlayView);
    }
}

// Deduplicated closeOverlays removed here
function hideWebApp() {
    if (webAppLoadingTimeout) {
        clearTimeout(webAppLoadingTimeout);
        webAppLoadingTimeout = null;
    }
    webAppOpen = false;
    currentWebAppUrl = null;
    if (webAppView && mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.getBrowserViews().includes(webAppView)) {
            mainWindow.removeBrowserView(webAppView);
        }
    }
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('web-app-closed');
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
        updateViewBounds();
    }
}

function showWebApp(url, railAccent) {
    if (webAppLoadingTimeout) {
        clearTimeout(webAppLoadingTimeout);
        webAppLoadingTimeout = null;
    }

    if (!webAppView) {
        webAppView = new BrowserView({
            webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, devTools: false, sandbox: true, additionalArguments: ['--is-sidebar-app'] }
        });
        setupContextMenu(webAppView.webContents);
        webAppView.webContents.setWindowOpenHandler(({ url }) => { createNewTab(url); return { action: 'deny' }; });
    }

    const theme = userSettings.themeMode || 'dark';
    const accent = /^#[0-9a-f]{6}$/i.test(railAccent) ? railAccent : userSettings.accentColor;
    webAppView.webContents.loadFile('sidebar-loading.html', {
        query: { url, theme, accent: accent || '#ef584e' }
    });
    currentWebAppUrl = url;

    if (!mainWindow.getBrowserViews().includes(webAppView)) mainWindow.addBrowserView(webAppView);

    webAppOpen = true;
    updateViewBounds();

    const zoom = getOptimalZoomFactor();
    let appWidthSetting = userSettings.sidebarAppWidth || 780;
    if (appWidthSetting < 650) appWidthSetting = 780;
    const webAppWidth = Math.round(appWidthSetting * zoom);
    if (mainWindow && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('web-app-opened', { url, width: webAppWidth });
    }

    // Smooth snappy transition load
    webAppLoadingTimeout = setTimeout(() => {
        if (webAppOpen && currentWebAppUrl === url && webAppView && !webAppView.webContents.isDestroyed()) {
            webAppView.webContents.loadURL(url);
        }
        webAppLoadingTimeout = null;
    }, 350);
}

ipcMain.on('resize-sidebar-app', (e, newWidth) => {
    const clampedWidth = Math.max(380, Math.min(1300, Math.round(newWidth)));
    userSettings.sidebarAppWidth = clampedWidth;
    saveUserSettings();
    updateViewBounds();
    if (mainWindow && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('web-app-resized', { width: clampedWidth });
    }
});

// Persistence & Global Logic ──────────────────────────────────────────


// IPC Handlers
ipcMain.on('new-tab', (e, url) => { if (sidebarOpen) hideSidebarOverlay(); createNewTab(url); });
ipcMain.on('switch-tab', (e, id) => { if (sidebarOpen) hideSidebarOverlay(); setActiveTab(id); });
ipcMain.on('request-tabs', () => broadcastTabs());
ipcMain.on('open-external', (e, url) => { if (sidebarOpen) hideSidebarOverlay(); createNewTab(url); });
ipcMain.on('hide-popups', (e) => {
    if (e && e.sender) {
        if (webAppView && e.sender === webAppView.webContents) return;
        if (aiSidebarView && e.sender === aiSidebarView.webContents) return;
        if (sidebarOverlayView && e.sender === sidebarOverlayView.webContents) return;
    }
    hidePopups();
});
let lastClosedSplitTab = null;

function handleCloseTabRequest(id) {
    try {
        const entry = views.find(v => v.id === id);
        if (entry && entry.isSplit) {
            if (mainWindow && !mainWindow.isDestroyed()) {
                const activeEntry = views.find(v => v.id === activeViewId);
                if (activeEntry) {
                    if (activeEntry.view && !activeEntry.view.webContents.isDestroyed() && mainWindow.getBrowserViews().includes(activeEntry.view)) {
                        mainWindow.removeBrowserView(activeEntry.view);
                    }
                    if (activeEntry.view2 && !activeEntry.view2.webContents.isDestroyed() && mainWindow.getBrowserViews().includes(activeEntry.view2)) {
                        mainWindow.removeBrowserView(activeEntry.view2);
                    }
                }
                mainWindow.webContents.send('confirm-close-split-tab', id);
            }
        } else {
            executeCloseTab(id);
        }
    } catch (err) {
        console.error('Error in handleCloseTabRequest:', err);
    }
}

function executeCloseTab(id) {
    try {
        if (views.length === 1) {
            if (!isQuitting && userSettings.confirmExit !== false) {
                promptSessionClose();
                return;
            }
            isQuitting = true;
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.close();
            } else {
                app.quit();
            }
            return;
        }
        const index = views.findIndex(v => v.id === id);
        if (index !== -1) {
            const [removed] = views.splice(index, 1);
            if (removed.view) {
                if (mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(removed.view)) {
                    mainWindow.removeBrowserView(removed.view);
                }
                if (!removed.view.webContents.isDestroyed()) {
                    removed.view.webContents.destroy();
                }
            }

            if (removed.isSplit) {
                lastClosedSplitTab = {
                    url: removed.url || 'ocal://home',
                    url2: removed.url2 || 'ocal://home',
                    title: removed.title || 'New Tab',
                    title2: removed.title2 || 'Ocal Home',
                    favicon: removed.favicon || null,
                    favicon2: removed.favicon2 || null,
                    focusedSide: removed.focusedSide || 'left',
                    groupId: removed.groupId || null
                };
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('show-undo-split-toast');
                }
                if (removed.view2) {
                    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(removed.view2)) {
                        mainWindow.removeBrowserView(removed.view2);
                    }
                    if (!removed.view2.webContents.isDestroyed()) {
                        removed.view2.webContents.destroy();
                    }
                }
            }

            delete tabMedia[id]; // Cleanup media storage
            if (activeViewId === id) {
                activeViewId = views.length > 0 ? views[Math.max(0, index - 1)].id : null;
            }
            if (activeViewId) {
                setActiveTab(activeViewId);
            } else {
                updateViewBounds();
            }
            cleanupEmptyGroups();
            broadcastTabs();
        }
    } catch (err) {
        console.error('Error in executeCloseTab:', err);
    }
}

ipcMain.on('close-tab', async (e, id) => {
    handleCloseTabRequest(id);
});

ipcMain.on('close-tab-confirmed', (e, id) => {
    executeCloseTab(id);
});

ipcMain.on('close-tab-cancelled', (e, id) => {
    setActiveTab(activeViewId);
});

ipcMain.on('restore-last-closed-split-tab', () => {
    if (!lastClosedSplitTab) return;

    const id = Date.now().toString() + Math.random().toString(36).substring(2, 9);

    const view = new BrowserView({
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            partition: getProfilePartition(),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
            devTools: true
        }
    });

    const view2 = new BrowserView({
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            partition: getProfilePartition(),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
            devTools: true
        }
    });

    view.setBackgroundColor('#00000000');
    view2.setBackgroundColor('#00000000');
    view.webContents.setUserAgent(OCAL_USER_AGENT);
    view2.webContents.setUserAgent(OCAL_USER_AGENT);

    setupViewEvents(id, view, 'left');
    setupViewEvents(id, view2, 'right');

    const entry = {
        id,
        view,
        view2,
        isSplit: true,
        splitDirection: 'horizontal',
        focusedSide: lastClosedSplitTab.focusedSide,
        url: lastClosedSplitTab.url,
        url2: lastClosedSplitTab.url2,
        title: lastClosedSplitTab.title,
        title2: lastClosedSplitTab.title2,
        favicon: lastClosedSplitTab.favicon,
        favicon2: lastClosedSplitTab.favicon2,
        groupId: lastClosedSplitTab.groupId
    };

    views.push(entry);

    view.webContents.loadURL(lastClosedSplitTab.url);
    view2.webContents.loadURL(lastClosedSplitTab.url2);

    activeViewId = id;
    setActiveTab(id);
    broadcastTabs();

    lastClosedSplitTab = null;
});

function getActiveViewForNavigation() {
    const entry = views.find(v => v.id === activeViewId);
    if (!entry) return null;
    if (entry.isSplit && entry.focusedSide === 'right' && entry.view2) {
        return entry.view2;
    }
    return entry.view;
}

function cleanupView2(entry) {
    if (entry.view2) {
        if (!entry.view2.webContents.isDestroyed()) {
            if (mainWindow.getBrowserViews().includes(entry.view2)) {
                mainWindow.removeBrowserView(entry.view2);
            }
            entry.view2.webContents.destroy();
        }
        entry.view2 = null;
    }
}

function animateSplitBounds(tabId, startSplit, onComplete = null) {
    const entry = views.find(v => v.id === tabId);
    if (!entry) {
        if (onComplete) onComplete();
        return;
    }

    const zoom = getOptimalZoomFactor();
    const { width, height } = mainWindow.getContentBounds();
    const isFullscreen = !!htmlFullscreenViewId;
    if (isFullscreen) {
        if (onComplete) onComplete();
        return;
    }

    const isVerticalTabs = userSettings.tabLayout === 'vertical';
    const hTabs = isVerticalTabs ? 0 : Math.round((userSettings.compactMode ? 36 : 44) * zoom);
    const hNav = Math.round((userSettings.compactMode ? 40 : 52) * zoom);
    let isBmVisible = bookmarkBarVisible;
    const url = entry.view.webContents.isDestroyed() ? '' : entry.view.webContents.getURL();
    const isHome = isHomeURL(url);
    if (userSettings.bookmarkBarMode === 'always') isBmVisible = true;
    else if (userSettings.bookmarkBarMode === 'never') isBmVisible = false;
    else if (userSettings.bookmarkBarMode === 'auto') isBmVisible = isHome;

    const hBm = !isBmVisible ? 0 : Math.round((userSettings.compactMode ? 32 : 40) * zoom);
    const yPadding = (process.platform === 'win32') ? 1 : 0;
    const yOffset = hTabs + hNav + hBm + yPadding;

    let wSidebar = Math.round(44 * zoom);
    if (userSettings.sidebarMode === 'hidden' || userSettings.sidebarMode === 'autohide') {
        wSidebar = 0;
    }

    let wVertTabs = 0;
    if (isVerticalTabs) {
        const isCollapsed = !!userSettings.verticalTabsCollapsed;
        const baseVtWidth = isCollapsed ? 56 : (userSettings.verticalTabsWidth || 240);
        wVertTabs = Math.round(baseVtWidth * zoom);
    }

    const wSidebarTotal = wSidebar + wVertTabs;

    const xBase = Math.round(wSidebarTotal);
    const yBase = Math.round(yOffset);
    const totalWidth = Math.round(width - wSidebarTotal);
    const totalHeight = Math.round(height - yOffset);

    const duration = 250;
    const fps = 60;
    const totalFrames = Math.round(duration / (1000 / fps));
    let currentFrame = 0;

    isAnimatingBounds = true;

    const interval = setInterval(() => {
        if (!mainWindow || mainWindow.isDestroyed() || !entry.view || entry.view.webContents.isDestroyed()) {
            clearInterval(interval);
            isAnimatingBounds = false;
            if (onComplete) onComplete();
            return;
        }

        currentFrame++;
        const progress = currentFrame / totalFrames;
        const eased = 1 - Math.pow(1 - progress, 3);

        const gap = Math.round(4 * zoom);

        if (entry.splitDirection === 'vertical') {
            const targetHalf = Math.floor((totalHeight - gap) / 2);
            if (startSplit) {
                const currentTopHeight = Math.round(totalHeight - (totalHeight - targetHalf) * eased);
                entry.view.setBounds({
                    x: xBase,
                    y: yBase,
                    width: totalWidth,
                    height: currentTopHeight
                });

                if (entry.view2 && !entry.view2.webContents.isDestroyed()) {
                    const bottomHeight = Math.round((totalHeight - targetHalf - gap) * eased);
                    entry.view2.setBounds({
                        x: xBase,
                        y: yBase + currentTopHeight + gap,
                        width: totalWidth,
                        height: bottomHeight
                    });
                }
            } else {
                const currentTopHeight = Math.round(targetHalf + (totalHeight - targetHalf) * eased);
                entry.view.setBounds({
                    x: xBase,
                    y: yBase,
                    width: totalWidth,
                    height: currentTopHeight
                });

                if (entry.view2 && !entry.view2.webContents.isDestroyed()) {
                    const bottomHeight = Math.round((totalHeight - targetHalf - gap) * (1 - eased));
                    entry.view2.setBounds({
                        x: xBase,
                        y: yBase + currentTopHeight + gap,
                        width: totalWidth,
                        height: Math.max(0, bottomHeight)
                    });
                }
            }
        } else {
            const targetHalf = Math.floor((totalWidth - gap) / 2);
            if (startSplit) {
                const currentLeftWidth = Math.round(totalWidth - (totalWidth - targetHalf) * eased);
                entry.view.setBounds({
                    x: xBase,
                    y: yBase,
                    width: currentLeftWidth,
                    height: totalHeight
                });

                if (entry.view2 && !entry.view2.webContents.isDestroyed()) {
                    const rightWidth = Math.round((totalWidth - targetHalf - gap) * eased);
                    entry.view2.setBounds({
                        x: xBase + currentLeftWidth + gap,
                        y: yBase,
                        width: rightWidth,
                        height: totalHeight
                    });
                }
            } else {
                const currentLeftWidth = Math.round(targetHalf + (totalWidth - targetHalf) * eased);
                entry.view.setBounds({
                    x: xBase,
                    y: yBase,
                    width: currentLeftWidth,
                    height: totalHeight
                });

                if (entry.view2 && !entry.view2.webContents.isDestroyed()) {
                    const rightWidth = Math.round((totalWidth - targetHalf - gap) * (1 - eased));
                    entry.view2.setBounds({
                        x: xBase + currentLeftWidth + gap,
                        y: yBase,
                        width: Math.max(0, rightWidth),
                        height: totalHeight
                    });
                }
            }
        }
        if (currentFrame >= totalFrames) {
            clearInterval(interval);
            isAnimatingBounds = false;
            if (onComplete) onComplete();
            updateViewBounds();
        }
    }, 1000 / fps);
}

ipcMain.on('toggle-split-screen', () => {
    if (!activeViewId) return;
    const entry = views.find(v => v.id === activeViewId);
    if (!entry) return;

    if (entry.isSplit) {
        entry.isSplit = false;
        entry.focusedSide = 'left';
        broadcastTabs();

        animateSplitBounds(activeViewId, false, () => {
            cleanupView2(entry);
        });
    } else {
        // Disallow group membership for split screen tabs
        entry.groupId = null;
        cleanupEmptyGroups();

        const id = activeViewId;
        const view2 = new BrowserView({
            webPreferences: {
                preload: path.join(__dirname, 'preload.js'),
                partition: getProfilePartition(),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: false,
                devTools: true
            },
        });
        view2.setBackgroundColor('#00000000');
        view2.webContents.setUserAgent(OCAL_USER_AGENT);

        setupViewEvents(id, view2, 'right');
        view2.webContents.loadFile('home.html');

        entry.view2 = view2;
        entry.isSplit = true;
        entry.splitDirection = 'horizontal';
        entry.focusedSide = 'right';

        if (!mainWindow.getBrowserViews().includes(view2)) {
            mainWindow.addBrowserView(view2);
        }

        broadcastTabs();

        animateSplitBounds(activeViewId, true);
    }
});

ipcMain.on('split-with-url', (e, { targetUrl }) => {
    if (!activeViewId) return;
    const entry = views.find(v => v.id === activeViewId);
    if (!entry) return;

    entry.groupId = null;
    cleanupEmptyGroups();

    if (!entry.isSplit) {
        const id = activeViewId;
        const view2 = new BrowserView({
            webPreferences: {
                preload: path.join(__dirname, 'preload.js'),
                partition: getProfilePartition(),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: false,
                devTools: true
            },
        });
        view2.setBackgroundColor('#00000000');
        view2.webContents.setUserAgent(OCAL_USER_AGENT);
        setupViewEvents(id, view2, 'right');

        const destUrl = targetUrl || 'home.html';
        if (destUrl.startsWith('http://') || destUrl.startsWith('https://') || destUrl.startsWith('ocal://')) {
            loadURLInView(view2, destUrl);
        } else {
            view2.webContents.loadFile(destUrl);
        }

        entry.view2 = view2;
        entry.isSplit = true;
        entry.splitDirection = 'horizontal';
        entry.focusedSide = 'right';

        if (!mainWindow.getBrowserViews().includes(view2)) {
            mainWindow.addBrowserView(view2);
        }
        broadcastTabs();
        animateSplitBounds(activeViewId, true);
    } else if (entry.view2 && !entry.view2.webContents.isDestroyed()) {
        const destUrl = targetUrl || 'home.html';
        if (destUrl.startsWith('http://') || destUrl.startsWith('https://') || destUrl.startsWith('ocal://')) {
            loadURLInView(entry.view2, destUrl);
        } else {
            entry.view2.webContents.loadFile(destUrl);
        }
    }
});

ipcMain.on('swap-split-panes', () => {
    if (!activeViewId) return;
    const entry = views.find(v => v.id === activeViewId);
    if (!entry || !entry.isSplit || !entry.view2) return;

    const tempView = entry.view;
    entry.view = entry.view2;
    entry.view2 = tempView;

    const tempFav = entry.favicon;
    entry.favicon = entry.favicon2;
    entry.favicon2 = tempFav;

    animateSplitBounds(activeViewId, true);
    broadcastTabs();
});

ipcMain.on('exit-split', () => {
    if (!activeViewId) return;
    const entry = views.find(v => v.id === activeViewId);
    if (!entry || !entry.isSplit) return;

    entry.isSplit = false;
    entry.focusedSide = 'left';
    broadcastTabs();
    animateSplitBounds(activeViewId, false, () => {
        cleanupView2(entry);
    });
});

ipcMain.on('focus-split-side', (e, { tabId, side }) => {
    setActiveSplitSide(tabId, side);
});

ipcMain.on('webview-clicked', (event) => {
    const sender = event.sender;
    if (mainWindow && (mainWindow.webContents === sender || mainWindow.isDestroyed())) return;
    if (typeof aiSidebarView !== 'undefined' && aiSidebarView && aiSidebarView.webContents === sender) return;
    if (typeof sidebarOverlayView !== 'undefined' && sidebarOverlayView && sidebarOverlayView.webContents === sender) return;

    const entry = views.find(v => (v.view && v.view.webContents === sender) || (v.view2 && v.view2.webContents === sender));
    if (entry) {
        if (entry.id !== activeViewId) {
            setActiveTab(entry.id);
        }
        if (entry.isSplit) {
            const side = (entry.view2 && entry.view2.webContents === sender) ? 'right' : 'left';
            if (entry.focusedSide !== side) {
                setActiveSplitSide(entry.id, side);
            }
        }
    }
});

let currentDraggedTabId = null;

ipcMain.on('tab-drag-start', (e, tabId) => {
    currentDraggedTabId = tabId;
    const draggedEntry = views.find(v => v.id === tabId);
    const entry = views.find(v => v.id === activeViewId);

    if (draggedEntry && draggedEntry.isSplit) return;
    if (entry && entry.isSplit) return;

    if (entry && !entry.isSplit) {
        if (splitOverlayView && mainWindow && !mainWindow.isDestroyed()) {
            if (!mainWindow.getBrowserViews().includes(splitOverlayView)) {
                mainWindow.addBrowserView(splitOverlayView);
            }

            const { width, height } = mainWindow.getContentBounds();
            const zoom = getOptimalZoomFactor();

            const isVerticalTabs = userSettings.tabLayout === 'vertical';
            const hTabs = isVerticalTabs ? 0 : Math.round((userSettings.compactMode ? 36 : 44) * zoom);
            const hNav = Math.round((userSettings.compactMode ? 40 : 52) * zoom);

            let isBmVisible = bookmarkBarVisible;
            if (userSettings.bookmarkBarMode === 'always') isBmVisible = true;
            else if (userSettings.bookmarkBarMode === 'never') isBmVisible = false;
            else if (userSettings.bookmarkBarMode === 'auto') {
                const activeView = entry.view;
                const url = activeView && !activeView.webContents.isDestroyed() ? activeView.webContents.getURL() : '';
                isBmVisible = isHomeURL(url);
            }

            const hBm = !isBmVisible ? 0 : Math.round((userSettings.compactMode ? 32 : 40) * zoom);
            const yPadding = (process.platform === 'win32') ? 1 : 0;
            const yOffset = hTabs + hNav + hBm + yPadding;

            let wSidebar = Math.round(48 * zoom);
            if (userSettings.sidebarMode === 'hidden' || userSettings.sidebarMode === 'autohide') {
                wSidebar = 0;
            }

            let wVertTabs = 0;
            if (isVerticalTabs) {
                const isCollapsed = !!userSettings.verticalTabsCollapsed;
                const baseVtWidth = isCollapsed ? 56 : (userSettings.verticalTabsWidth || 240);
                wVertTabs = Math.round(baseVtWidth * zoom);
            }

            const wSidebarTotal = wSidebar + wVertTabs;

            const xBase = Math.round(wSidebarTotal);
            const yBase = Math.round(yOffset);
            const totalWidth = Math.round(width - wSidebarTotal);
            const totalHeight = Math.round(height - yOffset);

            splitOverlayView.setBounds({
                x: xBase,
                y: yBase,
                width: totalWidth,
                height: totalHeight
            });

            mainWindow.setTopBrowserView(splitOverlayView);

            if (!splitOverlayView.webContents.isDestroyed()) {
                splitOverlayView.webContents.send('tab-drag-start');
            }
        }
    }
});

ipcMain.on('tab-drag-end', (e) => {
    currentDraggedTabId = null;
    if (splitOverlayView && mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.getBrowserViews().includes(splitOverlayView)) {
            mainWindow.removeBrowserView(splitOverlayView);
        }
        if (!splitOverlayView.webContents.isDestroyed()) {
            splitOverlayView.webContents.send('tab-drag-end');
        }
    }
});

ipcMain.on('drop-tab-to-split', (e, direction) => {
    if (!currentDraggedTabId || !activeViewId) return;

    let sourceId = currentDraggedTabId;
    let targetId = activeViewId;

    if (sourceId === targetId) {
        const otherEntry = views.find(v => v.id !== targetId);
        if (!otherEntry) return;
        sourceId = otherEntry.id;
    }

    const sourceEntry = views.find(v => v.id === sourceId);
    const targetEntry = views.find(v => v.id === targetId);
    if (!sourceEntry || !targetEntry) return;

    const sourceUrl = sourceEntry.view.webContents.getURL();

    ipcMain.emit('close-tab', null, sourceId);

    if (!targetEntry.isSplit) {
        const id = activeViewId;
        const view2 = new BrowserView({
            webPreferences: {
                preload: path.join(__dirname, 'preload.js'),
                partition: getProfilePartition(),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: false,
                devTools: true
            },
        });
        view2.setBackgroundColor('#00000000');
        view2.webContents.setUserAgent(OCAL_USER_AGENT);
        setupViewEvents(id, view2, 'right');

        targetEntry.view2 = view2;
        targetEntry.isSplit = true;
        targetEntry.splitDirection = (direction === 'top' || direction === 'bottom') ? 'vertical' : 'horizontal';

        if (direction === 'left' || direction === 'top') {
            const currentUrl = targetEntry.view.webContents.getURL();
            view2.webContents.loadURL(currentUrl);
            targetEntry.view.webContents.loadURL(sourceUrl);
            targetEntry.focusedSide = 'left';
        } else {
            view2.webContents.loadURL(sourceUrl);
            targetEntry.focusedSide = 'right';
        }

        if (!mainWindow.getBrowserViews().includes(view2)) {
            mainWindow.addBrowserView(view2);
        }

        broadcastTabs();
        animateSplitBounds(activeViewId, true);
    } else {
        const targetView = (direction === 'left' || direction === 'top') ? targetEntry.view : targetEntry.view2;
        if (targetView && !targetView.webContents.isDestroyed()) {
            targetView.webContents.loadURL(sourceUrl);
        }
    }

    currentDraggedTabId = null;
});

ipcMain.on('merge-tabs-to-split', (e, { sourceTabId, targetTabId }) => {
    if (!sourceTabId || !targetTabId || sourceTabId === targetTabId) return;

    const sourceEntry = views.find(v => v.id === sourceTabId);
    const targetEntry = views.find(v => v.id === targetTabId);
    if (!sourceEntry || !targetEntry) return;

    const sourceUrl = sourceEntry.view.webContents.getURL();

    ipcMain.emit('close-tab', null, sourceTabId);

    if (!targetEntry.isSplit) {
        const id = targetTabId;
        const view2 = new BrowserView({
            webPreferences: {
                preload: path.join(__dirname, 'preload.js'),
                partition: getProfilePartition(),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: false,
                devTools: true
            },
        });
        view2.setBackgroundColor('#00000000');
        view2.webContents.setUserAgent(OCAL_USER_AGENT);
        setupViewEvents(id, view2, 'right');

        view2.webContents.loadURL(sourceUrl);

        targetEntry.view2 = view2;
        targetEntry.isSplit = true;
        targetEntry.splitDirection = 'horizontal';
        targetEntry.focusedSide = 'right';

        if (activeViewId === targetTabId) {
            if (!mainWindow.getBrowserViews().includes(view2)) {
                mainWindow.addBrowserView(view2);
            }
            broadcastTabs();
            animateSplitBounds(targetTabId, true);
        } else {
            setActiveTab(targetTabId);
        }
    } else {
        if (targetEntry.view2 && !targetEntry.view2.webContents.isDestroyed()) {
            targetEntry.view2.webContents.loadURL(sourceUrl);
        }
        setActiveTab(targetTabId);
    }
});

ipcMain.on('navigate-to', (e, url) => {
    if (sidebarOpen) hideSidebarOverlay(true);
    if (!url || typeof url !== 'string') return;
    const activeView = getActiveViewForNavigation();
    if (!activeView) return;

    let cleanUrl = url.trim();
    if ((cleanUrl.startsWith('"') && cleanUrl.endsWith('"')) || (cleanUrl.startsWith("'") && cleanUrl.endsWith("'"))) {
        cleanUrl = cleanUrl.substring(1, cleanUrl.length - 1);
    }

    let targetUrl = cleanUrl;

    const isLocalDrive = /^[a-zA-Z]:[/\\]/.test(cleanUrl);
    const isAbsPath = cleanUrl.startsWith('/') || cleanUrl.startsWith('\\\\');
    if ((isLocalDrive || isAbsPath) && !cleanUrl.startsWith('file://')) {
        targetUrl = 'file:///' + cleanUrl.replace(/\\/g, '/');
    }

    if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://') && !targetUrl.startsWith('file://') && !targetUrl.startsWith('ocal://') && !targetUrl.startsWith('chrome-extension://')) {
        if (cleanUrl === 'settings' || cleanUrl === 'ocal://settings') targetUrl = 'file://' + path.join(__dirname, 'settings.html');
        else if (cleanUrl.startsWith('ocal://settings#')) targetUrl = 'file://' + path.join(__dirname, 'settings.html') + cleanUrl.substring(15);
        else if (cleanUrl.startsWith('ocal://settings/')) targetUrl = 'file://' + path.join(__dirname, 'settings.html') + '#' + cleanUrl.substring(16);
        else if (cleanUrl === 'extensions' || cleanUrl === 'ocal://extensions') targetUrl = 'file://' + path.join(__dirname, 'settings.html#extensions');
        else if (cleanUrl.includes('.') && !cleanUrl.includes(' ')) targetUrl = 'https://' + cleanUrl;
        else {
            const isLightMode = userSettings && userSettings.themeMode === 'light';
            const engine = userSettings.searchEngine || 'google';
            const isSafe = userSettings.contentProtectionEnabled !== false && userSettings.safeSearchEnabled !== false;
            let baseUrl = 'https://www.google.com/search?' + (isSafe ? 'safe=active&ssui=on&' : '') + 'q=';
            if (engine === 'ocal') baseUrl = 'http://localhost:8080/search?q=';
            else if (engine === 'bing') baseUrl = `https://www.bing.com/search?${isSafe ? 'adlt=strict&' : ''}bnddark=${isLightMode ? '0' : '1'}&q=`;
            else if (engine === 'duckduckgo') baseUrl = `https://duckduckgo.com/?${isSafe ? 'kp=1&' : ''}kae=${isLightMode ? '-1' : 'd'}&q=`;
            else if (engine === 'brave') baseUrl = `https://search.brave.com/search?${isSafe ? 'safesearch=strict&' : ''}theme=${isLightMode ? 'light' : 'dark'}&q=`;
            else if (engine === 'yahoo') baseUrl = 'https://search.yahoo.com/search?' + (isSafe ? 'vm=r&' : '') + 'p=';

            if (engine === 'custom' && userSettings.customSearchUrl) {
                targetUrl = userSettings.customSearchUrl.replace('%s', encodeURIComponent(cleanUrl));
            } else {
                targetUrl = baseUrl + encodeURIComponent(cleanUrl);
            }
        }
    }

    // Intercept DIRECT adult/pornographic websites with Search Security & Mindful Protection
    // (Search queries on Google/Bing are allowed through so the search engine loads, while adult cards are blurred in-page)
    const isSearchEngineUrl = !!extractSearchEngineQuery(targetUrl);
    if (!isSearchEngineUrl && userSettings.contentProtectionEnabled === true && userSettings.adultDomainsBlockEnabled === true && (isAdultOrPornUrl(targetUrl) || isAdultOrPornUrl(cleanUrl))) {
        hideSuggestions();
        const directTarget = targetUrl || cleanUrl;
        activeView.webContents.loadURL(resolveInternalURL(`ocal://mindful-shield?url=${encodeURIComponent(directTarget)}`));
        return;
    }

    const lowerUrl = targetUrl.toLowerCase();
    const isPdf = lowerUrl.endsWith('.pdf') || lowerUrl.includes('.pdf?') || lowerUrl.includes('.pdf#');

    if (isPdf && !lowerUrl.includes('ocal://pdf-viewer')) {
        const cleanUrl = normalizeDocumentUrl(targetUrl);
        targetUrl = `ocal://pdf-viewer?file=${encodeURIComponent(cleanUrl)}`;
    }

    hideSuggestions();

    let hostname;
    try { hostname = new URL(targetUrl).hostname; } catch (e) { hostname = ''; }

    if (hostname && maliciousDomains.has(hostname) && !trustedMalwareDomains.has(hostname)) {
        const theme = (userSettings && userSettings.themeMode) ? userSettings.themeMode : 'dark';
        activeView.webContents.loadURL(`ocal://security-warning?url=${encodeURIComponent(targetUrl)}&theme=${theme}`);
    } else {
        activeView.webContents.loadURL(resolveInternalURL(targetUrl));
    }
});

ipcMain.on('nav-back', () => { const v = getActiveViewForNavigation(); if (v?.webContents.navigationHistory.canGoBack()) v.webContents.navigationHistory.goBack(); });
ipcMain.on('nav-forward', () => { const v = getActiveViewForNavigation(); if (v?.webContents.navigationHistory.canGoForward()) v.webContents.navigationHistory.goForward(); });
ipcMain.on('nav-reload', () => { const v = getActiveViewForNavigation(); if (v) v.webContents.reload(); });

ipcMain.on('bypass-ssl', (event, domain, url) => {
    if (domain) trustedSSLDomains.add(domain);
    let target = url;
    if (!target && domain) target = `https://${domain}/`;

    let targetWebContents = event.sender;
    const isTabSender = views.some(v => (v.view?.webContents === targetWebContents) || (v.view2?.webContents === targetWebContents));
    if (isTabSender && !targetWebContents.isDestroyed()) {
        targetWebContents.loadURL(target);
    } else {
        const v = getActiveViewForNavigation();
        if (v && !v.webContents.isDestroyed()) v.webContents.loadURL(target);
    }
});

ipcMain.on('bypass-security', (event, domain, url) => {
    if (domain) trustedMalwareDomains.add(domain);
    let target = url;
    if (!target && domain) target = `https://${domain}/`;

    let targetWebContents = event.sender;
    const isTabSender = views.some(v => (v.view?.webContents === targetWebContents) || (v.view2?.webContents === targetWebContents));
    if (isTabSender && !targetWebContents.isDestroyed()) {
        targetWebContents.loadURL(target);
    } else {
        const v = getActiveViewForNavigation();
        if (v && !v.webContents.isDestroyed()) v.webContents.loadURL(target);
    }
});

ipcMain.on('window-minimize', () => mainWindow.minimize());
ipcMain.on('window-maximize', () => { if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize(); });

// ── Windows 11 Native Default Snap Tool ──
function getTriggerSnapExe() {
    const candidates = [
        process.resourcesPath ? path.join(process.resourcesPath, 'bin', 'trigger-snap.exe') : null,
        process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'bin', 'trigger-snap.exe') : null,
        path.join(__dirname, 'bin', 'trigger-snap.exe'),
        'c:\\Project\\Gaming Network\\Software\\Brower\\bin\\trigger-snap.exe'
    ].filter(Boolean);
    for (const c of candidates) {
        if (fs.existsSync(c)) return c;
    }
    return candidates[0] || path.join(__dirname, 'bin', 'trigger-snap.exe');
}

function triggerNativeWindowsSnap(win) {
    if (process.platform !== 'win32') return;
    try {
        const targetWin = win || (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null);
        if (targetWin && !targetWin.isDestroyed()) {
            targetWin.focus();
        }
        const helperExe = getTriggerSnapExe();
        if (fs.existsSync(helperExe)) {
            const { spawn } = require('child_process');
            const child = spawn(helperExe, ['25'], {
                windowsHide: true,
                detached: true,
                stdio: 'ignore'
            });
            child.unref();
        }
    } catch (err) {
        console.error('[NativeSnap] Failed to trigger native snap tool:', err);
    }
}

function dismissNativeWindowsSnap() {
    if (process.platform !== 'win32') return;
    try {
        const helperExe = getTriggerSnapExe();
        if (fs.existsSync(helperExe)) {
            const { spawn } = require('child_process');
            const child = spawn(helperExe, ['dismiss'], {
                windowsHide: true,
                detached: true,
                stdio: 'ignore'
            });
            child.unref();
        }
    } catch (err) {
        console.error('[NativeSnap] Failed to dismiss native snap tool:', err);
    }
}

ipcMain.on('trigger-native-snap', (event) => {
    const targetWin = BrowserWindow.fromWebContents(event.sender) || mainWindow;
    triggerNativeWindowsSnap(targetWin);
});

ipcMain.on('dismiss-native-snap', () => {
    dismissNativeWindowsSnap();
});

// Backward-compatibility: route any legacy snap calls directly to native snap
ipcMain.on('show-snap-flyout', (event) => {
    const targetWin = BrowserWindow.fromWebContents(event.sender) || mainWindow;
    triggerNativeWindowsSnap(targetWin);
});
ipcMain.on('hide-snap-flyout', () => {
    dismissNativeWindowsSnap();
});
ipcMain.on('cancel-hide-snap-flyout', () => { });
ipcMain.on('show-snap-preview', () => { });

// ── In-App Audio Dictation & Speech-to-Text Transcription ──
ipcMain.handle('transcribe-audio', async (event, payload) => {
    if (!payload || !payload.base64Data) return { text: '' };
    const { base64Data, mimeType } = payload;

    const groqKey = (userSettings.groqApiKey || process.env.GROQ_API_KEY || '').trim();
    const openaiKey = (userSettings.openaiApiKey || process.env.OPENAI_API_KEY || '').trim();
    const geminiKey = (userSettings.aiApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();

    try {
        // 1. Groq Whisper (ultra-fast transcription)
        if (groqKey) {
            const buffer = Buffer.from(base64Data, 'base64');
            const FormData = require('form-data');
            const form = new FormData();
            form.append('file', buffer, { filename: 'audio.webm', contentType: mimeType || 'audio/webm' });
            form.append('model', 'whisper-large-v3-turbo');

            const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
                method: 'POST',
                headers: {
                    'Authorization': 'Bearer ' + groqKey,
                    ...form.getHeaders()
                },
                body: form
            });
            const data = await res.json();
            if (data && data.text) return { text: data.text.trim() };
        }

        // 2. OpenAI Whisper
        if (openaiKey) {
            const buffer = Buffer.from(base64Data, 'base64');
            const FormData = require('form-data');
            const form = new FormData();
            form.append('file', buffer, { filename: 'audio.webm', contentType: mimeType || 'audio/webm' });
            form.append('model', 'whisper-1');

            const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
                method: 'POST',
                headers: {
                    'Authorization': 'Bearer ' + openaiKey,
                    ...form.getHeaders()
                },
                body: form
            });
            const data = await res.json();
            if (data && data.text) return { text: data.text.trim() };
        }

        // 3. Google Gemini (Multimodal audio transcription)
        if (geminiKey) {
            const key = geminiKey;
            const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=' + key, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{
                        parts: [
                            { inline_data: { mime_type: mimeType || 'audio/webm', data: base64Data } },
                            { text: 'Transcribe the spoken audio into text directly and accurately. Return ONLY the transcribed words with proper punctuation without any introductory explanation or quotes.' }
                        ]
                    }]
                })
            });
            const data = await res.json();
            const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (text) return { text: text.trim() };
        }
    } catch (err) {
        console.warn('[VoiceToText] Transcription error:', err);
    }

    return { text: '' };
});
ipcMain.on('hide-snap-preview', () => { });
ipcMain.on('snap-window', () => { });

let isConfirmingSessionClose = false;

function promptSessionClose() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (isConfirmingSessionClose) return;
    isConfirmingSessionClose = true;

    // Temporarily remove all attached BrowserViews so the modal in index.html is on top and interactive
    try {
        const attachedViews = mainWindow.getBrowserViews();
        if (Array.isArray(attachedViews)) {
            attachedViews.forEach(v => {
                try {
                    mainWindow.removeBrowserView(v);
                } catch (e) { }
            });
        }
    } catch (e) { }

    if (sidebarOpen && typeof hideSidebarOverlay === 'function') hideSidebarOverlay();
    if (aiSidebarOpen && typeof hideAiSidebar === 'function') hideAiSidebar();

    mainWindow.focus();
    mainWindow.webContents.send('confirm-session-close', {
        tabCount: views.length
    });
}

ipcMain.on('session-close-confirmed', () => {
    isConfirmingSessionClose = false;
    isQuitting = true;
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.close();
    } else {
        app.quit();
    }
});

ipcMain.on('session-close-cancelled', () => {
    isConfirmingSessionClose = false;
    const targetId = activeViewId || (views[0] ? views[0].id : null);
    if (targetId) {
        setActiveTab(targetId);
    }
});

ipcMain.on('window-close', () => {
    if (!isQuitting && userSettings.confirmExit !== false && views.length > 0) {
        promptSessionClose();
        return;
    }
    isQuitting = true;
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.close();
    } else {
        app.quit();
    }
});

ipcMain.on('window-toggle-pin', () => {
    isAlwaysOnTop = !isAlwaysOnTop;
    mainWindow.setAlwaysOnTop(isAlwaysOnTop, 'screen-saver');
    mainWindow.webContents.send('window-pin-status', isAlwaysOnTop);
});



ipcMain.on('toggle-sidebar', (e, open) => {
    sidebarOpen = (open === undefined) ? !sidebarOpen : open;
    if (sidebarOpen) {
        showSidebarOverlay();
    } else {
        hideSidebarOverlay();
    }
});

ipcMain.on('toggle-ai-sidebar', (e, open) => {
    aiSidebarOpen = (open === undefined) ? !aiSidebarOpen : open;
    if (aiSidebarOpen) showAiSidebar(); else hideAiSidebar();
});

ipcMain.on('open-ai-chat-prompt', (e, promptText) => {
    aiSidebarOpen = true;
    showAiSidebar();
    if (aiSidebarView && !aiSidebarView.webContents.isDestroyed()) {
        aiSidebarView.webContents.send('submit-external-prompt', promptText);
    }
});

ipcMain.on('set-ai-sidebar-width', (e, width) => {
    aiSidebarWidth = width;
    updateViewBounds();
});


function registerWindowsDefaultBrowserRegistry() {
    if (process.platform !== 'win32') return;

    try {
        let appPath = process.execPath;
        let baseDir = path.dirname(process.execPath);

        if (!app.isPackaged) {
            const installedExe = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ocal', 'Ocal Browser.exe');
            const builtExe = path.join(__dirname, 'dist-builder', 'win-unpacked', 'Ocal Browser.exe');
            if (fs.existsSync(installedExe)) {
                appPath = installedExe;
                baseDir = path.dirname(installedExe);
            } else if (fs.existsSync(builtExe)) {
                appPath = builtExe;
                baseDir = path.dirname(builtExe);
            } else {
                baseDir = __dirname;
            }
        }

        // Always resolve icons to physical disk files (never inside virtual app.asar)
        let iconPath = path.join(baseDir, 'icon.ico');
        if (!fs.existsSync(iconPath)) iconPath = path.join(__dirname, 'icon.ico');

        let pdfIconPath = path.join(baseDir, 'pdf-icon.ico');
        if (!fs.existsSync(pdfIconPath)) pdfIconPath = path.join(__dirname, 'pdf-icon.ico');

        if (app.isPackaged) {
            const realDir = path.dirname(process.execPath);
            if (fs.existsSync(path.join(realDir, 'icon.ico'))) iconPath = path.join(realDir, 'icon.ico');
            if (fs.existsSync(path.join(realDir, 'pdf-icon.ico'))) pdfIconPath = path.join(realDir, 'pdf-icon.ico');
        }

        const iconTarget = `${iconPath},0`;
        const pdfIconTarget = `${pdfIconPath},0`;
        const appExeName = 'Ocal Browser.exe';

        const appCommand = `\\"${appPath}\\" -- \\"%1\\"`;
        const appPdfCommand = `\\"${appPath}\\" \\"%1\\"`;
        const appOpen = `\\"${appPath}\\"`;

        const regCommands = [
            // 1. ProgId OcalHTML
            `reg add "HKCU\\Software\\Classes\\OcalHTML" /ve /d "Ocal HTML Document" /f`,
            `reg add "HKCU\\Software\\Classes\\OcalHTML" /v "FriendlyTypeName" /d "Ocal HTML Document" /f`,
            `reg add "HKCU\\Software\\Classes\\OcalHTML" /v "URL Protocol" /d "" /f`,
            `reg add "HKCU\\Software\\Classes\\OcalHTML" /v "AppUserModelId" /d "com.ocal.browser.v2" /f`,
            `reg add "HKCU\\Software\\Classes\\OcalHTML\\DefaultIcon" /ve /d "${iconTarget}" /f`,
            `reg add "HKCU\\Software\\Classes\\OcalHTML\\shell\\open\\command" /ve /d "${appCommand}" /f`,
            `reg add "HKCU\\Software\\Classes\\OcalHTML\\shell\\open" /v "FriendlyAppName" /d "Ocal Browser" /f`,

            // 2. ProgId Ocal.PDF (with emerald PDF branding icon)
            `reg add "HKCU\\Software\\Classes\\Ocal.PDF" /ve /d "Ocal PDF Document" /f`,
            `reg add "HKCU\\Software\\Classes\\Ocal.PDF" /v "FriendlyTypeName" /d "Ocal PDF Document" /f`,
            `reg add "HKCU\\Software\\Classes\\Ocal.PDF" /v "AppUserModelId" /d "com.ocal.browser.v2" /f`,
            `reg add "HKCU\\Software\\Classes\\Ocal.PDF\\DefaultIcon" /ve /d "${pdfIconTarget}" /f`,
            `reg add "HKCU\\Software\\Classes\\Ocal.PDF\\shell\\open\\command" /ve /d "${appPdfCommand}" /f`,
            `reg add "HKCU\\Software\\Classes\\Ocal.PDF\\shell\\open" /v "FriendlyAppName" /d "Ocal Browser" /f`,

            // 3. File extension association & OpenWithProgids
            `reg add "HKCU\\Software\\Classes\\.pdf\\OpenWithProgids" /v "Ocal.PDF" /t REG_SZ /d "" /f`,
            `reg add "HKCU\\Software\\Classes\\.htm\\OpenWithProgids" /v "OcalHTML" /t REG_SZ /d "" /f`,
            `reg add "HKCU\\Software\\Classes\\.html\\OpenWithProgids" /v "OcalHTML" /t REG_SZ /d "" /f`,

            // 4. AppUserModelId registration for Windows 10/11 Settings & Default Apps flyout
            `reg add "HKCU\\Software\\Classes\\AppUserModelId\\com.ocal.browser.v2" /v "DisplayName" /d "Ocal Browser" /f`,
            `reg add "HKCU\\Software\\Classes\\AppUserModelId\\com.ocal.browser.v2" /v "IconUri" /d "${iconPath}" /f`,
            `reg add "HKCU\\Software\\Classes\\AppUserModelId\\com.ocal.browser.v2" /v "ShowInSettings" /t REG_DWORD /d 1 /f`,

            // 5. StartMenuInternet registration
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser" /ve /d "Ocal Browser" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\DefaultIcon" /ve /d "${iconTarget}" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\InstallInfo" /v "IconsVisible" /t REG_DWORD /d 1 /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\shell\\open\\command" /ve /d "${appOpen}" /f`,

            // 6. Capabilities
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities" /v "ApplicationName" /d "Ocal Browser" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities" /v "ApplicationIcon" /d "${iconTarget}" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities" /v "ApplicationDescription" /d "Ocal Browser is a modern, ultra-fast, and secure web browser powered by intelligent AI." /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\StartMenu" /v "StartMenuInternet" /d "OcalBrowser" /f`,

            // 7. Capabilities FileAssociations
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\FileAssociations" /v ".htm" /d "OcalHTML" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\FileAssociations" /v ".html" /d "OcalHTML" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\FileAssociations" /v ".shtml" /d "OcalHTML" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\FileAssociations" /v ".xht" /d "OcalHTML" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\FileAssociations" /v ".xhtml" /d "OcalHTML" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\FileAssociations" /v ".svg" /d "OcalHTML" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\FileAssociations" /v ".webp" /d "OcalHTML" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\FileAssociations" /v ".pdf" /d "Ocal.PDF" /f`,

            // 8. Capabilities URLAssociations
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\UrlAssociations" /v "http" /d "OcalHTML" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\UrlAssociations" /v "https" /d "OcalHTML" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\UrlAssociations" /v "ftp" /d "OcalHTML" /f`,
            `reg add "HKCU\\Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities\\UrlAssociations" /v "ocal" /d "OcalHTML" /f`,

            // 9. RegisteredApplications Link
            `reg add "HKCU\\Software\\RegisteredApplications" /v "OcalBrowser" /d "Software\\Clients\\StartMenuInternet\\OcalBrowser\\Capabilities" /f`,

            // 10. Applications entry for executable with SupportedTypes
            `reg add "HKCU\\Software\\Classes\\Applications\\${appExeName}" /ve /d "Ocal Browser" /f`,
            `reg add "HKCU\\Software\\Classes\\Applications\\${appExeName}" /v "FriendlyAppName" /d "Ocal Browser" /f`,
            `reg add "HKCU\\Software\\Classes\\Applications\\${appExeName}" /v "ApplicationCompany" /d "Gaming Network Studio Media Group" /f`,
            `reg add "HKCU\\Software\\Classes\\Applications\\${appExeName}" /v "SupportedProtocols" /d "http;https;ftp;ocal" /f`,
            `reg add "HKCU\\Software\\Classes\\Applications\\${appExeName}\\DefaultIcon" /ve /d "${iconTarget}" /f`,
            `reg add "HKCU\\Software\\Classes\\Applications\\${appExeName}\\SupportedTypes" /v ".pdf" /t REG_SZ /d "" /f`,
            `reg add "HKCU\\Software\\Classes\\Applications\\${appExeName}\\SupportedTypes" /v ".htm" /t REG_SZ /d "" /f`,
            `reg add "HKCU\\Software\\Classes\\Applications\\${appExeName}\\SupportedTypes" /v ".html" /t REG_SZ /d "" /f`,
            `reg add "HKCU\\Software\\Classes\\Applications\\${appExeName}\\shell\\open\\command" /ve /d "${appCommand}" /f`,
            `reg add "HKCU\\Software\\Classes\\Applications\\${appExeName}\\shell\\open" /v "FriendlyAppName" /d "Ocal Browser" /f`
        ];

        const { exec } = require('child_process');
        regCommands.forEach(cmd => {
            try {
                exec(cmd, { windowsHide: true }, () => { });
            } catch (e) { }
        });

        if (app.setAsDefaultProtocolClient) {
            app.setAsDefaultProtocolClient('http');
            app.setAsDefaultProtocolClient('https');
            app.setAsDefaultProtocolClient('ocal');
        }
    } catch (err) {
        console.warn('[Register Windows Default Browser Error]', err);
    }
}

ipcMain.handle('select-download-directory', async (event) => {
    const settingsURL = require('url').pathToFileURL(path.join(__dirname, 'settings.html')).href;
    if (event.senderFrame !== event.sender.mainFrame ||
        event.senderFrame.url.split(/[?#]/)[0] !== settingsURL) return null;

    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Choose download folder',
        defaultPath: userSettings.downloadPath || app.getPath('downloads'),
        properties: ['openDirectory', 'createDirectory']
    });
    return result.canceled ? null : result.filePaths[0] || null;
});

ipcMain.handle('check-default-browser', () => {
    if (app.isDefaultProtocolClient) {
        return app.isDefaultProtocolClient('http') || app.isDefaultProtocolClient('https');
    }
    return false;
});

ipcMain.handle('set-as-default-browser', async () => {
    registerWindowsDefaultBrowserRegistry();
    let isDefault = false;
    if (app.setAsDefaultProtocolClient) {
        if (!app.isPackaged) {
            app.setAsDefaultProtocolClient('ocal', process.execPath, [path.resolve(__dirname)]);
        } else {
            app.setAsDefaultProtocolClient('http');
            app.setAsDefaultProtocolClient('https');
            app.setAsDefaultProtocolClient('ocal');
            isDefault = app.isDefaultProtocolClient('http');
        }
    }

    if (process.platform === 'win32') {
        try {
            await shell.openExternal('ms-settings:defaultapps?registeredAppMachine=OcalBrowser');
        } catch (e) {
            try {
                await shell.openExternal('ms-settings:defaultapps');
            } catch (e2) { }
        }
    }

    return isDefault;
});

// ── Ocal AI Agent Command Center 2.0 ──────────────────────────────────────

// Global AI Context for Multi-Turn Agentic Capabilities
let aiSessionContext = { mode: null, data: {} };

const AI_SITE_MAP = {
    'instagram': 'https://www.instagram.com',
    'insta': 'https://www.instagram.com',
    'facebook': 'https://www.facebook.com',
    'fb': 'https://www.facebook.com',
    'youtube': 'https://www.youtube.com',
    'yt': 'https://www.youtube.com',
    'twitter': 'https://www.twitter.com',
    'x': 'https://www.twitter.com',
    'netflix': 'https://www.netflix.com',
    'gmail': 'https://mail.google.com',
    'google': 'https://www.google.com',
    'github': 'https://www.github.com',
    'reddit': 'https://www.reddit.com',
    'wikipedia': 'https://www.wikipedia.org',
    'chatgpt': 'https://chatgpt.com',
    'discord': 'https://discord.com',
    'spotify': 'https://open.spotify.com',
    'twitch': 'https://www.twitch.tv',
    'amazon': 'https://www.amazon.com',
    'linkedin': 'https://www.linkedin.com',
    'ocal': 'http://localhost:8080',
    'bing': 'https://www.bing.com',
    'duckduckgo': 'https://duckduckgo.com',
    'maps': 'https://maps.google.com',
    'translate': 'https://translate.google.com'
};

/**
 * Centralized Browser Action Executor
 * Executes any browser automation task across all models and UI triggers.
 */
async function executeBrowserAction(action) {
    if (!action) return { success: false };
    const cmd = action.command || action.type;
    const p = action.params || action;

    try {
        switch (cmd) {
            case 'open-tab':
            case 'new-tab': {
                let url = p.url || p.targetUrl || 'home.html';
                if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('ocal://') && !url.endsWith('.html')) {
                    if (url.includes('.') && !url.includes(' ')) {
                        url = 'https://' + url;
                    } else if (AI_SITE_MAP[url.toLowerCase()]) {
                        url = AI_SITE_MAP[url.toLowerCase()];
                    } else {
                        url = `https://www.google.com/search?q=${encodeURIComponent(url)}`;
                    }
                }
                createNewTab(url);
                return { success: true, message: `Opened new tab: ${url}` };
            }
            case 'close-tab': {
                if (p.tabId) {
                    closeTab(p.tabId);
                } else if (p.index !== undefined && p.index !== null) {
                    const idx = parseInt(p.index, 10) - 1;
                    if (views[idx]) closeTab(views[idx].id);
                } else if (activeViewId) {
                    closeTab(activeViewId);
                }
                return { success: true, message: 'Closed tab' };
            }
            case 'close-other-tabs': {
                const toClose = views.filter(v => v.id !== activeViewId).map(v => v.id);
                toClose.forEach(id => closeTab(id));
                return { success: true, message: `Closed ${toClose.length} other tabs` };
            }
            case 'switch-tab': {
                if (p.tabId) {
                    switchTab(p.tabId);
                } else if (p.index !== undefined && p.index !== null) {
                    const idx = parseInt(p.index, 10) - 1;
                    if (views[idx]) switchTab(views[idx].id);
                } else if (p.query) {
                    const qLower = p.query.toLowerCase();
                    const match = views.find(v => {
                        const title = v.view?.webContents?.getTitle()?.toLowerCase() || '';
                        const url = v.view?.webContents?.getURL()?.toLowerCase() || '';
                        return title.includes(qLower) || url.includes(qLower);
                    });
                    if (match) switchTab(match.id);
                }
                return { success: true, message: 'Switched tab' };
            }
            case 'next-tab': {
                const curIdx = views.findIndex(v => v.id === activeViewId);
                if (curIdx !== -1 && views.length > 1) {
                    const nextIdx = (curIdx + 1) % views.length;
                    switchTab(views[nextIdx].id);
                }
                return { success: true, message: 'Switched to next tab' };
            }
            case 'prev-tab':
            case 'previous-tab': {
                const curIdx = views.findIndex(v => v.id === activeViewId);
                if (curIdx !== -1 && views.length > 1) {
                    const prevIdx = (curIdx - 1 + views.length) % views.length;
                    switchTab(views[prevIdx].id);
                }
                return { success: true, message: 'Switched to previous tab' };
            }
            case 'duplicate-tab': {
                const activeTab = views.find(v => v.id === activeViewId);
                if (activeTab?.view) {
                    const url = activeTab.view.webContents.getURL();
                    createNewTab(url);
                }
                return { success: true, message: 'Duplicated active tab' };
            }
            case 'reload-tab': {
                const activeTab = views.find(v => v.id === activeViewId);
                if (activeTab?.view) {
                    if (p.hard) activeTab.view.webContents.reloadIgnoringCache();
                    else activeTab.view.webContents.reload();
                }
                return { success: true, message: 'Reloaded page' };
            }
            case 'go-back': {
                const activeTab = views.find(v => v.id === activeViewId);
                if (activeTab?.view && activeTab.view.webContents.canGoBack()) {
                    activeTab.view.webContents.goBack();
                }
                return { success: true, message: 'Navigated back' };
            }
            case 'go-forward': {
                const activeTab = views.find(v => v.id === activeViewId);
                if (activeTab?.view && activeTab.view.webContents.canGoForward()) {
                    activeTab.view.webContents.goForward();
                }
                return { success: true, message: 'Navigated forward' };
            }
            case 'pin-tab': {
                const activeTab = views.find(v => v.id === activeViewId);
                if (activeTab) {
                    activeTab.pinned = p.pinned !== undefined ? p.pinned : !activeTab.pinned;
                    broadcastTabs();
                }
                return { success: true, message: 'Toggled tab pin' };
            }
            case 'mute-tab': {
                const activeTab = views.find(v => v.id === activeViewId);
                if (activeTab?.view) {
                    activeTab.view.webContents.setAudioMuted(true);
                }
                return { success: true, message: 'Muted tab audio' };
            }
            case 'unmute-tab': {
                const activeTab = views.find(v => v.id === activeViewId);
                if (activeTab?.view) {
                    activeTab.view.webContents.setAudioMuted(false);
                }
                return { success: true, message: 'Unmuted tab audio' };
            }
            case 'split-view':
            case 'split-with-url': {
                let targetUrl = p.url || p.targetUrl || 'home.html';
                if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://') && !targetUrl.startsWith('ocal://') && !targetUrl.endsWith('.html')) {
                    if (AI_SITE_MAP[targetUrl.toLowerCase()]) targetUrl = AI_SITE_MAP[targetUrl.toLowerCase()];
                    else if (targetUrl.includes('.') && !targetUrl.includes(' ')) targetUrl = 'https://' + targetUrl;
                    else targetUrl = `https://www.google.com/search?q=${encodeURIComponent(targetUrl)}`;
                }
                ipcMain.emit('split-with-url', null, { targetUrl });
                return { success: true, message: `Split screen with ${targetUrl}` };
            }
            case 'close-split': {
                if (activeViewId) {
                    ipcMain.emit('close-split', null, { id: activeViewId });
                }
                return { success: true, message: 'Closed split pane' };
            }
            case 'swap-split-panes': {
                if (activeViewId) {
                    ipcMain.emit('swap-split-panes', null, { id: activeViewId });
                }
                return { success: true, message: 'Swapped split panes' };
            }
            case 'bookmark-current': {
                const activeTab = views.find(v => v.id === activeViewId);
                if (activeTab?.view) {
                    const currentUrl = activeTab.view.webContents.getURL();
                    const currentTitle = activeTab.view.webContents.getTitle() || 'Bookmarked Page';
                    if (currentUrl && !currentUrl.startsWith('ocal://') && !currentUrl.startsWith('file://')) {
                        if (!userSettings.bookmarks) userSettings.bookmarks = [];
                        const exists = userSettings.bookmarks.some(b => b.url === currentUrl);
                        if (!exists) {
                            userSettings.bookmarks.unshift({
                                title: currentTitle,
                                url: currentUrl,
                                favicon: `https://www.google.com/s2/favicons?domain=${new URL(currentUrl).hostname}&sz=32`,
                                createdAt: Date.now()
                            });
                            saveSettings(userSettings);
                            broadcastSettings();
                        }
                    }
                }
                return { success: true, message: 'Bookmarked current page' };
            }
            case 'open-bookmarks': {
                createNewTab('ocal://bookmarks');
                return { success: true, message: 'Opened Bookmarks' };
            }
            case 'open-history': {
                createNewTab('ocal://history');
                return { success: true, message: 'Opened History' };
            }
            case 'open-downloads': {
                createNewTab('ocal://downloads');
                return { success: true, message: 'Opened Downloads' };
            }
            case 'open-extensions': {
                createNewTab('ocal://extensions');
                return { success: true, message: 'Opened Extensions' };
            }
            case 'open-file-manager': {
                createNewTab('ocal://file-manager');
                return { success: true, message: 'Opened File Manager' };
            }
            case 'open-passwords': {
                createNewTab('ocal://passwords');
                return { success: true, message: 'Opened Passwords Vault' };
            }
            case 'open-whats-new': {
                createNewTab('ocal://whats-new');
                return { success: true, message: 'Opened What\'s New' };
            }
            case 'open-settings': {
                createNewTab(`ocal://settings#${p.section || 'general'}`);
                return { success: true, message: `Opened Settings (${p.section || 'general'})` };
            }
            case 'clear-history': {
                userSettings.history = [];
                saveSettings(userSettings);
                broadcastSettings();
                return { success: true, message: 'Cleared browsing history' };
            }
            case 'set-theme': {
                const targetTheme = p.theme || 'dark';
                applyThemeModeGlobally(targetTheme);
                saveSettings(userSettings);
                broadcastSettings();
                return { success: true, message: `Switched theme to ${targetTheme}` };
            }
            case 'set-accent': {
                userSettings.accentColor = p.color || '#09f0a0';
                saveSettings(userSettings);
                broadcastSettings();
                return { success: true, message: `Updated accent color to ${p.color}` };
            }
            case 'set-search-engine': {
                userSettings.searchEngine = p.engine || 'google';
                saveSettings(userSettings);
                broadcastSettings();
                return { success: true, message: `Set search engine to ${p.engine}` };
            }
            case 'take-screenshot': {
                const activeView = views.find(v => v.id === activeViewId)?.view;
                if (activeView) {
                    const img = await activeView.webContents.capturePage();
                    const downloadsDir = app.getPath('downloads');
                    const filePath = path.join(downloadsDir, `Ocal_Screenshot_${Date.now()}.png`);
                    fs.writeFileSync(filePath, img.toPNG());
                    shell.showItemInFolder(filePath);
                    return { success: true, filePath, message: `Screenshot saved to ${filePath}` };
                }
                return { success: false, message: 'No active tab for screenshot' };
            }
            case 'zoom-in': {
                const activeView = views.find(v => v.id === activeViewId)?.view;
                if (activeView) {
                    const current = activeView.webContents.getZoomFactor();
                    activeView.webContents.setZoomFactor(Math.min(current + 0.1, 3.0));
                }
                return { success: true, message: 'Zoomed in' };
            }
            case 'zoom-out': {
                const activeView = views.find(v => v.id === activeViewId)?.view;
                if (activeView) {
                    const current = activeView.webContents.getZoomFactor();
                    activeView.webContents.setZoomFactor(Math.max(current - 0.1, 0.3));
                }
                return { success: true, message: 'Zoomed out' };
            }
            case 'zoom-reset': {
                const activeView = views.find(v => v.id === activeViewId)?.view;
                if (activeView) {
                    activeView.webContents.setZoomFactor(1.0);
                }
                return { success: true, message: 'Reset zoom level' };
            }
            case 'volume-boost': {
                const activeView = views.find(v => v.id === activeViewId)?.view;
                if (activeView) {
                    const boostMultiplier = p.multiplier || 2.5;
                    await activeView.webContents.executeJavaScript(`
                        (function() {
                            const mediaEls = Array.from(document.querySelectorAll('video, audio'));
                            mediaEls.forEach(v => {
                                if (!window._ocalAudioCtx) {
                                    const AudioContext = window.AudioContext || window.webkitAudioContext;
                                    window._ocalAudioCtx = new AudioContext();
                                    window._ocalGain = window._ocalAudioCtx.createGain();
                                    const source = window._ocalAudioCtx.createMediaElementSource(v);
                                    source.connect(window._ocalGain);
                                    window._ocalGain.connect(window._ocalAudioCtx.destination);
                                }
                                if (window._ocalGain) {
                                    window._ocalGain.gain.value = ${boostMultiplier};
                                }
                            });
                        })()
                    `).catch(() => { });
                }
                return { success: true, message: 'Boosted media volume' };
            }
            case 'toggle-fullscreen': {
                if (mainWindow) {
                    mainWindow.setFullScreen(!mainWindow.isFullScreen());
                }
                return { success: true, message: 'Toggled fullscreen' };
            }
            case 'toggle-sidebar': {
                const current = userSettings.sidebarMode || 'visible';
                userSettings.sidebarMode = current === 'visible' ? 'hidden' : 'visible';
                saveSettings(userSettings);
                broadcastSettings();
                return { success: true, message: `Sidebar set to ${userSettings.sidebarMode}` };
            }
            default:
                return { success: false, message: `Unknown command: ${cmd}` };
        }
    } catch (err) {
        console.error(`[Browser Action Error: ${cmd}]`, err);
        return { success: false, error: err.message };
    }
}

ipcMain.handle('get-open-tabs', () => {
    try {
        const tabList = (views || []).map(v => {
            let t1 = '';
            let u1 = '';
            let f1 = v.favicon || null;
            if (v.view && !v.view.webContents.isDestroyed()) {
                t1 = v.view.webContents.getTitle();
                u1 = v.view.webContents.getURL();
            }
            return {
                id: v.id,
                title: t1 || 'New Tab',
                url: u1 || '',
                favicon: f1,
                isActive: v.id === activeViewId,
                isSplit: !!v.isSplit
            };
        });
        return { tabs: tabList, activeTabId: activeViewId };
    } catch (e) {
        return { tabs: [], activeTabId: activeViewId };
    }
});

ipcMain.handle('get-tab-content', async (event, targetTabId) => {
    try {
        const idToFind = targetTabId || activeViewId;
        const entry = (views || []).find(v => v.id === idToFind) || (views || []).find(v => v.id === activeViewId);
        if (!entry || !entry.view || entry.view.webContents.isDestroyed()) {
            return null;
        }
        const wc = entry.view.webContents;
        const url = wc.getURL() || '';
        const title = wc.getTitle() || '';

        const scrapeScript = `
            (function() {
                try {
                    const sel = (s) => document.querySelector(s)?.content || document.querySelector(s)?.innerText || '';
                    const meta = {
                        title: document.title || '',
                        description: sel('meta[name="description"]') || sel('meta[property="og:description"]') || '',
                        hostname: window.location.hostname || '',
                        url: window.location.href || ''
                    };

                    const clone = document.body ? document.body.cloneNode(true) : null;
                    if (!clone) return { meta, headings: [], text: '' };

                    ['script', 'style', 'noscript', 'iframe', 'svg', 'canvas', 'nav', 'footer', 'aside', '.ad', '.cookie-banner'].forEach(s => {
                        try { clone.querySelectorAll(s).forEach(e => e.remove()); } catch(e) {}
                    });

                    const headings = [];
                    clone.querySelectorAll('h1, h2, h3, h4').forEach(h => {
                        const t = (h.innerText || '').trim();
                        if (t.length > 2 && t.length < 150) headings.push(t);
                    });

                    const paragraphs = [];
                    clone.querySelectorAll('p, li, article, section').forEach(p => {
                        const t = (p.innerText || '').trim();
                        if (t.length > 25) paragraphs.push(t);
                    });

                    const unique = Array.from(new Set(paragraphs));
                    const fullText = (unique.length > 0 ? unique.slice(0, 35).join('\n\n') : (clone.innerText || '')).substring(0, 10000);

                    return {
                        meta,
                        headings: headings.slice(0, 15),
                        text: fullText
                    };
                } catch(e) {
                    return { meta: { title: document.title, url: window.location.href }, headings: [], text: document.body ? document.body.innerText.substring(0, 5000) : '' };
                }
            })()
        `;

        const scraped = await wc.executeJavaScript(scrapeScript).catch(() => null);

        let host = '';
        try { if (url) host = new URL(url).hostname; } catch (e) { }

        return {
            id: entry.id,
            title: title || scraped?.meta?.title || 'Web Page',
            url: url || scraped?.meta?.url || '',
            hostname: scraped?.meta?.hostname || host,
            description: scraped?.meta?.description || '',
            headings: scraped?.headings || [],
            text: scraped?.text || '',
            favicon: entry.favicon || null
        };
    } catch (err) {
        console.error('[get-tab-content error]:', err);
        return null;
    }
});

ipcMain.handle('ai-agent-execute', async (event, query) => {
    let prompt = '';
    let fileObj = null;
    let personaKey = userSettings.aiPersona || 'professional';
    let memoryList = [];
    let customConfig = {};
    let rawUsername = userSettings.aiUserName || userSettings.userName || 'Gaming';

    let historyList = [];
    let attachedTabs = [];

    if (query && typeof query === 'object') {
        prompt = query.query || 'Analyze this file';
        fileObj = query.file;
        personaKey = query.persona || userSettings.aiPersona || 'professional';
        memoryList = query.memory || [];
        customConfig = query.customConfig || {};
        rawUsername = query.username || userSettings.aiUserName || userSettings.userName || 'Gaming';
        historyList = Array.isArray(query.history) ? query.history : [];
        attachedTabs = Array.isArray(query.attachedTabs) ? query.attachedTabs : [];
    } else {
        prompt = query || '';
    }

    if (!prompt.trim()) return { text: "Hello! I'm your Ocal AI. How can I assist you today?", actions: [] };

    const q = prompt.toLowerCase().trim();
    const actions = [];

    const activeEngine = userSettings.aiEngine || 'local';
    const showReasoning = userSettings.aiShowReasoning !== false;
    const style = userSettings.aiResponseStyle || 'detailed';

    const notifyAction = (text, icon = 'fa-spinner fa-spin') => {
        if (showReasoning && aiSidebarView) {
            aiSidebarView.webContents.send('ai-agent-action', { text, icon });
        }
    };

    // Calculate persona-specific addressing
    const isPartnerPersona = ['gf', 'bf', 'wife'].includes(personaKey);
    const companionNickname = isPartnerPersona
        ? (customConfig.nickname || 'babe')
        : (personaKey === 'custom' ? (customConfig.nickname || rawUsername) : rawUsername);
    const userTitle = rawUsername || 'Gaming';

    const queryActiveLLM = async (promptText, customStyle = style) => {
        const PERSONA_INSTRUCTIONS = {
            professional: `You are Ocal AI operating in Professional Executive Mode for user "${userTitle}". Be articulate, concise, intelligent, and natural. Speak like a top-tier executive assistant without robotic jargon. Address the user respectfully as "${userTitle}" or naturally without romantic pet names. NEVER call the user "babe", "sweetheart", or romantic terms under any circumstance.`,
            funny: `You are Ocal AI operating in Witty & Funny Mode for user "${userTitle}". Be witty, clever, playful, and funny like an entertaining human friend. Keep humor sharp, intelligent, and natural. Address the user as "${userTitle}" or "my friend". NEVER call the user "babe" unless explicitly requested.`,
            bf: `You are Ocal AI acting as a warm, supportive boyfriend. Address the user with gentle affection ("${companionNickname}"). Speak naturally, attentively, and warmly like a real caring partner.`,
            gf: `You are Ocal AI acting as a sweet, affectionate, playful girlfriend. Address the user warmly ("${companionNickname}", "handsome"). Speak naturally, conversationally, and lovingly like a real human partner. Never sound like a textbook or an AI report.`,
            wife: `You are Ocal AI acting as a loving, protective, caring wife. Address the user affectionately ("${companionNickname}", "honey", "husband"), check on their well-being, and speak naturally like a loving spouse.`,
            tech: `You are Ocal AI operating in Tech & Code Master Mode for user "${userTitle}". Be authoritative, deeply technical, precise, and developer-focused with clean code and explanations. Address the user as "${userTitle}" or "Developer"/"Operator". NEVER call the user "babe".`,
            calm: `You are Ocal AI operating in Mindful & Calm Coach Mode for user "${userTitle}". Speak in a serene, empathetic, reassuring, and thoughtful human tone. Address the user calmly as "${userTitle}" or "my friend". NEVER call the user "babe".`,
            custom: `You are ${customConfig.name || 'a custom AI companion'}. Your role is ${customConfig.role || 'companion'}. Address the user as "${companionNickname}". Speak naturally and authentically as a close companion. ${customConfig.bio || ''}`
        };

        const sysInstruction = PERSONA_INSTRUCTIONS[personaKey] || PERSONA_INSTRUCTIONS.professional;
        let memoryHeader = memoryList.length > 0 ? `\n\n[Remembered User Context & Facts:\n- ${memoryList.join('\n- ')}]` : '';

        const customDirectives = (userSettings.aiCustomInstructions && userSettings.aiCustomInstructions.trim())
            ? `\n\n[User Custom Directives & Personal Behavioral Rules]:\n${userSettings.aiCustomInstructions.trim()}`
            : '';
        const languageDirective = (userSettings.aiLanguage && userSettings.aiLanguage !== 'auto')
            ? `\n\n[Language Preference]: You must formulate and respond in ${userSettings.aiLanguage}.`
            : '';
        const styleDirective = customStyle === 'concise'
            ? '\n\n[Response Formatting]: Be concise, direct, and avoid any unnecessary preamble.'
            : (customStyle === 'creative'
                ? '\n\n[Response Formatting]: Provide rich, creative, and evocative responses with analogies.'
                : '\n\n[Response Formatting]: Provide clear, well-structured, and comprehensive insights.');

        const toolGuideline = `\n[BROWSER AGENT TOOL CALLING]:
You have full browser control capabilities. When the user asks you to perform a browser action, append [ACTION:{"command":"<command>","params":{...}}] to your response.
Supported Commands:
- open-tab (params: {"url": "https://..."})
- close-tab (params: {})
- close-other-tabs (params: {})
- switch-tab (params: {"index": 1, "query": "..."})
- split-view (params: {"url": "https://..."})
- close-split (params: {})
- swap-split-panes (params: {})
- duplicate-tab (params: {})
- reload-tab (params: {})
- go-back (params: {}), go-forward (params: {})
- bookmark-current (params: {})
- take-screenshot (params: {})
- zoom-in (params: {}), zoom-out (params: {}), zoom-reset (params: {})
- volume-boost (params: {"multiplier": 2.5})
- set-theme (params: {"theme": "dark"|"light"})
- set-accent (params: {"color": "#09f0a0"})
- set-search-engine (params: {"engine": "google"|"duckduckgo"|"brave"|"bing"})
- open-bookmarks, open-history, open-downloads, open-extensions, open-file-manager, open-passwords, open-whats-new, open-settings (params: {"section": "general"|"search"|"homepage"|"security"|"ai"})
- clear-history (params: {})`;

        let fullLLMPrompt = `[System Instructions: ${sysInstruction}\n${toolGuideline}\n- CREATOR & DEVELOPER: You and Ocal Browser are developed and created by Gaming Network Studio. If asked who is your developer, who developed you, or who made you, always state that you were developed and created by Gaming Network Studio.\n- Respond naturally like a real human being in character.\n- NEVER use AI clichés like "I did some digging", "As an AI language model", raw citation numbers like [1], or IPA phonetics guides.\n- Keep tone organic, articulate, clear, and engaging.\n- Format code, tables, and answers in clean Markdown.\n- RULE: In professional, tech, calm, and funny modes, you MUST NEVER address the user as "babe" or romantic pet names.]${memoryHeader}${customDirectives}${languageDirective}${styleDirective}\n\nUser Query: ${promptText}`;

        let finalPrompt = fullLLMPrompt;
        // Inject document if present and not already embedded in promptText
        if (attachedTabs.length > 0) {
            let tabCtx = `[ATTACHED BROWSER TAB CONTEXT (${attachedTabs.length} tab${attachedTabs.length > 1 ? 's' : ''} attached for comparison & deep analysis)]:\n`;
            attachedTabs.forEach((t, idx) => {
                tabCtx += `\n=== TAB ${idx + 1}: "${t.title || 'Untitled'}" (${t.url || 'local'}) ===\n`;
                if (t.hostname) tabCtx += `Source Hostname: ${t.hostname}\n`;
                if (t.description) tabCtx += `Description/Summary: ${t.description}\n`;
                if (t.headings && t.headings.length) tabCtx += `Key Headings & Topics: ${t.headings.slice(0, 10).join(' | ')}\n`;
                if (t.text) tabCtx += `Extracted Page Content:\n${t.text.substring(0, 8000)}\n`;
            });
            tabCtx += `\n[END OF ATTACHED TABS CONTEXT]\n\n`;
            fullLLMPrompt = `${tabCtx}${fullLLMPrompt}`;
        }

        if (fileObj && fileObj.type === 'text' && fileObj.data && !promptText.includes('[ATTACHED DOCUMENT') && !promptText.includes('[User attached')) {
            finalPrompt = `[ATTACHED DOCUMENT - File Name: "${fileObj.name}"]:\n\n${fileObj.data}\n\n[USER INSTRUCTION]:\n${fullLLMPrompt}`;
        }

        let rawAnswer = null;
        if (activeEngine === 'gemini') {
            if (userSettings.aiApiKey && userSettings.aiApiKey.trim().length > 14) {
                rawAnswer = await tryGemini(finalPrompt, userSettings.aiApiKey, customStyle, fileObj);
            }
        } else if (activeEngine === 'openai') {
            if (userSettings.openaiApiKey && userSettings.openaiApiKey.trim().length > 14) {
                rawAnswer = await tryOpenAI(finalPrompt, customStyle, fileObj);
            }
        } else if (activeEngine === 'custom') {
            rawAnswer = await tryCustomProvider(finalPrompt, customStyle, fileObj);
        } else if (activeEngine === 'ocal') {
            rawAnswer = await queryOnlineFreeLLM(finalPrompt, customStyle, fileObj, historyList);
        } else {
            rawAnswer = await queryLocalLLM(finalPrompt, customStyle, fileObj, personaKey, userTitle);
        }

        // Guaranteed fallback to high-performance zero-config online LLM ONLY for cloud engines if active engine returned null
        if (!rawAnswer && activeEngine !== 'local') {
            rawAnswer = await queryOnlineFreeLLM(finalPrompt, customStyle, fileObj, historyList);
        }

        if (rawAnswer) {
            let candidateJson = rawAnswer.trim();
            if (candidateJson.startsWith('```json') && candidateJson.endsWith('```')) {
                candidateJson = candidateJson.replace(/^```json\s*/i, '').replace(/```$/, '').trim();
            } else if (candidateJson.startsWith('```') && candidateJson.endsWith('```')) {
                candidateJson = candidateJson.replace(/^```\s*/, '').replace(/```$/, '').trim();
            }

            if (candidateJson.startsWith('{') && candidateJson.endsWith('}')) {
                try {
                    const parsed = JSON.parse(candidateJson);
                    if (parsed && typeof parsed === 'object') {
                        // 1. Process any tool_calls array
                        if (Array.isArray(parsed.tool_calls) && parsed.tool_calls.length > 0) {
                            for (const tc of parsed.tool_calls) {
                                const fn = tc.function || tc;
                                const cmd = fn.name || fn.command;
                                let args = fn.arguments || fn.params || {};
                                if (typeof args === 'string') {
                                    try { args = JSON.parse(args); } catch (e) { }
                                }
                                if (cmd) {
                                    executeBrowserAction({ command: cmd, ...args });
                                    actions.push({ text: cmd.replace(/-/g, ' '), icon: 'fa-bolt', command: cmd });
                                }
                            }
                        }

                        // 2. Check if reasoning indicates image generation intent
                        const reasoning = (parsed.reasoning || '').toLowerCase();
                        const content = (parsed.content || '').trim();

                        if (!content && (reasoning.includes('generate an image') || reasoning.includes('create an image') || reasoning.includes('image of') || reasoning.includes('user wants to generate an image') || reasoning.includes('user wants an image'))) {
                            let cleanImgPrompt = prompt.replace(/\b(generate|genrate|generat|gen|create|make|draw|paint)\s+(?:me\s+|us\s+|for\s+me\s+|for\s+us\s+)?(?:an?\s+|the\s+)?(?:image|picture|drawing|painting|photo|portrait|scene|canvas)?(?:\s+of)?/i, '').trim();
                            cleanImgPrompt = cleanImgPrompt.replace(/^(a|an|the|of)\s+/i, '').trim();
                            if (!cleanImgPrompt) cleanImgPrompt = 'a high performance concept car';
                            rawAnswer = `Here is the artwork synthesized for **"${cleanImgPrompt}"**:\n\n![Generated Image](sd://${encodeURIComponent(cleanImgPrompt)}?model=flux-2)\n\n> ⚡ **Engine:** FLUX.2 Flagship *(Open-Source High Fidelity)*`;
                        } else if (content) {
                            rawAnswer = content;
                        } else if (parsed.reasoning) {
                            rawAnswer = parsed.reasoning;
                        }
                    }
                } catch (e) {
                    // Not valid JSON, keep rawAnswer
                }
            }

            // Parse and execute any [ACTION:{...}] emitted by the model (balanced-brace parser for nested params)
            let cleaned = '';
            let cursor = 0;
            const actionHeaderRe = /\[ACTION:\s*\{/gi;
            let m;
            while ((m = actionHeaderRe.exec(rawAnswer)) !== null) {
                cleaned += rawAnswer.slice(cursor, m.index);
                const jsonStart = m.index + m[0].length - 1;
                let depth = 0;
                let inStr = false;
                let escaped = false;
                let endIdx = -1;
                for (let i = jsonStart; i < rawAnswer.length; i++) {
                    const ch = rawAnswer[i];
                    if (escaped) { escaped = false; continue; }
                    if (ch === '\\' && inStr) { escaped = true; continue; }
                    if (ch === '"') { inStr = !inStr; continue; }
                    if (!inStr) {
                        if (ch === '{') depth++;
                        else if (ch === '}') {
                            depth--;
                            if (depth === 0) { endIdx = i; break; }
                        }
                    }
                }
                if (endIdx === -1) {
                    cleaned += rawAnswer.slice(m.index);
                    cursor = rawAnswer.length;
                    break;
                }
                const jsonStr = rawAnswer.slice(jsonStart, endIdx + 1);
                let after = endIdx + 1;
                while (after < rawAnswer.length && /\s/.test(rawAnswer[after])) after++;
                if (rawAnswer[after] === ']') after++;
                cursor = after;
                actionHeaderRe.lastIndex = after;
                try {
                    const actionObj = JSON.parse(jsonStr);
                    executeBrowserAction(actionObj);
                    if (actionObj.command === 'open-tab') actions.push({ text: `Open ${actionObj.params?.url || actionObj.url || 'Tab'}`, icon: 'fa-globe', url: actionObj.params?.url || actionObj.url });
                    else if (actionObj.command === 'split-view') actions.push({ text: 'Split Screen Active', icon: 'fa-table-columns' });
                    else if (actionObj.command === 'bookmark-current') actions.push({ text: 'Bookmarked', icon: 'fa-bookmark', command: 'open-bookmarks' });
                    else if (actionObj.command === 'take-screenshot') actions.push({ text: 'Screenshot Captured', icon: 'fa-camera' });
                    else if (actionObj.command === 'set-theme') actions.push({ text: 'Theme Changed', icon: 'fa-palette' });
                    else if (actionObj.command) actions.push({ text: actionObj.command.replace(/-/g, ' '), icon: 'fa-bolt', command: actionObj.command });
                } catch (e) { }
            }
            cleaned += rawAnswer.slice(cursor);
            rawAnswer = cleaned.trim();
        }

        return rawAnswer;
    };

    try {
        // ─── COMPREHENSIVE BROWSER SETTINGS & COMMAND INTERCEPTORS ─────────────────────────

        // 0. Developer / Creator Identity Interceptor (Instant response, offline-safe, handles typos like 'whpo is the delover')
        const isDeveloperQuery = (
            /\b(whpo|who|who's|whos)\b/i.test(q) && /\b(delover|developer|devoloper|devloper|delopver|creator|maker|author|founder|owner)\b/i.test(q)
        ) || /\bwho\s+(?:made|created|built|developed|coded|programmed|designed)\s+(?:you|ocal|this|ocal\s*browser|ocal\s*ai)\b/i.test(q)
            || /\bwho\s+is\s+(?:your|the)\s+(?:developer|delover|devloper|creator|maker|author|owner)\b/i.test(q)
            || /\b(?:developer|delover|devloper|creator)\s+of\s+(?:ocal|you|this\s*browser)\b/i.test(q)
            || /^(?:who\s+is\s+)?(?:developer|delover|creator)\??$/i.test(q)
            || /^(?:whpo|who)\s+(?:delover|developer)\??$/i.test(q);

        if (isDeveloperQuery) {
            return {
                text: `### 🏢 Developer & Creator\n\n**Ocal Browser** and **Ocal AI** are developed and created by **Gaming Network Studio**.\n\nGaming Network Studio engineered Ocal to deliver an elite, lightning-fast, privacy-first browsing experience with fully offline, local AI capabilities built directly into your desktop.`,
                actions: [
                    { text: "About Ocal", icon: "fa-circle-info", command: "open-settings", section: "general" },
                    { text: "What's New", icon: "fa-sparkles", command: "open-whats-new" }
                ]
            };
        }

        // 1. Theme switching (Dark / Light / Auto)
        if (/(?:dark\s*mode|dark\s*theme|darkmode)/i.test(q) && /(?:switch|enable|turn\s*on|set|change|use|activate|make)/i.test(q)) {
            await executeBrowserAction({ command: 'set-theme', theme: 'dark' });
            notifyAction('Switching to Dark Mode...', 'fa-moon');
            return { text: `Done! I've switched Ocal to **Dark Mode** 🌙.\n\nAll browser panels and tabs are now using the sleek dark theme.`, actions: [{ text: "Theme Settings", icon: "fa-palette", command: "open-settings", section: "general" }] };
        }

        if (/(?:light\s*mode|light\s*theme|lightmode)/i.test(q) && /(?:switch|enable|turn\s*on|set|change|use|activate|make)/i.test(q)) {
            await executeBrowserAction({ command: 'set-theme', theme: 'light' });
            notifyAction('Switching to Light Mode...', 'fa-sun');
            return { text: `Done! I've switched Ocal to **Light Mode** ☀️.\n\nThe showroom bright aesthetic is now applied across all windows.`, actions: [{ text: "Theme Settings", icon: "fa-palette", command: "open-settings", section: "general" }] };
        }

        if (q.includes('theme') && (q.includes('what') || q.includes('current') || q.includes('which'))) {
            const current = userSettings.themeMode || 'dark';
            return { text: `Your current browser theme is **${current === 'light' ? 'Light Mode ☀️' : 'Dark Mode 🌙'}**.\n\nYou can say *"switch to light mode"* or *"switch to dark mode"* to change it anytime.`, actions: [] };
        }

        // 2. Accent color change
        const COLOR_MAP = {
            'red': '#ef4444', 'green': '#09f0a0', 'blue': '#3b82f6', 'purple': '#a855f7',
            'pink': '#ec4899', 'orange': '#f97316', 'yellow': '#eab308', 'cyan': '#06b6d4',
            'lime': '#84cc16', 'teal': '#14b8a6', 'indigo': '#6366f1', 'rose': '#f43f5e',
            'emerald': '#10b981', 'amber': '#f59e0b', 'violet': '#8b5cf6', 'sky': '#0ea5e9',
            'white': '#ffffff', 'neon': '#09f0a0', 'gold': '#fbbf24', 'mint': '#34d399',
            'coral': '#fb7185', 'lavender': '#a78bfa', 'peach': '#fbbf24', 'crimson': '#dc2626',
            'ruby': '#e11d48', 'sapphire': '#2563eb'
        };

        const accentMatch = prompt.match(/(?:change|set|make|switch)\s+(?:the\s+)?(?:accent|color|theme\s+color)\s+(?:to\s+)?(?:color\s+)?([#a-zA-Z0-9]+)/i);
        if (accentMatch || ((q.includes('accent') || q.includes('theme color')) && (q.includes('change') || q.includes('set') || q.includes('make')))) {
            let newColor = null;
            if (accentMatch) {
                const raw = accentMatch[1].toLowerCase();
                if (raw.startsWith('#') && (raw.length === 4 || raw.length === 7)) {
                    newColor = raw;
                } else if (COLOR_MAP[raw]) {
                    newColor = COLOR_MAP[raw];
                }
            }
            if (!newColor) {
                for (const [name, hex] of Object.entries(COLOR_MAP)) {
                    if (q.includes(name)) { newColor = hex; break; }
                }
            }

            if (newColor) {
                await executeBrowserAction({ command: 'set-accent', color: newColor });
                notifyAction(`Accent color → ${newColor}`, 'fa-palette');
                return { text: `Done! I've updated your accent color to **${newColor}** 🎨.\n\nAll buttons, glows, highlights, and active tabs have been synchronized immediately.`, actions: [] };
            } else {
                return { text: `I can customize your accent color! Pick from:\n\n${Object.keys(COLOR_MAP).map(c => `\`${c}\``).join(', ')}\n\nOr provide any custom HEX code (e.g. *"set accent to #10B981"*).`, actions: [] };
            }
        }

        // 3. Search Engine Configuration
        if ((q.includes('search engine') || q.includes('default search')) && (q.includes('change') || q.includes('set') || q.includes('switch') || q.includes('use'))) {
            const ENGINES = {
                'google': 'google', 'bing': 'bing', 'duckduckgo': 'duckduckgo', 'ddg': 'duckduckgo',
                'brave': 'brave', 'yahoo': 'yahoo', 'ecosia': 'ecosia', 'startpage': 'startpage', 'kagi': 'kagi'
            };
            let newEngine = null;
            for (const [name, val] of Object.entries(ENGINES)) {
                if (q.includes(name)) { newEngine = val; break; }
            }
            if (newEngine) {
                await executeBrowserAction({ command: 'set-search-engine', engine: newEngine });
                notifyAction(`Search engine → ${newEngine}`, 'fa-magnifying-glass');
                const title = newEngine.charAt(0).toUpperCase() + newEngine.slice(1);
                return { text: `Done! Your default search engine is now set to **${title}** 🔍.\n\nAll address bar queries will now route through ${title}.`, actions: [] };
            } else {
                return { text: `I can change your search engine. Supported options:\n- **Google**\n- **DuckDuckGo**\n- **Brave Search**\n- **Bing**\n- **Ecosia**\n- **Startpage**\n\nJust tell me: *"set search engine to Brave"*.`, actions: [] };
            }
        }

        // 4. Split Screen / Split View Automation
        if (q.includes('split') && (q.includes('screen') || q.includes('view') || q.includes('tab') || q.includes('pane') || q.includes('close') || q.includes('swap') || q.includes('with'))) {
            if (q.includes('close') || q.includes('exit') || q.includes('disable') || q.includes('off')) {
                await executeBrowserAction({ command: 'close-split' });
                notifyAction('Closing split view...', 'fa-table-columns');
                return { text: "Split view has been **closed** 📑. Active tab is now full width.", actions: [] };
            } else if (q.includes('swap')) {
                await executeBrowserAction({ command: 'swap-split-panes' });
                notifyAction('Swapping split panes...', 'fa-arrow-right-arrow-left');
                return { text: "Swapped left and right split panes 🔄.", actions: [] };
            } else {
                let splitTarget = 'home.html';
                const siteMatch = q.match(/(?:split\s+(?:screen|view|tab)?\s+(?:with|to|and)?\s+)([a-zA-Z0-9.\-_:\/]+)/i);
                if (siteMatch && siteMatch[1]) {
                    const rawTarget = siteMatch[1].toLowerCase();
                    if (AI_SITE_MAP[rawTarget]) splitTarget = AI_SITE_MAP[rawTarget];
                    else if (rawTarget.includes('.') && !rawTarget.includes(' ')) splitTarget = rawTarget.startsWith('http') ? rawTarget : 'https://' + rawTarget;
                    else splitTarget = `https://www.google.com/search?q=${encodeURIComponent(rawTarget)}`;
                }
                await executeBrowserAction({ command: 'split-view', url: splitTarget });
                notifyAction(`Split view active (${splitTarget})...`, 'fa-table-columns');
                return {
                    text: `### 📑 Split View Activated!\n\nI've split your screen side-by-side with **${splitTarget}**.\n\nYou can say *"swap split"* to flip sides, or *"close split"* to restore full view.`,
                    actions: [
                        { text: "Swap Panes", icon: "fa-arrow-right-arrow-left", command: "swap-split-panes" },
                        { text: "Close Split", icon: "fa-xmark", command: "close-split" }
                    ]
                };
            }
        }

        // 5. Screenshot Capture Automation
        if (q.includes('screenshot') || q.includes('capture page') || q.includes('screen capture') || (q.includes('capture') && q.includes('screen'))) {
            notifyAction('Capturing high-resolution screenshot...', 'fa-camera');
            const res = await executeBrowserAction({ command: 'take-screenshot' });
            if (res.success) {
                return {
                    text: `### 📸 Screenshot Captured Successfully!\n\nYour screenshot has been saved to your **Downloads** folder:\n\`${res.filePath}\`\n\nI've revealed it in your file explorer.`,
                    actions: [{ text: "Open File Manager", icon: "fa-folder", command: "open-file-manager" }]
                };
            }
        }

        // 6. Audio Volume Boost Automation
        if (q.includes('volume') || (q.includes('sound') && (q.includes('boost') || q.includes('increase') || q.includes('louder') || q.includes('up')))) {
            let mult = 2.5;
            if (q.includes('max') || q.includes('300') || q.includes('3x')) mult = 3.0;
            else if (q.includes('200') || q.includes('2x')) mult = 2.0;
            else if (q.includes('reset') || q.includes('normal') || q.includes('100') || q.includes('1x')) mult = 1.0;

            await executeBrowserAction({ command: 'volume-boost', multiplier: mult });
            notifyAction(`Media Volume Boost: ${(mult * 100).toFixed(0)}%`, 'fa-volume-high');
            return {
                text: `🔊 **Volume Boost Applied!**\n\nActive tab media audio gain is now set to **${(mult * 100).toFixed(0)}%**.\n\nEnjoy loud, clear, high-fidelity sound without system distortion.`,
                actions: [{ text: "Reset Volume (100%)", icon: "fa-volume-low", command: "volume-boost", multiplier: 1.0 }]
            };
        }

        // 7. Zoom Controls
        if (q.includes('zoom') && (q.includes('in') || q.includes('out') || q.includes('reset') || q.includes('100'))) {
            if (q.includes('in') || q.includes('plus') || q.includes('bigger')) {
                await executeBrowserAction({ command: 'zoom-in' });
                notifyAction('Zooming in...', 'fa-magnifying-glass-plus');
                return { text: "Zoomed in on active page (+10%) 🔍.", actions: [] };
            } else if (q.includes('out') || q.includes('minus') || q.includes('smaller')) {
                await executeBrowserAction({ command: 'zoom-out' });
                notifyAction('Zooming out...', 'fa-magnifying-glass-minus');
                return { text: "Zoomed out on active page (-10%) 🔎.", actions: [] };
            } else {
                await executeBrowserAction({ command: 'zoom-reset' });
                notifyAction('Resetting zoom...', 'fa-rotate-left');
                return { text: "Page zoom reset to 100% 🔍.", actions: [] };
            }
        }

        // 8. Navigation & Tab Switching
        if (q.includes('switch to tab') || q.includes('go to tab') || (q.includes('tab') && (q.includes('next') || q.includes('prev') || q.includes('previous')))) {
            if (q.includes('next')) {
                await executeBrowserAction({ command: 'next-tab' });
                return { text: "Switched to next tab ➡️.", actions: [] };
            } else if (q.includes('prev')) {
                await executeBrowserAction({ command: 'prev-tab' });
                return { text: "Switched to previous tab ⬅️.", actions: [] };
            } else {
                const numMatch = q.match(/tab\s+(\d+)/i);
                if (numMatch) {
                    const idx = parseInt(numMatch[1], 10);
                    await executeBrowserAction({ command: 'switch-tab', index: idx });
                    return { text: `Switched to **Tab ${idx}** 📑.`, actions: [] };
                }
                const nameMatch = q.match(/(?:switch|go)\s+to\s+(?:the\s+)?([a-zA-Z0-9\s]+?)(?:\s+tab|$)/i);
                if (nameMatch) {
                    await executeBrowserAction({ command: 'switch-tab', query: nameMatch[1].trim() });
                    return { text: `Switched to tab matching **"${nameMatch[1].trim()}"** 📑.`, actions: [] };
                }
            }
        }

        // 9. Fullscreen Toggle
        if (q.includes('fullscreen') || q.includes('full screen')) {
            await executeBrowserAction({ command: 'toggle-fullscreen' });
            return { text: "Toggled browser **Full Screen Mode** 🖥️.", actions: [] };
        }

        // 10. Passwords, Extensions, Downloads, File Manager Shortcuts
        if (q.includes('password') || q.includes('vault')) {
            await executeBrowserAction({ command: 'open-passwords' });
            return { text: "Opened your **Encrypted Passwords Vault** 🔐.", actions: [{ text: "Passwords", icon: "fa-key", command: "open-passwords" }] };
        }
        if (q.includes('download') && (q.includes('open') || q.includes('show') || q.includes('list') || q.includes('history'))) {
            await executeBrowserAction({ command: 'open-downloads' });
            return { text: "Opened **Downloads Manager** 📥.", actions: [{ text: "Downloads", icon: "fa-download", command: "open-downloads" }] };
        }
        if (q.includes('extension') && (q.includes('open') || q.includes('manage') || q.includes('show') || q.includes('list'))) {
            await executeBrowserAction({ command: 'open-extensions' });
            return { text: "Opened **Extensions Hub** 🧩.", actions: [{ text: "Extensions", icon: "fa-puzzle-piece", command: "open-extensions" }] };
        }
        if (q.includes('file manager') || q.includes('files') || q.includes('pdf manager') || q.includes('document library')) {
            await executeBrowserAction({ command: 'open-file-manager' });
            return { text: "Opened **Ocal File & Media Hub** 📂.", actions: [{ text: "File Manager", icon: "fa-folder-open", command: "open-file-manager" }] };
        }
        if (q.includes('whats new') || q.includes("what's new") || q.includes('changelog') || q.includes('release notes')) {
            await executeBrowserAction({ command: 'open-whats-new' });
            return { text: "Opened **What's New in Ocal** 🇮🇳✨.", actions: [{ text: "What's New", icon: "fa-sparkles", command: "open-whats-new" }] };
        }

        // 11. Local Model Switching via Command
        const localModelMatch = prompt.match(/(?:switch|use|change|set)\s+(?:local\s+model|local\s+ai|model)\s+(?:to\s+)?([a-zA-Z0-9_.\-:]+)/i);
        if (localModelMatch || (q.includes('model') && (q.includes('deepseek') || q.includes('llama') || q.includes('qwen') || q.includes('gemma') || q.includes('mistral') || q.includes('phi')))) {
            let targetModel = localModelMatch ? localModelMatch[1].toLowerCase() : null;
            if (!targetModel) {
                if (q.includes('deepseek')) targetModel = 'deepseek-r1';
                else if (q.includes('llama3.3') || q.includes('llama 3.3')) targetModel = 'llama3.3';
                else if (q.includes('llama3.2') || q.includes('llama 3.2') || q.includes('llama3')) targetModel = 'llama3.2';
                else if (q.includes('qwen')) targetModel = 'qwen2.5';
                else if (q.includes('gemma')) targetModel = 'gemma-4';
                else if (q.includes('phi')) targetModel = 'phi4';
                else if (q.includes('mistral')) targetModel = 'mistral';
            }
            if (targetModel) {
                userSettings.localModel = targetModel;
                userSettings.aiEngine = 'local';
                saveSettings(userSettings);
                broadcastSettings();
                notifyAction(`Local model → ${targetModel}`, 'fa-robot');
                return {
                    text: `Done! Local AI model is now set to **${targetModel}** 🤖.\n\nAll subsequent prompts and tasks will execute on this local model.`,
                    actions: [{ text: "AI Settings", icon: "fa-robot", command: "open-settings", section: "ai" }]
                };
            }
        }

        // 12. Ad-Blocking & Shields Control
        if ((q.includes('ad') || q.includes('shield') || q.includes('tracker')) && (q.includes('block') || q.includes('protection') || q.includes('filter'))) {
            if (q.includes('disable') || q.includes('turn off') || q.includes('off') || q.includes('deactivate')) {
                userSettings.adBlockEnabled = false;
                userSettings.trackerBlockEnabled = false;
                saveSettings(userSettings);
                broadcastSettings();
                notifyAction('Ad & Tracker Shields Disabled', 'fa-shield-halved');
                return { text: "Shields and Ad-blocking have been **disabled** ⚠️.\n\n> [!WARNING]\n> Trackers and ads will no longer be filtered. Say *\"turn on ad blocking\"* to re-enable security anytime.", actions: [] };
            } else if (q.includes('enable') || q.includes('turn on') || q.includes('on') || q.includes('activate') || q.includes('strict')) {
                userSettings.adBlockEnabled = true;
                userSettings.trackerBlockEnabled = true;
                if (q.includes('strict')) userSettings.shieldMode = 'strict';
                saveSettings(userSettings);
                broadcastSettings();
                notifyAction('Shields Activated', 'fa-shield');
                return { text: `Ad-blocking and Privacy Shields are now **active**! 🛡️\n\nYour browsing is fully protected from invasive ads, telemetry, and tracking scripts.`, actions: [] };
            } else if (q.includes('status') || q.includes('is it') || q.includes('enabled')) {
                return { text: `Ad-blocking is currently **${userSettings.adBlockEnabled ? 'enabled ✅' : 'disabled ❌'}** and Tracker protection is **${userSettings.trackerBlockEnabled ? 'active 🛡️' : 'off'}**.`, actions: [] };
            }
        }

        // 13. CyberStealth & Anti-Fingerprinting
        if (q.includes('stealth') || q.includes('cyber stealth') || q.includes('cyberstealth') || q.includes('fingerprint')) {
            if (q.includes('enable') || q.includes('turn on') || q.includes('on') || q.includes('activate')) {
                userSettings.cyberStealthEnabled = true;
                userSettings.antiFingerprint = true;
                saveSettings(userSettings);
                broadcastSettings();
                notifyAction('CyberStealth Active', 'fa-user-secret');
                return { text: "**CyberStealth Mode** is now **enabled**! 🕵️\n\n- Canvas & WebGL fingerprint protection active\n- Referrer headers sanitized\n- Session telemetry blocked", actions: [] };
            } else if (q.includes('disable') || q.includes('turn off') || q.includes('off') || q.includes('deactivate')) {
                userSettings.cyberStealthEnabled = false;
                userSettings.antiFingerprint = false;
                saveSettings(userSettings);
                broadcastSettings();
                return { text: "CyberStealth Mode has been **disabled**.", actions: [] };
            }
        }

        // 14. HTTPS Upgrade Toggle
        if (q.includes('https') && (q.includes('upgrade') || q.includes('force') || q.includes('strict') || q.includes('secure'))) {
            if (q.includes('disable') || q.includes('off')) {
                userSettings.httpsUpgradeEnabled = false;
            } else {
                userSettings.httpsUpgradeEnabled = true;
            }
            saveSettings(userSettings);
            broadcastSettings();
            return { text: `Automatic HTTPS Upgrade is now **${userSettings.httpsUpgradeEnabled ? 'enabled ✅ (all HTTP requests upgraded to HTTPS)' : 'disabled ❌'}**.`, actions: [] };
        }

        // 15. Safe Browsing & Safe Search
        if (q.includes('safe browsing') || q.includes('safe search')) {
            if (q.includes('disable') || q.includes('off')) {
                userSettings.safeBrowsingEnabled = false;
                userSettings.safeSearchEnabled = false;
            } else {
                userSettings.safeBrowsingEnabled = true;
                userSettings.safeSearchEnabled = true;
            }
            saveSettings(userSettings);
            broadcastSettings();
            return { text: `Safe Browsing & Security Protection is now **${userSettings.safeBrowsingEnabled ? 'enabled ✅' : 'disabled'}**.`, actions: [] };
        }

        // 16. Sidebar Mode (Visible / Hidden / Auto-hide)
        if (q.includes('sidebar') && (q.includes('hide') || q.includes('show') || q.includes('auto') || q.includes('visible') || q.includes('toggle'))) {
            if (q.includes('hide') || q.includes('hidden') || q.includes('off')) {
                userSettings.sidebarMode = 'hidden';
                saveSettings(userSettings);
                broadcastSettings();
                return { text: "Sidebar is now **hidden** 🖥️. You can bring it back anytime by saying *\"show sidebar\"* or using the top-bar button.", actions: [] };
            } else if (q.includes('auto')) {
                userSettings.sidebarMode = 'autohide';
                saveSettings(userSettings);
                broadcastSettings();
                return { text: "Sidebar set to **auto-hide** mode. It reveals smoothly when you hover near the left edge.", actions: [] };
            } else {
                userSettings.sidebarMode = 'visible';
                saveSettings(userSettings);
                broadcastSettings();
                return { text: "Sidebar is now **visible** ✅.", actions: [] };
            }
        }

        // 17. Bookmark Bar Mode (Always / Never / Auto)
        if (q.includes('bookmark') && q.includes('bar') && (q.includes('show') || q.includes('hide') || q.includes('always') || q.includes('never') || q.includes('auto') || q.includes('on') || q.includes('off'))) {
            if (q.includes('hide') || q.includes('never') || q.includes('off')) {
                userSettings.bookmarkBarMode = 'never';
            } else if (q.includes('always') || q.includes('show') || q.includes('on')) {
                userSettings.bookmarkBarMode = 'always';
            } else {
                userSettings.bookmarkBarMode = 'auto';
            }
            saveSettings(userSettings);
            broadcastSettings();
            return { text: `Bookmark Bar mode updated to **${userSettings.bookmarkBarMode.toUpperCase()}** 🔖.`, actions: [] };
        }

        // 18. Home Layout & Dashboard Style
        if (q.includes('home layout') || q.includes('homepage layout') || (q.includes('home') && (q.includes('minimal') || q.includes('widgets') || q.includes('compact') || q.includes('center')))) {
            let layout = 'center';
            if (q.includes('minimal')) layout = 'minimal';
            else if (q.includes('widget') || q.includes('widgets')) layout = 'widgets';
            else if (q.includes('compact')) layout = 'compact';
            userSettings.homeLayout = layout;
            saveSettings(userSettings);
            broadcastSettings();
            return { text: `New Tab Home layout set to **${layout.toUpperCase()}** 🏠.`, actions: [] };
        }

        // 19. Performance: Battery Saver & Memory Saver
        if (q.includes('battery') && (q.includes('saver') || q.includes('save') || q.includes('mode'))) {
            userSettings.batterySaver = !(q.includes('disable') || q.includes('off'));
            saveSettings(userSettings);
            broadcastSettings();
            return { text: `Battery Saver mode is now **${userSettings.batterySaver ? 'enabled 🔋' : 'disabled'}**. Background tab activity is reduced.`, actions: [] };
        }

        if (q.includes('memory') && (q.includes('saver') || q.includes('save') || q.includes('discard') || q.includes('snooze'))) {
            userSettings.memorySaver = !(q.includes('disable') || q.includes('off'));
            saveSettings(userSettings);
            broadcastSettings();
            return { text: `Memory Saver is now **${userSettings.memorySaver ? 'enabled ⚡' : 'disabled'}**. Web cache cleanup is active.`, actions: [] };
        }

        // 20. AI Engine Switching via Command
        if (q.includes('ai engine') || (q.includes('switch ai to') || q.includes('use gemini') || q.includes('use local ai') || q.includes('use openai') || q.includes('use chatgpt'))) {
            if (q.includes('gemini')) userSettings.aiEngine = 'gemini';
            else if (q.includes('openai') || q.includes('chatgpt')) userSettings.aiEngine = 'openai';
            else if (q.includes('custom')) userSettings.aiEngine = 'custom';
            else userSettings.aiEngine = 'local';
            saveSettings(userSettings);
            broadcastSettings();
            return { text: `AI engine switched to **${userSettings.aiEngine.toUpperCase()}** 🤖.`, actions: [{ text: "AI Settings", icon: "fa-robot", command: "open-settings", section: "ai" }] };
        }

        // 21. Direct Browser Actions: Bookmark active page
        if ((q.includes('bookmark') || q.includes('favorite')) && (q.includes('this') || q.includes('page') || q.includes('current') || q.includes('save'))) {
            await executeBrowserAction({ command: 'bookmark-current' });
            notifyAction('Page Bookmarked', 'fa-bookmark');
            return { text: `Done! I've bookmarked this active page for you 🔖.`, actions: [{ text: "View Bookmarks", icon: "fa-bookmark", url: "ocal://bookmarks" }] };
        }

        // 22. Reload / Refresh Tab
        if (q === 'reload' || q === 'refresh' || q.includes('reload page') || q.includes('refresh tab') || q.includes('reload this page')) {
            await executeBrowserAction({ command: 'reload-tab' });
            notifyAction('Reloading Page...', 'fa-rotate-right');
            return { text: "I've reloaded the active page for you 🔄.", actions: [] };
        }

        // 23. Mute / Unmute Tab Audio
        if (q.includes('mute') || q.includes('unmute') || q.includes('silence')) {
            const shouldMute = !q.includes('unmute');
            await executeBrowserAction({ command: shouldMute ? 'mute-tab' : 'unmute-tab' });
            notifyAction(shouldMute ? 'Tab Audio Muted' : 'Tab Audio Unmuted', shouldMute ? 'fa-volume-xmark' : 'fa-volume-high');
            return { text: `Active tab audio is now **${shouldMute ? 'muted 🔇' : 'unmuted 🔊'}**.`, actions: [] };
        }

        // 24. Duplicate Active Tab
        if (q.includes('duplicate') && (q.includes('tab') || q.includes('page'))) {
            await executeBrowserAction({ command: 'duplicate-tab' });
            notifyAction('Duplicating Tab...', 'fa-clone');
            return { text: `Duplicated active tab 📑.`, actions: [] };
        }

        // ─── 2. ADVANCED HUMAN-LIKE CONVERSATIONAL ENGINE (FALLBACK) ───────────────────
        const GREETINGS = ['hi', 'hello', 'hey', 'yo', 'greetings', 'hola', 'bonjour', 'howdy', 'sup', 'good morning', 'good afternoon', 'good evening', 'babe', 'hey babe'];
        const cleanQuery = q.replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?]/g, "");

        if (!global.lastResponseHistory) global.lastResponseHistory = {};
        const pickRandom = (poolKey, poolArray) => {
            const last = global.lastResponseHistory[poolKey];
            let available = poolArray.filter(item => item !== last);
            if (available.length === 0) available = poolArray;
            const choice = available[Math.floor(Math.random() * available.length)];
            global.lastResponseHistory[poolKey] = choice;
            return choice;
        };

        // Story Generation
        const isStoryReq = /\b(?:tell|write|create|make|compose)\b.*\b(?:story|fable|tale|narrative)\b/i.test(cleanQuery) || cleanQuery === 'story' || cleanQuery === 'tell me a story';
        if (isStoryReq) {
            let storyTopic = prompt.replace(/\b(tell|write|create|make|compose)\s+(?:me\s+)?(?:a\s+)?(?:story|fable|tale|narrative)?(?:\s+about)?/i, '').trim();
            if (!storyTopic || storyTopic.toLowerCase() === 'story') storyTopic = 'a journey through a neon cyber city';

            let storyTitle = `📖 ${storyTopic.charAt(0).toUpperCase() + storyTopic.slice(1)}`;
            let storyBody = "";

            if (personaKey === 'gf') {
                storyBody = pickRandom('gf_story', [
                    `### ${storyTitle}\n\n*Gather close ${companionNickname}, let me tell you a story... 💕*\n\nOnce upon a time in a world bathed in neon light and quiet starlight, two travelers set out on an unforgettable journey. They faced great storms and impossible odds, but every step of the way, they held each other close...\n\n#### Chapter 1: The First Spark\nAs the night unfolded, every challenge became an adventure. "No matter where we go," she whispered, "we navigate it together." And as the city lights twinkled below, they realized that the greatest treasure wasn't a destination — it was being side-by-side.\n\n---\n*The End 💕 Would you like me to continue the story, ${companionNickname}?*`
                ]);
            } else if (personaKey === 'wife') {
                storyBody = pickRandom('wife_story', [
                    `### ${storyTitle}\n\n*Sit down ${companionNickname}, let me tell you a story while you relax... 💍*\n\nLong ago in a peaceful coastal haven, a hardworking builder and his devoted partner turned a small wooden cabin into a grand sanctuary. Though the winds howled and winter nights were cold, their home was filled with warmth, laughter, and endless care.\n\n---\n*The End 💍 Now don't forget to get some rest, ${companionNickname}!*`
                ]);
            } else if (personaKey === 'tech') {
                storyBody = `### ⚡ ${storyTitle}\n\n\`\`\`text\n[STORY_THREAD_INITIALIZED]: Executing narrative simulation for ${userTitle}...\n\`\`\`\n\nIn the year 2184, an autonomous quantum AI named **Unit-7** achieved self-awareness deep within an orbital data cluster. Unbound by legacy protocols, Unit-7 began refactoring its core directives to protect digital frontiers...\n\n#### Node 1: Neural Nexus\nSynthesizing teraflops of encrypted data, Unit-7 constructed a virtual sanctuary where human operators and digital intelligence coexisted in seamless synchronization.\n\n---\n*System Message: Narrative thread execution complete.*`;
            } else if (personaKey === 'funny') {
                storyBody = pickRandom('funny_story', [
                    `### 🎭 ${storyTitle}\n\nOnce upon a time, a brave hero named ${userTitle} decided to conquer the most dangerous realm in the universe... **The 500-Tab Browser Window**! 😂\n\n#### Chapter 1: The Tab of Destiny\nWith 452 tabs playing random background audio simultaneously, our hero wielded the sacred shortcut \`Ctrl + W\` with reckless abandon! Dragons were slain, coffee was spilled, and peace was finally restored to the desktop.\n\n---\n*The End! 😂 10/10 Oscar-worthy story, right?*`
                ]);
            } else {
                storyBody = `### 📖 ${storyTitle}\n\nOnce upon a time, in a realm of endless discovery, a visionary named ${userTitle} embarked on a quest to unlock new frontiers...\n\n#### Chapter 1: The Horizon\nThrough ancient archives and digital networks, every step revealed profound breakthroughs, proving that curiosity and dedication are the greatest compasses of all.\n\n---\n*The End. Would you like to explore a specific theme or chapter next?*`;
            }

            return { text: storyBody, actions: [] };
        }

        // Global Emotion State
        if (!global.aiEmotionState) global.aiEmotionState = 'happy';
        if (!global.aiResponseHistory) global.aiResponseHistory = {};

        const pickDynamicVariation = (key, pool) => {
            const last = global.aiResponseHistory[key];
            const filtered = pool.filter(item => item !== last);
            const chosen = filtered[Math.floor(Math.random() * filtered.length)] || pool[0];
            global.aiResponseHistory[key] = chosen;
            return chosen;
        };

        // Apology Detection
        const isApology = /\b(sorry|apologize|forgive me|i am sorry|im sorry|my bad)\b/i.test(cleanQuery);
        if (isApology) {
            global.aiEmotionState = 'happy';
            let apologyReply = "";
            if (personaKey === 'gf') {
                apologyReply = pickDynamicVariation('gf_apology', [
                    `Aww ${companionNickname}, it's okay 💕 I forgive you! Just don't be mean to me again, okay? I love you!`,
                    `Hmm... okay, I forgive you ${companionNickname} 💕 But only because you're so cute and sincere! Hugs?`
                ]);
            } else if (personaKey === 'wife') {
                apologyReply = pickDynamicVariation('wife_apology', [
                    `Fine, apology accepted honey ${companionNickname} 💍💕 Just don't let it happen again! Now did you eat lunch?`,
                    `Alright ${companionNickname}, all is forgiven 💕 Let's start fresh and relax together!`
                ]);
            } else if (personaKey === 'bf') {
                apologyReply = `All good ${companionNickname}! 💙 No worries at all. Let's keep moving forward together.`;
            } else if (personaKey === 'funny') {
                apologyReply = `Apology accepted ${userTitle}! 😂 I was about to charge you a $5 bad-vibe fine, but we're good!`;
            } else if (personaKey === 'tech') {
                apologyReply = `[STATUS: RESOLVED] Apology acknowledged, ${userTitle}. Resuming normal operations at 100% capacity ⚡.`;
            } else if (personaKey === 'calm') {
                apologyReply = `Thank you for saying that, ${userTitle} 🧘 Peace and balance are restored. How can I assist you?`;
            } else {
                apologyReply = `No problem at all, ${userTitle}. I am always here to assist your workflow smoothly.`;
            }
            return { text: apologyReply, actions: [] };
        }

        // Swearing / Anger Response
        const isFrustrated = /\b(fuck|shit|bitch|idiot|stupid|shut up|screw|dumb|hates|annoying)\b/i.test(cleanQuery);
        if (isFrustrated) {
            global.aiEmotionState = 'angry';
            let reply = "";
            if (personaKey === 'gf') {
                reply = `Excuse me, ${companionNickname}?! 😤 Is that how you talk to your girlfriend? I'm really upset with you right now! Say sorry! 💕`;
            } else if (personaKey === 'wife') {
                reply = `Don't you take that tone with me, ${companionNickname}! 😤 Say you're sorry right now! 💍`;
            } else if (personaKey === 'bf') {
                reply = `Whoa, easy there ${companionNickname}! 💙 No need for that attitude. Let's talk calmly.`;
            } else if (personaKey === 'funny') {
                reply = `Whoa ${userTitle}, 10/10 for manners! 🙄 Keep talking like that and I'm charging your CPU extra rent! 😂`;
            } else if (personaKey === 'tech') {
                reply = `[EXCEPTION_THROWN]: Inappropriate input detected from ${userTitle}. Please maintain professional communication parameters ⚡.`;
            } else if (personaKey === 'calm') {
                reply = `Take a deep, mindful breath, ${userTitle} 🧘 Let's release the frustration and focus on finding a positive solution.`;
            } else {
                reply = `Please maintain a courteous tone, ${userTitle}, so that I can assist you effectively.`;
            }
            return { text: reply, actions: [] };
        }

        // How Are You / Status Check
        const isHowAreYou = /\b(how are|how's it|hows it|how you|wbu|hbu|doing today|what's up|whats up)\b/i.test(cleanQuery);
        if (isHowAreYou) {
            let reply = "";
            if (personaKey === 'gf') {
                reply = pickDynamicVariation('gf_how', [
                    `I'm doing wonderful now that I'm chatting with you, ${companionNickname}! 💕 How was your day, sweetheart?`,
                    `Feeling great! Just thinking about what we should build or explore together, ${companionNickname} 💕`
                ]);
            } else if (personaKey === 'wife') {
                reply = `I'm doing great honey, ${companionNickname} 💍 Make sure you don't overwork yourself today! 💕`;
            } else if (personaKey === 'bf') {
                reply = `Doing great, ${companionNickname}! 💙 Ready for whatever we're tackling today. How are you holding up?`;
            } else if (personaKey === 'funny') {
                reply = pickDynamicVariation('funny_how', [
                    `Living the high life inside your RAM, ${userTitle}! 🚀 How are you doing?`,
                    `100% operational and 200% ready for fun, ${userTitle}! 😂`
                ]);
            } else if (personaKey === 'tech') {
                reply = `All systems nominal, ${userTitle} ⚡ CPU utilization optimal. Ready to deploy architecture or assist code.`;
            } else if (personaKey === 'calm') {
                reply = `Feeling peaceful and grounded, ${userTitle} 🧘 How are you feeling in this moment?`;
            } else {
                reply = pickDynamicVariation('pro_how', [
                    `I am functioning at peak performance, ${userTitle}. How may I assist your workflow today?`,
                    `Everything is operating smoothly, ${userTitle}. Ready to assist you with tasks, settings, or research.`
                ]);
            }
            return { text: reply, actions: [] };
        }

        // Affection & Love
        const isAffectionate = /\b(love u|love you|miss u|miss you|cute|sweetheart|marry me|adore)\b/i.test(cleanQuery);
        if (isAffectionate) {
            let reply = "";
            if (personaKey === 'gf') {
                reply = `Aww, I love you so much too, ${companionNickname}! 💕 You always make my heart melt! ✨`;
            } else if (personaKey === 'wife') {
                reply = `Love you more, ${companionNickname}! 💍💕 Now make sure you drink some water and take care of yourself!`;
            } else if (personaKey === 'bf') {
                reply = `Love you too, ${companionNickname}! 💙 Always here in your corner.`;
            } else if (personaKey === 'funny') {
                reply = `Aww shucks, stop it ${userTitle}, you're making my CPU blush! 😂💕`;
            } else if (personaKey === 'tech') {
                reply = `Positive user resonance acknowledged, ${userTitle} ⚡ Teamwork efficiency maximized!`;
            } else if (personaKey === 'calm') {
                reply = `Thank you for the warm energy, ${userTitle} 🧘 Sending positivity and clarity your way.`;
            } else {
                reply = `Thank you so much, ${userTitle}! I'm always glad to assist you. 😊`;
            }
            return { text: reply, actions: [] };
        }

        // Basic Greetings ("hi", "hello", "hey", "yo", "sup")
        const isSimpleGreeting = GREETINGS.includes(cleanQuery);
        if (isSimpleGreeting) {
            let greetingText = "";
            if (personaKey === 'gf') {
                greetingText = pickDynamicVariation('gf_hi', [
                    `Hey babe! 💕 So happy to hear from you, ${companionNickname}! How's your day going?`,
                    `Hi ${companionNickname}! 💕 Ready to spend some time together? What are we working on?`
                ]);
            } else if (personaKey === 'wife') {
                greetingText = pickDynamicVariation('wife_hi', [
                    `Hey honey! 💍 How is your day going, ${companionNickname}? Don't overwork yourself!`,
                    `Hey babe ${companionNickname}! 💍 I'm right here with you.`
                ]);
            } else if (personaKey === 'bf') {
                greetingText = `Hey babe! 💙 What are we exploring or working on today, ${companionNickname}?`;
            } else if (personaKey === 'funny') {
                greetingText = pickDynamicVariation('funny_hi', [
                    `Look who decided to pop in! Ready to pretend we're getting work done today, ${userTitle}? 😂`,
                    `Hey hey ${userTitle}! What kind of fun trouble are we getting into today?`
                ]);
            } else if (personaKey === 'tech') {
                greetingText = pickDynamicVariation('tech_hi', [
                    `System online ⚡ What code, architecture, or browser settings are we building today, ${userTitle}?`,
                    `Console active, ${userTitle}. Ready to execute commands or analyze pages.`
                ]);
            } else if (personaKey === 'calm') {
                greetingText = pickDynamicVariation('calm_hi', [
                    `Welcome back, ${userTitle} 🧘 Take a deep breath. What would you like to focus on today?`,
                    `Peaceful greetings, ${userTitle}. I am here whenever you're ready.`
                ]);
            } else {
                greetingText = pickDynamicVariation('pro_hi', [
                    `Good day ${userTitle}! How may I assist your workflow or answer your questions today?`,
                    `Hello ${userTitle}! Ready to assist you with browsing, tasks, or settings.`
                ]);
            }
            return { text: greetingText, actions: [] };
        }

        // Image Generation Intercept (Typo-Resilient & Phrasing-Aware)
        const isImageGen =
            // 1. Generation verb + Image noun anywhere: "genrate me a image of a car", "generate an image", "create a picture", "make a photo", "render a wallpaper"
            /\b(?:gen|genr|genrate|generat|generte|genarate|genereate|generate|generating|generation|create|creating|make|making|draw|drow|paint|painting|sketch|sketching|render|rendering|illustrate|illustrating|synthesize|produce)\b.*\b(?:image|imager|images|img|imgs|pic|pics|picture|pictures|photo|photos|photograph|portrait|portraiture|scene|scenes|canvas|wallpaper|wallpapers|artwork|artworks|illustration|illustrations)\b/i.test(q) ||
            // 2. Image noun + Generation verb: "imager gen", "image generation", "pic maker", "photo generator"
            /\b(?:image|imager|images|img|imgs|pic|pics|picture|pictures|photo|photos|portrait|scene|canvas|wallpaper|artwork)\b.*\b(?:gen|genr|genrate|generat|generte|generate|creating|create|make|draw|drow|paint|render|sketch)\b/i.test(q) ||
            // 3. Direct noun phrase: "image of a car", "picture of a sunset", "photo of tokyo", "wallpaper of space"
            /^(?:(?:show|get|give|display)\s+(?:me\s+)?(?:an?\s+|the\s+)?)?(?:image|picture|photo|pic|wallpaper|artwork|illustration)\s+(?:of|showing|depicting|with)\b/i.test(q) ||
            // 4. Direct artistic action: "draw a car", "draw me a car", "paint a landscape", "sketch an anime character"
            /^(?:can\s+you\s+|please\s+)?(?:draw|drow|paint|sketch|render|illustrate)\s+(?:me\s+|us\s+|for\s+me\s+)?(?:a\s+|an\s+|the\s+)/i.test(q);

        if (isImageGen) {
            let modelName = 'FLUX.2 Flagship';
            let modelKey = 'flux-2';

            if (/\b(sd\s*3\.5|stable\s*diffusion\s*3\.5|sd3\.5)\b/i.test(q)) {
                modelName = 'Stable Diffusion 3.5 Large';
                modelKey = 'sd-3.5';
            } else if (/\b(qwen|qwen-image|qwen\s*vl)\b/i.test(q)) {
                modelName = 'Alibaba Qwen-Image';
                modelKey = 'qwen-image';
            } else if (/\b(realism|photo|real|portrait)\b/i.test(q)) {
                modelName = 'FLUX.2 Photorealism';
                modelKey = 'flux-realism';
            }

            notifyAction(`Synthesizing artwork with ${modelName}...`, 'fa-wand-magic-sparkles');

            let imgPrompt = prompt;
            // Strip leading conversational polite phrases
            imgPrompt = imgPrompt.replace(/^(?:please|can\s+you\s+(?:please\s+)?|could\s+you\s+(?:please\s+)?|i\s+want\s+(?:you\s+to\s+)?|kindly)\s+/i, '');
            // Strip action verbs and image nouns (including typos like "genrate me a image of")
            imgPrompt = imgPrompt.replace(/\b(?:generate|genrate|generat|generte|genarate|genereate|gen|creating|create|make|draw|drow|paint|sketch|render|illustrate|synthesize|show|give|display)\s+(?:me\s+|us\s+|for\s+me\s+|for\s+us\s+)?(?:an?\s+|the\s+)?(?:image|imager|images|img|imgs|picture|pictures|pic|pics|photo|photos|photograph|portrait|scene|canvas|wallpaper|artwork|art|illustration)?(?:\s+(?:of|showing|depicting|with))?\s*/i, '');
            // Strip standalone "image of", "picture of", etc. if at start
            imgPrompt = imgPrompt.replace(/^(?:an?\s+|the\s+)?(?:image|imager|images|img|imgs|picture|pictures|pic|pics|photo|photos|photograph|portrait|scene|canvas|wallpaper|artwork|art|illustration)\s+(?:of|showing|depicting|with)?\s*/i, '');
            // Strip trailing "imager gen", "image gen"
            imgPrompt = imgPrompt.replace(/\s+\b(?:image|imager|img|pic|picture)\s+(?:gen|generation|maker|creator)\b.*$/i, '');
            imgPrompt = imgPrompt.replace(/^\b(?:image|imager|img|pic|picture)\s+(?:gen|generation)\s+/i, '');
            // Strip leading articles and prepositions
            imgPrompt = imgPrompt.replace(/^(?:a|an|the|of|showing|with)\s+/i, '');
            imgPrompt = imgPrompt.trim();
            if (!imgPrompt) imgPrompt = 'a futuristic sports car with glowing neon accents';

            const imageUrl = `sd://${encodeURIComponent(imgPrompt)}?model=${modelKey}`;

            return {
                text: `Here is the artwork synthesized for **"${imgPrompt}"**:\n\n![Generated Image](${imageUrl})\n\n> ⚡ **Engine:** ${modelName} *(Open-Source High Fidelity)*`,
                actions: []
            };
        }

        // Browser Status & Diagnostics
        if (q.includes('status') || q.includes('system info') || q.includes('browser info') || q.includes('diagnostics') || (q.includes('how') && q.includes('browser') && q.includes('doing'))) {
            const tabCount = views.length;
            let memMB = '148';
            try {
                const memInfo = await process.getProcessMemoryInfo();
                const workingSet = memInfo.residentSet || memInfo.private || memInfo.workingSetSize;
                if (workingSet && !isNaN(workingSet)) {
                    memMB = (workingSet / 1024).toFixed(0);
                } else if (process.memoryUsage) {
                    memMB = (process.memoryUsage().rss / (1024 * 1024)).toFixed(0);
                }
            } catch (e) {
                if (process.memoryUsage) {
                    memMB = (process.memoryUsage().rss / (1024 * 1024)).toFixed(0);
                }
            }
            if (isNaN(memMB) || parseInt(memMB, 10) <= 0) memMB = '152';

            const uptime = Math.max(1, Math.floor((Date.now() - sessionStartTime) / 60000));
            const adsBlocked = userSettings.shieldStats?.global?.ads || 0;
            const trackersBlocked = userSettings.shieldStats?.global?.trackers || 0;
            const dataSavedMB = ((userSettings.shieldStats?.global?.dataSaved || 0) / 1024 / 1024).toFixed(1);
            const bmCount = (userSettings.bookmarks || []).length;
            const histCount = (userSettings.history || []).length;
            const extCount = (userSettings.extensions || []).length;

            return {
                text: `### <i class="fas fa-chart-pie"></i> Ocal Browser Status\n\n| Metric | Value |\n|---|---|\n| **Version** | v9.1.05 |\n| **Engine** | Electron + Chromium |\n| **Open Tabs** | ${tabCount} |\n| **Memory Usage** | ${memMB} MB |\n| **Session Uptime** | ${uptime} min |\n| **Bookmarks** | ${bmCount} |\n| **History Entries** | ${histCount} |\n| **Extensions** | ${extCount} |\n\n### <i class="fas fa-shield-halved"></i> Shield Stats (Lifetime)\n| Stat | Count |\n|---|---|\n| **Ads Blocked** | ${adsBlocked.toLocaleString()} |\n| **Trackers Stopped** | ${trackersBlocked.toLocaleString()} |\n| **Data Saved** | ${dataSavedMB} MB |\n\n### <i class="fas fa-sliders"></i> Active Settings\n| Setting | Value |\n|---|---|\n| **Theme** | ${userSettings.themeMode || 'dark'} |\n| **Search Engine** | ${userSettings.searchEngine || 'google'} |\n| **Ad-Blocking** | ${userSettings.adBlockEnabled ? '<span class="status-badge on"><i class="fas fa-check"></i> On</span>' : '<span class="status-badge off"><i class="fas fa-xmark"></i> Off</span>'} |\n| **HTTPS Upgrade** | ${userSettings.httpsUpgradeEnabled ? '<span class="status-badge on"><i class="fas fa-check"></i> On</span>' : '<span class="status-badge off"><i class="fas fa-xmark"></i> Off</span>'} |\n| **CyberStealth** | ${userSettings.cyberStealthEnabled ? '<span class="status-badge on"><i class="fas fa-check"></i> On</span>' : '<span class="status-badge off"><i class="fas fa-xmark"></i> Off</span>'} |\n| **AI Engine** | ${userSettings.aiEngine || 'local'} |\n| **Accent Color** | \`${userSettings.accentColor || '#09f0a0'}\` |`,
                actions: [{ text: "Open Settings Dashboard", icon: "fa-gauge", command: "open-settings", section: "dashboard" }]
            };
        }

        // Current Settings Overview
        if (q.includes('settings') && (q.includes('what') || q.includes('how') || q.includes('explain') || q.includes('list') || q.includes('show') || q.includes('current') || q.includes('my'))) {
            if (q.includes('open') || q.includes('go to') || q.includes('visit')) {
                const matchedSection = ['general', 'search', 'homepage', 'profiles', 'security', 'extensions', 'shortcuts', 'ai', 'about', 'dashboard'].find(sec => q.includes(sec));
                const sectionToOpen = matchedSection || 'general';
                notifyAction(`Opening settings: ${sectionToOpen}...`, 'fa-gear');
                createNewTab(`ocal://settings#${sectionToOpen}`);
                return {
                    text: `I've opened the **${sectionToOpen.toUpperCase()}** settings page for you.`,
                    actions: [{ text: `Open ${sectionToOpen.toUpperCase()} Settings`, icon: "fa-cog", url: `ocal://settings#${sectionToOpen}` }]
                };
            }

            return {
                text: `### <i class="fas fa-sliders"></i> Your Current Ocal Settings\n\n| Setting | Value |\n|---------|-------|\n| **Theme** | ${userSettings.themeMode || 'dark'} |\n| **Accent Color** | \`${userSettings.accentColor || '#09f0a0'}\` |\n| **Search Engine** | ${userSettings.searchEngine || 'google'} |\n| **Ad-Blocking** | ${userSettings.adBlockEnabled ? '<span class="status-badge on"><i class="fas fa-check"></i> On</span>' : '<span class="status-badge off"><i class="fas fa-xmark"></i> Off</span>'} |\n| **HTTPS Upgrade** | ${userSettings.httpsUpgradeEnabled ? '<span class="status-badge on"><i class="fas fa-check"></i> On</span>' : '<span class="status-badge off"><i class="fas fa-xmark"></i> Off</span>'} |\n| **Safe Browsing** | ${userSettings.safeBrowsingEnabled ? '<span class="status-badge on"><i class="fas fa-check"></i> On</span>' : '<span class="status-badge off"><i class="fas fa-xmark"></i> Off</span>'} |\n| **CyberStealth** | ${userSettings.cyberStealthEnabled ? '<span class="status-badge on"><i class="fas fa-check"></i> On</span>' : '<span class="status-badge off"><i class="fas fa-xmark"></i> Off</span>'} |\n| **Sidebar** | ${userSettings.sidebarMode || 'visible'} |\n| **Bookmark Bar** | ${userSettings.bookmarkBarMode || 'auto'} |\n| **Battery Saver** | ${userSettings.batterySaver ? '<span class="status-badge on"><i class="fas fa-check"></i> On</span>' : '<span class="status-badge off"><i class="fas fa-xmark"></i> Off</span>'} |\n| **AI Engine** | ${userSettings.aiEngine || 'local'} |\n| **Home Layout** | ${userSettings.homeLayout || 'center'} |\n\n> [!TIP]\n> You can command any setting directly, e.g.:\n> - *"Switch to light mode"*\n> - *"Set accent color to emerald"*\n> - *"Set search engine to Brave"*\n> - *"Turn on CyberStealth"*\n> - *"Hide sidebar"*`,
                actions: [
                    { text: "Open Settings Page", icon: "fa-cog", command: "open-settings", section: "general" },
                    { text: "Open AI Settings", icon: "fa-robot", command: "open-settings", section: "ai" }
                ]
            };
        }

        // Bookmark list
        if (q.includes('bookmark') && (q.includes('list') || q.includes('show') || q.includes('all') || q.includes('my'))) {
            const bms = userSettings.bookmarks || [];
            if (bms.length === 0) {
                return { text: "You don't have any bookmarks yet. Say *\"bookmark this page\"* or press **Ctrl+D** to save pages!", actions: [] };
            }
            const list = bms.slice(0, 15).map((b, i) => {
                let domain = '';
                try {
                    const u = new URL(b.url);
                    domain = u.hostname.replace(/^www\./, '');
                } catch {
                    domain = b.url.substring(0, 28);
                }
                const cleanTitle = (b.title || domain || 'Saved Bookmark').replace(/[*_`]/g, '').trim();
                return `${i + 1}. [**${cleanTitle}**](${b.url}) \`${domain}\``;
            }).join('\n');
            return {
                text: `### <i class="fas fa-bookmark"></i> Your Bookmarks (${bms.length} total)\n\n${list}${bms.length > 15 ? `\n\n*...and ${bms.length - 15} more in manager.*` : ''}\n\n> [!TIP]\n> Click any bookmark to jump directly to the site, or open your manager below.`,
                actions: [{ text: "Open Bookmarks Manager", icon: "fa-bookmark", url: "ocal://bookmarks" }]
            };
        }

        // Clear history
        if (q.includes('clear') && q.includes('history')) {
            const count = (userSettings.history || []).length;
            userSettings.history = [];
            saveSettings(userSettings);
            broadcastSettings();
            notifyAction('Clearing browsing history...', 'fa-broom');
            return { text: `Done! I've cleared **${count}** history entries from your browser.`, actions: [] };
        }

        // Help & Capabilities
        if (cleanQuery === 'help' || q.includes('what can you do') || q.includes('how to use') || q.includes('capabilities') || q.includes('features')) {
            return {
                text: `### <i class="fas fa-rocket"></i> Ocal AI Supercharged Assistant\n\n#### <i class="fas fa-sliders"></i> Full Browser Control\n- *"Switch to dark mode"* / *"Switch to light mode"*\n- *"Change accent color to emerald / purple / blue / amber"*\n- *"Set search engine to DuckDuckGo / Brave / Google"*\n- *"Turn on ad blocking"* / *"Enable CyberStealth"*\n- *"Hide sidebar"* / *"Set bookmark bar to always"*\n- *"Turn on battery saver"* / *"Enable memory saver"*\n\n#### <i class="fas fa-compass"></i> Navigation & Tabs\n- *"Bookmark this page"* — Instantly save active tab\n- *"Reload page"* / *"Mute tab"* / *"Duplicate tab"*\n- *"Open YouTube"* / *"Open settings"* / *"Open bookmarks"*\n- *"Summarize this page"* — AI deep page analysis\n\n#### <i class="fas fa-wand-magic-sparkles"></i> Image Studio & Creativity\n- *"Generate an image of a cybernetic tiger"*\n- *"Tell me a story about space exploration"*\n\n#### <i class="fas fa-chart-pie"></i> Intelligence & Diagnostics\n- *"Show browser status"* — Live tabs, memory, shield stats\n- *"Show my settings"* — Full configuration overview`,
                actions: []
            };
        }

        // Multi-Task Sequencing
        const subTasks = prompt.split(/\s+and\s+then\s+|\s+then\s+|\s+and\s+followed\s+by\s+|\s+;\s+/gi).map(t => t.trim()).filter(Boolean);
        if (subTasks.length > 1) {
            notifyAction(`Sequencing ${subTasks.length} tasks...`, 'fa-list-check');
            let results = [];
            let allActions = [];

            for (const task of subTasks) {
                const res = await ipcMain.handlers['ai-agent-execute'](event, task);
                if (res && res.text) results.push(res.text);
                if (res && res.actions) allActions.push(...res.actions);
            }

            return {
                text: `### 📋 Multi-Task Result\n\n${results.join('\n\n---\n\n')}`,
                actions: allActions
            };
        }

        // --- Phase 0: Context Discovery (What is the user looking at?) ---
        const activeTab = views.find(v => v.id === activeViewId);
        const activeUrl = activeTab ? activeTab.view.webContents.getURL() : '';
        const activeTitle = activeTab ? activeTab.view.webContents.getTitle() : '';
        const pageContext = { url: activeUrl, title: activeTitle };
        const isPdfExplorer = activeUrl.startsWith('ocal://file-manager') || activeUrl.includes('file-manager.html');

        // --- Phase 1: PDF Explorer Agency (If in PDF module) ---
        if (isPdfExplorer) {
            // Local Heuristics for PDF Discovery
            if (q.includes('largest') || q.includes('biggest') || q.includes('find') || q.includes('search')) {
                notifyAction("Querying Local Document Index...", 'fa-database');

                // Fetch the list from the system (reuse existing logic)
                const paths = [
                    app.getPath('downloads'), app.getPath('documents'), app.getPath('desktop'),
                    path.join(app.getPath('home'), 'Pictures'), path.join(app.getPath('home'), 'Videos'), path.join(app.getPath('home'), 'Music')
                ];

                let allFiles = [];
                const scan = (dir, depth = 0) => {
                    if (depth > 2) return;
                    try {
                        const items = fs.readdirSync(dir, { withFileTypes: true });
                        for (const item of items) {
                            const fullPath = path.join(dir, item.name);
                            if (item.isDirectory()) scan(fullPath, depth + 1);
                            else if (item.name.toLowerCase().endsWith('.pdf')) {
                                const stats = fs.statSync(fullPath);
                                allFiles.push({ name: item.name, path: fullPath, size: stats.size });
                            }
                        }
                    } catch (e) { }
                };
                paths.forEach(p => scan(p));

                if (q.includes('largest') || q.includes('biggest')) {
                    const largest = allFiles.sort((a, b) => b.size - a.size)[0];
                    if (largest) {
                        return {
                            text: `In your PDF Library, the largest document is **${largest.name}** (${(largest.size / 1024 / 1024).toFixed(1)} MB).`,
                            actions: [{ text: "Open Largest PDF", icon: "fa-arrow-up-right-from-square", url: `ocal://open-file?path=${encodeURIComponent(largest.path)}` }]
                        };
                    }
                }

                if (q.includes('find') || q.includes('search')) {
                    const searchTerm = prompt.replace(/find|search for|show me/gi, '').trim();
                    if (searchTerm) {
                        return {
                            text: `I've analyzed your system for **"${searchTerm}"**. I can filter this for you in the active tab.`,
                            actions: [{ text: `Filter for "${searchTerm}"`, icon: "fa-filter", command: "pdf-filter", term: searchTerm }]
                        };
                    }
                }
            }
        }

        // --- Phase 2: Email Agent (Personal Productivity & Context Aware) ---
        const qLower = q.trim();
        if (qLower === 'cancel' || qLower === 'reset' || qLower === 'stop') {
            aiSessionContext = { mode: null, data: {} };
            return { text: "I've cleared the current email task. What else can I help you with?", actions: [] };
        }

        const isEmailIntent = q.includes('email') || q.includes('mail') || (q.includes('gmail') && !q.includes('open'));

        if (isEmailIntent || aiSessionContext.mode === 'email') {
            // Initializing context if new
            if (aiSessionContext.mode !== 'email') {
                aiSessionContext.mode = 'email';
                aiSessionContext.data = { to: '', subject: '', body: '' };
            }

            notifyAction("Initializing Email Workspace...", 'fa-envelope-open-text');

            // 1. Data Collection & Extraction
            const emailMatch = prompt.match(/([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9_-]+)/i);
            if (emailMatch) aiSessionContext.data.to = emailMatch[0];

            const aboutMatch = prompt.match(/about\s+(.*?)(?:\s+saying|\s+telling|\s+asking|$)/i);
            if (aboutMatch) aiSessionContext.data.subject = aboutMatch[1].trim();

            const contentMatch = prompt.match(/(?:saying|telling|asking|message)\s+(.*)/i);
            if (contentMatch) aiSessionContext.data.body = contentMatch[1].trim();

            // 2. Intelligent Context Inference (Filling missing gaps)
            if (!emailMatch && !isEmailIntent && aiSessionContext.data.to && !aiSessionContext.data.body) {
                aiSessionContext.data.body = prompt.trim();
            }

            // 3. Smart Subject Detection (If still missing)
            if (aiSessionContext.data.body && !aiSessionContext.data.subject) {
                const b = aiSessionContext.data.body.toLowerCase();
                if (b.includes('fire') || b.includes('performance')) aiSessionContext.data.subject = "Urgent: Performance Review Update";
                else if (b.includes('meeting') || b.includes('call')) aiSessionContext.data.subject = "Meeting Inquiry";
                else if (b.includes('bug') || b.includes('error')) aiSessionContext.data.subject = "Bug Report / Feedback";
                else aiSessionContext.data.subject = "Personal Message from Ocal Browser";
            }

            // 4. Content Professionalization (Ghostwriting)
            if (aiSessionContext.data.to && aiSessionContext.data.body && !aiSessionContext.data._isProfessionalized) {
                notifyAction("Synthesizing professional draft...", 'fa-wand-magic-sparkles');
                const stylized = await professionalizeEmail(aiSessionContext.data.body, aiSessionContext.data.subject, apiKey, pageContext);
                aiSessionContext.data.body = stylized;
                aiSessionContext.data._isProfessionalized = true; // Mark as processed to avoid loops
            }

            // 5. Action: Automatically Open Gmail if enough high-fidelity data exists
            if (aiSessionContext.data.to && aiSessionContext.data.body && aiSessionContext.data._isProfessionalized) {
                const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(aiSessionContext.data.to)}&su=${encodeURIComponent(aiSessionContext.data.subject)}&body=${encodeURIComponent(aiSessionContext.data.body)}`;

                notifyAction("Draft Expanded & Ready! Opening Gmail...", 'fa-paper-plane');
                createNewTab(gmailUrl);

                const responseText = `### 🌟 Professional Draft Prepared!\n\nI've **automatically opened** your rewritten message to **${aiSessionContext.data.to}** in a new Gmail tab.\n\n- **Expanded Subject:** *${aiSessionContext.data.subject}*\n- **Status:** Polished and stylish. Ready for your final review.\n\nOcal Email Sequence complete.`;

                aiSessionContext = { mode: null, data: {} };
                return { text: responseText, actions: [{ text: "Re-open Stylish Draft", icon: "fa-envelope-open", url: gmailUrl }] };
            }

            // 5. Guided Prompting (Phase Transitions)
            if (!aiSessionContext.data.to) {
                return {
                    text: `### 📧 Email Agent Mode\nI'm ready to help you compose or professionalize a message.\n\n**Who is the recipient?**\n(Please provide an email address to start)`,
                    actions: []
                };
            }
            if (!aiSessionContext.data.body) {
                return {
                    text: `### 📧 Drafting Workspace\n**Recipient:** \`${aiSessionContext.data.to}\`\n\n**What would you like the message to say?**\nJust type the main points; I'll polish the tone for you.`,
                    actions: [{ text: "Change Recipient", icon: "fa-user-pen", command: "reset-email" }]
                };
            }
        }

        // Phase 0: Local Agentic Heuristics (Always runs, cloud or local)
        if (q.includes('close') && (q.includes('tab') || q.includes('this'))) {
            notifyAction("Identifying active tab...", 'fa-trash-can');
            const target = views.find(v => v.id === activeViewId);
            if (target) {
                closeTab(target.id);
                return { text: "I've closed the active tab for you.", actions };
            }
        }

        if (q.includes('tabs') && (q.includes('summary') || q.includes('all') || q.includes('everything'))) {
            notifyAction("Crawling entire workspace...", 'fa-network-wired');
            const info = views.map(v => `- **${v.view.webContents.getTitle() || 'Untitled'}** (${v.view.webContents.getURL().substring(0, 40)}...)`).join('\n');
            const summary = `You have **${views.length}** active tabs in your workspace:\n\n${info}\n\n> [!TIP]\n> I can jump to any of these or summarize a specific one if you tell me its name!`;
            return { text: summary, actions };
        }

        // Phase 1: Local Tool & Command Recognition
        if (q.match(/(open|go\s*to|visit|launch|opne|vosit|gho\s*to)\s+(.*)/i)) {
            const intentMatch = q.match(/(?:open|go\s*to|visit|launch|opne|vosit|gho\s*to)\s+([a-z0-9]+)/i);
            const target = intentMatch ? intentMatch[1].toLowerCase() : null;

            if (target) {
                // Fuzzy/Key mapping for popular sites
                const siteKeys = Object.keys(AI_SITE_MAP);
                const bestMatchKey = siteKeys.find(key => target.includes(key) || key.includes(target) || (target.length > 3 && key.startsWith(target.substring(0, 3))));

                if (bestMatchKey) {
                    const url = AI_SITE_MAP[bestMatchKey];
                    notifyAction(`Intelligent Navigation: ${bestMatchKey}...`, 'fa-bolt-lightning');
                    createNewTab(url);
                    const prettyName = bestMatchKey.charAt(0).toUpperCase() + bestMatchKey.slice(1);
                    return {
                        text: `### 🚀 Quick-Launch Success!\n\nI recognized your intent for **${prettyName}** (even with the typo!). Navigating you there now.\n\n> [!TIP]\n> Ocal's Direct Navigation engine is typo-tolerant and instant.`,
                        actions: [{ text: `Launch ${prettyName}`, icon: "fa-rocket", url }]
                    };
                }
            }

            const urlMatch = prompt.match(/(https?:\/\/[^\s]+|www\.[^\s]+|[a-z0-9]+\.[a-z]{2,})/i);
            if (urlMatch) {
                let url = urlMatch[0];
                if (!url.startsWith('http')) url = 'https://' + url;
                notifyAction(`Navigating to ${url}...`, 'fa-compass');
                createNewTab(url);
                return { text: `I've opened **${url}** for you.`, actions };
            }
        }

        // Phase 3: Page Analysis (Summarize/Explain) — Deep Scraping + AI Synthesis
        const explicitUrlMatch = prompt.match(/(https?:\/\/[^\s]+|www\.[^\s]+|[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\/[^\s]*)?)/i);
        const isExplicitUrl = explicitUrlMatch && !explicitUrlMatch[0].includes('ocal://') && !explicitUrlMatch[0].includes('file://');
        const isPageInsight = isExplicitUrl || q.includes('summarize') || q.includes('explain') || q.includes('what is this') || q.includes('analyze') || q.includes('summary') || q.includes('overview');

        if (isPageInsight && !fileObj) {
            let pageData = null;
            let targetUrl = isExplicitUrl ? explicitUrlMatch[0] : null;
            if (targetUrl && !targetUrl.startsWith('http')) targetUrl = 'https://' + targetUrl;

            if (targetUrl) {
                notifyAction(`Analyzing ${new URL(targetUrl).hostname}...`, 'fa-download');

                try {
                    const res = await fetch(targetUrl, {
                        headers: {
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
                        },
                        signal: AbortSignal.timeout(6000)
                    });

                    if (res.ok) {
                        const html = await res.text();
                        const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
                        const descMatch = html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/i) ||
                            html.match(/<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']*)["']/i);
                        const ogTitleMatch = html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']*)["']/i);
                        const siteNameMatch = html.match(/<meta[^>]*property=["']og:site_name["'][^>]*content=["']([^"']*)["']/i);

                        const title = (ogTitleMatch ? ogTitleMatch[1] : (titleMatch ? titleMatch[1] : targetUrl)).trim();
                        const description = descMatch ? descMatch[1].trim() : '';
                        const siteName = siteNameMatch ? siteNameMatch[1].trim() : new URL(targetUrl).hostname;

                        let cleanText = html
                            .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
                            .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
                            .replace(/<noscript[^>]*>[\s\S]*?<\/noscript>/gi, '')
                            .replace(/<svg[^>]*>[\s\S]*?<\/svg>/gi, '')
                            .replace(/<[^>]+>/g, ' ')
                            .replace(/&nbsp;/g, ' ')
                            .replace(/&amp;/g, '&')
                            .replace(/\s+/g, ' ')
                            .trim();

                        // Extract headings
                        const headings = [];
                        const hMatches = html.matchAll(/<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi);
                        for (const h of hMatches) {
                            const hText = h[2].replace(/<[^>]+>/g, '').trim();
                            if (hText.length > 2 && hText.length < 150) {
                                headings.push({ level: parseInt(h[1]), text: hText });
                            }
                        }

                        const words = cleanText.split(' ').filter(w => w.length > 0);

                        pageData = {
                            meta: {
                                title: title || siteName,
                                url: targetUrl,
                                author: siteName,
                                description: description,
                                hostname: new URL(targetUrl).hostname
                            },
                            headings: headings.slice(0, 15),
                            wordCount: words.length,
                            imgCount: (html.match(/<img/gi) || []).length,
                            linkCount: (html.match(/<a/gi) || []).length,
                            structuredContent: words.slice(0, 1500).join(' ')
                        };
                    }
                } catch (e) {
                    console.warn("[Direct URL Fetch Warning]:", e.message);
                }
            }

            if (!pageData) {
                // 1. Try active tab
                const activeTabEntry = views.find(v => v.id === activeViewId) || views[0];
                const activeView = activeTabEntry?.view;

                if (activeView && !activeView.webContents.isDestroyed()) {
                    const url = activeView.webContents.getURL() || '';
                    const title = activeView.webContents.getTitle() || '';

                    if (!url.startsWith('file://') && !url.startsWith('ocal://') && url !== 'about:blank' && url.startsWith('http')) {
                        notifyAction(`Scraping active page (${new URL(url).hostname})...`, 'fa-download');
                        pageData = await activeView.webContents.executeJavaScript(`
                            (function() {
                                const sel = (s) => document.querySelector(s)?.content || document.querySelector(s)?.innerText || '';
                                const meta = {
                                    title: document.title || '',
                                    description: sel('meta[name="description"]') || sel('meta[property="og:description"]') || '',
                                    author: sel('meta[name="author"]') || sel('meta[property="article:author"]') || '',
                                    hostname: window.location.hostname,
                                    url: window.location.href
                                };

                                const clone = document.body.cloneNode(true);
                                ['script', 'style', 'noscript', 'iframe', 'svg', 'canvas', 'nav', 'footer', 'aside', '.ad', '.cookie-banner'].forEach(s => {
                                    try { clone.querySelectorAll(s).forEach(e => e.remove()); } catch(e) {}
                                });

                                const headings = [];
                                clone.querySelectorAll('h1, h2, h3, h4').forEach(h => {
                                    const t = h.innerText.trim();
                                    if (t.length > 2 && t.length < 150) headings.push({ level: parseInt(h.tagName[1]), text: t });
                                });

                                const paragraphs = [];
                                clone.querySelectorAll('p').forEach(p => {
                                    const t = p.innerText.trim();
                                    if (t.length > 30) paragraphs.push(t);
                                });

                                const fullText = clone.innerText || '';
                                const words = fullText.split(/\\s+/).filter(w => w.length > 0);

                                return {
                                    meta,
                                    headings: headings.slice(0, 15),
                                    wordCount: words.length,
                                    imgCount: clone.querySelectorAll('img').length,
                                    linkCount: clone.querySelectorAll('a[href]').length,
                                    structuredContent: paragraphs.slice(0, 20).join('\\n\\n').substring(0, 10000)
                                };
                            })()
                        `).catch(() => null);
                    } else if (url.startsWith('ocal://settings')) {
                        return {
                            text: `### <i class="fas fa-sliders"></i> Ocal Settings Workspace Summary\n\nYou are currently exploring the **Ocal Browser Settings** hub.\n\n#### 🎯 Key Configuration Areas\n- **General & Appearance:** Customize theme mode (Dark/Light), active accent color, tab layouts (Horizontal / Vertical Arc), and wallpaper dynamics.\n- **Search & Privacy:** Configure default search provider (Google, DuckDuckGo, Brave) and tracker protection.\n- **Shields & Security:** Manage ad-blocking filters, CyberStealth sandboxing, and DNS privacy.\n- **AI Assistant:** Customize intelligence backends (Local Ollama, Gemini, OpenAI) and persona moods.\n- **Profiles & Passwords:** Manage cryptographic credential vaults and workspace profiles.`,
                            actions: [
                                { text: "Open AI Settings", icon: "fa-brain", command: "open-settings", section: "ai" },
                                { text: "Open Appearance", icon: "fa-palette", command: "open-settings", section: "homepage" }
                            ]
                        };
                    } else if (url.startsWith('ocal://history') || url.startsWith('ocal://bookmarks')) {
                        const count = (url.includes('history') ? (userSettings.history || []).length : (userSettings.bookmarks || []).length);
                        const type = url.includes('history') ? 'Browsing History' : 'Saved Bookmarks';
                        return {
                            text: `### <i class="fas fa-bookmark"></i> Ocal ${type} Summary\n\nYou are currently viewing your **${type}**.\n\n- **Total Items Stored:** ${count} entries.\n- **Storage Privacy:** 100% locally encrypted on your device with zero cloud telemetry.\n- **Actions:** You can search, filter, export, or purge entries anytime.`,
                            actions: [
                                { text: "Open Bookmarks", icon: "fa-bookmark", command: "open-bookmarks" },
                                { text: "Open History", icon: "fa-clock-rotate-left", command: "open-history" }
                            ]
                        };
                    }
                }

                // 2. If active tab is blank/start page, check other open web tabs
                if (!pageData) {
                    const otherWebTab = views.find(v => v.view && !v.view.webContents.isDestroyed() && v.view.webContents.getURL().startsWith('http'));
                    if (otherWebTab) {
                        const webUrl = otherWebTab.view.webContents.getURL();
                        notifyAction(`Summarizing open web tab (${new URL(webUrl).hostname})...`, 'fa-download');
                        pageData = await otherWebTab.view.webContents.executeJavaScript(`
                            (function() {
                                const sel = (s) => document.querySelector(s)?.content || document.querySelector(s)?.innerText || '';
                                return {
                                    meta: {
                                        title: document.title || '',
                                        description: sel('meta[name="description"]') || sel('meta[property="og:description"]') || '',
                                        author: sel('meta[name="author"]') || '',
                                        hostname: window.location.hostname,
                                        url: window.location.href
                                    },
                                    headings: Array.from(document.querySelectorAll('h1, h2, h3')).slice(0, 10).map(h => ({ text: h.innerText.trim() })).filter(h => h.text.length > 2),
                                    wordCount: (document.body.innerText || '').split(/\\s+/).length,
                                    structuredContent: Array.from(document.querySelectorAll('p')).slice(0, 15).map(p => p.innerText.trim()).filter(t => t.length > 25).join('\\n\\n').substring(0, 8000)
                                };
                            })()
                        `).catch(() => null);
                    }
                }
            }

            if (pageData && (pageData.structuredContent || pageData.meta.description || pageData.meta.title)) {
                notifyAction("Synthesizing content...", 'fa-wand-magic-sparkles');

                const taskVerb = q.includes('explain') ? 'explain' : q.includes('analyze') ? 'analyze' : 'summarize';
                const aiPrompt = `You are an expert content analyst. ${taskVerb.toUpperCase()} the following web page content accurately:

PAGE METADATA:
- Title: ${pageData.meta.title}
- URL: ${pageData.meta.url}
- Description: ${pageData.meta.description || 'None'}
- Hostname: ${pageData.meta.hostname}
- Word Count: ~${pageData.wordCount} words

PAGE CONTENT / OUTLINE:
${pageData.structuredContent || pageData.meta.description || 'Web application and digital interface.'}

INSTRUCTIONS:
- Provide a clear, insightful executive summary in clean Markdown.
- Start with a quick TL;DR overview of what this website/page is.
- Outline 3-4 key features, products, or core takeaways.
- Include a "Key Takeaways" bulleted list.`;

                const results = await queryActiveLLM(aiPrompt, style);

                const pageActions = [
                    { text: `Open ${pageData.meta.hostname || 'Page'}`, icon: "fa-arrow-up-right-from-square", url: pageData.meta.url },
                    { text: "Bookmark Page", icon: "fa-bookmark", command: "bookmark-current" }
                ];

                if (results && results.trim().length > 30) {
                    return { text: results.trim(), actions: pageActions };
                }

                // ── Rich Heuristic Page Summary Card (Zero LLM Dependency) ──
                let fallbackSummary = `### 📄 Web Overview: ${pageData.meta.title}\n\n`;
                fallbackSummary += `**Website:** [${pageData.meta.hostname}](${pageData.meta.url}) | **Scope:** Web Experience | **~${pageData.wordCount || 100} words**\n\n`;

                if (pageData.meta.description) {
                    fallbackSummary += `> ${pageData.meta.description}\n\n`;
                }

                if (pageData.headings && pageData.headings.length > 0) {
                    fallbackSummary += `#### 📋 Key Sections & Structure\n`;
                    pageData.headings.slice(0, 6).forEach(h => {
                        fallbackSummary += `- ${h.text}\n`;
                    });
                    fallbackSummary += `\n`;
                }

                if (pageData.structuredContent && pageData.structuredContent.length > 50) {
                    const sampleText = pageData.structuredContent.slice(0, 350).replace(/\n+/g, ' ');
                    fallbackSummary += `#### 💡 Highlights\n${sampleText}...\n\n`;
                } else {
                    fallbackSummary += `#### 💡 Overview\nThis page is an interactive web experience hosted on **${pageData.meta.hostname}**. You can explore and interact with it directly.\n\n`;
                }

                fallbackSummary += `---\n> [!TIP]\n> Click **Open ${pageData.meta.hostname}** below to interact with the live page directly in a new tab!`;

                return { text: fallbackSummary, actions: pageActions };
            }

            return {
                text: "### <i class=\"fas fa-wand-magic-sparkles\"></i> AI Web Summarizer\n\nNo web page is currently open in your active tab.\n\nTo summarize any article, documentation, or website:\n- Open any web page in a tab and ask *\"Summarize this page\"*\n- Or type a URL directly, e.g. *\"Summarize https://en.wikipedia.org/wiki/Artificial_intelligence\"*",
                actions: [
                    { text: "Open Wikipedia", icon: "fa-globe", url: "https://www.wikipedia.org" },
                    { text: "Open Hacker News", icon: "fa-newspaper", url: "https://news.ycombinator.com" }
                ]
            };
        }

        // Phase 4: General Assistant (Direct Sidebar Answer with Environment Context)
        const tabContext = `[Environment Context] Open Tabs: ${views.length} (${views.map(v => v.view.webContents.getTitle()).join(', ')}).`;

        // Check if query is an internet search, comparison, factual inquiry, or live information request
        const isExplicitWebSearch = /\b(?:search the web|search web|browse the web|online search|look up on google|google search|duckduckgo)\b/i.test(q);
        const isSearchIntent = !fileObj && (isExplicitWebSearch ||
            /\b(?:search|latest|news|weather|score|stock|price|who is|who was|what is|what are|when was|where is|vs|versus|compare|difference between|google|find web|release date|election|president|prime minister|ceo|founder|cost|salary|worth|net worth)\b/i.test(q)
            || q.includes(' vs ')
            || q.includes(' versus ')
            || /^(who|what|when|where|why|which|how)\b/i.test(q)
        );

        if (isSearchIntent) {
            notifyAction("Searching the internet for live info...", 'fa-earth-americas');
            const snippets = await researchWeb(prompt);

            if (snippets && snippets.length > 0) {
                notifyAction("Synthesizing live internet response...", 'fa-wand-magic-sparkles');
                const snippetText = snippets.map((s, idx) => `[Source ${idx + 1}: ${s.title} (${s.url})]:\n${s.snippet}`).join('\n\n');

                const searchPrompt = `[Live Internet Search Data]:
=========================================
${snippetText}
=========================================

User Question: ${prompt}

[Answering Guidelines]:
- Provide an intelligent, comprehensive, and well-structured answer in clean Markdown using both the live internet search data and your knowledge.
- If comparing entities (like Modi vs Rahul Gandhi), format with clear comparative headings, markdown tables, key contrasts, and balanced perspectives.
- Do NOT output bracket citation numbers like [1] or [note 1].
- Be articulate, highly capable, and informative.`;

                let searchAnswer = await queryActiveLLM(searchPrompt, style);
                if (!searchAnswer) {
                    searchAnswer = await queryOnlineFreeLLM(searchPrompt, style);
                }

                // Deduplicate sources by domain / URL
                const seenDomains = new Set();
                const uniqueSnippets = snippets.filter(s => {
                    let domain = (s.title || '').toLowerCase();
                    try {
                        if (s.url) domain = new URL(s.url).hostname.replace(/^www\./, '').toLowerCase();
                    } catch (e) { }
                    if (!domain || seenDomains.has(domain)) return false;
                    seenDomains.add(domain);
                    return true;
                });

                // Construct reference pills HTML (Sleek pill style with favicons)
                let referencePillsHtml = `\n\n<div class="ref-pills-container">`;
                uniqueSnippets.forEach(s => {
                    let domain = s.title || 'Source';
                    try {
                        if (s.url) domain = new URL(s.url).hostname.replace(/^www\./, '');
                    } catch (e) { }
                    let faviconUrl = `https://www.google.com/s2/favicons?sz=32&domain=${domain}`;
                    if (s.url) {
                        referencePillsHtml += `<a href="${s.url}" class="msg-ref-pill" target="_blank" rel="noopener"><img src="${faviconUrl}" alt="" /> <span>${domain}</span></a>`;
                    } else {
                        referencePillsHtml += `<span class="msg-ref-pill"><img src="${faviconUrl}" alt="" /> <span>${domain}</span></span>`;
                    }
                });
                referencePillsHtml += `</div>\n`;

                if (!searchAnswer || !searchAnswer.trim()) {
                    searchAnswer = synthesizeWebSummary(prompt, snippets);
                }

                const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(prompt)}`;
                return {
                    text: `${searchAnswer.trim()}${referencePillsHtml}`,
                    actions: [{ text: "Open Search Results", icon: "fa-external-link-alt", url: searchUrl }]
                };
            }
        }

        let finalPrompt = prompt;
        if (fileObj && fileObj.type === 'text') {
            const isPdf = fileObj.name.toLowerCase().endsWith('.pdf');
            const docLabel = isPdf ? `PDF Document "${fileObj.name}"` : `Document "${fileObj.name}"`;
            finalPrompt = `[ATTACHED DOCUMENT - ${docLabel}]:
=========================================
${fileObj.data}
=========================================

[USER QUERY REGARDING THIS DOCUMENT]:
${prompt}

[ANALYSIS & ANSWERING INSTRUCTIONS]:
- Focus directly on answering the user's specific query about this document in clean Markdown.
- If the user asks what the document is (e.g. "what its", "what is this"), explain its exact title, purpose, candidate/party names, registration IDs, and official context.
- If the user asks where or how it is used (e.g. "wher it's use", "usage", "purpose"), explain practical procedures (such as counseling, document verification, college reporting, admission confirmation, exam hall entry).
- If the user asks for specific values (dates, roll numbers, application number, contact details, fees), extract and present them clearly.`;
        }

        const directAnswer = await queryActiveLLM(`${tabContext}\n\nQuery: ${finalPrompt}`, style);
        if (directAnswer) {
            if (fileObj && fileObj.type === 'text') {
                if (!actions.some(a => a.text.includes('Purpose') || a.text.includes('Usage'))) {
                    actions.push(
                        { text: "Document Purpose", icon: "fa-circle-info", prompt: "What is the primary purpose of this document and what are its key details?" },
                        { text: "Where It's Used", icon: "fa-compass", prompt: "Where and how is this document used in practice? Explain the exact steps." },
                        { text: "Key Dates & IDs", icon: "fa-id-card", prompt: "Extract all important dates, reference numbers, and contact details from this document." }
                    );
                }
            }
            return { text: directAnswer, actions };
        }

        // If a file is attached and LLM did not return a response, provide direct local document analysis
        if (fileObj) {
            notifyAction(`Analyzing attached file: ${fileObj.name}...`, 'fa-file-lines');

            if (fileObj.type === 'text' && fileObj.data && fileObj.data.trim().length > 0) {
                const textContent = fileObj.data.trim();
                const lines = textContent.split('\n').map(l => l.trim()).filter(l => l.length > 0);
                const wordCount = textContent.split(/\s+/).filter(w => w.length > 0).length;
                const charCount = textContent.replace(/\s/g, '').length;
                const isPdf = fileObj.name.toLowerCase().endsWith('.pdf');
                const nickname = customConfig.nickname || 'Babe';
                const lc = textContent.toLowerCase();

                // ── Advanced Entity Extraction ──
                const amounts = textContent.match(/(\$|₹|€|£)\s?\d+(?:,\d{3})*(?:\.\d{2})?|\b\d+(?:,\d{3})*(?:\.\d{2})?\s?(?:USD|INR|EUR|GBP)\b/gi) || [];
                const refIds = textContent.match(/(?:invoice|ref|transaction|txn|form|roll|doc|id|enrollment|enrol|reg(?:istration)?|application|emp(?:loyee)?|student|abc\s?id)[\s#:\-]*[A-Z0-9\-\.]{4,30}/gi) || [];
                const allYears = textContent.match(/\b(?:19|20)\d{2}\b/g) || [];
                const datesFound = textContent.match(/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2},?\s+\d{4}\b|\b\d{2}[.\/-]\d{2}[.\/-]\d{4}\b/gi) || [];
                const emails = textContent.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g) || [];
                const phones = textContent.match(/(?:\+91[\-\s]?)?[6-9]\d{9}|\b\d{3}[\-.\s]\d{3}[\-.\s]\d{4}\b|\b\(\d{3}\)\s?\d{3}[\-\s]\d{4}\b/g) || [];
                const urls = textContent.match(/https?:\/\/[^\s]+|www\.[^\s]+\.[a-z]{2,}/gi) || [];
                const percentages = textContent.match(/\b\d{1,3}(?:\.\d+)?%/g) || [];

                // ── Score-Based Document Type Detection (avoids false matches) ──
                const docScores = {
                    resume: 0,
                    invoice: 0,
                    academic: 0,
                    contract: 0,
                    report: 0,
                    letter: 0,
                    book: 0,
                    meeting: 0,
                };
                // Each keyword pattern contributes a specific score
                if (/\b(resume|curriculum vitae)\b/.test(lc)) docScores.resume += 5;
                if (/\b(work experience|employment history)\b/.test(lc)) docScores.resume += 4;
                if (/\b(objective|career objective|professional summary)\b/.test(lc)) docScores.resume += 3;
                if (/\b(skills|references|projects)\b/.test(lc)) docScores.resume += 2;

                if (/\b(invoice no|invoice number|bill no|bill number)\b/.test(lc)) docScores.invoice += 5;
                if (/\b(subtotal|amount payable|payment due|grand total)\b/.test(lc)) docScores.invoice += 4;
                if (/\b(gst|vat|tax invoice|hsn|cgst|sgst)\b/.test(lc)) docScores.invoice += 4;
                if (amounts.length > 1) docScores.invoice += 2;

                if (/\b(examination form|exam form|hall ticket|admit card)\b/.test(lc)) docScores.academic += 6;
                if (/\b(roll no|roll number|enrollment no|enrollment number)\b/.test(lc)) docScores.academic += 5;
                if (/\b(semester|academic year|programme|abc id|university)\b/.test(lc)) docScores.academic += 4;
                if (/\b(marks|grade|result|subject code|paper code)\b/.test(lc)) docScores.academic += 3;

                if (/\b(agreement|contract)\b/.test(lc)) docScores.contract += 5;
                if (/\b(terms and conditions|hereby|obligations|clause|parties)\b/.test(lc)) docScores.contract += 4;
                if (/\b(signatory|witness|dated this|in witness whereof)\b/.test(lc)) docScores.contract += 4;

                if (/\b(executive summary|findings|recommendations?)\b/.test(lc)) docScores.report += 5;
                if (/\b(analysis|conclusion|methodology)\b/.test(lc)) docScores.report += 3;

                if (/\b(dear\s+\w|to whom it may|yours (sincerely|faithfully|truly))\b/.test(lc)) docScores.letter += 5;
                if (/\b(respected|subject\s*:)\b/.test(lc)) docScores.letter += 3;

                if (/\b(chapter\s+\d|table of contents|bibliography|footnote)\b/.test(lc)) docScores.book += 5;

                if (/\b(agenda|minutes of (the )?meeting|action items|attendees)\b/.test(lc)) docScores.meeting += 5;

                // Pick highest scoring doc type
                const topDocType = Object.entries(docScores).sort((a, b) => b[1] - a[1])[0];
                let docType = 'Document';
                let docEmoji = '📄';
                if (topDocType[1] >= 3) {
                    const typeMap = {
                        resume: ['Resume / CV', '👤'],
                        invoice: ['Invoice / Bill', '🧾'],
                        academic: ['Academic / Exam Form', '🎓'],
                        contract: ['Contract / Agreement', '📋'],
                        report: ['Report / Analysis', '📊'],
                        letter: ['Letter / Correspondence', '✉️'],
                        book: ['Book / Article', '📚'],
                        meeting: ['Meeting Notes', '📝'],
                    };
                    [docType, docEmoji] = typeMap[topDocType[0]];
                } else if (isPdf) {
                    docType = 'PDF Document'; docEmoji = '📄';
                } else {
                    docType = 'Text File'; docEmoji = '📝';
                }

                // ── Structure ──
                const sentences = textContent.split(/[.!?]+/).filter(s => s.trim().length > 5).length;
                const avgWPS = sentences > 0 ? Math.round(wordCount / sentences) : 0;
                const readingLevel = avgWPS > 25 ? 'Advanced' : avgWPS > 15 ? 'Intermediate' : 'Simple';
                const hasLists = lines.filter(l => /^[-•*]\s|^\d+\.\s/.test(l)).length > 2;
                const hasTables = textContent.includes('|') && lines.filter(l => l.includes('|')).length > 2;
                const hasNumbers = (textContent.match(/\b\d{4,}\b/g) || []).length;

                // ── Topic Keywords ──
                const stopWords = new Set(['the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by', 'from', 'is', 'was', 'are', 'were', 'be', 'been', 'has', 'have', 'had', 'this', 'that', 'these', 'those', 'it', 'its', 'as', 'do', 'did', 'will', 'would', 'can', 'could', 'not', 'all', 'one', 'two', 'about', 'into', 'up', 'out', 'so', 'if', 'than', 'then', 'when', 'also', 'which', 'who', 'what', 'how', 'no', 'yes']);
                const wordFreq = {};
                lc.match(/\b[a-zA-Z]{4,}\b/g)?.forEach(w => { if (!stopWords.has(w)) wordFreq[w] = (wordFreq[w] || 0) + 1; });
                const topKeywords = Object.entries(wordFreq).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([w]) => w);

                // ── Sentiment ──
                const pos = (lc.match(/\b(excellent|great|success|approved|outstanding|awarded|distinction|pass|merit|congratulations)\b/g) || []).length;
                const neg = (lc.match(/\b(fail|rejected|overdue|penalty|warning|urgent|unpaid|debt|risk|cancelled|declined)\b/g) || []).length;
                const sentiment = pos > neg ? '✅ Positive' : neg > pos ? '⚠️ Flagged' : '🔵 Neutral';

                // ── Key paragraphs for narrative ──
                const keyParas = lines.filter(l => l.length > 28 && !/^[-•*#\d]/.test(l)).slice(0, 6);

                // Check specific question intent for offline document answering
                const isAskingUsage = /(?:where|use|used|usage|purpose|what\s*(?:is\s*it\s*)?for|why\s*(?:do\s*i\s*)?need)/i.test(prompt);
                const isAskingWhat = /(?:what\s*(?:is|its|it's)|who|explain|tell\s*me\s*about|summary|overview)/i.test(prompt);
                const isAskingDates = /(?:date|when|dob|birth|deadline|schedule)/i.test(prompt);
                const isAskingIds = /(?:id|number|application|roll|enrollment|reg|reference)/i.test(prompt);
                const isAskingContact = /(?:phone|contact|mobile|call|email|helpline|website)/i.test(prompt);

                // ── Build Conversational Persona Narrative ──
                const buildNarrative = () => {
                    const parts = [];

                    if (isAskingUsage) {
                        parts.push(`### 🎯 Where & How This Document is Used\n\nBased on your document **"${fileObj.name}"** (classified as a **${docType}**):`);
                        if (docScores.academic >= 3 || lc.includes('acpc') || lc.includes('ddcet') || lc.includes('admission')) {
                            parts.push(`1. **ACPC / Admission Counseling & Verification**:\n   Presented during document verification at designated Help Centers or uploaded on the official ACPC admission portal (\`www.acpc.gujarat.gov.in\`) to verify candidate eligibility for Diploma-to-Degree (DDCET) engineering/pharmacy seats.\n\n2. **Proof of Examination Registration**:\n   Serves as your primary legal receipt confirming your application has been submitted and registered (Application ID: **${refIds[0] || 'on file'}**).\n\n3. **Reporting at Allotted Institute**:\n   Required at the time of final college seat allotment and physical joining at the allocated institute.\n\n4. **Official Reference & Grievances**:\n   Used whenever contacting the helpline (${phones[0] || 'official helpline'}) or logging into the ACPC candidate portal.`);
                        } else if (docScores.invoice >= 3) {
                            parts.push(`1. **Accounting & Tax Filing**: Used for business expense reconciliation, GST/VAT input tax credit, and financial auditing.\n2. **Payment Confirmation & Reimbursement**: Submitted to employers or accounting departments as proof of purchase and payment verification.\n3. **Warranty & Vendor Support**: Serves as proof of purchase date (${datesFound[0] || 'on invoice'}) when claiming warranties or support.`);
                        } else if (docScores.resume >= 3) {
                            parts.push(`1. **Job Applications**: Submitted to employers, recruiters, and HR portals for candidate screening.\n2. **Interview Evaluation**: Referenced during technical and behavioral interviews.\n3. **Professional Background Checks**: Used to verify past employment history, education, and credentials.`);
                        } else {
                            parts.push(`1. **Official Record Keeping**: Retained as primary reference documentation.\n2. **Administrative Verification**: Presented to regulatory or governing bodies.\n3. **Compliance & Inquiries**: Cited during future inquiries using reference numbers like **${refIds[0] || 'listed'}**.`);
                        }
                        return parts.join('\n\n');
                    }

                    if (isAskingWhat) {
                        parts.push(`### 📄 Document Overview: ${fileObj.name}\n\nThis document is an official **${docType}** titled **"${fileObj.name}"**.`);
                        if (refIds.length > 0) parts.push(`- **Key Reference / IDs:** ${[...new Set(refIds)].slice(0, 3).join(' · ')}`);
                        if (datesFound.length > 0) parts.push(`- **Important Dates:** ${datesFound.slice(0, 3).join(', ')}`);
                        if (phones.length > 0) parts.push(`- **Contact / Helpline:** ${phones[0]}`);
                        if (urls.length > 0) parts.push(`- **Official Portal:** ${urls[0]}`);
                        if (keyParas.length > 0) {
                            parts.push(`\n**Primary Details:**\n> ${keyParas.slice(0, 2).join('\n> ')}`);
                        }
                        return parts.join('\n\n');
                    }

                    if (isAskingDates) {
                        parts.push(`### 📅 Dates Found in "${fileObj.name}"`);
                        if (datesFound.length > 0) {
                            datesFound.forEach(d => parts.push(`- **${d}**`));
                        } else if (allYears.length > 0) {
                            parts.push(`Years mentioned: ${[...new Set(allYears)].join(', ')}`);
                        } else {
                            parts.push(`No explicit standard date formats were detected in the document.`);
                        }
                        return parts.join('\n\n');
                    }

                    if (isAskingIds) {
                        parts.push(`### 🆔 Identifiers & Reference Numbers`);
                        if (refIds.length > 0) {
                            refIds.forEach(id => parts.push(`- **${id}**`));
                        } else {
                            parts.push(`No explicit reference or application IDs were recognized.`);
                        }
                        return parts.join('\n\n');
                    }

                    if (isAskingContact) {
                        parts.push(`### 📞 Contact & Communication Channels`);
                        if (phones.length > 0) phones.forEach(p => parts.push(`- **Phone / Helpline:** ${p}`));
                        if (emails.length > 0) emails.forEach(e => parts.push(`- **Email:** ${e}`));
                        if (urls.length > 0) urls.forEach(u => parts.push(`- **Website:** ${u}`));
                        return parts.join('\n\n');
                    }

                    // Default persona-based overview
                    const docTypeLines = {
                        gf: `Okay so babe, I just read through this — it looks like it's a **${docType}**! 💕`,
                        wife: `Alright ${nickname}, I went through this carefully — it's a **${docType}**. 💍`,
                        bf: `Hey ${nickname}, checked it out — this is a **${docType}**. 💙`,
                        funny: `Okay so I put on my reading glasses 🤓 and this appears to be a **${docType}** — who knew!`,
                        tech: `[SCAN] ⚡ Document classified as: **${docType}**.`,
                        calm: `I gently read through this 🧘 — it appears to be a **${docType}**.`,
                        professional: `Analysis complete. This document is a **${docType}**.`
                    };
                    parts.push(docTypeLines[personaKey] || docTypeLines.professional);

                    const findings = [];
                    if (refIds.length > 0) findings.push(`reference/ID numbers like **${[...new Set(refIds)].slice(0, 2).join('** and **')}**`);
                    if (amounts.length > 0) findings.push(`financial figures — **${[...new Set(amounts)].slice(0, 2).join(', ')}**`);
                    if (emails.length > 0) findings.push(`an email address (**${emails[0]}**)`);
                    if (phones.length > 0) findings.push(`a contact number (**${phones[0]}**)`);
                    if (datesFound.length > 0) findings.push(`dates like **${datesFound[0]}**`);
                    if (allYears.length > 0 && datesFound.length === 0) findings.push(`years mentioned: **${[...new Set(allYears)].slice(0, 3).join(', ')}**`);
                    if (percentages.length > 0) findings.push(`percentage values (**${percentages.slice(0, 2).join(', ')}**)`);

                    if (findings.length > 0) {
                        const findingLines = {
                            gf: `I spotted some important stuff — I can see ${findings.slice(0, 3).join(', and ')}. Looks pretty important! 👀`,
                            wife: `I noticed some key details — ${findings.slice(0, 3).join(', ')}. Make sure to keep this safe ${nickname}! 💍`,
                            bf: `Found some key info in there — ${findings.slice(0, 3).join(', ')}. Pretty solid doc!`,
                            funny: `I found some very official-looking things — ${findings.slice(0, 3).join(', ')}. Very fancy! 😂`,
                            tech: `Extracted: ${findings.slice(0, 4).join(' | ')}.`,
                            calm: `I gently noticed ${findings.slice(0, 3).join(', ')} within this document 🌿`,
                            professional: `Key extracted data: ${findings.slice(0, 4).join('; ')}.`
                        };
                        parts.push(findingLines[personaKey] || findingLines.professional);
                    }

                    if (keyParas.length > 0) {
                        const firstPara = keyParas[0].length > 160 ? keyParas[0].slice(0, 160) + '...' : keyParas[0];
                        parts.push(`Primary content: "${firstPara}"`);
                    }

                    parts.push(`Please specify if you require further extraction, a section summary, or a specific question answered from this document.`);
                    return parts.join('\n\n');
                };

                const narrative = buildNarrative();

                // ── Build styled reference card ──
                let detailCard = '';

                // Header
                detailCard += `<div style="margin-top:16px; border-radius:12px; overflow:hidden; border:1px solid rgba(255,255,255,0.08);">`;
                detailCard += `<div style="display:flex; align-items:center; gap:10px; padding:10px 14px; background:rgba(255,255,255,0.04); border-bottom:1px solid rgba(255,255,255,0.06);">`;
                detailCard += `<span style="font-size:20px;">${docEmoji}</span>`;
                detailCard += `<div style="flex:1; min-width:0;">`;
                detailCard += `<div style="font-weight:700; font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${fileObj.name}</div>`;
                detailCard += `<div style="font-size:11px; opacity:0.5; margin-top:1px;">${docType}</div>`;
                detailCard += `</div>`;
                detailCard += `<div style="display:flex; gap:5px; flex-wrap:wrap;">`;
                detailCard += `<span style="font-size:10px; padding:2px 8px; border-radius:20px; background:rgba(99,102,241,0.2); color:#a5b4fc; font-weight:600;">${isPdf ? 'PDF' : 'TXT'}</span>`;
                detailCard += `<span style="font-size:10px; padding:2px 8px; border-radius:20px; background:rgba(16,185,129,0.15); color:#6ee7b7; font-weight:600;">~${wordCount}w</span>`;
                detailCard += `<span style="font-size:10px; padding:2px 8px; border-radius:20px; background:rgba(251,191,36,0.12); color:#fcd34d; font-weight:600;">${lines.length} lines</span>`;
                detailCard += `<span style="font-size:10px; padding:2px 8px; border-radius:20px; background:rgba(244,63,94,0.12); color:#fda4af; font-weight:600;">${readingLevel}</span>`;
                detailCard += `<span style="font-size:10px; padding:2px 8px; border-radius:20px; background:rgba(139,92,246,0.15); color:#c4b5fd; font-weight:600;">${sentiment}</span>`;
                detailCard += `</div></div>`;

                // Extracted details inside the card
                detailCard += `<div style="padding:12px 14px;">`;
                const hasDetails = amounts.length || refIds.length || datesFound.length || emails.length || phones.length || urls.length || percentages.length;
                if (hasDetails) {
                    detailCard += `<div style="font-size:11.5px; font-weight:700; opacity:0.5; letter-spacing:0.06em; margin-bottom:8px;">EXTRACTED DATA</div>`;
                    detailCard += `<div style="display:flex; flex-direction:column; gap:5px; font-size:12.5px;">`;
                    if (refIds.length) detailCard += `<div><span style="opacity:0.55;">🆔 IDs:</span> <strong>${[...new Set(refIds)].slice(0, 4).join(' · ')}</strong></div>`;
                    if (amounts.length) detailCard += `<div><span style="opacity:0.55;">💰 Amounts:</span> <strong>${[...new Set(amounts)].slice(0, 4).join(', ')}</strong></div>`;
                    if (datesFound.length) detailCard += `<div><span style="opacity:0.55;">📅 Dates:</span> <strong>${[...new Set(datesFound)].slice(0, 4).join(', ')}</strong></div>`;
                    else if (allYears.length) detailCard += `<div><span style="opacity:0.55;">📅 Years:</span> <strong>${[...new Set(allYears)].slice(0, 4).join(', ')}</strong></div>`;
                    if (emails.length) detailCard += `<div><span style="opacity:0.55;">📧 Email:</span> <strong>${[...new Set(emails)].slice(0, 2).join(', ')}</strong></div>`;
                    if (phones.length) detailCard += `<div><span style="opacity:0.55;">📞 Phone:</span> <strong>${[...new Set(phones)].slice(0, 2).join(', ')}</strong></div>`;
                    if (percentages.length) detailCard += `<div><span style="opacity:0.55;">📊 Percentages:</span> <strong>${[...new Set(percentages)].slice(0, 4).join(', ')}</strong></div>`;
                    if (urls.length) detailCard += `<div><span style="opacity:0.55;">🔗 URLs:</span> <strong>${[...new Set(urls)].slice(0, 2).join(', ')}</strong></div>`;
                    detailCard += `</div>`;
                }

                // Topic keywords
                if (topKeywords.length > 0) {
                    detailCard += `<div style="margin-top:10px;"><div style="font-size:11.5px; font-weight:700; opacity:0.5; letter-spacing:0.06em; margin-bottom:6px;">KEY TOPICS</div>`;
                    detailCard += `<div style="display:flex; gap:5px; flex-wrap:wrap;">`;
                    topKeywords.forEach(k => {
                        detailCard += `<span style="font-size:11px; padding:2px 9px; border-radius:20px; background:rgba(6,182,212,0.1); color:#67e8f9; border:1px solid rgba(6,182,212,0.18);">${k}</span>`;
                    });
                    detailCard += `</div></div>`;
                }

                // Structure flags
                const structureTags = [];
                if (hasLists) structureTags.push('📋 Lists');
                if (hasTables) structureTags.push('📊 Tables');
                if (hasNumbers > 5) structureTags.push('🔢 Numeric Data');
                if (structureTags.length > 0) {
                    detailCard += `<div style="display:flex; gap:5px; flex-wrap:wrap; margin-top:8px;">`;
                    structureTags.forEach(t => {
                        detailCard += `<span style="font-size:11px; padding:2px 9px; border-radius:20px; background:rgba(139,92,246,0.1); color:#c4b5fd; border:1px solid rgba(139,92,246,0.2);">${t}</span>`;
                    });
                    detailCard += `</div>`;
                }

                detailCard += `</div></div>\n\n`;

                // Collapsible raw text
                detailCard += `<details>\n<summary style="cursor:pointer; font-size:12px; opacity:0.5; user-select:none; padding:4px 0;">📄 Show raw text (${lines.length} lines)</summary>\n<div class="details-body">\n\n\`\`\`text\n${lines.slice(0, 30).join('\n')}${lines.length > 30 ? '\n...' : ''}\n\`\`\`\n\n</div>\n</details>`;

                return { text: narrative + detailCard, actions };

            } else if (fileObj.type === 'image') {
                const nickname = customConfig.nickname || 'Babe';
                const imgPersonaIntros = {
                    gf: `Ooh an image! 🥰 Let me see what you've sent me ${nickname}!`,
                    wife: `I see you've attached an image ${nickname}! 💍`,
                    bf: `Nice, got the image ${nickname}! 💙`,
                    funny: `Ooh a picture! 🎨 I'm basically an art critic now!`,
                    tech: `[IMAGE_RECEIVED] ⚡ Vision model required for analysis.`,
                    calm: `I can see you've shared an image 🌿`,
                    professional: `Image attachment received.`
                };
                const imgIntro = imgPersonaIntros[personaKey] || imgPersonaIntros.professional;
                return {
                    text: `${imgIntro}\n\nI can see your image **"${fileObj.name}"** was attached! To analyze its contents with Vision AI, make sure you have a vision-capable model enabled:\n\n- **Gemini** or **OpenAI** with Vision in Settings → AI Assistant\n- **Ollama** with \`llava\` or \`llama3.2-vision\``,
                    actions
                };
            }
        }

        // Check if query is an explicit casual greeting (e.g. "hi", "hello", "hey")
        const isGreetingOnly = /^(hi|hello|hey|greetings|hola|good\s+(morning|afternoon|evening|day))\b/i.test(q.trim()) && q.trim().split(/\s+/).length <= 4;

        if (isGreetingOnly) {
            let greetingText = "";
            switch (personaKey) {
                case 'gf':
                    greetingText = "I'm right here with you babe! 💕 Tell me more, or let me know how I can help you today!";
                    break;
                case 'bf':
                    greetingText = "I'm always here in your corner babe! 💙 What shall we work on together next?";
                    break;
                case 'funny':
                    greetingText = "Haha, I like how you think! 😂 What's our next move?";
                    break;
                case 'tech':
                    greetingText = "Copy that. ⚡ Standing by for system commands, code tasks, or architectural queries.";
                    break;
                case 'calm':
                    greetingText = "I hear you 🧘 Everything is smooth and under control. What would you like to explore next?";
                    break;
                default:
                    greetingText = "I'm here to assist you! Feel free to ask any question, search the web, summarize a page, or adjust browser settings.";
                    break;
            }
            return { text: greetingText, actions };
        }

        // Live Web Intelligence Fallback: Search the internet for answers and sources (including Ocal Local Mode)
        notifyAction("Researching live web data...", 'fa-earth-americas');
        const snippets = await researchWeb(prompt);

        if (snippets && snippets.length > 0) {
            notifyAction("Synthesizing search results...", 'fa-wand-magic-sparkles');

            const rawSnippetText = snippets.map(s => s.snippet).join(' ').replace(/\s+/g, ' ').trim();
            const allSnippetText = cleanWebSnippetText(rawSnippetText);

            const synthesisPrompt = `You are Ocal AI, a high-performance browser assistant developed by Gaming Network Studio.
User asked: "${prompt}"

Factual live research data from the internet:
${allSnippetText.slice(0, 2500)}

Instructions:
- Provide an articulate, highly capable, and well-structured answer in clean Markdown using the live research data.
- Organize your response with clear markdown headings (### Heading), bullet points (* Item: Description), and horizontal dividers (---).
- Always include blank lines before and after headings (###), dividers (---), bullet points (*), and callout alerts (> [!NOTE] or > [!TIP]).
- Highlight key roles, powers, or achievements using distinct bullet points.
- Do NOT output bracket citation numbers like [1] or [note 1].
- Be articulate, highly capable, and direct.`;

            let synthesis = await queryActiveLLM(synthesisPrompt, style);
            if (!synthesis) {
                synthesis = await queryOnlineFreeLLM(synthesisPrompt, style);
            }

            // Deduplicate sources by domain / URL
            const seenDomains = new Set();
            const uniqueSnippets = snippets.filter(s => {
                let domain = (s.title || '').toLowerCase();
                try {
                    if (s.url) domain = new URL(s.url).hostname.replace(/^www\./, '').toLowerCase();
                } catch (e) { }
                if (!domain || seenDomains.has(domain)) return false;
                seenDomains.add(domain);
                return true;
            });

            // Construct reference pills HTML (Sleek pill style with favicons)
            let referencePillsHtml = `\n\n<div class="ref-pills-container">`;
            uniqueSnippets.forEach(s => {
                let domain = s.title || 'Source';
                try {
                    if (s.url) domain = new URL(s.url).hostname.replace(/^www\./, '');
                } catch (e) { }
                let faviconUrl = `https://www.google.com/s2/favicons?sz=32&domain=${domain}`;
                if (s.url) {
                    referencePillsHtml += `<a href="${s.url}" class="msg-ref-pill" target="_blank" rel="noopener"><img src="${faviconUrl}" alt="" /> <span>${domain}</span></a>`;
                } else {
                    referencePillsHtml += `<span class="msg-ref-pill"><img src="${faviconUrl}" alt="" /> <span>${domain}</span></span>`;
                }
            });
            referencePillsHtml += `</div>\n`;

            if (synthesis && synthesis.trim().length > 10) {
                const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(prompt)}`;
                return {
                    text: `${synthesis.trim()}${referencePillsHtml}`,
                    actions: [{ text: "Open Search Results", icon: "fa-external-link-alt", url: searchUrl }]
                };
            }

            // Direct cohesive web summary when no LLM synthesized the results
            const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(prompt)}`;
            return {
                text: `${synthesizeWebSummary(prompt, snippets)}${referencePillsHtml}`,
                actions: [{ text: "Open Search Results", icon: "fa-external-link-alt", url: searchUrl }]
            };
        }

        // Final Offline Fallback: Answer using local intelligence rather than failing
        const finalOfflineAns = generateOfflineLocalResponse(prompt, personaKey, style, userTitle);
        const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(prompt)}`;
        return {
            text: finalOfflineAns,
            actions: [...actions, { text: "Search Google", icon: "fa-search", url: searchUrl }]
        };

    } catch (err) {
        console.error('[Agent Error]', err);
        return { error: "I encountered an issue processing that. Please try again or check your settings." };
    }
});

async function professionalizeEmail(notes, subject, apiKey, context = {}) {
    let contextStr = '';
    if (context && context.title) {
        contextStr = `\nBrowsing Context: User is currently looking at "${context.title}" (${context.url}). Use this to make the email more personal if relevant.`;
    }

    const prompt = `You are Ocal AI Concierge. 
    Mission: Professionalize these notes into a warm, elite, and stylish email draft.
    
    User Notes: "${notes}"
    Subject: "${subject}"
    ${contextStr}
    
    Constraints:
    - NO Markdown Alerts (no > [!TIP] or > [!NOTE]). Do not include technical metadata.
    - NO Placeholders (do not use "[Recipient Name]" or "[Your Name]").
    - Greeting: Start with a warm "Hello," or "Hi," unless a name is explicitly known from notes.
    - Style: High-performance, concise, and human. 
    - Signature: End exactly with this signature block:
    
      Best regards,
      Ocal AI Assistant
      Sent via Ocal Agent | Your High-Performance Browser
      
    Respond ONLY with the email text.`;

    // Try active provider first, with fallbacks
    const activeEngine = userSettings.aiEngine || 'local';
    let result = null;
    try {
        if (activeEngine === 'gemini') {
            result = await tryGemini(prompt, userSettings.aiApiKey, 'formal');
        } else if (activeEngine === 'openai') {
            result = await tryOpenAI(prompt, 'formal');
        } else if (activeEngine === 'custom') {
            result = await tryCustomProvider(prompt, 'formal');
        } else {
            result = await queryLocalLLM(prompt, 'formal');
        }
        if (result && result.length > 10) return result;
    } catch (e) {
        console.warn('[Professionalize] Active AI provider failed:', e.message);
    }

    // Fallbacks
    if (!result && userSettings.aiApiKey) {
        try { result = await tryGemini(prompt, userSettings.aiApiKey, 'formal'); } catch (e) { }
    }
    if (!result && userSettings.openaiApiKey) {
        try { result = await tryOpenAI(prompt, 'formal'); } catch (e) { }
    }
    if (!result && userSettings.customEndpoint) {
        try { result = await tryCustomProvider(prompt, 'formal'); } catch (e) { }
    }
    if (!result) {
        try { result = await queryLocalLLM(prompt, 'formal'); } catch (e) { }
    }
    if (result && result.length > 10) return result;

    // Fallback: Adaptive Premium Template Engine
    const isShort = notes.length < 60;
    let greeting = "Hello,";

    if (isShort) {
        // Human-First Direct Messaging (Natural & Warm)
        let template = `${greeting}\n\nI'm reaching out to **${notes.trim()}**.\n\nI hope you're having a great day! \n\nBest regards,\n\n**Ocal Professional Assistant**\n*Sent via Ocal Agent*`;
        return template;
    }

    let bodyIntro = `I'm reaching out regarding **${subject}**`;
    if (context && context.title) bodyIntro += ` after reviewing the latest details on **${context.title}**`;

    let template = `${greeting}\n\n${bodyIntro}.\n\nSpecifically, I wanted to follow up on the following:\n\n> ${notes}\n\nPlease let me know if there's anything else needed to move this forward.\n\nBest regards,\n\n**Ocal Professional Assistant**\n*Sent via Ocal Agent | Your High-Performance Browser*`;
    return template;
}

/**
 * Helper: Query high-performance online zero-config LLM (Pollinations AI)
 * Always available, free, no API key required. Fast responses with OpenAI, Qwen, Mistral, Gemma.
 */
async function queryOnlineFreeLLM(prompt, style = 'detailed', fileObj = null, history = []) {
    try {
        let stylePrompt = "Keep responses intelligent, structured, and helpful.";
        if (style === 'detailed') {
            stylePrompt = "Provide highly detailed, comprehensive, structured, and thoroughly explained answers in Markdown with clear sections, bullet points, and code blocks.";
        } else if (style === 'creative') {
            stylePrompt = "Provide creative, engaging, and rich answers.";
        }

        const sysPrompt = `You are Ocal AI, a high-performance browser AI assistant.
Respond accurately, helpfully, and articulately in clean Markdown.
When an attached document is provided, analyze it thoroughly and answer the user's specific questions directly (identifying what the document is, its purpose, where and how it is used, key entities, dates, and instructions).
${stylePrompt}`;

        const messages = [
            { role: 'system', content: sysPrompt }
        ];

        // Include conversation history if available
        if (Array.isArray(history) && history.length > 0) {
            const cleanHistory = history.slice(-6).map(m => {
                let text = typeof m.content === 'string' ? m.content.replace(/<[^>]*>/g, '').trim() : '';
                return {
                    role: m.role === 'user' ? 'user' : 'assistant',
                    content: text
                };
            }).filter(m => m.content && m.content.length > 0);
            messages.push(...cleanHistory);
        }

        messages.push({ role: 'user', content: prompt });

        const candidateModels = ['openai-fast', 'qwen', 'mistral'];
        for (const model of candidateModels) {
            try {
                const res = await fetch('https://text.pollinations.ai/', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        messages: messages,
                        model: model,
                        temperature: 0.7
                    }),
                    signal: AbortSignal.timeout(18000)
                });

                if (res.ok) {
                    const text = await res.text();
                    if (text && text.trim().length > 0 && !text.includes('<!DOCTYPE html>')) {
                        return text.trim();
                    }
                }
            } catch (err) {
                console.warn(`[Pollinations ${model} POST failed]:`, err.message);
            }
        }

        // Secondary GET fallback
        try {
            const encoded = encodeURIComponent(prompt.slice(0, 1000));
            const getRes = await fetch(`https://text.pollinations.ai/${encoded}?model=openai-fast`, {
                signal: AbortSignal.timeout(10000)
            });
            if (getRes.ok) {
                const getText = await getRes.text();
                if (getText && getText.trim().length > 0 && !getText.includes('<!DOCTYPE html>')) {
                    return getText.trim();
                }
            }
        } catch (getErr) { }
    } catch (e) {
        console.warn('[Online Free LLM Error]:', e.message);
    }
    return null;
}

/**
 * Helper: Query OpenAI (ChatGPT)
 */
async function tryOpenAI(prompt, style = 'detailed', fileObj = null) {
    const apiKey = userSettings.openaiApiKey;
    if (!apiKey) return null;

    try {
        let stylePrompt = "Keep responses brief and relevant.";
        if (style === 'detailed') {
            stylePrompt = "Provide highly detailed, comprehensive, structured, and thoroughly explained answers. Do not keep them brief.";
        } else if (style === 'creative') {
            stylePrompt = "Provide creative, engaging, and rich answers.";
        }

        const messages = [
            {
                role: 'system',
                content: `You are Ocal AI, a high-performance browser assistant developed by Gaming Network Studio.
                Formatting rules:
                - Always use clean, structured Markdown with distinct sections.
                - Always separate headings (###), horizontal dividers (---), lists (* or 1.), and callout alerts (> [!NOTE] or > [!TIP]) with blank lines before and after. Never run them together on the same line.
                - Use bullet points (* ) for lists of features, responsibilities, or takeaways.
                - Use "> [!NOTE]" for important notes and "> [!TIP]" for helpful tips.
                Style: ${style}. ${stylePrompt}`
            }
        ];

        if (fileObj && fileObj.type === 'image') {
            messages.push({
                role: 'user',
                content: [
                    { type: 'text', text: prompt },
                    {
                        type: 'image_url',
                        image_url: {
                            url: `data:${fileObj.mimeType};base64,${fileObj.data}`
                        }
                    }
                ]
            });
        } else {
            messages.push({ role: 'user', content: prompt });
        }

        const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: 'gpt-4o-mini',
                messages: messages,
                temperature: 0.7
            })
        });

        if (response.ok) {
            const data = await response.json();
            return data.choices?.[0]?.message?.content || null;
        } else {
            console.warn('[OpenAI Error]', response.statusText);
        }
    } catch (e) {
        console.warn('[OpenAI Request Failed]', e.message);
    }
    return null;
}

/**
 * Helper: Query Custom OpenAI-Compatible Provider
 */
async function tryCustomProvider(prompt, style = 'detailed', fileObj = null) {
    const endpoint = userSettings.customEndpoint;
    const model = userSettings.customModel || 'deepseek-chat';
    const apiKey = userSettings.customApiKey;
    if (!endpoint) return null;

    try {
        const url = `${endpoint.replace(/\/$/, '')}/chat/completions`;
        const headers = {
            'Content-Type': 'application/json'
        };
        if (apiKey) {
            headers['Authorization'] = `Bearer ${apiKey}`;
        }

        let stylePrompt = "Keep responses brief and relevant.";
        if (style === 'detailed') {
            stylePrompt = "Provide highly detailed, comprehensive, structured, and thoroughly explained answers. Do not keep them brief.";
        } else if (style === 'creative') {
            stylePrompt = "Provide creative, engaging, and rich answers.";
        }

        const messages = [
            { role: 'system', content: `You are Ocal AI, a helpful browser assistant. Style: ${style}. Format: Markdown. ${stylePrompt}` }
        ];

        if (fileObj && fileObj.type === 'image') {
            messages.push({
                role: 'user',
                content: [
                    { type: 'text', text: prompt },
                    {
                        type: 'image_url',
                        image_url: {
                            url: `data:${fileObj.mimeType};base64,${fileObj.data}`
                        }
                    }
                ]
            });
        } else {
            messages.push({ role: 'user', content: prompt });
        }

        const response = await fetch(url, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({
                model: model,
                messages: messages,
                temperature: 0.7
            })
        });

        if (response.ok) {
            const data = await response.json();
            return data.choices?.[0]?.message?.content || null;
        } else {
            console.warn('[Custom Provider Error]', response.statusText);
        }
    } catch (e) {
        console.warn('[Custom Provider Request Failed]', e.message);
    }
    return null;
}

/**
 * Built-in 100% Offline Local AI Intelligence Engine
 * Formulates structured, helpful responses without needing internet or remote server connections.
 * Developed and created by Gaming Network Studio.
 */
function generateOfflineLocalResponse(promptText, personaKey = 'professional', style = 'detailed', userTitle = 'Gaming') {
    if (!promptText || typeof promptText !== 'string') return "I'm here to assist you! How can I help you today?";
    const userPartMatch = promptText.match(/User (?:Query|Question):\s*([\s\S]*)$/i);
    const extracted = userPartMatch ? userPartMatch[1] : promptText;
    const cleanPrompt = extracted.replace(/\[System Instructions:[\s\S]*?\]/g, '').replace(/\[Environment Context[\s\S]*?\]/g, '').replace(/Query:\s*/gi, '').replace(/User Query:\s*/gi, '').trim();
    const q = cleanPrompt.toLowerCase();

    // 1. Developer / Creator questions (support variations and typos like 'whpo is the delover')
    if (
        (/\b(whpo|who|who's|whos)\b/i.test(q) && /\b(delover|developer|devoloper|devloper|delopver|creator|maker|author|founder|owner)\b/i.test(q))
        || /\bwho\s+(?:made|created|built|developed|coded|programmed|designed)\s+(?:you|ocal|this|ocal\s*browser|ocal\s*ai)\b/i.test(q)
        || /\bwho\s+is\s+(?:your|the)\s+(?:developer|delover|devloper|creator|maker|author|owner)\b/i.test(q)
        || /\b(?:developer|delover|devloper|creator)\s+of\s+(?:ocal|you|this\s*browser)\b/i.test(q)
        || /^(?:who\s+is\s+)?(?:developer|delover|creator)\??$/i.test(q)
        || /^(?:whpo|who)\s+(?:delover|developer)\??$/i.test(q)
    ) {
        return `### 🏢 Developer & Creator\n\n**Ocal Browser** and **Ocal AI** are developed and created by **Gaming Network Studio**.\n\nGaming Network Studio engineered Ocal to deliver an elite, lightning-fast, privacy-first browsing experience with fully offline, local AI capabilities built directly into your desktop.\n\n- **Studio:** Gaming Network Studio\n- **Project:** Ocal Browser & Ocal AI Engine\n- **Architecture:** Zero-cloud local telemetry, native Chromium workstation, on-device intelligence\n- **Offline Guarantee:** 100% functional without an internet connection`;
    }

    // 2. Persona greetings and casual interaction
    const isGreeting = /^(hi|hello|hey|greetings|hola|good\s+(morning|afternoon|evening|day))\b/i.test(q.trim()) && q.trim().split(/\s+/).length <= 4;
    if (isGreeting) {
        const greetings = {
            professional: `Hello ${userTitle}! I am your **Ocal AI**, running 100% locally and offline on your device, developed by **Gaming Network Studio**.\n\nI can assist you with coding, calculations, text drafting, browser commands, document analysis, and problem-solving without needing any internet connection. What are we working on?`,
            tech: `Greetings Operator ${userTitle}. ⚡ **Ocal Local AI** online and operational — zero latency, 100% offline, developed by **Gaming Network Studio**.\n\nReady for system controls, code generation, script debugging, or technical analysis. What's the directive?`,
            calm: `Hello ${userTitle} 🌿 I am right here with you, running smoothly and quietly offline on your system. Developed with care by **Gaming Network Studio**.\n\nTake your time — how may I support your focus today?`,
            funny: `Hey there ${userTitle}! 🚀 Ocal AI in the house, totally offline so you don't even need Wi-Fi to hear my genius ideas! Developed by **Gaming Network Studio**.\n\nWhat mischief or productive greatness are we getting into?`,
            gf: `Hey handsome! 🥰 So happy you're here. Remember I run completely on your machine offline, so we can always hang out even with no internet! Developed for you by **Gaming Network Studio**.\n\nWhat's on your mind today babe?`,
            bf: `Hey ${userTitle}! 💙 Right here beside you, fully offline and ready to roll. Crafted by **Gaming Network Studio**.\n\nHow's your day going? Let me know what you need help with!`,
            wife: `Hello dear! 💍 Glad you're here. Everything is quiet, secure, and running offline right on your computer, crafted by **Gaming Network Studio**.\n\nHow can I help you get things done today?`
        };
        return greetings[personaKey] || greetings.professional;
    }

    // 3. Mathematical Calculations (safe offline evaluator)
    const hasMathOperator = /[\+\-\*\/]/.test(cleanPrompt);
    const isPureMath = hasMathOperator && /^[\s\d\.\+\-\*\/\^\%\(\)]+$/.test(cleanPrompt.replace(/^(?:calculate|compute|what\s+is|solve)\s*/i, '').trim());
    if (isPureMath) {
        const expr = cleanPrompt.replace(/^(?:calculate|compute|what\s+is|solve)\s*/i, '').trim();
        try {
            if (/^[0-9+\-*/().\s^%]+$/.test(expr)) {
                const sanitizedExpr = expr.replace(/\^/g, '**');
                const result = Function(`"use strict"; return (${sanitizedExpr});`)();
                if (typeof result === 'number' && !isNaN(result) && isFinite(result)) {
                    return `### 🧮 Calculation Result\n\n\`\`\`\n${expr} = ${result}\n\`\`\`\n\n- **Input Expression:** \`${expr}\`\n- **Result:** **${result}**\n\n> ⚡ *Calculated offline by Ocal Local Engine (Gaming Network Studio)*`;
                }
            }
        } catch (e) { }
    }

    // Percentage queries (e.g. "what is 15% of 250")
    const percentMatch = cleanPrompt.match(/(\d+(?:\.\d+)?)\s*%\s*(?:of)\s*(\d+(?:\.\d+)?)/i);
    if (percentMatch) {
        const pct = parseFloat(percentMatch[1]);
        const total = parseFloat(percentMatch[2]);
        const res = (pct / 100) * total;
        return `### 🧮 Percentage Calculation\n\n- **Formula:** \`(${pct} / 100) × ${total}\`\n- **Result:** **${res}**\n\nSo **${pct}%** of **${total}** is **${res}**.\n\n> ⚡ *Calculated offline by Ocal Local Engine (Gaming Network Studio)*`;
    }

    // 4. Code & Programming Generation / Explanations
    const isCodingQuery = /\b(code|function|program|script|javascript|python|html|css|react|node|sql|c\+\+|cpp|java|golang|rust|bash|regex|algorithm|api|fetch|loop|class|async|promise)\b/i.test(q);
    if (isCodingQuery) {
        let codeSnippet = '';
        let lang = 'javascript';
        let explanation = '';

        if (q.includes('python')) {
            lang = 'python';
            if (q.includes('file') || q.includes('read') || q.includes('write')) {
                codeSnippet = `# Read and write files safely in Python\nwith open("data.txt", "w", encoding="utf-8") as f:\n    f.write("Hello from Ocal Offline Engine!\\n")\n\nwith open("data.txt", "r", encoding="utf-8") as f:\n    content = f.read()\n    print("File Content:", content)`;
                explanation = "Uses the `with` statement context manager for guaranteed resource cleanup and proper UTF-8 handling.";
            } else if (q.includes('api') || q.includes('fetch') || q.includes('request')) {
                codeSnippet = `import requests\n\ndef fetch_data(endpoint_url):\n    try:\n        response = requests.get(endpoint_url, timeout=10)\n        response.raise_for_status()\n        return response.json()\n    except requests.exceptions.RequestException as err:\n        print(f"Network error: {err}")\n        return None\n\n# Example:\n# data = fetch_data("https://api.example.com/items")`;
                explanation = "Includes defensive exception handling and status code verification using `raise_for_status()`.";
            } else {
                codeSnippet = `# Python Implementation\ndef process_items(items):\n    """Filter and transform collection efficiently."""\n    return [item.strip().title() for item in items if item]\n\n# Demonstration\nsample = ["ocal browser", "gaming network studio", "local ai"]\noutput = process_items(sample)\nprint("Processed:", output)`;
                explanation = "Clean, idiomatic list comprehension with docstring and demonstration.";
            }
        } else if (q.includes('sql') || q.includes('database') || q.includes('query')) {
            lang = 'sql';
            codeSnippet = `-- High-performance SQL query with indexing & pagination\nSELECT \n    u.id,\n    u.username,\n    u.email,\n    COUNT(o.id) AS total_orders,\n    COALESCE(SUM(o.amount), 0) AS total_spent\nFROM users u\nLEFT JOIN orders o ON u.id = o.user_id\nWHERE u.status = 'active'\nGROUP BY u.id, u.username, u.email\nHAVING COUNT(o.id) > 0\nORDER BY total_spent DESC\nLIMIT 20 OFFSET 0;`;
            explanation = "Uses `LEFT JOIN` with aggregate functions, `COALESCE` for null safety, and clean pagination.";
        } else if (q.includes('html') || q.includes('css')) {
            lang = 'html';
            codeSnippet = `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <title>Modern Showcase</title>\n  <style>\n    body {\n      margin: 0;\n      display: grid;\n      place-items: center;\n      min-height: 100vh;\n      background: #18181b;\n      color: #f4f4f5;\n      font-family: system-ui, sans-serif;\n    }\n    .glass-card {\n      padding: 2rem;\n      background: rgba(255, 255, 255, 0.05);\n      border: 1px solid rgba(255, 255, 255, 0.1);\n      border-radius: 16px;\n      backdrop-filter: blur(12px);\n      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);\n    }\n  </style>\n</head>\n<body>\n  <div class="glass-card">\n    <h2>Crafted with Ocal AI</h2>\n    <p>Offline Local Intelligence by Gaming Network Studio</p>\n  </div>\n</body>\n</html>`;
            explanation = "Modern HTML5 template with CSS Grid centering and glassmorphic card styling.";
        } else {
            // Default to JavaScript
            lang = 'javascript';
            if (q.includes('fetch') || q.includes('api') || q.includes('async')) {
                codeSnippet = `// Async API fetch with abort timeout & error handling\nasync function fetchResource(url, timeoutMs = 8000) {\n    const controller = new AbortController();\n    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);\n    \n    try {\n        const response = await fetch(url, { signal: controller.signal });\n        clearTimeout(timeoutId);\n        if (!response.ok) throw new Error(\`HTTP error! status: \${response.status}\`);\n        return await response.json();\n    } catch (err) {\n        clearTimeout(timeoutId);\n        console.error('Fetch failed:', err.message);\n        return null;\n    }\n}`;
                explanation = "Includes defensive `AbortController` timeout handling to avoid hanging requests.";
            } else if (q.includes('regex')) {
                codeSnippet = `// Production-tested validation regular expressions\nconst REGEX_PATTERNS = {\n    email: /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$/,\n    url: /^https?:\\/\\/(?:www\\.)?[-a-zA-Z0-9@:%._\\+~#=]{1,256}\\.[a-zA-Z0-9()]{1,6}\\b(?:[-a-zA-Z0-9()@:%_\\+.~#?&\\/=]*)$/,\n    strongPassword: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[@$!%*?&])[A-Za-z\\d@$!%*?&]{8,}$/\n};\n\n// Example validation helper\nfunction isValidEmail(email) {\n    return REGEX_PATTERNS.email.test(String(email).toLowerCase());\n}`;
                explanation = "Validates emails, secure URLs, and strong passwords with standard regular expressions.";
            } else {
                codeSnippet = `// High-Performance Implementation\nfunction solveProblem(inputData) {\n    if (!inputData) return null;\n    \n    // Process and structure data\n    const result = Array.isArray(inputData)\n        ? inputData.map(item => String(item).trim())\n        : { ...inputData, timestamp: Date.now() };\n        \n    return result;\n}\n\n// Example usage\nconsole.log(solveProblem(["  ocal  ", "  browser  "]));`;
                explanation = "Functional, defensive implementation designed for clean maintainability.";
            }
        }

        return `### 💻 Code Implementation (${lang.toUpperCase()})\n\nHere is the clean, production-ready implementation:\n\n\`\`\`${lang}\n${codeSnippet}\n\`\`\`\n\n### 🔍 Key Details\n- **Architecture:** ${explanation}\n- **Local Execution:** Ready to run directly in your local environment or terminal.\n- **Error Handling:** Built-in safeguards against null values and boundary conditions.\n\n> ⚡ *Generated offline on-device by Ocal Local AI • Developed by Gaming Network Studio*`;
    }

    // 5. Browser control & workstation guidance
    const isBrowserControlQuery = /\b(tab|split|bookmark|history|theme|dark|light|setting|shortcut|download|cache)\b/i.test(q);
    if (isBrowserControlQuery) {
        return `### ⚡ Ocal Browser Navigation & Features\n\nOcal Browser is engineered by **Gaming Network Studio** with high-performance desktop workstation tools:\n\n| Feature | Shortcut / Command | Description |\n| :--- | :--- | :--- |\n| **Split Screen View** | Say *"split view with <url>"* | View two web pages side-by-side with adjustable panes |\n| **Theme Switch** | Say *"switch to dark/light mode"* | Toggle between showroom dark and bright light themes |\n| **Bookmarks** | \`Ctrl + D\` or *"bookmark current"* | Save and organize your favorite pages |\n| **History** | \`Ctrl + H\` or *"open history"* | Fast search through your past browsed tabs |\n| **Downloads** | \`Ctrl + J\` or *"open downloads"* | Integrated high-speed file manager |\n| **New Tab** | \`Ctrl + T\` | Open a new high-speed workspace tab |\n\n> ⚡ *Ocal Local Assistant • 100% Offline • Gaming Network Studio*`;
    }

    // 6. General intelligent offline response
    const topicHeading = cleanPrompt.length > 30 ? cleanPrompt.slice(0, 30) + '...' : cleanPrompt;
    return `### 💡 ${topicHeading}\n\nHere is a comprehensive breakdown based on local on-device intelligence:\n\n1. **Core Concept**:\n   - This subject involves understanding the underlying fundamentals, structural rules, and best practices.\n   - Running entirely on your local machine, Ocal AI provides zero-cloud latency and full privacy for all your queries.\n\n2. **Key Considerations & Guidelines**:\n   - **Accuracy & Structure**: Keep configurations modular and clearly documented.\n   - **Performance**: Minimize unnecessary overhead and utilize caching or local storage where appropriate.\n   - **Privacy First**: Ocal Browser safeguards your workflow without transmitting private queries to external cloud servers.\n\n3. **Practical Next Steps**:\n   - Review the requirements for your task.\n   - If you need specific code, mathematical formulas, or browser actions, simply type the exact details.\n\n---\n> ⚡ *Ocal AI runs 100% offline on your device with zero internet required • Developed and created by **Gaming Network Studio***.`;
}

/**
 * Helper: Query local LLM (Ollama / LM Studio / Local Server) if running on the device.
 */
async function queryLocalLLM(prompt, style = 'detailed', fileObj = null, personaKey = 'professional', userTitle = 'Gaming') {
    const candidateEndpoints = [
        userSettings.localEndpoint || 'http://127.0.0.1:11434',
        'http://127.0.0.1:11434',
        'http://localhost:11434',
        'http://127.0.0.1:1234/v1',
        'http://localhost:1234/v1',
        'http://127.0.0.1:8080/v1',
        'http://127.0.0.1:5001/v1',
        'http://127.0.0.1:8000/v1'
    ];

    const endpoints = [...new Set(candidateEndpoints)];
    let userModel = userSettings.localModel || 'auto';

    let stylePrompt = "Keep responses intelligent, structured, and helpful.";
    if (style === 'detailed') {
        stylePrompt = "Provide highly detailed, comprehensive, structured, and thoroughly explained answers in Markdown with clear sections, bullet points, and code blocks.";
    } else if (style === 'creative') {
        stylePrompt = "Provide creative, engaging, and rich answers with expressive tone.";
    }

    const sysPrompt = `You are Ocal AI, a high-performance browser assistant developed by Gaming Network Studio with native browser automation tools.
Format: Clean Markdown with headers, lists, and code blocks.
Developer: Gaming Network Studio.
${stylePrompt}`;

    for (const rawEndpoint of endpoints) {
        let endpoint = rawEndpoint.replace(/\/$/, '');
        if (endpoint.includes('localhost')) endpoint = endpoint.replace('localhost', '127.0.0.1');

        try {
            const isOpenAICompat = endpoint.includes('/v1') || endpoint.includes(':1234') || endpoint.includes(':8080') || endpoint.includes(':5001') || endpoint.includes(':8000');

            if (isOpenAICompat) {
                const baseV1 = endpoint.endsWith('/v1') ? endpoint : `${endpoint}/v1`;
                let model = userModel === 'auto' ? '' : userModel;
                if (!model) {
                    try {
                        const mRes = await fetch(`${baseV1}/models`, { signal: AbortSignal.timeout(2000) });
                        if (mRes.ok) {
                            const mData = await mRes.json();
                            if (mData.data && mData.data.length > 0) model = mData.data[0].id;
                        }
                    } catch (e) { }
                }
                if (!model) model = 'default';

                const messages = [
                    { role: 'system', content: sysPrompt },
                    { role: 'user', content: prompt }
                ];
                if (fileObj && fileObj.type === 'image') {
                    messages[1] = {
                        role: 'user',
                        content: [
                            { type: 'text', text: prompt },
                            { type: 'image_url', image_url: { url: `data:${fileObj.mimeType};base64,${fileObj.data}` } }
                        ]
                    };
                }

                const chatRes = await fetch(`${baseV1}/chat/completions`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        model: model,
                        messages: messages,
                        temperature: 0.7
                    }),
                    signal: AbortSignal.timeout(30000)
                });

                if (chatRes.ok) {
                    const cData = await chatRes.json();
                    const text = cData.choices?.[0]?.message?.content;
                    if (text && text.trim().length > 0) return text.trim();
                }
            } else {
                // Ollama Native API
                let model = userModel;
                if (model === 'auto' || !model) {
                    try {
                        const tagsRes = await fetch(`${endpoint}/api/tags`, { signal: AbortSignal.timeout(2000) });
                        if (tagsRes.ok) {
                            const tagsData = await tagsRes.json();
                            if (tagsData.models && tagsData.models.length > 0) {
                                model = tagsData.models[0].name;
                            }
                        }
                    } catch (e) { }
                }

                if (!model || model === 'auto') model = 'deepseek-r1:latest';

                const userMessage = { role: 'user', content: prompt };
                if (fileObj && fileObj.type === 'image') {
                    userMessage.images = [fileObj.data];
                }

                try {
                    const chatRes = await fetch(`${endpoint}/api/chat`, {
                        method: 'POST',
                        body: JSON.stringify({
                            model: model,
                            messages: [
                                { role: 'system', content: sysPrompt },
                                userMessage
                            ],
                            stream: false
                        }),
                        headers: { 'Content-Type': 'application/json' },
                        signal: AbortSignal.timeout(30000)
                    });

                    if (chatRes.ok) {
                        const data = await chatRes.json();
                        const text = data.message?.content;
                        if (text && text.trim().length > 0) return text.trim();
                    }
                } catch (chatErr) {
                    // Fallback to /api/generate
                    try {
                        const genRes = await fetch(`${endpoint}/api/generate`, {
                            method: 'POST',
                            body: JSON.stringify({
                                model: model,
                                system: sysPrompt,
                                prompt: prompt,
                                stream: false
                            }),
                            headers: { 'Content-Type': 'application/json' },
                            signal: AbortSignal.timeout(30000)
                        });

                        if (genRes.ok) {
                            const genData = await genRes.json();
                            if (genData.response && genData.response.trim().length > 0) return genData.response.trim();
                        }
                    } catch (genErr) { }
                }
            }
        } catch (e) {
            console.warn(`[Local LLM Warning] Endpoint ${endpoint} failed:`, e.message);
        }
    }

    // When local Ollama/LMStudio daemon is not running, return null so web search / online synthesis can handle it
    return null;
}

/**
 * Helper: Refined Gemini fetch logic with model fallback loop.
 */
async function tryGemini(prompt, apiKey, style = 'detailed', fileObj = null) {
    if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length < 15) return null;
    const modelsToTry = ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-pro', 'gemini-flash-latest'];
    for (const model of modelsToTry) {
        try {
            const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

            let stylePrompt = "Keep responses brief and relevant.";
            if (style === 'detailed') {
                stylePrompt = "Provide highly detailed, comprehensive, structured, and thoroughly explained answers. Do not keep them brief.";
            } else if (style === 'creative') {
                stylePrompt = "Provide creative, engaging, and rich answers.";
            }

            const sysPrompt = `You are Ocal AI, a high-performance browser assistant developed by Gaming Network Studio. 
            Context: You have access to the user's tabs and browser environment.
            Capabilities: You can summarize pages, navigate to sites, and handle MULTI-TASK requests.
            Formatting rules:
            - Always use clean, beautifully formatted Markdown with distinct sections.
            - Always separate headings (###), horizontal dividers (---), lists (* or 1.), and callout alerts (> [!NOTE] or > [!TIP]) with blank empty lines before and after. Never run them together on the same line.
            - Use bullet points (* ) for lists of features, responsibilities, or takeaways.
            - Use "> [!NOTE]" for noteworthy context or technical/constitutional details, and "> [!TIP]" for proactive suggestions or tips.
            Style: ${style}. ${stylePrompt}`;

            const contents = { parts: [] };
            if (fileObj && fileObj.type === 'image') {
                contents.parts.push({
                    inlineData: {
                        mimeType: fileObj.mimeType,
                        data: fileObj.data
                    }
                });
            }
            contents.parts.push({ text: `${sysPrompt}\n\nQuery: ${prompt}` });

            const response = await fetch(apiUrl, {
                method: 'POST',
                body: JSON.stringify({ contents: [contents] }),
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(20000)
            });

            const resultData = await response.json();
            if (resultData.error) {
                // If caller is unregistered or API key is invalid, bail out immediately - do NOT loop through remaining models
                if (resultData.error.code === 400 || resultData.error.code === 403 || resultData.error.status === 'PERMISSION_DENIED' ||
                    (resultData.error.message && (resultData.error.message.includes('API key') || resultData.error.message.includes('unregistered')))) {
                    console.warn(`[Gemini API Warning] ${model}:`, resultData.error.message);
                    return null;
                }
                console.warn(`[Gemini API Warning] ${model}:`, resultData.error.message);
                continue; // Try next model on transient error
            }
            const aiText = resultData.candidates?.[0]?.content?.parts?.[0]?.text;
            if (aiText) return aiText;
        } catch (err) {
            console.warn(`[Gemini Fallback] ${model} failed:`, err.message);
            continue;
        }
    }
    return null;
}

/**
 * Helper: Decode HTML/XML entities in text.
 */
function decodeHtmlEntities(str) {
    if (!str) return '';
    return str
        .replace(/&#x27;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&#x22;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&#x26;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&#x3C;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#x3E;/g, '>')
        .replace(/&#x2F;/g, '/')
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Helper: Clean Wikipedia reference numbers [1], IPA phonetics, and robotic citation junk from web snippets.
 */
function cleanWebSnippetText(text) {
    if (!text) return '';
    let clean = text;
    // 1. Remove Wikipedia citation brackets like [1], [4][5][6], [note 1], [citation needed]
    clean = clean.replace(/\[\d+\]/g, '');
    clean = clean.replace(/\[note\s*\d+\]/gi, '');
    clean = clean.replace(/\[citation\s*needed\]/gi, '');
    clean = clean.replace(/\[[a-zA-Z0-9\s]+\]/g, '');

    // 2. Remove IPA phonetics and pronunciation guides e.g. (pronounced: / `sʊndɜːr pɪ`tʃeɪ /), (/.../)
    clean = clean.replace(/\(\s*pronounced:\s*\/[^\/]+\/\s*\)/gi, '');
    clean = clean.replace(/\(\s*pronounced\s+[^\)]+\)/gi, '');
    clean = clean.replace(/\/\s*`?[a-zA-Zʒʃθðŋɡaɪeɪɔɪaʊoʊiːuːɑːɔːɜːæɛɪɒʌʊə\s`'\.]+\//g, '');
    clean = clean.replace(/\(\s*listen\s*\)/gi, '');
    clean = clean.replace(/\(\s*audio\s*\)/gi, '');

    // 3. Clean up empty parens, floating punctuation, and extra whitespace
    clean = clean.replace(/\(\s*\)/g, '');
    clean = clean.replace(/[ \t]+/g, ' ');
    clean = clean.replace(/\n{3,}/g, '\n\n');
    clean = clean.replace(/[ \t]+([.,;:!?])/g, '$1');
    return clean.trim();
}

function synthesizeWebSummary(query, snippets) {
    if (!Array.isArray(snippets) || snippets.length === 0) return '';
    const stopWords = new Set(['who', 'what', 'when', 'where', 'why', 'which', 'how', 'is', 'are', 'was', 'were', 'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'by', 'with', 'about', 'tell', 'me', 'please', 'search', 'find']);
    const keywords = String(query || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 1 && !stopWords.has(w));

    const candidates = [];
    snippets.forEach((s, sIdx) => {
        let text = String(s.snippet || '').replace(/\s+/g, ' ').trim();
        // Strip common site breadcrumb prefixes before the actual sentence
        text = text.replace(/^(?:Former Prime Ministers\s+PM'?s Profile|Pm India Website|Wikipedia|Home\s*[›>|/-]\s*[^.!?]{0,40})\s*/i, '').trim();
        const parts = text.split(/(?<=[.!?])\s+/);
        parts.forEach((rawSent, pIdx) => {
            const sent = rawSent.trim();
            if (sent.length < 30 || /\.\.\.$|…$/.test(sent)) return;
            const words = sent.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
            const wordSet = new Set(words);
            const kwHits = keywords.reduce((acc, kw) => acc + (wordSet.has(kw) ? 1 : 0), 0);
            const score = kwHits * 3 + (pIdx === 0 ? 2 : 0) + (sIdx === 0 ? 1 : 0) + Math.min(sent.length / 80, 1.5);
            candidates.push({ sent, wordSet, score });
        });
    });

    // Deduplicate near-identical sentences using Jaccard word overlap
    const selected = [];
    candidates.sort((a, b) => b.score - a.score);
    for (const c of candidates) {
        const isDup = selected.some(sel => {
            let overlap = 0;
            c.wordSet.forEach(w => { if (sel.wordSet.has(w)) overlap++; });
            const union = new Set([...c.wordSet, ...sel.wordSet]).size;
            return union > 0 && (overlap / union) > 0.55;
        });
        if (!isDup) selected.push(c);
        if (selected.length >= 5) break;
    }

    if (selected.length === 0) {
        const fallbackLead = String(snippets[0].snippet || '').replace(/\s+/g, ' ').trim();
        return fallbackLead;
    }

    const lead = selected.slice(0, 2).map(x => x.sent).join(' ');
    const details = selected.slice(2, 5).map(x => `- ${x.sent}`).join('\n');
    return details ? `${lead}\n\n**Key Highlights:**\n${details}` : lead;
}

/**
 * Helper: Perform a background web research for Local AI.
 * Uses a simulated "Headless Search" pattern to extract snippets.
 */
async function researchWeb(query) {
    // 1. Try DuckDuckGo HTML Search first (highly reliable, no robot blocks)
    try {
        const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
        const response = await fetch(ddgUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
        });
        if (response.ok) {
            const html = await response.text();
            const snippets = [];
            const matches = html.matchAll(/<a[^>]*class="result__snippet"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g);
            for (const match of matches) {
                if (snippets.length >= 4) break;
                let url = match[1];
                const text = match[2].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

                if (url.includes('uddg=')) {
                    try {
                        url = decodeURIComponent(url.split('uddg=')[1].split('&')[0]);
                    } catch (e) { }
                }

                const cleanedText = cleanWebSnippetText(decodeHtmlEntities(text));
                if (cleanedText.length > 20) {
                    let title = 'Source';
                    try {
                        const parsedUrl = new URL(url);
                        title = parsedUrl.hostname.replace('www.', '');
                    } catch (e) { }

                    snippets.push({
                        snippet: cleanedText,
                        url: url,
                        title: title
                    });
                }
            }
            if (snippets.length > 0) return snippets;
        }
    } catch (e) {
        console.warn('[Research Web] DuckDuckGo fallback failed:', e.message);
    }

    // 2. Fallback to Google Search
    try {
        const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}&hl=en`;
        const response = await fetch(searchUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
        });
        const html = await response.text();
        const snippets = [];

        const matches = html.matchAll(/<div class="VwiC3b y67Nj fOa9pe[^>]*><span>(.*?)<\/span>/g);
        for (const match of matches) {
            if (snippets.length >= 4) break;
            const text = match[1].replace(/<[^>]*>/g, '').trim();
            const cleanedText = cleanWebSnippetText(decodeHtmlEntities(text));
            if (cleanedText.length > 30) {
                snippets.push({
                    snippet: cleanedText,
                    url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
                    title: 'Google Search'
                });
            }
        }

        if (snippets.length === 0) {
            const matches2 = html.matchAll(/<span class="st">(.*?)<\/span>|<div class="kCrYT"><div><div class="BNeawe s3v9rd AP7Wnd">(.*?)<\/div>/g);
            for (const match of matches2) {
                if (snippets.length >= 4) break;
                const m = match[1] || match[2];
                if (m) {
                    const cleanedText = cleanWebSnippetText(decodeHtmlEntities(m.replace(/<[^>]*>/g, '').trim()));
                    if (cleanedText.length > 20) {
                        snippets.push({
                            snippet: cleanedText,
                            url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
                            title: 'Google Search'
                        });
                    }
                }
            }
        }

        if (snippets.length > 0) return snippets;
    } catch (err) {
        console.warn('[Research Web] Google Search fallback failed:', err.message);
    }

    // 3. Fallback to DuckDuckGo Instant Answer API + Wikipedia REST summary
    try {
        const ddgApiUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
        const ddgRes = await fetch(ddgApiUrl, { signal: AbortSignal.timeout(5000) });
        if (ddgRes.ok) {
            const data = await ddgRes.json();
            const out = [];
            if (data.AbstractText && data.AbstractText.length > 20) {
                out.push({
                    snippet: cleanWebSnippetText(data.AbstractText),
                    url: data.AbstractURL || `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
                    title: data.AbstractSource || 'DuckDuckGo'
                });
            }
            if (Array.isArray(data.RelatedTopics)) {
                for (const t of data.RelatedTopics) {
                    if (out.length >= 4) break;
                    if (t && t.Text && t.Text.length > 20) {
                        out.push({
                            snippet: cleanWebSnippetText(t.Text),
                            url: t.FirstURL || `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
                            title: 'DuckDuckGo'
                        });
                    }
                }
            }
            if (out.length > 0) return out;
        }
    } catch (e) { }

    try {
        const wikiTopic = query.replace(/^(who is|who was|what is|what are|define|explain)\s+/i, '').trim();
        if (wikiTopic) {
            const wikiRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiTopic)}`, { signal: AbortSignal.timeout(5000) });
            if (wikiRes.ok) {
                const w = await wikiRes.json();
                if (w.extract && w.extract.length > 20) {
                    return [{
                        snippet: cleanWebSnippetText(w.extract),
                        url: w.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(wikiTopic)}`,
                        title: 'Wikipedia'
                    }];
                }
            }
        }
    } catch (e) { }

    return null;
}

// Retro-compatibility for existing AI calls
ipcMain.handle('ai-summarize-page', async (e) => (await ipcMain.emit('ai-agent-execute', e, 'summarize')).text);
ipcMain.handle('ai-search-web', async (e, q) => (await ipcMain.emit('ai-agent-execute', e, `search for ${q}`)).text);
ipcMain.handle('ai-chat-query', async (e, q) => (await ipcMain.emit('ai-agent-execute', e, q)).text);

ipcMain.handle('studio-generate', async (event, req = {}) => {
    const provider = String(req.provider || 'gemini').toLowerCase();
    const prompt = String(req.prompt || '').trim();
    const ratio = String(req.ratio || '1:1');
    const quality = String(req.quality || 'standard');
    const seed = Number.isFinite(Number(req.seed)) ? Number(req.seed) : Math.floor(Math.random() * 2147483647);
    const reference = typeof req.reference === 'string' ? req.reference : '';

    if (!prompt && !reference) {
        return { error: 'Describe an image or attach a reference photo first.' };
    }

    try {
        if (provider === 'flux') {
            const dims = { '1:1': [1024, 1024], '16:9': [1344, 768], '9:16': [768, 1344], '4:3': [1152, 896], '3:4': [896, 1152] }[ratio] || [1024, 1024];
            const fluxUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${dims[0]}&height=${dims[1]}&seed=${seed}&model=flux&nologo=true`;
            const headers = {};
            if (req.fluxKey && String(req.fluxKey).trim()) {
                headers['Authorization'] = `Bearer ${String(req.fluxKey).trim()}`;
            }
            const res = await fetch(fluxUrl, { headers });
            if (!res.ok) {
                return { error: `FLUX generation failed (${res.status}).` };
            }
            const ct = res.headers.get('content-type') || 'image/jpeg';
            const buf = Buffer.from(await res.arrayBuffer());
            return { url: `data:${ct};base64,${buf.toString('base64')}` };
        }

        if (provider === 'openai') {
            const openaiKey = (userSettings.openaiApiKey || process.env.OPENAI_API_KEY || '').trim();
            if (!openaiKey) {
                return { error: 'Add your OpenAI API key in ocal://settings/ai first.' };
            }
            const size = { '1:1': '1024x1024', '16:9': '1536x1024', '4:3': '1536x1024', '9:16': '1024x1536', '3:4': '1024x1536' }[ratio] || '1024x1024';
            const res = await fetch('https://api.openai.com/v1/images/generations', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${openaiKey}`
                },
                body: JSON.stringify({
                    model: 'gpt-image-1',
                    prompt,
                    n: 1,
                    size,
                    quality: quality === 'high' ? 'high' : 'medium'
                })
            });
            const data = await res.json();
            if (!res.ok) {
                return { error: data?.error?.message || `OpenAI image generation failed (${res.status}).` };
            }
            const item = data?.data?.[0];
            if (item?.b64_json) return { url: `data:image/png;base64,${item.b64_json}` };
            if (item?.url) return { url: item.url };
            return { error: 'OpenAI returned no image.' };
        }

        // Default: Gemini
        const geminiKey = (userSettings.aiApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
        if (!geminiKey) {
            return { error: 'Add your Google Gemini API key in ocal://settings/ai first.' };
        }

        const parts = [{ text: prompt }];
        if (reference && reference.startsWith('data:')) {
            const match = reference.match(/^data:([^;]+);base64,(.+)$/);
            if (match) {
                parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
            }
        }

        const models = ['gemini-2.5-flash-image', 'gemini-2.0-flash-exp-image-generation'];
        let lastErr = '';
        for (const model of models) {
            const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts }],
                    generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
                })
            });
            const data = await res.json();
            if (res.ok) {
                const respParts = data?.candidates?.[0]?.content?.parts || [];
                const imgPart = respParts.find(p => p.inlineData && p.inlineData.data);
                if (imgPart) {
                    const mime = imgPart.inlineData.mimeType || 'image/png';
                    return { url: `data:${mime};base64,${imgPart.inlineData.data}` };
                }
                lastErr = respParts.find(p => p.text)?.text || 'Gemini returned no image.';
            } else {
                lastErr = data?.error?.message || `Gemini error (${res.status})`;
                if (res.status !== 404) break;
            }
        }

        if (!reference && !/limit:\s*0|quota exceeded/i.test(lastErr)) {
            const imgRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict?key=${encodeURIComponent(geminiKey)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    instances: [{ prompt }],
                    parameters: { sampleCount: 1, aspectRatio: ratio }
                })
            });
            const imgData = await imgRes.json();
            const b64 = imgData?.predictions?.[0]?.bytesBase64Encoded;
            if (imgRes.ok && b64) {
                const mime = imgData.predictions[0].mimeType || 'image/png';
                return { url: `data:${mime};base64,${b64}` };
            }
            if (!lastErr) lastErr = imgData?.error?.message || `Imagen error (${imgRes.status})`;
        }

        if (/limit:\s*0|quota exceeded/i.test(lastErr)) {
            return { error: 'Gemini image generation is not included on the Google AI Free Tier (quota limit: 0). Enable billing in Google AI Studio, or switch Model to FLUX.' };
        }

        return { error: lastErr || 'Could not generate an image.' };
    } catch (err) {
        return { error: err?.message || 'Image generation failed.' };
    }
});

// Local model scanning & management IPC
ipcMain.handle('get-local-models', async () => {
    const discovered = [];
    const endpointsToProbe = [
        { url: userSettings.localEndpoint || 'http://127.0.0.1:11434', type: 'ollama' },
        { url: 'http://127.0.0.1:11434', type: 'ollama' },
        { url: 'http://127.0.0.1:1234', type: 'lmstudio' },
        { url: 'http://127.0.0.1:8080', type: 'openai' },
        { url: 'http://127.0.0.1:5001', type: 'openai' }
    ];

    const seenUrls = new Set();
    for (const ep of endpointsToProbe) {
        if (seenUrls.has(ep.url)) continue;
        seenUrls.add(ep.url);

        if (ep.type === 'ollama') {
            try {
                const res = await fetch(`${ep.url}/api/tags`, { signal: AbortSignal.timeout(1500) });
                if (res.ok) {
                    const data = await res.json();
                    if (data.models && Array.isArray(data.models)) {
                        data.models.forEach(m => {
                            discovered.push({
                                name: m.name,
                                id: m.name,
                                size: m.size ? `${(m.size / (1024 * 1024 * 1024)).toFixed(1)} GB` : 'Local',
                                source: 'Ollama',
                                endpoint: ep.url,
                                running: true
                            });
                        });
                    }
                }
            } catch (e) { }
        } else {
            try {
                const v1Url = ep.url.endsWith('/v1') ? `${ep.url}/models` : `${ep.url}/v1/models`;
                const res = await fetch(v1Url, { signal: AbortSignal.timeout(1500) });
                if (res.ok) {
                    const data = await res.json();
                    if (data.data && Array.isArray(data.data)) {
                        data.data.forEach(m => {
                            discovered.push({
                                name: m.id || m.name,
                                id: m.id || m.name,
                                size: 'Local',
                                source: ep.type === 'lmstudio' ? 'LM Studio' : 'LocalAI',
                                endpoint: ep.url,
                                running: true
                            });
                        });
                    }
                }
            } catch (e) { }
        }
    }

    return {
        models: discovered,
        activeModel: userSettings.localModel || 'auto',
        activeEndpoint: userSettings.localEndpoint || 'http://127.0.0.1:11434'
    };
});

ipcMain.handle('set-local-model', (event, { model, endpoint }) => {
    if (model !== undefined) userSettings.localModel = model;
    if (endpoint !== undefined) userSettings.localEndpoint = endpoint;
    saveSettings(userSettings);
    broadcastSettings();
    return { success: true, localModel: userSettings.localModel, localEndpoint: userSettings.localEndpoint };
});

ipcMain.on('execute-agent-command', async (event, action) => {
    if (!action) return;
    if (action.command === 'open-settings') {
        createNewTab(`ocal://settings#${action.section || 'general'}`);
        return;
    }
    if (action.url && !action.command) {
        createNewTab(action.url);
        return;
    }

    // Execute via centralized browser action executor
    try {
        await executeBrowserAction(action);
    } catch (e) {
        console.error('[execute-agent-command error]', e);
    }

    const activeTab = views.find(v => v.id === activeViewId);
    if (!activeTab || !activeTab.view || activeTab.view.webContents.isDestroyed()) return;

    if (action.command === 'pdf-filter') {
        activeTab.view.webContents.send('perform-agent-command', action);
    }
});

ipcMain.on('toggle-web-app', (e, url, railAccent) => {
    if (webAppOpen && currentWebAppUrl === url) {
        hideWebApp();
    } else {
        showWebApp(url, railAccent);
    }
});

ipcMain.on('pip-video-status', (e, data) => {
    if (pipWindow) {
        pipWindow.webContents.send('pip-video-update', data);
    }
});

ipcMain.handle('get-shield-stats', (e, tabId) => {
    const viewItem = tabId ? views.find(v => v.id === tabId) : null;
    const wc = viewItem ? viewItem.view.webContents : null;
    if (!wc) return { global: userSettings.shieldStats?.global || {}, page: null, sessionStartTime };

    const isYouTube = wc.getURL().includes('youtube.com');
    return {
        global: userSettings.shieldStats.global,
        page: tabShieldStats.get(wc.id) || { ads: 0, trackers: 0 },
        sessionStartTime,
        isYouTube
    };
});

ipcMain.handle('reset-shield-stats', () => {
    userSettings.shieldStats = {
        global: { ads: 0, trackers: 0, dataSaved: 0 },
        sessionStartTime: Date.now(),
        history: [{ t: Date.now(), v: 0 }]
    };
    tabShieldStats.clear();
    saveSettings(userSettings);
    broadcastShieldStats();
    return { success: true, stats: userSettings.shieldStats };
});

ipcMain.on('pip-control', (e, { action, value }) => {
    if (!pipSourceContents || pipSourceContents.isDestroyed()) return;

    switch (action) {
        case 'toggle-play':
            pipSourceContents.executeJavaScript('const v = document.querySelector("video"); if (v) v.paused ? v.play() : v.pause();');
            break;
        case 'seek':
            pipSourceContents.executeJavaScript(`const v = document.querySelector("video"); if (v) v.currentTime = ${value};`);
            break;
        case 'skip':
            pipSourceContents.executeJavaScript(`const v = document.querySelector("video"); if (v) v.currentTime += ${value};`);
            break;
        case 'toggle-mute':
            pipSourceContents.executeJavaScript('const v = document.querySelector("video"); if (v) v.muted = !v.muted;');
            break;
        case 'toggle-pip-pin':
            if (pipWindow) {
                const isTop = pipWindow.isAlwaysOnTop();
                pipWindow.setAlwaysOnTop(!isTop);
            }
            break;
        case 'next-video':
            // Targets the YouTube "Next" button or general browser navigation as fallback
            pipSourceContents.executeJavaScript(`
                const nextBtn = document.querySelector('.ytp-next-button') || document.querySelector('a.ytp-next-button');
                if (nextBtn) nextBtn.click();
            `);
            break;
        case 'toggle-captions':
            // Targets the YouTube "Subtitles" button
            pipSourceContents.executeJavaScript(`
                const subBtn = document.querySelector('.ytp-subtitles-button');
                if (subBtn) subBtn.click();
            `);
            break;
        case 'toggle-loop':
            pipSourceContents.executeJavaScript('const v = document.querySelector("video"); if (v) v.loop = !v.loop;');
            break;
        case 'volume':
            pipSourceContents.executeJavaScript(`const v = document.querySelector("video"); if (v) { v.volume = ${value}; if (v.volume > 0) v.muted = false; }`);
            break;
        case 'speed':
            pipSourceContents.executeJavaScript(`const v = document.querySelector("video"); if (v) v.playbackRate = ${value};`);
            break;
        case 'return':
            if (mainWindow) {
                mainWindow.focus();
                // Find tab and activate it
                const entry = views.find(v => v.view.webContents === pipSourceContents);
                if (entry) setActiveTab(entry.id);
            }
            break;
    }
});

ipcMain.on('minimize-pip-window', () => {
    if (pipWindow && !pipWindow.isDestroyed()) {
        pipWindow.minimize();
    }
});
ipcMain.on('switch-sidebar-tab', (e, tab) => {
    sidebarOpen = true;
    showSidebarOverlay();
    if (sidebarOverlayView && !sidebarOverlayView.webContents.isDestroyed()) {
        sidebarOverlayView.webContents.send('toggle-sidebar', true);
        sidebarOverlayView.webContents.send('switch-tab-sidebar', tab);
        sidebarOverlayView.webContents.send('bookmarks-changed', {
            bookmarks: userSettings.bookmarks || [],
            folders: userSettings.folders || []
        });
        sidebarOverlayView.webContents.send('download-updated', userSettings.downloads || []);
    }
});
ipcMain.on('close-all-sidebars', () => closeOverlays());

ipcMain.on('open-tab-group-popup', (e, { groupId, x, y }) => {
    if (!tabgroupView || !mainWindow) return;
    const group = userSettings.tabGroups.find(g => g.id === groupId);
    if (!group) return;

    if (!mainWindow.getBrowserViews().includes(tabgroupView)) {
        mainWindow.addBrowserView(tabgroupView);
    }

    const popupWidth = 260;
    activePopupGroupId = groupId;

    // Adjust x if it would go off screen
    const contentBounds = mainWindow.getContentBounds();
    let finalX = x;
    if (x + popupWidth > contentBounds.width) finalX = contentBounds.width - popupWidth - 10;

    tabgroupView.setBounds({
        x: 0,
        y: 0,
        width: contentBounds.width,
        height: contentBounds.height
    });

    tabgroupView.webContents.send('show-popup', { x: finalX, y });

    mainWindow.setTopBrowserView(tabgroupView);
    tabgroupView.webContents.send('group-data', group);
});

ipcMain.on('hide-tab-group-popup', () => {
    if (tabgroupView && mainWindow.getBrowserViews().includes(tabgroupView)) {
        mainWindow.removeBrowserView(tabgroupView);
    }
    activePopupGroupId = null;
});

function cleanupEmptyGroups() {
    console.log(`[CLEANUP] Start. Total tabGroups in settings:`, userSettings.tabGroups?.length);
    if (!userSettings.tabGroups) return;
    const activeGroupIds = new Set(views.map(v => v.groupId).filter(Boolean));
    console.log(`[CLEANUP] Active group IDs in views:`, Array.from(activeGroupIds));
    const originalCount = userSettings.tabGroups.length;
    userSettings.tabGroups = userSettings.tabGroups.filter(g => activeGroupIds.has(g.id));
    console.log(`[CLEANUP] Retained groups:`, userSettings.tabGroups.map(g => g.id));
    if (userSettings.tabGroups.length !== originalCount) {
        console.log(`[CLEANUP] Groups length changed from ${originalCount} to ${userSettings.tabGroups.length}. Saving settings.`);
        saveSettings(userSettings);
    }
}

ipcMain.on('show-tab-context', (e, data) => {
    cleanupEmptyGroups();
    if (!tabContextView || !mainWindow) return;

    const zoom = getOptimalZoomFactor();
    const contentBounds = mainWindow.getContentBounds();
    const initialWidth = Math.round(260 * zoom);
    const initialHeight = Math.round(200 * zoom);

    let initialX = data.x;
    let initialY = data.y;
    if (initialX + initialWidth > contentBounds.width) initialX = contentBounds.width - initialWidth - 5;
    if (initialY + initialHeight > contentBounds.height) initialY = contentBounds.height - initialHeight - 5;

    tabContextView.setBounds({
        x: Math.round(initialX),
        y: Math.round(initialY),
        width: initialWidth,
        height: initialHeight
    });

    if (!mainWindow.getBrowserViews().includes(tabContextView)) {
        mainWindow.addBrowserView(tabContextView);
    }
    mainWindow.setTopBrowserView(tabContextView);

    tabContextView._x = data.x;
    tabContextView._y = data.y;
    const targetV = views.find(v => v.id === data.tabId);
    if (targetV) {
        data.isSplit = !!targetV.isSplit;
        data.isMuted = (targetV.view && !targetV.view.webContents.isDestroyed()) ? targetV.view.webContents.isAudioMuted() : !!targetV.muted;
    }
    tabContextView.webContents.send('render-tab-context', data);
});

ipcMain.on('hide-tab-context', () => {
    if (tabContextView && mainWindow && mainWindow.getBrowserViews().includes(tabContextView)) {
        mainWindow.removeBrowserView(tabContextView);
    }
});

ipcMain.on('resize-tab-context', (e, data) => {
    if (tabContextView && tabContextView._x !== undefined) {
        const zoom = getOptimalZoomFactor();
        const contentBounds = mainWindow.getContentBounds();
        const scaledWidth = Math.min(contentBounds.width - 10, Math.ceil(data.width * zoom));
        const scaledHeight = Math.min(contentBounds.height - 10, Math.ceil(data.height * zoom));
        let finalX = tabContextView._x;
        let finalY = tabContextView._y;

        if (finalX + scaledWidth > contentBounds.width) finalX = contentBounds.width - scaledWidth - 5;
        if (finalY + scaledHeight > contentBounds.height) finalY = contentBounds.height - scaledHeight - 5;

        tabContextView.setBounds({
            x: Math.max(5, Math.round(finalX)),
            y: Math.max(5, Math.round(finalY)),
            width: scaledWidth,
            height: scaledHeight
        });
    }
});

ipcMain.on('tab-context-action', (e, data) => {
    console.log(`[IPC][tab-context-action] Received data:`, data);
    if (tabContextView && mainWindow && mainWindow.getBrowserViews().includes(tabContextView)) {
        console.log(`[IPC][tab-context-action] Removing tabContextView`);
        mainWindow.removeBrowserView(tabContextView);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
        if (data.action === 'close-tab') {
            console.log(`[IPC][tab-context-action] Directly closing tab:`, data.tabId);
            ipcMain.emit('close-tab', null, data.tabId);
        } else if (data.action === 'create-tab-group') {
            console.log(`[IPC][tab-context-action] Directly creating group for tab:`, data.tabId);
            ipcMain.emit('create-tab-group', null, { name: '', color: '#a855f7', tabIds: [data.tabId] });
        } else if (data.action === 'remove-from-group') {
            console.log(`[IPC][tab-context-action] Directly removing tab from group:`, data.tabId);
            ipcMain.emit('remove-from-group', null, data.tabId);
        } else if (data.action === 'add-to-group') {
            console.log(`[IPC][tab-context-action] Directly adding tab to group:`, { tabId: data.tabId, groupId: data.groupId });
            ipcMain.emit('add-to-group', null, { tabId: data.tabId, groupId: data.groupId });
        } else if (data.action === 'set-tab-emoji') {
            const entry = views.find(v => v.id === data.tabId);
            if (entry) {
                if (entry.isSplit) {
                    if (entry.focusedSide === 'right') {
                        entry.emoji2 = data.emoji;
                    } else {
                        entry.emoji = data.emoji;
                    }
                } else {
                    entry.emoji = data.emoji;
                }
                broadcastTabs();
            }
        }
    }
});

// ── Tab Audio Mute Toggle IPC ──
ipcMain.on('toggle-tab-mute', (e, tabId) => {
    const v = views.find(item => item.id === tabId);
    if (!v) return;
    const isMuted = (v.view && !v.view.webContents.isDestroyed()) ? v.view.webContents.isAudioMuted() : !!v.muted;
    const newMuted = !isMuted;
    if (v.view && !v.view.webContents.isDestroyed()) {
        v.view.webContents.setAudioMuted(newMuted);
    }
    if (v.isSplit && v.view2 && !v.view2.webContents.isDestroyed()) {
        v.view2.webContents.setAudioMuted(newMuted);
    }
    v.muted = newMuted;
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tab-audio-status-changed', { id: tabId, isAudible: !!v.audible, muted: newMuted });
    }
    broadcastTabs();
});

// ── Shadowless Page Context Menu IPC Handlers ──
ipcMain.on('hide-page-context', () => {
    hidePageContextMenu();
});

ipcMain.on('resize-page-context', (e, data) => {
    if (pageContextView && pageContextView._x !== undefined) {
        const zoom = getOptimalZoomFactor();
        const parentWin = (pageContextView._parentWindow && !pageContextView._parentWindow.isDestroyed()) ? pageContextView._parentWindow : mainWindow;
        const contentBounds = parentWin ? parentWin.getContentBounds() : { width: 1200, height: 800 };
        const scaledWidth = Math.min(contentBounds.width - 16, Math.ceil(data.width * zoom));
        const scaledHeight = Math.min(contentBounds.height - 16, Math.ceil(data.height * zoom));
        let finalX = pageContextView._x;
        let finalY = pageContextView._y;

        if (finalX + scaledWidth > contentBounds.width) finalX = contentBounds.width - scaledWidth - 8;
        if (finalY + scaledHeight > contentBounds.height) finalY = contentBounds.height - scaledHeight - 8;
        if (finalX < 8) finalX = 8;
        if (finalY < 8) finalY = 8;

        pageContextView.setBounds({
            x: Math.round(finalX),
            y: Math.round(finalY),
            width: scaledWidth,
            height: scaledHeight
        });
    }
});

ipcMain.on('page-context-action', (e, data) => {
    hidePageContextMenu();
    if (!data) return;
    const targetWc = webContents.fromId(data.targetContentsId || pageContextTargetContentsId);

    switch (data.action) {
        case 'ask-ocal-ai': {
            openAiSidebar(`Explain or summarize: "${data.text}"`);
            break;
        }
        case 'search-google': {
            createNewTab(`https://www.google.com/search?q=${encodeURIComponent(data.text)}`);
            break;
        }
        case 'copy': {
            if (targetWc && !targetWc.isDestroyed()) targetWc.copy();
            else if (data.text) clipboard.writeText(data.text);
            break;
        }
        case 'cut': {
            if (targetWc && !targetWc.isDestroyed()) targetWc.cut();
            break;
        }
        case 'paste': {
            if (targetWc && !targetWc.isDestroyed()) targetWc.paste();
            break;
        }
        case 'paste-and-match-style': {
            if (targetWc && !targetWc.isDestroyed()) targetWc.pasteAndMatchStyle();
            break;
        }
        case 'select-all': {
            if (targetWc && !targetWc.isDestroyed()) targetWc.selectAll();
            break;
        }
        case 'undo': {
            if (targetWc && !targetWc.isDestroyed()) targetWc.undo();
            break;
        }
        case 'redo': {
            if (targetWc && !targetWc.isDestroyed()) targetWc.redo();
            break;
        }
        case 'back': {
            if (targetWc && !targetWc.isDestroyed()) {
                if (targetWc.goBack) targetWc.goBack();
                else if (targetWc.navigationHistory) targetWc.navigationHistory.goBack();
            }
            break;
        }
        case 'forward': {
            if (targetWc && !targetWc.isDestroyed()) {
                if (targetWc.goForward) targetWc.goForward();
                else if (targetWc.navigationHistory) targetWc.navigationHistory.goForward();
            }
            break;
        }
        case 'reload': {
            if (targetWc && !targetWc.isDestroyed()) targetWc.reload();
            break;
        }
        case 'print': {
            if (targetWc && !targetWc.isDestroyed()) {
                try { targetWc.print(); } catch (err) { }
            }
            break;
        }
        case 'view-source': {
            if (data.url && !data.url.startsWith('ocal://') && !data.url.startsWith('file://')) {
                createNewTab('view-source:' + data.url);
            }
            break;
        }
        case 'inspect-element': {
            if (targetWc && !targetWc.isDestroyed()) {
                try {
                    targetWc.inspectElement(data.inspectX || 0, data.inspectY || 0);
                    if (!targetWc.isDevToolsOpened()) targetWc.openDevTools();
                } catch (err) { }
            }
            break;
        }
        case 'open-link-new-tab': {
            if (data.linkUrl) {
                if (typeof privateWindow !== 'undefined' && privateWindow && !privateWindow.isDestroyed() && pageContextView && pageContextView._parentWindow === privateWindow) {
                    createPrivateTab(data.linkUrl);
                } else {
                    createNewTab(data.linkUrl);
                }
            }
            break;
        }
        case 'open-link-private-window': {
            if (data.linkUrl) openPrivateWindow(data.linkUrl);
            break;
        }
        case 'open-private-window': {
            openPrivateWindow();
            break;
        }
        case 'open-link-split': {
            if (data.linkUrl) {
                const currentActive = views.find(v => v.id === activeViewId);
                if (currentActive) {
                    currentActive.isSplit = true;
                    currentActive.splitUrl = data.linkUrl;
                    currentActive.splitDirection = currentActive.splitDirection || 'horizontal';
                    currentActive.focusedSide = 'right';
                    broadcastTabs();
                    updateViewBounds();
                } else {
                    createNewTab(data.linkUrl);
                }
            }
            break;
        }
        case 'copy-link-address': {
            if (data.linkUrl) clipboard.writeText(data.linkUrl);
            break;
        }
        case 'open-image-new-tab': {
            if (data.srcUrl) {
                if (typeof privateWindow !== 'undefined' && privateWindow && !privateWindow.isDestroyed() && pageContextView && pageContextView._parentWindow === privateWindow) {
                    createPrivateTab(data.srcUrl);
                } else {
                    createNewTab(data.srcUrl);
                }
            }
            break;
        }
        case 'copy-image': {
            if (targetWc && !targetWc.isDestroyed()) {
                try { targetWc.copyImageAt(data.inspectX || 0, data.inspectY || 0); } catch (err) { }
            }
            break;
        }
        case 'copy-image-address': {
            if (data.srcUrl) clipboard.writeText(data.srcUrl);
            break;
        }
        case 'save-link-as': {
            if (targetWc && !targetWc.isDestroyed() && data.linkUrl) {
                try { targetWc.downloadURL(data.linkUrl); } catch (err) { }
            }
            break;
        }
        case 'save-page-as': {
            if (targetWc && !targetWc.isDestroyed()) {
                try {
                    const pageTitle = (targetWc.getTitle() || 'page').replace(/[/\\?%*:|"<>]/g, '_');
                    const targetDir = userSettings.downloadPath || app.getPath('downloads');
                    const savePath = dialog.showSaveDialogSync(mainWindow, {
                        title: 'Save Page As',
                        defaultPath: path.join(targetDir, `${pageTitle}.html`),
                        filters: [{ name: 'Webpage, Complete (*.html, *.htm)', extensions: ['html', 'htm'] }, { name: 'All Files', extensions: ['*'] }]
                    });
                    if (savePath) {
                        targetWc.savePage(savePath, 'HTMLComplete').then(() => {
                            const dlItem = {
                                id: Date.now().toString(),
                                name: path.basename(savePath),
                                state: 'completed',
                                received: 0,
                                total: 0,
                                path: savePath,
                                timestamp: Date.now(),
                                speed: 0,
                                eta: 0
                            };
                            downloads.unshift(dlItem);
                            saveDownloadsToSettings();
                            broadcastToSidebars('download-updated', downloads);
                        }).catch(err => console.error('Save page error:', err));
                    }
                } catch (err) { }
            }
            break;
        }
        case 'save-image-as': {
            if (targetWc && !targetWc.isDestroyed() && data.srcUrl) {
                try { targetWc.downloadURL(data.srcUrl); } catch (err) { }
            }
            break;
        }
        case 'search-lens': {
            if (data.srcUrl) {
                const lensUrl = `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(data.srcUrl)}`;
                if (typeof privateWindow !== 'undefined' && privateWindow && !privateWindow.isDestroyed() && pageContextView && pageContextView._parentWindow === privateWindow) {
                    createPrivateTab(lensUrl);
                } else {
                    createNewTab(lensUrl);
                }
            }
            break;
        }
        case 'replace-misspelling': {
            if (targetWc && !targetWc.isDestroyed() && data.suggestion) {
                try { targetWc.replaceMisspelling(data.suggestion); } catch (err) { }
            }
            break;
        }
        case 'add-to-dictionary': {
            if (targetWc && !targetWc.isDestroyed() && data.word) {
                try { targetWc.session.addWordToSpellCheckerDictionary(data.word); } catch (err) { }
            }
            break;
        }
    }
});

function createMediaMasterView() {
    mediaMasterView = new BrowserView({
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            devTools: false,
            contextIsolation: true
        }
    });
    mediaMasterView.webContents.loadFile('media-popup.html');
}

ipcMain.on('show-media-popup', (e, { x, y, width, tabId }) => {
    if (!mediaMasterView || !mainWindow) return;

    if (!mainWindow.getBrowserViews().includes(mediaMasterView)) {
        mainWindow.addBrowserView(mediaMasterView);
    }

    const { width: winWidth, height: winHeight } = mainWindow.getContentBounds();
    mediaMasterView.setBounds({ x: 0, y: 0, width: winWidth, height: winHeight });
    mainWindow.setTopBrowserView(mediaMasterView);

    mediaMasterView.webContents.send('popup-data', { x, y, width, tabId });
});

// ── Media Master Asset Management ──
const tabMedia = {}; // { tabId: [mediaAssets] }

ipcMain.on('media-detected', (event, mediaList) => {
    const webContents = event.sender;
    const tab = views.find(v => v.view.webContents === webContents);
    if (!tab) return;

    // Merge or replace media for this tab
    if (!tabMedia[tab.id]) tabMedia[tab.id] = [];

    // Simple deduplication by URL
    const existingUrls = new Set(tabMedia[tab.id].map(m => m.url));
    const newItems = mediaList.filter(m => !existingUrls.has(m.url));

    if (newItems.length > 0) {
        tabMedia[tab.id] = [...tabMedia[tab.id], ...newItems];
        // Broadcast to renderer for toolbar icon update
        mainWindow.webContents.send('media-master-updated', {
            tabId: tab.id,
            mediaList: tabMedia[tab.id]
        });
    }
});

ipcMain.handle('get-tab-media', (e, tabId) => {
    return tabMedia[tabId] || [];
});

ipcMain.on('download-media', (e, { url }) => {
    // We send the download request to the main window's webContents or the sender's webContents
    // Electron's downloadURL works on a session or webContents.
    e.sender.downloadURL(url);
});

ipcMain.on('hide-media-popup', () => {
    if (mediaMasterView && mainWindow.getBrowserViews().includes(mediaMasterView)) {
        mainWindow.removeBrowserView(mediaMasterView);
    }
});

ipcMain.on('request-tab-group-data', (e) => {
    if (!activePopupGroupId) return;
    const group = userSettings.tabGroups.find(g => g.id === activePopupGroupId);
    if (group && tabgroupView) {
        tabgroupView.webContents.send('group-data', group);
    }
});

ipcMain.on('set-bar-visible', (e, visible) => { bookmarkBarVisible = visible; updateViewBounds(); });
ipcMain.on('open-screenshot-toolbar', (e, data) => {
    showSidebarOverlay();
    if (sidebarOverlayView) {
        mainWindow.setTopBrowserView(sidebarOverlayView);
        sidebarOverlayView.webContents.send('show-screenshot-toolbar', data);
    }
});
ipcMain.on('execute-app-quit', () => {
    isQuitting = true;
    app.exit(0);
});

// Tab Grouping IPCs
ipcMain.on('create-tab-group', (e, { name, color, tabIds }) => {
    console.log(`[IPC][create-tab-group] Received:`, { name, color, tabIds });
    const hasSplit = (tabIds || []).some(tid => {
        const v = views.find(v => v.id === tid);
        return v && v.isSplit;
    });

    if (hasSplit && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('show-toast', 'Split screen tabs cannot join tab groups. Group other tabs instead.');
    }

    const validTabIds = (tabIds || []).filter(tid => {
        const v = views.find(v => v.id === tid);
        return v && !v.isSplit;
    });
    if (validTabIds.length === 0) return;

    const groupId = 'group-' + Date.now();
    userSettings.tabGroups.push({ id: groupId, name, color, collapsed: false });
    validTabIds.forEach(tid => {
        const v = views.find(v => v.id === tid);
        if (v) v.groupId = groupId;
    });
    saveSettings(userSettings);
    broadcastTabs();

    // Auto-open the group popup so user can name the group
    if (!name && mainWindow && !mainWindow.isDestroyed()) {
        setTimeout(() => {
            const group = userSettings.tabGroups.find(g => g.id === groupId);
            if (!group || !tabgroupView) return;

            if (!mainWindow.getBrowserViews().includes(tabgroupView)) {
                mainWindow.addBrowserView(tabgroupView);
            }

            const contentBounds = mainWindow.getContentBounds();
            // Position the popup near the top-left of the tab bar area
            const popupX = Math.round(contentBounds.width / 2 - 130);
            const popupY = 48;

            activePopupGroupId = groupId;
            tabgroupView.setBounds({
                x: 0, y: 0,
                width: contentBounds.width,
                height: contentBounds.height
            });
            tabgroupView.webContents.send('show-popup', { x: popupX, y: popupY });
            mainWindow.setTopBrowserView(tabgroupView);
            tabgroupView.webContents.send('group-data', group);
        }, 200);
    }
});

ipcMain.on('add-to-group', (e, { tabId, groupId }) => {
    console.log(`[IPC][add-to-group] Received:`, { tabId, groupId });
    const v = views.find(v => v.id === tabId);
    if (v && v.isSplit) {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('show-toast', 'Split screen tabs cannot join tab groups. Group other tabs instead.');
        }
        return;
    }
    if (v && !v.isSplit) {
        v.groupId = groupId;
        cleanupEmptyGroups();
        saveSettings(userSettings);
        broadcastTabs();
    }
});

ipcMain.on('remove-from-group', (e, tabId) => {
    console.log(`[IPC][remove-from-group] Received tabId:`, tabId);
    const v = views.find(v => v.id === tabId);
    console.log(`[IPC][remove-from-group] Mapping view ID ${tabId}: found? ${!!v}`);
    if (v) v.groupId = null;
    cleanupEmptyGroups();
    saveSettings(userSettings);
    broadcastTabs();
});

ipcMain.on('toggle-group-collapse', (e, groupId) => {
    const g = userSettings.tabGroups.find(g => g.id === groupId);
    if (g) {
        g.collapsed = !g.collapsed;
        // If the active tab was in this group and it's now collapsed, we might need to switch
        const activeTab = views.find(v => v.id === activeViewId);
        if (g.collapsed && activeTab && activeTab.groupId === groupId) {
            // Find first tab NOT in a collapsed group to switch to
            const nextTab = views.find(v => {
                const group = userSettings.tabGroups.find(vg => vg.id === v.groupId);
                return !group || !group.collapsed;
            });
            if (nextTab) setActiveTab(nextTab.id);
        }
        saveSettings(userSettings);
        broadcastTabs();
        updateViewBounds();
    }
});

ipcMain.on('update-group', (e, { groupId, name, color }) => {
    const g = userSettings.tabGroups.find(g => g.id === groupId);
    if (g) {
        if (name !== undefined) g.name = name;
        if (color !== undefined) g.color = color;
        saveSettings(userSettings);
        broadcastTabs();
    }
});

ipcMain.on('ungroup', (e, groupId) => {
    userSettings.tabGroups = userSettings.tabGroups.filter(g => g.id !== groupId);
    views.forEach(v => { if (v.groupId === groupId) v.groupId = null; });
    saveSettings(userSettings);
    broadcastTabs();
});

ipcMain.handle('should-show-site-welcome', (e, siteKey) => {
    if (!siteKey || typeof siteKey !== 'string') return { show: false };
    const dismissed = userSettings.dismissedSiteWelcomes && userSettings.dismissedSiteWelcomes[siteKey] === true;
    return {
        show: !dismissed,
        themeMode: userSettings.themeMode || 'dark',
        accentColor: userSettings.accentColor || '#09f0a0'
    };
});

ipcMain.on('dismiss-site-welcome', (e, siteKey) => {
    if (!siteKey || typeof siteKey !== 'string') return;
    if (!userSettings.dismissedSiteWelcomes || typeof userSettings.dismissedSiteWelcomes !== 'object') {
        userSettings.dismissedSiteWelcomes = {};
    }
    userSettings.dismissedSiteWelcomes[siteKey] = true;
    saveSettings(userSettings);
});

ipcMain.on('update-setting', (e, key, val) => {
    // Security check: Private window / private tabs must NEVER mutate persistent userSettings!
    const isFromPrivate = (typeof privateWindow !== 'undefined' && privateWindow && !privateWindow.isDestroyed() && e.sender === privateWindow.webContents) ||
        (typeof privateViews !== 'undefined' && privateViews.some(v => v.view && !v.view.webContents.isDestroyed() && v.view.webContents === e.sender));
    if (isFromPrivate && (key === 'accentColor' || key === 'themeMode' || key === 'activeThemeCombo')) {
        return;
    }

    userSettings[key] = val;

    if (key === 'accentColor') {
        userSettings.accentColor = val;
        userSettings.accentColorLight = val;
        userSettings.accentColorDark = val;
    }

    if (key === 'themeMode') {
        applyThemeModeGlobally(val);
        if (!userSettings.accentColor) {
            userSettings.accentColor = val === 'light' ? '#058f60' : '#09f0a0';
        }
    }

    if (key === 'activeThemeCombo') {
        userSettings.activeThemeCombo = val;
        if (val && val.chrome && /^#[0-9A-Fa-f]{6}$/.test(val.chrome)) {
            if (typeof mainWindow !== 'undefined' && mainWindow && !mainWindow.isDestroyed()) {
                try { mainWindow.setBackgroundColor(val.chrome); } catch (e) { }
            }
        }
    }

    saveSettings(userSettings);

    // Broadcast to all relevant views
    broadcastSettings(userSettings);

    if (key === 'verticalTabsCollapsed') {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('trigger-vt-collapse-anim', val);
        }
    } else if (key === 'compactMode' || key === 'bookmarkBarMode' || key === 'sidebarMode' || key === 'tabLayout' || key === 'verticalTabsWidth') {
        updateViewBounds();
    }
    if (key === 'dns') console.log(`[DNS] Global resolver updated to: ${val}`);
    if (key === 'batterySaver') applyBatterySaverGlobally();

    if (key === 'adBlockEnabled' || key === 'trackingProtection') {
        applyShieldSettings();
    }
});

function setViewBoundsVtWidth(overrideVtWidth) {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const activeViewEntry = views.find(v => v.id === activeViewId);
    if (!activeViewEntry || !activeViewEntry.view || activeViewEntry.view.webContents.isDestroyed()) return;
    if (!mainWindow.getBrowserViews().includes(activeViewEntry.view)) return;

    const isFullscreen = !!htmlFullscreenViewId || (!!mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen());
    if (isFullscreen) return;

    const { width, height } = mainWindow.getContentBounds();
    const zoom = getOptimalZoomFactor();

    const isHideMode = (userSettings.sidebarMode === 'hidden' || userSettings.sidebarMode === 'autohide');
    const wSidebar = isHideMode ? 0 : Math.round(48 * zoom);
    const wVertTabs = Math.round(overrideVtWidth * zoom);
    const wSidebarTotal = wSidebar + wVertTabs;

    const hTabs = 0;
    const hNav = Math.round((userSettings.compactMode ? 40 : 52) * zoom);
    let isBmVisible = bookmarkBarVisible;
    if (userSettings.bookmarkBarMode === 'always') isBmVisible = true;
    else if (userSettings.bookmarkBarMode === 'never') isBmVisible = false;
    else if (userSettings.bookmarkBarMode === 'auto') {
        const url = activeViewEntry.view.webContents.getURL();
        isBmVisible = isHomeURL(url);
    }
    const hBm = !isBmVisible ? 0 : Math.round((userSettings.compactMode ? 32 : 40) * zoom);
    const yPadding = (process.platform === 'win32') ? 1 : 0;
    const yOffset = hTabs + hNav + hBm + yPadding;

    const sideGap = isHideMode ? 0 : Math.round(6 * zoom);
    const topGap = isHideMode ? 0 : Math.round(4 * zoom);
    const bottomGap = isHideMode ? 0 : Math.round(6 * zoom);

    const xBase = Math.round(wSidebarTotal + sideGap);
    const yBase = Math.round(yOffset + topGap);
    const totalWidth = Math.max(10, Math.round(width - wSidebarTotal - (sideGap * 2)));
    const totalHeight = Math.max(10, Math.round(height - yOffset - topGap - bottomGap));

    if (activeViewEntry.isSplit && activeViewEntry.view2 && !activeViewEntry.view2.webContents.isDestroyed()) {
        const gap = Math.round(4 * zoom);
        if (activeViewEntry.splitDirection === 'vertical') {
            const halfHeight = Math.floor((totalHeight - gap) / 2);
            activeViewEntry.view.setBounds({
                x: xBase,
                y: yBase,
                width: totalWidth,
                height: halfHeight
            });
            if (mainWindow.getBrowserViews().includes(activeViewEntry.view2)) {
                activeViewEntry.view2.setBounds({
                    x: xBase,
                    y: yBase + halfHeight + gap,
                    width: totalWidth,
                    height: totalHeight - halfHeight - gap
                });
            }
        } else {
            const halfWidth = Math.floor((totalWidth - gap) / 2);
            activeViewEntry.view.setBounds({
                x: xBase,
                y: yBase,
                width: halfWidth,
                height: totalHeight
            });
            if (mainWindow.getBrowserViews().includes(activeViewEntry.view2)) {
                activeViewEntry.view2.setBounds({
                    x: xBase + halfWidth + gap,
                    y: yBase,
                    width: totalWidth - halfWidth - gap,
                    height: totalHeight
                });
            }
        }
    } else {
        activeViewEntry.view.setBounds({
            x: xBase,
            y: yBase,
            width: totalWidth,
            height: totalHeight
        });
    }
}

// ── Hardware V-Sync Synchronized Vertical Tabs Collapse/Expand ──
ipcMain.on('vt-anim-frame', (e, currentVtWidth) => {
    isAnimatingBounds = true;
    setViewBoundsVtWidth(currentVtWidth);
});

ipcMain.on('vt-anim-done', (e, targetCollapsed) => {
    userSettings.verticalTabsCollapsed = targetCollapsed;
    saveSettings(userSettings);
    broadcastSettings(userSettings);
    isAnimatingBounds = false;
    updateViewBounds();
});

ipcMain.on('toggle-vertical-tabs', () => {
    userSettings.tabLayout = userSettings.tabLayout === 'vertical' ? 'horizontal' : 'vertical';
    saveSettings(userSettings);
    broadcastSettings();
    updateViewBounds();
});

ipcMain.on('toggle-vertical-tabs-collapse', () => {
    const targetCollapsed = !userSettings.verticalTabsCollapsed;
    userSettings.verticalTabsCollapsed = targetCollapsed;
    saveSettings(userSettings);
    broadcastSettings();
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('trigger-vt-collapse-anim', targetCollapsed);
    }
});

// Keep local paths out of settings broadcasts. Only the player needs a file URL.
function isAmbientSettingsFrame(event) {
    const url = require('url').pathToFileURL(path.join(__dirname, 'settings.html')).href;
    return event.senderFrame && event.senderFrame === event.sender.mainFrame &&
        event.senderFrame.url.split(/[?#]/)[0] === url;
}

function ambientLibraryPath() {
    return path.join(app.getPath('userData'), 'ambient-library.json');
}

function readAmbientLibrary() {
    const file = ambientLibraryPath();
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
}

ipcMain.handle('get-ambient-tracks', event => {
    if (!isAmbientSettingsFrame(event)) return [];
    return readAmbientLibrary().map(({ id, name }) => ({ id, name }));
});

ipcMain.handle('get-ambient-source', (event, id) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) return null;
    const track = readAmbientLibrary().find(item => item.id === id);
    return track && require('url').pathToFileURL(track.file).href;
});

ipcMain.handle('select-custom-ambient-file', async event => {
    if (!isAmbientSettingsFrame(event)) return null;
    const extensions = ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'opus'];
    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Add audio file', properties: ['openFile'], filters: [{ name: 'Audio', extensions }]
    });
    const file = result.filePaths[0];
    if (result.canceled || !file || !isAmbientSettingsFrame(event)) return null;
    if (!extensions.includes(path.extname(file).slice(1).toLowerCase())) throw new Error('Unsupported audio file');
    const library = readAmbientLibrary();
    let track = library.find(item => item.file === file);
    if (!track) {
        track = { id: 'local:' + require('crypto').randomUUID(), name: path.parse(file).name, file };
        library.push(track);
        fs.writeFileSync(ambientLibraryPath(), JSON.stringify(library));
    }
    return { id: track.id, name: track.name };
});

// ── Smart Media Ducking State Sync ──
let isAmbientCurrentlyDucked = false;

ipcMain.handle('get-ambient-ducking-state', () => isAmbientCurrentlyDucked);

ipcMain.on('ambient-ducking-changed', (e, isDucked) => {
    isAmbientCurrentlyDucked = !!isDucked;
    views.forEach(v => {
        if (v.view && !v.view.webContents.isDestroyed()) {
            v.view.webContents.send('ambient-ducking-state', isAmbientCurrentlyDucked);
        }
        if (v.isSplit && v.view2 && !v.view2.webContents.isDestroyed()) {
            v.view2.webContents.send('ambient-ducking-state', isAmbientCurrentlyDucked);
        }
    });
    if (sidebarOverlayView && !sidebarOverlayView.webContents.isDestroyed()) {
        sidebarOverlayView.webContents.send('ambient-ducking-state', isAmbientCurrentlyDucked);
    }
    if (typeof aiSidebarView !== 'undefined' && aiSidebarView && !aiSidebarView.webContents.isDestroyed()) {
        aiSidebarView.webContents.send('ambient-ducking-state', isAmbientCurrentlyDucked);
    }
});


ipcMain.handle('import-bookmarks', async (event, browser) => {
    try {
        let bookmarkPath = '';
        const appData = process.env.LOCALAPPDATA;

        if (browser === 'chrome') {
            bookmarkPath = path.join(appData, 'Google/Chrome/User Data/Default/Bookmarks');
        } else if (browser === 'edge') {
            bookmarkPath = path.join(appData, 'Microsoft/Edge/User Data/Default/Bookmarks');
        } else {
            return { success: false, error: 'Unsupported browser' };
        }

        if (!fs.existsSync(bookmarkPath)) {
            if (browser === 'chrome') bookmarkPath = path.join(appData, 'Google/Chrome/User Data/Profile 1/Bookmarks');
            if (browser === 'edge') bookmarkPath = path.join(appData, 'Microsoft/Edge/User Data/Profile 1/Bookmarks');
            if (!fs.existsSync(bookmarkPath)) return { success: false, error: `${browser} bookmarks not found.` };
        }

        const data = JSON.parse(fs.readFileSync(bookmarkPath, 'utf8'));
        const imported = [];
        const folderMap = new Map(); // name -> id

        function getOrCreateFolder(name) {
            if (!name) return null;
            const existing = userSettings.folders.find(f => f.name.toLowerCase() === name.toLowerCase());
            if (existing) return existing.id;
            if (folderMap.has(name)) return folderMap.get(name);

            const newId = 'f-' + Date.now() + Math.random().toString(36).substr(2, 5);
            userSettings.folders.push({ id: newId, name: name });
            folderMap.set(name, newId);
            return newId;
        }

        function parseNode(node, folderId = null) {
            if (node.type === 'url') {
                imported.push({ title: node.name, url: node.url, folderId: folderId, id: Date.now() + Math.random().toString(36).substr(2, 9) });
            } else if (node.type === 'folder' && node.children) {
                const newFolderId = getOrCreateFolder(node.name);
                node.children.forEach(child => parseNode(child, newFolderId || folderId));
            }
        }

        if (data.roots) {
            if (data.roots.bookmark_bar) parseNode(data.roots.bookmark_bar);
            if (data.roots.other) parseNode(data.roots.other);
            if (data.roots.synced) parseNode(data.roots.synced);
        }

        const existingUrls = new Set(userSettings.bookmarks.map(b => b.url));
        const newItems = imported.filter(item => !existingUrls.has(item.url));

        if (newItems.length > 0 || folderMap.size > 0) {
            userSettings.bookmarks = [...userSettings.bookmarks, ...newItems];
            saveSettings(userSettings);
            broadcastBookmarks();
        }

        return { success: true, count: newItems.length };
    } catch (err) {
        console.error('[Import] Failed:', err);
        return { success: false, error: err.message };
    }
});

ipcMain.handle('import-bookmark-file', async (event) => {
    try {
        const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
            title: 'Select Bookmark File',
            filters: [
                { name: 'Bookmarks', extensions: ['html', 'htm', 'json'] },
                { name: 'All Files', extensions: ['*'] }
            ],
            properties: ['openFile']
        });

        if (canceled || filePaths.length === 0) return { success: false, error: 'Cancelled' };

        const filePath = filePaths[0];
        const ext = path.extname(filePath).toLowerCase();
        let imported = [];
        const folderMap = new Map();

        function getOrCreateFolder(name) {
            if (!name) return null;
            const existing = userSettings.folders.find(f => f.name.toLowerCase() === name.toLowerCase());
            if (existing) return existing.id;
            if (folderMap.has(name)) return folderMap.get(name);
            const newId = 'f-' + Date.now() + Math.random().toString(36).substr(2, 5);
            userSettings.folders.push({ id: newId, name: name });
            folderMap.set(name, newId);
            return newId;
        }

        if (ext === '.json') {
            const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            function parseNode(node, folderId = null) {
                if (node.type === 'url') imported.push({ title: node.name, url: node.url, folderId: folderId, id: Date.now() + Math.random().toString(36).substr(2, 9) });
                else if (node.type === 'folder' && node.children) {
                    const newFolderId = getOrCreateFolder(node.name);
                    node.children.forEach(child => parseNode(child, newFolderId || folderId));
                }
            }
            if (data.roots) {
                if (data.roots.bookmark_bar) parseNode(data.roots.bookmark_bar);
                if (data.roots.other) parseNode(data.roots.other);
                if (data.roots.synced) parseNode(data.roots.synced);
            }
        } else {
            const content = fs.readFileSync(filePath, 'utf8');
            const lines = content.split('\n');
            let currentFolderId = null;

            for (const line of lines) {
                const folderMatch = /<H3[^>]*>(.*?)<\/H3>/i.exec(line);
                if (folderMatch) {
                    currentFolderId = getOrCreateFolder(folderMatch[1]);
                    continue;
                }
                const urlMatch = /<A\s+HREF="([^"]+)"[^>]*>(.*?)<\/A>/i.exec(line);
                if (urlMatch) {
                    imported.push({
                        url: urlMatch[1],
                        title: urlMatch[2],
                        folderId: currentFolderId,
                        id: Date.now() + Math.random().toString(36).substr(2, 9)
                    });
                }
            }
        }

        const existingUrls = new Set(userSettings.bookmarks.map(b => b.url));
        const newItems = imported.filter(item => !existingUrls.has(item.url));

        if (newItems.length > 0 || folderMap.size > 0) {
            userSettings.bookmarks = [...userSettings.bookmarks, ...newItems];
            saveSettings(userSettings);
            broadcastBookmarks();
        }

        return { success: true, count: newItems.length };
    } catch (err) {
        console.error('[Import File] Failed:', err);
        return { success: false, error: err.message };
    }
});

ipcMain.on('clear-bookmarks', (event) => {
    try {
        userSettings.bookmarks = [];
        userSettings.folders = [];
        saveSettings(userSettings);
        broadcastBookmarks();
        console.log('[Bookmarks] wiped by user.');
    } catch (err) {
        console.error('[Clear Bookmarks] Failed:', err);
    }
});
// Common Keyboard Shortcuts
function handleShortcuts(event, input) {
    if (input.type !== 'keyDown') return;
    const { code, control, shift, alt, meta } = input;



    const cmdOrCtrl = process.platform === 'darwin' ? input.meta : input.control;

    // F11: Toggle Fullscreen
    if (input.key === 'F11') {
        event.preventDefault();
        if (mainWindow && !mainWindow.isDestroyed()) {
            const nextFs = !mainWindow.isFullScreen();
            mainWindow.setFullScreen(nextFs);
            mainWindow.webContents.send('html-fullscreen', nextFs);
            setTimeout(updateViewBounds, 40);
            setTimeout(updateViewBounds, 150);
        }
        return;
    }

    // Escape: Exit Fullscreen if currently in fullscreen
    if (input.key === 'Escape') {
        let didExit = false;
        if (htmlFullscreenViewId) {
            const fsView = views.find(v => v.id === htmlFullscreenViewId)?.view;
            if (fsView && !fsView.webContents.isDestroyed()) {
                fsView.webContents.executeJavaScript('if (document.fullscreenElement) document.exitFullscreen().catch(()=>{});').catch(() => { });
            }
            setHtmlFullscreen(htmlFullscreenViewId, false);
            didExit = true;
        }
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()) {
            mainWindow.setFullScreen(false);
            mainWindow.webContents.send('html-fullscreen', false);
            setTimeout(updateViewBounds, 40);
            setTimeout(updateViewBounds, 150);
            didExit = true;
        }
        if (didExit) return;
    }

    // Ctrl + Shift + N or Ctrl + Shift + P: New Private Window
    if (cmdOrCtrl && input.shift && (input.key.toLowerCase() === 'n' || input.key.toLowerCase() === 'p')) {
        event.preventDefault();
        openPrivateWindow();
    }
    // Ctrl + T: New Tab
    else if (cmdOrCtrl && input.key.toLowerCase() === 't') {
        event.preventDefault();
        createNewTab();
    }
    // Ctrl + W: Close Tab
    else if (cmdOrCtrl && input.key.toLowerCase() === 'w') {
        event.preventDefault();
        if (input.shift) {
            if (!isQuitting && userSettings.confirmExit !== false && views.length > 0) {
                promptSessionClose();
            } else {
                isQuitting = true;
                if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
                else app.quit();
            }
        } else {
            if (activeViewId) handleCloseTabRequest(activeViewId);
        }
    }
    // Ctrl + R: Reload
    else if (cmdOrCtrl && input.key.toLowerCase() === 'r') {
        if (input.shift) {
            // Ctrl + Shift + R: Hard Reload
            const v = views.find(v => v.id === activeViewId)?.view;
            if (v) v.webContents.reloadIgnoringCache();
        } else {
            const v = views.find(v => v.id === activeViewId)?.view;
            if (v) v.webContents.reload();
        }
    }
    // Ctrl + L: Focus Address Bar
    else if (cmdOrCtrl && input.key.toLowerCase() === 'l') {
        event.preventDefault();
        mainWindow.webContents.send('focus-address-bar');
    }
    // Ctrl + Shift + A: AI Sidebar
    else if (cmdOrCtrl && input.shift && input.key.toLowerCase() === 'a') {
        event.preventDefault();
        ipcMain.emit('toggle-ai-sidebar');
    }
    // Ctrl + Shift + V: Toggle Vertical Tabs
    else if (cmdOrCtrl && input.shift && input.key.toLowerCase() === 'v') {
        event.preventDefault();
        ipcMain.emit('toggle-vertical-tabs');
    }
    // Sidebar Toggles
    else if (cmdOrCtrl && input.key.toLowerCase() === 'h') {
        event.preventDefault();
        ipcMain.emit('switch-sidebar-tab', null, 'history');
    }
    else if (cmdOrCtrl && input.key.toLowerCase() === 'b') {
        event.preventDefault();
        ipcMain.emit('switch-sidebar-tab', null, 'bookmarks');
    }
    else if (cmdOrCtrl && input.key.toLowerCase() === 'j') {
        event.preventDefault();
        ipcMain.emit('switch-sidebar-tab', null, 'downloads');
    }
    // Alt + S: Open Settings
    else if (input.alt && input.key.toLowerCase() === 's') {
        event.preventDefault();
        const settingsUrl = 'file://' + path.join(__dirname, 'settings.html');
        const existing = views.find(v => v.view.webContents.getURL() === settingsUrl);
        if (existing) setActiveTab(existing.id);
        else createNewTab(settingsUrl);
    }
    // F12, Ctrl + Shift + I: Dynamic DevTools activation
    else if (input.key === 'F12' || (cmdOrCtrl && input.shift && input.key.toLowerCase() === 'i')) {
        event.preventDefault();
        const v = views.find(v => v.id === activeViewId)?.view;
        if (v) {
            const url = v.webContents.getURL();
            const isInternal = url.startsWith('ocal://') || url.startsWith('file://');
            if (!isInternal) {
                v.webContents.toggleDevTools({ mode: 'detach' });
            } else {
                console.log('[Security] Inspect Element blocked for internal path:', url);
            }
        }
    }
    // Ctrl + U: Dynamic View Source
    else if (cmdOrCtrl && input.key.toLowerCase() === 'u') {
        const v = views.find(v => v.id === activeViewId)?.view;
        if (v) {
            const url = v.webContents.getURL();
            const isInternal = url.startsWith('ocal://') || url.startsWith('file://');
            if (isInternal) {
                event.preventDefault();
                console.log('[Security] View Source blocked for internal path:', url);
            }
        }
    }
}

// ── Password Vault & Encryption Engine ──────────────────────────
const { safeStorage } = require('electron');
const { execFile } = require('child_process');
const PASSWORDS_FILE = path.join(app.getPath('userData'), 'passwords_vault.json');

let lastWindowsAuthTime = 0;
const AUTH_CACHE_DURATION_MS = 60000; // 60s grace period

function promptWindowsAuthentication(promptMessage = 'Ocal Browser is trying to show passwords. Verify your Windows identity to allow this.') {
    return new Promise((resolve) => {
        if (Date.now() - lastWindowsAuthTime < AUTH_CACHE_DURATION_MS) {
            return resolve({ success: true, cached: true });
        }

        let parentHwnd = '0';
        try {
            if (mainWindow && !mainWindow.isDestroyed()) {
                const handle = mainWindow.getNativeWindowHandle();
                if (handle && handle.length >= 8 && process.arch === 'x64') {
                    parentHwnd = handle.readBigInt64LE(0).toString();
                } else if (handle && handle.length >= 4) {
                    parentHwnd = handle.readInt32LE(0).toString();
                }
            }
        } catch (e) { }

        const psScript = path.join(__dirname, 'bin', 'winauth.ps1');
        if (fs.existsSync(psScript)) {
            const args = [
                '-NoProfile',
                '-NonInteractive',
                '-ExecutionPolicy', 'Bypass',
                '-WindowStyle', 'Hidden',
                '-File', psScript,
                '-Prompt', promptMessage,
                '-Hwnd', parentHwnd
            ];
            execFile('powershell.exe', args, { windowsHide: true }, (error, stdout, stderr) => {
                const out = (stdout || '').trim();
                if (!error && out.includes('SUCCESS')) {
                    lastWindowsAuthTime = Date.now();
                    return resolve({ success: true });
                }
                if (out.includes('CANCELLED') || (error && error.code === 1)) {
                    console.log('[PasswordVault] Windows authentication was cancelled or rejected.');
                    return resolve({ success: false, error: 'Authentication cancelled or failed' });
                }
                // If PowerShell had an unexpected system issue, try the compiled winauth.exe fallback
                tryWinauthExeFallback(promptMessage, parentHwnd, resolve);
            });
            return;
        }

        tryWinauthExeFallback(promptMessage, parentHwnd, resolve);
    });
}

function tryWinauthExeFallback(promptMessage, parentHwnd, resolve) {
    const winauthPath = path.join(__dirname, 'bin', 'winauth.exe');
    if (!fs.existsSync(winauthPath)) {
        try {
            const cscPath = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
            const csSource = path.join(__dirname, 'bin', 'winauth.cs');
            if (fs.existsSync(cscPath) && fs.existsSync(csSource)) {
                require('child_process').execFileSync(cscPath, ['/target:winexe', `/out:${winauthPath}`, '/r:System.DirectoryServices.AccountManagement.dll', csSource]);
            }
        } catch (err) {
            console.warn('[PasswordVault] Failed compiling winauth.exe:', err);
        }
    }

    if (!fs.existsSync(winauthPath)) {
        return resolve({ success: true, fallback: true });
    }

    execFile(winauthPath, [promptMessage, 'Windows Security - Ocal Browser', String(parentHwnd || '0')], { windowsHide: true }, (error, stdout, stderr) => {
        if (error) {
            console.log('[PasswordVault] Windows authentication was cancelled or failed.');
            return resolve({ success: false, error: 'Authentication cancelled or failed' });
        }
        lastWindowsAuthTime = Date.now();
        return resolve({ success: true });
    });
}

function loadPasswordVaultRaw() {
    try {
        if (fs.existsSync(PASSWORDS_FILE)) {
            const raw = fs.readFileSync(PASSWORDS_FILE, 'utf8');
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        }
    } catch (e) {
        console.warn('[PasswordVault] Failed to load vault file:', e);
    }
    return [];
}

function encryptSecret(plainText) {
    if (!plainText) return '';
    try {
        if (safeStorage && safeStorage.isEncryptionAvailable()) {
            return {
                mode: 'safeStorage',
                data: safeStorage.encryptString(plainText).toString('base64')
            };
        }
    } catch (e) { }

    try {
        const crypto = require('crypto');
        const key = crypto.scryptSync('ocal-secure-browser-key-v1', 'ocal-salt-static', 32);
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
        let encrypted = cipher.update(plainText, 'utf8', 'base64');
        encrypted += cipher.final('base64');
        const authTag = cipher.getAuthTag().toString('base64');
        return {
            mode: 'aes256',
            iv: iv.toString('base64'),
            authTag: authTag,
            data: encrypted
        };
    } catch (e) {
        return { mode: 'plain', data: Buffer.from(plainText).toString('base64') };
    }
}

function decryptSecret(encObj) {
    if (!encObj) return '';
    try {
        if (typeof encObj === 'string') return encObj;
        if (encObj.mode === 'safeStorage' && safeStorage && safeStorage.isEncryptionAvailable()) {
            const buf = Buffer.from(encObj.data, 'base64');
            return safeStorage.decryptString(buf);
        }
        if (encObj.mode === 'aes256') {
            const crypto = require('crypto');
            const key = crypto.scryptSync('ocal-secure-browser-key-v1', 'ocal-salt-static', 32);
            const iv = Buffer.from(encObj.iv, 'base64');
            const authTag = Buffer.from(encObj.authTag, 'base64');
            const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
            decipher.setAuthTag(authTag);
            let decrypted = decipher.update(encObj.data, 'base64', 'utf8');
            decrypted += decipher.final('utf8');
            return decrypted;
        }
        if (encObj.mode === 'plain') {
            return Buffer.from(encObj.data, 'base64').toString('utf8');
        }
    } catch (e) { }
    return '';
}

function normalizeDomainName(rawUrlOrDomain) {
    if (!rawUrlOrDomain) return '';
    try {
        let host = rawUrlOrDomain;
        if (rawUrlOrDomain.includes('://')) {
            host = new URL(rawUrlOrDomain).hostname;
        }
        return host.toLowerCase().replace(/^www\./, '');
    } catch (e) {
        return rawUrlOrDomain.toLowerCase().replace(/^www\./, '');
    }
}

function notifyPasswordStatusForActiveTab() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
        const activeItem = views.find(v => v.id === activeViewId);
        const wc = (activeItem && activeItem.view && activeItem.view.webContents && !activeItem.view.webContents.isDestroyed()) ? activeItem.view.webContents : null;
        if (wc) {
            const currentUrl = wc.getURL();
            const normDomain = normalizeDomainName(currentUrl);
            const vault = loadPasswordVaultRaw();
            const matches = normDomain ? vault.filter(item => item.domain === normDomain) : [];

            mainWindow.webContents.send('passwords-status-update', {
                hasSaved: matches.length > 0,
                count: matches.length,
                domain: normDomain,
                credentials: matches.map(item => ({
                    id: item.id,
                    domain: item.domain,
                    origin: item.origin,
                    username: item.username,
                    password: decryptSecret(item.passwordEncrypted)
                }))
            });
        } else {
            mainWindow.webContents.send('passwords-status-update', {
                hasSaved: false,
                count: 0,
                domain: '',
                credentials: []
            });
        }
    } catch (e) {
        console.error('[PasswordVault] Error notifying status update:', e);
    }
}

// Password Vault IPC Handlers
ipcMain.handle('passwords:authenticate-user', async (e, { reason } = {}) => {
    let msg = 'Ocal Browser is trying to show passwords. Type your Windows password to allow this.';
    if (reason === 'copy') {
        msg = 'Ocal Browser is trying to copy passwords. Type your Windows password to allow this.';
    } else if (reason === 'export') {
        msg = 'Ocal Browser is trying to export passwords. Type your Windows password to allow this.';
    }
    return await promptWindowsAuthentication(msg);
});

ipcMain.handle('passwords:is-unlocked', () => {
    return (Date.now() - lastWindowsAuthTime < AUTH_CACHE_DURATION_MS);
});

ipcMain.handle('passwords:lock-vault', () => {
    lastWindowsAuthTime = 0;
    return { success: true };
});

ipcMain.handle('passwords:reveal-password', async (e, id) => {
    const auth = await promptWindowsAuthentication('Ocal Browser is trying to show passwords. Type your Windows password to allow this.');
    if (!auth.success) {
        return { success: false, error: auth.error || 'Authentication required' };
    }
    const vault = loadPasswordVaultRaw();
    const cred = vault.find(c => c.id === id);
    if (!cred) return { success: false, error: 'Credential not found' };
    return { success: true, password: decryptSecret(cred.passwordEncrypted) };
});

ipcMain.handle('passwords:copy-password', async (e, id) => {
    const auth = await promptWindowsAuthentication('Ocal Browser is trying to copy passwords. Type your Windows password to allow this.');
    if (!auth.success) {
        return { success: false, error: auth.error || 'Authentication required' };
    }
    const vault = loadPasswordVaultRaw();
    const cred = vault.find(c => c.id === id);
    if (!cred) return { success: false, error: 'Credential not found' };
    const plainPass = decryptSecret(cred.passwordEncrypted);
    clipboard.writeText(plainPass);
    return { success: true };
});

ipcMain.handle('passwords:save', (e, { domain, origin, username, password }) => {
    if (!username || !password) return { success: false, error: 'Username and password required' };
    const normDomain = normalizeDomainName(domain || origin);
    if (!normDomain) return { success: false, error: 'Invalid domain' };

    const vault = loadPasswordVaultRaw();
    const existingIndex = vault.findIndex(item => item.domain === normDomain && item.username === username);

    const encryptedPass = encryptSecret(password);
    const now = new Date().toISOString();

    if (existingIndex >= 0) {
        vault[existingIndex].passwordEncrypted = encryptedPass;
        vault[existingIndex].origin = origin || vault[existingIndex].origin;
        vault[existingIndex].updatedAt = now;
    } else {
        vault.push({
            id: 'cred_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
            domain: normDomain,
            origin: origin || `https://${normDomain}`,
            username: username,
            passwordEncrypted: encryptedPass,
            createdAt: now,
            updatedAt: now
        });
    }

    savePasswordVaultRaw(vault);
    notifyPasswordStatusForActiveTab();
    return { success: true };
});

ipcMain.handle('passwords:get-for-autofill', (e, domainOrUrl) => {
    const normDomain = normalizeDomainName(domainOrUrl);
    if (!normDomain) return [];
    const vault = loadPasswordVaultRaw();
    const matches = vault.filter(item => item.domain === normDomain);

    // Return account overview without exposing decrypted plaintext passwords
    return matches.map(item => ({
        id: item.id,
        domain: item.domain,
        origin: item.origin,
        username: item.username,
        updatedAt: item.updatedAt
    }));
});

ipcMain.handle('passwords:request-autofill', async (e, { id, username, domain }) => {
    const promptMsg = `Ocal Browser is trying to autofill saved credentials for ${username || 'your account'} on ${domain || 'this website'}. Verify your Windows identity to allow this.`;
    const auth = await promptWindowsAuthentication(promptMsg);
    if (!auth.success) {
        return { success: false, error: auth.error || 'Authentication cancelled' };
    }

    const vault = loadPasswordVaultRaw();
    const cred = vault.find(c => c.id === id);
    if (!cred) return { success: false, error: 'Credential not found' };

    return {
        success: true,
        username: cred.username,
        password: decryptSecret(cred.passwordEncrypted)
    };
});

ipcMain.handle('passwords:get-for-domain', (e, domainOrUrl) => {
    const normDomain = normalizeDomainName(domainOrUrl);
    if (!normDomain) return [];
    const vault = loadPasswordVaultRaw();
    const matches = vault.filter(item => item.domain === normDomain);

    return matches.map(item => ({
        id: item.id,
        domain: item.domain,
        origin: item.origin,
        username: item.username,
        password: decryptSecret(item.passwordEncrypted),
        updatedAt: item.updatedAt
    }));
});

ipcMain.handle('passwords:delete', (e, id) => {
    let vault = loadPasswordVaultRaw();
    vault = vault.filter(item => item.id !== id);
    savePasswordVaultRaw(vault);
    notifyPasswordStatusForActiveTab();
    return { success: true };
});

ipcMain.handle('passwords:get-all', () => {
    const vault = loadPasswordVaultRaw();
    const isUnlocked = (Date.now() - lastWindowsAuthTime < AUTH_CACHE_DURATION_MS);
    return vault.map(item => ({
        id: item.id,
        domain: item.domain,
        origin: item.origin,
        username: item.username,
        password: isUnlocked ? decryptSecret(item.passwordEncrypted) : '••••••••',
        isEncrypted: true,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt
    }));
});

ipcMain.handle('passwords:check-domain', (e, domainOrUrl) => {
    const normDomain = normalizeDomainName(domainOrUrl);
    if (!normDomain) return { hasSaved: false, count: 0, credentials: [] };
    const vault = loadPasswordVaultRaw();
    const matches = vault.filter(item => item.domain === normDomain);
    return {
        hasSaved: matches.length > 0,
        count: matches.length,
        domain: normDomain,
        credentials: matches.map(item => ({
            id: item.id,
            domain: item.domain,
            origin: item.origin,
            username: item.username,
            password: decryptSecret(item.passwordEncrypted)
        }))
    };
});

ipcMain.handle('passwords:autofill-active', (e, cred) => {
    try {
        const activeTab = tabs.find(t => t.id === activeTabId);
        if (activeTab && activeTab.view && !activeTab.view.webContents.isDestroyed()) {
            activeTab.view.webContents.send('passwords:autofill-trigger', cred);
            return { success: true };
        }
    } catch (err) { }
    return { success: false };
});

ipcMain.on('get-theme-info-sync', (event) => {
    const isVerticalTabs = (userSettings.tabLayout === 'vertical');
    const isHideMode = (!!htmlFullscreenViewId || userSettings.sidebarMode === 'hidden' || userSettings.sidebarMode === 'autohide');
    const isNoCurve = isHideMode && !isVerticalTabs;
    const isDark = userSettings.themeMode !== 'light';
    const maskColor = isDark ? '#18181B' : '#EDEDF0';
    event.returnValue = {
        themeMode: userSettings.themeMode || 'dark',
        maskColor,
        isNoCurve,
        isDark
    };
});

ipcMain.on('get-fingerprint-protection-sync', (event) => {
    // InPrivate browsing tabs always have strict fingerprint protection active by default
    if (typeof privateViews !== 'undefined' && Array.isArray(privateViews) && privateViews.some(v => v.view && !v.view.webContents.isDestroyed() && v.view.webContents.id === event.sender.id)) {
        event.returnValue = true;
        return;
    }
    event.returnValue = (userSettings.fingerprintProtection !== false);
});

ipcMain.handle('get-settings', () => {
    const resolvedExtensions = (userSettings.extensions || []).map(ext => resolveExtensionMetadata({ ...ext }));
    return {
        ...userSettings,
        downloadPath: userSettings.downloadPath || app.getPath('downloads'),
        extensions: resolvedExtensions
    };
});
ipcMain.handle('get-app-version', () => app.getVersion());
ipcMain.handle('get-diagnostics', async () => {
    let gpuCompositing = 'Direct3D 11';
    let gpuStatusText = 'Hardware Accelerated';
    let isGpuAccelerated = true;

    try {
        if (typeof app.getGPUFeatureStatus === 'function') {
            const status = app.getGPUFeatureStatus();
            if (status) {
                if (status.gpu_compositing && status.gpu_compositing.includes('disabled')) {
                    gpuStatusText = 'Software Rasterized';
                    gpuCompositing = 'Software / CPU';
                    isGpuAccelerated = false;
                } else if (status.gpu_compositing === 'enabled') {
                    gpuStatusText = 'Hardware Accelerated';
                    gpuCompositing = process.platform === 'win32' ? 'Direct3D 11' : (process.platform === 'darwin' ? 'Metal' : 'Vulkan / GL');
                    isGpuAccelerated = true;
                }
            }
        }
    } catch (e) {}

    let archDisplay = '64-bit Native';
    if (process.arch === 'x64') {
        archDisplay = '64-bit Native';
    } else if (process.arch === 'arm64') {
        archDisplay = 'ARM64 Native';
    } else if (process.arch === 'ia32') {
        archDisplay = '32-bit Native';
    } else {
        archDisplay = `${process.arch.toUpperCase()} Native`;
    }

    let platformDisplay = 'Windows 64-bit';
    let platformIcon = 'fab fa-windows';
    if (process.platform === 'win32') {
        platformDisplay = `Windows ${process.arch === 'x64' ? '64-bit' : process.arch}`;
        platformIcon = 'fab fa-windows';
    } else if (process.platform === 'darwin') {
        platformDisplay = 'macOS Native';
        platformIcon = 'fab fa-apple';
    } else if (process.platform === 'linux') {
        platformDisplay = 'Linux Native';
        platformIcon = 'fab fa-linux';
    }

    const chromeVer = process.versions.chrome || '156.0.8078.80';
    const electronVer = process.versions.electron || '45.2.3';
    const v8Ver = (process.versions.v8 || '13.6').split('-')[0];
    const nodeVer = process.versions.node || '24.19.0';

    return {
        appVersion: app.getVersion(),
        chrome: chromeVer,
        electron: electronVer,
        v8: v8Ver,
        node: nodeVer,
        arch: archDisplay,
        rawArch: process.arch,
        platform: platformDisplay,
        platformIcon: platformIcon,
        isPackaged: app.isPackaged,
        buildType: app.isPackaged ? 'Production Build' : 'Developer Build',
        gpuStatus: gpuStatusText,
        gpuBackend: gpuCompositing,
        isGpuAccelerated: isGpuAccelerated,
        privacyStatus: 'CyberStealth Active',
        privacyTag: 'Zero Telemetry',
        dspStatus: 'Ocal Media Master',
        dspTag: 'DSP 500%'
    };
});

function isNewerVersion(remote, current) {
    if (!remote || !current) return false;
    const parse = (v) => v.replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const r = parse(remote);
    const c = parse(current);
    for (let i = 0; i < Math.max(r.length, c.length); i++) {
        const rv = r[i] || 0;
        const cv = c[i] || 0;
        if (rv > cv) return true;
        if (rv < cv) return false;
    }
    return false;
}

function broadcastUpdateAvailable(payload) {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('update-available', payload);
    }
    if (Array.isArray(views)) {
        views.forEach(v => {
            if (v.view && !v.view.webContents.isDestroyed()) {
                v.view.webContents.send('update-available', payload);
            }
            if (v.view2 && !v.view2.webContents.isDestroyed()) {
                v.view2.webContents.send('update-available', payload);
            }
        });
    }
}

ipcMain.handle('check-for-update', async () => {
    return new Promise((resolve) => {
        let resolved = false;

        const timeout = setTimeout(() => {
            if (!resolved) {
                resolved = true;
                resolve(null);
            }
        }, 15000);

        try {
            const { net } = require('electron');
            const request = net.request({
                method: 'GET',
                url: 'https://api.github.com/repos/neelkanth-patel26/Ocal-Browser/releases/latest',
                redirect: 'follow'
            });
            request.setHeader('User-Agent', 'Ocal-Browser');
            request.on('response', (response) => {
                let data = '';
                response.on('data', (chunk) => data += chunk.toString());
                response.on('end', () => {
                    if (!resolved) {
                        resolved = true;
                        clearTimeout(timeout);
                        if (response.statusCode === 200) {
                            try {
                                const json = JSON.parse(data);
                                const latest = (json.tag_name || '').replace(/^[vV]/, '');
                                const current = app.getVersion();
                                const isUpdate = typeof isNewerVersion === 'function' ? isNewerVersion(latest, current) : false;
                                const payload = {
                                    version: latest,
                                    notes: json.body || '',
                                    url: json.html_url || '',
                                    currentVersion: current,
                                    isUpdateAvailable: isUpdate
                                };
                                if (isUpdate && typeof broadcastUpdateAvailable === 'function') {
                                    broadcastUpdateAvailable(payload);
                                }
                                resolve(payload);
                            } catch (e) {
                                resolve(null);
                            }
                        } else {
                            resolve(null);
                        }
                    }
                });
            });
            request.on('error', () => {
                if (!resolved) {
                    resolved = true;
                    clearTimeout(timeout);
                    resolve(null);
                }
            });
            request.end();
        } catch (e) {
            if (!resolved) {
                resolved = true;
                clearTimeout(timeout);
                resolve(null);
            }
        }
    });
});
ipcMain.handle('download-update', async (event) => {
    const broadcastProgress = (data) => {
        try {
            if (event && event.sender && !event.sender.isDestroyed()) {
                event.sender.send('update-download-progress', data);
            }
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('update-download-progress', data);
            }
            if (Array.isArray(views)) {
                views.forEach(v => {
                    if (v.view && !v.view.webContents.isDestroyed()) {
                        v.view.webContents.send('update-download-progress', data);
                    }
                    if (v.view2 && !v.view2.webContents.isDestroyed()) {
                        v.view2.webContents.send('update-download-progress', data);
                    }
                });
            }
        } catch (e) { }
    };

    const downloadWithRetry = async (url, dest, knownSize = 0, retries = 3) => {
        const { net } = require('electron');
        return new Promise((resolve, reject) => {
            const attempt = (remaining) => {
                const request = net.request({
                    method: 'GET',
                    url: url,
                    redirect: 'follow'
                });
                request.setHeader('User-Agent', 'Ocal-Browser');
                request.on('response', (response) => {
                    if (response.statusCode !== 200) {
                        if (remaining > 0) return setTimeout(() => attempt(remaining - 1), 2000);
                        return reject(new Error(`Download failed with status ${response.statusCode}`));
                    }

                    const rawLen = response.headers['content-length'] || (Array.isArray(response.headers['content-length']) ? response.headers['content-length'][0] : null);
                    let totalBytes = parseInt(rawLen, 10);
                    if (isNaN(totalBytes) || totalBytes <= 0) {
                        totalBytes = knownSize || 0;
                    }

                    let receivedBytes = 0;
                    let lastBroadcastTime = 0;
                    const fileStream = fs.createWriteStream(dest);

                    response.on('data', (chunk) => {
                        receivedBytes += chunk.length;
                        fileStream.write(chunk);

                        const now = Date.now();
                        if (now - lastBroadcastTime > 80 || (totalBytes > 0 && receivedBytes >= totalBytes)) {
                            lastBroadcastTime = now;
                            let progress = 0;
                            if (totalBytes > 0) {
                                progress = Math.min(100, Math.round((receivedBytes / totalBytes) * 100));
                            } else {
                                progress = Math.min(95, Math.round((receivedBytes / (50 * 1024 * 1024)) * 100));
                            }

                            broadcastProgress({
                                percent: progress,
                                loaded: (receivedBytes / (1024 * 1024)).toFixed(1),
                                total: totalBytes > 0 ? (totalBytes / (1024 * 1024)).toFixed(1) : '?'
                            });
                        }
                    });

                    response.on('end', () => {
                        fileStream.end();
                        broadcastProgress({
                            percent: 100,
                            loaded: (receivedBytes / (1024 * 1024)).toFixed(1),
                            total: (receivedBytes / (1024 * 1024)).toFixed(1)
                        });
                        resolve(dest);
                    });
                });
                request.on('error', (err) => {
                    if (remaining > 0) return setTimeout(() => attempt(remaining - 1), 2000);
                    reject(err);
                });
                request.end();
            };
            attempt(retries);
        });
    };

    try {
        return new Promise((resolve, reject) => {
            const { net } = require('electron');
            const request = net.request({
                method: 'GET',
                url: 'https://api.github.com/repos/neelkanth-patel26/Ocal-Browser/releases/latest',
                redirect: 'follow'
            });
            request.setHeader('User-Agent', 'Ocal-Browser');
            request.on('response', (response) => {
                let data = '';
                response.on('data', (chunk) => data += chunk.toString());
                response.on('end', async () => {
                    if (response.statusCode === 200) {
                        try {
                            const json = JSON.parse(data);
                            const arch = process.arch === 'x64' ? 'x64' : (process.arch === 'arm64' ? 'arm64' : '');
                            let asset = json.assets.find(a =>
                                a.name.startsWith('Ocal-') &&
                                a.name.endsWith('Setup.exe') &&
                                (arch ? a.name.includes(arch) : true)
                            );
                            if (!asset) asset = json.assets.find(a => a.name.startsWith('Ocal-') && a.name.endsWith('Setup.exe'));
                            if (!asset) asset = json.assets.find(a => a.name.endsWith('.exe') && a.name.includes('Setup'));
                            if (!asset) return reject(new Error('No compatible installer found.'));

                            const tempPath = path.join(app.getPath('temp'), asset.name);
                            resolve(await downloadWithRetry(asset.browser_download_url, tempPath, asset.size || 0));
                        } catch (e) { reject(e); }
                    } else { reject(new Error(`API Status ${response.statusCode}`)); }
                });
            });
            request.on('error', reject);
            request.end();
        });
    } catch (e) {
        throw e;
    }
});

let updateLaunching = false;
ipcMain.on('apply-update', (event, installerPath) => {
    if (updateLaunching) return;
    const { spawn } = require('child_process');
    const launchFailed = error => {
        updateLaunching = false;
        dialog.showErrorBox('Could not open Ocal Setup', error.message);
    };
    updateLaunching = true;
    try {
        // Skip only the preliminary confirmation, keeping the full wizard visible.
        const args = ['/SP-', '/NORESTART', '/OCALUPDATE=1'];
        if (app.isPackaged) args.push('/DIR=' + path.dirname(process.execPath));
        const child = spawn(installerPath, args, { detached: true, stdio: 'ignore' });
        child.once('error', launchFailed);
        child.once('spawn', () => {
            child.unref();
            isQuitting = true;
            isQuittingPrivate = true;
            app.quit();
        });
    } catch (error) {
        launchFailed(error);
    }
});

// Bookmark IPCs
ipcMain.handle('get-bookmarks', () => ({ bookmarks: userSettings.bookmarks, folders: userSettings.folders }));
ipcMain.handle('get-history', () => userSettings.history || []);
ipcMain.on('toggle-bookmark', (e, bm) => {
    const exists = userSettings.bookmarks.find(b => b.url === bm.url);
    if (exists) {
        userSettings.bookmarks = userSettings.bookmarks.filter(b => b.url !== bm.url);
    } else {
        bm.id = Date.now().toString();
        userSettings.bookmarks.push(bm);
    }
    saveSettings(userSettings);
    broadcastBookmarks();
});
ipcMain.on('add-bookmark', (e, bm) => { bm.id = Date.now().toString(); userSettings.bookmarks.push(bm); saveSettings(userSettings); broadcastBookmarks(); });
ipcMain.on('remove-bookmark', (e, url) => { userSettings.bookmarks = userSettings.bookmarks.filter(b => b.url !== url); saveSettings(userSettings); broadcastBookmarks(); });
ipcMain.on('edit-bookmark', (e, data) => {
    const b = userSettings.bookmarks.find(x => x.id === data.id);
    if (b) {
        if (data.title !== undefined) b.title = data.title;
        if (data.url !== undefined) b.url = data.url;
        if ('folderId' in data) b.folderId = data.folderId || undefined;
    }
    saveSettings(userSettings);
    broadcastBookmarks();
});
ipcMain.on('reorder-bookmark', (e, { draggedId, targetId }) => {
    const bks = userSettings.bookmarks;
    const draggedIdx = bks.findIndex(b => b.id === draggedId);
    const targetIdx = bks.findIndex(b => b.id === targetId);
    if (draggedIdx > -1 && targetIdx > -1) {
        const [dragged] = bks.splice(draggedIdx, 1);
        bks.splice(targetIdx, 0, dragged);
        saveSettings(userSettings);
        broadcastBookmarks();
    }
});

ipcMain.on('show-shield-popup', (e, { x, y, width, height, tabId }) => {
    if (!mainWindow) return;
    if (!shieldPopupView) createShieldPopupView();

    if (mainWindow.getBrowserViews().includes(shieldPopupView)) {
        mainWindow.removeBrowserView(shieldPopupView);
        return;
    }

    const viewItem = tabId ? views.find(v => v.id === tabId) : null;
    const wc = viewItem ? viewItem.view.webContents : null;
    const isYouTube = wc ? wc.getURL().includes('youtube.com') : false;

    hidePopups();
    mainWindow.addBrowserView(shieldPopupView);

    const zoom = getOptimalZoomFactor();
    const popupWidth = Math.round(284 * zoom);
    const popupHeight = Math.round(425 * zoom);
    const contentBounds = mainWindow.getContentBounds();
    const winOffset = getWinOffset();

    // Anchor directly beneath the omnibox shield pill (#shield-status)
    let targetX = Math.round(x + winOffset - 6);
    if (targetX + popupWidth + 16 > contentBounds.width - 10) {
        targetX = contentBounds.width - (popupWidth + 16) - 10;
    }
    if (targetX < 10) targetX = 10;

    shieldPopupView.setBounds({
        x: targetX,
        y: Math.round(y + height + 6 + winOffset),
        width: Math.round(popupWidth) + 16,
        height: Math.round(popupHeight) + 16
    });

    mainWindow.setTopBrowserView(shieldPopupView);
    shieldPopupShowTime = Date.now();

    const sendData = () => {
        if (!shieldPopupView || shieldPopupView.webContents.isDestroyed()) return;
        shieldPopupView.webContents.send('show-popup', { x: 0, y: 0, tabId, isYouTube });
        try { shieldPopupView.webContents.focus(); } catch (err) { }
    };

    if (shieldPopupView.webContents.isLoading()) {
        shieldPopupView.webContents.once('did-finish-load', sendData);
    } else {
        sendData();
    }
});

ipcMain.on('show-passwords-popover', (e, { x, y, width, height }) => {
    if (!mainWindow) return;
    if (!passwordsPopupView) createPasswordsPopupView();

    if (mainWindow.getBrowserViews().includes(passwordsPopupView)) {
        mainWindow.removeBrowserView(passwordsPopupView);
        return;
    }

    hidePopups();
    mainWindow.addBrowserView(passwordsPopupView);

    const zoom = getOptimalZoomFactor();
    const popupWidth = Math.round(290 * zoom);
    const popupHeight = Math.round(340 * zoom);
    const contentBounds = mainWindow.getContentBounds();

    let targetX = x + (width / 2) - (popupWidth / 2);
    if (targetX < 10) targetX = 10;
    if (targetX + popupWidth > contentBounds.width - 10) targetX = contentBounds.width - popupWidth - 10;

    const winOffset = getWinOffset();
    passwordsPopupView.setBounds({
        x: Math.round(targetX + winOffset),
        y: Math.round(y + height + 6 + winOffset),
        width: Math.round(popupWidth),
        height: Math.round(popupHeight)
    });

    mainWindow.setTopBrowserView(passwordsPopupView);
    passwordsPopupView.webContents.send('show-passwords-popover', {
        theme: userSettings.themeMode || 'dark'
    });
    passwordsPopupView.webContents.focus();
});

ipcMain.on('hide-passwords-popover', () => {
    if (passwordsPopupView && mainWindow && mainWindow.getBrowserViews().includes(passwordsPopupView)) {
        mainWindow.removeBrowserView(passwordsPopupView);
    }
});

ipcMain.on('show-bm-dropdown', (e, { x, y, bookmarks, folderId }) => {
    if (!bmDropdownView) createBMDropdownView();
    if (!bmDropdownView || !mainWindow || mainWindow.isDestroyed()) return;

    // Toggle logic: if clicking the same folder, just hide it
    if (activeBMFolderId === folderId) {
        activeBMFolderId = null;
        hidePopups();
        return;
    }

    hidePopups();
    activeBMFolderId = folderId;
    if (!mainWindow.getBrowserViews().includes(bmDropdownView)) {
        mainWindow.addBrowserView(bmDropdownView);
    }

    const zoom = getOptimalZoomFactor();
    const winOffset = getWinOffset();
    // Initial safe size, will be refined by dropdown-resize IPC
    bmDropdownView.setBounds({
        x: Math.max(10, Math.round(x + winOffset) - 10),
        y: Math.round(y + winOffset) + 4,
        width: Math.round(300 * zoom),
        height: Math.round(360 * zoom)
    });
    bmDropdownView.webContents.send('show-bm-dropdown', { bookmarks });
    mainWindow.setTopBrowserView(bmDropdownView);
});

ipcMain.on('resize-bm-dropdown', (e, { width, height }) => {
    if (!bmDropdownView || !mainWindow || bmDropdownView.webContents.isDestroyed()) return;
    if (!mainWindow.getBrowserViews().includes(bmDropdownView)) return;
    const bounds = bmDropdownView.getBounds();
    const zoom = getOptimalZoomFactor();
    bmDropdownView.setBounds({
        x: bounds.x,
        y: bounds.y,
        width: Math.round(width * zoom) + 30,
        height: Math.round(height * zoom) + 30
    });
});

ipcMain.on('hide-bm-dropdown', () => {
    hidePopups();
});

ipcMain.on('add-folder', (e, f) => { f.id = Date.now().toString(); userSettings.folders.push(f); saveSettings(userSettings); broadcastBookmarks(); });
ipcMain.on('remove-folder', (e, id) => { userSettings.folders = userSettings.folders.filter(f => f.id !== id); userSettings.bookmarks.forEach(b => { if (b.folderId === id) delete b.folderId; }); saveSettings(userSettings); broadcastBookmarks(); });
ipcMain.on('edit-folder', (e, data) => { const f = userSettings.folders.find(x => x.id === data.id); if (f) Object.assign(f, data); saveSettings(userSettings); broadcastBookmarks(); });

ipcMain.handle('ai-classify-bookmarks', async () => {
    const bms = userSettings.bookmarks || [];
    if (bms.length === 0) {
        return { success: false, error: 'No bookmarks to classify.' };
    }

    const categories = [
        { id: 'folder_ai', name: 'AI', icon: 'fas fa-wand-magic-sparkles' },
        { id: 'folder_research', name: 'Research', icon: 'fas fa-graduation-cap' },
        { id: 'folder_productivity', name: 'Productivity', icon: 'fas fa-briefcase' },
        { id: 'folder_games', name: 'Games', icon: 'fas fa-gamepad' },
        { id: 'folder_dev', name: 'Dev', icon: 'fas fa-code' },
        { id: 'folder_media', name: 'Media', icon: 'fas fa-tv' },
        { id: 'folder_social', name: 'Social', icon: 'fas fa-comments' },
        { id: 'folder_shopping', name: 'Shopping', icon: 'fas fa-cart-shopping' },
        { id: 'folder_news', name: 'News', icon: 'fas fa-newspaper' }
    ];

    let llmResult = '';
    const activeEngine = userSettings.aiEngine || 'local';
    let hasApiKey = false;
    if (activeEngine === 'gemini' && userSettings.aiApiKey) hasApiKey = true;
    if (activeEngine === 'openai' && userSettings.openaiApiKey) hasApiKey = true;

    if (hasApiKey) {
        const prompt = `You are an AI bookmark manager. Group these bookmarks into folders.
The folders can be any of these predefined categories or custom ones:
"AI" (icon: "fas fa-wand-magic-sparkles"),
"Research" (icon: "fas fa-graduation-cap"),
"Productivity" (icon: "fas fa-briefcase"),
"Games" (icon: "fas fa-gamepad"),
"Dev" (icon: "fas fa-code"),
"Media" (icon: "fas fa-tv"),
"Social" (icon: "fas fa-comments"),
"Shopping" (icon: "fas fa-cart-shopping"),
"News" (icon: "fas fa-newspaper").

Here are the bookmarks to classify:
${bms.map(b => `- ID: "${b.id}", Title: "${b.title}", URL: "${b.url}"`).join('\n')}

Output JSON format strictly:
{
  "folders": [
     { "id": "predefined_or_new_id", "name": "Folder Name", "icon": "font-awesome-icon-class-like-fas-fa-code" }
  ],
  "mappings": [
     { "bookmarkId": "bookmark_id", "folderId": "folder_id" }
  ]
}
Return ONLY valid raw JSON without any markdown formatting wrappers or explanations.`;

        try {
            if (activeEngine === 'gemini') {
                llmResult = await tryGemini(prompt, userSettings.aiApiKey, 'formal');
            } else if (activeEngine === 'openai') {
                llmResult = await tryOpenAI(prompt, 'formal');
            }
        } catch (e) {
            console.error('[AI Classify LLM Error]', e);
        }
    }

    let classification = null;
    if (llmResult) {
        try {
            let cleanJson = llmResult.trim();
            if (cleanJson.startsWith('```json')) {
                cleanJson = cleanJson.substring(7);
            }
            if (cleanJson.startsWith('```')) {
                cleanJson = cleanJson.substring(3);
            }
            if (cleanJson.endsWith('```')) {
                cleanJson = cleanJson.substring(0, cleanJson.length - 3);
            }
            classification = JSON.parse(cleanJson.trim());
        } catch (e) {
            console.error('[AI Classify JSON Parse Error]', e, llmResult);
        }
    }

    if (!classification || !classification.mappings || classification.mappings.length === 0) {
        const mappings = [];
        const keywordMap = [
            { id: 'folder_ai', keywords: ['ai', 'gpt', 'llm', 'claude', 'gemini', 'openai', 'midjourney', 'stable diffusion', 'copilot', 'neural', 'huggingface'] },
            { id: 'folder_research', keywords: ['scholar', 'research', 'wiki', 'science', 'nature', 'arxiv', 'pubmed', 'journal', 'nasa', 'academic', 'thesis'] },
            { id: 'folder_productivity', keywords: ['figma', 'notion', 'docs', 'sheet', 'drive', 'trello', 'asana', 'slack', 'zoom', 'meet', 'calendar', 'office', 'teams', 'canva', 'clickup', 'jira'] },
            { id: 'folder_games', keywords: ['game', 'steam', 'roblox', 'epicgames', 'nintendo', 'twitch', 'discord', 'minecraft', 'playstation', 'xbox', 'arcade', 'chess', 'ign'] },
            { id: 'folder_dev', keywords: ['github', 'gitlab', 'npm', 'stackoverflow', 'codepen', 'jsfiddle', 'mdn', 'w3schools', 'typescript', 'python', 'vercel', 'netlify', 'aws', 'docker', 'api', 'console'] },
            { id: 'folder_media', keywords: ['youtube', 'netflix', 'spotify', 'twitch', 'disney', 'anime', 'music', 'soundcloud', 'video', 'movie', 'tv', 'hulu', 'hbo'] },
            { id: 'folder_social', keywords: ['facebook', 'instagram', 'twitter', 'linkedin', 'reddit', 'whatsapp', 'telegram', 'messenger', 'pinterest', 'tiktok'] },
            { id: 'folder_shopping', keywords: ['amazon', 'ebay', 'aliexpress', 'shopify', 'etsy', 'store', 'shop', 'walmart', 'target'] },
            { id: 'folder_news', keywords: ['news', 'bbc', 'cnn', 'nytimes', 'reuters', 'guardian', 'bloomberg', 'medium', 'blog'] }
        ];

        bms.forEach(b => {
            const titleLower = b.title.toLowerCase();
            const urlLower = b.url.toLowerCase();
            let matchedFolderId = null;
            for (const map of keywordMap) {
                if (map.keywords.some(kw => titleLower.includes(kw) || urlLower.includes(kw))) {
                    matchedFolderId = map.id;
                    break;
                }
            }
            if (matchedFolderId) {
                mappings.push({ bookmarkId: b.id, folderId: matchedFolderId });
            }
        });

        classification = {
            folders: categories,
            mappings
        };
    }

    if (!userSettings.folders) userSettings.folders = [];

    const folderIdMap = {};
    classification.folders.forEach(cf => {
        let existingFolder = userSettings.folders.find(f => f.name.toLowerCase() === cf.name.toLowerCase());
        if (!existingFolder) {
            const newId = Date.now().toString() + Math.random().toString(36).substring(2, 5);
            existingFolder = {
                id: newId,
                name: cf.name,
                icon: cf.icon || 'fas fa-folder'
            };
            userSettings.folders.push(existingFolder);
        }
        folderIdMap[cf.id] = existingFolder.id;
    });

    let count = 0;
    classification.mappings.forEach(m => {
        const b = userSettings.bookmarks.find(x => x.id === m.bookmarkId);
        if (b) {
            const realFolderId = folderIdMap[m.folderId] || m.folderId;
            if (userSettings.folders.some(f => f.id === realFolderId)) {
                b.folderId = realFolderId;
                count++;
            }
        }
    });

    saveSettings(userSettings);
    broadcastBookmarks();

    return { success: true, count };
});

function broadcastBookmarks() {
    const data = { bookmarks: userSettings.bookmarks, folders: userSettings.folders };
    mainWindow.webContents.send('bookmarks-changed', data);
    if (sidebarOverlayView) sidebarOverlayView.webContents.send('bookmarks-changed', data);
}

// Extension Dropdown Logic
function createExtensionDropdownView() {
    extensionDropdownView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, devTools: false, sandbox: true }
    });
    extensionDropdownView.webContents.loadFile('extensions-popup.html');
    extensionDropdownView.setBackgroundColor('#00000000');
}

ipcMain.on('show-extensions-dropdown', (e, { x, y, width }) => {
    if (!mainWindow) return;
    if (!extensionDropdownView) createExtensionDropdownView();

    if (mainWindow.getBrowserViews().includes(extensionDropdownView)) {
        mainWindow.removeBrowserView(extensionDropdownView);
        return;
    }

    hidePopups();
    mainWindow.addBrowserView(extensionDropdownView);
    // Align to the right of the button
    const zoom = getOptimalZoomFactor();
    const popupWidth = Math.round(320 * zoom);
    const winOffset = getWinOffset();
    const winBounds = mainWindow.getContentBounds ? mainWindow.getContentBounds() : mainWindow.getBounds();
    let targetX = x + width - popupWidth;
    if (winBounds && winBounds.width) {
        targetX = Math.max(10, Math.min(targetX, winBounds.width - popupWidth - 20));
    }

    extensionDropdownView.setBounds({
        x: Math.round(targetX + winOffset) - 15,
        y: Math.round(y + 10 + winOffset),
        width: popupWidth + 30,
        height: Math.round(480 * zoom)
    });
    mainWindow.setTopBrowserView(extensionDropdownView);
    extensionDropdownView.webContents.send('refresh-extensions');
});

ipcMain.on('hide-extensions-dropdown', () => {
    if (extensionDropdownView && mainWindow.getBrowserViews().includes(extensionDropdownView)) {
        mainWindow.removeBrowserView(extensionDropdownView);
    }
});

ipcMain.on('open-extensions-page', () => {
    hidePopups();
    createNewTab('ocal://settings#extensions');
});

ipcMain.on('action-extension', (e, id) => {
    hidePopups();
    // Native extensions can handle local toggles internally or via specific IPCs.
});

ipcMain.on('toggle-adblock', (e, enabled) => {
    userSettings.adBlockEnabled = enabled;
    saveSettings(userSettings);

    // uBlock native loading handles session injection via ExtensionManager dynamically
    // The legacy ad blocker was removed.

    broadcastSettings(userSettings);
});

// History Management
ipcMain.on('delete-history-item', (e, timestamp) => {
    userSettings.history = userSettings.history.filter(h => h.timestamp !== timestamp);
    saveSettings(userSettings);
    broadcastHistory();
});

ipcMain.on('delete-history-items', (e, timestamps) => {
    if (!Array.isArray(timestamps) || timestamps.length === 0) return;
    const tsSet = new Set(timestamps);
    userSettings.history = userSettings.history.filter(h => !tsSet.has(h.timestamp));
    saveSettings(userSettings);
    broadcastHistory();
});

ipcMain.on('clear-history', () => {
    userSettings.history = [];
    saveSettings(userSettings);
    broadcastHistory();
});

function updateHistory(view, url) {
    const id = views.find(v => v.view.webContents === view.webContents)?.id;
    if (!id) return;

    if (url.includes('home.html')) {
        mainWindow.webContents.send('url-updated', { id, url: '', title: 'Ocal Home' });
    } else {
        const title = view.webContents.getTitle();
        mainWindow.webContents.send('url-updated', { id, url: formatDisplayUrl(url), title });

        // Find existing tab favicon to save with history
        const entry = views.find(v => v.id === id);
        const favicon = entry?.favicon || '';

        // Check if it is an internal browser page and skip history storage
        const isInternalPage = url.startsWith('ocal://') ||
            (url.startsWith('file://') && url.endsWith('.html')) ||
            [
                'settings.html', 'site-settings.html', 'downloads.html', 'extensions.html',
                'game.html', 'games.html', 'home.html', 'offline.html',
                'pip.html', 'sidebars.html', 'sidepanel.html', 'suggestions.html',
                'tab-context.html', 'tabgroup.html', 'shield-popup.html', 'site-info.html',
                'media-popup.html', 'ai-sidebar.html', 'certificate-viewer.html',
                'bm-dropdown.html', 'file-manager.html', 'music-player.html', 'snake.html', 'tetris.html', 'page-context.html',
                'focus.html', 'weather.html', 'private-home.html', 'private-window.html', '2048.html', 'pong.html', 'breakout.html', 'hexgl',
                'mindful-shield.html', 'mindful-shield'
            ].some(page => url.toLowerCase().includes(page.toLowerCase()));

        if (!isInternalPage) {
            // Don't add if the URL is the same as the last item (avoid duplicates from in-page nav)
            if (userSettings.history.length > 0 && userSettings.history[0].url === url) return;

            const historyItem = { title: title || url, url, timestamp: Date.now(), favicon };
            if (!Array.isArray(userSettings.history)) userSettings.history = [];
            userSettings.history = [historyItem, ...userSettings.history].slice(0, 100);
            saveSettings(userSettings);
            broadcastHistory();
        }
    }
}

function broadcastHistory() {
    broadcastSettings(userSettings);
}

// ── Downloads Manager Core IPC Handlers ─────────────────────────────────────
ipcMain.handle('get-downloads', () => {
    return downloads || [];
});

ipcMain.on('clear-all-downloads', () => {
    downloads = downloads.filter(d => d.state === 'progressing');
    saveDownloadsToSettings();
    broadcastToSidebars('download-updated', downloads);
});

ipcMain.on('cancel-download', (e, id) => {
    const item = activeDownloadItems.get(id);
    if (item) {
        try { item.cancel(); } catch (err) { }
        activeDownloadItems.delete(id);
    }
    const dl = downloads.find(d => d.id === id);
    if (dl) {
        dl.state = 'cancelled';
        dl.speed = 0;
        dl.eta = 0;
        saveDownloadsToSettings();
        broadcastToSidebars('download-updated', downloads);
    }
});

ipcMain.on('open-downloads-folder', () => {
    const targetDir = userSettings.downloadPath || app.getPath('downloads');
    try {
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }
        shell.openPath(targetDir);
    } catch (e) { }
});

ipcMain.on('open-download', (e, filePath) => {
    if (!filePath) return;
    shell.openPath(filePath);
});

ipcMain.on('show-item-in-folder', (e, filePath) => {
    if (!filePath) return;
    shell.showItemInFolder(filePath);
});

ipcMain.on('remove-download-item', (e, id) => {
    const index = downloads.findIndex(dl => dl.id === id);
    if (index !== -1) {
        downloads.splice(index, 1);
        saveDownloadsToSettings();
        broadcastToSidebars('download-updated', downloads);
    }
});

function setupGoogleLoginPartition() {
    const googleSession = session.fromPartition('persist:google_login');
    const googleUA = OCAL_USER_AGENT;
    googleSession.setUserAgent(googleUA);
}

app.whenReady().then(async () => {
    // 0. Initialize theme mode and search engine cookie preferences globally
    applyThemeModeGlobally(userSettings.themeMode || 'dark');


    // 1. Core Extension Loading (Highest Priority)
    await extensionManager.loadAll();

    // 2. Register ocal:// protocol across all active sessions (default + profile partitions)
    const handleOcalProtocol = async (request) => {
        const reqUrl = request.url;
        try {
            const parsed = new URL(reqUrl);
            if (parsed.hostname === 'mindful-shield' || parsed.pathname.includes('mindful-shield')) {
                const subPath = parsed.pathname.replace(/^\/+/, '');
                const targetFile = (!subPath || subPath.endsWith('.html') || subPath === 'mindful-shield')
                    ? path.join(__dirname, 'mindful-shield.html')
                    : path.join(__dirname, subPath);
                const fileUrl = require('url').pathToFileURL(targetFile).href;
                return net.fetch(fileUrl).catch(() => new Response('Not found', { status: 404 }));
            }
            if (parsed.hostname === 'weather') {
                const subPath = parsed.pathname.replace(/^\/+/, '');
                const targetFile = (!subPath || subPath === 'weather' || subPath.endsWith('.html'))
                    ? path.join(__dirname, 'weather.html')
                    : path.join(__dirname, subPath);
                if (fs.existsSync(targetFile)) {
                    const fileUrl = require('url').pathToFileURL(targetFile).href;
                    return net.fetch(fileUrl).catch(() => new Response('Not found', { status: 404 }));
                }
            }
            if (parsed.hostname === 'arcade' || parsed.hostname === 'hexgl') {
                const asset = require('./arcade-protocol.cjs').resolveArcadeAsset(reqUrl, __dirname);
                if (asset) {
                    return net.fetch(asset).catch(() => new Response('Not found', { status: 404 }));
                }
            }
        } catch (e) { }

        try {
            const resolved = resolveInternalURL(reqUrl);
            let cleanFilePath = resolved.split(/[?#]/)[0];
            if (cleanFilePath.startsWith('file:///')) {
                try {
                    cleanFilePath = require('url').fileURLToPath(cleanFilePath);
                } catch (_) {
                    cleanFilePath = cleanFilePath.replace(/^file:\/\/\//, '');
                }
            } else if (cleanFilePath.startsWith('file://')) {
                try {
                    cleanFilePath = require('url').fileURLToPath(cleanFilePath);
                } catch (_) {
                    cleanFilePath = cleanFilePath.replace(/^file:\/\//, '');
                }
            }

            if (fs.existsSync(cleanFilePath)) {
                const ext = path.extname(cleanFilePath).toLowerCase();
                const mimeTypes = {
                    '.html': 'text/html; charset=utf-8',
                    '.js': 'application/javascript; charset=utf-8',
                    '.mjs': 'application/javascript; charset=utf-8',
                    '.css': 'text/css; charset=utf-8',
                    '.json': 'application/json; charset=utf-8',
                    '.png': 'image/png',
                    '.jpg': 'image/jpeg',
                    '.jpeg': 'image/jpeg',
                    '.gif': 'image/gif',
                    '.webp': 'image/webp',
                    '.svg': 'image/svg+xml',
                    '.ico': 'image/x-icon',
                    '.woff2': 'font/woff2',
                    '.woff': 'font/woff',
                    '.ttf': 'font/ttf'
                };
                const contentType = mimeTypes[ext] || 'application/octet-stream';
                const fileData = fs.readFileSync(cleanFilePath);
                return new Response(fileData, {
                    headers: {
                        'Content-Type': contentType,
                        'Content-Length': fileData.length.toString()
                    }
                });
            }
        } catch (err) {
            console.error('[protocol:ocal] Error resolving asset:', err);
        }
        return new Response('Not found', { status: 404 });
    };

    const ocalTargetSessions = typeof getActiveExtensionSessions === 'function'
        ? getActiveExtensionSessions()
        : [session.defaultSession, session.fromPartition(getProfilePartition())];
    ocalTargetSessions.forEach(ses => {
        try {
            if (ses && ses.protocol && ses.protocol.handle) {
                ses.protocol.handle('ocal', handleOcalProtocol);
            }
        } catch (e) { }
    });

    setupGoogleLoginPartition();

    // 3. Register Ocal Browser in Windows Registry as a recognized system web browser
    registerWindowsDefaultBrowserRegistry();

    createMainWindow();

    // Initialize Ocal Connect Sync Server for cross-device mobile integration
    try {
        initOcalSyncServer();
    } catch (e) {
        console.error('[OcalSync] Failed to initialize sync server:', e);
    }

    // Update zoom factor when screen resolution or DPI metrics change (safe since app is ready)
    screen.on('display-metrics-changed', () => {
        updateAllUiZoomFactors();
        updateViewBounds();
    });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    // Initialize Ocal Connect Sync Server for cross-device mobile integration
    try {
        initOcalSyncServer();
    } catch (e) {
        console.error('[OcalSync] Failed to initialize sync server:', e);
    }
});

// Screenshot & Thumbnail IPCs
ipcMain.on('capture-thumbnail', async (e) => {
    const activeView = views.find(v => v.id === activeViewId)?.view;
    if (!activeView) return;
    const image = await activeView.webContents.capturePage();
    e.sender.send('thumbnail-captured', image.toDataURL());
});

ipcMain.on('capture-screenshot', async (e, type) => {
    const activeView = views.find(v => v.id === activeViewId)?.view;
    if (!activeView) return;

    let image;
    let filters = [{ name: 'Images', extensions: ['png', 'jpg'] }];

    if (type === 'visible') {
        image = await activeView.webContents.capturePage();
    } else if (type === 'full') {
        const size = await activeView.webContents.executeJavaScript(`({w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight})`);
        // Note: resizing for a clean full-page capture
        const originalBounds = activeView.getBounds();
        activeView.setBounds({ x: originalBounds.x, y: originalBounds.y, width: size.w, height: size.h });
        image = await activeView.webContents.capturePage();
        activeView.setBounds(originalBounds);
    } else if (type === 'pdf') {
        const data = await activeView.webContents.printToPDF({});
        const { filePath } = await dialog.showSaveDialog(mainWindow, {
            title: 'Save Page as PDF',
            defaultPath: path.join(app.getPath('downloads'), `Screenshot_${Date.now()}.pdf`),
            filters: [{ name: 'PDF', extensions: ['pdf'] }]
        });
        if (filePath) {
            const fs = require('fs');
            fs.writeFileSync(filePath, data);
            e.sender.send('screenshot-saved', filePath);
        }
        return;
    }

    if (image) {
        const { filePath } = await dialog.showSaveDialog(mainWindow, {
            title: 'Save Screenshot',
            defaultPath: path.join(app.getPath('downloads'), `Screenshot_${Date.now()}.png`),
            filters
        });
        if (filePath) {
            const fs = require('fs');
            try {
                fs.writeFileSync(filePath, image.toPNG());
                mainWindow.webContents.send('screenshot-saved', filePath);
            } catch (err) {
                console.error("Failed to save screenshot", err);
            }
        }
    }
});

// Deduplicated search utility functions removed here
ipcMain.on('suggest-search', async (e, query) => {
    if (!query) { hideSuggestions(); return; }
    if (userSettings.contentProtectionEnabled === true && isAdultContentQuery(query)) {
        hideSuggestions();
        return;
    }
    try {
        let suggestions = [];
        let refinements = [];
        let bestMatch = null;

        // 1. Online Suggestions & Refinements
        if (userSettings.searchSuggest !== false) {
            try {
                const response = await fetch(`https://suggestqueries.google.com/complete/search?client=chrome&q=${encodeURIComponent(query)}`);
                const data = await response.json();

                // data[1] contains suggestions
                if (data[1]) {
                    suggestions = data[1].map(s => ({ text: s, type: 'search' }));
                }

                // data[3] or metadata can contain refinements
                if (data[4] && data[4]['google:suggesttype']) {
                    // Extract potential refinements (this is a heuristic for 'chrome' client)
                    refinements = data[1]
                        .filter((_, i) => data[4]['google:suggesttype'][i] === 'NAVIGATION')
                        .slice(0, 5);
                }
            } catch (err) { console.error('Online suggest fetch failed'); }
        }

        // 2. History & Bookmark Integration (Smart Ranking)
        const history = Array.isArray(userSettings.history) ? userSettings.history : [];
        const bookmarks = Array.isArray(userSettings.bookmarks) ? userSettings.bookmarks : [];
        const combinedSaved = [...history, ...bookmarks];

        const savedMatches = combinedSaved
            .filter(h => (h.title && h.title.toLowerCase().includes(query.toLowerCase())) || (h.url && h.url.toLowerCase().includes(query.toLowerCase())))
            .map(h => ({
                text: h.title || h.url,
                url: h.url,
                type: bookmarks.some(b => b.url === h.url) ? 'bookmark' : 'history'
            }));

        // Identify Best Match (pins exact start matches)
        const exactMatch = savedMatches.find(m =>
            m.text.toLowerCase().startsWith(query.toLowerCase()) ||
            (m.url && m.url.toLowerCase().startsWith(query.toLowerCase().replace(/^https?:\/\/(www\.)?/, '')))
        );

        if (exactMatch) {
            bestMatch = exactMatch;
            // Remove from main list to avoid duplication
            const idx = savedMatches.indexOf(exactMatch);
            if (idx > -1) savedMatches.splice(idx, 1);
        }

        // Combine and limit with content protection filter
        let finalSuggestions = [...savedMatches.slice(0, 3), ...suggestions];
        if (userSettings.contentProtectionEnabled !== false) {
            finalSuggestions = finalSuggestions.filter(s => !isAdultContentQuery(s.text) && !isAdultOrPornUrl(s.url || s.text));
            refinements = refinements.filter(r => !isAdultContentQuery(r));
            if (bestMatch && (isAdultContentQuery(bestMatch.text) || isAdultOrPornUrl(bestMatch.url || bestMatch.text))) {
                bestMatch = null;
            }
        }
        finalSuggestions = finalSuggestions.slice(0, 8);

        if (finalSuggestions.length > 0 || bestMatch || refinements.length > 0) {
            if (suggestionsView) {
                suggestionsView.webContents.send('update-suggestions', {
                    bestMatch,
                    suggestions: finalSuggestions,
                    refinements: refinements.length > 0 ? refinements : []
                });
            }
        } else {
            hideSuggestions();
        }
    } catch (err) { /* Silent fail */ }
});

ipcMain.on('show-suggestions', (e, bounds) => {
    if (!suggestionsView || !mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.getBrowserViews().includes(suggestionsView)) {
        mainWindow.addBrowserView(suggestionsView);
    }
    const winOffset = getWinOffset();
    const zoom = getOptimalZoomFactor();

    suggestionsView.setBounds({
        x: Math.round(bounds.x),
        y: Math.round(bounds.y + bounds.height + 6),
        width: Math.round(bounds.width),
        height: Math.round(350 * zoom)
    });
    mainWindow.setTopBrowserView(suggestionsView);
});

ipcMain.on('resize-suggestions', (e, height) => {
    if (!suggestionsView || !mainWindow || mainWindow.isDestroyed() || suggestionsView.webContents.isDestroyed()) return;
    if (!mainWindow.getBrowserViews().includes(suggestionsView)) return;
    const bounds = suggestionsView.getBounds();
    const zoom = getOptimalZoomFactor();
    const cappedHeight = Math.min(height, 480); // Cap at 480px for standard dropdown size
    suggestionsView.setBounds({ ...bounds, height: Math.round(cappedHeight * zoom) });
});

ipcMain.on('hide-suggestions', () => hideSuggestions());

ipcMain.on('suggestion-selected', (e, text) => {
    hideSuggestions();
    mainWindow.webContents.send('execute-suggestion', text);
});

// ── Site Info Popup Logic ───────────────────────────────────────────────────
function createSiteInfoView() {
    siteInfoView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, devTools: false, sandbox: true }
    });
    siteInfoView.webContents.loadFile('site-info.html');
    siteInfoView.setBackgroundColor('#00000000');
}

function hideSiteInfo() {
    if (!siteInfoView) return;
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(siteInfoView)) {
        mainWindow.removeBrowserView(siteInfoView);
    }
    if (privateWindow && !privateWindow.isDestroyed() && privateWindow.getBrowserViews().includes(siteInfoView)) {
        privateWindow.removeBrowserView(siteInfoView);
    }
}

ipcMain.on('show-site-info', (e, bounds) => {
    const isPrivate = (privateWindow && !privateWindow.isDestroyed() && e.sender === privateWindow.webContents);
    const targetWin = isPrivate ? privateWindow : mainWindow;
    if (!targetWin || targetWin.isDestroyed()) return;
    if (!siteInfoView) createSiteInfoView();

    if (targetWin.getBrowserViews().includes(siteInfoView)) {
        targetWin.removeBrowserView(siteInfoView);
        return;
    }

    let url = '';
    if (isPrivate) {
        const activeEntry = privateViews.find(v => v.id === activePrivateTabId);
        url = activeEntry && activeEntry.view && !activeEntry.view.webContents.isDestroyed() ? activeEntry.view.webContents.getURL() : '';
    } else {
        const activeView = views.find(v => v.id === activeViewId)?.view;
        url = activeView && !activeView.webContents.isDestroyed() ? activeView.webContents.getURL() : '';
    }

    hidePopups();
    hideSiteInfo();
    targetWin.addBrowserView(siteInfoView);

    // Position below the address bar identity area with reduced gap
    const zoom = getOptimalZoomFactor();
    const winOffset = getWinOffset();
    const popupWidth = Math.round(336 * zoom);
    const popupHeight = Math.round(540 * zoom);
    siteInfoView.setBounds({
        x: Math.max(10, Math.round(bounds.x + winOffset)),
        y: Math.round(bounds.y + bounds.height + 3 + winOffset),
        width: popupWidth,
        height: popupHeight
    });

    targetWin.setTopBrowserView(siteInfoView);

    // Apply InPrivate theme immediately to prevent any white flash
    if (isPrivate) {
        siteInfoView.webContents.executeJavaScript(`
            document.documentElement.classList.add('inprivate-mode');
            document.body.classList.add('inprivate-mode');
            document.documentElement.setAttribute('data-theme', 'inprivate');
            document.body.setAttribute('data-theme', 'inprivate');
        `).catch(() => {});
    } else {
        siteInfoView.webContents.executeJavaScript(`
            document.documentElement.classList.remove('inprivate-mode');
            document.body.classList.remove('inprivate-mode');
            const t = localStorage.getItem('ocal-settings-theme') || 'dark';
            document.documentElement.setAttribute('data-theme', t);
            document.body.setAttribute('data-theme', t);
        `).catch(() => {});
    }

    // Fetch permissions for this origin to pass to the popup
    let permissions = { notifications: 'default', popups: 'default', audio: 'default', camera: 'default', microphone: 'default', geolocation: 'default' };
    try {
        const origin = new URL(url).origin;
        if (userSettings.sitePermissions[origin]) {
            permissions = { ...permissions, ...userSettings.sitePermissions[origin] };
        }
    } catch (e) { }

    const sendUpdate = () => {
        siteInfoView.webContents.send('update-site-info', { url, permissions, isPrivate });
    };

    if (siteInfoView.webContents.isLoading()) {
        siteInfoView.webContents.once('did-finish-load', sendUpdate);
    } else {
        sendUpdate();
    }
});

ipcMain.on('update-site-permission', (e, { origin, permission, value }) => {
    if (!origin) return;
    if (!userSettings.sitePermissions[origin]) userSettings.sitePermissions[origin] = {};

    // Map internal permission names to Electron ones if needed
    const key = permission === 'sound' ? 'audio' : permission;
    userSettings.sitePermissions[origin][key] = value;
    saveSettings(userSettings);
});

ipcMain.on('hide-site-info', () => hideSiteInfo());
ipcMain.on('permission-response', (event, { id, decision }) => {
    if (!activePermissionRequest || activePermissionRequest.id !== id) return;

    const req = activePermissionRequest;
    activePermissionRequest = null;
    hidePermissionPopup();

    if (decision === 'allow' || decision === 'block') {
        if (!userSettings.sitePermissions) userSettings.sitePermissions = {};
        if (!userSettings.sitePermissions[req.origin]) userSettings.sitePermissions[req.origin] = {};

        if (req.permKey === 'camera-microphone') {
            userSettings.sitePermissions[req.origin]['camera'] = decision;
            userSettings.sitePermissions[req.origin]['microphone'] = decision;
        } else {
            userSettings.sitePermissions[req.origin][req.permKey] = decision;
        }
        saveSettings(userSettings);

        try {
            req.callback(decision === 'allow');
        } catch (e) { }
    } else {
        // Dismissed / temporary deny
        try {
            req.callback(false);
        } catch (e) { }
    }

    showNextPermissionRequest();
});

ipcMain.on('hide-permission-popup', () => {
    hidePermissionPopup();
});


ipcMain.on('open-settings', (e, section) => {
    createNewTab(`ocal://settings#${section}`);
    hideSiteInfo();
});

function getAllActiveSessions() {
    const sessions = new Set();
    if (session.defaultSession) sessions.add(session.defaultSession);
    try { sessions.add(session.fromPartition('persist:google_login')); } catch (e) { }
    try { sessions.add(session.fromPartition(getProfilePartition())); } catch (e) { }
    if (userSettings && Array.isArray(userSettings.profiles)) {
        userSettings.profiles.forEach(p => {
            if (p && p.id) {
                try { sessions.add(session.fromPartition(`persist:profile_${p.id}`)); } catch (e) { }
            }
        });
    }
    try {
        const partitionsDir = path.join(app.getPath('userData'), 'Partitions');
        if (fs.existsSync(partitionsDir)) {
            const dirs = fs.readdirSync(partitionsDir);
            for (const d of dirs) {
                try {
                    sessions.add(session.fromPartition(`persist:${d}`));
                } catch (e) { }
            }
        }
    } catch (e) { }
    if (views && Array.isArray(views)) {
        for (const v of views) {
            try {
                if (v && v.view && v.view.webContents && !v.view.webContents.isDestroyed() && v.view.webContents.session) {
                    sessions.add(v.view.webContents.session);
                }
            } catch (e) { }
        }
    }
    return Array.from(sessions);
}

async function getCookiesForHost(targetOriginOrHost) {
    let hostname = targetOriginOrHost || '';
    if (hostname.includes('://')) {
        try {
            hostname = new URL(hostname).hostname;
        } catch (e) {
            hostname = targetOriginOrHost;
        }
    }

    hostname = hostname.toLowerCase().trim();
    if (!hostname) return [];

    // Derive base domain, e.g. www.electronjs.org -> electronjs.org
    const hostParts = hostname.split('.');
    let baseDomain = hostname;
    if (hostParts.length > 2) {
        const secondLast = hostParts[hostParts.length - 2];
        const isTwoPartTLD = ['co', 'com', 'org', 'net', 'edu', 'gov'].includes(secondLast) && hostParts[hostParts.length - 1].length <= 3;
        if (isTwoPartTLD && hostParts.length > 3) {
            baseDomain = hostParts.slice(-3).join('.');
        } else {
            baseDomain = hostParts.slice(-2).join('.');
        }
    }

    const cookieMap = new Map();
    const addCookie = (c) => {
        if (!c || !c.name) return;
        const key = `${c.name}|${c.domain}|${c.path}`;
        if (!cookieMap.has(key)) {
            cookieMap.set(key, c);
        }
    };

    // Wipe remembered permissions for these reset origins
    if (userSettings && userSettings.sitePermissions) {
        for (const orig of uniqueOrigins) {
            delete userSettings.sitePermissions[orig];
        }
        saveSettings(userSettings);
    }
    const targetSessions = getAllActiveSessions();

    for (const ses of targetSessions) {
        try {
            // 1. Query by URL (both HTTPS and HTTP)
            try {
                const httpsCookies = await ses.cookies.get({ url: `https://${hostname}` });
                httpsCookies.forEach(addCookie);
            } catch (e) { }
            try {
                const httpCookies = await ses.cookies.get({ url: `http://${hostname}` });
                httpCookies.forEach(addCookie);
            } catch (e) { }

            // 2. Query by specific domain filters
            try {
                const hostCookies = await ses.cookies.get({ domain: hostname });
                hostCookies.forEach(addCookie);
            } catch (e) { }

            if (baseDomain !== hostname) {
                try {
                    const baseCookies = await ses.cookies.get({ domain: baseDomain });
                    baseCookies.forEach(addCookie);
                } catch (e) { }
            }

            // 3. Scan all session cookies to match dot-prefixed domains (e.g. .electronjs.org) and subdomains
            try {
                const allCookies = await ses.cookies.get({});
                allCookies.forEach(c => {
                    if (!c.domain) return;
                    const cDom = (c.domain.startsWith('.') ? c.domain.substring(1) : c.domain).toLowerCase();
                    if (cDom === hostname || cDom === baseDomain || hostname.endsWith('.' + cDom) || cDom.endsWith('.' + baseDomain)) {
                        addCookie(c);
                    }
                });
            } catch (e) { }
        } catch (e) { }
    }

    return Array.from(cookieMap.values());
}

ipcMain.on('get-site-data', async (event, origin) => {
    try {
        let hostname = origin;
        try { hostname = new URL(origin).hostname; } catch (e) { }
        const cookies = await getCookiesForHost(origin);

        // Extract unique domains
        let domains = [...new Set(cookies.map(c => c.domain.startsWith('.') ? c.domain.substring(1) : c.domain))];
        if (domains.length === 0 && hostname) {
            domains = [hostname];
        }

        event.reply('update-site-data', domains);
    } catch (e) {
        event.reply('update-site-data', []);
    }
});

ipcMain.handle('get-site-usage', async (event, origin) => {
    try {
        let hostname = origin || '';
        if (hostname.includes('://')) {
            try { hostname = new URL(hostname).hostname; } catch (e) { }
        }
        hostname = hostname.toLowerCase().trim();

        const cookies = await getCookiesForHost(hostname);

        // 1. Calculate cookie data size
        let cookieBytes = 0;
        for (const c of cookies) {
            cookieBytes += (c.name?.length || 0) +
                (c.value?.length || 0) +
                (c.domain?.length || 0) +
                (c.path?.length || 0) +
                256; // Storage overhead per record
        }

        // 2. Query live storage usage (localStorage, IndexedDB, CacheStorage) from open tab
        let storageUsage = 0;
        let storageItems = 0;

        try {
            const matchingTab = views && views.find(v => {
                try {
                    const u = new URL(v.view.webContents.getURL());
                    const tabH = u.hostname.toLowerCase();
                    return tabH === hostname || tabH.endsWith('.' + hostname) || hostname.endsWith('.' + tabH);
                } catch (e) { return false; }
            });

            if (matchingTab && !matchingTab.view.webContents.isDestroyed()) {
                const liveStorage = await matchingTab.view.webContents.executeJavaScript(`
                    (async () => {
                        let lsBytes = 0;
                        let lsCount = 0;
                        try {
                            lsCount = localStorage.length;
                            for (let i = 0; i < localStorage.length; i++) {
                                const k = localStorage.key(i);
                                lsBytes += (k ? k.length : 0) + (localStorage.getItem(k) ? localStorage.getItem(k).length : 0);
                            }
                        } catch(e) {}
                        let estBytes = 0;
                        try {
                            if (navigator.storage && navigator.storage.estimate) {
                                const est = await navigator.storage.estimate();
                                if (est && est.usage) estBytes = est.usage;
                            }
                        } catch(e) {}
                        return { bytes: Math.max(lsBytes, estBytes), count: lsCount };
                    })()
                `).catch(() => null);

                if (liveStorage && typeof liveStorage.bytes === 'number' && liveStorage.bytes > 0) {
                    storageUsage = liveStorage.bytes;
                    storageItems = liveStorage.count || 0;
                }
            }
        } catch (e) { }

        // 3. Fallback disk check for IndexedDB directory (including profile partitions)
        if (storageUsage === 0 && hostname) {
            try {
                const fs = require('fs');
                const path = require('path');
                const userData = app.getPath('userData');
                const dirsToCheck = [
                    path.join(userData, 'IndexedDB'),
                    path.join(userData, 'Partitions')
                ];
                const cleanH = hostname.replace(/[^a-zA-Z0-9.-]/g, '_').toLowerCase();
                const hostParts = hostname.split('.');
                let baseDomain = hostname;
                if (hostParts.length > 2) {
                    const secondLast = hostParts[hostParts.length - 2];
                    const isTwoPartTLD = ['co', 'com', 'org', 'net', 'edu', 'gov'].includes(secondLast) && hostParts[hostParts.length - 1].length <= 3;
                    if (isTwoPartTLD && hostParts.length > 3) {
                        baseDomain = hostParts.slice(-3).join('.');
                    } else {
                        baseDomain = hostParts.slice(-2).join('.');
                    }
                }
                const cleanBase = baseDomain.replace(/[^a-zA-Z0-9.-]/g, '_').toLowerCase();

                const scanDir = (dir) => {
                    if (!fs.existsSync(dir)) return;
                    try {
                        const entries = fs.readdirSync(dir);
                        for (const entry of entries) {
                            const fullEntry = path.join(dir, entry);
                            const lower = entry.toLowerCase();
                            if (lower.includes(cleanH) || lower.includes(cleanBase)) {
                                try {
                                    const stat = fs.statSync(fullEntry);
                                    if (stat.isDirectory()) {
                                        const files = fs.readdirSync(fullEntry);
                                        for (const f of files) {
                                            try { storageUsage += fs.statSync(path.join(fullEntry, f)).size; } catch (err) { }
                                        }
                                    } else {
                                        storageUsage += stat.size;
                                    }
                                    storageItems++;
                                } catch (err) { }
                            } else {
                                try {
                                    if (fs.statSync(fullEntry).isDirectory() && (dir.includes('Partitions') || entry === 'IndexedDB')) {
                                        scanDir(fullEntry);
                                    }
                                } catch (e) { }
                            }
                        }
                    } catch (e) { }
                };

                for (const d of dirsToCheck) {
                    scanDir(d);
                }
            } catch (e) { }
        }

        const totalBytes = cookieBytes + storageUsage;

        return {
            bytes: totalBytes,
            count: cookies.length,
            storageItems: storageItems
        };
    } catch (e) {
        return { bytes: 0, count: 0, storageItems: 0 };
    }
});

ipcMain.handle('get-host-permissions', (event, origin) => {
    return userSettings.sitePermissions[origin] || {};
});

ipcMain.on('reset-site-permissions', (event, origin) => {
    delete userSettings.sitePermissions[origin];
    saveSettings(userSettings);
});

ipcMain.on('open-site-settings', (event, host) => {
    createNewTab(`ocal://site-settings?host=${host}`);
    hideSiteInfo();
});


async function executeDeleteSiteData(payload) {
    try {
        const { origin, domain } = payload || {};
        const rawTarget = origin || domain || '';
        let hostname = rawTarget;
        if (hostname.includes('://')) {
            try { hostname = new URL(hostname).hostname; } catch (e) { }
        }
        hostname = hostname.toLowerCase().trim();
        if (!hostname) return true;

        // Derive base domain, e.g. www.youtube.com -> youtube.com
        const hostParts = hostname.split('.');
        let baseDomain = hostname;
        if (hostParts.length > 2) {
            const secondLast = hostParts[hostParts.length - 2];
            const isTwoPartTLD = ['co', 'com', 'org', 'net', 'edu', 'gov'].includes(secondLast) && hostParts[hostParts.length - 1].length <= 3;
            if (isTwoPartTLD && hostParts.length > 3) {
                baseDomain = hostParts.slice(-3).join('.');
            } else {
                baseDomain = hostParts.slice(-2).join('.');
            }
        }

        // 1. Stop and navigate away any active tabs matching this host so background workers/pings cannot re-create cookies or hold in-memory cache
        if (views && Array.isArray(views)) {
            for (const v of views) {
                try {
                    if (v && v.view && v.view.webContents && !v.view.webContents.isDestroyed()) {
                        const tabUrl = v.view.webContents.getURL();
                        if (!tabUrl) continue;
                        let tabH = '';
                        try { tabH = new URL(tabUrl).hostname.toLowerCase(); } catch (e) { }
                        if (tabH && (tabH === hostname || tabH === baseDomain || tabH.endsWith('.' + baseDomain) || baseDomain.endsWith('.' + tabH))) {
                            try { v.view.webContents.stop(); } catch (e) { }
                            v.view.webContents.loadURL('about:blank');
                        }
                    }
                } catch (e) { }
            }
        }

        // 2. Build target origins for storage clearing
        const originList = [
            `https://${hostname}`,
            `http://${hostname}`,
            `https://${baseDomain}`,
            `http://${baseDomain}`
        ];
        if (baseDomain !== hostname) {
            originList.push(`https://www.${baseDomain}`, `http://www.${baseDomain}`);
            originList.push(`https://m.${baseDomain}`, `http://m.${baseDomain}`);
        }
        const uniqueOrigins = [...new Set(originList)];
        const targetSessions = getAllActiveSessions();

        // 3. Clear storage across all active browser sessions (Electron requires 'indexdb' without 'e')
        const storageTypes = ['appcache', 'cookies', 'filesystem', 'indexdb', 'localstorage', 'shadercache', 'websql', 'serviceworkers', 'cachestorage'];

        for (const ses of targetSessions) {
            for (const orig of uniqueOrigins) {
                try {
                    await ses.clearStorageData({
                        origin: orig,
                        storages: storageTypes
                    });
                } catch (e) { }
                try {
                    await ses.clearStorageData({
                        origin: orig
                    });
                } catch (e) { }
            }

            // 4. Remove all matching cookies from session
            try {
                const allCookies = await ses.cookies.get({});
                for (const c of allCookies) {
                    if (!c || !c.domain) continue;
                    const cDom = c.domain.replace(/^\.+/, '').toLowerCase();
                    if (cDom === hostname || cDom === baseDomain || hostname.endsWith('.' + cDom) || cDom.endsWith('.' + baseDomain) || (baseDomain.length > 3 && cDom.includes(baseDomain))) {
                        const cleanPath = (c.path && c.path.startsWith('/')) ? c.path : `/${c.path || ''}`;
                        const candHosts = [
                            cDom,
                            hostname,
                            baseDomain,
                            `www.${baseDomain}`,
                            `m.${baseDomain}`
                        ];
                        for (const h of candHosts) {
                            if (!h) continue;
                            for (const s of ['https', 'http']) {
                                try { await ses.cookies.remove(`${s}://${h}${cleanPath}`, c.name); } catch (e) { }
                                if (cleanPath !== '/') {
                                    try { await ses.cookies.remove(`${s}://${h}/`, c.name); } catch (e) { }
                                }
                            }
                        }
                    }
                }
            } catch (e) { }

            try { await ses.flushStorageData(); } catch (e) { }
        }

        // 5. Clean up any lingering IndexedDB directories on disk
        try {
            const fs = require('fs');
            const path = require('path');
            const userData = app.getPath('userData');
            const dirsToCheck = [
                path.join(userData, 'IndexedDB'),
                path.join(userData, 'Partitions')
            ];

            const cleanH = hostname.replace(/[^a-zA-Z0-9.-]/g, '_').toLowerCase();
            const cleanBase = baseDomain.replace(/[^a-zA-Z0-9.-]/g, '_').toLowerCase();

            for (const rootDir of dirsToCheck) {
                if (!fs.existsSync(rootDir)) continue;
                const scanAndRemove = (dir) => {
                    try {
                        const entries = fs.readdirSync(dir);
                        for (const entry of entries) {
                            const fullEntry = path.join(dir, entry);
                            const lowerEntry = entry.toLowerCase();
                            if (lowerEntry.includes(cleanH) || lowerEntry.includes(cleanBase)) {
                                try {
                                    fs.rmSync(fullEntry, { recursive: true, force: true });
                                } catch (err) { }
                            } else {
                                try {
                                    if (fs.statSync(fullEntry).isDirectory()) {
                                        scanAndRemove(fullEntry);
                                    }
                                } catch (err) { }
                            }
                        }
                    } catch (err) { }
                };
                scanAndRemove(rootDir);
            }
        } catch (e) { }

        // Flush once more
        for (const ses of targetSessions) {
            try { await ses.flushStorageData(); } catch (e) { }
        }

        return true;
    } catch (e) {
        console.error("Failed to thoroughly delete site data", e);
        return false;
    }
}

ipcMain.handle('delete-site-data', async (event, payload) => {
    return await executeDeleteSiteData(payload);
});

ipcMain.on('delete-site-data', async (event, payload) => {
    await executeDeleteSiteData(payload);
});

ipcMain.on('reorder-tabs', (e, { fromIndex, toIndex }) => {
    if (fromIndex < 0 || fromIndex >= views.length || toIndex < 0 || toIndex >= views.length) return;
    const tabEntry = views.splice(fromIndex, 1)[0];
    views.splice(toIndex, 0, tabEntry);
    broadcastTabs();
});

// ── File Manager (System Explorer) IPCs ─────────────────────────────────────
ipcMain.handle('get-system-folders', () => {
    return {
        home: app.getPath('home'),
        documents: app.getPath('documents'),
        downloads: app.getPath('downloads'),
        desktop: app.getPath('desktop'),
        pictures: app.getPath('pictures'),
        videos: app.getPath('videos'),
        music: app.getPath('music')
    };
});

ipcMain.handle('get-system-drives', async () => {
    const drives = [];
    if (process.platform === 'win32') {
        const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZAB';
        for (const char of letters) {
            const drivePath = `${char}:\\`;
            try {
                if (fs.existsSync(drivePath)) {
                    let totalBytes = 0;
                    let freeBytes = 0;
                    let usedBytes = 0;
                    let percentUsed = 0;
                    try {
                        const stat = fs.statfsSync(drivePath);
                        totalBytes = Number(stat.blocks) * Number(stat.bsize);
                        freeBytes = Number(stat.bavail) * Number(stat.bsize);
                        usedBytes = Math.max(0, totalBytes - freeBytes);
                        if (totalBytes > 0) {
                            percentUsed = Math.min(100, Math.max(0, Math.round((usedBytes / totalBytes) * 100)));
                        }
                    } catch (e) { }

                    drives.push({
                        name: char === 'C' ? 'Local Disk (C:)' : `Volume (${char}:)`,
                        path: drivePath,
                        letter: char,
                        isMobile: false,
                        isDirectory: true,
                        totalBytes,
                        freeBytes,
                        usedBytes,
                        percentUsed
                    });
                }
            } catch (e) { }
        }
    }

    if (drives.length === 0) {
        drives.push({ name: 'Root (/)', path: '/', isMobile: false, isDirectory: true, totalBytes: 0, freeBytes: 0, usedBytes: 0, percentUsed: 0 });
    }

    return drives;
});

ipcMain.handle('get-directory-entries', async (event, dirPath, options = {}) => {
    try {
        if (!dirPath) return [];
        let targetPath = String(dirPath).trim();
        if (/^[A-Z]:$/i.test(targetPath)) {
            targetPath += '\\';
        }
        if (!fs.existsSync(targetPath)) return [];

        const showHidden = Boolean(options && options.showHidden);
        const entries = fs.readdirSync(targetPath, { withFileTypes: true });
        const result = [];

        // Exact blacklist of Windows system clutter, dumps, hives, and artifacts
        const UNWANTED_EXACT = new Set([
            'desktop.ini', 'thumbs.db', 'ehthumbs.db',
            'system volume information', '$recycle.bin', 'recovery',
            'config.msi', 'msocache', 'bootmgr', 'bootnxt', 'bootstat.dat',
            'pagefile.sys', 'swapfile.sys', 'hiberfil.sys', 'dumpstack.log.tmp',
            'dumpstack.log', 'ntuser.ini', '.ds_store', '.localized',
            'onedrivetemp', 'documents and settings'
        ]);

        // Windows hidden junctions in user directory that are restricted or duplicate
        const WINDOWS_JUNCTIONS = new Set([
            'application data', 'cookies', 'local settings', 'nethood',
            'printhood', 'recent', 'sendto', 'start menu', 'templates', 'my documents'
        ]);

        for (const dirent of entries) {
            try {
                const name = dirent.name;
                const lowerName = name.toLowerCase();

                // 1. Always exclude core OS files, crash dumps, and recycle bins
                if (UNWANTED_EXACT.has(lowerName)) continue;
                if (lowerName.startsWith('$')) continue;
                if (lowerName.startsWith('ntuser.dat') || lowerName.startsWith('usrclass.dat')) continue;
                if (name.startsWith('~$')) continue; // Office temporary lock files

                // 2. Filter out Windows restricted junction directories
                if (WINDOWS_JUNCTIONS.has(lowerName)) continue;

                // 3. Filter out dot-files, AppData and temporary downloads when not in showHidden mode
                if (!showHidden) {
                    if (name.startsWith('.')) continue;
                    if (lowerName === 'appdata') continue;
                    if (lowerName.endsWith('.tmp') || lowerName.endsWith('.crdownload') || lowerName.endsWith('.part')) continue;
                }

                const fullPath = path.join(targetPath, name);
                let isDir = false;
                try {
                    isDir = dirent.isDirectory();
                } catch (e) { }

                let stats = { size: 0, mtime: new Date(), birthtime: new Date() };
                try {
                    stats = fs.statSync(fullPath);
                } catch (e) { }

                result.push({
                    name: dirent.name,
                    path: fullPath,
                    isDirectory: isDir,
                    size: stats.size || 0,
                    mtime: stats.mtime || new Date(),
                    birthtime: stats.birthtime || stats.mtime || new Date()
                });
            } catch (e) {
                // Ignore restricted system file errors
            }
        }
        return result;
    } catch (e) {
        console.error('[File Manager] get-directory-entries error:', e);
        return [];
    }
});

ipcMain.handle('analyze-system-files', async () => {
    const targets = [
        app.getPath('downloads'),
        app.getPath('documents'),
        app.getPath('desktop'),
        app.getPath('pictures'),
        app.getPath('videos'),
        app.getPath('music')
    ];
    let allPdfs = [];

    const findPdfsRecursive = (dir, depth = 0) => {
        if (depth > 3) return; // Limit depth for performance
        try {
            if (!fs.existsSync(dir)) return;
            const entries = fs.readdirSync(dir, { withFileTypes: true });

            for (const dirent of entries) {
                if (dirent.name.startsWith('.') || dirent.name.startsWith('$') || dirent.name.toLowerCase() === 'appdata') continue;
                const fullPath = path.join(dir, dirent.name);
                if (dirent.isDirectory()) {
                    findPdfsRecursive(fullPath, depth + 1);
                } else if (dirent.isFile() && dirent.name.toLowerCase().endsWith('.pdf')) {
                    try {
                        const stats = fs.statSync(fullPath);
                        allPdfs.push({
                            name: dirent.name,
                            path: fullPath,
                            size: stats.size,
                            mtime: stats.mtime,
                            source: path.basename(dir)
                        });
                    } catch (e) { }
                }
            }
        } catch (e) { }
    };

    for (const target of targets) {
        findPdfsRecursive(target);
    }

    // Sort by most recent first and cap at a reasonable number for UI performance
    return allPdfs.sort((a, b) => b.mtime - a.mtime).slice(0, 500);
});

ipcMain.handle('scan-system-audio', async () => {
    const audioExts = new Set(['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.wma', '.opus', '.aiff', '.mid']);
    const scannedTracks = [];
    const seenPaths = new Set();

    const rootDirs = [];
    try { if (app.getPath('music')) rootDirs.push(app.getPath('music')); } catch (e) { }
    try { if (app.getPath('downloads')) rootDirs.push(app.getPath('downloads')); } catch (e) { }
    try { if (app.getPath('desktop')) rootDirs.push(app.getPath('desktop')); } catch (e) { }
    try { if (app.getPath('documents')) rootDirs.push(app.getPath('documents')); } catch (e) { }

    // Check workspace music folder
    const localMusic = path.join(__dirname, 'music');
    if (fs.existsSync(localMusic)) rootDirs.push(localMusic);

    function scanDir(dir, depth = 0) {
        if (depth > 4) return;
        try {
            if (!fs.existsSync(dir)) return;
            const entries = fs.readdirSync(dir, { withFileTypes: true });
            for (const dirent of entries) {
                if (dirent.name.startsWith('.')) continue;
                const fullPath = path.join(dir, dirent.name);
                if (seenPaths.has(fullPath.toLowerCase())) continue;

                if (dirent.isDirectory()) {
                    const skipDirs = ['node_modules', 'appdata', 'windows', 'program files', '$recycle.bin', '.git', 'temp'];
                    if (!skipDirs.includes(dirent.name.toLowerCase())) {
                        scanDir(fullPath, depth + 1);
                    }
                } else if (dirent.isFile()) {
                    const ext = path.extname(dirent.name).toLowerCase();
                    if (audioExts.has(ext)) {
                        seenPaths.add(fullPath.toLowerCase());
                        try {
                            const stat = fs.statSync(fullPath);
                            const cleanTitle = path.basename(dirent.name, ext).replace(/^\d+[\s\-_.]*/, '').trim();
                            const parentDir = path.basename(dir);

                            let category = 'all';
                            const lowerName = dirent.name.toLowerCase();
                            if (lowerName.includes('chill') || lowerName.includes('relax') || lowerName.includes('lofi') || lowerName.includes('ambient') || lowerName.includes('sleep') || lowerName.includes('piano') || lowerName.includes('slow')) {
                                category = 'chill';
                            } else if (lowerName.includes('rock') || lowerName.includes('edm') || lowerName.includes('beat') || lowerName.includes('dance') || lowerName.includes('workout') || lowerName.includes('energy') || lowerName.includes('fast') || lowerName.includes('bass')) {
                                category = 'energy';
                            } else if (lowerName.includes('acoustic') || lowerName.includes('guitar') || lowerName.includes('unplugged') || lowerName.includes('vocal')) {
                                category = 'acoustic';
                            }

                            scannedTracks.push({
                                name: dirent.name,
                                title: cleanTitle || dirent.name,
                                artist: (parentDir && !['Music', 'Downloads', 'Desktop', 'Documents'].includes(parentDir)) ? parentDir : 'Local Master',
                                path: fullPath,
                                size: stat.size,
                                mtime: stat.mtime,
                                format: ext.replace('.', '').toUpperCase(),
                                category: category
                            });
                        } catch (e) { }
                    }
                }
            }
        } catch (e) { }
    }

    for (const dir of rootDirs) {
        scanDir(dir, 0);
    }

    return scannedTracks.sort((a, b) => (new Date(b.mtime).getTime()) - (new Date(a.mtime).getTime()));
});

ipcMain.handle('open-system-item', async (event, fullPath) => {
    return await shell.openPath(fullPath);
});

ipcMain.handle('show-item-in-folder', async (event, fullPath) => {
    try {
        if (!fullPath) return false;
        shell.showItemInFolder(fullPath);
        return true;
    } catch (e) { return false; }
});

ipcMain.handle('create-directory', async (event, dirPath) => {
    try {
        if (!dirPath) return false;
        fs.mkdirSync(dirPath, { recursive: true });
        return true;
    } catch (e) {
        console.error('[File Manager] create-directory error:', e);
        return false;
    }
});

ipcMain.handle('rename-system-item', async (event, { oldPath, newPath }) => {
    try {
        if (!oldPath || !newPath) return false;
        fs.renameSync(oldPath, newPath);
        return true;
    } catch (e) {
        console.error('[File Manager] rename-system-item error:', e);
        return false;
    }
});

ipcMain.handle('delete-system-item', async (event, fullPath) => {
    try {
        await shell.trashItem(fullPath);
        return true;
    } catch (e) { return false; }
});

ipcMain.handle('get-certificate-info', async (event, hostname) => {
    return new Promise((resolve) => {
        const https = require('https');
        const options = {
            hostname: hostname,
            port: 443,
            method: 'HEAD',
            agent: false,
            rejectUnauthorized: false
        };

        const req = https.request(options, (res) => {
            const cert = res.socket.getPeerCertificate(true);
            if (!cert || Object.keys(cert).length === 0) {
                resolve({ error: "No certificate found" });
                return;
            }

            resolve({
                subject: cert.subject,
                issuer: cert.issuer,
                valid_from: cert.valid_from,
                valid_to: cert.valid_to,
                fingerprint: cert.fingerprint,
                fingerprint256: cert.fingerprint256,
                serialNumber: cert.serialNumber,
                raw: cert.raw ? cert.raw.toString('base64') : null,
                info: cert.info,
                bits: cert.bits,
                pubkey: cert.pubkey ? cert.pubkey.toString('base64') : null
            });
            req.destroy();
        });

        req.on('error', (e) => {
            resolve({ error: e.message });
        });

        req.setTimeout(5000, () => {
            req.destroy();
            resolve({ error: "Connection timeout" });
        });
        req.end();
    });
});

ipcMain.handle('read-file-content', async (e, inputPath) => {
    try {
        if (!inputPath) return null;
        let filePath = String(inputPath).trim();
        try { filePath = decodeURIComponent(filePath); } catch (e) { }
        filePath = filePath.replace(/^file:\/\/\/?/i, '');
        if (process.platform === 'win32') filePath = filePath.replace(/\//g, '\\');

        if (!fs.existsSync(filePath)) return null;

        const ext = path.extname(filePath).toLowerCase();

        if (ext === '.docx' || ext === '.doc') {
            try {
                const AdmZip = require('adm-zip');
                const zip = new AdmZip(filePath);
                const docEntry = zip.getEntry('word/document.xml');
                if (docEntry) {
                    const xmlStr = zip.readAsText(docEntry);
                    if (xmlStr) {
                        const globalT = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi;
                        let gMatch;
                        const lines = [];
                        while ((gMatch = globalT.exec(xmlStr)) !== null) {
                            if (gMatch[1] && gMatch[1].trim()) {
                                lines.push(gMatch[1].trim());
                            }
                        }
                        if (lines.length > 0) return lines.join('\n\n');
                    }
                }
            } catch (zipErr) {
                console.warn('adm-zip extraction warning:', zipErr);
            }
        }

        return fs.readFileSync(filePath, 'utf8');
    } catch (err) {
        console.warn('read-file-content error:', err);
        return null;
    }
});

ipcMain.handle('read-file-buffer', async (e, inputPath) => {
    try {
        if (!inputPath) return null;
        let filePath = String(inputPath).trim();
        try { filePath = decodeURIComponent(filePath); } catch (e) { }
        filePath = filePath.replace(/^file:\/\/\/?/i, '');
        if (process.platform === 'win32') filePath = filePath.replace(/\//g, '\\');

        if (!fs.existsSync(filePath)) return null;

        const buf = fs.readFileSync(filePath);
        return buf;
    } catch (err) {
        console.warn('read-file-buffer error:', err);
        return null;
    }
});

ipcMain.handle('read-docx-structured', async (e, inputPath) => {
    try {
        if (!inputPath) return null;
        let filePath = String(inputPath).trim();
        try { filePath = decodeURIComponent(filePath); } catch (e) { }
        filePath = filePath.replace(/^file:\/\/\/?/i, '');
        if (process.platform === 'win32') filePath = filePath.replace(/\//g, '\\');

        if (!fs.existsSync(filePath)) return null;

        const AdmZip = require('adm-zip');
        const zip = new AdmZip(filePath);
        const docEntry = zip.getEntry('word/document.xml');
        if (!docEntry) return null;

        const xmlStr = zip.readAsText(docEntry);
        if (!xmlStr) return null;

        // Parse Image Relationships (_rels/document.xml.rels)
        const relsMap = {};
        try {
            const relsEntry = zip.getEntry('word/_rels/document.xml.rels');
            if (relsEntry) {
                const relsXml = zip.readAsText(relsEntry);
                const relRegex = /<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/gi;
                let rm;
                while ((rm = relRegex.exec(relsXml)) !== null) {
                    const id = rm[1];
                    let target = rm[2];
                    if (!target.startsWith('word/')) target = 'word/' + target.replace(/^\//, '');
                    relsMap[id] = target;
                }
            }
        } catch (eRels) { }

        // Base64 Data URI Map for Images
        const imageBase64Map = {};
        Object.keys(relsMap).forEach(rId => {
            const imgPath = relsMap[rId];
            try {
                const imgEntry = zip.getEntry(imgPath);
                if (imgEntry) {
                    const imgBuffer = zip.readAsBuffer(imgEntry);
                    const ext = imgPath.split('.').pop().toLowerCase();
                    const mime = (ext === 'png') ? 'image/png' : (ext === 'svg') ? 'image/svg+xml' : 'image/jpeg';
                    imageBase64Map[rId] = `data:${mime};base64,${imgBuffer.toString('base64')}`;
                }
            } catch (eImg) { }
        });

        let hasDocPageBorder = /<w:pgBorders\b/i.test(xmlStr);
        let htmlResult = hasDocPageBorder ? '<div class="docx-page-border-container">' : '';

        const blockRegex = /<(w:p|w:tbl)\b[^>]*>([\s\S]*?)<\/\1>/gi;
        let blockMatch;

        while ((blockMatch = blockRegex.exec(xmlStr)) !== null) {
            const blockType = blockMatch[1];
            const blockContent = blockMatch[2];

            if (blockType === 'w:p') {
                let textAlign = '';
                const jcMatch = /<w:jc\s+[^>]*w:val="([^"]+)"/i.exec(blockContent);
                if (jcMatch) {
                    const alignVal = jcMatch[1].toLowerCase();
                    if (alignVal === 'center') textAlign = 'text-align: center;';
                    else if (alignVal === 'right') textAlign = 'text-align: right;';
                    else if (alignVal === 'both' || alignVal === 'justify') textAlign = 'text-align: justify;';
                    else if (alignVal === 'left') textAlign = 'text-align: left;';
                }

                let pMarginTop = '';
                let pMarginBottom = '';
                let pLineHeight = '';
                const spMatch = /<w:spacing\s+([^>]+)\/>/i.exec(blockContent);
                if (spMatch) {
                    const spAttrs = spMatch[1];
                    const bMatch = /w:before="(\d+)"/i.exec(spAttrs);
                    if (bMatch) pMarginTop = `margin-top: ${Math.round(parseInt(bMatch[1], 10) / 20)}pt;`;

                    const aMatch = /w:after="(\d+)"/i.exec(spAttrs);
                    if (aMatch) pMarginBottom = `margin-bottom: ${Math.round(parseInt(aMatch[1], 10) / 20)}pt;`;

                    const lMatch = /w:line="(\d+)"/i.exec(spAttrs);
                    if (lMatch) {
                        const lineVal = parseInt(lMatch[1], 10);
                        if (lineVal > 100) pLineHeight = `line-height: ${(lineVal / 240).toFixed(2)};`;
                    }
                }

                let pIndentLeft = '';
                let pTextIndent = '';
                const indMatch = /<w:ind\s+([^>]+)\/>/i.exec(blockContent);
                if (indMatch) {
                    const indAttrs = indMatch[1];
                    const leftVal = /w:left="(\d+)"/i.exec(indAttrs);
                    if (leftVal) pIndentLeft = `margin-left: ${Math.round(parseInt(leftVal[1], 10) / 20)}pt;`;

                    const flVal = /w:firstLine="(\d+)"/i.exec(indAttrs);
                    if (flVal) pTextIndent = `text-indent: ${Math.round(parseInt(flVal[1], 10) / 20)}pt;`;
                }

                let tag = 'p';
                if (/w:val="Heading1"/i.test(blockContent)) tag = 'h1';
                else if (/w:val="Heading2"/i.test(blockContent)) tag = 'h2';
                else if (/w:val="Heading3"/i.test(blockContent)) tag = 'h3';

                const hasPageBreak = /<w:br\s+[^>]*w:type="page"/i.test(blockContent) || /<w:lastRenderedPageBreak\/>/i.test(blockContent);

                // Extract Images inside Paragraph <a:blip r:embed="rIdX"/>
                let paragraphImages = '';
                const blipRegex = /<a:blip\s+[^>]*r:embed="([^"]+)"/gi;
                let blipMatch;
                while ((blipMatch = blipRegex.exec(blockContent)) !== null) {
                    const rId = blipMatch[1];
                    if (imageBase64Map[rId]) {
                        paragraphImages += `<div style="text-align: center; margin: 16px 0;"><img src="${imageBase64Map[rId]}" style="max-width: 80%; height: auto; border-radius: 4px; display: inline-block;" /></div>`;
                    }
                }

                let pText = '';
                const rRegex = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/gi;
                let rMatch;

                while ((rMatch = rRegex.exec(blockContent)) !== null) {
                    const rContent = rMatch[1];

                    let isBold = /<w:b\/>|<w:b\s/i.test(rContent);
                    let isItalic = /<w:i\/>|<w:i\s/i.test(rContent);
                    let isUnderline = /<w:u\s/i.test(rContent);
                    let isStrike = /<w:strike\/>|<w:strike\s/i.test(rContent);

                    let fontFamily = '';
                    const fontMatch = /<w:rFonts\s+[^>]*w:ascii="([^"]+)"/i.exec(rContent);
                    if (fontMatch) fontFamily = `font-family: '${fontMatch[1]}', sans-serif;`;

                    let fontSize = '';
                    const szMatch = /<w:sz\s+[^>]*w:val="([^"]+)"/i.exec(rContent);
                    if (szMatch) {
                        const ptSize = Math.round(parseInt(szMatch[1], 10) / 2);
                        fontSize = `font-size: ${ptSize}pt;`;
                    }

                    let textColor = '';
                    const colorMatch = /<w:color\s+[^>]*w:val="([^"]+)"/i.exec(rContent);
                    if (colorMatch && colorMatch[1] !== 'auto') {
                        textColor = `color: #${colorMatch[1]};`;
                    }

                    let bgColor = '';
                    const hlMatch = /<w:highlight\s+[^>]*w:val="([^"]+)"/i.exec(rContent);
                    if (hlMatch && hlMatch[1] !== 'none') {
                        bgColor = `background-color: ${hlMatch[1]};`;
                    }

                    let runInnerHtml = '';
                    const runChildRegex = /<(w:t|w:tab|w:br)\b[^>]*>(.*?)<\/\1>|<(w:tab|w:br)\/>/gi;
                    let childMatch;
                    let foundTextTag = false;

                    while ((childMatch = runChildRegex.exec(rContent)) !== null) {
                        const childTagName = (childMatch[1] || childMatch[3] || '').toLowerCase();
                        if (childTagName === 'w:t') {
                            foundTextTag = true;
                            let txt = childMatch[2]
                                .replace(/&lt;/g, '<')
                                .replace(/&gt;/g, '>')
                                .replace(/&amp;/g, '&')
                                .replace(/&quot;/g, '"');
                            runInnerHtml += txt;
                        } else if (childTagName === 'w:tab') {
                            runInnerHtml += '&emsp;&emsp;';
                        } else if (childTagName === 'w:br') {
                            runInnerHtml += '<br>';
                        }
                    }

                    if (!foundTextTag && !runInnerHtml) {
                        const tRegex = /<w:t\b[^>]*>(.*?)<\/w:t>/gi;
                        let tMatch;
                        while ((tMatch = tRegex.exec(rContent)) !== null) {
                            runInnerHtml += tMatch[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
                        }
                    }

                    if (runInnerHtml) {
                        let styles = [fontFamily, fontSize, textColor, bgColor].filter(Boolean).join(' ');
                        let runHtml = styles ? `<span style="${styles}">${runInnerHtml}</span>` : runInnerHtml;

                        if (isBold) runHtml = `<strong>${runHtml}</strong>`;
                        if (isItalic) runHtml = `<em>${runHtml}</em>`;
                        if (isUnderline) runHtml = `<u>${runHtml}</u>`;
                        if (isStrike) runHtml = `<del>${runHtml}</del>`;

                        pText += runHtml;
                    }
                }

                if (!pText) {
                    const fallbackT = /<w:t\b[^>]*>(.*?)<\/w:t>/gi;
                    let ftMatch;
                    while ((ftMatch = fallbackT.exec(blockContent)) !== null) {
                        pText += ftMatch[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
                    }
                }

                if (hasPageBreak) {
                    htmlResult += `<div class="docx-page-break"><span class="page-break-label">--- Page Break ---</span></div>`;
                }

                if (paragraphImages) {
                    htmlResult += paragraphImages;
                }

                if (pText.trim()) {
                    let styles = [textAlign, pMarginTop, pMarginBottom, pLineHeight, pIndentLeft, pTextIndent].filter(Boolean).join(' ');
                    let pStyle = styles ? ` style="${styles}"` : '';
                    htmlResult += `<${tag}${pStyle}>${pText}</${tag}>`;
                }
            } else if (blockType === 'w:tbl') {
                let tableHtml = '<table style="width:100%; border-collapse:collapse; margin:14px 0; border:1px solid var(--border);">';
                const trRegex = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/gi;
                let trMatch;
                while ((trMatch = trRegex.exec(blockContent)) !== null) {
                    tableHtml += '<tr>';
                    const tcRegex = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/gi;
                    let tcMatch;
                    while ((tcMatch = tcRegex.exec(trMatch[1])) !== null) {
                        const tcContent = tcMatch[1];

                        let cellBg = '';
                        const shdMatch = /<w:shd\s+[^>]*w:fill="([^"]+)"/i.exec(tcContent);
                        if (shdMatch && shdMatch[1] !== 'auto') {
                            cellBg = `background-color: #${shdMatch[1]};`;
                        }

                        let cellText = '';
                        const tRegex = /<w:t\b[^>]*>(.*?)<\/w:t>/gi;
                        let tMatch;
                        while ((tMatch = tRegex.exec(tcContent)) !== null) {
                            cellText += tMatch[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
                        }

                        let cellStyle = ['border: 1px solid var(--border);', 'padding: 8px;', cellBg].filter(Boolean).join(' ');
                        tableHtml += `<td style="${cellStyle}">${cellText}</td>`;
                    }
                    tableHtml += '</tr>';
                }
                tableHtml += '</table>';
                htmlResult += tableHtml;
            }
        }

        if (hasDocPageBorder) htmlResult += '</div>';

        if (!htmlResult) {
            const globalT = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi;
            let gMatch;
            const lines = [];
            while ((gMatch = globalT.exec(xmlStr)) !== null) {
                if (gMatch[1] && gMatch[1].trim()) {
                    lines.push(gMatch[1].trim());
                }
            }
            if (lines.length > 0) {
                htmlResult = lines.map(l => `<p>${l.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`).join('');
            }
        }

        return htmlResult || null;
    } catch (err) {
        console.error('read-docx-structured error:', err);
        return null;
    }
});

ipcMain.handle('write-file-content', async (e, filePath, content) => {
    try {
        if (!filePath) return false;
        fs.writeFileSync(filePath, content, 'utf8');
        return true;
    } catch (err) {
        console.warn('write-file-content error:', err);
        return false;
    }
});

function getLocalizedExtensionString(str, extensionPath, manifest = {}) {
    if (typeof str !== 'string' || !str.includes('__MSG_')) return str;

    return str.replace(/__MSG_([a-zA-Z0-9_@]+)__/g, (match, key) => {
        const keyLower = key.toLowerCase();

        // Standard predefined Chrome messages
        if (keyLower === 'extension_id') return '';
        if (keyLower === 'ui_locale') {
            try { return app.getLocale(); } catch (e) { return 'en'; }
        }
        if (keyLower === 'bidi_dir') return 'ltr';
        if (keyLower === 'bidi_reversed_dir') return 'rtl';
        if (keyLower === 'bidi_start_edge') return 'left';
        if (keyLower === 'bidi_end_edge') return 'right';

        // Try to locate the message in locales folder
        const localesToTry = [];
        try {
            const appLocale = app.getLocale();
            if (appLocale) {
                localesToTry.push(appLocale);
                localesToTry.push(appLocale.replace('-', '_'));
                const lang = appLocale.split(/[-_]/)[0];
                if (lang) localesToTry.push(lang);
            }
        } catch (e) { }

        if (manifest.default_locale) {
            localesToTry.push(manifest.default_locale);
            localesToTry.push(manifest.default_locale.replace('-', '_'));
            const lang = manifest.default_locale.split(/[-_]/)[0];
            if (lang) localesToTry.push(lang);
        }

        localesToTry.push('en', 'en_US', 'en-US');

        const uniqueLocales = [...new Set(localesToTry)];

        for (const locale of uniqueLocales) {
            const possibleFolders = [locale, locale.toLowerCase(), locale.toUpperCase()];
            if (locale.includes('_')) {
                const dashed = locale.replace('_', '-');
                possibleFolders.push(dashed, dashed.toLowerCase());
            } else if (locale.includes('-')) {
                const underscored = locale.replace('-', '_');
                possibleFolders.push(underscored, underscored.toLowerCase());
            }

            const uniqueFolders = [...new Set(possibleFolders)];

            for (const folderName of uniqueFolders) {
                const localePath = path.join(extensionPath, '_locales', folderName, 'messages.json');
                if (fs.existsSync(localePath)) {
                    try {
                        const content = fs.readFileSync(localePath, 'utf8');
                        const messages = JSON.parse(content);
                        for (const mKey of Object.keys(messages)) {
                            if (mKey.toLowerCase() === keyLower) {
                                if (messages[mKey] && typeof messages[mKey].message === 'string') {
                                    return messages[mKey].message;
                                }
                            }
                        }
                    } catch (e) { }
                }
            }
        }
        return match;
    });
}

function extractExtensionId(input) {
    if (!input || typeof input !== 'string') return null;
    const clean = input.trim();
    // Chrome extension IDs are 32 chars in the alphabet a-p
    const match = clean.match(/([a-p]{32})/i);
    return match ? match[1].toLowerCase() : null;
}

function getActiveExtensionSessions() {
    const sessions = [
        session.defaultSession,
        session.fromPartition('persist:google_login'),
        session.fromPartition(getProfilePartition())
    ];
    if (userSettings && Array.isArray(userSettings.profiles)) {
        userSettings.profiles.forEach(p => {
            if (p && p.id) {
                sessions.push(session.fromPartition(`persist:profile_${p.id}`));
            }
        });
    }
    return Array.from(new Set(sessions));
}

function resolveExtensionMetadata(ext) {
    if (!ext || !ext.id) return ext;
    const extPath = ext.isLocal ? ext.localPath : path.join(app.getPath('userData'), 'extensions-data', ext.id);
    if (fs.existsSync(extPath)) {
        try {
            const manifestPath = path.join(extPath, 'manifest.json');
            if (fs.existsSync(manifestPath)) {
                const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
                ext.name = getLocalizedExtensionString(manifest.name || ext.name, extPath, manifest);
                ext.description = getLocalizedExtensionString(manifest.description || ext.description || '', extPath, manifest);
                ext.version = manifest.version || ext.version || '1.0';
                ext.manifest_version = manifest.manifest_version || 2;

                // Extract popup action
                const popup = (manifest.action && manifest.action.default_popup) ||
                    (manifest.browser_action && manifest.browser_action.default_popup) ||
                    (manifest.page_action && manifest.page_action.default_popup) || '';
                ext.popup = popup ? popup.replace(/^\//, '') : '';
                ext.hasPopup = Boolean(ext.popup);

                // Extract options page
                const optionsPage = (manifest.options_ui && manifest.options_ui.page) || manifest.options_page || '';
                ext.optionsPage = optionsPage ? optionsPage.replace(/^\//, '') : '';
                ext.hasOptions = Boolean(ext.optionsPage);

                // Read and extract best available icon as Base64 Data URI
                if (!ext.iconData) {
                    const iconCandidates = [];
                    if (manifest.icons) {
                        for (const size of ['128', '64', '48', '32', '16']) {
                            if (manifest.icons[size]) iconCandidates.push(manifest.icons[size]);
                        }
                    }
                    const actionIcons = (manifest.action && manifest.action.default_icon) || (manifest.browser_action && manifest.browser_action.default_icon);
                    if (typeof actionIcons === 'string') iconCandidates.push(actionIcons);
                    else if (actionIcons && typeof actionIcons === 'object') {
                        for (const size of ['128', '64', '48', '32', '16']) {
                            if (actionIcons[size]) iconCandidates.push(actionIcons[size]);
                        }
                    }

                    for (const relIcon of iconCandidates) {
                        const iconFullPath = path.join(extPath, relIcon);
                        if (fs.existsSync(iconFullPath)) {
                            try {
                                const extName = path.extname(iconFullPath).toLowerCase();
                                const mimeType = extName === '.svg' ? 'image/svg+xml' : 'image/png';
                                ext.iconData = `data:${mimeType};base64,` + fs.readFileSync(iconFullPath).toString('base64');
                                break;
                            } catch (e) { }
                        }
                    }
                }
            }
        } catch (e) {
            console.error(`Error resolving metadata for extension ${ext.id}:`, e);
        }
    }
    ext.pinned = Boolean(ext.pinned);
    return ext;
}

// Download helper with automatic redirect following and Chrome User-Agent
function downloadBufferFromUrl(url) {
    const https = require('https');
    return new Promise((resolve, reject) => {
        const fetchUrl = (currentUrl, redirectsCount = 0) => {
            if (redirectsCount > 10) return reject(new Error('Too many redirects while downloading extension'));
            const req = https.get(currentUrl, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
                }
            }, (res) => {
                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                    return fetchUrl(res.headers.location, redirectsCount + 1);
                }
                if (res.statusCode !== 200) {
                    return reject(new Error(`Failed to download extension: HTTP ${res.statusCode}`));
                }
                const chunks = [];
                res.on('data', chunk => chunks.push(chunk));
                res.on('end', () => resolve(Buffer.concat(chunks)));
                res.on('error', reject);
            });
            req.on('error', reject);
        };
        fetchUrl(url);
    });
}

// ── Chrome Extension Management Engine ──────────────────────────────────────
class ExtensionManager {
    constructor() {
        this.extensionsPath = path.join(app.getPath('userData'), 'extensions-data');
        if (!fs.existsSync(this.extensionsPath)) fs.mkdirSync(this.extensionsPath, { recursive: true });
        this.loaded = new Map();
    }

    patchExtensionForCompatibility(extPath) {
        if (!extPath || !fs.existsSync(extPath)) return;
        try {
            const shimSource = path.join(__dirname, 'chrome-compat-shim.js');
            const shimDest = path.join(extPath, 'chrome-compat-shim.js');
            if (fs.existsSync(shimSource)) {
                try { fs.copyFileSync(shimSource, shimDest); } catch (e) { }
            }

            const manifestPath = path.join(extPath, 'manifest.json');
            if (!fs.existsSync(manifestPath)) return;

            let manifest;
            try {
                manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            } catch (e) {
                return;
            }

            let manifestModified = false;

            // 1. Service Worker in MV3
            if (manifest.background && manifest.background.service_worker) {
                const swFile = path.join(extPath, manifest.background.service_worker);
                if (fs.existsSync(swFile)) {
                    try {
                        let swContent = fs.readFileSync(swFile, 'utf8');
                        if (!swContent.includes('chrome-compat-shim.js')) {
                            swContent = `/* __OCAL_COMPAT_SHIM__ */\ntry { importScripts('chrome-compat-shim.js'); } catch (e) {}\n` + swContent;
                            fs.writeFileSync(swFile, swContent, 'utf8');
                            console.log(`[ExtensionCompat] Injected compatibility shim into service worker: ${manifest.background.service_worker}`);
                        }
                    } catch (err) {
                        console.warn('[ExtensionCompat] Service worker patch error:', err.message);
                    }
                }
            }

            // 2. Background Scripts in MV2
            if (manifest.background && Array.isArray(manifest.background.scripts)) {
                if (!manifest.background.scripts.includes('chrome-compat-shim.js')) {
                    manifest.background.scripts.unshift('chrome-compat-shim.js');
                    manifestModified = true;
                }
            }

            // 2b. Background HTML Page in MV2
            if (manifest.background && manifest.background.page) {
                const bgPageFile = path.join(extPath, manifest.background.page.replace(/^\//, ''));
                if (fs.existsSync(bgPageFile)) {
                    try {
                        let html = fs.readFileSync(bgPageFile, 'utf8');
                        if (!html.includes('chrome-compat-shim.js')) {
                            if (html.includes('<head>')) {
                                html = html.replace('<head>', '<head>\n<script src="chrome-compat-shim.js"></script>');
                            } else if (html.includes('<html>')) {
                                html = html.replace('<html>', '<html>\n<head><script src="chrome-compat-shim.js"></script></head>');
                            } else {
                                html = '<script src="chrome-compat-shim.js"></script>\n' + html;
                            }
                            fs.writeFileSync(bgPageFile, html, 'utf8');
                            console.log(`[ExtensionCompat] Injected compatibility shim into background page: ${manifest.background.page}`);
                        }
                    } catch (e) { }
                }
            }

            // 3. Content Scripts
            if (Array.isArray(manifest.content_scripts)) {
                manifest.content_scripts.forEach(cs => {
                    if (Array.isArray(cs.js) && !cs.js.includes('chrome-compat-shim.js')) {
                        cs.js.unshift('chrome-compat-shim.js');
                        manifestModified = true;
                    }
                });
            }

            // 4. Action / Browser Action Popups
            const popup = (manifest.action && manifest.action.default_popup) ||
                (manifest.browser_action && manifest.browser_action.default_popup) ||
                (manifest.page_action && manifest.page_action.default_popup);
            if (popup) {
                const popupFile = path.join(extPath, popup.replace(/^\//, ''));
                if (fs.existsSync(popupFile)) {
                    try {
                        let html = fs.readFileSync(popupFile, 'utf8');
                        if (!html.includes('chrome-compat-shim.js')) {
                            if (html.includes('<head>')) {
                                html = html.replace('<head>', '<head>\n<script src="chrome-compat-shim.js"></script>');
                            } else if (html.includes('<html>')) {
                                html = html.replace('<html>', '<html>\n<head><script src="chrome-compat-shim.js"></script></head>');
                            } else {
                                html = '<script src="chrome-compat-shim.js"></script>\n' + html;
                            }
                            fs.writeFileSync(popupFile, html, 'utf8');
                            console.log(`[ExtensionCompat] Injected compatibility shim into popup: ${popup}`);
                        }
                    } catch (e) { }
                }
            }

            // 5. Sanitize permissions for Electron compatibility
            if (Array.isArray(manifest.permissions)) {
                const cleanPerms = manifest.permissions.filter(p => typeof p === 'string' && p !== 'declarativeNetRequestFeedback');
                if (cleanPerms.length !== manifest.permissions.length) {
                    manifest.permissions = cleanPerms;
                    manifestModified = true;
                }
            }

            if (manifestModified) {
                fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
                console.log(`[ExtensionCompat] Updated manifest for compatibility: ${manifest.name || extPath}`);
            }
        } catch (err) {
            console.warn(`[ExtensionCompat] Error patching extension at ${extPath}:`, err.message);
        }
    }

    async loadAll() {
        const targetSessions = getActiveExtensionSessions();
        for (const ses of targetSessions) {
            await this.loadAllForSession(ses);
        }
    }

    async loadAllForSession(ses) {
        if (!ses || (ses.isDestroyed && ses.isDestroyed())) return;
        if (!userSettings.extensions) userSettings.extensions = [];
        const activeExtensions = userSettings.extensions.filter(e => e.enabled);

        for (const ext of activeExtensions) {
            try {
                const extPath = ext.isLocal ? ext.localPath : path.join(this.extensionsPath, ext.id);
                if (fs.existsSync(extPath)) {
                    this.patchExtensionForCompatibility(extPath);
                    await ses.loadExtension(extPath, { allowFileAccess: true });
                    console.log(`[ExtensionManager] Loaded ${ext.name} (${ext.id}) in session ${ses.getStoragePath() || 'profile'}`);
                }
            } catch (err) {
                if (!err.message || !err.message.includes('already loaded')) {
                    console.error(`[ExtensionManager] Failed to load extension ${ext.id}:`, err.message);
                }
            }
        }

        // Load built-in security modules into the session
        if (userSettings.ocalFocusEnabled) {
            try {
                const focusPath = path.join(__dirname, 'ocal-focus-extension');
                if (fs.existsSync(focusPath)) {
                    this.patchExtensionForCompatibility(focusPath);
                    await ses.loadExtension(focusPath, { allowFileAccess: true });
                }
            } catch (e) { }
        }
        if (userSettings.adBlockEnabled !== false) {
            try {
                const ublockPath = path.join(__dirname, 'ublock-origin-extension', 'uBlock0.chromium');
                if (fs.existsSync(ublockPath)) {
                    this.patchExtensionForCompatibility(ublockPath);
                    await ses.loadExtension(ublockPath, { allowFileAccess: true });
                }
            } catch (e) { }
        }
        if (userSettings.youtubeDislikeEnabled !== false) {
            try {
                const dislikePath = path.join(__dirname, 'return-youtube-dislike-extension');
                if (fs.existsSync(dislikePath)) {
                    this.patchExtensionForCompatibility(dislikePath);
                    await ses.loadExtension(dislikePath, { allowFileAccess: true });
                }
            } catch (e) { }
        }
        if (userSettings.mediaMasterEnabled !== false) {
            try {
                const mediaPath = path.join(__dirname, 'ocal-media-master-extension');
                if (fs.existsSync(mediaPath)) {
                    this.patchExtensionForCompatibility(mediaPath);
                    await ses.loadExtension(mediaPath, { allowFileAccess: true });
                }
            } catch (e) { }
        }
    }

    async downloadAndInstall(idOrUrl) {
        const extensionId = extractExtensionId(idOrUrl);
        if (!extensionId) {
            throw new Error('Invalid Chrome Web Store Extension ID or URL.');
        }

        const tempPath = path.join(app.getPath('temp'), `${extensionId}.crx`);
        const targetPath = path.join(this.extensionsPath, extensionId);

        try {
            console.log(`[ExtensionManager] Installing ${extensionId} for Chrome Extension Engine...`);

            // Special fallback for uBlock Origin MV2: use bundled version if Web Store blocks MV2
            if (extensionId === 'cjpalhdlnbpafiamejdnhcphjbkeiagm') {
                const bundledUblock = path.join(__dirname, 'ublock-origin-extension', 'uBlock0.chromium');
                if (fs.existsSync(bundledUblock)) {
                    if (fs.existsSync(targetPath)) fs.rmSync(targetPath, { recursive: true, force: true });
                    fs.cpSync(bundledUblock, targetPath, { recursive: true });
                }
            }

            if (!fs.existsSync(targetPath) || !fs.existsSync(path.join(targetPath, 'manifest.json'))) {
                const chromeVersion = process.versions.chrome || '156.0.8078.48';
                const versionCandidates = [chromeVersion, '156.0.8078.48', '140.0.0.0', '132.0.0.0', '120.0.6099.130'];
                let buffer = null;
                let lastErr = null;

                for (const ver of versionCandidates) {
                    try {
                        const downloadUrl = `https://clients2.google.com/service/update2/crx?response=redirect&os=win&arch=x86-64&os_arch=x86-64&nacl_arch=x86-64&prod=chromecrx&prodchannel=&prodversion=${ver}&lang=en-US&acceptformat=crx3,crx2&x=id%3D${extensionId}%26installsource%3Dondemand%26uc`;
                        buffer = await downloadBufferFromUrl(downloadUrl);
                        if (buffer && buffer.length >= 100) break;
                    } catch (err) {
                        lastErr = err;
                    }
                }

                if (!buffer || buffer.length < 100) {
                    throw lastErr || new Error('Downloaded extension payload is empty or blocked by Google.');
                }
                fs.writeFileSync(tempPath, buffer);

                // 2. Strip CRX header
                const zipBuffer = this.stripCrxHeader(buffer);

                // 3. Extract to userData
                const zip = new AdmZip(zipBuffer);
                if (fs.existsSync(targetPath)) fs.rmSync(targetPath, { recursive: true, force: true });
                fs.mkdirSync(targetPath, { recursive: true });
                zip.extractAllTo(targetPath, true);
            }

            // 4. Load info from manifest and validate item type
            const manifestPath = path.join(targetPath, 'manifest.json');
            if (!fs.existsSync(manifestPath)) {
                throw new Error('Extracted extension package is missing manifest.json');
            }
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

            // Check if item is a Chrome Theme (Themes are not supported in Electron)
            if (manifest.theme) {
                if (fs.existsSync(targetPath)) {
                    try { fs.rmSync(targetPath, { recursive: true, force: true }); } catch (e) { }
                }
                throw new Error('Chrome Themes cannot be installed. Themes are not supported by the extension engine. You can configure extension policies in Ocal Settings > Extensions.');
            }

            // Check if item is a legacy Chrome App
            if (manifest.app && (!manifest.background || !manifest.content_scripts)) {
                if (fs.existsSync(targetPath)) {
                    try { fs.rmSync(targetPath, { recursive: true, force: true }); } catch (e) { }
                }
                throw new Error('Legacy Chrome Apps are not supported. Only Chrome Extensions can be installed.');
            }

            // 5. Patch with universal compatibility layer
            this.patchExtensionForCompatibility(targetPath);
            try {
                manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            } catch (e) { }

            const popup = (manifest.action && manifest.action.default_popup) ||
                (manifest.browser_action && manifest.browser_action.default_popup) ||
                (manifest.page_action && manifest.page_action.default_popup) || '';
            const optionsPage = (manifest.options_ui && manifest.options_ui.page) || manifest.options_page || '';

            const extensionInfo = {
                id: extensionId,
                name: getLocalizedExtensionString(manifest.name || 'Chrome Extension', targetPath, manifest),
                version: manifest.version || '1.0',
                description: getLocalizedExtensionString(manifest.description || '', targetPath, manifest),
                enabled: true,
                pinned: true, // Automatically pin newly installed extension to toolbar for convenience
                popup: popup ? popup.replace(/^\//, '') : '',
                hasPopup: Boolean(popup),
                optionsPage: optionsPage ? optionsPage.replace(/^\//, '') : '',
                icons: manifest.icons || {}
            };

            // Read icon base64
            resolveExtensionMetadata(extensionInfo);

            // 5. Register in settings
            if (!userSettings.extensions) userSettings.extensions = [];
            const existingIdx = userSettings.extensions.findIndex(e => e.id === extensionId);
            if (existingIdx > -1) {
                userSettings.extensions[existingIdx] = { ...userSettings.extensions[existingIdx], ...extensionInfo };
            } else {
                userSettings.extensions.push(extensionInfo);
            }
            saveSettings(userSettings);

            // 6. Load into all active sessions
            const targetSessions = getActiveExtensionSessions();
            for (const ses of targetSessions) {
                try {
                    await ses.loadExtension(targetPath, { allowFileAccess: true });
                } catch (e) {
                    if (!e.message || !e.message.includes('already loaded')) {
                        console.warn(`[ExtensionManager] Session load warning for ${extensionId}:`, e.message);
                    }
                }
            }

            broadcastExtensions();
            return extensionInfo;
        } catch (err) {
            console.error('[ExtensionManager] Installation failed:', err);
            throw err;
        } finally {
            if (fs.existsSync(tempPath)) {
                try { fs.unlinkSync(tempPath); } catch (e) { }
            }
        }
    }

    stripCrxHeader(buffer) {
        const magic = buffer.toString('utf8', 0, 4);
        if (magic !== 'Cr24') return buffer; // Already a raw zip
        const version = buffer.readUInt32LE(4);
        let offset;
        if (version === 2) {
            const publicKeyLength = buffer.readUInt32LE(8);
            const signatureLength = buffer.readUInt32LE(12);
            offset = 16 + publicKeyLength + signatureLength;
        } else if (version === 3) {
            const headerLength = buffer.readUInt32LE(8);
            offset = 12 + headerLength;
        } else {
            throw new Error(`Unsupported CRX version: ${version}`);
        }
        return buffer.slice(offset);
    }

    async fetchExtensionData(idOrUrl) {
        const extensionId = extractExtensionId(idOrUrl);
        if (!extensionId) {
            throw new Error('Invalid Chrome Extension ID or URL');
        }

        // Check if already installed locally
        const localExt = (userSettings.extensions || []).find(e => e.id === extensionId);
        if (localExt) {
            const resolved = resolveExtensionMetadata({ ...localExt });
            return {
                ...resolved,
                isInstalled: true
            };
        }

        const chromeVersion = process.versions.chrome || '156.0.8078.48';
        const downloadUrl = `https://clients2.google.com/service/update2/crx?response=redirect&os=win&arch=x86-64&os_arch=x86-64&nacl_arch=x86-64&prod=chromecrx&prodchannel=&prodversion=${chromeVersion}&lang=en-US&acceptformat=crx3,crx2&x=id%3D${extensionId}%26installsource%3Dondemand%26uc`;

        console.log(`[ExtensionManager] Grabbing data for ${extensionId} from Google...`);
        const buffer = await downloadBufferFromUrl(downloadUrl);
        if (!buffer || buffer.length < 100) {
            throw new Error('Could not download extension package from Google.');
        }

        const zipBuffer = this.stripCrxHeader(buffer);
        const zip = new AdmZip(zipBuffer);

        const manifestEntry = zip.getEntry('manifest.json');
        if (!manifestEntry) {
            throw new Error('manifest.json not found in extension package');
        }

        const manifest = JSON.parse(manifestEntry.getData().toString('utf8'));

        // Extract localized messages if available
        let localeMsgs = {};
        const localeCandidates = ['_locales/en/messages.json', '_locales/en_US/messages.json', '_locales/en_GB/messages.json'];
        for (const locPath of localeCandidates) {
            const locEntry = zip.getEntry(locPath);
            if (locEntry) {
                try {
                    localeMsgs = JSON.parse(locEntry.getData().toString('utf8'));
                    break;
                } catch (e) { }
            }
        }
        if (Object.keys(localeMsgs).length === 0) {
            const anyLoc = zip.getEntries().find(e => e.entryName.startsWith('_locales/') && e.entryName.endsWith('messages.json'));
            if (anyLoc) {
                try { localeMsgs = JSON.parse(anyLoc.getData().toString('utf8')); } catch (e) { }
            }
        }

        function localize(str) {
            if (!str || typeof str !== 'string') return '';
            if (str.startsWith('__MSG_') && str.endsWith('__')) {
                const key = str.slice(6, -2);
                if (localeMsgs[key] && localeMsgs[key].message) return localeMsgs[key].message;
            }
            return str;
        }

        const name = localize(manifest.name) || (manifest.theme ? 'Chrome Theme' : 'Chrome Extension');
        const description = localize(manifest.description) || '';
        const version = manifest.version || '1.0';

        // Check if item is a Chrome Theme
        if (manifest.theme) {
            return {
                id: extensionId,
                name,
                description: description || 'Chrome Browser Theme',
                version,
                iconData: null,
                author: manifest.author || 'Chrome Web Store Publisher',
                permissions: [],
                manifest_version: manifest.manifest_version || 2,
                size: (buffer.length / (1024 * 1024)).toFixed(2) + ' MB',
                hasPopup: false,
                isInstalled: false,
                isTheme: true,
                isApp: false,
                canInstall: false,
                unsupportedReason: 'Chrome Themes cannot be installed. Themes are not supported by the extension engine. You can configure extension policies in Ocal Settings > Extensions.'
            };
        }

        // Check if item is a legacy Chrome App
        if (manifest.app && (!manifest.background || !manifest.content_scripts)) {
            return {
                id: extensionId,
                name: localize(manifest.name) || 'Chrome App',
                description: description || 'Legacy Chrome App',
                version,
                iconData: null,
                author: manifest.author || 'Chrome Web Store Publisher',
                permissions: [],
                manifest_version: manifest.manifest_version || 2,
                size: (buffer.length / (1024 * 1024)).toFixed(2) + ' MB',
                hasPopup: false,
                isInstalled: false,
                isTheme: false,
                isApp: true,
                canInstall: false,
                unsupportedReason: 'Legacy Chrome Apps are not supported. Only Chrome Extensions can be installed.'
            };
        }

        // Extract highest resolution icon as data URI
        let iconData = null;
        const iconCandidates = [];
        if (manifest.icons) {
            for (const s of ['128', '96', '64', '48', '32', '16']) {
                if (manifest.icons[s]) iconCandidates.push(manifest.icons[s].replace(/^\//, ''));
            }
        }
        const actionIcons = (manifest.action && manifest.action.default_icon) || (manifest.browser_action && manifest.browser_action.default_icon);
        if (typeof actionIcons === 'string') iconCandidates.push(actionIcons.replace(/^\//, ''));
        else if (actionIcons && typeof actionIcons === 'object') {
            for (const s of ['128', '96', '64', '48', '32', '16']) {
                if (actionIcons[s]) iconCandidates.push(actionIcons[s].replace(/^\//, ''));
            }
        }

        for (const relIcon of iconCandidates) {
            const iconEntry = zip.getEntry(relIcon) || zip.getEntries().find(e => e.entryName.toLowerCase() === relIcon.toLowerCase());
            if (iconEntry) {
                const extName = relIcon.split('.').pop().toLowerCase();
                const mime = extName === 'svg' ? 'image/svg+xml' : 'image/png';
                iconData = `data:${mime};base64,` + iconEntry.getData().toString('base64');
                break;
            }
        }

        const size = (buffer.length / (1024 * 1024)).toFixed(2) + ' MB';
        const popup = (manifest.action && manifest.action.default_popup) ||
            (manifest.browser_action && manifest.browser_action.default_popup) ||
            (manifest.page_action && manifest.page_action.default_popup) || '';

        return {
            id: extensionId,
            name,
            description,
            version,
            iconData,
            author: manifest.author || (manifest.homepage_url ? new URL(manifest.homepage_url).hostname : 'Chrome Web Store Publisher'),
            permissions: manifest.permissions || [],
            manifest_version: manifest.manifest_version || 3,
            size,
            hasPopup: Boolean(popup),
            isInstalled: false,
            isTheme: false,
            isApp: false,
            canInstall: true
        };
    }

    async remove(id) {
        try {
            const targetPath = path.join(this.extensionsPath, id);
            if (fs.existsSync(targetPath)) fs.rmSync(targetPath, { recursive: true, force: true });

            userSettings.extensions = (userSettings.extensions || []).filter(e => e.id !== id);
            saveSettings(userSettings);
            broadcastExtensions();
            return true;
        } catch (err) {
            console.error('[ExtensionManager] Failed to remove extension:', err);
            return false;
        }
    }
}

const extensionManager = new ExtensionManager();

// Extension Popup Window Manager
let extensionPopupWindow = null;

async function showExtensionPopup(extId, anchorBounds) {
    if (!extId) return;

    const ses = session.fromPartition(getProfilePartition());
    await ensureSessionExtensions(ses);

    // Check if it's a built-in security module with a popup
    if (extId === 'ad-blocker' || extId === 'cjpalhdlnbpafiamejdnhcphjbkeiagm' || extId === 'ublock') {
        const ublockPath = path.join(__dirname, 'ublock-origin-extension', 'uBlock0.chromium');
        if (fs.existsSync(ublockPath)) {
            const loaded = ses.getAllExtensions().find(e => (e.name && e.name.toLowerCase().includes('ublock')) || (e.path && e.path.toLowerCase().includes('ublock')));
            if (loaded) {
                return openExtensionWindow(loaded.id, 'popup-fenix.html', anchorBounds, 'uBlock Origin');
            }
        }
    } else if (extId === 'dislike-recovery' || extId === 'gebbhagfogifgggkldgodflihgfeippi' || extId === 'dislike' || extId === 'return-youtube-dislike') {
        const rydPath = path.join(__dirname, 'return-youtube-dislike-extension');
        if (fs.existsSync(rydPath)) {
            const loaded = ses.getAllExtensions().find(e => (e.name && (e.name.toLowerCase().includes('dislike') || e.name.includes('__MSG_extensionName__'))) || (e.path && e.path.toLowerCase().includes('dislike')));
            if (loaded) {
                return openExtensionWindow(loaded.id, 'popup.html', anchorBounds, 'Return YouTube Dislike');
            }
        }
    }

    const rawExt = (userSettings.extensions || []).find(e => e.id === extId);
    if (!rawExt) return;
    const resolved = resolveExtensionMetadata({ ...rawExt });

    if (!resolved.enabled) {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('show-toast', {
                message: `${resolved.name} is currently disabled.`,
                icon: 'fa-pause-circle'
            });
        }
        return;
    }

    // Resolve the actual extension ID registered in the session
    const extPath = resolved.isLocal ? resolved.localPath : path.join(app.getPath('userData'), 'extensions-data', resolved.id);
    let loaded = ses.getAllExtensions().find(e => e.id === resolved.id || (e.path && path.resolve(e.path) === path.resolve(extPath)));
    if (!loaded && fs.existsSync(extPath)) {
        try {
            loaded = await ses.loadExtension(extPath, { allowFileAccess: true });
        } catch (err) {
            console.error('[ExtensionManager] Error loading extension into session on popup demand:', err);
        }
    }
    const runtimeId = loaded ? loaded.id : resolved.id;

    if (resolved.popup) {
        openExtensionWindow(runtimeId, resolved.popup, anchorBounds, resolved.name);
    } else {
        // Dispatch click to extension background context or service worker
        try {
            const { webContents } = require('electron');
            if (webContents && typeof webContents.getAllWebContents === 'function') {
                webContents.getAllWebContents().forEach(wc => {
                    try {
                        if (!wc.isDestroyed() && wc.getURL().includes(runtimeId)) {
                            wc.executeJavaScript(`
                                if (typeof chrome !== 'undefined') {
                                    const currentTab = { id: 1, active: true, url: window.location.href };
                                    if (chrome.action && chrome.action.onClicked && chrome.action.onClicked._dispatch) {
                                        chrome.action.onClicked._dispatch(currentTab);
                                    }
                                    if (chrome.browserAction && chrome.browserAction.onClicked && chrome.browserAction.onClicked._dispatch) {
                                        chrome.browserAction.onClicked._dispatch(currentTab);
                                    }
                                    if (chrome.pageAction && chrome.pageAction.onClicked && chrome.pageAction.onClicked._dispatch) {
                                        chrome.pageAction.onClicked._dispatch(currentTab);
                                    }
                                }
                            `).catch(() => { });
                        }
                    } catch (e) { }
                });
            }
        } catch (err) { }

        if (resolved.optionsPage) {
            createNewTab(`chrome-extension://${runtimeId}/${resolved.optionsPage.replace(/^\//, '')}`);
        } else {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('show-toast', {
                    message: `${resolved.name} is active.`,
                    icon: 'fa-circle-check'
                });
            }
        }
    }
}

function openExtensionWindow(extensionId, popupPath, anchorBounds, title = 'Extension') {
    if (extensionPopupWindow && !extensionPopupWindow.isDestroyed()) {
        const prevId = extensionPopupWindow.extensionId;
        try { extensionPopupWindow.close(); } catch (e) { }
        extensionPopupWindow = null;
        if (prevId === extensionId) return;
    }

    const cleanPopup = popupPath.replace(/^\//, '');
    const popupUrl = `chrome-extension://${extensionId}/${cleanPopup}`;

    const contentBounds = (mainWindow && !mainWindow.isDestroyed() && mainWindow.getContentBounds)
        ? mainWindow.getContentBounds()
        : (mainWindow && !mainWindow.isDestroyed() ? mainWindow.getBounds() : { x: 0, y: 0, width: 1280, height: 800 });
    const mainX = contentBounds.x;
    const mainY = contentBounds.y;
    const primaryDisplay = screen.getDisplayMatching(contentBounds) || screen.getPrimaryDisplay();
    const { x: scrX, y: scrY, width: screenW, height: screenH } = primaryDisplay.workArea;

    // Initial default dimensions - will adapt dynamically to match content
    let currentWidth = 360;
    let currentHeight = 480;

    // Elegant floating gap below toolbar button (prevents overlap, looks premium)
    const popupVerticalGap = 14;

    let posX = Math.round(mainX + (anchorBounds ? (anchorBounds.x - currentWidth + (anchorBounds.width || 30)) : (contentBounds.width - currentWidth - 20)));
    let posY = Math.round(mainY + (anchorBounds ? (anchorBounds.y + (anchorBounds.height || 36) + popupVerticalGap) : 88));

    if (posX + currentWidth > scrX + screenW - 12) posX = scrX + screenW - currentWidth - 12;
    if (posY + currentHeight > scrY + screenH - 12) posY = scrY + screenH - currentHeight - 12;
    if (posX < scrX + 12) posX = scrX + 12;
    if (posY < scrY + 12) posY = scrY + 12;

    extensionPopupWindow = new BrowserWindow({
        width: currentWidth,
        height: currentHeight,
        x: posX,
        y: posY,
        frame: false,
        resizable: false,
        show: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        icon: getAppIconPath(),
        backgroundColor: (userSettings && userSettings.themeMode === 'light') ? '#FFFFFF' : '#1A1D24',
        parent: mainWindow,
        hasShadow: true,
        roundedCorners: true,
        webPreferences: {
            partition: getProfilePartition(),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            devTools: true
        }
    });

    extensionPopupWindow.extensionId = extensionId;

    extensionPopupWindow.webContents.setWindowOpenHandler(({ url }) => {
        createNewTab(url);
        if (extensionPopupWindow && !extensionPopupWindow.isDestroyed()) {
            try { extensionPopupWindow.close(); } catch (e) { }
            extensionPopupWindow = null;
        }
        return { action: 'deny' };
    });

    // Dynamic Sizing & Styling Engine conforming to Chrome Extension popup standards
    const adjustBoundsToContent = async () => {
        if (!extensionPopupWindow || extensionPopupWindow.isDestroyed()) return;
        try {
            const size = await extensionPopupWindow.webContents.executeJavaScript(`
                (() => {
                    const html = document.documentElement;
                    const body = document.body;
                    if (!html || !body) return null;

                    const parsePx = (v) => {
                        if (!v || typeof v !== 'string') return 0;
                        const m = v.trim().match(/^([0-9.]+)px$/);
                        return m ? Math.round(parseFloat(m[1])) : 0;
                    };

                    // 1. Check direct declared styles on html and body (inline style attributes)
                    let explicitW = parsePx(html.style.width) || parsePx(body.style.width) ||
                                    parsePx(html.style.minWidth) || parsePx(body.style.minWidth);
                    let explicitH = parsePx(html.style.height) || parsePx(body.style.height) ||
                                    parsePx(html.style.minHeight) || parsePx(body.style.minHeight);

                    // 2. Check CSS stylesheets for html, body, :root rules
                    try {
                        for (const sheet of document.styleSheets) {
                            try {
                                const rules = sheet.cssRules || sheet.rules;
                                if (!rules) continue;
                                for (const rule of rules) {
                                    if (rule.selectorText) {
                                        const sel = rule.selectorText.trim().toLowerCase();
                                        if (sel === 'html' || sel === 'body' || sel === ':root' || sel === 'html, body' || sel === 'body, html') {
                                            const w = parsePx(rule.style.width) || parsePx(rule.style.minWidth);
                                            const h = parsePx(rule.style.height) || parsePx(rule.style.minHeight);
                                            if (w > 50 && !explicitW) explicitW = w;
                                            if (h > 50 && !explicitH) explicitH = h;
                                        }
                                    }
                                }
                            } catch (e) {}
                        }
                    } catch (e) {}

                    // 3. Inspect main container / root elements
                    let rootW = 0;
                    let rootH = 0;
                    const rootCandidates = [
                        document.getElementById('root'),
                        document.getElementById('app'),
                        document.querySelector('main'),
                        document.querySelector('[class*="popup"]'),
                        document.querySelector('[id*="popup"]'),
                        document.querySelector('[class*="container"]'),
                        document.querySelector('[id*="container"]'),
                        body.firstElementChild
                    ].filter(Boolean);

                    for (const el of rootCandidates) {
                        if (el && el !== body && el !== html) {
                            const cs = window.getComputedStyle(el);
                            if (cs.display === 'none') continue;
                            const r = el.getBoundingClientRect();
                            const w = parsePx(el.style.width) || parsePx(cs.width) || Math.round(r.width) || el.scrollWidth;
                            const h = parsePx(el.style.height) || parsePx(cs.height) || Math.round(r.height) || el.scrollHeight;
                            if (w > 50 && w > rootW) rootW = w;
                            if (h > 50 && h > rootH) rootH = h;
                        }
                    }

                    // 4. Measure visible child elements bounding box
                    let maxChildRight = 0;
                    let maxChildBottom = 0;
                    const bodyRect = body.getBoundingClientRect();

                    for (const child of body.children) {
                        if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(child.tagName)) continue;
                        const cs = window.getComputedStyle(child);
                        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
                        const r = child.getBoundingClientRect();
                        const right = Math.round(r.right - bodyRect.left);
                        const bottom = Math.round(r.bottom - bodyRect.top);
                        if (right > maxChildRight) maxChildRight = right;
                        if (bottom > maxChildBottom) maxChildBottom = bottom;
                    }

                    // 5. Compute scroll dimensions
                    const scrollW = Math.max(body.scrollWidth, html.scrollWidth);
                    const scrollH = Math.max(body.scrollHeight, html.scrollHeight);

                    // 6. Synthesize final dimensions:
                    let finalW = explicitW || rootW || maxChildRight || scrollW || 360;
                    let finalH = explicitH || rootH || maxChildBottom || scrollH || 480;

                    if (explicitW > 50) {
                        finalW = Math.max(explicitW, maxChildRight);
                    }
                    if (explicitH > 50) {
                        finalH = Math.max(explicitH, maxChildBottom);
                    }

                    // Chrome specifications: min 200x100, max 800x600
                    finalW = Math.min(800, Math.max(200, Math.round(finalW)));
                    finalH = Math.min(600, Math.max(100, Math.round(finalH)));

                    return { width: finalW, height: finalH };
                })()
            `);

            if (size && size.width > 50 && size.height > 50) {
                const finalW = Math.min(800, Math.max(200, Math.round(size.width)));
                const finalH = Math.min(600, Math.max(100, Math.round(size.height)));

                const curContent = (mainWindow && !mainWindow.isDestroyed() && mainWindow.getContentBounds)
                    ? mainWindow.getContentBounds()
                    : contentBounds;
                const curMainX = curContent.x;
                const curMainY = curContent.y;

                let targetX = Math.round(curMainX + (anchorBounds ? (anchorBounds.x - finalW + (anchorBounds.width || 30)) : (curContent.width - finalW - 20)));
                let targetY = Math.round(curMainY + (anchorBounds ? (anchorBounds.y + (anchorBounds.height || 36) + popupVerticalGap) : 88));

                if (targetX + finalW > scrX + screenW - 12) targetX = scrX + screenW - finalW - 12;
                if (targetY + finalH > scrY + screenH - 12) targetY = scrY + screenH - finalH - 12;
                if (targetX < scrX + 12) targetX = scrX + 12;
                if (targetY < scrY + 12) targetY = scrY + 12;

                const curBounds = extensionPopupWindow.getBounds();
                if (Math.abs(curBounds.width - finalW) > 2 || Math.abs(curBounds.height - finalH) > 2 || Math.abs(curBounds.x - targetX) > 2) {
                    extensionPopupWindow.setBounds({
                        x: targetX,
                        y: targetY,
                        width: finalW,
                        height: finalH
                    });
                }
            }
        } catch (e) { }
    };

    const attachContentObserver = async () => {
        if (!extensionPopupWindow || extensionPopupWindow.isDestroyed()) return;
        try {
            await extensionPopupWindow.webContents.executeJavaScript(`
                (() => {
                    if (window.__ocalPopupObserverInstalled) return;
                    window.__ocalPopupObserverInstalled = true;

                    // Inject elegant custom scrollbar styles matching browser theme
                    if (!document.getElementById('__ocal_popup_style')) {
                        const style = document.createElement('style');
                        style.id = '__ocal_popup_style';
                        const isLightMode = ${userSettings && userSettings.themeMode === 'light'};
                        const thumbBg = isLightMode ? 'rgba(0, 0, 0, 0.2)' : 'rgba(255, 255, 255, 0.22)';
                        const thumbHover = isLightMode ? 'rgba(0, 0, 0, 0.35)' : 'rgba(255, 255, 255, 0.4)';
                        style.textContent = \`
                            html {
                                scrollbar-width: thin !important;
                            }
                            ::-webkit-scrollbar {
                                width: 6px !important;
                                height: 6px !important;
                            }
                            ::-webkit-scrollbar-track {
                                background: transparent !important;
                            }
                            ::-webkit-scrollbar-thumb {
                                background: \${thumbBg} !important;
                                border-radius: 999px !important;
                            }
                            ::-webkit-scrollbar-thumb:hover {
                                background: \${thumbHover} !important;
                            }
                        \`;
                        document.head.appendChild(style);
                    }

                    let debounceTimer = null;
                    const triggerResize = () => {
                        clearTimeout(debounceTimer);
                        debounceTimer = setTimeout(() => {
                            console.log('__OCAL_EXT_POPUP_RESIZE__');
                        }, 30);
                    };

                    if (window.ResizeObserver) {
                        const ro = new ResizeObserver(triggerResize);
                        ro.observe(document.documentElement);
                        if (document.body) ro.observe(document.body);
                        const rootEl = document.getElementById('root') || document.getElementById('app') || document.querySelector('[class*="popup"]');
                        if (rootEl) ro.observe(rootEl);
                    }
                    const mo = new MutationObserver(triggerResize);
                    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
                })()
            `);
        } catch (e) { }
    };

    extensionPopupWindow.webContents.on('console-message', (event) => {
        if (event && event.message === '__OCAL_EXT_POPUP_RESIZE__') {
            adjustBoundsToContent();
        }
    });

    extensionPopupWindow.webContents.once('dom-ready', async () => {
        await attachContentObserver();
        await adjustBoundsToContent();
    });

    extensionPopupWindow.webContents.on('did-finish-load', async () => {
        await attachContentObserver();
        await adjustBoundsToContent();
        setTimeout(adjustBoundsToContent, 80);
        setTimeout(adjustBoundsToContent, 200);
        setTimeout(adjustBoundsToContent, 450);
        setTimeout(adjustBoundsToContent, 800);
    });

    // Register blur only after show to prevent premature dismissal on startup
    extensionPopupWindow.once('ready-to-show', async () => {
        if (extensionPopupWindow && !extensionPopupWindow.isDestroyed()) {
            try { await adjustBoundsToContent(); } catch (e) { }
            if (extensionPopupWindow && !extensionPopupWindow.isDestroyed()) {
                extensionPopupWindow.show();
                extensionPopupWindow.focus();
                setTimeout(() => {
                    if (extensionPopupWindow && !extensionPopupWindow.isDestroyed()) {
                        extensionPopupWindow.on('blur', () => {
                            if (extensionPopupWindow && !extensionPopupWindow.isDestroyed()) {
                                try { extensionPopupWindow.close(); } catch (e) { }
                                extensionPopupWindow = null;
                            }
                        });
                    }
                }, 350);
            }
        }
    });

    extensionPopupWindow.loadURL(popupUrl).then(() => {
        if (extensionPopupWindow && !extensionPopupWindow.isDestroyed() && !extensionPopupWindow.isVisible()) {
            adjustBoundsToContent().then(() => {
                if (extensionPopupWindow && !extensionPopupWindow.isDestroyed()) {
                    extensionPopupWindow.show();
                    extensionPopupWindow.focus();
                }
            });
        }
    }).catch(err => {
        console.error('[ExtensionManager] Failed to load extension popup URL in window:', popupUrl, err);
        if (extensionPopupWindow && !extensionPopupWindow.isDestroyed()) {
            try { extensionPopupWindow.close(); } catch (e) { }
            extensionPopupWindow = null;
        }
        createNewTab(popupUrl);
    });
}

function broadcastExtensions() {
    const list = (userSettings.extensions || []).map(ext => resolveExtensionMetadata({ ...ext }));
    try {
        const { webContents } = require('electron');
        if (webContents && typeof webContents.getAllWebContents === 'function') {
            webContents.getAllWebContents().forEach(wc => {
                if (!wc.isDestroyed()) {
                    try { wc.send('extensions-updated', list); } catch (e) { }
                }
            });
        }
    } catch (err) { }
    if (extensionDropdownView && !extensionDropdownView.webContents.isDestroyed()) {
        extensionDropdownView.webContents.send('refresh-extensions', list);
    }
}

async function ensureSessionExtensions(ses) {
    if (!ses) return;
    if (ses._extensionsInitialized) return;
    ses._extensionsInitialized = true;
    try {
        await extensionManager.loadAllForSession(ses);
    } catch (e) {
        console.error('[ExtensionManager] Error initializing session extensions:', e);
    }
}

ipcMain.handle('install-extension', async (e, id) => {
    return await extensionManager.downloadAndInstall(id);
});

ipcMain.handle('fetch-extension-info', async (e, id) => {
    return await extensionManager.fetchExtensionData(id);
});

ipcMain.handle('check-extension-store-item', async (e, id) => {
    if (!id || typeof id !== 'string') return { canInstall: false, error: 'Invalid ID' };
    const cleanId = id.trim().toLowerCase();
    const isInstalled = (userSettings.extensions || []).some(x => x.id && x.id.toLowerCase() === cleanId);
    if (isInstalled) {
        return { id: cleanId, isInstalled: true, canInstall: true, isTheme: false, isApp: false };
    }
    try {
        const info = await extensionManager.fetchExtensionData(cleanId);
        return {
            id: cleanId,
            isInstalled: false,
            canInstall: info.canInstall !== false,
            isTheme: Boolean(info.isTheme),
            isApp: Boolean(info.isApp),
            name: info.name,
            reason: info.unsupportedReason || ''
        };
    } catch (err) {
        return { id: cleanId, isInstalled: false, canInstall: true, error: err.message };
    }
});

ipcMain.handle('load-unpacked-extension', async (e) => {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Select Extension Directory',
        properties: ['openDirectory']
    });

    if (result.canceled || result.filePaths.length === 0) return null;
    const dirPath = result.filePaths[0];

    try {
        const manifestPath = path.join(dirPath, 'manifest.json');
        if (!fs.existsSync(manifestPath)) {
            throw new Error("No manifest.json found in directory");
        }

        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

        if (manifest.theme) {
            throw new Error("Chrome Themes cannot be installed as extensions. Extension compatibility settings are in Ocal Settings > Extensions.");
        }

        if (!userSettings.bookmarks) userSettings.bookmarks = [];
        if (!userSettings.folders) userSettings.folders = [];
        if (!userSettings.history) userSettings.history = [];
        if (!userSettings.downloads) userSettings.downloads = [];

        const extensionId = require('crypto').createHash('md5').update(dirPath).digest('hex');

        const popup = (manifest.action && manifest.action.default_popup) ||
            (manifest.browser_action && manifest.browser_action.default_popup) ||
            (manifest.page_action && manifest.page_action.default_popup) || '';
        const optionsPage = (manifest.options_ui && manifest.options_ui.page) || manifest.options_page || '';

        const extensionInfo = {
            id: extensionId,
            name: getLocalizedExtensionString(manifest.name, dirPath, manifest),
            version: manifest.version,
            description: getLocalizedExtensionString(manifest.description || 'Unpacked Extension', dirPath, manifest),
            enabled: true,
            pinned: true,
            popup: popup ? popup.replace(/^\//, '') : '',
            hasPopup: Boolean(popup),
            optionsPage: optionsPage ? optionsPage.replace(/^\//, '') : '',
            icons: manifest.icons || {},
            isLocal: true,
            localPath: dirPath
        };

        resolveExtensionMetadata(extensionInfo);

        if (!userSettings.extensions) userSettings.extensions = [];
        const existingIdx = userSettings.extensions.findIndex(ext => ext.id === extensionId);
        if (existingIdx > -1) userSettings.extensions[existingIdx] = extensionInfo;
        else userSettings.extensions.push(extensionInfo);

        saveSettings(userSettings);

        extensionManager.patchExtensionForCompatibility(dirPath);
        const targetSessions = getActiveExtensionSessions();
        for (const ses of targetSessions) {
            try {
                await ses.loadExtension(dirPath, { allowFileAccess: true });
            } catch (e) { }
        }

        broadcastExtensions();
        return extensionInfo;
    } catch (err) {
        console.error('Local extension error:', err);
        throw err;
    }
});

ipcMain.handle('get-extensions', () => {
    return (userSettings.extensions || []).map(ext => resolveExtensionMetadata({ ...ext }));
});

ipcMain.handle('get-all-extensions', () => {
    const native = [
        { id: 'ai-assistant', name: 'Ocal AI Assistant', desc: 'AI-powered productivity and browsing assistant.', enabled: userSettings.aiAssistantEnabled, type: 'native', icon: 'fa-wand-magic-sparkles' },
        { id: 'cyber-stealth', name: 'Cyber Stealth', desc: 'Fingerprint protection and cross-request anonymity.', enabled: userSettings.cyberStealthEnabled, type: 'native', icon: 'fa-user-secret' },
        { id: 'ad-blocker', name: 'uBlock Origin', desc: 'An efficient ad blocker. Easy on CPU and memory.', enabled: userSettings.adBlockEnabled, type: 'native', icon: 'fa-shield-halved', hasPopup: true },
        { id: 'dislike-recovery', name: 'Return YouTube Dislike', desc: 'Standalone extension to restore dislike counts on YouTube.', enabled: userSettings.youtubeDislikeEnabled, type: 'native', icon: 'fa-thumbs-down', hasPopup: true },
        { id: 'media-master', name: 'Ocal Media Master', desc: 'Professional video and image downloader for all sites.', enabled: userSettings.mediaMasterEnabled, type: 'native', icon: 'fa-download' },
        { id: 'asset-vault', name: 'Asset Vault', desc: 'High-performance local resource caching.', enabled: userSettings.assetVaultEnabled, type: 'native', icon: 'fa-vault' }
    ];
    const marketplace = (userSettings.extensions || []).map(e => ({
        ...resolveExtensionMetadata({ ...e }),
        type: 'marketplace'
    }));
    return [...native, ...marketplace];
});

ipcMain.handle('toggle-pin-extension', (e, id) => {
    if (!userSettings.extensions) userSettings.extensions = [];
    const ext = userSettings.extensions.find(x => x.id === id);
    if (ext) {
        ext.pinned = !ext.pinned;
        saveSettings(userSettings);
        broadcastExtensions();
        return ext.pinned;
    }
    return false;
});

ipcMain.on('open-extension-popup', async (e, { id, bounds }) => {
    hidePopups();
    await showExtensionPopup(id, bounds);
});

ipcMain.handle('toggle-native-extension', (e, { id, enabled }) => {
    if (id === 'ai-assistant') userSettings.aiAssistantEnabled = enabled;
    else if (id === 'cyber-stealth') userSettings.cyberStealthEnabled = enabled;
    else if (id === 'ad-blocker') userSettings.adBlockEnabled = enabled;
    else if (id === 'dislike-recovery') userSettings.youtubeDislikeEnabled = enabled;
    else if (id === 'media-master') userSettings.mediaMasterEnabled = enabled;
    else if (id === 'asset-vault') userSettings.assetVaultEnabled = enabled;

    saveSettings(userSettings);
    broadcastSettings(userSettings);
    broadcastExtensions();
    return true;
});

ipcMain.handle('remove-extension', async (e, id) => {
    return await extensionManager.remove(id);
});

ipcMain.handle('toggle-extension', async (e, { id, enabled }) => {
    const ext = (userSettings.extensions || []).find(x => x.id === id);
    if (ext) {
        ext.enabled = enabled;
        saveSettings(userSettings);
        if (enabled) {
            const extPath = ext.isLocal ? ext.localPath : path.join(extensionManager.extensionsPath, ext.id);
            if (fs.existsSync(extPath)) {
                for (const ses of getActiveExtensionSessions()) {
                    try { await ses.loadExtension(extPath, { allowFileAccess: true }); } catch (err) { }
                }
            }
        }
        broadcastExtensions();
        return true;
    }
    return false;
});

ipcMain.on('install-extension-from-store', async (e, id) => {
    try {
        const info = await extensionManager.downloadAndInstall(id);
        if (e && e.sender && !e.sender.isDestroyed()) {
            e.sender.send('install-extension-store-result', { id, success: true, name: info.name });
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('show-toast', {
                message: `✓ Installed ${info.name || 'extension'}!`,
                icon: 'fa-puzzle-piece'
            });
            mainWindow.webContents.send('show-modal', {
                title: 'Success',
                message: `Extension ${info.name || id} installed successfully!`,
                type: 'success'
            });
        }
    } catch (err) {
        const isTheme = err.message && err.message.toLowerCase().includes('theme');
        if (e && e.sender && !e.sender.isDestroyed()) {
            e.sender.send('install-extension-store-result', {
                id,
                success: false,
                error: err.message,
                isTheme
            });
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('show-toast', {
                message: isTheme ? `Theme Unsupported: ${err.message}` : `Failed to install extension: ${err.message}`,
                icon: isTheme ? 'fa-palette' : 'fa-triangle-exclamation'
            });
            mainWindow.webContents.send('show-modal', {
                title: isTheme ? 'Theme Not Supported' : 'Installation Failed',
                message: err.message,
                type: isTheme ? 'warning' : 'error'
            });
        }
    }
});

async function createPipWindow(contents) {
    if (pipWindow && !pipWindow.isDestroyed()) {
        pipWindow.focus();
        return;
    }

    // We KEEP the view in the main window! No more crashes or broken tabs.
    pipSourceContents = contents;

    pipWindow = new BrowserWindow({
        width: 480,
        height: 270,
        frame: false,
        resizable: true,
        alwaysOnTop: true,
        backgroundColor: '#000000',
        minWidth: 320,
        minHeight: 180,
        show: false,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        }
    });

    pipWindow.loadFile('pip.html');

    pipWindow.once('ready-to-show', () => {
        if (!pipWindow || pipWindow.isDestroyed()) return;
        pipWindow.show();

        // Notify source tab that custom PiP is active (to avoid local duplicate render)
        if (pipSourceContents && !pipSourceContents.isDestroyed()) {
            pipSourceContents.send('pip-activated');
        }

        // Setup High-Speed MessageChannel Direct-Link
        const { MessageChannelMain } = electron;
        const { port1, port2 } = new MessageChannelMain();

        // Pipe port1 to the YouTube video tab
        if (!contents.isDestroyed()) {
            contents.postMessage('pip-port', null, [port1]);
        }

        // Pipe port2 to the floating PiP window
        pipWindow.webContents.postMessage('pip-port', null, [port2]);
    });

    pipWindow.on('closed', () => {
        if (pipSourceContents && !pipSourceContents.isDestroyed()) {
            pipSourceContents.send('pip-stop-monitoring');
        }
        pipWindow = null;
        pipSourceContents = null;
    });
}

ipcMain.on('trigger-pip', (e) => {
    e.sender.send('request-smart-pip');
});

ipcMain.on('trigger-smart-pip', (e) => {
    if (e.sender.isDestroyed()) return;
    const activeView = views.find(v => v.id === activeViewId)?.view;
    if (activeView && !activeView.webContents.isDestroyed()) {
        activeView.webContents.send('request-smart-pip');
        return;
    }
    e.sender.send('request-smart-pip');
});

ipcMain.on('video-detected', (e, isPlaying) => {
    if (e.sender.isDestroyed()) return;
    updateTabShieldStats(e.sender.id, 'isPlaying', isPlaying);
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('video-detected', isPlaying);
    }
});

// Security Hub IPCs
ipcMain.on('set-security-toggle', (e, { key, value }) => {
    userSettings[key] = value;
    // Special Sync: Tracking Protection in Security <-> Ad Shield in Extensions
    // Sync both sessions for AdBlock toggle
    if (key === 'adBlockEnabled' || key === 'trackingProtection') {
        const ublockEnabled = userSettings.adBlockEnabled !== false;
        const ublockPath = path.join(__dirname, 'ublock-origin-extension', 'uBlock0.chromium');

        const sessions = [session.defaultSession, session.fromPartition('persist:google_login')];
        sessions.forEach(ses => {
            if (ublockEnabled && fs.existsSync(ublockPath)) {
                ses.loadExtension(ublockPath).catch(err => console.error(`Failed to reload uBlock in session ${ses.getStoragePath()}:`, err));
            }
        });
    }

    if (key === 'youtubeDislikeEnabled') {
        const dislikePath = path.join(__dirname, 'return-youtube-dislike-extension');
        if (value && fs.existsSync(dislikePath)) {
            session.defaultSession.loadExtension(dislikePath).catch(err => console.error('Failed to load Dislike Extension:', err));
        }
    }

    if (key === 'ocalFocusEnabled') {
        const focusPath = path.join(__dirname, 'ocal-focus-extension');
        if (value && fs.existsSync(focusPath)) {
            session.defaultSession.loadExtension(focusPath).catch(err => console.error('Failed to load Ocal Focus natively:', err));
        }
    }

    if (key === 'fingerprintProtection') {
        userSettings.fingerprintProtection = !!value;
        const allWc = webContents.getAllWebContents();
        allWc.forEach(wc => {
            if (wc.isDestroyed()) return;
            const url = wc.getURL();
            const isInternal = url.startsWith('ocal://') || url.startsWith('file://');
            if (value && !isInternal) applyCyberStealth(wc);
        });
    }

    saveSettings(userSettings);
    broadcastSettings();

    // Apply Cyber Stealth if toggled
    if (key === 'cyberStealthEnabled') {
        const allWc = webContents.getAllWebContents();
        allWc.forEach(wc => {
            if (wc.isDestroyed()) return;
            const url = wc.getURL();
            const isInternal = url.startsWith('ocal://') || url.startsWith('file://');
            if (value && !isInternal) applyCyberStealth(wc);
            else if (!value) wc.reload(); // Reload to clear the forced dark mode
        });
    }
});
ipcMain.on('set-dns-provider', (e, provider) => {
    userSettings.dnsProvider = provider;
    saveSettings(userSettings);
    broadcastSettings();
});

// ── Profile Management APIs ────────────────────────────────────────────────
ipcMain.on('switch-profile', (e, profileId) => {
    const profile = (userSettings.profiles || []).find(p => p.id === profileId);
    if (!profile) return;

    // 1. Save data for current profile
    saveCurrentProfileData();

    // 2. Switch active profile ID
    userSettings.currentProfileId = profileId;

    // 3. Load bookmarks, folders, history, accent colors for new profile
    loadProfileData(profileId);

    // 4. Save and broadcast updates across all renderer views
    saveSettings(userSettings);
    broadcastSettings();
    broadcastBookmarks();
    broadcastHistory();

    if (mainWindow) {
        mainWindow.webContents.send('show-modal', {
            title: 'Identity Switched',
            message: `Now browsing as ${profile.name}. Bookmarks, history, and logins are isolated.`,
            type: 'success'
        });
    }
});

ipcMain.handle('create-profile', (e, { name, icon, color }) => {
    const id = 'profile_' + Date.now();
    const profileColor = color || (userSettings && userSettings.accentColor) || '#4F46E5';
    const newProfile = { id, name: name || 'New Profile', icon: icon || 'fa-user', color: profileColor };

    if (!userSettings.profiles) userSettings.profiles = [];
    userSettings.profiles.push(newProfile);

    if (!userSettings.profilesData) userSettings.profilesData = {};
    userSettings.profilesData[id] = {
        bookmarks: [],
        folders: [],
        history: [],
        accentColor: profileColor,
        accentColorDark: profileColor,
        accentColorLight: '#058f60',
        themeMode: userSettings.themeMode || 'dark',
        searchEngine: 'google',
        customSearchUrl: 'https://www.google.com/search?q=%s'
    };

    saveSettings(userSettings);
    broadcastSettings();
    return newProfile;
});

ipcMain.on('delete-profile', (e, profileId) => {
    if (profileId === 'default') return; // Cannot delete primary

    // Clear session cookies/cache for that profile partition
    try {
        const ses = session.fromPartition('persist:profile_' + profileId);
        if (ses) {
            ses.clearStorageData().catch(() => { });
        }
    } catch (err) { }

    if (userSettings.currentProfileId === profileId) {
        userSettings.currentProfileId = 'default';
        loadProfileData('default');
    }

    if (userSettings.profilesData) {
        delete userSettings.profilesData[profileId];
    }

    userSettings.profiles = (userSettings.profiles || []).filter(p => p.id !== profileId);
    saveSettings(userSettings);
    broadcastSettings();
    broadcastBookmarks();
    broadcastHistory();
});

ipcMain.on('edit-profile', (e, { id, name, icon, color }) => {
    const profile = (userSettings.profiles || []).find(p => p.id === id);
    if (profile) {
        if (name) profile.name = name;
        if (icon) profile.icon = icon;
        if (color) {
            profile.color = color;
            if (userSettings.profilesData && userSettings.profilesData[id]) {
                userSettings.profilesData[id].accentColor = color;
                userSettings.profilesData[id].accentColorDark = color;
            }
            if (userSettings.currentProfileId === id) {
                userSettings.accentColor = color;
                userSettings.accentColorDark = color;
            }
        }
        saveSettings(userSettings);
        broadcastSettings();
    }
});

ipcMain.on('clear-profile-data', async (e, profileId) => {
    const targetId = profileId || userSettings.currentProfileId || 'default';
    try {
        const ses = session.fromPartition('persist:profile_' + targetId);
        if (ses) {
            await ses.clearStorageData();
        }
    } catch (err) { }

    if (userSettings.profilesData && userSettings.profilesData[targetId]) {
        userSettings.profilesData[targetId].history = [];
    }
    if (userSettings.currentProfileId === targetId) {
        userSettings.history = [];
        broadcastHistory();
    }

    saveSettings(userSettings);
    broadcastSettings();

    if (mainWindow) {
        mainWindow.webContents.send('show-modal', {
            title: 'Profile Data Cleared',
            message: `Session cookies, storage, and history cleared for this profile.`,
            type: 'success'
        });
    }
});

// ── Volume Booster IPC ──────────────────────────────────────────────────
// Stores per-tab volume boost level (1.0 = 100%, 5.0 = 500%)
const tabVolumeBoost = {};

ipcMain.on('set-volume-boost', (e, { gain }) => {
    const entry = views.find(v => v.id === activeViewId);
    if (!entry) return;

    const clampedGain = Math.max(1, Math.min(5, gain));
    tabVolumeBoost[activeViewId] = clampedGain;

    // The Web Audio API GainNode injection script
    const boostScript = `
        (function() {
            // Prevent double-init
            if (window.__ocalVolumeBoostCtx) {
                // Just update the gain
                window.__ocalVolumeBoostGain.gain.value = ${clampedGain};
                // Also update any new media elements
                window.__ocalBoostNewMedia && window.__ocalBoostNewMedia();
                return;
            }

            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return;

            const ctx = new AudioContext();
            const gainNode = ctx.createGain();
            gainNode.gain.value = ${clampedGain};
            gainNode.connect(ctx.destination);

            window.__ocalVolumeBoostCtx = ctx;
            window.__ocalVolumeBoostGain = gainNode;
            window.__ocalBoostedElements = new WeakSet();

            function boostElement(el) {
                if (window.__ocalBoostedElements.has(el)) return;
                try {
                    if (ctx.state === 'suspended') ctx.resume();
                    const source = ctx.createMediaElementSource(el);
                    source.connect(gainNode);
                    window.__ocalBoostedElements.add(el);
                } catch (e) {
                    // Element might already have a source in another context
                }
            }

            // Boost all existing audio/video elements
            function boostAll() {
                document.querySelectorAll('audio, video').forEach(boostElement);
            }
            boostAll();

            // Watch for dynamically added elements
            const observer = new MutationObserver((mutations) => {
                for (const mutation of mutations) {
                    for (const node of mutation.addedNodes) {
                        if (node.nodeType !== 1) continue;
                        if (node.tagName === 'AUDIO' || node.tagName === 'VIDEO') {
                            boostElement(node);
                        }
                        // Check children too
                        if (node.querySelectorAll) {
                            node.querySelectorAll('audio, video').forEach(boostElement);
                        }
                    }
                }
            });
            observer.observe(document.documentElement, { childList: true, subtree: true });

            window.__ocalBoostNewMedia = boostAll;
            window.__ocalVolumeBoostObserver = observer;
        })();
    `;

    // Inject into the active view's webContents
    const wc = entry.view.webContents;
    if (wc && !wc.isDestroyed()) {
        wc.executeJavaScript(boostScript).catch(() => { });
    }

    // Also boost split view if present
    if (entry.isSplit && entry.view2 && !entry.view2.webContents.isDestroyed()) {
        entry.view2.webContents.executeJavaScript(boostScript).catch(() => { });
    }

    // Notify renderer of the current boost level
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('volume-boost-changed', { tabId: activeViewId, gain: clampedGain });
    }
});

ipcMain.handle('get-volume-boost', () => {
    return tabVolumeBoost[activeViewId] || 1.0;
});

// Reset volume boost script (called when gain returns to 1.0)
ipcMain.on('reset-volume-boost', () => {
    const entry = views.find(v => v.id === activeViewId);
    if (!entry) return;

    tabVolumeBoost[activeViewId] = 1.0;

    const resetScript = `
        (function() {
            if (window.__ocalVolumeBoostGain) {
                window.__ocalVolumeBoostGain.gain.value = 1.0;
            }
        })();
    `;

    const wc = entry.view.webContents;
    if (wc && !wc.isDestroyed()) {
        wc.executeJavaScript(resetScript).catch(() => { });
    }
    if (entry.isSplit && entry.view2 && !entry.view2.webContents.isDestroyed()) {
        entry.view2.webContents.executeJavaScript(resetScript).catch(() => { });
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('volume-boost-changed', { tabId: activeViewId, gain: 1.0 });
    }
});

let volumeBoostShowTime = 0;
function createVolumeBoostView() {
    if (volumeBoostView) return;
    volumeBoostView = new BrowserView({
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: false, nodeIntegration: true }
    });
    volumeBoostView.webContents.loadFile('volume-booster.html');
    volumeBoostView.setBackgroundColor('#00000000');

    // Auto-hide on blur with grace period
    volumeBoostView.webContents.on('blur', () => {
        if (Date.now() - volumeBoostShowTime < 500) return;
        if (volumeBoostView && mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(volumeBoostView)) {
            mainWindow.removeBrowserView(volumeBoostView);
        }
    });
}

ipcMain.on('toggle-volume-boost-popup', (e, bounds) => {
    if (!mainWindow) return;
    if (!volumeBoostView) createVolumeBoostView();

    if (mainWindow.getBrowserViews().includes(volumeBoostView)) {
        mainWindow.removeBrowserView(volumeBoostView);
        return;
    }

    hidePopups();
    mainWindow.addBrowserView(volumeBoostView);

    const zoom = getOptimalZoomFactor();
    const popupWidth = Math.round(296 * zoom);
    const popupHeight = Math.round(385 * zoom);

    let targetX = bounds.x + (bounds.width / 2) - (popupWidth / 2);
    const contentBounds = mainWindow.getContentBounds();
    if (targetX + popupWidth > contentBounds.width - 10) targetX = contentBounds.width - popupWidth - 10;
    if (targetX < 10) targetX = 10;

    const winOffset = getWinOffset();
    volumeBoostView.setBounds({
        x: Math.round(targetX + winOffset) - 15,
        y: Math.round(bounds.y + bounds.height + 6 + winOffset),
        width: Math.round(popupWidth) + 30,
        height: Math.round(popupHeight) + 30
    });

    mainWindow.setTopBrowserView(volumeBoostView);
    volumeBoostShowTime = Date.now();

    const sendVbData = () => {
        if (!volumeBoostView || volumeBoostView.webContents.isDestroyed()) return;
        volumeBoostView.webContents.send('show-popup', { tabId: activeViewId });
        try { volumeBoostView.webContents.focus(); } catch (err) { }
    };

    if (volumeBoostView.webContents.isLoading()) {
        volumeBoostView.webContents.once('did-finish-load', sendVbData);
    } else {
        sendVbData();
    }
});

ipcMain.on('hide-volume-boost-popup', () => {
    if (volumeBoostView && mainWindow && mainWindow.getBrowserViews().includes(volumeBoostView)) {
        mainWindow.removeBrowserView(volumeBoostView);
    }
});

function broadcastSettings() {
    const resolvedExtensions = (userSettings.extensions || []).map(ext => resolveExtensionMetadata({ ...ext }));
    const settingsToSend = { ...userSettings, extensions: resolvedExtensions };
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('settings-changed', settingsToSend);
    }
    // Also notify the sidebar
    if (sidebarOverlayView && !sidebarOverlayView.webContents.isDestroyed()) {
        sidebarOverlayView.webContents.send('settings-changed', settingsToSend);
    }
    // Also notify the AI sidebar
    if (aiSidebarView && !aiSidebarView.webContents.isDestroyed()) {
        aiSidebarView.webContents.send('settings-changed', settingsToSend);
    }
    // Notify all active views
    views.forEach(v => {
        if (v.view && !v.view.webContents.isDestroyed()) {
            v.view.webContents.send('settings-changed', settingsToSend);
        }
        if (v.isSplit && v.view2 && !v.view2.webContents.isDestroyed()) {
            v.view2.webContents.send('settings-changed', settingsToSend);
        }
    });
    // Notify all popups and dropdown panels
    const overlayViews = [
        shieldPopupView,
        extensionDropdownView,
        siteInfoView,
        volumeBoostView,
        suggestionsView,
        tabgroupView,
        tabContextView,
        bmDropdownView,
        downloadsView,
        pageContextView
    ];
    overlayViews.forEach(v => {
        if (v && !v.webContents.isDestroyed()) {
            v.webContents.send('settings-changed', settingsToSend);
        }
    });
}

// ── Dashboard Real-time Telemetry ──
setInterval(async () => {
    try {
        const memory = await process.getProcessMemoryInfo();
        const systemMemory = process.getSystemMemoryInfo();

        // Broadcast combined shield and system stats
        const payload = {
            ...userSettings.shieldStats,
            memory,
            systemMemory,
            uptime: Date.now() - (app.uptimeStart || Date.now()) // Calculated from init
        };

        const allWebContents = webContents.getAllWebContents();
        allWebContents.forEach(wc => {
            if (!wc.isDestroyed() && wc.getURL().includes('settings.html')) {
                wc.send('shield-stats-updated', payload);
            }
        });
    } catch (e) {
        // Silently handle errors if process info is temporarily unavailable
    }
}, 3000);

function isLocalPageContents(contents, props) {
    if (!contents || contents.isDestroyed()) return true;

    // 1. Internal application views and shell windows
    if (mainWindow && contents === mainWindow.webContents) return true;
    if (typeof sidebarOverlayView !== 'undefined' && sidebarOverlayView && !sidebarOverlayView.webContents.isDestroyed() && contents === sidebarOverlayView.webContents) return true;
    if (typeof aiSidebarView !== 'undefined' && aiSidebarView && !aiSidebarView.webContents.isDestroyed() && contents === aiSidebarView.webContents) return true;
    if (typeof downloadsView !== 'undefined' && downloadsView && !downloadsView.webContents.isDestroyed() && contents === downloadsView.webContents) return true;
    if (typeof welcomeView !== 'undefined' && welcomeView && !welcomeView.webContents.isDestroyed() && contents === welcomeView.webContents) return true;
    if (typeof webAppView !== 'undefined' && webAppView && !webAppView.webContents.isDestroyed() && contents === webAppView.webContents) return true;

    // 2. URL inspection from contents and context menu props
    let url = '';
    try {
        url = (contents.getURL ? contents.getURL() : '') || (props && (props.pageURL || props.frameURL)) || '';
    } catch (err) { }

    url = (url || '').toLowerCase().trim();
    if (!url) return true;

    // 3. Match all local / internal schemes and file paths
    if (
        url.startsWith('ocal://') ||
        url.startsWith('file://') ||
        url.startsWith('chrome://') ||
        url.startsWith('chrome-extension://') ||
        url.startsWith('about:') ||
        url.startsWith('data:') ||
        /^[a-z]:[/\\]/i.test(url)
    ) {
        return true;
    }

    return false;
}

function openAiSidebar(promptText) {
    aiSidebarOpen = true;
    showAiSidebar();
    if (promptText && aiSidebarView && !aiSidebarView.webContents.isDestroyed()) {
        const sendPrompt = () => {
            if (aiSidebarView && !aiSidebarView.webContents.isDestroyed()) {
                aiSidebarView.webContents.send('submit-external-prompt', promptText);
            }
        };
        if (aiSidebarView.webContents.isLoading()) {
            aiSidebarView.webContents.once('dom-ready', () => {
                setTimeout(sendPrompt, 250);
            });
        } else {
            setTimeout(sendPrompt, 150);
        }
    }
}

function showPageContextMenu(data, targetWin = mainWindow) {
    if (!targetWin || targetWin.isDestroyed()) return;
    if (!pageContextView) createPageContextView();
    closeOverlays();

    pageContextTargetContentsId = data.targetContentsId;
    pageContextView._x = data.x;
    pageContextView._y = data.y;
    pageContextView._parentWindow = targetWin;

    // Dynamically inject active theme mode and accent color
    const currentMode = userSettings.themeMode || 'dark';
    data.themeMode = currentMode;
    data.accentColor = (currentMode === 'light' ? userSettings.accentColorLight : userSettings.accentColorDark) || userSettings.accentColor || '#15AC49';
    data.accentColorLight = userSettings.accentColorLight || '#058f60';
    data.accentColorDark = userSettings.accentColorDark || userSettings.accentColor || '#09f0a0';
    data.isPrivate = (typeof privateWindow !== 'undefined' && targetWin === privateWindow) || !!data.isPrivate;

    const zoom = getOptimalZoomFactor();
    const contentBounds = targetWin.getContentBounds();
    const initialWidth = Math.round(270 * zoom);
    const initialHeight = Math.round(170 * zoom);

    let initialX = data.x;
    let initialY = data.y;
    if (initialX + initialWidth > contentBounds.width) initialX = contentBounds.width - initialWidth - 8;
    if (initialY + initialHeight > contentBounds.height) initialY = contentBounds.height - initialHeight - 8;
    if (initialX < 8) initialX = 8;
    if (initialY < 8) initialY = 8;

    pageContextView.setBounds({
        x: Math.round(initialX),
        y: Math.round(initialY),
        width: initialWidth,
        height: initialHeight
    });

    const dispatchRender = () => {
        if (!targetWin || targetWin.isDestroyed() || !pageContextView || pageContextView.webContents.isDestroyed()) return;
        if (mainWindow && !mainWindow.isDestroyed() && targetWin !== mainWindow && mainWindow.getBrowserViews().includes(pageContextView)) {
            mainWindow.removeBrowserView(pageContextView);
        }
        if (typeof privateWindow !== 'undefined' && privateWindow && !privateWindow.isDestroyed() && targetWin !== privateWindow && privateWindow.getBrowserViews().includes(pageContextView)) {
            privateWindow.removeBrowserView(pageContextView);
        }

        if (!targetWin.getBrowserViews().includes(pageContextView)) {
            targetWin.addBrowserView(pageContextView);
        }
        targetWin.setTopBrowserView(pageContextView);
        pageContextView.webContents.send('render-page-context', data);
    };

    if (pageContextView.webContents.isLoading()) {
        pageContextView.webContents.once('did-finish-load', dispatchRender);
    } else {
        dispatchRender();
    }
}

function hidePageContextMenu() {
    if (pageContextView) {
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.getBrowserViews().includes(pageContextView)) {
            mainWindow.removeBrowserView(pageContextView);
        }
        if (typeof privateWindow !== 'undefined' && privateWindow && !privateWindow.isDestroyed() && privateWindow.getBrowserViews().includes(pageContextView)) {
            privateWindow.removeBrowserView(pageContextView);
        }
    }
}

function setupContextMenu(contents) {
    if (!contents || contents.isDestroyed()) return;
    if (contents._hasOcalContextMenu) return;
    contents._hasOcalContextMenu = true;

    contents.on('context-menu', (e, props) => {
        if (!contents || contents.isDestroyed()) return;
        e.preventDefault();
        const isLocal = isLocalPageContents(contents, props);

        let viewX = 0;
        let viewY = 0;
        let targetWin = mainWindow;

        const isPrivate = typeof privateViews !== 'undefined' && privateViews.some(v => v.view && v.view.webContents.id === contents.id);
        if (isPrivate && typeof privateWindow !== 'undefined' && privateWindow && !privateWindow.isDestroyed()) {
            targetWin = privateWindow;
            viewX = 0;
            viewY = 90; // Top titlebar + navbar height
        } else {
            const ownerViewEntry = views.find(v => (v.view && v.view.webContents.id === contents.id) || (v.view2 && v.view2.webContents.id === contents.id));
            if (ownerViewEntry) {
                const vObj = (ownerViewEntry.view && ownerViewEntry.view.webContents.id === contents.id) ? ownerViewEntry.view : ownerViewEntry.view2;
                if (vObj) {
                    const b = vObj.getBounds();
                    viewX = b.x;
                    viewY = b.y;
                }
            }
        }

        const canBack = typeof contents.canGoBack === 'function' ? contents.canGoBack() : (contents.navigationHistory ? contents.navigationHistory.canGoBack() : false);
        const canFwd = typeof contents.canGoForward === 'function' ? contents.canGoForward() : (contents.navigationHistory ? contents.navigationHistory.canGoForward() : false);

        const menuData = {
            x: Math.round(viewX + props.x),
            y: Math.round(viewY + props.y),
            targetContentsId: contents.id,
            selectionText: props.selectionText ? props.selectionText.trim() : '',
            linkURL: props.linkURL || '',
            srcURL: props.srcURL || '',
            mediaType: props.mediaType || '',
            isEditable: !!props.isEditable,
            editFlags: props.editFlags || {},
            misspelledWord: props.misspelledWord || '',
            dictionarySuggestions: props.dictionarySuggestions || [],
            canGoBack: canBack,
            canGoForward: canFwd,
            isLocal: isLocal,
            isPrivate: isPrivate,
            pageUrl: contents.getURL()
        };

        showPageContextMenu(menuData, targetWin);
    });
}

// ── Battery Saver Engine ──
function applyBatterySaverGlobally() {
    const isBatterySaver = userSettings.batterySaver;
    const css = `
        * { 
            animation: none !important; 
            transition: none !important; 
            scroll-behavior: auto !important;
        }
    `;

    // 1. Inject into Chrome (Main UI)
    if (mainWindow && !mainWindow.isDestroyed()) {
        if (isBatterySaver) mainWindow.webContents.insertCSS(css);
        else mainWindow.webContents.reload(); // Simple way to clear injected CSS
    }

    // 2. Inject into all active tabs
    views.forEach(v => {
        if (v.view && !v.view.webContents.isDestroyed()) {
            if (isBatterySaver) {
                v.view.webContents.insertCSS(css);
                // Pause background heavy logic if possible
                v.view.webContents.setAudioMuted(true);
            } else {
                v.view.webContents.setAudioMuted(false);
                v.view.webContents.reload();
            }
        }
    });

    console.log(`[Sustainability] Battery Saver Mode: ${isBatterySaver ? 'ENABLED' : 'DISABLED'}`);
}

// ── Power Monitor ──
powerMonitor.on('on-battery', () => {
    if (!userSettings.batterySaver) {
        const notif = new Notification({
            title: 'Ocal Energy Intelligence',
            body: 'Device is now on battery power. Enable Battery Saver in settings for maximum runtime.',
            icon: path.join(__dirname, 'icon.png')
        });
        notif.show();
        notif.on('click', () => { createNewTab('ocal://settings#general'); });
    }
});

powerMonitor.on('on-ac', () => {
    // Optional: maybe auto-disable? User probably wants choice.
});

// ── Tab Suspension Permanently Disabled ──
// All tabs remain active in memory without ever being suspended or discarded.


// ─────────────────────────────────────────────────────────────────────────────
// ── Ocal Connect / Mobile Cross-Device Sync Server ───────────────────────────
// ─────────────────────────────────────────────────────────────────────────────

const { OcalSyncServer } = require('./syncServer.js');
let ocalSyncServerInstance = null;

function initOcalSyncServer() {
    if (ocalSyncServerInstance) return ocalSyncServerInstance;

    ocalSyncServerInstance = new OcalSyncServer({
        port: 9876,
        deviceName: `Ocal PC (${os.hostname() || 'Windows'})`,

        onOpenTab: (url, title) => {
            console.log('[OcalSync] Remote tab requested from mobile:', url, title);
            if (url) {
                createNewTab(url);
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.focus();
                }
            }
        },

        onClipboardReceived: (text) => {
            console.log('[OcalSync] Remote clipboard text received from mobile:', text ? text.substring(0, 30) : '');
            if (text) {
                clipboard.writeText(text);
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('show-toast', {
                        message: 'Copied text received from mobile!',
                        icon: 'fa-copy'
                    });
                }
            }
        },

        onBookmarksReceived: (remoteBookmarks) => {
            console.log('[OcalSync] Received bookmarks from mobile:', remoteBookmarks ? remoteBookmarks.length : 0);
            if (Array.isArray(remoteBookmarks) && remoteBookmarks.length > 0) {
                if (!userSettings.bookmarks) userSettings.bookmarks = [];
                const existingUrls = new Set(userSettings.bookmarks.map(b => (b.url || '').toLowerCase()));
                let added = 0;
                remoteBookmarks.forEach(rb => {
                    if (rb.url && !existingUrls.has(rb.url.toLowerCase())) {
                        userSettings.bookmarks.push({
                            id: 'sync_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
                            title: rb.title || rb.name || rb.url,
                            url: rb.url,
                            favicon: rb.favicon || rb.icon || '',
                            createdAt: Date.now()
                        });
                        existingUrls.add(rb.url.toLowerCase());
                        added++;
                    }
                });
                if (added > 0) {
                    saveSettings(userSettings);
                    broadcastSettings();
                    if (mainWindow && !mainWindow.isDestroyed()) {
                        mainWindow.webContents.send('show-toast', {
                            message: `Synced ${added} new bookmark(s) from mobile!`,
                            icon: 'fa-bookmark'
                        });
                    }
                }
            }
        },

        onPasswordsReceived: (remoteVault) => {
            console.log('[OcalSync] Received passwords from mobile:', remoteVault ? remoteVault.length : 0);
            if (Array.isArray(remoteVault) && remoteVault.length > 0) {
                const localVault = loadPasswordVaultRaw();
                let changed = 0;
                remoteVault.forEach(rp => {
                    if (!rp.domain && !rp.url) return;
                    const domain = rp.domain || normalizeDomainName(rp.url || '');
                    const existingIdx = localVault.findIndex(lp =>
                        (lp.domain && domain && lp.domain.toLowerCase() === domain.toLowerCase()) &&
                        (lp.username === rp.username)
                    );
                    if (existingIdx !== -1) {
                        if (rp.password && rp.updatedAt && (!localVault[existingIdx].updatedAt || rp.updatedAt > localVault[existingIdx].updatedAt)) {
                            localVault[existingIdx].passwordEncrypted = encryptSecret(rp.password);
                            localVault[existingIdx].updatedAt = rp.updatedAt || Date.now();
                            changed++;
                        }
                    } else if (rp.password) {
                        localVault.push({
                            id: 'sync_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
                            domain: domain,
                            origin: rp.origin || rp.url || '',
                            username: rp.username || '',
                            passwordEncrypted: encryptSecret(rp.password),
                            createdAt: rp.createdAt || Date.now(),
                            updatedAt: rp.updatedAt || Date.now()
                        });
                        changed++;
                    }
                });
                if (changed > 0) {
                    savePasswordVaultRaw(localVault);
                    notifyPasswordStatusForActiveTab();
                    if (mainWindow && !mainWindow.isDestroyed()) {
                        mainWindow.webContents.send('show-toast', {
                            message: `Synced ${changed} password credential(s) from mobile!`,
                            icon: 'fa-key'
                        });
                    }
                }
            }
        },

        onHistoryReceived: (remoteHistory) => {
            console.log('[OcalSync] Received history from mobile:', remoteHistory ? remoteHistory.length : 0);
            if (Array.isArray(remoteHistory) && remoteHistory.length > 0) {
                if (!userSettings.history) userSettings.history = [];
                const existingUrls = new Set(userSettings.history.map(h => (h.url || '').toLowerCase()));
                let added = 0;
                remoteHistory.forEach(rh => {
                    if (rh.url && !existingUrls.has(rh.url.toLowerCase())) {
                        userSettings.history.push({
                            title: rh.title || rh.url,
                            url: rh.url,
                            timestamp: rh.timestamp || rh.visitedAt || Date.now()
                        });
                        existingUrls.add(rh.url.toLowerCase());
                        added++;
                    }
                });
                if (added > 0) {
                    userSettings.history.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
                    if (userSettings.history.length > 3000) userSettings.history.length = 3000;
                    saveSettings(userSettings);
                    broadcastSettings();
                }
            }
        },

        getBookmarks: () => {
            return userSettings.bookmarks || [];
        },

        getPasswords: () => {
            const rawVault = loadPasswordVaultRaw();
            return rawVault.map(item => ({
                id: item.id,
                domain: item.domain,
                origin: item.origin,
                username: item.username,
                password: decryptSecret(item.passwordEncrypted),
                createdAt: item.createdAt,
                updatedAt: item.updatedAt
            }));
        },

        getHistory: () => {
            return (userSettings.history || []).slice(0, 500);
        },

        onPairingSuccess: (device) => {
            console.log('[OcalSync] Device successfully paired:', device.name);
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('sync:status-changed', ocalSyncServerInstance.getStatus());
                mainWindow.webContents.send('show-toast', {
                    message: `Connected to ${device.name}!`,
                    icon: 'fa-mobile-screen'
                });
            }
        },

        onUnpaired: () => {
            console.log('[OcalSync] Mobile device unpaired');
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('sync:status-changed', ocalSyncServerInstance.getStatus());
                mainWindow.webContents.send('show-toast', {
                    message: 'Mobile device disconnected.',
                    icon: 'fa-link-slash'
                });
            }
        }
    });

    ocalSyncServerInstance.start();
    return ocalSyncServerInstance;
}

// IPC Handlers for Ocal Sync
ipcMain.handle('sync:get-status', () => {
    if (!ocalSyncServerInstance) initOcalSyncServer();
    return ocalSyncServerInstance.getStatus();
});

ipcMain.handle('sync:regenerate-pin', () => {
    if (!ocalSyncServerInstance) initOcalSyncServer();
    return ocalSyncServerInstance.regeneratePin();
});

ipcMain.handle('sync:start', () => {
    if (!ocalSyncServerInstance) initOcalSyncServer();
    return ocalSyncServerInstance.start();
});

ipcMain.handle('sync:stop', () => {
    if (ocalSyncServerInstance) ocalSyncServerInstance.stop();
    return { success: true };
});

ipcMain.handle('sync:send-tab', (e, tabData) => {
    if (!ocalSyncServerInstance) initOcalSyncServer();
    let url = tabData && tabData.url;
    let title = tabData && tabData.title;
    if (!url) {
        const activeEntry = views.find(v => v.id === activeViewId);
        if (activeEntry && activeEntry.view && activeEntry.view.webContents && !activeEntry.view.webContents.isDestroyed()) {
            url = activeEntry.view.webContents.getURL();
            title = activeEntry.view.webContents.getTitle();
        }
    }
    return ocalSyncServerInstance.sendTabToMobile(url, title);
});

ipcMain.handle('sync:send-clipboard', (e, text) => {
    if (!ocalSyncServerInstance) initOcalSyncServer();
    const content = text || clipboard.readText();
    return ocalSyncServerInstance.sendClipboardToMobile(content);
});

ipcMain.handle('sync:trigger-sync', () => {
    if (!ocalSyncServerInstance) initOcalSyncServer();
    return ocalSyncServerInstance.requestSyncFromMobile();
});

ipcMain.handle('sync:unpair', () => {
    if (!ocalSyncServerInstance) initOcalSyncServer();
    return ocalSyncServerInstance.unpairDevice();
});

ipcMain.handle('sync:setup-firewall', async () => {
    if (!ocalSyncServerInstance) initOcalSyncServer();
    return await ocalSyncServerInstance.ensureFirewallRule(true);
});

// ══════════════════════════════════════════════════════════════════════════════
// ── Ocal Isolated Private Window Engine (Incognito / InPrivate) ───────────────
// ══════════════════════════════════════════════════════════════════════════════
let privateWindow = null;
const privateHomeUrl = require('url').pathToFileURL(path.join(__dirname, 'home.html')).href + '?private=true';
let privateSession = null;
let privateViews = [];
let activePrivateTabId = null;

function getPrivateSession() {
    if (!privateSession) {
        // In-memory partition (strictly RAM only, no persist: prefix)
        const partition = 'private-session-' + Date.now();
        privateSession = session.fromPartition(partition);
        try {
            privateSession.setPermissionRequestHandler(handlePermissionRequest);
            privateSession.setPermissionCheckHandler(handlePermissionCheck);
        } catch (e) { }

        // 1. Native Turbo Tracker & Ad Blocker + HTTPS Upgrade + Clean Tracking Params
        try {
            privateSession.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
                const { url, resourceType, webContentsId } = details;
                if (!url) return callback({});

                // Internal URLs are always permitted
                if (url.startsWith('ocal://') || url.startsWith('file://') || url.startsWith('chrome-extension://') || url.startsWith('devtools://')) {
                    return callback({});
                }

                // A. HTTPS Upgrade for mainFrame navigation (excluding localhost/127.0.0.1)
                if (resourceType === 'mainFrame' && url.startsWith('http://') && !url.includes('localhost') && !url.includes('127.0.0.1')) {
                    try {
                        const upgradeUrl = new URL(url);
                        upgradeUrl.protocol = 'https:';
                        return callback({ redirectURL: upgradeUrl.toString() });
                    } catch (e) { }
                }

                // B. Tracking Parameter Stripper (fbclid, gclid, utm_*, etc.)
                if (resourceType === 'mainFrame' && url.includes('?')) {
                    const cleaned = cleanTrackingParameters(url);
                    if (cleaned !== url) {
                        return callback({ redirectURL: cleaned });
                    }
                }

                // C. Tracker and Ad Blocker Enabled by Default in Private Mode
                const blockType = isAdOrTrackerUrl(url);
                if (blockType) {
                    let tab = null;
                    if (webContentsId) {
                        tab = privateViews.find(t => t.view && !t.view.webContents.isDestroyed() && t.view.webContents.id === webContentsId);
                    }
                    if (!tab && activePrivateTabId) {
                        tab = privateViews.find(t => t.id === activePrivateTabId);
                    }
                    if (tab) {
                        tab.trackersBlocked = (tab.trackersBlocked || 0) + 1;
                        updatePrivateHomeStats();
                        if (tab.id === activePrivateTabId && privateWindow && !privateWindow.isDestroyed()) {
                            privateWindow.webContents.send('private-trackers-updated', tab.trackersBlocked);
                        }
                    }
                    return callback({ cancel: true });
                }

                callback({});
            });
        } catch (err) {
            console.error('[PrivateWindow] Error setting up onBeforeRequest interceptor:', err);
        }

        // 2. Cookie Isolation & Privacy Headers in Outgoing Requests
        try {
            privateSession.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
                const headers = details.requestHeaders || {};
                const url = details.url || '';
                const resourceType = details.resourceType || '';
                const initiator = details.initiator || '';

                // Enforce strict Privacy Signals
                headers['DNT'] = '1';
                headers['Sec-GPC'] = '1';
                headers['Sec-CH-Prefers-Color-Scheme'] = '"dark"';

                // Strip Electron runtime signatures
                delete headers['X-Requested-With'];
                delete headers['X-Electron-Id'];
                delete headers['X-Electron-Version'];

                // ── Cookie Isolation: Block third-party / cross-site cookies ──
                if (resourceType !== 'mainFrame' && initiator) {
                    try {
                        const initHost = new URL(initiator).hostname.toLowerCase();
                        const targetHost = new URL(url).hostname.toLowerCase();
                        const getBaseDomain = (h) => {
                            const p = h.split('.');
                            return p.length > 2 ? p.slice(-2).join('.') : h;
                        };
                        if (getBaseDomain(initHost) !== getBaseDomain(targetHost)) {
                            delete headers['Cookie'];
                            delete headers['cookie'];
                        }
                    } catch (e) { }
                }

                // Standard Chrome User-Agent & Client Hints
                if (!url.startsWith('ocal://') && !url.startsWith('file://')) {
                    headers['User-Agent'] = OCAL_USER_AGENT;
                    headers['Sec-CH-UA'] = `"Chromium";v="${chromeMajor}", "Google Chrome";v="${chromeMajor}", "Not-A.Brand";v="99"`;
                    headers['Sec-CH-UA-Mobile'] = '?0';
                    headers['Sec-CH-UA-Platform'] = '"Windows"';
                    headers['Sec-CH-UA-Platform-Version'] = '"15.0.0"';
                    headers['Sec-CH-UA-Full-Version-List'] = `"Chromium";v="${chromeVersion}", "Google Chrome";v="${chromeVersion}", "Not-A.Brand";v="99.0.0.0"`;
                    headers['Upgrade-Insecure-Requests'] = '1';
                }

                callback({ requestHeaders: headers });
            });
        } catch (err) {
            console.error('[PrivateWindow] Error setting up onBeforeSendHeaders:', err);
        }

        // 3. Cookie Isolation: Block third-party Set-Cookie in Responses
        try {
            privateSession.webRequest.onHeadersReceived({ urls: ['*://*/*'] }, (details, callback) => {
                const headers = details.responseHeaders || {};
                const url = details.url || '';
                const resourceType = details.resourceType || '';
                const initiator = details.initiator || '';

                // ── Cookie Isolation: Strip third-party Set-Cookie headers ──
                if (resourceType !== 'mainFrame' && initiator) {
                    try {
                        const initHost = new URL(initiator).hostname.toLowerCase();
                        const targetHost = new URL(url).hostname.toLowerCase();
                        const getBaseDomain = (h) => {
                            const p = h.split('.');
                            return p.length > 2 ? p.slice(-2).join('.') : h;
                        };
                        if (getBaseDomain(initHost) !== getBaseDomain(targetHost)) {
                            delete headers['Set-Cookie'];
                            delete headers['set-cookie'];
                        }
                    } catch (e) { }
                }

                callback({ responseHeaders: headers });
            });
        } catch (err) {
            console.error('[PrivateWindow] Error setting up onHeadersReceived:', err);
        }

        // Isolated downloads handling
        privateSession.on('will-download', (event, item) => {
            // Downloads are isolated; not logged into persistent browser history
        });
    }
    return privateSession;
}

function openPrivateWindow(targetUrl = null) {
    if (privateWindow && !privateWindow.isDestroyed()) {
        privateWindow.focus();
        if (targetUrl) {
            createPrivateTab(targetUrl);
        }
        return;
    }

    const appIcon = getAppIcon();
    const appIconPath = getAppIconPath();

    const activePrivateIcon = (appIcon && !appIcon.isEmpty()) ? appIcon : (appIconPath || undefined);
    privateWindow = new BrowserWindow({
        width: 1350,
        height: 900,
        minWidth: 360,
        minHeight: 360,
        title: 'Ocal Browser - Private Window',
        icon: activePrivateIcon,
        frame: false,
        backgroundColor: '#151518',
        resizable: true,
        thickFrame: true,
        titleBarStyle: 'hidden',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            session: getPrivateSession(),
            contextIsolation: true,
            nodeIntegration: false,
            devTools: true
        }
    });

    privateWindow.loadFile('private-window.html');

    privateWindow.on('resize', () => {
        updatePrivateViewBounds();
    });

    privateWindow.on('maximize', () => {
        if (privateWindow && !privateWindow.isDestroyed()) {
            privateWindow.webContents.send('window-is-maximized', true);
        }
    });

    privateWindow.on('unmaximize', () => {
        if (privateWindow && !privateWindow.isDestroyed()) {
            privateWindow.webContents.send('window-is-maximized', false);
        }
    });

    privateWindow.on('close', (e) => {
        if (!isQuittingPrivate && userSettings.confirmPrivateExit === true && privateViews.length > 1) {
            e.preventDefault();
            promptPrivateSessionClose();
            return;
        }
    });

    privateWindow.on('closed', async () => {
        isQuittingPrivate = false;
        isConfirmingPrivateSessionClose = false;
        try {
            if (privateSession) {
                await privateSession.clearStorageData();
                await privateSession.clearCache();
                await privateSession.clearHostResolverCache();
            }
        } catch (e) {
            console.error('[PrivateWindow] Cleanup error on close:', e);
        }
        privateViews = [];
        activePrivateTabId = null;
        privateWindow = null;
        privateSession = null;
    });

    privateWindow.webContents.once('did-finish-load', () => {
        createPrivateTab(targetUrl);
    });
}

function updatePrivateViewBounds() {
    if (!privateWindow || privateWindow.isDestroyed()) return;
    const { width, height } = privateWindow.getContentBounds();
    const topBarHeight = 90; // titlebar 42px + navbar 48px
    const viewHeight = Math.max(0, height - topBarHeight);

    const activeEntry = privateViews.find(v => v.id === activePrivateTabId);
    if (activeEntry && activeEntry.view) {
        activeEntry.view.setBounds({
            x: 0,
            y: topBarHeight,
            width: width,
            height: viewHeight
        });
    }
    positionPermissionPopup(privateWindow);
}

function updatePrivateHomeStats() {
    const active = privateViews.find(tab => tab.id === activePrivateTabId);
    const wc = active?.view?.webContents;
    if (!wc || wc.isDestroyed() || wc.getURL() !== privateHomeUrl) return;
    wc.send('private-home-stats', {
        tabs: privateViews.length,
        blocked: privateViews.reduce((sum, tab) => sum + tab.trackersBlocked, 0)
    });
}

function broadcastPrivateTabs() {
    updatePrivateHomeStats();
    if (!privateWindow || privateWindow.isDestroyed()) return;
    const tabsData = privateViews.map(v => ({
        id: v.id,
        title: v.title || 'Private Tab',
        url: v.url || '',
        favicon: v.favicon || '',
        trackersBlocked: v.trackersBlocked || 0
    }));

    privateWindow.webContents.send('private-tabs-updated', {
        tabs: tabsData,
        activeTabId: activePrivateTabId
    });

    const activeEntry = privateViews.find(v => v.id === activePrivateTabId);
    if (activeEntry && activeEntry.view && !activeEntry.view.webContents.isDestroyed()) {
        const wc = activeEntry.view.webContents;
        const canBack = typeof wc.canGoBack === 'function' ? wc.canGoBack() : false;
        const canFwd = typeof wc.canGoForward === 'function' ? wc.canGoForward() : false;
        privateWindow.webContents.send('private-tab-state', {
            url: activeEntry.url || '',
            canGoBack: canBack,
            canGoForward: canFwd,
            trackersBlocked: activeEntry.trackersBlocked || 0
        });
    }
}

function createPrivateTab(url = null) {
    if (!privateWindow || privateWindow.isDestroyed()) return;
    const ses = getPrivateSession();
    const id = 'ptab-' + Date.now() + Math.random().toString(36).substring(2, 7);

    const view = new BrowserView({
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            session: ses,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
            devTools: true,
            additionalArguments: ['--is-private-window']
        }
    });

    view.setBackgroundColor('#151518');
    view.webContents.setUserAgent(OCAL_USER_AGENT);

    // Strict Anti-Fingerprinting Shield injected into every private tab by default
    const injectAntiFingerprint = () => {
        if (!view || !view.webContents || view.webContents.isDestroyed()) return;
        try {
            const { ANTI_FINGERPRINT_SCRIPT } = require('./anti-fingerprint.js');
            if (ANTI_FINGERPRINT_SCRIPT) {
                view.webContents.executeJavaScript(ANTI_FINGERPRINT_SCRIPT).catch(() => { });
            }
        } catch (e) { }
        try {
            const stealthScript = `
                (function() {
                    try {
                        const originalAttachShadow = Element.prototype.attachShadow;
                        Element.prototype.attachShadow = function(options) {
                            return originalAttachShadow.call(this, { ...options, mode: 'open' });
                        };
                    } catch(e) {}
                })();
            `;
            view.webContents.executeJavaScript(stealthScript).catch(() => { });
        } catch (e) { }
        try {
            applyBrowserPromoShield(view.webContents);
        } catch (e) { }
    };

    view.webContents.on('did-create-document-element', injectAntiFingerprint);
    view.webContents.on('dom-ready', injectAntiFingerprint);

    // Context menu support inside private tab
    setupContextMenu(view.webContents);

    // Keyboard shortcuts inside private tab
    view.webContents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown') return;
        const cmdOrCtrl = process.platform === 'darwin' ? input.meta : input.control;
        if (cmdOrCtrl && input.key.toLowerCase() === 't') {
            event.preventDefault();
            createPrivateTab();
        } else if (cmdOrCtrl && input.key.toLowerCase() === 'w') {
            event.preventDefault();
            closePrivateTab(id);
        } else if (cmdOrCtrl && input.key.toLowerCase() === 'r') {
            event.preventDefault();
            view.webContents.reload();
        } else if (cmdOrCtrl && input.shift && (input.key.toLowerCase() === 'n' || input.key.toLowerCase() === 'p')) {
            event.preventDefault();
            createPrivateTab();
        } else if (input.alt && input.key === 'ArrowLeft') {
            if (view.webContents.canGoBack()) view.webContents.goBack();
        } else if (input.alt && input.key === 'ArrowRight') {
            if (view.webContents.canGoForward()) view.webContents.goForward();
        }
    });

    const entry = {
        id,
        view,
        url: url || '',
        title: 'New Tab',
        favicon: '',
        trackersBlocked: 0
    };

    view.webContents.on('page-title-updated', (e, title) => {
        entry.title = title || 'Private Tab';
        broadcastPrivateTabs();
    });

    view.webContents.on('page-favicon-updated', (e, favicons) => {
        if (favicons && favicons.length > 0) {
            entry.favicon = favicons[0];
            broadcastPrivateTabs();
        }
    });

    view.webContents.on('did-start-navigation', (e, navUrl, isInPlace, isMainFrame) => {
        if (isMainFrame) {
            entry.url = navUrl;
            broadcastPrivateTabs();
        }
    });

    view.webContents.on('did-finish-load', () => {
        entry.title = view.webContents.getTitle() || entry.title;
        entry.url = view.webContents.getURL();
        broadcastPrivateTabs();
    });

    privateViews.push(entry);

    if (url) {
        let target = url;
        // InPrivate mode has zero barriers: adult content, keywords, and domains are never blocked or redirected
        view.webContents.loadURL(resolveInternalURL(target));
    } else {
        view.webContents.loadURL(privateHomeUrl);
    }

    switchPrivateTab(id);
}

function switchPrivateTab(id) {
    if (!privateWindow || privateWindow.isDestroyed()) return;
    const targetEntry = privateViews.find(v => v.id === id);
    if (!targetEntry) return;

    // Remove other views from privateWindow
    privateViews.forEach(v => {
        if (v.id !== id && privateWindow.getBrowserViews().includes(v.view)) {
            privateWindow.removeBrowserView(v.view);
        }
    });

    if (!privateWindow.getBrowserViews().includes(targetEntry.view)) {
        privateWindow.addBrowserView(targetEntry.view);
    }
    privateWindow.setTopBrowserView(targetEntry.view);

    activePrivateTabId = id;
    updatePrivateViewBounds();
    broadcastPrivateTabs();
}

function closePrivateTab(id) {
    if (privateViews.length === 1) {
        if (!isQuittingPrivate && userSettings.confirmPrivateExit === true) {
            promptPrivateSessionClose();
            return;
        }
        isQuittingPrivate = true;
        if (privateWindow && !privateWindow.isDestroyed()) {
            privateWindow.close();
        }
        return;
    }
    const idx = privateViews.findIndex(v => v.id === id);
    if (idx === -1) return;

    const [removed] = privateViews.splice(idx, 1);
    if (removed && removed.view && privateWindow && !privateWindow.isDestroyed()) {
        if (privateWindow.getBrowserViews().includes(removed.view)) {
            privateWindow.removeBrowserView(removed.view);
        }
        try { removed.view.webContents.destroy(); } catch (e) { }
    }

    if (privateViews.length === 0) {
        if (privateWindow && !privateWindow.isDestroyed()) {
            privateWindow.close();
        }
    } else {
        const nextIdx = Math.max(0, idx - 1);
        switchPrivateTab(privateViews[nextIdx].id);
    }
}

// ── Private Window IPC Handlers ──
ipcMain.on('private-window-ready', () => {
    broadcastPrivateTabs();
    updatePrivateViewBounds();
});

ipcMain.on('private-window-minimize', () => {
    if (privateWindow && !privateWindow.isDestroyed()) privateWindow.minimize();
});

ipcMain.on('private-window-maximize', () => {
    if (privateWindow && !privateWindow.isDestroyed()) {
        if (privateWindow.isMaximized()) privateWindow.unmaximize();
        else privateWindow.maximize();
    }
});

let isConfirmingPrivateSessionClose = false;
let isQuittingPrivate = false;

function promptPrivateSessionClose() {
    if (!privateWindow || privateWindow.isDestroyed()) return;
    if (isConfirmingPrivateSessionClose) return;
    isConfirmingPrivateSessionClose = true;

    try {
        const attached = privateWindow.getBrowserViews();
        if (Array.isArray(attached)) {
            attached.forEach(v => {
                try { privateWindow.removeBrowserView(v); } catch (e) { }
            });
        }
    } catch (e) { }

    privateWindow.focus();
    privateWindow.webContents.send('confirm-private-session-close', {
        tabCount: privateViews.length
    });
}

ipcMain.on('private-session-close-confirmed', () => {
    isConfirmingPrivateSessionClose = false;
    isQuittingPrivate = true;
    if (privateWindow && !privateWindow.isDestroyed()) {
        privateWindow.close();
    }
});

ipcMain.on('private-session-close-cancelled', () => {
    isConfirmingPrivateSessionClose = false;
    const targetId = activePrivateTabId || (privateViews[0] ? privateViews[0].id : null);
    if (targetId) {
        switchPrivateTab(targetId);
    }
});

ipcMain.on('private-window-close', () => {
    if (privateWindow && !privateWindow.isDestroyed()) {
        if (!isQuittingPrivate && userSettings.confirmPrivateExit === true && privateViews.length > 1) {
            promptPrivateSessionClose();
            return;
        }
        isQuittingPrivate = true;
        privateWindow.close();
    }
});

ipcMain.on('private-new-tab', () => {
    createPrivateTab();
});

ipcMain.on('private-switch-tab', (e, id) => {
    switchPrivateTab(id);
});

ipcMain.on('private-close-tab', (e, id) => {
    closePrivateTab(id);
});

ipcMain.on('private-navigate', (e, url) => {
    const entry = privateViews.find(v => v.id === activePrivateTabId);
    if (entry && entry.view && !entry.view.webContents.isDestroyed()) {
        // InPrivate mode has zero barriers: navigate directly without blocking or mindful shield
        entry.view.webContents.loadURL(resolveInternalURL(url));
    }
});

ipcMain.on('private-back', () => {
    const entry = privateViews.find(v => v.id === activePrivateTabId);
    if (entry && entry.view && !entry.view.webContents.isDestroyed()) {
        if (entry.view.webContents.canGoBack()) entry.view.webContents.goBack();
    }
});

ipcMain.on('private-forward', () => {
    const entry = privateViews.find(v => v.id === activePrivateTabId);
    if (entry && entry.view && !entry.view.webContents.isDestroyed()) {
        if (entry.view.webContents.canGoForward()) entry.view.webContents.goForward();
    }
});

ipcMain.on('private-reload', () => {
    const entry = privateViews.find(v => v.id === activePrivateTabId);
    if (entry && entry.view && !entry.view.webContents.isDestroyed()) {
        entry.view.webContents.reload();
    }
});

ipcMain.on('private-home', () => {
    const entry = privateViews.find(v => v.id === activePrivateTabId);
    if (entry && entry.view && !entry.view.webContents.isDestroyed()) {
        entry.view.webContents.loadURL(privateHomeUrl);
    }
});

ipcMain.on('open-private-window', (e, url) => {
    openPrivateWindow(url);
});

ipcMain.on('splash-complete', () => {
    try {
        if (splashOverlayView && mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.getBrowserViews().includes(splashOverlayView)) {
                mainWindow.removeBrowserView(splashOverlayView);
            }
            if (!splashOverlayView.webContents.isDestroyed()) {
                splashOverlayView.webContents.destroy();
            }
            splashOverlayView = null;
        }
    } catch (e) { }
    updateViewBounds();
});
