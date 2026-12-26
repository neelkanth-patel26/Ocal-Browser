// Align Chromium identity on Google Auth pages (strip Electron brand from userAgentData,
// ensure standard window.chrome & webdriver=false) without modifying page DOM/events.
if (/^https:\/\/(accounts\.google\.com|myaccount\.google\.com|gds\.google\.com|accounts\.youtube\.com)$/i.test(location.origin)) {
    const { ipcRenderer, webFrame: _authWebFrame } = require('electron');
    const _chromeVer = (process.versions && process.versions.chrome) || '146.0.0.0';
    const _chromeMajor = _chromeVer.split('.')[0] || '146';
    if (_authWebFrame) {
        try {
            _authWebFrame.executeJavaScript(`
                (function() {
                    try {
                        const major = '${_chromeMajor}';
                        const full = '${_chromeVer}';
                        const brands = [
                            { brand: 'Chromium', version: major },
                            { brand: 'Google Chrome', version: major },
                            { brand: 'Not-A.Brand', version: '99' }
                        ];
                        const fullList = [
                            { brand: 'Chromium', version: full },
                            { brand: 'Google Chrome', version: full },
                            { brand: 'Not-A.Brand', version: '99.0.0.0' }
                        ];
                        const uad = {
                            get brands() { return brands; },
                            get mobile() { return false; },
                            get platform() { return 'Windows'; },
                            toJSON() { return { brands, mobile: false, platform: 'Windows' }; },
                            getHighEntropyValues() {
                                return Promise.resolve({
                                    brands,
                                    mobile: false,
                                    platform: 'Windows',
                                    platformVersion: '15.0.0',
                                    architecture: 'x86',
                                    bitness: '64',
                                    model: '',
                                    uaFullVersion: full,
                                    fullVersionList: fullList,
                                    wow64: false
                                });
                            }
                        };
                        Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => uad, enumerable: true, configurable: true });
                        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, enumerable: true, configurable: true });
                        if (!window.chrome) window.chrome = {};
                        if (!window.chrome.app) {
                            window.chrome.app = {
                                isInstalled: false,
                                InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
                                RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
                                getDetails: function() { return null; },
                                getIsInstalled: function() { return false; },
                                installState: function() {}
                            };
                        }
                        if (!window.chrome.csi) {
                            window.chrome.csi = function() {
                                return { onloadT: Date.now(), pageT: 100, startE: Date.now(), tran: 15 };
                            };
                        }
                        if (!window.chrome.loadTimes) {
                            window.chrome.loadTimes = function() {
                                const now = Date.now() / 1000;
                                return {
                                    requestTime: now, startLoadTime: now, commitLoadTime: now,
                                    finishDocumentLoadTime: now, finishLoadTime: now, firstPaintTime: now,
                                    firstPaintAfterLoadTime: 0, navigationType: 'Other',
                                    wasFetchedViaSpdy: true, wasNpnNegotiated: true,
                                    npnNegotiatedProtocol: 'h2', wasAlternateProtocolAvailable: false,
                                    connectionInfo: 'h2'
                                };
                            };
                        }
                    } catch (e) {}
                })();
            `).catch(() => {});
        } catch (e) {}
    }
    if (window.top === window && location.origin === 'https://accounts.google.com') {
        document.addEventListener('DOMContentLoaded', () => {
            const observer = new MutationObserver(checkRejection);
            function checkRejection() {
                const rejected = /\/(deniedsigninrejected|v3\/signin\/rejected)\/?$/i.test(location.pathname);
                const message = document.querySelector('main, [role="main"]')?.textContent || '';
                if (!rejected && !/this browser or app may not be secure/i.test(message)) return;
                observer.disconnect();
                ipcRenderer.send('google-signin-rejected');
            }
            observer.observe(document.body, { childList: true, subtree: true, characterData: true });
            checkRejection();
        }, { once: true });
    }
    // Keep autofill, theme scripts and other page modifications off Google Accounts.
    return;
}

const _earlyUrl = (typeof window !== 'undefined' && window.location && window.location.href) || '';
const _isTrustedAuthEarly = /^https:\/\/(accounts\.google\.com|myaccount\.google\.com|gds\.google\.com|ogs\.google\.com|accounts\.youtube\.com|challenges\.cloudflare\.com|login\.microsoftonline\.com|appleid\.apple\.com)(?=[:/?#]|$)/i.test(_earlyUrl);
const _isInternalEarly = _earlyUrl.startsWith('ocal://') || 
                         _earlyUrl.startsWith('file://') || 
                         _earlyUrl.includes('home.html') ||
                         (typeof window !== 'undefined' && window.location && window.location.protocol === 'chrome-extension:');

// ── Universal Chrome Extension Compatibility Polyfill ─────────────────────────
// ONLY load extension shim for extensions or internal browser pages
if (_isInternalEarly || (typeof window !== 'undefined' && window.location && window.location.protocol === 'chrome-extension:')) {
    try {
        require('./chrome-compat-shim.js');
    } catch (e) {}
}

// ── Anti-Bot Stealth Engine (Shield against bot detection / verification loops) ──
const { webFrame: _stealthWebFrame } = require('electron');
if (_stealthWebFrame && !_isInternalEarly && !_isTrustedAuthEarly) {
    try {
        _stealthWebFrame.executeJavaScript(`
(function() {
    'use strict';
    try {
        // 1. Standardize navigator.webdriver to false with native getter
        try {
            Object.defineProperty(Navigator.prototype, 'webdriver', {
                get: function() { return false; },
                enumerable: true,
                configurable: true
            });
            delete navigator.webdriver;
        } catch (e) {}

        // 2. Standardize window.chrome with genuine desktop Chrome properties
        if (!window.chrome) {
            window.chrome = {};
        }
        if (!window.chrome.app) {
            window.chrome.app = {
                isInstalled: false,
                InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
                RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
                getDetails: function() { return null; },
                getIsInstalled: function() { return false; },
                installState: function() {}
            };
        }
        if (!window.chrome.csi) {
            window.chrome.csi = function() {
                return {
                    onloadT: Date.now(),
                    pageT: (performance && performance.timing ? performance.timing.loadEventEnd - performance.timing.navigationStart : 0),
                    startE: Date.now(),
                    tran: 15
                };
            };
        }
        if (!window.chrome.loadTimes) {
            window.chrome.loadTimes = function() {
                const now = Date.now() / 1000;
                const navStart = (performance && performance.timing) ? performance.timing.navigationStart / 1000 : now;
                return {
                    requestTime: (performance && performance.timing) ? performance.timing.requestStart / 1000 : now,
                    startLoadTime: navStart,
                    commitLoadTime: (performance && performance.timing) ? performance.timing.responseStart / 1000 : now,
                    finishDocumentLoadTime: (performance && performance.timing) ? performance.timing.domContentLoadedEventEnd / 1000 : now,
                    finishLoadTime: (performance && performance.timing) ? performance.timing.loadEventEnd / 1000 : now,
                    firstPaintTime: (performance && performance.timing) ? performance.timing.responseStart / 1000 : now,
                    firstPaintAfterLoadTime: 0,
                    navigationType: 'Other',
                    wasFetchedViaSpdy: true,
                    wasNpnNegotiated: true,
                    npnNegotiatedProtocol: 'h2',
                    wasAlternateProtocolAvailable: false,
                    connectionInfo: 'h2'
                };
            };
        }

        // 3. Emulate standard Chrome plugins & mimeTypes
        try {
            if (!navigator.plugins || navigator.plugins.length === 0) {
                const pluginDefs = [
                    { name: 'PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format', mimeTypes: [{ type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' }, { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' }] },
                    { name: 'Chrome PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format', mimeTypes: [{ type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' }, { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' }] },
                    { name: 'Chromium PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format', mimeTypes: [{ type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' }, { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' }] },
                    { name: 'Microsoft Edge PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format', mimeTypes: [{ type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' }, { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' }] },
                    { name: 'WebKit built-in PDF', filename: 'internal-pdf-viewer', description: 'Portable Document Format', mimeTypes: [{ type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' }, { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' }] }
                ];

                const pluginArray = Object.create(PluginArray.prototype);
                const mimeTypeArray = Object.create(MimeTypeArray.prototype);

                let mIdxCount = 0;
                pluginDefs.forEach((p, idx) => {
                    const plugin = Object.create(Plugin.prototype);
                    Object.defineProperties(plugin, {
                        name: { value: p.name, enumerable: true },
                        filename: { value: p.filename, enumerable: true },
                        description: { value: p.description, enumerable: true },
                        length: { value: p.mimeTypes.length, enumerable: true }
                    });

                    p.mimeTypes.forEach((m, mIdx) => {
                        const mime = Object.create(MimeType.prototype);
                        Object.defineProperties(mime, {
                            type: { value: m.type, enumerable: true },
                            suffixes: { value: m.suffixes, enumerable: true },
                            description: { value: m.description, enumerable: true },
                            enabledPlugin: { value: plugin, enumerable: true }
                        });
                        Object.defineProperty(plugin, mIdx, { value: mime, enumerable: true });
                        Object.defineProperty(plugin, m.type, { value: mime, enumerable: false });

                        Object.defineProperty(mimeTypeArray, mIdxCount, { value: mime, enumerable: true });
                        Object.defineProperty(mimeTypeArray, m.type, { value: mime, enumerable: false });
                        mIdxCount++;
                    });

                    Object.defineProperty(pluginArray, idx, { value: plugin, enumerable: true });
                    Object.defineProperty(pluginArray, p.name, { value: plugin, enumerable: false });
                });

                Object.defineProperty(pluginArray, 'length', { value: pluginDefs.length, enumerable: true });
                Object.defineProperty(mimeTypeArray, 'length', { value: mIdxCount, enumerable: true });

                Object.defineProperty(Navigator.prototype, 'plugins', {
                    get: () => pluginArray,
                    enumerable: true,
                    configurable: true
                });

                Object.defineProperty(Navigator.prototype, 'mimeTypes', {
                    get: () => mimeTypeArray,
                    enumerable: true,
                    configurable: true
                });
            }
        } catch (e) {}

        // 4. Permissions API consistency for notifications
        try {
            if (navigator.permissions && navigator.permissions.query) {
                const origQuery = navigator.permissions.query;
                navigator.permissions.query = function(params) {
                    if (params && params.name === 'notifications') {
                        const s = (typeof Notification !== 'undefined' && Notification.permission === 'granted')
                            ? 'granted'
                            : (typeof Notification !== 'undefined' && Notification.permission === 'denied')
                                ? 'denied'
                                : 'prompt';
                        return Promise.resolve({
                            state: s,
                            name: 'notifications',
                            onchange: null
                        });
                    }
                    return origQuery.apply(this, arguments);
                };
                try {
                    navigator.permissions.query.toString = function() { return 'function query() { [native code] }'; };
                } catch (e) {}
            }
        } catch (e) {}

        // 5. Normalize navigator.userAgentData to strip Electron brand if present
        try {
            if (navigator.userAgentData && Array.isArray(navigator.userAgentData.brands)) {
                const hasElectron = navigator.userAgentData.brands.some(b => /electron|ocal/i.test(b.brand));
                if (hasElectron) {
                    const uaMatch = (navigator.userAgent || '').match(/Chrome\\/([\\d.]+)/);
                    const fullVer = uaMatch ? uaMatch[1] : '146.0.0.0';
                    const majorVer = fullVer.split('.')[0];
                    const cleanBrands = [
                        { brand: 'Chromium', version: majorVer },
                        { brand: 'Google Chrome', version: majorVer },
                        { brand: 'Not?A_Brand', version: '99' }
                    ];
                    const cleanFullList = [
                        { brand: 'Chromium', version: fullVer },
                        { brand: 'Google Chrome', version: fullVer },
                        { brand: 'Not?A_Brand', version: '99.0.0.0' }
                    ];
                    const origUAD = navigator.userAgentData;
                    const origGetHighEntropy = origUAD.getHighEntropyValues ? origUAD.getHighEntropyValues.bind(origUAD) : null;
                    const spoofedUAD = {
                        get brands() { return cleanBrands; },
                        get mobile() { return false; },
                        get platform() { return 'Windows'; },
                        toJSON() { return { brands: cleanBrands, mobile: false, platform: 'Windows' }; },
                        getHighEntropyValues(hints) {
                            if (!origGetHighEntropy) return Promise.resolve({ brands: cleanBrands, mobile: false, platform: 'Windows', fullVersionList: cleanFullList });
                            return origGetHighEntropy(hints).then(vals => ({
                                ...vals,
                                brands: cleanBrands,
                                fullVersionList: cleanFullList,
                                uaFullVersion: fullVer
                            }));
                        }
                    };
                    Object.defineProperty(Navigator.prototype, 'userAgentData', {
                        get: () => spoofedUAD,
                        enumerable: true,
                        configurable: true
                    });
                }
            }
        } catch (e) {}

        // 6. Clean function toString formatting
        const formatNative = (fn, name) => {
            try {
                Object.defineProperty(fn, 'toString', {
                    value: function() { return 'function ' + (name || fn.name || '') + '() { [native code] }'; },
                    configurable: true,
                    writable: true
                });
            } catch (e) {}
        };
        if (window.chrome && window.chrome.loadTimes) formatNative(window.chrome.loadTimes, 'loadTimes');
        if (window.chrome && window.chrome.csi) formatNative(window.chrome.csi, 'csi');
    } catch (e) {}
})();
        `).catch(() => {});
    } catch (e) {}
}

// ── Device Anti-Fingerprinting Shield (Active by default for privacy) ──
if (_stealthWebFrame && !_isInternalEarly && !_isTrustedAuthEarly) {
    try {
        let isAntiFingerprint = true;
        try {
            const { ipcRenderer: _fpIpc } = require('electron');
            if (_fpIpc && _fpIpc.sendSync) {
                const res = _fpIpc.sendSync('get-fingerprint-protection-sync');
                if (typeof res === 'boolean') isAntiFingerprint = res;
            }
        } catch (e) {}

        if (isAntiFingerprint) {
            const { ANTI_FINGERPRINT_SCRIPT } = require('./anti-fingerprint.js');
            if (ANTI_FINGERPRINT_SCRIPT) {
                _stealthWebFrame.executeJavaScript(ANTI_FINGERPRINT_SCRIPT).catch(() => {});
            }
        }

        // ── Browser Promo Shield (Search Engine Download Promo Killer) ──
        try {
            const { isPromoSearchPage, BROWSER_PROMO_CSS, BROWSER_PROMO_CLEANER_SCRIPT } = require('./browser-promo-shield.js');
            if (isPromoSearchPage(_earlyUrl) && _stealthWebFrame && BROWSER_PROMO_CSS) {
                _stealthWebFrame.insertCSS(BROWSER_PROMO_CSS);
            }
            if (isPromoSearchPage(_earlyUrl) && _stealthWebFrame && BROWSER_PROMO_CLEANER_SCRIPT) {
                _stealthWebFrame.executeJavaScript(BROWSER_PROMO_CLEANER_SCRIPT).catch(() => {});
            }
        } catch (e) {}
    } catch (e) {}
}

// ── Browser Promo Shield Early DOM Style Injection ──
(function initEarlyPromoShield() {
    try {
        const url = (typeof window !== 'undefined' && window.location && window.location.href) || '';
        const isInternal = url.startsWith('ocal://') || 
                           url.startsWith('file://') || 
                           url.includes('home.html') ||
                           url.startsWith('chrome-extension://');
        if (isInternal) return;

        const { isPromoSearchPage, BROWSER_PROMO_CSS } = require('./browser-promo-shield.js');
        if (isPromoSearchPage(url) && BROWSER_PROMO_CSS) {
            const applyPromoStyle = () => {
                if (document.getElementById('ocal-browser-promo-shield-style')) return;
                const style = document.createElement('style');
                style.id = 'ocal-browser-promo-shield-style';
                style.textContent = BROWSER_PROMO_CSS;
                const target = document.head || document.documentElement;
                if (target) target.appendChild(style);
            };
            if (document.head || document.documentElement) {
                applyPromoStyle();
            } else {
                document.addEventListener('DOMContentLoaded', applyPromoStyle, { once: true });
            }
        }
    } catch (e) {}
})();


// ── Seamless Early Webview Corner Rounding & Scrollbar Masking (Active Before Page Loads) ──
(function initEarlyCornerMasks() {
    try {
        const url = window.location.href || '';
        const isInternal = url.startsWith('ocal://') || 
                           url.startsWith('file://') || 
                           url.includes('home.html') ||
                           url.startsWith('chrome-extension://');

        const { ipcRenderer } = require('electron');

        // Fetch synchronous theme info immediately without waiting for async IPC
        let initialTheme = null;
        try {
            if (ipcRenderer && ipcRenderer.sendSync) {
                initialTheme = ipcRenderer.sendSync('get-theme-info-sync');
            }
        } catch (e) {}

        function applyMasks(settings) {
            const isDark = settings ? (settings.themeMode !== 'light') : (initialTheme ? initialTheme.isDark : false);
            const maskColor = settings ? (isDark ? '#18181B' : '#EDEDF0') : (initialTheme ? initialTheme.maskColor : '#EDEDF0');
            const isVerticalTabs = settings ? (settings.tabLayout === 'vertical') : (initialTheme ? !initialTheme.isNoCurve : true);
            const isHideMode = settings ? (settings.sidebarMode === 'hidden' || settings.sidebarMode === 'autohide') : false;
            const isNoCurve = settings ? (isHideMode && !isVerticalTabs) : (initialTheme ? initialTheme.isNoCurve : false);

            if (isInternal) {
                const rad = isNoCurve ? '0px' : '12px';
                let style = document.getElementById('ocal-internal-curve-style');
                if (!style) {
                    style = document.createElement('style');
                    style.id = 'ocal-internal-curve-style';
                    const target = document.head || document.documentElement;
                    if (target) target.appendChild(style);
                }
                if (style) {
                    style.textContent = `
                        html, body {
                            border-radius: ${rad} !important;
                        }
                    `;
                }
                return;
            }

            let style = document.getElementById('ocal-corner-masks-style');
            if (!style) {
                style = document.createElement('style');
                style.id = 'ocal-corner-masks-style';
                const target = document.head || document.documentElement;
                if (target) target.appendChild(style);
            }
            if (style) {
                style.textContent = `
                    html {
                        scroll-behavior: smooth !important;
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
                `;
            }

            let container = document.getElementById('ocal-corner-masks-container');
            if (!container) {
                container = document.createElement('div');
                container.id = 'ocal-corner-masks-container';
                container.style.position = 'fixed';
                container.style.inset = '0';
                container.style.pointerEvents = 'none';
                container.style.zIndex = '2147483647';
                container.style.display = isNoCurve ? 'none' : 'block';

                ['tl', 'tr', 'bl', 'br'].forEach(pos => {
                    const m = document.createElement('div');
                    m.className = 'ocal-corner-mask ocal-corner-mask-' + pos;
                    container.appendChild(m);
                });

                const root = document.documentElement || document.body;
                if (root) root.appendChild(container);
            } else {
                container.style.display = isNoCurve ? 'none' : 'block';
            }
        }

        // 1. Run synchronously as early as possible before page HTML/DOM is parsed
        if (document.documentElement) {
            applyMasks();
        } else {
            const observer = new MutationObserver(() => {
                if (document.documentElement) {
                    observer.disconnect();
                    applyMasks();
                }
            });
            observer.observe(document, { childList: true });
        }

        // 2. Fetch fresh settings asynchronously to keep dynamic settings in sync
        if (ipcRenderer && ipcRenderer.invoke) {
            ipcRenderer.invoke('get-settings').then(s => {
                if (s) applyMasks(s);
            }).catch(() => {});
        }
    } catch (e) {}
})();

// ── Neural Shield V10: Deep Metadata Interceptor (YouTube-Only Scrubbing) ──
(function() {
    const isYouTube = (typeof window !== 'undefined' && window.location && window.location.hostname && window.location.hostname.includes('youtube.com'));
    if (!isYouTube) return; // Strictly isolate to YouTube only - never touch native fetch/XHR on other sites!

    console.log('[Neural Shield] Initializing Deep Interceptor V10 for YouTube...');

    const AD_KEYS = [
        'adPlacements', 'playerAds', 'adSlots', 'masthead', 
        'adBreakHeartbeatParams', 'adEvents', 'ad_break',
        'ads_engagement_panel', 'ad_slots', 'ads_info'
    ];
    
    function neuralCleaner(obj) {
        if (!obj || typeof obj !== 'object') return obj;
        if (Array.isArray(obj)) {
            // Filter out items that explicitly look like ads in lists (sidebar/search)
            return obj.filter(item => {
                if (item?.adSlotRenderer || item?.promotedSparklesWebRenderer || item?.adRenderer) {
                    return false;
                }
                return true;
            }).map(neuralCleaner);
        }

        const cleaned = {};
        for (const key in obj) {
            if (AD_KEYS.includes(key)) {
                cleaned[key] = Array.isArray(obj[key]) ? [] : {};
                continue;
            }
            if (key === 'enforcementMessageViewModel' || key === 'enforcement_message_view_model') continue;
            cleaned[key] = neuralCleaner(obj[key]);
        }
        return cleaned;
    }

    // ── 1. Fetch Interception (Priority Boosting & Metadata Scrubbing on YouTube) ────────
    const originalFetch = window.fetch;
    window.fetch = async (...args) => {
        let url = args[0] instanceof Request ? args[0].url : args[0];
        
        // Priority Boost
        if (typeof url === 'string' && url.includes('googlevideo.com/videoplayback')) {
            if (!url.includes('&priority=high')) {
                url += '&priority=high';
                if (args[0] instanceof Request) args[0] = new Request(url, args[0]);
                else args[0] = url;
            }
        }

        const response = await originalFetch(...args);
        
        if (typeof url === 'string' && (url.includes('/v1/player') || url.includes('/v1/next'))) {
            const clone = response.clone();
            try {
                const json = await clone.json();
                const cleanJson = neuralCleaner(json);
                return new Response(JSON.stringify(cleanJson), {
                    status: response.status,
                    headers: response.headers
                });
            } catch (e) { return response; }
        }
        return response;
    };
    try {
        window.fetch.toString = function() { return 'function fetch() { [native code] }'; };
    } catch(e) {}

    // ── 2. XHR Interception (Tracking & Scrubbing on YouTube) ───────────────────────────
    const originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function(method, url) {
        this._url = url;
        this._isAdMetadata = typeof url === 'string' && (url.includes('/v1/player') || url.includes('/v1/next'));
        return originalOpen.apply(this, arguments);
    };
    try {
        XMLHttpRequest.prototype.open.toString = function() { return 'function open() { [native code] }'; };
    } catch(e) {}

    const originalSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function() {
        if (this._isAdMetadata) {
            const originalOnReadyStateChange = this.onreadystatechange;
            this.onreadystatechange = function() {
                if (this.readyState === 4 && this.status === 200) {
                    try {
                        const json = JSON.parse(this.responseText);
                        const cleanJson = neuralCleaner(json);
                        Object.defineProperty(this, 'responseText', { value: JSON.stringify(cleanJson), configurable: true });
                        Object.defineProperty(this, 'response', { value: JSON.stringify(cleanJson), configurable: true });
                    } catch (e) {}
                }
                if (originalOnReadyStateChange) originalOnReadyStateChange.apply(this, arguments);
            };
        }
        return originalSend.apply(this, arguments);
    };
    try {
        XMLHttpRequest.prototype.send.toString = function() { return 'function send() { [native code] }'; };
    } catch(e) {}
})();

// ── Global Trusted Types Policy (Bypass YouTube Security Blocks) ────────────
if (typeof window !== 'undefined' && window.location && window.location.hostname && window.location.hostname.includes('youtube.com')) {
    if (window.trustedTypes && window.trustedTypes.createPolicy) {
        if (!window.trustedTypes.defaultPolicy) {
            try {
                window.trustedTypes.createPolicy('default', {
                    createHTML: (s) => s,
                    createScript: (s) => s,
                    createScriptURL: (s) => s,
                });
            } catch (e) {}
        }
    }
}

// ── Ocal Turbo-Shield: High-Speed Cosmetic Ad Hiding ────────────────────────
(function() {
    const isInternal = window.location.protocol === 'ocal:' || window.location.protocol === 'file:';
    if (isInternal) return;

    // Cosmetic Ad Hiding Stylesheet (Collapses ad containers without setting suspicious window globals)
    const COSMETIC_AD_CSS = `
        .adsbygoogle,
        [id^="google_ads_"],
        [id*="google_ads_iframe"],
        [class*="google-auto-placed"],
        .ad-banner, .ad-container, .ad-wrapper, .ad-slot, .ad_slot,
        .advertisement, .advertising-container, .sponsored-post,
        .sponsored-content, .native-ad, .dfp-ad, .taboola-ad,
        .outbrain-ad, .outbrain_widget, .trc_related_container,
        div[data-ad-unit], div[data-ad-slot], div[data-ad-name],
        div[data-adzone], div[data-dfp-id], iframe[src*="doubleclick.net"],
        iframe[src*="googlesyndication.com"], iframe[src*="adservice"],
        iframe[id*="google_ads"], [class*="AdSlot"], [class*="ad_wrapper"],
        .ad-sticky, .ad-overlay, .floating-ad, .popunder,
        ytd-ad-slot-renderer, ytd-display-ad-renderer, ytd-banner-promo-renderer {
            display: none !important;
            height: 0 !important;
            min-height: 0 !important;
            max-height: 0 !important;
            width: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            opacity: 0 !important;
            visibility: hidden !important;
            pointer-events: none !important;
            position: absolute !important;
            top: -9999px !important;
            left: -9999px !important;
            overflow: hidden !important;
        }
    `;

    function injectCosmeticStyle() {
        if (document.getElementById('ocal-turbo-shield-style')) return;
        const style = document.createElement('style');
        style.id = 'ocal-turbo-shield-style';
        style.textContent = COSMETIC_AD_CSS;
        const target = document.head || document.documentElement;
        if (target) target.appendChild(style);
    }

    if (document.head || document.documentElement) {
        injectCosmeticStyle();
    } else {
        document.addEventListener('DOMContentLoaded', injectCosmeticStyle);
    }
})();

const { contextBridge, ipcRenderer } = require('electron');

if (_isInternalEarly) {
    contextBridge.exposeInMainWorld('electronAPI', {
  // Navigation
  newTab:       (url)     => ipcRenderer.send('new-tab', url),
  switchTab:    (id)      => ipcRenderer.send('switch-tab', id),
  closeTab:     (id)      => ipcRenderer.send('close-tab', id),
  navigateTo:   (url)     => ipcRenderer.send('navigate-to', url),
  goBack:       ()        => ipcRenderer.send('nav-back'),
  goForward:    ()        => ipcRenderer.send('nav-forward'),
  reload:       ()        => ipcRenderer.send('nav-reload'),
  bypassSSL:    (domain, url) => ipcRenderer.send('bypass-ssl', domain, url),
  bypassSecurity: (domain, url) => ipcRenderer.send('bypass-security', domain, url),

  // Window
  minimize:             ()        => ipcRenderer.send('window-minimize'),
  maximize:             ()        => ipcRenderer.send('window-maximize'),
  close:                ()        => ipcRenderer.send('window-close'),
  snapWindow:           (zone)    => ipcRenderer.send('snap-window', zone),
  showSnapFlyout:       (bounds)  => ipcRenderer.send('show-snap-flyout', bounds),
  hideSnapFlyout:       (delay)   => ipcRenderer.send('hide-snap-flyout', delay),
  cancelHideSnapFlyout: ()        => ipcRenderer.send('cancel-hide-snap-flyout'),
  showSnapPreview:      (zone)    => ipcRenderer.send('show-snap-preview', zone),
  hideSnapPreview:      ()        => ipcRenderer.send('hide-snap-preview'),

  // Updates
  getAppVersion:  () => ipcRenderer.invoke('get-app-version'),
  getDiagnostics: () => ipcRenderer.invoke('get-diagnostics'),
  checkForUpdate: () => ipcRenderer.invoke('check-for-update'),
  downloadUpdate: (url) => ipcRenderer.invoke('download-update', url),
  applyUpdate:    (path) => ipcRenderer.send('apply-update', path),
  onUpdateProgress: (cb) => ipcRenderer.on('update-download-progress', (e, d) => cb(d)),
  onUpdateAvailable: (cb) => ipcRenderer.on('update-available', (e, d) => cb(d)),

  // Settings
  getSettings:    ()          => ipcRenderer.invoke('get-settings'),
  getDownloads:   ()          => ipcRenderer.invoke('get-downloads'),
  updateSetting:  (key, val)  => ipcRenderer.send('update-setting', key, val),
  importBookmarks: (browser)    => ipcRenderer.invoke('import-bookmarks', browser),
  importBookmarkFile: ()         => ipcRenderer.invoke('import-bookmark-file'),
  clearBookmarks:     ()         => ipcRenderer.send('clear-bookmarks'),
  checkDefaultBrowser: ()        => ipcRenderer.invoke('check-default-browser'),
  setAsDefaultBrowser: ()        => ipcRenderer.invoke('set-as-default-browser'),
  getAmbientTracks:    ()        => ipcRenderer.invoke('get-ambient-tracks'),
  selectCustomAmbientFile: ()    => ipcRenderer.invoke('select-custom-ambient-file'),
  selectDownloadDirectory: ()    => ipcRenderer.invoke('select-download-directory'),
  launchBrowser:           ()         => ipcRenderer.send('launch-browser'),
  getInstallPath:          ()         => ipcRenderer.invoke('get-install-path'),
  createDesktopShortcut:   ()         => ipcRenderer.invoke('create-desktop-shortcut'),
  setupOcalPreferences:    (prefs)    => ipcRenderer.invoke('setup-ocal-preferences', prefs),

  // Bookmarks
  toggleBookmark: (bm)    => ipcRenderer.send('toggle-bookmark', bm),

  // Ocal Connect / Mobile Sync
  syncGetStatus:       ()         => ipcRenderer.invoke('sync:get-status'),
  syncStart:           ()         => ipcRenderer.invoke('sync:start'),
  syncStop:            ()         => ipcRenderer.invoke('sync:stop'),
  syncRegeneratePin:   ()         => ipcRenderer.invoke('sync:regenerate-pin'),
  syncSendTab:         (url, title) => ipcRenderer.invoke('sync:send-tab', { url, title }),
  syncSendClipboard:   (text)     => ipcRenderer.invoke('sync:send-clipboard', text),
  syncTriggerSync:     ()         => ipcRenderer.invoke('sync:trigger-sync'),
  syncUnpair:          ()         => ipcRenderer.invoke('sync:unpair'),
  syncSetupFirewall:   ()         => ipcRenderer.invoke('sync:setup-firewall'),
  onSyncStatusChanged: (cb)       => ipcRenderer.on('sync:status-changed', (e, d) => cb(d)),


  // Generic send/receive/invoke
  send: (channel, ...args)   => ipcRenderer.send(channel, ...args),
  on:   (channel, cb)         => ipcRenderer.on(channel, (e, d) => cb(e, d)),
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),

  // Extensions
  installExtension: (id)   => ipcRenderer.invoke('install-extension', id),
  fetchExtensionInfo: (id) => ipcRenderer.invoke('fetch-extension-info', id),
  loadUnpackedExtension: () => ipcRenderer.invoke('load-unpacked-extension'),
  getExtensions:    ()     => ipcRenderer.invoke('get-extensions'),
  removeExtension:  (id)   => ipcRenderer.invoke('remove-extension', id),
  toggleExtension:  (id, enabled) => ipcRenderer.invoke('toggle-extension', { id, enabled }),
  togglePinExtension: (id) => ipcRenderer.invoke('toggle-pin-extension', id),
  openExtensionPopup: (id, bounds) => ipcRenderer.send('open-extension-popup', { id, bounds }),
  
  // Profiles
  switchProfile: (id)      => ipcRenderer.send('switch-profile', id),
  createProfile: (data)    => ipcRenderer.invoke('create-profile', data),
  deleteProfile: (id)      => ipcRenderer.send('delete-profile', id),
  editProfile:   (data)    => ipcRenderer.send('edit-profile', data),
  clearProfileData: (id)   => ipcRenderer.send('clear-profile-data', id),

  // ── Listeners ──────────────────────────────────────────────────────────
  onTabsChanged:       (cb) => ipcRenderer.on('tabs-changed',          (e, d)    => cb(d)),
  onUpdateURL:         (cb) => ipcRenderer.on('url-updated',           (e, d)    => cb(d)),
  onUpdateTitle:       (cb) => ipcRenderer.on('title-updated',         (e, d)    => cb(d)),
  onSettingsChanged:   (cb) => ipcRenderer.on('settings-changed',      (e, s)    => cb(s)),
  onExtensionsChanged: (cb) => ipcRenderer.on('extensions-updated',    (e, d)    => cb(d)),
  onRefreshExtensions: (cb) => ipcRenderer.on('refresh-extensions',    (e, d)    => cb(d)),
  onShowToast:         (cb) => ipcRenderer.on('show-toast',            (e, d)    => cb(d)),

  // Both renderer and sidebars use bookmarks-changed; renderer gets full object
  onBookmarksUpdated:  (cb) => ipcRenderer.on('bookmarks-changed',     (e, d)    => cb(d)),
  onBookmarksChanged:  (cb) => ipcRenderer.on('bookmarks-changed',     (e, d)    => cb(d)),
  onSuggestionsUpdated: (cb) => ipcRenderer.on('update-suggestions',   (e, d)    => cb(d)),

  onDownloadUpdated:   (cb) => ipcRenderer.on('download-updated',      (e, dl)   => cb(dl)),
  onToggleSidebar:     (cb) => ipcRenderer.on('toggle-sidebar',  (e, open) => cb(e, open)),
  onSwitchTab:         (cb) => ipcRenderer.on('switch-tab-sidebar',    (e, tab)  => cb(tab)),
  onMaximized:         (cb) => ipcRenderer.on('window-is-maximized',   (e, s)    => cb(s)),
  onCloseAllSidebars:  (cb) => ipcRenderer.on('close-all-sidebars',    ()        => cb()),
  onHtmlFullscreen:    (cb) => ipcRenderer.on('html-fullscreen',       (e, v)    => cb(v)),
  onShowModal:         (cb) => ipcRenderer.on('show-modal',            (e, d)    => cb(d)),
  onUpdateSiteInfo:    (cb) => ipcRenderer.on('update-site-info',      (e, d)    => cb(d)),
  onShowBMDropdown:    (cb) => ipcRenderer.on('show-bm-dropdown',      (e, d)    => cb(d)),
  onFaviconUpdated:    (cb) => ipcRenderer.on('favicon-updated',       (e, d) => cb(d)),


  // Printing
  print: () => ipcRenderer.send('print-document')
    });
}

// ── Chrome Web Store Smart Injection & Downloader Engine ──────────────────────────
if (window.location.hostname.includes('chromewebstore.google.com') || window.location.hostname.includes('chrome.google.com')) {
    const getStoreExtensionId = () => {
        const url = window.location.href;
        const match = url.match(/\/detail\/(?:[^\/]+\/)?([a-p]{32})/i) || url.match(/([a-p]{32})(?:[\?\/]|$)/i);
        return match ? match[1].toLowerCase() : null;
    };

    function getCwsContrastTextColor(hex) {
        if (!hex || typeof hex !== 'string') return '#ffffff';
        hex = hex.replace('#', '');
        if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
        if (hex.length !== 6) return '#ffffff';
        const r = parseInt(hex.substring(0, 2), 16) || 0;
        const g = parseInt(hex.substring(2, 4), 16) || 0;
        const b = parseInt(hex.substring(4, 6), 16) || 0;
        const yiq = (r * 299 + g * 587 + b * 114) / 1000;
        return yiq >= 145 ? '#0d1117' : '#ffffff';
    }

    function getCwsModeAccent(color, isLight) {
        if (!color) return isLight ? '#058f60' : '#09f0a0';
        if (!isLight) return color;
        const hex = color.toLowerCase();
        if (hex === '#09f0a0' || hex === '#00ffaa' || hex.includes('f0a0')) return '#058f60';
        if (hex === '#ff007f' || hex === '#ff00aa' || hex.includes('ff007') || hex.includes('ff00a')) return '#d81b60';
        if (hex === '#00e5ff' || hex === '#00ffff' || hex.includes('00e5') || hex.includes('00f0')) return '#0288d1';
        if (hex === '#ff9100' || hex === '#ffaa00' || hex.includes('ff91') || hex.includes('ffaa')) return '#d97706';
        if (hex === '#8b5cf6' || hex === '#a855f7' || hex === '#9333ea' || hex.includes('8b5c') || hex.includes('a855')) return '#6d28d9';
        if (hex === '#ff4d4d' || hex === '#ff3333' || hex.includes('ff4d') || hex.includes('ff33')) return '#dc2626';
        if (hex === '#ffffff' || hex === '#f4f4f5' || hex === '#e8e8e8' || hex.includes('fff')) return '#0f172a';
        return color;
    }

    let _cwsCachedSettings = null;
    let _cwsInstalledExtensions = [];

    const getCwsSettings = async () => {
        if (_cwsCachedSettings) return _cwsCachedSettings;
        try {
            _cwsCachedSettings = await ipcRenderer.invoke('get-settings');
        } catch (e) {}
        return _cwsCachedSettings || { themeMode: 'dark', accentColor: '#09f0a0' };
    };

    const getCwsInstalledExtensions = async () => {
        try {
            const exts = await ipcRenderer.invoke('get-extensions');
            if (Array.isArray(exts)) _cwsInstalledExtensions = exts;
        } catch (e) {}
        return _cwsInstalledExtensions;
    };

    const computeThemeValues = (s) => {
        const isLight = s && s.themeMode === 'light';
        const rawAccent = (s && s.accentColor) || (isLight ? '#058f60' : '#09f0a0');
        const accent = getCwsModeAccent(rawAccent, isLight);
        const contrast = getCwsContrastTextColor(accent);

        return {
            isLight,
            accent,
            contrast,
            bannerBg: isLight ? 'rgba(255, 255, 255, 0.98)' : 'rgba(24, 25, 32, 0.96)',
            bannerBorder: isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.12)',
            bannerShadow: isLight 
                ? '0 2px 10px rgba(0, 0, 0, 0.04), 0 0 0 1px rgba(0, 0, 0, 0.05)'
                : '0 4px 16px rgba(0, 0, 0, 0.25), 0 0 0 1px rgba(255, 255, 255, 0.08)',
            titleColor: isLight ? '#0f172a' : '#ffffff',
            subtitleColor: isLight ? '#64748b' : '#94a3b8',
            iconBg: `linear-gradient(135deg, ${accent} 0%, color-mix(in srgb, ${accent} 78%, #000) 100%)`,
            iconShadow: 'none',
            btnBg: `linear-gradient(135deg, ${accent} 0%, color-mix(in srgb, ${accent} 85%, #000) 100%)`,
            btnShadow: 'none',
            btnInstalledBg: `color-mix(in srgb, ${accent} 78%, #000)`,
            installedBadgeBg: isLight ? 'rgba(0, 0, 0, 0.06)' : 'rgba(255, 255, 255, 0.08)'
        };
    };

    const applyThemeToCwsElements = (t) => {
        let style = document.getElementById('ocal-cws-styles');
        if (!style) {
            style = document.createElement('style');
            style.id = 'ocal-cws-styles';
            document.head.appendChild(style);
        }
        style.textContent = `
            @keyframes ocalSlideUp {
                from { transform: translateY(20px); opacity: 0; }
                to { transform: translateY(0); opacity: 1; }
            }
            #ocal-cws-banner {
                border-radius: 9999px !important;
            }
            .ocal-cws-btn {
                transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1) !important;
            }
            .ocal-cws-btn:hover:not(:disabled) {
                transform: translateY(-1px) scale(1.02) !important;
                filter: brightness(1.08) !important;
                box-shadow: none !important;
            }
            .ocal-cws-btn:active:not(:disabled) {
                transform: scale(0.98) !important;
            }
        `;

        const banner = document.getElementById('ocal-cws-banner');
        if (banner) {
            banner.style.background = t.bannerBg;
            banner.style.borderColor = t.bannerBorder;
            banner.style.boxShadow = t.bannerShadow;
            banner.style.borderRadius = '9999px';

            const iconEl = banner.querySelector('#ocal-cws-banner-icon');
            if (iconEl) {
                iconEl.style.background = t.iconBg;
                iconEl.style.color = t.contrast;
                iconEl.style.boxShadow = 'none';
            }
            const titleEl = banner.querySelector('#ocal-cws-banner-title');
            if (titleEl) titleEl.style.color = t.titleColor;
            const idEl = banner.querySelector('#ocal-cws-banner-id');
            if (idEl) idEl.style.color = t.subtitleColor;

            const installBtn = document.getElementById('ocal-cws-install-btn');
            if (installBtn && !installBtn.disabled) {
                installBtn.style.background = t.btnBg;
                installBtn.style.color = t.contrast;
                installBtn.style.boxShadow = t.btnShadow;
            } else if (installBtn && installBtn.disabled) {
                installBtn.style.background = t.btnInstalledBg;
                installBtn.style.color = t.contrast;
            }
        }

        const nativeBtn = document.querySelector('.ocal-native-install-btn');
        if (nativeBtn && !nativeBtn.disabled) {
            nativeBtn.style.background = t.btnBg;
            nativeBtn.style.color = t.contrast;
            nativeBtn.style.boxShadow = t.btnShadow;
        } else if (nativeBtn && nativeBtn.disabled) {
            nativeBtn.style.background = t.btnInstalledBg;
            nativeBtn.style.color = t.contrast;
        }
    };

    try {
        ipcRenderer.on('settings-changed', (e, s) => {
            if (s) {
                _cwsCachedSettings = s;
                applyThemeToCwsElements(computeThemeValues(s));
            }
        });
    } catch (e) {}

    const _cwsItemStatusCache = new Map();

    const detectCwsItemType = () => {
        const url = window.location.href.toLowerCase();

        // 1. URL Path / Query Indicators
        if (url.includes('/category/themes') || url.includes('/themes/') || url.includes('category=themes') || url.includes('/theme/')) {
            return { isTheme: true, isApp: false, canInstall: false, reason: 'Themes are not supported in Ocal Browser. Extension compatibility settings are in Ocal Settings > Extensions.' };
        }
        if (url.includes('/category/apps') || url.includes('/apps/')) {
            return { isTheme: false, isApp: true, canInstall: false, reason: 'Legacy Chrome Apps are not supported. Only Chrome Extensions can be installed.' };
        }

        // 2. DOM Breadcrumbs / Navigation Indicators
        const breadcrumbLinks = document.querySelectorAll('nav a, [aria-label*="breadcrumb" i] a, [role="navigation"] a, ol[itemtype*="BreadcrumbList"] a');
        for (const link of breadcrumbLinks) {
            const href = (link.getAttribute('href') || '').toLowerCase();
            const text = (link.textContent || '').trim().toLowerCase();
            if (href.includes('themes') || text === 'themes' || text === 'theme') {
                return { isTheme: true, isApp: false, canInstall: false, reason: 'Themes are not supported in Ocal Browser. Extension compatibility settings are in Ocal Settings > Extensions.' };
            }
            if (href.includes('apps') || text === 'apps' || text === 'app') {
                return { isTheme: false, isApp: true, canInstall: false, reason: 'Legacy Chrome Apps are not supported. Only Chrome Extensions can be installed.' };
            }
        }

        // 3. Category Pills & Badges near title
        const categoryElements = document.querySelectorAll('a[href*="/category/"], span[class*="category"], div[class*="category"]');
        for (const el of categoryElements) {
            const text = (el.textContent || '').trim().toLowerCase();
            const href = (el.getAttribute('href') || '').toLowerCase();
            if (href.includes('themes') || text === 'themes' || text === 'theme') {
                return { isTheme: true, isApp: false, canInstall: false, reason: 'Themes are not supported in Ocal Browser. Extension compatibility settings are in Ocal Settings > Extensions.' };
            }
            if (href.includes('apps') || text === 'apps') {
                return { isTheme: false, isApp: true, canInstall: false, reason: 'Legacy Chrome Apps are not supported. Only Chrome Extensions can be installed.' };
            }
        }

        return { isTheme: false, isApp: false, canInstall: true, reason: '' };
    };

    const injectStoreButton = async () => {
        const extensionId = getStoreExtensionId();
        if (!extensionId) {
            const existingBanner = document.getElementById('ocal-cws-banner');
            if (existingBanner) existingBanner.remove();
            return;
        }

        const s = await getCwsSettings();
        const t = computeThemeValues(s);
        const installedList = await getCwsInstalledExtensions();
        const isInstalled = (installedList || []).some(ext => ext.id && ext.id.toLowerCase() === extensionId.toLowerCase());

        // Check or detect item type
        let itemStatus = _cwsItemStatusCache.get(extensionId);
        if (!itemStatus) {
            itemStatus = detectCwsItemType();
            _cwsItemStatusCache.set(extensionId, itemStatus);

            // In background, verify definitively via main process
            ipcRenderer.invoke('check-extension-store-item', extensionId).then(remoteCheck => {
                if (remoteCheck && (remoteCheck.isTheme || remoteCheck.isApp || remoteCheck.canInstall === false)) {
                    _cwsItemStatusCache.set(extensionId, {
                        isTheme: Boolean(remoteCheck.isTheme),
                        isApp: Boolean(remoteCheck.isApp),
                        canInstall: remoteCheck.canInstall,
                        reason: remoteCheck.reason || (remoteCheck.isTheme ? 'Themes are not supported in Ocal Browser.' : 'Item cannot be installed.')
                    });
                    injectStoreButton();
                }
            }).catch(() => {});
        }

        const isTheme = Boolean(itemStatus && itemStatus.isTheme);
        const isApp = Boolean(itemStatus && itemStatus.isApp);
        const canInstall = !isTheme && !isApp && (itemStatus ? itemStatus.canInstall !== false : true);

        const pageExtName = (document.querySelector('h1')?.textContent || '').trim() ||
                            (document.title ? document.title.split(' - ')[0].replace('Chrome Web Store', '').trim() : '') ||
                            (isTheme ? 'Chrome Theme' : isApp ? 'Chrome App' : 'Chrome Extension');

        // 1. Check or build floating banner
        let banner = document.getElementById('ocal-cws-banner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'ocal-cws-banner';
            banner.style.cssText = `
                position: fixed;
                bottom: 24px;
                right: 24px;
                z-index: 2147483647;
                background: ${t.bannerBg};
                backdrop-filter: blur(24px) saturate(180%);
                -webkit-backdrop-filter: blur(24px) saturate(180%);
                border: 1px solid ${t.bannerBorder};
                border-radius: 9999px;
                padding: 6px 10px 6px 8px;
                display: inline-flex;
                align-items: center;
                gap: 12px;
                box-shadow: 0 12px 32px -4px rgba(0, 0, 0, 0.18), 0 2px 8px -2px rgba(0, 0, 0, 0.1);
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
                animation: ocalSlideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1);
            `;
            document.body.appendChild(banner);
        }

        // Render banner content based on installability
        if (isTheme) {
            banner.innerHTML = `
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div id="ocal-cws-banner-icon" style="width: 36px; height: 36px; border-radius: 50%; background: rgba(245, 158, 11, 0.14); display: flex; align-items: center; justify-content: center; color: #d97706; flex-shrink: 0;">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>
                    </div>
                    <div style="display: flex; flex-direction: column; justify-content: center;">
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <span id="ocal-cws-banner-title" style="font-size: 13px; font-weight: 600; color: ${t.titleColor}; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.25;" title="${pageExtName}">${pageExtName}</span>
                            <span style="font-size: 9.5px; font-weight: 600; padding: 1.5px 6.5px; border-radius: 9999px; background: rgba(245, 158, 11, 0.14); color: #d97706; border: 1px solid rgba(245, 158, 11, 0.25); letter-spacing: 0.2px; display: inline-flex; align-items: center; gap: 3.5px;"><span style="width: 4px; height: 4px; border-radius: 50%; background: #f59e0b;"></span>Theme</span>
                        </div>
                        <div id="ocal-cws-banner-id" style="font-size: 11px; color: ${t.subtitleColor}; margin-top: 2px;">Themes unsupported • See Settings > Extensions</div>
                    </div>
                </div>
                <button id="ocal-cws-install-btn" class="ocal-cws-btn" disabled style="
                    background: rgba(245, 158, 11, 0.1);
                    color: #d97706;
                    border: 1px solid rgba(245, 158, 11, 0.25);
                    padding: 8px 15px;
                    border-radius: 9999px;
                    font-size: 12px;
                    font-weight: 600;
                    cursor: not-allowed;
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    box-shadow: none;
                    white-space: nowrap;
                    font-family: inherit;
                " title="Chrome themes cannot be installed. Review extension policy in Ocal Settings > Extensions.">
                    <span>✕ Theme Unsupported</span>
                </button>
                <button id="ocal-cws-dismiss-btn" style="width: 20px; height: 20px; border-radius: 50%; border: none; background: transparent; cursor: pointer; color: ${t.subtitleColor}; display: flex; align-items: center; justify-content: center; opacity: 0.55; margin-left: -4px; transition: opacity 0.2s; padding: 0;" title="Dismiss banner">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
            `;
        } else if (isApp) {
            banner.innerHTML = `
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div id="ocal-cws-banner-icon" style="width: 36px; height: 36px; border-radius: 50%; background: rgba(239, 68, 68, 0.14); display: flex; align-items: center; justify-content: center; color: #dc2626; flex-shrink: 0;">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>
                    </div>
                    <div style="display: flex; flex-direction: column; justify-content: center;">
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <span id="ocal-cws-banner-title" style="font-size: 13px; font-weight: 600; color: ${t.titleColor}; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.25;" title="${pageExtName}">${pageExtName}</span>
                            <span style="font-size: 9.5px; font-weight: 600; padding: 1.5px 6.5px; border-radius: 9999px; background: rgba(239, 68, 68, 0.14); color: #dc2626; border: 1px solid rgba(239, 68, 68, 0.25); letter-spacing: 0.2px; display: inline-flex; align-items: center; gap: 3.5px;"><span style="width: 4px; height: 4px; border-radius: 50%; background: #ef4444;"></span>App</span>
                        </div>
                        <div id="ocal-cws-banner-id" style="font-size: 11px; color: ${t.subtitleColor}; margin-top: 2px;">Chrome apps unsupported • Extensions only</div>
                    </div>
                </div>
                <button id="ocal-cws-install-btn" class="ocal-cws-btn" disabled style="
                    background: rgba(239, 68, 68, 0.1);
                    color: #dc2626;
                    border: 1px solid rgba(239, 68, 68, 0.25);
                    padding: 8px 15px;
                    border-radius: 9999px;
                    font-size: 12px;
                    font-weight: 600;
                    cursor: not-allowed;
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    box-shadow: none;
                    white-space: nowrap;
                    font-family: inherit;
                ">
                    <span>✕ Incompatible</span>
                </button>
                <button id="ocal-cws-dismiss-btn" style="width: 20px; height: 20px; border-radius: 50%; border: none; background: transparent; cursor: pointer; color: ${t.subtitleColor}; display: flex; align-items: center; justify-content: center; opacity: 0.55; margin-left: -4px; transition: opacity 0.2s; padding: 0;" title="Dismiss banner">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
            `;
        } else {
            banner.innerHTML = `
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div id="ocal-cws-banner-icon" style="width: 36px; height: 36px; border-radius: 50%; background: ${t.iconBg}; display: flex; align-items: center; justify-content: center; color: ${t.contrast}; flex-shrink: 0; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z"/></svg>
                    </div>
                    <div style="display: flex; flex-direction: column; justify-content: center;">
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <span id="ocal-cws-banner-title" style="font-size: 13px; font-weight: 600; color: ${t.titleColor}; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.25;" title="${pageExtName}">${pageExtName}</span>
                            <span style="font-size: 9.5px; font-weight: 600; padding: 1.5px 6.5px; border-radius: 9999px; background: rgba(16, 185, 129, 0.12); color: #059669; border: 1px solid rgba(16, 185, 129, 0.22); letter-spacing: 0.2px; display: inline-flex; align-items: center; gap: 3.5px;"><span style="width: 4px; height: 4px; border-radius: 50%; background: #10b981;"></span>Extension</span>
                        </div>
                        <div id="ocal-cws-banner-id" style="font-size: 11px; color: ${t.subtitleColor}; margin-top: 1.5px; line-height: 1.2;">Compatible with Ocal Browser</div>
                    </div>
                </div>
                <button id="ocal-cws-install-btn" class="ocal-cws-btn" style="
                    background: ${isInstalled ? t.btnInstalledBg : t.btnBg};
                    color: ${t.contrast};
                    border: none;
                    padding: 8px 18px;
                    border-radius: 9999px;
                    font-size: 12.5px;
                    font-weight: 600;
                    cursor: ${isInstalled ? 'default' : 'pointer'};
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    box-shadow: ${isInstalled ? 'none' : '0 2px 8px -1px rgba(0,0,0,0.18)'};
                    white-space: nowrap;
                    font-family: inherit;
                " ${isInstalled ? 'disabled' : ''}>
                    <span>${isInstalled ? '✓ Added to Ocal' : '+ Add to Ocal'}</span>
                </button>
                <button id="ocal-cws-dismiss-btn" style="width: 20px; height: 20px; border-radius: 50%; border: none; background: transparent; cursor: pointer; color: ${t.subtitleColor}; display: flex; align-items: center; justify-content: center; opacity: 0.55; margin-left: -4px; transition: opacity 0.2s; padding: 0;" title="Dismiss banner">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
            `;
        }

        const dismissBtn = document.getElementById('ocal-cws-dismiss-btn');
        if (dismissBtn) {
            dismissBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (banner) banner.remove();
            };
        }

        const installBtn = document.getElementById('ocal-cws-install-btn');

        const performInstall = async () => {
            if (!canInstall || isInstalled) return;
            const nativeBtn = document.querySelector('.ocal-native-install-btn');
            if (installBtn) {
                installBtn.disabled = true;
                installBtn.innerHTML = `
                    <svg class="spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="animation: ocalSpin 1s linear infinite;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"/><path d="M12 2a10 10 0 0 1 10 10"/></svg>
                    <span>Installing...</span>
                `;
                installBtn.style.opacity = '0.9';
            }
            if (nativeBtn) {
                nativeBtn.disabled = true;
                nativeBtn.innerHTML = 'Installing...';
                nativeBtn.style.opacity = '0.9';
            }

            try {
                const info = await ipcRenderer.invoke('install-extension', extensionId);
                if (installBtn) {
                    installBtn.innerHTML = `<span>✓ Added to Ocal</span>`;
                    installBtn.style.background = t.btnInstalledBg;
                    installBtn.style.color = t.contrast;
                    installBtn.style.cursor = 'default';
                    installBtn.style.opacity = '1';
                    installBtn.disabled = true;
                }
                if (nativeBtn) {
                    nativeBtn.innerHTML = '✓ Installed into Ocal';
                    nativeBtn.style.background = t.btnInstalledBg;
                    nativeBtn.style.color = t.contrast;
                    nativeBtn.style.cursor = 'default';
                    nativeBtn.style.opacity = '1';
                    nativeBtn.disabled = true;
                }
                _cwsInstalledExtensions.push({ id: extensionId, name: info ? info.name : '' });
            } catch (err) {
                const isThemeErr = err.message && err.message.toLowerCase().includes('theme');
                if (installBtn) {
                    installBtn.innerHTML = isThemeErr ? `<span>✕ Theme Unsupported</span>` : `<span>✕ Install Failed</span>`;
                    installBtn.style.background = 'rgba(239, 68, 68, 0.16)';
                    installBtn.style.color = '#ef4444';
                    installBtn.style.cursor = 'not-allowed';
                    installBtn.disabled = true;
                    installBtn.style.opacity = '1';
                }
                if (nativeBtn) {
                    nativeBtn.innerHTML = isThemeErr ? '✕ Themes Not Supported in Ocal' : '✕ Install Failed';
                    nativeBtn.style.background = 'rgba(239, 68, 68, 0.16)';
                    nativeBtn.style.color = '#ef4444';
                    nativeBtn.disabled = true;
                    nativeBtn.style.opacity = '1';
                }
                const subEl = document.getElementById('ocal-cws-banner-id');
                if (subEl) subEl.innerText = err.message || 'Installation failed';
            }
        };

        if (installBtn && canInstall && !isInstalled) {
            installBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                performInstall();
            };
        }

        if (!isTheme && !isApp) {
            applyThemeToCwsElements(t);
        }

        // 2. Also inject button directly into native button bar if found
        const selectors = [
            '.TnAL7c',
            'button[aria-label*="Chrome"]',
            '.fK6v9d',
            '.header-container'
        ];

        let target = null;
        for (const selector of selectors) {
            const el = document.querySelector(selector);
            if (el && !el.querySelector('.ocal-native-install-btn')) {
                target = el;
                break;
            }
        }

        if (target && !target.querySelector('.ocal-native-install-btn')) {
            const btn = document.createElement('button');
            btn.className = 'ocal-native-install-btn ocal-cws-btn';

            if (isTheme) {
                btn.innerHTML = '✕ Themes Not Supported in Ocal';
                btn.disabled = true;
                btn.style.cssText = `
                    background: rgba(245, 158, 11, 0.12);
                    color: #f59e0b;
                    border: 1px solid rgba(245, 158, 11, 0.3);
                    padding: 9px 20px;
                    border-radius: 9999px;
                    font-weight: 600;
                    cursor: not-allowed;
                    margin-left: 10px;
                    font-size: 12.5px;
                    display: inline-flex;
                    align-items: center;
                    box-shadow: none;
                    z-index: 10000;
                    position: relative;
                `;
                btn.title = 'Themes cannot be installed. Review extension policy in Ocal Settings > Extensions.';
            } else if (isApp) {
                btn.innerHTML = '✕ Apps Not Supported';
                btn.disabled = true;
                btn.style.cssText = `
                    background: rgba(239, 68, 68, 0.12);
                    color: #ef4444;
                    border: 1px solid rgba(239, 68, 68, 0.3);
                    padding: 9px 20px;
                    border-radius: 9999px;
                    font-weight: 600;
                    cursor: not-allowed;
                    margin-left: 10px;
                    font-size: 12.5px;
                    display: inline-flex;
                    align-items: center;
                    box-shadow: none;
                    z-index: 10000;
                    position: relative;
                `;
            } else {
                btn.innerHTML = isInstalled ? '✓ Installed into Ocal' : 'Add to Ocal';
                btn.disabled = isInstalled;
                btn.style.cssText = `
                    background: ${isInstalled ? t.btnInstalledBg : t.btnBg};
                    color: ${t.contrast};
                    border: none;
                    padding: 9px 22px;
                    border-radius: 9999px;
                    font-weight: 600;
                    cursor: ${isInstalled ? 'default' : 'pointer'};
                    margin-left: 10px;
                    font-size: 13px;
                    display: inline-flex;
                    align-items: center;
                    box-shadow: none;
                    z-index: 10000;
                    position: relative;
                `;

                if (!isInstalled) {
                    btn.onclick = (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        performInstall();
                    };
                }
            }

            const nativeBtn = target.querySelector('button');
            if (nativeBtn) {
                target.insertBefore(btn, nativeBtn.nextSibling);
            } else {
                target.appendChild(btn);
            }
        }
    };

    try {
        ipcRenderer.on('install-extension-store-result', (e, data) => {
            if (!data) return;
            const currentId = getStoreExtensionId();
            if (data.id && currentId && data.id.toLowerCase() === currentId.toLowerCase()) {
                const bannerBtn = document.getElementById('ocal-cws-install-btn');
                const nativeBtn = document.querySelector('.ocal-native-install-btn');
                if (data.success) {
                    if (bannerBtn) {
                        bannerBtn.innerHTML = '<span>✓ Added to Ocal</span>';
                        bannerBtn.disabled = true;
                    }
                    if (nativeBtn) {
                        nativeBtn.innerHTML = '✓ Installed into Ocal';
                        nativeBtn.disabled = true;
                    }
                    _cwsInstalledExtensions.push({ id: data.id, name: data.name || '' });
                } else {
                    if (bannerBtn) {
                        bannerBtn.innerHTML = data.isTheme ? '<span>✕ Theme Unsupported</span>' : '<span>✕ Failed</span>';
                        bannerBtn.style.background = 'rgba(239, 68, 68, 0.16)';
                        bannerBtn.style.color = '#ef4444';
                        bannerBtn.disabled = true;
                    }
                    if (nativeBtn) {
                        nativeBtn.innerHTML = data.isTheme ? '✕ Themes Not Supported in Ocal' : '✕ Failed';
                        nativeBtn.style.background = 'rgba(239, 68, 68, 0.16)';
                        nativeBtn.style.color = '#ef4444';
                        nativeBtn.disabled = true;
                    }
                    const subEl = document.getElementById('ocal-cws-banner-id');
                    if (subEl) subEl.innerText = data.error || 'Failed';
                }
            }
        });
    } catch (e) {}

    // Run on changes (SPA navigation)
    const observer = new MutationObserver(() => injectStoreButton());
    if (document.body) {
        observer.observe(document.body, { childList: true, subtree: true });
    } else {
        document.addEventListener('DOMContentLoaded', () => {
            observer.observe(document.body, { childList: true, subtree: true });
        });
    }

    // Initial run
    window.addEventListener('load', injectStoreButton);
    setInterval(injectStoreButton, 2000);
}

// ── YouTube Dislike Restoration ────────────────────────────────────────────────
if (window.location.hostname.includes('youtube.com')) {
    let lastVideoId = null;

    const findDislikeButton = () => {
        // 1) Prefer an explicit aria-label button
        const candidate = Array.from(document.querySelectorAll('button')).find((btn) => {
            const label = (btn.getAttribute('aria-label') || '').toLowerCase();
            return label.includes('dislike') && !label.includes('remove') && !label.includes('not');
        });

        if (candidate) return candidate;

        // 2) Segmented like/dislike block
        const segmented = document.querySelector('#segmented-like-dislike-button') || document.querySelector('ytd-segmented-like-dislike-button-renderer');
        if (segmented) {
            const buttons = Array.from(segmented.querySelectorAll('ytd-toggle-button-renderer'));
            if (buttons.length >= 2) {
                return buttons[1].querySelector('#button') || buttons[1].querySelector('button');
            }
        }

        // 3) Last-resort selectors for legacy layouts
        return document.querySelector('ytd-toggle-button-renderer button[aria-label*="dislike" i]')
            || document.querySelector('button[aria-label*="dislike" i]')
            || document.querySelector('ytd-toggle-button-renderer:nth-child(2) button');
    };

    const getVideoId = () => {
        const params = new URLSearchParams(window.location.search);
        let videoId = params.get('v');

        if (!videoId) {
            // youtube short routes and embed URLs
            const path = window.location.pathname.split('/').filter(Boolean);
            if (path[0] === 'shorts' || path[0] === 'embed') {
                videoId = path[1];
            } else if (window.location.hostname === 'youtu.be') {
                videoId = path[0];
            }
        }

        if (!videoId) {
            const dataVideoId = document.querySelector('ytd-watch-flexy')?.getAttribute('video-id')
                || document.querySelector('ytd-player')?.getAttribute('video-id')
                || document.querySelector('meta[itemprop="videoId"]')?.getAttribute('content');
            if (dataVideoId) videoId = dataVideoId;
        }

        if (videoId && videoId.includes('?')) {
            videoId = videoId.split('?')[0];
        }
        return videoId;
    };

    const fetchDislikes = async (videoId) => {
        const sources = [
            `https://returnyoutubedislikeapi.com/votes?videoId=${videoId}`,
            `https://ytsrv.io/api/v1/dislike/${videoId}`,
            `https://returnyoutubedislikeapi.com/votes?videoId=${videoId}`
        ];

        for (const url of sources) {
            try {
                const response = await fetch(url);
                if (!response.ok) continue;
                const data = await response.json();
                const dislikes = Number(data?.dislikes ?? data?.rawDislikes ?? data?.dislike ?? data?.dislikesCount ?? 0);
                if (Number.isNaN(dislikes)) continue;
                return dislikes;
            } catch (err) {
                console.warn('Dislike fetch failed for', url, err);
            }
        }

        return null;
    };

    const injectDislikes = async () => {
        const videoId = getVideoId();
        if (!videoId || videoId === lastVideoId) return;

        lastVideoId = videoId;

        const dislikes = await fetchDislikes(videoId);
        if (dislikes === null) {
            console.warn('Dislike count unavailable');
            return;
        }

        const target = findDislikeButton();
        if (!target) {
            console.warn('YouTube dislike target not found');
            return;
        }

        const container = target.closest('ytd-toggle-button-renderer') || target;
        let countSpan = container.querySelector('.ocal-dislike-count');
        if (!countSpan) {
            countSpan = document.createElement('span');
            countSpan.className = 'ocal-dislike-count';
            countSpan.style.cssText = `
                margin-left: 8px;
                font-size: 14px;
                color: var(--yt-spec-text-primary, white);
                vertical-align: middle;
                font-weight: 500;
                opacity: 0.95;
            `;

            const label = container.querySelector('yt-formatted-string') || target;
            label.appendChild(countSpan);
        }

        countSpan.textContent = formatCount(dislikes);
    };


    const formatCount = (num) => {
        if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
        if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
        return num.toString();
    };

    const startObserver = () => {
        if (!document.body) {
            setTimeout(startObserver, 100);
            return;
        }
        const obs = new MutationObserver(() => injectDislikes());
        obs.observe(document.body, { childList: true, subtree: true });
    };

    if (document.body) startObserver();
    else document.addEventListener('DOMContentLoaded', startObserver);

    // Watch for URL changes (for SPA navigation)
    let currentUrl = window.location.href;
    setInterval(() => {
        if (window.location.href !== currentUrl) {
            currentUrl = window.location.href;
            setTimeout(injectDislikes, 1000); // Delay to allow page to load
        }
    }, 500);

    // Additional injection attempts for dynamic loading
    setTimeout(injectDislikes, 2000);
    setTimeout(injectDislikes, 5000);
}

// ── Portal Picture-in-Picture Engine ──────────────────────────────────────────
let currentVideo = null;
let pipOverlay = null;

const createPipOverlay = () => {
    if (pipOverlay) return pipOverlay;
    
    const container = document.createElement('div');
    container.id = 'ocal-pip-overlay';
    container.style.cssText = `
        position: absolute;
        pointer-events: none;
        z-index: 2147483647;
        display: none;
    `;
    
    const shadow = container.attachShadow({ mode: 'open' });
    const btn = document.createElement('div');
    btn.innerHTML = `
        <style>
            .pip-btn {
                background: #111111;
                color: #e8e8e8;
                border: 1px solid #252525;
                border-radius: 999px;
                padding: 10px 20px;
                font-family: 'Geist Sans', -apple-system, sans-serif;
                font-size: 13px;
                font-weight: 500;
                cursor: pointer;
                display: flex;
                align-items: center;
                gap: 8px;
                pointer-events: auto;
                box-shadow: none;
                transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
                transform: translateY(12px);
                opacity: 0;
            }
            .pip-btn:hover {
                background: #1e1e1e;
                border-color: var(--accent, #09f0a0);
                color: #fff;
                transform: none;
                box-shadow: none;
            }
            .pip-btn.visible {
                transform: translateY(0);
                opacity: 1;
            }
            svg { transition: none; }
            .pip-btn:hover svg { transform: none; }
        </style>
        <div class="pip-btn">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                <polyline points="15 3 21 3 21 9"></polyline>
                <line x1="10" y1="14" x2="21" y2="3"></line>
            </svg>
            Pop-out Viewer
        </div>
    `;
    
    btn.onmouseenter = () => { if (pipOverlay) pipOverlay.btn.classList.add('visible'); };
    btn.onmouseleave = () => { if (pipOverlay) pipOverlay.btn.classList.remove('visible'); };
    
    const requestSmartPip = async () => {
        const video = currentVideo || document.querySelector('video');
        if (!video) {
            console.log('No video element found, cannot start PiP.');
            return;
        }

        // If native PiP is already active, do nothing, avoid duplicates
        if (document.pictureInPictureElement === video) {
            return;
        }

        if (document.pictureInPictureEnabled) {
            try {
                await video.requestPictureInPicture();
            } catch (err) {
                console.log('Smart PiP native failed, no custom popout (disabled):', err);
            }
        } else {
            console.log('Picture-in-Picture is not supported by this renderer context.');
        }
    };

    btn.onclick = (e) => {
        e.stopPropagation();
        requestSmartPip();
    };

    ipcRenderer.on('request-smart-pip', requestSmartPip);

    
    shadow.appendChild(btn);
    document.body.appendChild(container);
    pipOverlay = { container, btn: shadow.querySelector('.pip-btn') };
    return pipOverlay;
};

const updatePipOverlay = (video) => {
    const overlay = createPipOverlay();
    if (!video || video.readyState === 0) {
        overlay.container.style.display = 'none';
        return;
    }
    
    const rect = video.getBoundingClientRect();
    if (rect.width < 150 || rect.height < 100) {
        overlay.container.style.display = 'none';
        return;
    }

    overlay.container.style.display = 'block';
    overlay.container.style.top = `${window.scrollY + rect.top + 20}px`;
    overlay.container.style.left = `${window.scrollX + rect.left + (rect.width / 2) - 75}px`;
};

let hideTimeout;

document.addEventListener('mouseover', (e) => {
    const video = e.target.closest('video');
    if (video) {
        clearTimeout(hideTimeout);
        currentVideo = video;
        updatePipOverlay(video);
        pipOverlay.btn.classList.add('visible');
    }
}, true);

document.addEventListener('mouseout', (e) => {
    const video = e.target.closest('video');
    if (video && pipOverlay) {
        // Prevent hiding if the mouse moved onto the overlay itself
        const toElement = e.relatedTarget;
        if (toElement && (toElement === pipOverlay.container || pipOverlay.container.contains(toElement))) {
            return;
        }
        
        // Add a slight debounce to prevent flickering
        clearTimeout(hideTimeout);
        hideTimeout = setTimeout(() => {
            if (pipOverlay && pipOverlay.btn) {
                pipOverlay.btn.classList.remove('visible');
            }
        }, 150);
    }
}, true);

setInterval(() => {
    const video = document.querySelector('video');
    if (!video) {
        ipcRenderer.send('video-detected', false);
        return;
    }
    const isPlaying = !video.paused && !video.ended && video.readyState > 2;
    ipcRenderer.send('video-detected', isPlaying);
}, 2000);

// ── Direct-Link High Performance Receiver ──────────────────────────────────────
let pipPort = null;
let pipStreaming = false;
let pipOriginalStyles = new Map();

ipcRenderer.on('pip-port', (event) => {
    pipPort = event.ports[0];
    pipStreaming = true;
    startPipStream();
});

ipcRenderer.on('pip-activated', () => {
    const video = currentVideo || document.querySelector('video');
    if (!video) return;
    if (!pipOriginalStyles.has(video)) {
        pipOriginalStyles.set(video, video.style.cssText);
    }
    video.style.opacity = '0.35';
    video.style.filter = 'blur(0px)';

    // Inject Professional Suppression Style to hide YouTube's internal miniplayer/overlays
    const styleId = 'ocal-pip-suppression-style';
    if (!document.getElementById(styleId)) {
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = `
            .ytp-miniplayer-ui, .ytp-pause-overlay, .ytp-ce-element, 
            .ytp-ad-overlay-container, .ytp-ad-skip-button-slot,
            .ytp-cards-button, .ytp-paid-content-overlay {
                display: none !important;
                visibility: hidden !important;
                opacity: 0 !important;
                pointer-events: none !important;
            }
            #movie_player.ad-showing .html5-main-video {
                opacity: 0 !important;
            }
        `;
        document.head.appendChild(style);
    }
});

ipcRenderer.on('pip-stop-monitoring', () => {
    pipStreaming = false;
    if (pipPort) { pipPort.close(); pipPort = null; }
    
    // Restore original video state
    const video = currentVideo || document.querySelector('video');
    if (video && pipOriginalStyles.has(video)) {
        video.style.cssText = pipOriginalStyles.get(video);
        pipOriginalStyles.delete(video);
    }

    // Remove suppression style
    const style = document.getElementById('ocal-pip-suppression-style');
    if (style) style.remove();
});

ipcRenderer.on('pip-control-command', (event, data) => {
    if (!currentVideo) return;
    switch (data.action) {
        case 'toggle-play': currentVideo.paused ? currentVideo.play() : currentVideo.pause(); break;
        case 'seek': currentVideo.currentTime = data.value; break;
        case 'volume': currentVideo.volume = data.value; break;
        case 'speed': currentVideo.playbackRate = data.value; break;
    }
});

let captureCanvas = null;
let captureCtx = null;
let frameCount = 0;

const startPipStream = async () => {
    if (!pipStreaming || !currentVideo || !pipPort) return;
    
    const sendFrame = () => {
        if (!pipStreaming || !currentVideo || currentVideo.paused || currentVideo.ended) {
            setTimeout(startPipStream, 500); // Check again later
            return;
        }

        try {
            // Send metadata updates at 10fps for smooth timeline/sync
            if (frameCount++ % 6 === 0) {
                let bufferedPercent = 0;
                if (currentVideo.buffered.length > 0) {
                    bufferedPercent = (currentVideo.buffered.end(currentVideo.buffered.length - 1) / currentVideo.duration) * 100;
                }
                
                let title = document.title;
                if (title.includes('- YouTube')) title = title.replace(' - YouTube', '');
                
                pipPort.postMessage({
                    type: 'status',
                    data: {
                        isPlaying: !currentVideo.paused, currentTime: currentVideo.currentTime, duration: currentVideo.duration,
                        volume: currentVideo.volume, speed: currentVideo.playbackRate, buffered: bufferedPercent,
                        width: currentVideo.videoWidth || 16, height: currentVideo.videoHeight || 9,
                        title: title, muted: currentVideo.muted, looping: currentVideo.loop
                    }
                });
            }

            const targetWidth = 480;
            const targetHeight = Math.round((currentVideo.videoHeight / currentVideo.videoWidth) * targetWidth) || 270;
            
            // Ultra-Fast Zero Copy Transfer using ArrayBuffer Memory (Safe across IPC boundary)
            if (!captureCanvas) {
                captureCanvas = new OffscreenCanvas(targetWidth, targetHeight);
                captureCtx = captureCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
            }
            if (captureCanvas.width !== targetWidth) {
                captureCanvas.width = targetWidth; captureCanvas.height = targetHeight;
            }
            
            captureCtx.drawImage(currentVideo, 0, 0, targetWidth, targetHeight);
            const imageData = captureCtx.getImageData(0, 0, targetWidth, targetHeight);
            
            pipPort.postMessage({ 
                type: 'frame', 
                buffer: imageData.data.buffer, 
                width: targetWidth, 
                height: targetHeight 
            }, [imageData.data.buffer]); // Memory transfer
            
        } catch (e) {
            // Memory buffers might fail if video dimensions change unexpectedly. Safe to ignore.
        }
        
        if (currentVideo.requestVideoFrameCallback) {
            currentVideo.requestVideoFrameCallback(sendFrame);
        } else {
            requestAnimationFrame(sendFrame);
        }
    };
    
    if (currentVideo.requestVideoFrameCallback) {
        currentVideo.requestVideoFrameCallback(sendFrame);
    } else {
        requestAnimationFrame(sendFrame);
    }
};

ipcRenderer.on('pip-stop-monitoring', () => {
    pipStreaming = false;
    if (pipPort) { pipPort.close(); pipPort = null; }
});


// ── Global Custom Scrollbar Injection ─────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
    // Only inject if there isn't one already (to prevent duplicates on multi-loads)
    if (document.getElementById('ocal-custom-scrollbar')) return;

    const { webFrame } = require('electron');
    if (webFrame) {
        webFrame.insertCSS(`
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

            /* ── YouTube Ad Slot DOM Removal ── */
            ytd-ad-slot-renderer,
            #masthead-ad,
            ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
            ytd-rich-item-renderer:has(ytd-in-feed-ad-layout-renderer),
            ytd-rich-section-renderer:has(ytd-ad-slot-renderer),
            ytd-in-feed-ad-layout-renderer,
            ytd-promoted-sparkles-web-renderer,
            ytd-promoted-video-renderer,
            ytd-banner-promoted-video-renderer,
            ytd-player-legacy-desktop-watch-ads-renderer,
            ytd-action-companion-ad-renderer {
                display: none !important;
                width: 0 !important;
                height: 0 !important;
                margin: 0 !important;
                padding: 0 !important;
                visibility: hidden !important;
            }
        `);
    }
    
    // Global internal page theme synchronization
    if (window.location.protocol === 'file:' || window.location.protocol === 'ocal:') {
        const isPrivatePage = (function() {
            try {
                if (window.location.search && window.location.search.includes('private=true')) return true;
                if (window.location.hash && window.location.hash.includes('private')) return true;
                if (window.location.pathname && (window.location.pathname.includes('private-window') || window.location.pathname.includes('private-home'))) return true;
                if (window.location.href && (window.location.href.includes('private=true') || window.location.href.includes('private-window') || window.location.href.includes('private-home'))) return true;
                if (document.documentElement && (document.documentElement.classList.contains('sp-private-mode') || document.documentElement.classList.contains('private-mode'))) return true;
            } catch (e) {}
            return false;
        })();

        if (!isPrivatePage) {
            function getContrastColor(color) {
                if (!color) return '#FFFFFF';
                let hex = color.replace('#', '');
                if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
                const r = parseInt(hex.substring(0, 2), 16) || 0;
                const g = parseInt(hex.substring(2, 4), 16) || 0;
                const b = parseInt(hex.substring(4, 6), 16) || 0;
                const yiq = (r * 299 + g * 587 + b * 114) / 1000;
                return yiq >= 150 ? '#111111' : '#FFFFFF';
            }

            function applyGlobalTheme(s) {
                if (!s) return;
                if (document.documentElement && (document.documentElement.classList.contains('sp-private-mode') || document.documentElement.classList.contains('private-mode'))) return;
                const theme = s.themeMode || 'dark';
                document.documentElement.setAttribute('data-theme', theme);
                if (document.body) document.body.setAttribute('data-theme', theme);
                try { localStorage.setItem('ocal-settings-theme', theme); } catch (e) {}

                if (s.accentColor) {
                    try { localStorage.setItem('ocal-settings-accent', s.accentColor); } catch (e) {}
                }

                if (s.activeThemeCombo && window.OcalColorHarmonizer && window.OcalColorHarmonizer.applyComboTheme) {
                    try {
                        window.OcalColorHarmonizer.applyComboTheme(s.activeThemeCombo.id, s.activeThemeCombo.mode);
                        return;
                    } catch(e) {}
                }

                if (window.OcalColorHarmonizer && window.OcalColorHarmonizer.applyHarmonizedTheme) {
                    window.OcalColorHarmonizer.applyHarmonizedTheme(s.accentColor, theme, document, false, false);
                } else if (s.accentColor) {
                    const contrast = getContrastColor(s.accentColor);
                    document.documentElement.style.setProperty('--accent', s.accentColor);
                    document.documentElement.style.setProperty('--accent-glow', `color-mix(in srgb, ${s.accentColor} 30%, transparent)`);
                    document.documentElement.style.setProperty('--accent-dim', `color-mix(in srgb, ${s.accentColor} 12%, transparent)`);
                    document.documentElement.style.setProperty('--accent-border', s.accentColor);
                    document.documentElement.style.setProperty('--accent-text', contrast);

                    if (document.body) {
                        document.body.style.setProperty('--accent', s.accentColor);
                        document.body.style.setProperty('--accent-glow', `color-mix(in srgb, ${s.accentColor} 30%, transparent)`);
                        document.body.style.setProperty('--accent-dim', `color-mix(in srgb, ${s.accentColor} 12%, transparent)`);
                        document.body.style.setProperty('--accent-border', s.accentColor);
                        document.body.style.setProperty('--accent-text', contrast);
                    }
                }
            }
            ipcRenderer.invoke('get-settings').then(applyGlobalTheme).catch(() => {});
            ipcRenderer.on('settings-changed', (e, s) => applyGlobalTheme(s));
        }
    } else if (!_isTrustedAuthEarly && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
        let currentThemeMode = 'dark';
        const mediaListeners = new Set();

        const injectMainWorldScheme = (theme) => {
            try {
                const isDark = theme !== 'light';
                const scr = document.createElement('script');
                scr.textContent = '(function() {' +
                    'try {' +
                    'const isDark = ' + isDark + ';' +
                    'const orig = window.matchMedia;' +
                    'if (typeof orig === "function" && !window.__ocalMatchMediaHooked) {' +
                    'window.__ocalMatchMediaHooked = true;' +
                    'window.matchMedia = function(q) {' +
                    'const mql = orig.call(window, q);' +
                    'if (typeof q === "string" && q.includes("prefers-color-scheme")) {' +
                    'const wantDark = q.includes("dark");' +
                    'const matches = wantDark ? isDark : !isDark;' +
                    'return new Proxy(mql, {' +
                    'get(t, p) {' +
                    'if (p === "matches") return matches;' +
                    'return typeof t[p] === "function" ? t[p].bind(t) : t[p];' +
                    '}' +
                    '});' +
                    '}' +
                    'return mql;' +
                    '};' +
                    '}' +
                    '} catch(e) {}' +
                    '})();';
                (document.head || document.documentElement || document).appendChild(scr);
                try { scr.remove(); } catch(e) {}
            } catch (e) {}
        };
        if (document.documentElement) {
            injectMainWorldScheme(currentThemeMode);
        } else {
            document.addEventListener('DOMContentLoaded', () => injectMainWorldScheme(currentThemeMode), { once: true });
        }

        function syncExternalPageTheme(s) {
            if (!s) return;
            const theme = s.themeMode || 'dark';
            const prevTheme = currentThemeMode;
            currentThemeMode = theme;

            try {
                // 1. Ensure meta[name="color-scheme"] exists and is updated
                let meta = document.querySelector('meta[name="color-scheme"]');
                if (!meta) {
                    meta = document.createElement('meta');
                    meta.name = 'color-scheme';
                    (document.head || document.documentElement).appendChild(meta);
                }
                meta.content = theme;

                // 2. Set root style color-scheme
                if (document.documentElement) {
                    document.documentElement.style.setProperty('color-scheme', theme);

                    // GitHub theme attributes
                    if (window.location.hostname.includes('github.com')) {
                        document.documentElement.setAttribute('data-color-mode', theme);
                    }
                    // Google Search theme attributes
                    if (window.location.hostname.includes('google.')) {
                        document.documentElement.setAttribute('data-darkmode', theme === 'dark' ? 'true' : 'false');
                    }
                    // Generic data-theme
                    if (document.documentElement.hasAttribute('data-theme')) {
                        document.documentElement.setAttribute('data-theme', theme);
                    }
                }

                // 3. Dispatch change event to all matchMedia listeners if theme mode changed
                if (prevTheme !== theme) {
                    injectMainWorldScheme(theme);
                    if (mediaListeners.size > 0) {
                        mediaListeners.forEach(fn => {
                            try {
                                fn({ matches: theme === 'dark', media: '(prefers-color-scheme: dark)' });
                            } catch (err) {}
                        });
                    }
                }
            } catch (e) {}
        }
        ipcRenderer.invoke('get-settings').then(syncExternalPageTheme).catch(() => {});
        ipcRenderer.on('settings-changed', (e, s) => syncExternalPageTheme(s));
    }
});

// Ocal Media Master Bridge
window.addEventListener('ocal-media-detected', (e) => {
    if (e.detail && Array.isArray(e.detail)) {
        ipcRenderer.send('media-detected', e.detail);
    }
});

window.addEventListener('trigger-media-popup', () => {
    // Port to internal trigger that renderer.js listens for
    window.dispatchEvent(new CustomEvent('trigger-media-popup-internal'));
});

// Dismiss overlays/sidebars when clicking inside the page content
window.addEventListener('mousedown', () => {
    const href = window.location.href;
    const isUIOverlay = 
        href.includes('ai-sidebar.html') || 
        href.includes('ocal://ai-sidebar') || 
        href.includes('sidebars.html') ||
        href.includes('tab-context.html') ||
        href.includes('page-context.html') ||
        href.includes('private-window.html') ||
        href.includes('private-home.html') ||
        href.includes('tabgroup.html') ||
        href.includes('bm-dropdown.html') ||
        href.includes('downloads.html') ||
        href.includes('shield-popup.html') ||
        href.includes('suggestions.html') ||
        href.includes('site-info.html') ||
        href.includes('extensions-popup.html') ||
        href.includes('media-popup.html') ||
        href.includes('site-settings.html') ||
        href.includes('certificate-viewer.html') ||
        href.includes('welcome.html');

    if (isUIOverlay) {
        return; // Ignore clicks inside the UI overlays themselves
    }
    // Only send dismiss if click is not on the floating close button
    ipcRenderer.send('hide-popups');
});



// Wheel and touchpad scrolling use Chromium's native compositor animation
// (enable-smooth-scrolling in main.js). Do not add a wheel-driven RAF loop:
// it competes with native momentum, nested scroll containers, and page handlers.
// CSS smooth scrolling below is only for anchors and programmatic navigation.
(function installScrollNavigationStyles() {
    function install() {
        if (document.getElementById('ocal-scroll-navigation-style')) return;
        const style = document.createElement('style');
        style.id = 'ocal-scroll-navigation-style';
        style.textContent = `
            @media (prefers-reduced-motion: no-preference) {
                html, body { scroll-behavior: smooth; }
            }
            @media (prefers-reduced-motion: reduce) {
                html, body { scroll-behavior: auto !important; }
            }
        `;
        document.head?.appendChild(style);
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', install, { once: true });
    } else {
        install();
    }
})();

// ── Browser-Wide Real-Time Autocorrect & Smart Typing Engine ────────────
(function() {
    console.log('[Ocal Autocorrect] Initializing Browser-Wide Autocorrect Engine...');

    const TYPO_DICTIONARY = {
        // Common Misspellings & Typos
        'teh': 'the', 'taht': 'that', 'tihs': 'this', 'waht': 'what', 'wihch': 'which',
        'recieve': 'receive', 'seperate': 'separate', 'definately': 'definitely',
        'definatly': 'definitely', 'becuase': 'because', 'becasue': 'because',
        'beleive': 'believe', 'occured': 'occurred', 'truely': 'truly',
        'tommorow': 'tomorrow', 'tommorrow': 'tomorrow', 'goverment': 'government',
        'enviroment': 'environment', 'maintainance': 'maintenance',
        'pronounciation': 'pronunciation', 'accommodate': 'accommodate',
        'acommodate': 'accommodate', 'adress': 'address', 'answere': 'answer',
        'apparant': 'apparent', 'argumant': 'argument', 'basicly': 'basically',
        'beggining': 'beginning', 'calender': 'calendar', 'colleague': 'colleague',
        'collegue': 'colleague', 'comming': 'coming', 'commitement': 'commitment',
        'congratulations': 'congratulations', 'congratulation': 'congratulations',
        'curiousity': 'curiosity', 'diferent': 'different', 'dissapoint': 'disappoint',
        'embarass': 'embarrass', 'equipment': 'equipment', 'existance': 'existence',
        'familar': 'familiar', 'foren': 'foreign', 'fourty': 'forty',
        'furthur': 'further', 'guarantee': 'guarantee', 'garantee': 'guarantee',
        'harrass': 'harass', 'heigth': 'height', 'immediate': 'immediate',
        'independant': 'independent', 'knowlege': 'knowledge', 'neccessary': 'necessary',
        'necesary': 'necessary', 'noticable': 'noticeable', 'occassion': 'occasion',
        'oppurtunity': 'opportunity', 'persue': 'pursue', 'posession': 'possession',
        'referance': 'reference', 'relavant': 'relevant', 'resperator': 'respirator',
        'rhyme': 'rhyme', 'rythm': 'rhythm', 'succesful': 'successful',
        'suprise': 'surprise', 'unforseen': 'unforeseen', 'until': 'until',
        'untill': 'until', 'usally': 'usually', 'weird': 'weird', 'wierd': 'weird',

        // Contractions & Apostrophes
        'dont': "don't", 'cant': "can't", 'wont': "won't", 'isnt': "isn't",
        'arent': "aren't", 'wasnt': "wasn't", 'werent': "weren't", 'hasnt': "hasn't",
        'havent': "haven't", 'hadnt': "hadn't", 'doesnt': "doesn't",
        'shouldnt': "shouldn't", 'couldnt': "couldn't", 'wouldnt': "wouldn't",
        'didnt': "didn't", 'youre': "you're", 'theyre': "they're", 'were': "we're",
        'hes': "he's", 'shes': "she's", 'its': "it's", 'whos': "who's",
        'whats': "what's", 'wheres': "where's", 'whens': "when's", 'hows': "how's",
        'theres': "there's", 'heres': "here's", 'im': "I'm", 'ive': "I've",
        'ill': "I'll", 'id': "I'd"
    };

    function matchCase(original, replacement) {
        if (!original || !replacement) return replacement;
        if (original === original.toUpperCase()) return replacement.toUpperCase();
        if (original[0] === original[0].toUpperCase()) {
            return replacement.charAt(0).toUpperCase() + replacement.slice(1);
        }
        return replacement.toLowerCase();
    }

    function checkAndCorrectWord(word) {
        if (!word) return null;
        const cleanLower = word.toLowerCase().replace(/[^a-z']/g, '');
        if (cleanLower === 'i') return 'I';
        if (TYPO_DICTIONARY[cleanLower]) {
            return matchCase(word, TYPO_DICTIONARY[cleanLower]);
        }
        return null;
    }

    function autocorrectTarget(target) {
        if (!target) return;
        const tag = target.tagName ? target.tagName.toLowerCase() : '';
        const inputType = (target.type || '').toLowerCase();
        if (inputType === 'password' || inputType === 'email' || inputType === 'url' || inputType === 'number') return;
        if (target.getAttribute && target.getAttribute('data-no-autocorrect') === 'true') return;

        if (tag === 'input' || tag === 'textarea') {
            const val = target.value;
            const pos = target.selectionStart;
            if (pos === null || pos === undefined) return;

            const textBefore = val.slice(0, pos);
            const match = textBefore.match(/([a-zA-Z']+)([\s,.!?:;]+)$/);
            if (match) {
                const word = match[1];
                const suffix = match[2];
                const corrected = checkAndCorrectWord(word);
                if (corrected && corrected !== word) {
                    const wordStart = textBefore.length - match[0].length;
                    const newVal = val.slice(0, wordStart) + corrected + suffix + val.slice(pos);
                    target.value = newVal;
                    const newPos = wordStart + corrected.length + suffix.length;
                    target.setSelectionRange(newPos, newPos);
                    target.dispatchEvent(new Event('change', { bubbles: true }));
                }
            }
        }
    }

    document.addEventListener('input', (e) => autocorrectTarget(e.target), true);
    document.addEventListener('keydown', (e) => {
        if ([' ', 'Enter', 'Tab', '.', ',', '!', '?', ';', ':'].includes(e.key)) {
            setTimeout(() => autocorrectTarget(e.target), 0);
        }
    }, true);
})();

// ── Password Vault Form Interceptor & Autofill Engine ──────────────
(function() {
    let currentSavedCredsForDomain = [];
    let activeAutofillPicker = null;

    async function refreshSavedCreds() {
        try {
            if (ipcRenderer && ipcRenderer.invoke) {
                const creds = await ipcRenderer.invoke('passwords:get-for-autofill', window.location.hostname);
                if (creds && Array.isArray(creds)) {
                    currentSavedCredsForDomain = creds;
                }
            }
        } catch (e) {}
    }

    refreshSavedCreds();

    function hideAutofillPicker() {
        if (activeAutofillPicker) {
            activeAutofillPicker.remove();
            activeAutofillPicker = null;
        }
    }

    function isCredentialInput(el) {
        if (!el || el.tagName !== 'INPUT') return false;
        const type = (el.type || 'text').toLowerCase();
        if (type === 'password' || type === 'email') return true;
        const name = (el.name || '').toLowerCase();
        const id = (el.id || '').toLowerCase();
        const autocomplete = (el.autocomplete || '').toLowerCase();
        if (autocomplete.includes('username') || autocomplete.includes('email') || autocomplete.includes('current-password')) return true;
        if (name.includes('user') || name.includes('login') || name.includes('email') || name.includes('account') || name.includes('pass')) return true;
        if (id.includes('user') || id.includes('login') || id.includes('email') || id.includes('account') || id.includes('pass')) return true;
        return false;
    }

    async function showAutofillPicker(inputEl) {
        await refreshSavedCreds();
        if (!currentSavedCredsForDomain || currentSavedCredsForDomain.length === 0) return;
        hideAutofillPicker();

        const s = _lastCachedSettings;
        const isLight = s.themeMode === 'light';
        const accent = s.accentColor || '#09f0a0';

        const rect = inputEl.getBoundingClientRect();
        const picker = document.createElement('div');
        picker.id = 'ocal-autofill-picker';
        activeAutofillPicker = picker;

        const pickerBg = isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(18, 20, 29, 0.96)';
        const pickerBorder = isLight ? 'rgba(0, 0, 0, 0.12)' : 'rgba(255, 255, 255, 0.12)';
        const textColor = isLight ? '#0f172a' : '#f8fafc';
        const subTextColor = isLight ? '#64748b' : '#94a3b8';
        const rowHoverBg = isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.07)';

        const top = window.scrollY + rect.bottom + 6;
        const left = window.scrollX + rect.left;
        const width = Math.max(260, rect.width);

        picker.style.cssText = `
            position: absolute;
            top: ${top}px;
            left: ${left}px;
            width: ${width}px;
            max-width: 380px;
            z-index: 2147483647;
            background: ${pickerBg};
            backdrop-filter: blur(20px) saturate(180%);
            -webkit-backdrop-filter: blur(20px) saturate(180%);
            border: 1px solid ${pickerBorder};
            border-radius: 12px;
            padding: 6px;
            box-shadow: 0 12px 32px rgba(0,0,0, ${isLight ? '0.15' : '0.5'}), 0 0 0 1px ${isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)'};
            font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            color: ${textColor};
            display: flex;
            flex-direction: column;
            gap: 4px;
            user-select: none;
            box-sizing: border-box;
            animation: ocalPickerFadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1);
        `;

        let rowsHtml = '';
        currentSavedCredsForDomain.forEach((cred) => {
            rowsHtml += `
                <div class="ocal-autofill-row" data-cred-id="${cred.id}" data-username="${cred.username}" style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 8px; cursor: pointer; transition: all 0.15s ease;">
                    <div style="display: flex; align-items: center; gap: 9px; min-width: 0;">
                        <div style="width: 28px; height: 28px; border-radius: 8px; background: color-mix(in srgb, ${accent} 16%, transparent); border: 1px solid color-mix(in srgb, ${accent} 35%, transparent); display: flex; align-items: center; justify-content: center; color: ${accent}; flex-shrink: 0;">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                <circle cx="7.5" cy="15.5" r="5.5"></circle>
                                <path d="m21 2-9.6 9.6"></path>
                                <path d="m15.5 7.5 3 3L22 7l-3-3"></path>
                            </svg>
                        </div>
                        <div style="display: flex; flex-direction: column; min-width: 0;">
                            <span style="font-weight: 700; font-size: 12.5px; color: ${textColor}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${cred.username}</span>
                            <span style="font-size: 10px; color: ${subTextColor};">Ocal Vault</span>
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; color: ${accent}; padding: 3px 8px; background: color-mix(in srgb, ${accent} 12%, transparent); border-radius: 6px; flex-shrink: 0;">
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
                        Fill
                    </div>
                </div>
            `;
        });

        picker.innerHTML = `
            <style>
                @keyframes ocalPickerFadeIn {
                    from { opacity: 0; transform: translateY(-6px) scale(0.98); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }
                .ocal-autofill-row:hover {
                    background: ${rowHoverBg} !important;
                }
            </style>
            <div style="display: flex; align-items: center; justify-content: space-between; padding: 4px 8px 6px 8px; border-bottom: 1px solid ${isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)'}; font-size: 10.5px; color: ${subTextColor}; font-weight: 600;">
                <span style="display: inline-flex; align-items: center; gap: 4px;">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
                    Saved Logins (${currentSavedCredsForDomain.length})
                </span>
                <span style="font-size: 9.5px; opacity: 0.7;">Device Auth Required</span>
            </div>
            <div style="display: flex; flex-direction: column; gap: 2px;">
                ${rowsHtml}
            </div>
        `;

        document.body.appendChild(picker);

        // Bind click on each account row
        picker.querySelectorAll('.ocal-autofill-row').forEach(row => {
            row.addEventListener('mousedown', async (e) => {
                e.preventDefault();
                e.stopPropagation();

                const credId = row.getAttribute('data-cred-id');
                const username = row.getAttribute('data-username');
                
                row.innerHTML = `
                    <div style="display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: ${accent}; font-weight: 600; padding: 4px 0;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                        <span>Verifying Windows identity...</span>
                    </div>
                `;

                try {
                    const res = await ipcRenderer.invoke('passwords:request-autofill', {
                        id: credId,
                        username: username,
                        domain: window.location.hostname
                    });

                    if (res && res.success && res.password) {
                        fillCredentialsIntoForm(inputEl, res.username, res.password);
                        hideAutofillPicker();
                    } else {
                        row.innerHTML = `
                            <div style="display: flex; align-items: center; gap: 6px; font-size: 11px; color: #ef4444; font-weight: 600; padding: 4px 0;">
                                <span>Authentication Cancelled</span>
                            </div>
                        `;
                        setTimeout(hideAutofillPicker, 1200);
                    }
                } catch (err) {
                    hideAutofillPicker();
                }
            });
        });
    }

    function fillCredentialsIntoForm(activeEl, username, password) {
        const form = activeEl?.closest('form') || document;
        
        // 1. Fill Username/Email
        let userInput = form.querySelector('input[type="email"], input[autocomplete*="username"], input[name*="user" i], input[name*="login" i], input[name*="email" i], input[type="text"]') ||
                        (activeEl && activeEl.type !== 'password' ? activeEl : null);

        if (userInput) {
            userInput.value = username;
            userInput.dispatchEvent(new Event('input', { bubbles: true }));
            userInput.dispatchEvent(new Event('change', { bubbles: true }));
        }

        // 2. Fill Password
        let passInput = form.querySelector('input[type="password"]') || (activeEl && activeEl.type === 'password' ? activeEl : null);
        if (passInput) {
            passInput.value = password;
            passInput.dispatchEvent(new Event('input', { bubbles: true }));
            passInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
    }

    document.addEventListener('focusin', (e) => {
        if (isCredentialInput(e.target)) {
            showAutofillPicker(e.target);
        } else {
            hideAutofillPicker();
        }
    }, true);

    document.addEventListener('click', (e) => {
        if (activeAutofillPicker && !activeAutofillPicker.contains(e.target) && !isCredentialInput(e.target)) {
            hideAutofillPicker();
        }
    }, true);

    window.addEventListener('scroll', () => {
        hideAutofillPicker();
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') hideAutofillPicker();
    }, true);

    function isValidPassword(password) {
        if (!password || typeof password !== 'string') return false;
        const clean = password.trim();
        if (clean.length < 3) return false;
        const invalidList = ['123', '1234', '12345', '123456', 'password', 'pass', 'admin', 'null', 'undefined'];
        if (invalidList.includes(clean.toLowerCase())) return false;
        return true;
    }

    function isLoginFailureOnPage() {
        try {
            const bodyText = (document.body?.innerText || '').toLowerCase();
            const failurePatterns = [
                'invalid password', 'wrong password', 'incorrect password', 
                'invalid username', 'login failed', 'authentication failed', 
                'invalid credentials', 'password is incorrect'
            ];
            return failurePatterns.some(pattern => bodyText.includes(pattern));
        } catch (e) {
            return false;
        }
    }

    function findUserOrEmailInput(form) {
        const container = form || document;
        let el = container.querySelector('input[type="email"]');
        if (el && el.value) return el.value.trim();

        el = container.querySelector('input[autocomplete*="username"], input[autocomplete*="email"], input[name*="user"], input[name*="email"], input[name*="login"], input[id*="user"], input[id*="email"], input[id*="login"]');
        if (el && el.value) return el.value.trim();

        if (form) {
            const inputs = Array.from(form.querySelectorAll('input'));
            const passIndex = inputs.findIndex(i => i.type === 'password');
            if (passIndex > 0) {
                for (let i = passIndex - 1; i >= 0; i--) {
                    const inp = inputs[i];
                    if ((inp.type === 'text' || inp.type === 'email' || !inp.type) && inp.value && inp.value.trim().length >= 2) {
                        return inp.value.trim();
                    }
                }
            }
        }

        el = document.querySelector('input[type="email"], input[autocomplete*="username"], input[name*="user"], input[name*="email"]');
        if (el && el.value) return el.value.trim();

        return '';
    }

    // Intercept Form Submit & Detect Credentials
    function handleFormSubmit(e) {
        try {
            const form = e.target;
            const passInput = form.querySelector ? form.querySelector('input[type="password"]') : null;
            if (!passInput || !passInput.value) return;

            if (passInput.checkValidity && !passInput.checkValidity()) return;

            const passwordVal = passInput.value;
            if (!isValidPassword(passwordVal)) return;

            const usernameVal = findUserOrEmailInput(form);
            if (!usernameVal) return;

            setTimeout(() => {
                if (isLoginFailureOnPage()) {
                    console.log('[PasswordVault] Login error detected on page. Suppressing save prompt.');
                    return;
                }
                showSavePasswordBanner(usernameVal, passwordVal);
            }, 600);
        } catch (err) {}
    }

    function getContrastTextColor(hexColor) {
        if (!hexColor || typeof hexColor !== 'string') return '#ffffff';
        let hex = hexColor.replace('#', '').trim();
        if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
        if (hex.length !== 6) return '#ffffff';
        const r = parseInt(hex.substring(0, 2), 16) || 0;
        const g = parseInt(hex.substring(2, 4), 16) || 0;
        const b = parseInt(hex.substring(4, 6), 16) || 0;
        const yiq = (r * 299 + g * 587 + b * 114) / 1000;
        return yiq >= 145 ? '#0d1117' : '#ffffff';
    }

    let _lastCachedSettings = { themeMode: 'dark', accentColor: '#09f0a0' };
    try {
        ipcRenderer.invoke('get-settings').then(s => { if (s) _lastCachedSettings = s; }).catch(() => {});
        ipcRenderer.on('settings-changed', (e, s) => { if (s) _lastCachedSettings = s; });
    } catch (e) {}

    async function showSavePasswordBanner(username, password) {
        const domain = window.location.hostname;
        let banner = document.getElementById('ocal-save-password-banner');
        if (banner) banner.remove();

        let s = _lastCachedSettings;
        try {
            const fresh = await ipcRenderer.invoke('get-settings');
            if (fresh) { _lastCachedSettings = fresh; s = fresh; }
        } catch (err) {}

        const isLight = s.themeMode === 'light';
        const accent = s.accentColor || '#09f0a0';
        const btnTextColor = getContrastTextColor(accent);

        const bannerBg = isLight ? 'rgba(255, 255, 255, 0.95)' : 'rgba(18, 20, 29, 0.95)';
        const bannerBorder = isLight ? 'rgba(0, 0, 0, 0.1)' : 'rgba(255, 255, 255, 0.1)';
        const bannerShadow = 'none';
        const titleColor = isLight ? '#0f172a' : '#f8fafc';
        const subtitleColor = isLight ? '#64748b' : '#94a3b8';
        const closeBtnBg = isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.05)';
        const closeBtnBorder = isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.08)';
        const closeBtnColor = isLight ? '#64748b' : '#94a3b8';
        const closeBtnHoverBg = isLight ? 'rgba(0, 0, 0, 0.1)' : 'rgba(255, 255, 255, 0.12)';
        const closeBtnHoverColor = isLight ? '#0f172a' : '#ffffff';

        banner = document.createElement('div');
        banner.id = 'ocal-save-password-banner';
        banner.style.cssText = `
            position: fixed;
            top: 14px;
            right: 16px;
            z-index: 2147483647;
            background: ${bannerBg};
            backdrop-filter: blur(20px) saturate(180%);
            -webkit-backdrop-filter: blur(20px) saturate(180%);
            color: ${titleColor};
            border: 1px solid ${bannerBorder};
            border-radius: 14px;
            padding: 8px 12px;
            font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            box-shadow: none !important;
            display: flex;
            align-items: center;
            gap: 10px;
            animation: ocalBannerSlide 0.3s cubic-bezier(0.16, 1, 0.3, 1);
            max-width: 440px;
            box-sizing: border-box;
            user-select: none;
        `;

        banner.innerHTML = `
            <style>
                @keyframes ocalBannerSlide {
                    from { opacity: 0; transform: translateY(-16px) scale(0.96); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }
                #ocal-save-pass-btn:hover {
                    filter: brightness(1.08);
                    box-shadow: none !important;
                }
                #ocal-save-pass-btn:active {
                    transform: scale(0.96);
                    filter: brightness(0.95);
                    box-shadow: none !important;
                }
                #ocal-close-pass-btn:hover {
                    background: ${closeBtnHoverBg} !important;
                    color: ${closeBtnHoverColor} !important;
                    box-shadow: none !important;
                }
            </style>

            <div style="width: 32px; height: 32px; border-radius: 9px; background: color-mix(in srgb, ${accent} 16%, transparent); border: 1px solid color-mix(in srgb, ${accent} 35%, transparent); display: flex; align-items: center; justify-content: center; color: ${accent}; flex-shrink: 0; box-shadow: none !important;">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="7.5" cy="15.5" r="5.5"></circle>
                    <path d="m21 2-9.6 9.6"></path>
                    <path d="m15.5 7.5 3 3L22 7l-3-3"></path>
                </svg>
            </div>
            
            <div style="display: flex; flex-direction: column; gap: 1px; min-width: 0;">
                <div style="font-weight: 700; font-size: 12.5px; color: ${titleColor}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 220px;">
                    Save password for <span style="color: ${accent}; font-weight: 700;">${username}</span>?
                </div>
                <div style="font-size: 10.5px; color: ${subtitleColor}; display: flex; align-items: center; gap: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                    <span>${domain}</span>
                    <span style="opacity: 0.4;">•</span>
                    <span style="display: inline-flex; align-items: center; gap: 3px; color: ${isLight ? '#475569' : '#64748b'};">
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
                        Ocal Vault
                    </span>
                </div>
            </div>

            <div style="display: flex; align-items: center; gap: 6px; margin-left: 6px; flex-shrink: 0;">
                <button id="ocal-save-pass-btn" style="padding: 6px 14px; background: ${accent}; color: ${btnTextColor}; border: none; border-radius: 8px; font-weight: 700; font-size: 11.5px; cursor: pointer; transition: all 0.15s cubic-bezier(0.16, 1, 0.3, 1); box-shadow: none !important; font-family: inherit;">Save</button>
                <button id="ocal-close-pass-btn" title="Dismiss" style="width: 26px; height: 26px; border-radius: 7px; background: ${closeBtnBg}; border: 1px solid ${closeBtnBorder}; color: ${closeBtnColor}; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: all 0.15s ease; box-shadow: none !important;">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
            </div>
        `;

        document.body.appendChild(banner);

        document.getElementById('ocal-save-pass-btn')?.addEventListener('click', () => {
            ipcRenderer.invoke('passwords:save', {
                domain: domain,
                origin: window.location.origin,
                username: username,
                password: password
            });
            banner.remove();
        });

        document.getElementById('ocal-close-pass-btn')?.addEventListener('click', () => {
            banner.remove();
        });

        setTimeout(() => { if (banner && banner.parentNode) banner.remove(); }, 15000);
    }

    async function tryAutofillPasswordFields() {
        try {
            const passInputs = document.querySelectorAll('input[type="password"]');
            if (!passInputs || passInputs.length === 0) return;
            const domain = window.location.hostname;
            if (!domain || typeof ipcRenderer === 'undefined' || !ipcRenderer.invoke) return;
            const creds = await ipcRenderer.invoke('passwords:get-for-domain', domain);
            if (creds && creds.length > 0) {
                const cred = creds[0];
                passInputs.forEach(passInput => {
                    if (!passInput.value) {
                        passInput.value = cred.password;
                        passInput.dispatchEvent(new Event('input', { bubbles: true }));
                        passInput.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                    const form = passInput.closest('form') || document;
                    const userInput = form.querySelector('input[type="text"], input[type="email"], input[name*="user"], input[name*="login"], input[autocomplete*="username"]') || 
                                      document.querySelector('input[type="text"], input[type="email"]');
                    if (userInput && !userInput.value) {
                        userInput.value = cred.username;
                        userInput.dispatchEvent(new Event('input', { bubbles: true }));
                        userInput.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                });
            }
        } catch (e) {}
    }

    document.addEventListener('submit', handleFormSubmit, true);

    // Auto-detect when password field is filled and user presses enter or submits
    document.addEventListener('DOMContentLoaded', () => {
        tryAutofillPasswordFields();
    });

    // Listen for manual autofill IPC trigger from main process
    ipcRenderer.on('passwords:autofill-trigger', (e, cred) => {
        if (!cred) return;
        const passInputs = document.querySelectorAll('input[type="password"]');
        passInputs.forEach(passInput => {
            passInput.value = cred.password;
            passInput.dispatchEvent(new Event('input', { bubbles: true }));
            passInput.dispatchEvent(new Event('change', { bubbles: true }));

            const form = passInput.closest('form') || document;
            const userInput = form.querySelector('input[type="text"], input[type="email"], input[name*="user"], input[name*="login"], input[autocomplete*="username"]') || 
                              document.querySelector('input[type="text"], input[type="email"]');
            if (userInput) {
                userInput.value = cred.username;
                userInput.dispatchEvent(new Event('input', { bubbles: true }));
                userInput.dispatchEvent(new Event('change', { bubbles: true }));
            }
        });
    });
})();

// ── Ocal Page Effects & Visual Shaders Engine ────────────────────────
(function() {
    let electronIpc = null;
    try {
        electronIpc = require('electron').ipcRenderer;
    } catch (e) {
        if (typeof ipcRenderer !== 'undefined') electronIpc = ipcRenderer;
    }

    let activeEffectState = {
        enabled: false,
        effect: 'none',
        intensity: 1.0,
        global: true
    };

    const isSettingsPage = () => {
        const url = (window.location.href || '').toLowerCase();
        return url.includes('settings.html') || url.startsWith('ocal://settings');
    };

    function ensureEffectStyles() {
        if (document.getElementById('ocal-page-effects-style')) return;
        const style = document.createElement('style');
        style.id = 'ocal-page-effects-style';
        style.textContent = `
            /* Ocal Page Effects Master Shader Engine */
            #ocal-page-effects-overlay {
                position: fixed !important;
                inset: 0 !important;
                width: 100vw !important;
                height: 100vh !important;
                pointer-events: none !important;
                z-index: 2147483646 !important;
                transition: opacity 0.25s ease-out !important;
                overflow: hidden !important;
            }

            /* 1. Broken Screen Shader */
            .ocal-fx-screen-broken #ocal-page-effects-overlay {
                background-image: 
                    radial-gradient(circle at 45% 40%, rgba(255, 255, 255, 0.25) 0%, transparent 6%),
                    repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.15) 0px, rgba(255, 255, 255, 0.15) 1px, transparent 1px, transparent 120px),
                    repeating-linear-gradient(-35deg, rgba(255, 255, 255, 0.12) 0px, rgba(255, 255, 255, 0.12) 1px, transparent 1px, transparent 95px),
                    radial-gradient(ellipse at 45% 40%, transparent 0%, rgba(0, 0, 0, 0.35) 100%);
                box-shadow: inset 0 0 50px rgba(255, 255, 255, 0.1);
            }
            .ocal-fx-screen-broken #ocal-page-effects-overlay::after {
                content: "";
                position: absolute;
                inset: 0;
                background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1600' height='1000' viewBox='0 0 1600 1000'%3E%3Cpath d='M700,440 L240,80 M700,440 L560,20 M700,440 L1040,60 M700,440 L1520,220 M700,440 L1560,680 M700,440 L1360,1080 M700,440 L880,1160 M700,440 L440,1120 M700,440 L80,800 M700,440 L20,500 M480,280 L360,480 M840,260 L1080,380 M1120,600 L1360,640 M960,840 L1080,980 M600,860 L440,940 M300,640 L220,720' stroke='rgba(255,255,255,0.75)' stroke-width='2' fill='none' stroke-linecap='round'/%3E%3Ccircle cx='700' cy='440' r='36' fill='rgba(255,255,255,0.45)'/%3E%3Ccircle cx='700' cy='440' r='12' fill='rgba(255,255,255,0.95)'/%3E%3C/svg%3E") center/cover no-repeat;
                opacity: 0.95;
                mix-blend-mode: screen;
            }

            /* 2. Cyberpunk Glitch Shader */
            .ocal-fx-glitch #ocal-page-effects-overlay {
                animation: ocalGlitchJitter 0.8s infinite steps(2);
                background: linear-gradient(rgba(18, 16, 16, 0) 50%, rgba(0, 0, 0, 0.25) 50%);
                background-size: 100% 4px;
            }
            .ocal-fx-glitch #ocal-page-effects-overlay::before {
                content: "";
                position: absolute;
                inset: 0;
                background: rgba(0, 240, 255, 0.08);
                mix-blend-mode: color-dodge;
                clip-path: polygon(0 20%, 100% 20%, 100% 30%, 0 30%, 0 60%, 100% 60%, 100% 75%, 0 75%);
                animation: ocalGlitchSlice 1.2s infinite linear alternate-reverse;
            }
            @keyframes ocalGlitchJitter {
                0% { transform: translate(0); filter: drop-shadow(-2px 0 red) drop-shadow(2px 0 cyan); }
                20% { transform: translate(-2px, 1px); }
                40% { transform: translate(2px, -1px); filter: drop-shadow(3px 0 red) drop-shadow(-3px 0 cyan); }
                60% { transform: translate(-1px, 2px); }
                80% { transform: translate(1px, -2px); }
                100% { transform: translate(0); filter: drop-shadow(-2px 0 red) drop-shadow(2px 0 cyan); }
            }
            @keyframes ocalGlitchSlice {
                0% { clip-path: polygon(0 15%, 100% 15%, 100% 25%, 0 25%); transform: translateX(-4px); }
                50% { clip-path: polygon(0 65%, 100% 65%, 100% 78%, 0 78%); transform: translateX(6px); }
                100% { clip-path: polygon(0 40%, 100% 40%, 100% 50%, 0 50%); transform: translateX(-2px); }
            }

            /* 3. B/W Noir & Film Grain Shader */
            .ocal-fx-bw {
                filter: grayscale(100%) contrast(135%) brightness(95%) !important;
            }
            .ocal-fx-bw #ocal-page-effects-overlay {
                background: radial-gradient(circle at center, transparent 40%, rgba(0,0,0,0.6) 100%);
            }
            .ocal-fx-bw #ocal-page-effects-overlay::after {
                content: "";
                position: absolute;
                inset: 0;
                background-image: repeating-radial-gradient(circle at 50% 50%, transparent 0, rgba(255,255,255,0.04) 1px, transparent 2px);
                background-size: 3px 3px;
                opacity: 0.7;
            }

            /* 4. System Wave / CRT Synthwave Shader */
            .ocal-fx-system-wave {
                filter: contrast(120%) brightness(105%) hue-rotate(60deg) !important;
            }
            .ocal-fx-system-wave #ocal-page-effects-overlay {
                background: linear-gradient(rgba(18, 16, 16, 0) 50%, rgba(0, 255, 100, 0.12) 50%),
                            radial-gradient(circle at center, rgba(0, 255, 100, 0.08) 0%, rgba(0, 20, 5, 0.45) 100%);
                background-size: 100% 4px, 100% 100%;
                box-shadow: inset 0 0 60px rgba(0, 255, 100, 0.25);
                animation: ocalScanlineSweep 6s linear infinite;
            }
            @keyframes ocalScanlineSweep {
                0% { background-position: 0 0, 0 0; }
                100% { background-position: 0 100%, 0 0; }
            }

            /* 5. Matrix Terminal Code Rain Shader */
            .ocal-fx-matrix {
                filter: hue-rotate(90deg) contrast(150%) brightness(100%) !important;
            }
            .ocal-fx-matrix #ocal-page-effects-overlay {
                background: linear-gradient(180deg, rgba(0, 255, 60, 0.05) 0%, rgba(0, 40, 10, 0.3) 100%);
                box-shadow: inset 0 0 50px rgba(0, 255, 60, 0.3);
            }

            /* 6. Night Vision HUD */
            .ocal-fx-night-vision {
                filter: grayscale(100%) sepia(100%) hue-rotate(85deg) brightness(1.2) contrast(1.4) !important;
            }
            .ocal-fx-night-vision #ocal-page-effects-overlay {
                background: radial-gradient(circle at center, transparent 35%, rgba(0, 20, 0, 0.85) 90%);
            }

            /* 7. Thermal Infrared */
            .ocal-fx-thermal {
                filter: invert(100%) hue-rotate(180deg) saturate(300%) contrast(140%) !important;
            }

            /* 8. Vaporwave Sunset */
            .ocal-fx-vaporwave {
                filter: hue-rotate(280deg) saturate(160%) contrast(110%) !important;
            }
            .ocal-fx-vaporwave #ocal-page-effects-overlay {
                background: linear-gradient(135deg, rgba(255, 0, 128, 0.15) 0%, rgba(0, 240, 255, 0.15) 100%);
            }

            /* 9. Vintage Sepia Parchment */
            .ocal-fx-sepia {
                filter: sepia(90%) contrast(100%) brightness(95%) !important;
            }
            .ocal-fx-sepia #ocal-page-effects-overlay {
                background: rgba(180, 130, 70, 0.08);
            }

            /* 10. Dark Solarize Invert */
            .ocal-fx-invert {
                filter: invert(100%) hue-rotate(180deg) !important;
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    function ensureEffectOverlay() {
        if (isSettingsPage()) return null;
        let overlay = document.getElementById('ocal-page-effects-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'ocal-page-effects-overlay';
            (document.body || document.documentElement).appendChild(overlay);
        }
        return overlay;
    }

    function applyEffect(state) {
        const root = document.documentElement;
        if (!root) return;
        const classList = Array.from(root.classList);
        classList.forEach(c => {
            if (c.startsWith('ocal-fx-')) root.classList.remove(c);
        });
        const overlay = document.getElementById('ocal-page-effects-overlay');
        if (overlay) {
            overlay.remove();
        }
    }

    function initPageEffects() {
        applyEffect();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initPageEffects);
    } else {
        initPageEffects();
    }
})();

// ── Search Security, Adult Content Purge & In-Page Explicit Media Shield ──
(function() {
    'use strict';
    const isPrivateContext = (function() {
        try {
            if (typeof process !== 'undefined' && process.argv && process.argv.includes('--is-private-window')) return true;
            if (window.location && (window.location.search.includes('private=true') || window.location.pathname.includes('private-window') || window.location.pathname.includes('private-home'))) return true;
        } catch (_) {}
        return false;
    })();
    let contentProtectionActive = false;
    let explicitImagesBlockActive = false;
    const scannedImages = new WeakSet();

    const ADULT_DOMAINS_SET = new Set([
        'xhamster.com', 'xhamster.desi', 'www.xhamster.com', 'pornhub.com', 'www.pornhub.com',
        'xvideos.com', 'www.xvideos.com', 'xnxx.com', 'www.xnxx.com', 'redtube.com', 'www.redtube.com',
        'youporn.com', 'www.youporn.com', 'chaturbate.com', 'www.chaturbate.com', 'stripchat.com', 'www.stripchat.com',
        'onlyfans.com', 'www.onlyfans.com', 'spankbang.com', 'www.spankbang.com',
        'eporner.com', 'www.eporner.com', 'tube8.com', 'www.tube8.com', 'beeg.com', 'www.beeg.com',
        'brazzers.com', 'www.brazzers.com', 'rule34.xxx', 'www.rule34.xxx', 'rule34.paheal.net',
        'nhentai.net', 'www.nhentai.net', 'hentaihaven.xxx', 'www.hentaihaven.xxx',
        'erome.com', 'www.erome.com', 'livejasmin.com', 'www.livejasmin.com', 'myfreecams.com', 'www.myfreecams.com',
        'thothub.to', 'www.thothub.to', 'fapello.com', 'www.fapello.com', 'daftsex.com', 'www.daftsex.com',
        'youjizz.com', 'www.youjizz.com', 'hqporner.com', 'www.hqporner.com', 'thumbzilla.com', 'www.thumbzilla.com',
        'cam4.com', 'www.cam4.com', 'camsoda.com', 'www.camsoda.com', 'bongacams.com', 'www.bongacams.com',
        'hanime.tv', 'javhd.com', 'missav.com', 'jable.tv', 'adultfriendfinder.com', 'www.adultfriendfinder.com',
        'sex.com', 'www.sex.com', 'faphero.com', 'fuq.com', 'txxx.com', 'heavy-r.com', 'motherless.com',
        'porndig.com', 'porn.com', 'pornmd.com', 'coomer.party', 'kemono.party', 'nuvid.com', 'sunporno.com',
        'porn300.com', 'drtuber.com', 'tnaflix.com', 'javlibrary.com', 'gelbooru.com', 'danbooru.donmai.us',
        'e-hentai.org', 'exhentai.org', 'luscious.net', 'alotporn.com', 'definebabe.com', 'czechav.com',
        'vrporn.com', 'freeomovie.to', 'javfinder.la', 'hentai.tv', 'imlive.com', 'streamate.com',
        'flirt4free.com', 'camversity.com', 'livecam.com', 'porn555.com', 'porntrex.com', '4tube.com',
        'pornone.com', 'upornia.com', 'ixxx.com'
    ]);

    const TRUSTED_CONTENT_DOMAINS = new Set([
        'bbc.com', 'bbc.co.uk', 'wikipedia.org', 'theguardian.com', 'nytimes.com', 'reuters.com',
        'apnews.com', 'bloomberg.com', 'washingtonpost.com', 'forbes.com', 'theverge.com', 'wired.com',
        'wsj.com', 'cnn.com', 'nbcnews.com', 'cbsnews.com', 'abcnews.go.com', 'nature.com', 'nih.gov',
        'cdc.gov', 'gov.uk', 'gov.au', 'canada.ca', 'apple.com', 'microsoft.com', 'google.com',
        'github.com', 'stackoverflow.com', 'reddit.com', 'youtube.com', 'medium.com', 'techcrunch.com',
        'arstechnica.com', 'nationalgeographic.com', 'britannica.com', 'imdb.com'
    ]);

    const ADULT_BRAND_REGEX = /porn|xxx|nsfw|hentai|stripchat|camgirl|camsoda|xhamster|xvideos|xnxx|redtube|youporn|chaturbate|spankbang|eporner|beeg|brazzers|rule34|nhentai|erome|livejasmin|thothub|fapello|daftsex|youjizz|hqporner|thumbzilla|hentaihaven|hanime|javhd|missav|jable|adultfriendfinder|txxx|heavy-r|motherless|pornmd|coomer|faphero|nuvid|sunporno|drtuber|tnaflix|javlibrary|gelbooru|danbooru|e-hentai|luscious|alotporn|vrporn|streamate|porntrex|upornia/i;

    const ADULT_SEARCH_TEXT_REGEX = /\b(x\s*hamster|porn\s*hub|x\s*videos?|x\s*nxx|red\s*tube|you\s*porn|chaturbate|strip\s*chat|spank\s*bang|eporner|beeg|brazzers|rule\s*34|nhentai|erome|porn|porno|pornograph\w*|xxx|hardcore\s*(?:sex|porn\w*|video\w*)|sex\s*(?:video\w*|movie\w*|clip\w*|tube|tape\w*|chat|cam\w*)|free\s*(?:sex|porn)|blowjob\w*|handjob\w*|gangbang\w*|creampie\w*|threesome\w*|masturbat\w*|hentai\w*|erotica\w*|cumshot\w*|bdsm|anal\s*sex|shemale\w*|cam\s*girl\w*)\b/i;

    const EXPLICIT_MEDIA_REGEX = /(?:^|[\/_\-?&=.])(porn|xxx|nsfw|nude|naked|erotic|boobs|penis|vagina|hentai|camgirl|stripchat|pornhub|xvideos|xnxx|xhamster|redtube|youporn|rule34|erome|fapello)(?:[\/_\-?&=.]|$)/i;

    function isAdultHost(host) {
        if (!host || typeof host !== 'string') return false;
        const clean = host.toLowerCase().trim().replace(/^https?:\/\//i, '').split('/')[0].split(':')[0].replace(/^www\./i, '');
        if (!clean) return false;
        if (TRUSTED_CONTENT_DOMAINS.has(clean) || Array.from(TRUSTED_CONTENT_DOMAINS).some(t => clean === t || clean.endsWith('.' + t))) {
            return false;
        }
        if (ADULT_DOMAINS_SET.has(clean) || ADULT_DOMAINS_SET.has('www.' + clean)) return true;
        const parts = clean.split('.');
        for (let i = 1; i < parts.length - 1; i++) {
            const sub = parts.slice(i).join('.');
            if (ADULT_DOMAINS_SET.has(sub)) return true;
        }
        if (clean.endsWith('.xxx') || clean.endsWith('.adult') || clean.endsWith('.porn') || clean.endsWith('.sex')) return true;
        if (ADULT_BRAND_REGEX.test(clean)) return true;
        return false;
    }

    function isAdultLink(href) {
        if (!href || typeof href !== 'string') return false;
        try {
            const u = new URL(href, window.location.href);
            const host = u.hostname.toLowerCase();
            
            if (isAdultHost(host)) return true;

            // Search redirects: Google (/url?q=... or /url?url=...), DuckDuckGo (/l/?uddg=...), Bing (/ck/a?...&u=a1...), Yahoo (...RU=...)
            if (u.pathname === '/url' || u.pathname === '/l/' || u.pathname.includes('/ck/a')) {
                const target = u.searchParams.get('url') || u.searchParams.get('q') || u.searchParams.get('uddg') || u.searchParams.get('target') || u.searchParams.get('dest');
                if (target && target !== href) return isAdultLink(target);

                const uParam = u.searchParams.get('u');
                if (uParam && uParam.startsWith('a1')) {
                    try {
                        const decoded = atob(uParam.slice(2));
                        if (decoded && decoded !== href) return isAdultLink(decoded);
                    } catch (_) {}
                }
            }

            if (u.searchParams.has('RU')) {
                const ru = u.searchParams.get('RU');
                if (ru && ru !== href) return isAdultLink(ru);
            }

            // Exclude trusted domains from generic path token matches
            const baseHost = host.replace(/^www\./i, '');
            if (!TRUSTED_CONTENT_DOMAINS.has(baseHost) && !Array.from(TRUSTED_CONTENT_DOMAINS).some(t => baseHost === t || baseHost.endsWith('.' + t))) {
                const pathAndQuery = (u.pathname + u.search).toLowerCase();
                if (/\/(porn|xxx|nsfw|hentai|erotica)\//i.test(pathAndQuery)) return true;
            }
            return false;
        } catch (_) {
            return false;
        }
    }

    function ensureShieldStyles() {
        if (document.getElementById('ocal-content-protection-style')) return;
        const style = document.createElement('style');
        style.id = 'ocal-content-protection-style';
        style.textContent = `
            .ocal-section-shielded {
                position: relative !important;
                margin: 6px 0 !important;
                border-radius: 8px !important;
                transition: all 0.2s ease !important;
                clear: both !important;
            }
            /* When collapsed, completely hide the bulky explicit content and prevent massive layout slabs */
            .ocal-section-shielded:not(.ocal-unblurred) > :not(.ocal-section-shield-overlay) {
                display: none !important;
            }
            /* When peeked, reveal the original result cleanly below the header bar */
            .ocal-section-shielded.ocal-unblurred > :not(.ocal-section-shield-overlay) {
                display: block !important;
                opacity: 1 !important;
                pointer-events: auto !important;
                user-select: auto !important;
                margin-top: 6px !important;
            }
            /* Sleek, solid, minimal notification bar (zero muddy blur / zero massive dark gray slabs) */
            .ocal-section-shield-overlay {
                position: relative !important;
                display: flex !important;
                align-items: center !important;
                justify-content: space-between !important;
                gap: 8px !important;
                padding: 7px 12px !important;
                background: #F8FAFC !important;
                border: 1px solid #E2E8F0 !important;
                border-radius: 8px !important;
                box-sizing: border-box !important;
                width: 100% !important;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
                font-size: 12px !important;
                line-height: 1.4 !important;
                color: #475569 !important;
                user-select: none !important;
                box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03) !important;
            }
            @media (prefers-color-scheme: dark) {
                .ocal-section-shield-overlay {
                    background: #18191E !important;
                    border-color: rgba(255, 255, 255, 0.1) !important;
                    color: #94A3B8 !important;
                    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2) !important;
                }
            }
            [data-darkreader-scheme="dark"] .ocal-section-shield-overlay,
            [data-theme="dark"] .ocal-section-shield-overlay,
            html.dark .ocal-section-shield-overlay,
            .ocal-section-shield-overlay.ocal-dark-surface {
                background: #18191E !important;
                border-color: rgba(255, 255, 255, 0.1) !important;
                color: #94A3B8 !important;
                box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2) !important;
            }
            .ocal-shield-left {
                display: flex !important;
                align-items: center !important;
                gap: 8px !important;
                min-width: 0 !important;
                overflow: hidden !important;
            }
            .ocal-shield-icon-badge {
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                width: 22px !important;
                height: 22px !important;
                border-radius: 6px !important;
                background: #ECFDF5 !important;
                flex-shrink: 0 !important;
            }
            @media (prefers-color-scheme: dark) {
                .ocal-shield-icon-badge {
                    background: rgba(16, 185, 129, 0.15) !important;
                }
            }
            .ocal-section-shield-overlay.ocal-dark-surface .ocal-shield-icon-badge {
                background: rgba(16, 185, 129, 0.15) !important;
            }
            .ocal-shield-title {
                font-weight: 500 !important;
                color: #1E293B !important;
                white-space: nowrap !important;
                font-size: 12px !important;
            }
            @media (prefers-color-scheme: dark) {
                .ocal-shield-title {
                    color: #F1F5F9 !important;
                }
            }
            .ocal-section-shield-overlay.ocal-dark-surface .ocal-shield-title {
                color: #F1F5F9 !important;
            }
            .ocal-shield-domain-pill {
                display: inline-block !important;
                background: #F1F5F9 !important;
                color: #64748B !important;
                border: 1px solid #E2E8F0 !important;
                padding: 1px 7px !important;
                border-radius: 4px !important;
                font-size: 11px !important;
                font-weight: 500 !important;
                font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important;
                max-width: 180px !important;
                overflow: hidden !important;
                text-overflow: ellipsis !important;
                white-space: nowrap !important;
            }
            @media (prefers-color-scheme: dark) {
                .ocal-shield-domain-pill {
                    background: rgba(255, 255, 255, 0.06) !important;
                    border-color: rgba(255, 255, 255, 0.08) !important;
                    color: #94A3B8 !important;
                }
            }
            .ocal-section-shield-overlay.ocal-dark-surface .ocal-shield-domain-pill {
                background: rgba(255, 255, 255, 0.06) !important;
                border-color: rgba(255, 255, 255, 0.08) !important;
                color: #94A3B8 !important;
            }
            .ocal-shield-actions {
                display: flex !important;
                align-items: center !important;
                gap: 6px !important;
                flex-shrink: 0 !important;
            }
            .ocal-peek-btn {
                background: #E2E8F0 !important;
                border: none !important;
                color: #334155 !important;
                padding: 3px 9px !important;
                border-radius: 5px !important;
                font-size: 11px !important;
                font-weight: 600 !important;
                cursor: pointer !important;
                line-height: 1.4 !important;
                outline: none !important;
                transition: background 0.15s ease, color 0.15s ease !important;
            }
            .ocal-peek-btn:hover {
                background: #CBD5E1 !important;
                color: #0F172A !important;
            }
            @media (prefers-color-scheme: dark) {
                .ocal-peek-btn {
                    background: rgba(255, 255, 255, 0.1) !important;
                    color: #E2E8F0 !important;
                }
                .ocal-peek-btn:hover {
                    background: rgba(255, 255, 255, 0.18) !important;
                    color: #FFFFFF !important;
                }
            }
            .ocal-section-shield-overlay.ocal-dark-surface .ocal-peek-btn {
                background: rgba(255, 255, 255, 0.1) !important;
                color: #E2E8F0 !important;
            }
            .ocal-section-shield-overlay.ocal-dark-surface .ocal-peek-btn:hover {
                background: rgba(255, 255, 255, 0.18) !important;
                color: #FFFFFF !important;
            }
            .ocal-remove-btn {
                background: transparent !important;
                border: none !important;
                color: #94A3B8 !important;
                padding: 3px 6px !important;
                border-radius: 4px !important;
                font-size: 12px !important;
                line-height: 1.2 !important;
                cursor: pointer !important;
                outline: none !important;
                transition: background 0.15s ease, color 0.15s ease !important;
            }
            .ocal-remove-btn:hover {
                background: #FEE2E2 !important;
                color: #EF4444 !important;
            }
            @media (prefers-color-scheme: dark) {
                .ocal-remove-btn:hover {
                    background: rgba(239, 68, 68, 0.18) !important;
                    color: #F87171 !important;
                }
            }
            .ocal-section-shield-overlay.ocal-dark-surface .ocal-remove-btn:hover {
                background: rgba(239, 68, 68, 0.18) !important;
                color: #F87171 !important;
            }
            .ocal-shielded-media {
                filter: blur(28px) !important;
                opacity: 0.15 !important;
                pointer-events: none !important;
                user-select: none !important;
                transition: filter 0.2s ease, opacity 0.2s ease !important;
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    function isDarkContext() {
        try {
            const bg = window.getComputedStyle(document.body).backgroundColor;
            const rgb = bg.match(/\d+/g);
            if (rgb && rgb.length >= 3) {
                const brightness = (parseInt(rgb[0]) * 299 + parseInt(rgb[1]) * 587 + parseInt(rgb[2]) * 114) / 1000;
                return brightness < 128;
            }
        } catch (_) {}
        return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    }

    function extractSectionDomain(container) {
        if (!container) return "";
        try {
            const citeEl = container.querySelector('cite, .byrWWr, .TbwUpd, span.VuuXrf');
            if (citeEl) {
                const citeText = (citeEl.textContent || '').trim();
                const match = citeText.match(/(?:https?:\/\/)?(?:www\.)?([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
                if (match && match[1]) {
                    const host = match[1].toLowerCase();
                    if (!host.includes('google.') && !host.includes('bing.') && !host.includes('duckduckgo.') && !host.includes('yahoo.')) {
                        return host.replace(/^www\./i, '');
                    }
                }
            }

            const links = container.querySelectorAll("a[href]");
            for (const a of links) {
                const rawHref = a.href || "";
                if (!rawHref || rawHref.startsWith('javascript:')) continue;
                try {
                    const u = new URL(rawHref, window.location.href);
                    if (u.pathname === "/url" || u.pathname === "/l/" || u.pathname.includes('/ck/a')) {
                        const target = u.searchParams.get("url") || u.searchParams.get("q") || u.searchParams.get("uddg") || u.searchParams.get("target") || u.searchParams.get("dest");
                        if (target) {
                            const tu = new URL(target);
                            return tu.hostname.replace(/^www\./i, "");
                        }
                        const uParam = u.searchParams.get('u');
                        if (uParam && uParam.startsWith('a1')) {
                            try {
                                const decoded = atob(uParam.slice(2));
                                if (decoded) {
                                    const tu = new URL(decoded);
                                    return tu.hostname.replace(/^www\./i, "");
                                }
                            } catch (_) {}
                        }
                    }
                    if (u.searchParams.has('RU')) {
                        const ru = u.searchParams.get('RU');
                        if (ru) {
                            const tu = new URL(ru);
                            return tu.hostname.replace(/^www\./i, "");
                        }
                    }
                    const host = u.hostname.replace(/^www\./i, "");
                    if (host && !host.includes("google.") && !host.includes("bing.") && !host.includes("duckduckgo.") && !host.includes("yahoo.")) {
                        return host;
                    }
                } catch (_) {}
            }
        } catch (_) {}
        return "";
    }

    // Client-side image recognition & skin-tone heuristic detector
    function analyzeImageSkinExposure(img) {
        if (!img || !img.complete || img.naturalWidth < 48 || img.naturalHeight < 48) return false;
        try {
            const canvas = document.createElement("canvas");
            canvas.width = 32;
            canvas.height = 32;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (!ctx) return false;
            ctx.drawImage(img, 0, 0, 32, 32);
            const data = ctx.getImageData(0, 0, 32, 32).data;
            let skinPixels = 0;
            const total = 32 * 32;

            for (let i = 0; i < data.length; i += 4) {
                const r = data[i];
                const g = data[i + 1];
                const b = data[i + 2];
                // Kovac et al. Human Skin Tone Classifier
                if (r > 95 && g > 40 && b > 20 &&
                    (Math.max(r, g, b) - Math.min(r, g, b) > 15) &&
                    Math.abs(r - g) > 15 && r > g && r > b) {
                    skinPixels++;
                }
            }
            return (skinPixels / total) > 0.40;
        } catch (_) {
            return false;
        }
    }

    // Shield a specific section with a sleek, clean, modern notification row
    function shieldSection(container, reason = "Explicit result hidden") {
        if (!container || container.classList.contains("ocal-section-shielded")) return;
        ensureShieldStyles();
        container.classList.add("ocal-section-shielded");

        const domain = extractSectionDomain(container);
        const isDark = isDarkContext();

        const overlay = document.createElement("div");
        overlay.className = "ocal-section-shield-overlay" + (isDark ? " ocal-dark-surface" : "");
        overlay.innerHTML = `
            <div class="ocal-shield-left">
                <span class="ocal-shield-icon-badge" aria-hidden="true">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                    </svg>
                </span>
                <span class="ocal-shield-title">${reason}</span>
                ${domain ? `<span class="ocal-shield-domain-pill">${domain}</span>` : ""}
            </div>
            <div class="ocal-shield-actions">
                <button type="button" class="ocal-peek-btn" title="Peek content">Peek</button>
                <button type="button" class="ocal-remove-btn" title="Remove this result">✕</button>
            </div>
        `;

        const peekBtn = overlay.querySelector(".ocal-peek-btn");
        if (peekBtn) {
            peekBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                const isUnblurred = container.classList.toggle("ocal-unblurred");
                peekBtn.textContent = isUnblurred ? "Hide" : "Peek";
            });
        }

        const removeBtn = overlay.querySelector(".ocal-remove-btn");
        if (removeBtn) {
            removeBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                container.remove();
            });
        }

        if (container.firstChild) {
            container.insertBefore(overlay, container.firstChild);
        } else {
            container.appendChild(overlay);
        }
    }
    // Find the enclosing section card for a node
    function findEnclosingSection(node) {
        if (!node || !node.closest) return null;
        return node.closest([
            'div.g', 'div.hlcw0c', 'div.tF2Cxc', 'div.g-blk', 'div.isv-r', 'div[data-ri]', 'g-card', 'video-voyager',
            'li.b_algo', '.b_ans', 'article.result', '.result', 'div.algo',
            'ytd-rich-item-renderer', 'ytd-video-renderer', 'ytd-compact-video-renderer', 'ytd-grid-video-renderer', 'ytd-reel-item-renderer', 'ytm-video-with-context-renderer',
            'article[data-testid="tweet"]', 'shreddit-post', 'div[data-testid="post-container"]',
            'div[data-target="directory-game-card"]', 'article[data-a-target*="card"]'
        ].join(','));
    }

    // Scan and shield search result sections and streaming video sections
    function scanAndShieldSections(root = document) {
        if (!contentProtectionActive) return;

        const isSearchPage = /google\.|bing\.com|duckduckgo\.com|search\.yahoo\.com|ecosia\.org|qwant\.com|startpage\.com|brave\.com/i.test(window.location.hostname);

        const sectionSelectors = [
            'div.g', 'div.hlcw0c', 'div.tF2Cxc', 'div.g-blk', 'div.isv-r', 'div[data-ri]', 'g-card', 'video-voyager',
            'li.b_algo', '.b_ans', 'article.result', '.result', 'div.algo',
            'ytd-rich-item-renderer', 'ytd-video-renderer', 'ytd-compact-video-renderer', 'ytd-grid-video-renderer', 'ytd-reel-item-renderer', 'ytm-video-with-context-renderer',
            'article[data-testid="tweet"]', 'shreddit-post', 'div[data-testid="post-container"]',
            'div[data-target="directory-game-card"]', 'article[data-a-target*="card"]'
        ];

        const containers = root.querySelectorAll ? root.querySelectorAll(sectionSelectors.join(',')) : [];
        containers.forEach(container => {
            if (!container || container.classList.contains('ocal-section-shielded')) return;

            let isExplicit = false;

            // 1. Check destination domain
            const domain = extractSectionDomain(container);
            if (domain && isAdultHost(domain)) {
                isExplicit = true;
            }

            // 2. Check all links inside container
            if (!isExplicit) {
                const links = container.querySelectorAll('a[href]');
                for (const a of links) {
                    if (isAdultLink(a.href) || (a.dataset && a.dataset.href && isAdultLink(a.dataset.href))) {
                        isExplicit = true;
                        break;
                    }
                }
            }

            // 3. In non-search-engine contexts (e.g. Reddit feeds, Twitch directories):
            // Check for explicit platform-native NSFW indicators
            if (!isSearchPage && !isExplicit) {
                if (container.matches && (container.matches('shreddit-post, div[data-testid="post-container"]') || container.querySelector('[data-testid="post-container"]'))) {
                    const isNsfw = container.hasAttribute('nsfw') || !!container.querySelector('[aria-label*="NSFW" i], .nsfw-badge, [data-testid="nsfw-badge"]');
                    const sub = (container.getAttribute('subreddit-prefixed-name') || '').toLowerCase();
                    if (isNsfw || /r\/(porn|xxx|nsfw|hentai|gonewild|rule34)\b/i.test(sub)) {
                        isExplicit = true;
                    }
                }
            }

            // On search engines:
            // If the search result links to a legitimate site (e.g., BBC, Wikipedia, NYTimes),
            // it MUST NEVER be hidden simply because its title or snippet mentions an adult site or term!
            // isExplicit remains false for all legitimate sites.

            if (isExplicit) {
                shieldSection(container, 'Explicit result hidden');
            }
        });
    }

    // Scan images and thumbnails for explicit URLs, alt texts, and computer-vision skin exposure
    function scanAndShieldImages(root = document) {
        if (!contentProtectionActive || !explicitImagesBlockActive) return;
        const isSearchPage = /google\.|bing\.com|duckduckgo\.com|search\.yahoo\.com|ecosia\.org|qwant\.com|startpage\.com|brave\.com/i.test(window.location.hostname);
        const mediaElements = root.querySelectorAll ? root.querySelectorAll('img, video, ytd-thumbnail, [style*="background-image"]') : [];
        let checkedCount = 0;

        mediaElements.forEach(el => {
            if (scannedImages.has(el)) return;
            scannedImages.add(el);
            checkedCount++;
            if (checkedCount > 40) return; // Batch limit per cycle for 60fps performance

            const src = (el.src || el.getAttribute('data-src') || el.currentSrc || '').toLowerCase();
            const alt = (el.alt || el.getAttribute('title') || el.getAttribute('aria-label') || el.className || '').toLowerCase();
            const bg = el.style ? (el.style.backgroundImage || '').toLowerCase() : '';

            // In search results, alt text usually contains the news article headline / query terms. Don't flag based on alt in search results.
            let isFlagged = EXPLICIT_MEDIA_REGEX.test(src) || EXPLICIT_MEDIA_REGEX.test(bg) || (!isSearchPage && EXPLICIT_MEDIA_REGEX.test(alt));

            // Computer-vision skin recognition heuristic
            if (!isFlagged && el.tagName === 'IMG' && el.complete && el.naturalWidth >= 48) {
                isFlagged = analyzeImageSkinExposure(el);
            }

            if (isFlagged) {
                const parentSection = findEnclosingSection(el);
                if (parentSection) {
                    const parentDomain = extractSectionDomain(parentSection);
                    if (parentDomain && !isAdultHost(parentDomain)) {
                        // Legitimate site parent (e.g. BBC, Wikipedia) - never shield the whole news card!
                        ensureShieldStyles();
                        el.classList.add('ocal-shielded-media');
                        el.setAttribute('title', 'Explicit image shielded by Ocal Search Security');
                    } else {
                        shieldSection(parentSection, 'Explicit media hidden');
                    }
                } else {
                    ensureShieldStyles();
                    el.classList.add('ocal-shielded-media');
                    el.setAttribute('title', 'Explicit image shielded by Ocal Search Security');
                }
            } else if (el.tagName === 'IMG' && !el.complete) {
                el.addEventListener('load', () => {
                    if (analyzeImageSkinExposure(el)) {
                        const parent = findEnclosingSection(el);
                        if (parent) {
                            const parentDomain = extractSectionDomain(parent);
                            if (parentDomain && !isAdultHost(parentDomain)) {
                                ensureShieldStyles();
                                el.classList.add('ocal-shielded-media');
                            } else {
                                shieldSection(parent, 'Explicit media hidden');
                            }
                        } else {
                            ensureShieldStyles();
                            el.classList.add('ocal-shielded-media');
                        }
                    }
                }, { once: true });
            }
        });
    }

    function initContentProtection() {
        if (typeof window === 'undefined' || !window.location) return;
        const href = window.location.href || '';
        if (href.startsWith('ocal://') || href.startsWith('file://')) return;

        let ipc = null;
        try {
            if (typeof require !== 'undefined') {
                ipc = require('electron').ipcRenderer;
            }
        } catch (_) {}

        // Immediate full-page adult site shield check (bypassed in private window or when protection is disabled)
        if (!isPrivateContext && contentProtectionActive && isAdultLink(href)) {
            try { window.stop(); } catch (_) {}
            if (document.documentElement) {
                document.documentElement.style.display = 'none';
            }
            if (ipc && ipc.send) {
                ipc.send('navigate-to', 'ocal://mindful-shield?url=' + encodeURIComponent(href));
            } else {
                window.location.replace('ocal://mindful-shield?url=' + encodeURIComponent(href));
            }
            return;
        }

        // Global capture-phase click listener: intercept clicks to adult sites instantly
        document.addEventListener('click', (e) => {
            if (!contentProtectionActive) return;
            const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
            if (!a || !a.href) return;
            const targetLink = a.href;
            if (isAdultLink(targetLink)) {
                e.preventDefault();
                e.stopPropagation();
                if (ipc && ipc.send) {
                    ipc.send('navigate-to', 'ocal://mindful-shield?url=' + encodeURIComponent(targetLink));
                } else {
                    window.location.href = 'ocal://mindful-shield?url=' + encodeURIComponent(targetLink);
                }
            }
        }, true);

        if (ipc && ipc.invoke) {
            ipc.invoke('get-settings').then(s => {
                if (s) {
                    contentProtectionActive = !isPrivateContext && (s.contentProtectionEnabled === true);
                    explicitImagesBlockActive = !isPrivateContext && (s.explicitImagesBlockEnabled === true);
                }
                if (contentProtectionActive) {
                    scanAndShieldSections();
                    if (explicitImagesBlockActive) {
                        scanAndShieldImages();
                    }
                }
            }).catch(() => {});

            ipc.on('settings-changed', (e, s) => {
                if (s) {
                    contentProtectionActive = !isPrivateContext && (s.contentProtectionEnabled === true);
                    explicitImagesBlockActive = !isPrivateContext && (s.explicitImagesBlockEnabled === true);
                }
                if (contentProtectionActive) {
                    scanAndShieldSections();
                    if (explicitImagesBlockActive) {
                        scanAndShieldImages();
                    }
                } else {
                    document.querySelectorAll('.ocal-section-shielded').forEach(el => {
                        el.classList.remove('ocal-section-shielded', 'ocal-unblurred');
                        const o = el.querySelector('.ocal-section-shield-overlay');
                        if (o) o.remove();
                    });
                    document.querySelectorAll('.ocal-shielded-media').forEach(el => {
                        el.classList.remove('ocal-shielded-media');
                    });
                }
            });
        }

        // Run immediate pass
        scanAndShieldSections();
        scanAndShieldImages();

        // MutationObserver for dynamically loaded feed items, infinite scroll, and search results
        let debounceTimer = null;
        const observer = new MutationObserver(() => {
            if (!contentProtectionActive) return;
            if (debounceTimer) return;
            debounceTimer = setTimeout(() => {
                debounceTimer = null;
                scanAndShieldSections();
                if (explicitImagesBlockActive) {
                    scanAndShieldImages();
                }
            }, 60);
        });

        observer.observe(document.body || document.documentElement, {
            childList: true,
            subtree: true
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initContentProtection);
    } else {
        initContentProtection();
    }
})();

// ── Partner / Studio Site Welcome Celebration ─────────────────────────────────
(function initPartnerSiteWelcome() {
    try {
        if (window.top !== window) return;
        const host = (location.hostname || '').toLowerCase().replace(/^www\./, '');
        const SITE_MAP = {
            'gamingnetworkstudio.com': { key: 'gamingnetworkstudio', name: 'Gaming Network Studio' },
            'unboundmusic.xyz': { key: 'unboundmusic', name: 'Unbound Music' },
            'zero-shift.vercel.app': { key: 'zeroshift', name: 'Zero Shift' },
            'ocalsoftware.com': { key: 'ocalsoftware', name: 'Ocal Software' }
        };
        const site = SITE_MAP[host];
        if (!site) return;

        try {
            if (localStorage.getItem('ocal_welcome_dismissed_' + site.key) === '1') return;
        } catch (_) {}

        const { ipcRenderer } = require('electron');
        if (!ipcRenderer || !ipcRenderer.invoke) return;

        const runCelebration = async () => {
            if (document.getElementById('ocal-site-welcome-host')) return;
            let cfg = { show: true, themeMode: 'dark', accentColor: '#09f0a0' };
            try {
                const res = await ipcRenderer.invoke('should-show-site-welcome', site.key);
                if (res && typeof res === 'object') cfg = res;
            } catch (_) {}
            if (!cfg.show) return;

            const isDark = cfg.themeMode !== 'light';
            const accent = /^#[0-9a-f]{6}$/i.test(cfg.accentColor || '') ? cfg.accentColor : (isDark ? '#09f0a0' : '#058f60');
            const hexToRgb = (hex) => {
                const n = parseInt(hex.slice(1), 16);
                return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
            };
            const [r, g, b] = hexToRgb(accent);
            const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
            const accentText = luminance > 0.62 ? '#111111' : '#FFFFFF';

            // 1. Clean Canvas Confetti Burst
            const canvas = document.createElement('canvas');
            canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483646;';
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = window.innerWidth * dpr;
            canvas.height = window.innerHeight * dpr;
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.scale(dpr, dpr);
                const colors = [accent, '#F59E0B', isDark ? '#F4F4F5' : '#111827', '#3B82F6', '#10B981'];
                const particles = Array.from({ length: 36 }, (_, i) => {
                    const angle = -Math.PI * 0.65 - Math.random() * Math.PI * 0.25;
                    const speed = 6.5 + Math.random() * 6;
                    return {
                        x: window.innerWidth - 36 - Math.random() * 120,
                        y: window.innerHeight - 28,
                        vx: Math.cos(angle) * speed,
                        vy: Math.sin(angle) * speed - 2.5,
                        w: 5 + Math.random() * 3.5,
                        h: 2.5 + Math.random() * 2,
                        rot: Math.random() * Math.PI * 2,
                        vrot: (Math.random() - 0.5) * 0.18,
                        color: colors[i % colors.length],
                        alpha: 1
                    };
                });
                const start = performance.now();
                const tick = (now) => {
                    const elapsed = now - start;
                    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
                    let alive = false;
                    for (const p of particles) {
                        p.vy += 0.24;
                        p.vx *= 0.99;
                        p.x += p.vx;
                        p.y += p.vy;
                        p.rot += p.vrot;
                        if (elapsed > 1200) p.alpha = Math.max(0, 1 - (elapsed - 1200) / 800);
                        if (p.alpha > 0.01 && p.y < window.innerHeight + 30) {
                            alive = true;
                            ctx.save();
                            ctx.globalAlpha = p.alpha;
                            ctx.translate(p.x, p.y);
                            ctx.rotate(p.rot);
                            ctx.fillStyle = p.color;
                            ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
                            ctx.restore();
                        }
                    }
                    if (alive && elapsed < 2100) {
                        requestAnimationFrame(tick);
                    } else {
                        canvas.remove();
                    }
                };
                (document.body || document.documentElement).appendChild(canvas);
                requestAnimationFrame(tick);
            }

            // 2. Clean Minimal Bottom-Right Welcome Card (Shadow DOM isolated)
            const hostEl = document.createElement('div');
            hostEl.id = 'ocal-site-welcome-host';
            hostEl.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483647;pointer-events:auto;';
            const shadow = hostEl.attachShadow({ mode: 'closed' });
            shadow.innerHTML = `
                <style>
                    * { box-sizing: border-box; margin: 0; padding: 0; }
                    .card {
                        width: 312px;
                        max-width: calc(100vw - 32px);
                        padding: 14px 16px;
                        border-radius: 16px;
                        background: ${isDark ? '#222226' : '#FFFFFF'};
                        border: 1px solid ${isDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(0, 0, 0, 0.08)'};
                        color: ${isDark ? '#F4F4F5' : '#111111'};
                        font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
                        box-shadow: none;
                        display: flex;
                        flex-direction: column;
                        gap: 10px;
                        opacity: 0;
                        transform: translateY(10px);
                        transition: opacity 0.2s ease, transform 0.2s ease;
                    }
                    .card.visible { opacity: 1; transform: translateY(0); }
                    .top {
                        display: flex;
                        align-items: flex-start;
                        justify-content: space-between;
                        gap: 12px;
                    }
                    .title {
                        font-size: 14px;
                        font-weight: 700;
                        letter-spacing: -0.2px;
                        line-height: 1.35;
                        color: ${isDark ? '#F4F4F5' : '#111111'};
                    }
                    .sub {
                        font-size: 12.5px;
                        color: ${isDark ? '#A1A1AA' : '#6B7280'};
                        margin-top: 2px;
                    }
                    .close-btn {
                        width: 24px;
                        height: 24px;
                        border-radius: 7px;
                        border: none;
                        background: transparent;
                        color: ${isDark ? '#71717A' : '#9CA3AF'};
                        font-size: 13px;
                        cursor: pointer;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        flex-shrink: 0;
                    }
                    .close-btn:hover {
                        background: ${isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'};
                        color: ${isDark ? '#F4F4F5' : '#111111'};
                    }
                    .bottom {
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                    }
                    .site-name {
                        font-size: 11.5px;
                        font-weight: 600;
                        color: ${accent};
                    }
                    .btn-dismiss {
                        padding: 5px 10px;
                        border-radius: 8px;
                        border: 1px solid ${isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.08)'};
                        background: ${isDark ? '#18181B' : '#F4F5F7'};
                        color: ${isDark ? '#A1A1AA' : '#4B5563'};
                        font-family: inherit;
                        font-size: 11.5px;
                        font-weight: 600;
                        cursor: pointer;
                    }
                    .btn-dismiss:hover {
                        color: ${isDark ? '#F4F4F5' : '#111111'};
                        border-color: ${isDark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.16)'};
                    }
                </style>
                <div class="card" id="welcomeCard">
                    <div class="top">
                        <div>
                            <div class="title">Welcome to our site</div>
                            <div class="sub">Thanks for visiting ${site.name}.</div>
                        </div>
                        <button class="close-btn" id="closeBtn" type="button" aria-label="Close">✕</button>
                    </div>
                    <div class="bottom">
                        <span class="site-name">${site.name}</span>
                        <button class="btn-dismiss" id="dontShowBtn" type="button">Don't show again</button>
                    </div>
                </div>
            `;

            (document.body || document.documentElement).appendChild(hostEl);
            const card = shadow.getElementById('welcomeCard');
            requestAnimationFrame(() => card.classList.add('visible'));

            let timer = null;
            const closeCard = () => {
                clearTimeout(timer);
                card.classList.remove('visible');
                setTimeout(() => hostEl.remove(), 220);
            };

            shadow.getElementById('closeBtn').onclick = closeCard;
            shadow.getElementById('dontShowBtn').onclick = () => {
                try { localStorage.setItem('ocal_welcome_dismissed_' + site.key, '1'); } catch (_) {}
                try { ipcRenderer.send('dismiss-site-welcome', site.key); } catch (_) {}
                closeCard();
            };

            timer = setTimeout(closeCard, 9000);
            card.addEventListener('mouseenter', () => clearTimeout(timer));
            card.addEventListener('mouseleave', () => { timer = setTimeout(closeCard, 4500); });
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', runCelebration, { once: true });
        } else {
            runCelebration();
        }
    } catch (_) {}
})();



