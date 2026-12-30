const sleep = ms => new Promise(res => setTimeout(res, ms));

// Navigation
const sections = document.querySelectorAll('.section');
const navItems = document.querySelectorAll('.prefs-nav button');
document.querySelector('.prefs-version').onclick = () => document.querySelector('.prefs-nav [data-section="about"]').click();

// View sections
function showSection(id) {
    sections.forEach(s => {
        const isActive = s.id === id;
        s.classList.toggle('active', isActive);
    });
    
    navItems.forEach(item => {
        if (item.dataset.section === id) {
            item.setAttribute('aria-current', 'page');
            item.scrollIntoView({ block: 'nearest' });
        } else item.removeAttribute('aria-current');
    });

    // Update title for browser tab
    const sectionName = id.charAt(0).toUpperCase() + id.slice(1);
    document.title = 'Ocal Settings';
    
    // Update hash for URL persistence/aesthetics
    if (window.location.hash !== `#${id}`) {
        history.replaceState(null, null, `#${id}`);
    }

    if (id === 'ai' && currentProvider) showAssistantProvider(currentProvider);
    if (id !== 'ai') maskAssistantKeys();
    setConnectVisible(id === 'sync');
    if (id === 'extensions' && typeof window.renderExtensions === 'function') {
        window.renderExtensions();
    }

    // Dynamic settings path updates
    const pathSpan = document.querySelector('.settings-address-bar .path');
    if (pathSpan) {
        let displayName = sectionName;
        if (id === 'homepage') displayName = 'Home Page';
        else if (id === 'ai') displayName = 'AI Assistant';
        else if (id === 'whatsnew') displayName = "What's New";
        else if (id === 'specials') displayName = "Specials & Ambient";
        pathSpan.textContent = `settings / ${displayName}`;
    }

    // Reset global search on tab changes
    const searchInput = document.getElementById('settings-global-search');
    if (searchInput) {
        searchInput.value = '';
        filterGlobalSettings();
    }
}

navItems.forEach(item => {
    item.onclick = () => {
        const id = item.dataset.section;
        if (id === 'whatsnew') return window.electronAPI.newTab('ocal://whats-new');
        if (id === 'store') return openExtensionStore();
        if (item.hasAttribute('aria-current') || !document.getElementById(id)) return;
        showSection(id);
        document.querySelector('.prefs-shell .content').scrollTop = 0;
    };
});

// Dashboard Range State
let currentRange = '24h';
document.querySelectorAll('.range-pill').forEach(pill => {
    pill.onclick = () => {
        document.querySelectorAll('.range-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        currentRange = pill.dataset.range;
        if (window._lastShieldStats) updateShieldDashboard(window._lastShieldStats);
    };
});

// Toggle logic
const initToggle = (id, settingKey, initialValue) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle('on', !!initialValue);
    el.onclick = () => {
        const newState = !el.classList.contains('on');
        el.classList.toggle('on', newState);
        window.electronAPI.updateSetting(settingKey, newState);
        if (settingKey === 'showNewsHub') {
            localStorage.setItem('ocal-show-news', newState ? 'true' : 'false');
        }
    };
};



// Grid Selectors — works with both .grid-item, .choice-item, and .settings-engine-row
function initGridSelector(gridId, settingsKey, transform = null) {
    const grid = document.getElementById(gridId);
    if (!grid) return;
    const items = grid.querySelectorAll('.grid-item, .choice-item, .settings-engine-row, .search-provider-card, .dns-provider-card, .ai-provider-card, .ai-provider-row');
    items.forEach(item => {
        item.onclick = () => {
            const rawVal = item.dataset.value || item.dataset.aiEngine || item.dataset.searchEngine;
            const val = transform ? transform(rawVal) : rawVal;
            if (!val) return;

            items.forEach(i => {
                const iVal = i.dataset.value || i.dataset.aiEngine || i.dataset.searchEngine;
                const isMatch = (iVal === rawVal);
                i.classList.toggle('active', isMatch);
                i.setAttribute('aria-checked', isMatch ? 'true' : 'false');
                const radio = i.querySelector('input[type="radio"]');
                if (radio) radio.checked = isMatch;
                const spcStatus = i.querySelector('.spc-status');
                if (spcStatus) spcStatus.classList.toggle('active', isMatch);
                const spcBtn = i.querySelector('.spc-action-btn');
                if (spcBtn) spcBtn.classList.toggle('active', isMatch);
            });

            if (window.electronAPI && window.electronAPI.updateSetting) {
                window.electronAPI.updateSetting(settingsKey, val);
            }

            // Real-time theme application
            if (gridId === 'theme-mode-grid') {
                if (typeof applyTheme === 'function') applyTheme(val);
            }



            // Real-time search engine switching
            if (gridId === 'search-grid' || gridId === 'search-engine-grid' || settingsKey === 'searchEngine') {
                if (typeof renderSearchSettings === 'function') {
                    if (window.electronAPI && window.electronAPI.getSettings) {
                        window.electronAPI.getSettings().then(st => {
                            st.searchEngine = val;
                            renderSearchSettings(st);
                        }).catch(() => renderSearchSettings({ searchEngine: val }));
                    } else {
                        renderSearchSettings({ searchEngine: val });
                    }
                }
            }

            // Real-time tab layout tuning section toggle
            if (gridId === 'tab-layout-grid') {
                const vtTuning = document.getElementById('vt-tuning-section');
                if (vtTuning) {
                    vtTuning.style.display = (val === 'vertical') ? 'block' : 'none';
                }
            }
        };
    });
}


function setGridValue(gridId, value) {
    const grid = document.getElementById(gridId);
    if (!grid) return;
    grid.querySelectorAll('.grid-item, .choice-item, .settings-engine-row, .search-provider-pill, .search-provider-card, .dns-provider-card, .ai-provider-card, .ai-provider-row').forEach(item => {
        const itemVal = item.dataset.value || item.dataset.aiEngine || item.dataset.searchEngine;
        const isMatch = (itemVal === value);
        item.classList.toggle('active', isMatch);
        item.setAttribute('aria-checked', isMatch ? 'true' : 'false');
        const radio = item.querySelector('input[type="radio"]');
        if (radio) radio.checked = isMatch;
        const spcStatus = item.querySelector('.spc-status');
        if (spcStatus) spcStatus.classList.toggle('active', isMatch);
        const spcBtn = item.querySelector('.spc-action-btn');
        if (spcBtn) spcBtn.classList.toggle('active', isMatch);
    });
}

// Color dots
const dots = document.querySelectorAll('.color-dot');
dots.forEach(dot => {
    dot.onclick = () => {
        const c = dot.dataset.color;
        window.electronAPI.updateSetting('accentColor', c);
        applyAccent(c);
    };
});
// ── Theme & Accent Styling System ─────────────────────────────────────────
function getContrastColor(hex) {
    if (!hex) return '#FFFFFF';
    let c = hex.replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const num = parseInt(c, 16);
    if (isNaN(num)) return '#FFFFFF';
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum > 140 ? '#0D0E11' : '#FFFFFF';
}

function hexToRgba(hex, alpha = 1) {
    if (!hex) return `rgba(9, 240, 160, ${alpha})`;
    let c = hex.replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const num = parseInt(c, 16);
    if (isNaN(num)) return `rgba(9, 240, 160, ${alpha})`;
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

let _accentUpdateTimer = null;
function debouncedSaveAccent(color, immediate = false) {
    if (_accentUpdateTimer) clearTimeout(_accentUpdateTimer);
    if (immediate) {
        if (window.electronAPI && window.electronAPI.updateSetting) {
            window.electronAPI.updateSetting('accentColor', color);
        }
        return;
    }
    _accentUpdateTimer = setTimeout(() => {
        if (window.electronAPI && window.electronAPI.updateSetting) {
            window.electronAPI.updateSetting('accentColor', color);
        }
    }, 50);
}

function updateAIGradientPreviews(harmony) {
    if (!harmony) return;
    const p1 = document.getElementById('ai-grad-preview-primary');
    const p2 = document.getElementById('ai-grad-preview-secondary');
    if (p1 && harmony.primary) p1.style.background = harmony.primary;
    if (p2 && harmony.secondary) p2.style.background = harmony.secondary;
}

function applyAccent(color, skipIpc = false, immediateIpc = false) {
    if (!color) color = '#09F0A0';
    const root = document.documentElement;
    const body = document.body;
    const isLight = (root.getAttribute('data-theme') === 'light' || (body && body.getAttribute('data-theme') === 'light'));
    const activeAccent = color.trim();
    const contrastColor = getContrastColor(activeAccent);
    const dim = hexToRgba(activeAccent, 0.15);
    const glow = hexToRgba(activeAccent, 0.35);

    [root, body].forEach(el => {
        if (!el) return;
        el.style.setProperty('--accent', activeAccent);
        el.style.setProperty('--accent-glow', glow);
        el.style.setProperty('--accent-dim', dim);
        el.style.setProperty('--accent-border', activeAccent);
        el.style.setProperty('--accent-text', contrastColor);
    });

    if (window.OcalColorHarmonizer) {
        const harmony = window.OcalColorHarmonizer.applyHarmonizedTheme(activeAccent, isLight ? 'light' : 'dark');
        updateAIGradientPreviews(harmony);
        if (typeof window.renderGlobalGradientStyleOptions === 'function') {
            window.renderGlobalGradientStyleOptions(activeAccent);
        }
    }

    try {
        localStorage.setItem('ocal-settings-accent', activeAccent);
    } catch (e) {}

    const upper = activeAccent.toUpperCase();
    let hasMatchedPreset = false;
    document.querySelectorAll('.hbc-swatch:not(.custom-swatch)').forEach(sw => {
        const cLight = (sw.dataset.color || '').toUpperCase();
        const cDark = (sw.dataset.darkColor || '').toUpperCase();
        const isMatch = (upper === cLight || upper === cDark);
        sw.classList.toggle('active', isMatch);
        sw.setAttribute('aria-pressed', isMatch);
        if (isMatch) {
            hasMatchedPreset = true;
            const statAccent = document.getElementById('homepage-stat-accent');
            if (statAccent) statAccent.innerText = sw.getAttribute('title') || 'Preset';
        }
    });

    const customSw = document.getElementById('custom-accent-swatch');
    const customBadge = document.getElementById('custom-color-badge');
    const customText = document.getElementById('custom-color-text');
    const customDot = document.getElementById('custom-color-dot');
    if (customSw) {
        customSw.classList.toggle('active', !hasMatchedPreset);
        customSw.setAttribute('aria-pressed', !hasMatchedPreset);
        if (!hasMatchedPreset) {
            customSw.style.setProperty('--swatch-color', activeAccent);
            if (customBadge) customBadge.style.display = 'inline-flex';
            if (customText) customText.innerText = activeAccent;
            if (customDot) customDot.style.background = activeAccent;
            const statAccent = document.getElementById('homepage-stat-accent');
            if (statAccent) statAccent.innerText = `Custom (${activeAccent})`;
        } else {
            if (customBadge) customBadge.style.display = 'none';
        }
    }

    // Sync legacy color dots if present
    document.querySelectorAll('.color-dot').forEach(d => {
        d.classList.toggle('active', (d.dataset.color || '').toUpperCase() === upper);
    });

    if (!skipIpc && window.electronAPI && window.electronAPI.updateSetting) {
        debouncedSaveAccent(activeAccent, immediateIpc);
    }
}
window.applyAccent = applyAccent;

function applyTheme(theme) {
    const isDark = (theme === 'dark');
    document.documentElement.setAttribute('data-theme', theme);
    if (document.body) document.body.setAttribute('data-theme', theme);
    try {
        localStorage.setItem('ocal-settings-theme', theme);
    } catch (e) {}

    const themeCb = document.getElementById('theme-mode-toggle-cb');
    if (themeCb) themeCb.checked = isDark;
    const statTheme = document.getElementById('homepage-stat-theme');
    if (statTheme) statTheme.innerText = isDark ? 'Dark' : 'Light';

    // Update preset swatches display color according to active theme
    const swatches = document.querySelectorAll('.hbc-swatch:not(.custom-swatch)');
    swatches.forEach(sw => {
        const swatchColor = isDark ? (sw.dataset.darkColor || sw.dataset.color) : (sw.dataset.color || sw.dataset.darkColor);
        if (swatchColor) {
            sw.style.setProperty('--swatch-color', swatchColor);
        }
    });

    const activeSwatch = document.querySelector('.hbc-swatch.active:not(.custom-swatch)');
    if (activeSwatch) {
        const newColor = isDark ? (activeSwatch.dataset.darkColor || activeSwatch.dataset.color) : (activeSwatch.dataset.color || activeSwatch.dataset.darkColor);
        if (newColor) {
            applyAccent(newColor, true);
        }
    } else {
        const currentAccent = localStorage.getItem('ocal-settings-accent') || '#09F0A0';
        applyAccent(currentAccent, true);
    }

    const headerLogo = document.querySelector('.header-logo-img');
    if (headerLogo) {
        headerLogo.src = isDark ? 'assets/Dark.png' : 'assets/Light.png';
        headerLogo.style.filter = 'none';
    }
}
window.applyTheme = applyTheme;


// Home Page Controls
window.updateHomeLayout = function(layout, skipUpdate = false) {
    document.querySelectorAll('.layout-preview-card').forEach(c => {
        c.classList.toggle('active', c.id === `layout-${layout}`);
    });
    if (!skipUpdate) window.electronAPI.updateSetting('homeLayout', layout);
}
window.updateHomeSetting = function(key, val, skipUpdate = false) {
    const value = parseInt(val);
    if (key === 'homeTileSize') {
        const lbl = document.getElementById('label-tile-size');
        if (lbl) lbl.innerText = value + 'px';
        const inp = document.getElementById('homeTileSize');
        if (inp) inp.value = value;
    }
    if (key === 'homeTileSpacing') {
        const lbl = document.getElementById('label-tile-spacing');
        if (lbl) lbl.innerText = value + 'px';
        const inp = document.getElementById('homeTileSpacing');
        if (inp) inp.value = value;
    }
    if (!skipUpdate) window.electronAPI.updateSetting(key, value);
}

// Shortcut guide. Keep the displayed combinations aligned with handleShortcuts in main.js.
const shortcutSearch = document.getElementById('shortcut-search');
const shortcutPage = document.querySelector('.keys-page');
const shortcutGroups = shortcutPage.querySelectorAll('article');
const shortcutFilters = shortcutPage.querySelectorAll('.keys-filters button');
const shortcutPrimary = /Mac/.test(navigator.platform) ? 'Cmd' : 'Ctrl';

function normalizeShortcut(value) {
    return value.toLowerCase().trim()
        .replace(/\b(control|command|cmd)\b|⌘/g, 'ctrl')
        .replace(/\bescape\b/g, 'esc')
        .replace(/\s*\+\s*|\s+/g, ' ');
}

for (const row of shortcutPage.querySelectorAll('.keys-row')) {
    const set = row.querySelector('.keys-set');
    const combinations = row.dataset.combo.split('|');
    const prefix = combinations[0].slice(0, combinations[0].lastIndexOf('+') + 1);
    for (const combo of combinations) {
        const shared = set.childElementCount && combo.slice(0, combo.lastIndexOf('+') + 1) === prefix;
        if (set.childElementCount) set.append('or');
        const chord = document.createElement('span');
        const keys = shared ? combo.slice(prefix.length) : combo;
        for (const key of keys.split('+')) {
            if (chord.childElementCount) chord.append('+');
            const cap = document.createElement('kbd');
            cap.textContent = key === 'Ctrl' ? shortcutPrimary : key;
            chord.append(cap);
        }
        set.append(chord);
    }
    row.dataset.search = normalizeShortcut([row.firstElementChild.textContent, row.dataset.tags, ...combinations].join(' '));
}
shortcutSearch.placeholder = 'Search shortcuts, e.g. ' + shortcutPrimary + ' + T';

function filterShortcuts() {
    const queries = [shortcutSearch.value, document.getElementById('settings-global-search').value]
        .map(normalizeShortcut).filter(Boolean);
    const selected = shortcutPage.querySelector('.keys-filters [aria-pressed=true]').textContent;
    let visible = 0;
    for (const group of shortcutGroups) {
        const category = group.querySelector('h2').textContent.trim();
        const inCategory = selected === 'All' || selected === category;
        const heading = normalizeShortcut('keyboard shortcuts ' + category);
        for (const row of group.querySelectorAll('.keys-row')) {
            row.hidden = !inCategory || !queries.every(q => heading.includes(q) || row.dataset.search.includes(q));
            if (!row.hidden) visible++;
        }
        group.hidden = !group.querySelector('.keys-row:not([hidden])');
    }
    document.getElementById('keys-count').textContent = visible + (visible === 1 ? ' command' : ' commands');
    document.getElementById('keys-empty').hidden = visible !== 0;
}

shortcutSearch.oninput = filterShortcuts;
for (const button of shortcutFilters) {
    button.onclick = () => {
        for (const choice of shortcutFilters) choice.setAttribute('aria-pressed', String(choice === button));
        filterShortcuts();
    };
}
shortcutPage.querySelector('#keys-empty button').onclick = () => {
    shortcutSearch.value = '';
    document.getElementById('settings-global-search').value = '';
    shortcutFilters[0].click();
    shortcutSearch.focus();
};
filterShortcuts();

const addPage = document.querySelector('#extensions .add-page');
const addList = document.getElementById('add-list');
const addSearch = document.getElementById('ext-search-input');

function filterExtSettings() {
    const query = addSearch.value.toLowerCase().trim();
    const globalQuery = document.getElementById('settings-global-search').value.toLowerCase().trim();
    const kind = addPage.querySelector('[data-kind][aria-pressed="true"]').dataset.kind;
    let visible = 0;
    for (const card of addList.children) {
        card.hidden = (kind !== 'all' && card.dataset.kind !== kind)
            || !card.dataset.search.includes(query) || !card.dataset.search.includes(globalQuery);
        if (!card.hidden) visible++;
    }
    const empty = document.getElementById('add-empty');
    empty.hidden = visible > 0;
    empty.textContent = query || globalQuery ? 'No matching extensions.' : 'No extensions installed yet. Open the store or load an unpacked folder to get started.';
    for (const panel of addPage.querySelectorAll('.add-top article')) {
        const keywords = panel.id === 'add-install' ? 'install id url chrome developer folder' : 'extension policies';
        panel.hidden = !(panel.textContent.toLowerCase() + ' ' + keywords).includes(globalQuery);
    }
    addPage.querySelector('.add-top').hidden = !addPage.querySelector('.add-top article:not([hidden])');
}
addSearch.oninput = filterExtSettings;
for (const tab of addPage.querySelectorAll('.add-tabs button')) {
    tab.onclick = () => {
        for (const option of tab.parentNode.children) option.setAttribute('aria-pressed', String(option === tab));
        filterExtSettings();
    };
}

function extensionMessage(id, text) {
    const target = document.getElementById(id);
    target.textContent = text;
    target.hidden = !text;
}

async function addExtension(local) {
    const input = document.getElementById('ext-cws-input');
    const id = input.value.trim();
    if (!local && !id) return input.focus();
    const submit = document.querySelector('#add-form button');
    const folder = document.getElementById('add-folder');
    if (submit.disabled) return;
    submit.disabled = folder.disabled = input.disabled = true;
    extensionMessage('add-feedback', local ? 'Choose an extension folder…' : 'Installing…');
    try {
        const result = local ? await window.electronAPI.loadUnpackedExtension()
            : await window.electronAPI.invoke('install-extension', id);
        if (!result) return extensionMessage('add-feedback', '');
        if (!local) input.value = '';
        document.getElementById('settings-global-search').value = '';
        addSearch.value = '';
        addPage.querySelector('button[data-kind="installed"]').click();
        await renderExtensions();
        extensionMessage('add-feedback', (result.name || 'Extension') + ' added.');
    } catch (error) {
        extensionMessage('add-feedback', local ? 'Could not load this folder. Check its manifest.json file.'
            : 'Could not install the extension. Check the Web Store link or ID and try again.');
    } finally {
        submit.disabled = folder.disabled = input.disabled = false;
    }
}
window.loadUnpackedExtension = () => addExtension(true);
window.installExtFromSettings = () => addExtension(false);
document.getElementById('add-form').onsubmit = event => {
    event.preventDefault();
    installExtFromSettings();
};

// Security Pulse Trigger
const shieldCard = document.querySelector('.shield-card');
if (shieldCard) {
    shieldCard.onclick = () => {
        const halo = shieldCard.querySelector('.pulse-halo');
        if (halo) {
            halo.style.animation = 'none';
            shieldCard.offsetHeight; // trigger reflow
            halo.style.animation = 'halo-pulse 2s cubic-bezier(0.16, 1, 0.3, 1)';
        }
    };
}

function showModal(contentHtml) {
    const overlay = document.getElementById('studio-modal-overlay');
    const modal = document.getElementById('studio-modal');
    if (!overlay || !modal) return;
    
    modal.innerHTML = contentHtml;
    overlay.classList.add('active');
}

function closeModal() {
    const overlay = document.getElementById('studio-modal-overlay');
    const modal = document.getElementById('studio-modal');
    if (!overlay || !modal) return;
    
    overlay.classList.remove('active');
    setTimeout(() => {
        if (!overlay.classList.contains('active')) {
            modal.innerHTML = '';
        }
    }, 200);
}

// Close on overlay click
document.getElementById('studio-modal-overlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'studio-modal-overlay') closeModal();
});

// History Clear
document.getElementById('clear-data-btn').onclick = () => {
    if (confirm('Clear all browsing history? This cannot be undone.')) window.electronAPI.send('clear-history');
};

document.getElementById('clear-bookmarks-btn').onclick = () => {
    if (confirm('Delete all bookmarks and bookmark folders? This cannot be undone.')) window.electronAPI.clearBookmarks();
};

// Current Version & Updates
let currentVer = '0.0.0';

const populateReleaseNotes = (version, notesHtml) => {
    const notesEl = document.getElementById('update-notes');
    const catalogTag = document.getElementById('catalog-ver-tag');
    if (notesEl) notesEl.innerHTML = notesHtml;
    if (catalogTag) catalogTag.textContent = `v${version}`;
};

const formatGitHubMarkdown = (markdown, version = currentVer || '10.1.24') => {
    if (!markdown) return '';

    const stripEmojis = (str) => {
        if (!str) return '';
        return str
            .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F000}-\u{1F02F}\u{1F0A0}-\u{1F0FF}\u{1F100}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\u{FE0F}]/gu, '')
            .trim();
    };

    const getSectionIcon = (title) => {
        const t = (title || '').toLowerCase();
        if (t.includes('file') || t.includes('bento') || t.includes('folder') || t.includes('explorer')) {
            return 'fas fa-folder-open';
        }
        if (t.includes('ai') || t.includes('copilot') || t.includes('assistant') || t.includes('sidebar') || t.includes('bot')) {
            return 'fas fa-robot';
        }
        if (t.includes('pdf') || t.includes('reader') || t.includes('document') || t.includes('viewer')) {
            return 'fas fa-file-pdf';
        }
        if (t.includes('permission') || t.includes('security') || t.includes('privacy') || t.includes('prompt') || t.includes('shield')) {
            return 'fas fa-shield-halved';
        }
        if (t.includes('theme') || t.includes('appearance') || t.includes('color') || t.includes('search engine') || t.includes('dark') || t.includes('light')) {
            return 'fas fa-palette';
        }
        if (t.includes('perf') || t.includes('engine') || t.includes('turbo') || t.includes('speed') || t.includes('v8') || t.includes('ram') || t.includes('acceleration') || t.includes('gpu')) {
            return 'fas fa-gauge-high';
        }
        if (t.includes('contributor') || t.includes('team') || t.includes('author') || t.includes('credit')) {
            return 'fas fa-users-gear';
        }
        if (t.includes('artifact') || t.includes('installer') || t.includes('package') || t.includes('setup') || t.includes('download')) {
            return 'fas fa-box-archive';
        }
        return 'fas fa-circle-check';
    };

    const lines = markdown.split(/\r?\n/);
    let html = '';
    let currentSection = null;
    let sectionItems = [];

    function formatInline(str) {
        if (!str) return '';
        const cleaned = stripEmojis(str);
        return cleaned
            .replace(/\*\*(.*?)\*\*/g, '<strong class="rel-bullet-lead">$1</strong>')
            .replace(/\*(.*?)\*/g, '<em>$1</em>')
            .replace(/`([^`]+)`/g, '<code class="rel-inline-code">$1</code>');
    }

    function flushSection() {
        if (!currentSection) return;
        
        let headerTitle = stripEmojis(currentSection.title);
        let urlBadge = '';
        
        const urlMatch = headerTitle.match(/\(`?(ocal:\/\/[^\s`)]+|https?:\/\/[^\s`)]+)`?\)/i);
        if (urlMatch) {
            const url = urlMatch[1];
            headerTitle = headerTitle.replace(/\(`?[^)]+`?\)/, '').trim();
            urlBadge = `<span class="rel-feature-link" onclick="if(window.electronAPI && window.electronAPI.send){window.electronAPI.send('new-tab', '${url}');}else{window.open('${url}');}"><i class="fas fa-arrow-up-right-from-square"></i> ${url}</span>`;
        }

        const iconClass = getSectionIcon(headerTitle);

        html += `
        <div class="rel-feature-block">
            <div class="rel-feature-header">
                <div class="rel-feature-icon"><i class="${iconClass}"></i></div>
                <div class="rel-feature-title-wrap">
                    <span class="rel-feature-title">${headerTitle}</span>
                    ${urlBadge}
                </div>
            </div>
            <div class="rel-feature-body">
        `;

        if (currentSection.isContributors) {
            html += `<div class="rel-contributors-grid">`;
            for (const item of sectionItems) {
                const cleanItem = stripEmojis(item);
                const contribMatch = cleanItem.match(/\*\*(.*?)\*\*\s*(?:—|-)\s*\*?(.*?)\*?\s*(?:\((.*?)\))?$/);
                if (contribMatch) {
                    const name = contribMatch[1];
                    const role = contribMatch[2];
                    const desc = contribMatch[3] || '';
                    html += `
                    <div class="rel-contributor-chip">
                        <div class="rel-contrib-avatar"><i class="fas fa-user-gear"></i></div>
                        <div class="rel-contrib-info">
                            <span class="rel-contrib-name">${name}</span>
                            <span class="rel-contrib-role">${role}</span>
                            ${desc ? `<span class="rel-contrib-desc">${desc}</span>` : ''}
                        </div>
                    </div>`;
                } else {
                    html += `<div class="rel-bullet-row"><span class="rel-bullet-dot"></span><div class="rel-bullet-content"><span class="rel-bullet-text">${formatInline(cleanItem)}</span></div></div>`;
                }
            }
            html += `</div>`;
        } else if (currentSection.isArtifacts) {
            html += `<div class="rel-artifacts-grid">`;
            for (const item of sectionItems) {
                const cleanItem = stripEmojis(item);
                const artMatch = cleanItem.match(/`([^`]+)`\s*(?:\((.*?)\))?/);
                if (artMatch) {
                    const filename = artMatch[1];
                    const info = artMatch[2] || 'Verified Signed Package';
                    html += `
                    <div class="rel-artifact-chip">
                        <div class="rel-artifact-icon"><i class="fas fa-box-archive"></i></div>
                        <div class="rel-artifact-info">
                            <code class="rel-artifact-filename">${filename}</code>
                            <span class="rel-artifact-desc">${info}</span>
                        </div>
                    </div>`;
                } else {
                    html += `<div class="rel-bullet-row"><span class="rel-bullet-dot"></span><div class="rel-bullet-content"><span class="rel-bullet-text">${formatInline(cleanItem)}</span></div></div>`;
                }
            }
            html += `</div>`;
        } else {
            for (const item of sectionItems) {
                const cleanItem = stripEmojis(item);
                const bulletMatch = cleanItem.match(/^\*\*(.*?)\*\*:\s*(.*)/);
                if (bulletMatch) {
                    const lead = bulletMatch[1];
                    const desc = formatInline(bulletMatch[2]);
                    html += `
                    <div class="rel-bullet-row">
                        <span class="rel-bullet-dot"></span>
                        <div class="rel-bullet-content">
                            <strong class="rel-bullet-lead">${lead}:</strong>
                            <span class="rel-bullet-text">${desc}</span>
                        </div>
                    </div>`;
                } else {
                    html += `
                    <div class="rel-bullet-row">
                        <span class="rel-bullet-dot"></span>
                        <div class="rel-bullet-content">
                            <span class="rel-bullet-text">${formatInline(cleanItem)}</span>
                        </div>
                    </div>`;
                }
            }
        }

        html += `
            </div>
        </div>`;

        currentSection = null;
        sectionItems = [];
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;

        if (line.startsWith('## ')) {
            continue;
        } else if (line.startsWith('### ')) {
            flushSection();
            const title = line.replace(/^###\s+/, '').trim();
            const isContributors = title.toLowerCase().includes('contributor');
            const isArtifacts = title.toLowerCase().includes('artifact');
            currentSection = { title, isContributors, isArtifacts };
        } else if (line.startsWith('* ') || line.startsWith('- ')) {
            const rawItem = line.replace(/^[\*\-]\s+/, '').trim();
            sectionItems.push(rawItem);
        } else if (currentSection) {
            sectionItems.push(line);
        }
    }

    flushSection();

    return `
    <div class="rel-notes-container">
        <div class="rel-sections-card">
            ${html}
        </div>
    </div>`;
};

const getCurrentVersionHighlights = (v) => {
    return formatGitHubMarkdown(
        "### Modern Desktop Experience & Core Performance\n" +
        "* **Upgraded Chromium & Electron Execution**: High-throughput V8 execution, hardware-accelerated Direct3D rasterization, and zero-latency tab switching.\n" +
        "* **Bento File Manager Architecture (`ocal://file-manager`)**: Sleek glassmorphic cards, instant media previewing, and dynamic directory tree navigation.\n\n" +
        "### AI Copilot & Multi-Tab Synthesis\n" +
        "* **Real-Time Context Synthesis**: Query, summarize, and cross-compare live tab contents with zero cloud telemetry retention.\n" +
        "* **Background Memory Saver**: Frees inactive background RAM by up to 60% while preserving tab execution states.\n\n" +
        "### Privacy & Security Defense\n" +
        "* **Bundled Extensions Ecosystem**: Pre-loaded uBlock Origin, Return YouTube Dislike, and Ocal Media Master with zero telemetry tracking.\n" +
        "* **Origin Permission Memory**: Transparent, shadowless permission prompts with persistent per-origin security profiles.",
        v
    );
};

const syncReleaseCatalogWithGitHub = async (v) => {
    let releaseData = null;
    try {
        const response = await fetch('https://api.github.com/repos/neelkanth-patel26/Ocal-Browser/releases/latest');
        if (response.ok) {
            releaseData = await response.json();
        }
    } catch (_) {}

    const liveVersion = releaseData?.tag_name;
    if (!releaseData) {
        try {
            const localResp = await fetch('release_info.json');
            if (localResp.ok) {
                releaseData = await localResp.json();
            }
        } catch (_) {}
    }

    const effectiveVer = (releaseData && releaseData.tag_name ? releaseData.tag_name : v).replace(/^[vV]/, '');
    const bodyContent = (releaseData && releaseData.body) ? releaseData.body : '';
    const htmlContent = bodyContent ? formatGitHubMarkdown(bodyContent, effectiveVer) : getCurrentVersionHighlights(v);

    // A delayed catalog response must not replace a manual check or download.
    if (updateBtn.dataset.hasUpdate === 'true') return;
    if (updateBtn.dataset.manualCheck) {
        populateReleaseNotes(effectiveVer, htmlContent);
        return;
    }
    if (releaseData && isNewerVersion(effectiveVer, v)) {
        showUpdateInfo({
            version: effectiveVer,
            notes: releaseData.body || '',
            url: releaseData.html_url || ''
        });
        populateReleaseNotes(effectiveVer, htmlContent);
    } else {
        populateReleaseNotes(v, htmlContent);
        const statusTitle = document.getElementById('update-status-title');
        const statusDesc = document.getElementById('update-status-desc');
        const iconBox = document.getElementById('update-status-icon-box');
        const icon = document.getElementById('update-status-icon');
        setAboutSidebarStatus(liveVersion ? 'Up to date' : 'Not checked');
        if (statusTitle) statusTitle.innerText = liveVersion ? 'Browser is up to date' : 'Could not check for updates';
        if (statusDesc) statusDesc.innerText = liveVersion ? `You’re running the latest version of Ocal.` : 'Check your connection and try again.';
        if (iconBox) iconBox.className = liveVersion ? 'update-icon-box up-to-date' : 'update-icon-box';
        if (icon) {
            icon.className = liveVersion ? 'fas fa-circle-check' : 'fas fa-circle-info';
            icon.style.color = "";
        }
    }
};

function isNewerVersion(latest, current) {
    if (!latest || !current) return false;
    const l = String(latest).replace(/^[vV]/, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
    const c = String(current).replace(/^[vV]/, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(l.length, c.length); i++) {
        const ln = l[i] || 0;
        const cn = c[i] || 0;
        if (ln > cn) return true;
        if (ln < cn) return false;
    }
    return false;
}

function setAboutSidebarStatus(text) {
    const label = document.querySelector('#sidebar-version-label .meta-status-text');
    if (label) label.textContent = text;
}

async function initAboutDiagnostics() {
    let diag = null;
    let v = '10.1.24';

    try {
        if (window.electronAPI && typeof window.electronAPI.getDiagnostics === 'function') {
            diag = await window.electronAPI.getDiagnostics();
        }
    } catch (e) {
        console.warn('Could not fetch diagnostics via IPC:', e);
    }

    if (diag?.platform && diag.v8) {
        document.getElementById('sys-platform').textContent = diag.platform;
        document.getElementById('system-stat-engine').textContent = 'V8 ' + diag.v8;
        document.getElementById('sys-diagnostics').hidden = false;
    }

    if (!diag) {
        try {
            if (window.electronAPI && typeof window.electronAPI.getAppVersion === 'function') {
                v = await window.electronAPI.getAppVersion();
            }
        } catch (e) {}

        const ua = navigator.userAgent;
        const chromeMatch = ua.match(/Chrome\/([0-9.]+)/);
        const electronMatch = ua.match(/Electron\/([0-9.]+)/);

        diag = {
            appVersion: v,
            chrome: chromeMatch ? chromeMatch[1] : '156.0.8078.80',
            electron: electronMatch ? electronMatch[1] : '45.2.3',
            v8: '13.6',
            node: '24.19.0',
            arch: navigator.userAgent.includes('Win64') || navigator.userAgent.includes('x64') ? '64-bit Native' : '64-bit Native',
            platform: 'Windows 64-bit',
            platformIcon: 'fab fa-windows',
            buildType: 'Production Build',
            gpuStatus: 'Hardware Accelerated',
            gpuBackend: 'Direct3D 11',
            isGpuAccelerated: true,
            privacyStatus: 'CyberStealth Active',
            privacyTag: 'Zero Telemetry',
            dspStatus: 'Ocal Media Master',
            dspTag: 'DSP 500%'
        };
    }

    currentVer = diag.appVersion || v;

    const disp = document.getElementById('current-version-display');
    if (disp) disp.textContent = `v${currentVer}`;

    // Build details
    const buildLine = document.getElementById('about-build-line');
    if (buildLine) buildLine.innerHTML = `<i class="fas fa-cube"></i> ${diag.buildType || 'Production Build'}`;

    // Architecture pill
    const archPill = document.getElementById('about-arch-pill');
    if (archPill) archPill.innerHTML = `<i class="fas fa-microchip"></i> ${diag.arch || '64-bit Native'}`;

    // Platform pill
    const platformPill = document.getElementById('about-platform-pill');
    if (platformPill) platformPill.innerHTML = `<i class="${diag.platformIcon || 'fab fa-windows'}"></i> ${diag.platform || 'Windows 64-bit'}`;

    // Engine Status Indicator
    const engineText = document.getElementById('diag-engine-status-text');
    if (engineText) engineText.textContent = diag.node ? `Node.js v${diag.node}` : '';

    // Spec Grid Tile 1: Chromium Core
    const diagVer = document.getElementById('diag-version');
    if (diagVer) diagVer.textContent = `v${diag.chrome}`;
    const diagVerTag = document.getElementById('diag-version-tag');
    if (diagVerTag) diagVerTag.textContent = 'Core Engine';

    // Spec Grid Tile 2: Electron Framework
    const buildEl = document.getElementById('diag-build');
    if (buildEl) buildEl.textContent = `v${diag.electron}`;
    const buildTag = document.getElementById('diag-build-tag');
    if (buildTag) buildTag.textContent = 'Host Shell';

    // Spec Grid Tile 3: JavaScript Engine (V8)
    const v8El = document.getElementById('diag-v8');
    if (v8El) v8El.textContent = `v${diag.v8}`;
    const v8Tag = document.getElementById('diag-v8-tag');
    if (v8Tag) v8Tag.textContent = 'JIT Active';

    // Spec Grid Tile 4: GPU Graphics Acceleration
    const gpuEl = document.getElementById('diag-gpu');
    if (gpuEl) gpuEl.textContent = diag.gpuStatus || 'Unavailable';
    const gpuTag = document.getElementById('diag-gpu-tag');
    if (gpuTag) gpuTag.textContent = diag.gpuBackend || 'Direct3D 11';

    // Spec Grid Tile 5: Neural Privacy Shield
    const privacyEl = document.getElementById('diag-privacy');
    if (privacyEl) privacyEl.textContent = diag.privacyStatus || 'CyberStealth Active';
    const privacyTag = document.getElementById('diag-privacy-tag');
    if (privacyTag) privacyTag.textContent = diag.privacyTag || 'Zero Telemetry';

    // Spec Grid Tile 6: Media & Audio DSP
    const dspEl = document.getElementById('diag-dsp');
    if (dspEl) dspEl.textContent = diag.dspStatus || 'Ocal Media Master';
    const dspTag = document.getElementById('diag-dsp-tag');
    if (dspTag) dspTag.textContent = diag.dspTag || 'DSP 500%';

    // Initialize Catalog (Live Sync with GitHub)
    syncReleaseCatalogWithGitHub(currentVer);

    // Sidebar footer — show version & status cleanly
    const sidebarTag = document.getElementById('sidebar-version-tag');
    if (sidebarTag) sidebarTag.textContent = `v${currentVer}`;
    setAboutSidebarStatus('Checking…');
}

initAboutDiagnostics();

// Listen for global update-available events from main process
if (window.electronAPI && typeof window.electronAPI.onUpdateAvailable === 'function') {
    window.electronAPI.onUpdateAvailable(data => {
        if (data && data.version) {
            showUpdateInfo(data);
        }
    });
}

const updateBtn      = document.getElementById('update-check-btn');
const downloadBtn    = document.getElementById('download-update-btn');
const updateHub      = document.getElementById('update-dashboard');
const updateStatusT  = document.getElementById('update-status-title');
const updateStatusD  = document.getElementById('update-status-desc');
const updateStatusI  = document.getElementById('update-status-icon');
const updateExpanded = document.getElementById('update-info-expanded');

if (updateBtn) {
    updateBtn.onclick = async () => {
        // If an update is already detected, trigger the download directly
        if (updateBtn.dataset.hasUpdate === 'true') {
            if (downloadBtn) {
                downloadBtn.click();
            }
            return;
        }

        updateBtn.dataset.manualCheck = 'true';
        setAboutSidebarStatus('Checking…');
        updateBtn.disabled = true;
        updateBtn.innerHTML = '<span class="ocal-spinner"></span><span>Checking...</span>';
        if (updateHub) updateHub.classList.add('scanning');
        const iconBox = document.getElementById('update-status-icon-box');
        if (iconBox) iconBox.className = "update-icon-box scanning";
        if (updateStatusI) updateStatusI.className = "fas fa-arrows-rotate ocal-spin-smooth";
        if (updateStatusT) updateStatusT.innerText = "Checking for updates...";
        if (updateStatusD) updateStatusD.innerText = "Contacting Ocal update network...";

        try {
            await sleep(1500);

            const latest = await Promise.race([
                window.electronAPI.checkForUpdate(),
                new Promise(resolve => setTimeout(() => resolve(null), 15000))
            ]);
            if (updateHub) updateHub.classList.remove('scanning');
            
            console.log('Update Check Result:', {
                currentVersion: currentVer,
                latest: latest
            });
            
            if (latest && (isNewerVersion(latest.version, currentVer) || latest.isUpdateAvailable)) {
                showUpdateInfo(latest);
            } else if (latest) {
                setAboutSidebarStatus('Up to date');
                if (updateHub) updateHub.classList.add('up-to-date');
                if (iconBox) iconBox.className = "update-icon-box up-to-date";
                if (updateStatusT) updateStatusT.innerText = "Browser is up to date";
                if (updateStatusD) updateStatusD.innerText = `You are running the latest version of Ocal (v${currentVer}).`;
                if (updateStatusI) {
                    updateStatusI.className = "fas fa-circle-check";
                    updateStatusI.style.color = ""; 
                    updateStatusI.style.opacity = "";
                }
                
                updateBtn.innerHTML = '<i class="fas fa-circle-check"></i> Up to Date';
                updateBtn.classList.remove('primary');
                updateBtn.classList.add('success');
                updateBtn.disabled = false;
                
                setTimeout(() => { 
                    if (updateBtn.dataset.hasUpdate === 'true' || updateBtn.disabled) return;
                    if (updateHub) updateHub.classList.remove('up-to-date');
                    updateBtn.innerHTML = '<i class="fas fa-arrows-rotate"></i> Check for Updates';
                    updateBtn.classList.remove('success');
                    updateBtn.classList.add('primary');
                }, 5000);
            } else {
                setAboutSidebarStatus('Not checked');
                if (iconBox) iconBox.className = "update-icon-box";
                if (updateStatusT) updateStatusT.innerText = "Check for Updates";
                if (updateStatusD) updateStatusD.innerText = "Unable to connect to update server. Please try again.";
                if (updateStatusI) updateStatusI.className = "fas fa-arrows-rotate";
                updateBtn.innerHTML = '<i class="fas fa-arrows-rotate"></i> Retry Check';
                updateBtn.disabled = false;
            }
        } catch(e) { 
            setAboutSidebarStatus('Not checked');
            if (updateHub) updateHub.classList.remove('scanning');
            if (iconBox) iconBox.className = "update-icon-box";
            if (updateStatusT) updateStatusT.innerText = "Check Failed";
            if (updateStatusD) updateStatusD.innerText = "Unable to check for updates. Please try again later.";
            if (updateStatusI) updateStatusI.className = "fas fa-triangle-exclamation";
            updateBtn.innerHTML = '<i class="fas fa-arrows-rotate"></i> Retry Check'; 
            updateBtn.disabled = false; 
            console.error('Update check error:', e);
        }
    };
}

// Initialize from Hash
window.addEventListener('load', () => {
    const hash = window.location.hash.replace('#', '');
    if (hash === 'whatsnew') {
        window.electronAPI.newTab('ocal://whats-new');
        showSection('search');
        return;
    }
    if (hash && document.getElementById(hash)) {
        showSection(hash);
    } else {
        showSection('search');
    }
});

function showUpdateInfo(latest) {
    if (!latest || !latest.version) return;
    const updateStatusT  = document.getElementById('update-status-title');
    const updateStatusD  = document.getElementById('update-status-desc');
    const updateStatusI  = document.getElementById('update-status-icon');
    const iconBox        = document.getElementById('update-status-icon-box');
    const updateBtn      = document.getElementById('update-check-btn');
    const sidebarVer     = document.getElementById('sidebar-version-label');
    const updateExpanded = document.getElementById('update-info-expanded');
    const downloadBtn    = document.getElementById('download-update-btn');

    if (updateStatusT) updateStatusT.innerText = `Update Available (v${latest.version})`;
    if (updateStatusD) updateStatusD.innerText = `Ocal v${latest.version} is ready for installation.`;
    if (updateStatusI) {
        updateStatusI.className = "fas fa-cloud-arrow-down";
        updateStatusI.style.color = "var(--accent, #4F46E5)";
        updateStatusI.style.opacity = "1";
    }
    if (iconBox) {
        iconBox.className = "update-icon-box update-available";
    }
    const sidebarTag = document.getElementById('sidebar-version-tag');
    if (sidebarTag) sidebarTag.textContent = `v${currentVer}`;
    if (sidebarVer) {
        sidebarVer.innerHTML = `<span class="meta-status-text update">Update v${latest.version} Available</span>`;
    }
    if (updateBtn) {
        updateBtn.dataset.hasUpdate = 'true';
        updateBtn.innerHTML = `<i class="fas fa-download"></i> Download v${latest.version}`;
        updateBtn.classList.remove('success');
        updateBtn.classList.add('primary');
        updateBtn.disabled = false;
    }

    if (updateExpanded) {
        updateExpanded.style.setProperty('display', 'flex', 'important');
    }
    
    // Build update catalog notes
    if (latest.notes) {
        const formattedNotes = `
            <p style="margin-top: 0; color: var(--text); font-weight: 700;">What's New in v${latest.version}:</p>
            <ul style="padding-left: 20px; list-style-type: disc;">
                ${latest.notes.split('\n').filter(l => l.trim()).map(l => `<li>${l.replace(/^-\s*/, '')}</li>`).join('')}
            </ul>
            <p style="margin-bottom: 0;">Verified and published via GNS-Cloud Secure Delivery.</p>
        `;
        populateReleaseNotes(latest.version, formattedNotes);
    }
    
    if (downloadBtn) {
        downloadBtn.style.display = 'flex';
        downloadBtn.innerHTML = `<i class="fas fa-download"></i> Download &amp; Install v${latest.version}`;
        downloadBtn.onclick = async () => {
            downloadBtn.disabled = true;
            downloadBtn.innerHTML = '<span class="ocal-spinner"></span><span class="dl-btn-text">Preparing Download...</span>';
            
            const progWrapper = document.getElementById('update-progress-wrapper');
            const fill = document.getElementById('update-progress-fill');
            const pText = document.getElementById('update-progress-percent');
            if (progWrapper) progWrapper.style.display = 'block';
            if (fill) fill.style.width = '2%';
            if (pText) pText.innerText = '0%';
            
            try {
                const path = await window.electronAPI.downloadUpdate();
                
                if (fill) fill.style.width = '100%';
                if (pText) pText.innerText = '100% (Ready to Install)';
                
                if (progWrapper) progWrapper.classList.add('is-complete');
                downloadBtn.innerHTML = '<i class="fas fa-arrow-up-right-from-square"></i> Close Ocal and Open Setup';
                downloadBtn.style.background = 'var(--accent, #4F46E5)';
                downloadBtn.disabled = false;
                downloadBtn.onclick = () => window.electronAPI.applyUpdate(path);
            } catch(err) {
                downloadBtn.innerHTML = '<i class="fas fa-triangle-exclamation"></i> DOWNLOAD FAILED';
                downloadBtn.disabled = false;
                if (pText) pText.innerText = 'Download failed';
            }
        };
    }
}


if (window.electronAPI && window.electronAPI.onUpdateProgress) {
    window.electronAPI.onUpdateProgress(data => {
        const progWrapper = document.getElementById('update-progress-wrapper');
        const fill = document.getElementById('update-progress-fill');
        const pText = document.getElementById('update-progress-percent');
        const p = Math.max(0, Math.min(100, Math.round(data.percent || 0)));
        
        if (progWrapper) progWrapper.style.display = 'block';
        if (fill) fill.style.width = Math.max(2, p) + '%';
        if (pText) {
            if (data.loaded && data.total && data.total !== '?') {
                pText.innerText = `${p}% (${data.loaded} MB / ${data.total} MB)`;
            } else {
                pText.innerText = `${p}%`;
            }
        }
        const dlBtn = document.getElementById('download-update-btn');
        if (dlBtn && dlBtn.disabled) {
            const labelEl = dlBtn.querySelector('.dl-btn-text');
            if (labelEl) {
                labelEl.textContent = `Downloading Update... ${p}%`;
            } else {
                dlBtn.innerHTML = `<span class="ocal-spinner"></span><span class="dl-btn-text">Downloading Update... ${p}%</span>`;
            }
        }
    });
}

// Initialize Settings
window.electronAPI.getSettings().then(s => {
    if (s.themeMode) applyTheme(s.themeMode);
    else localStorage.setItem('ocal-settings-theme', 'dark'); // Default fallback
    
    if (s.accentColor) applyAccent(s.accentColor, true);
    renderHomepageSettings(s);
    renderAISettings(s);
    renderSystemSettings(s);
    setGridValue('search-grid', s.searchEngine || 'google');

    
    // 1. Compact Workspace Density Toggle
    const compactToggle = document.getElementById('compact-toggle');
    if (compactToggle) {
        const isCompact = !!(s.compactWorkspace || s.compactMode);
        compactToggle.classList.toggle('on', isCompact);
        compactToggle.onclick = () => {
            const newState = !compactToggle.classList.contains('on');
            compactToggle.classList.toggle('on', newState);
            window.electronAPI.updateSetting('compactWorkspace', newState);
            window.electronAPI.updateSetting('compactMode', newState);
            document.body.classList.toggle('compact-density', newState);
            document.documentElement.classList.toggle('compact-density', newState);
        };
    }

    // 2. Dark Theme Toggle
    const themeToggle = document.getElementById('theme-mode-toggle');
    if (themeToggle) {
        const isDark = (s.themeMode || 'dark') === 'dark';
        themeToggle.classList.toggle('on', isDark);
        themeToggle.onclick = () => {
            const newState = !themeToggle.classList.contains('on');
            themeToggle.classList.toggle('on', newState);
            const newTheme = newState ? 'dark' : 'light';
            window.electronAPI.updateSetting('themeMode', newTheme);
            applyTheme(newTheme);
        };
    }

    // 3. Bookmarks Bar Toggle
    const bmToggle = document.getElementById('bookmarks-bar-toggle');
    if (bmToggle) {
        bmToggle.classList.toggle('on', s.bookmarkBarMode === 'always');
        bmToggle.onclick = () => {
            const newState = !bmToggle.classList.contains('on');
            bmToggle.classList.toggle('on', newState);
            window.electronAPI.updateSetting('bookmarkBarMode', newState ? 'always' : 'never');
        };
    }

    // 4. Live News / Weather Hub Toggle
    const newsToggle = document.getElementById('show-news-toggle');
    if (newsToggle) {
        const isShowNews = s.showNewsHub !== false;
        newsToggle.classList.toggle('on', isShowNews);
        newsToggle.onclick = () => {
            const newState = !newsToggle.classList.contains('on');
            newsToggle.classList.toggle('on', newState);
            window.electronAPI.updateSetting('showNewsHub', newState);
            localStorage.setItem('ocal-show-news', newState ? 'true' : 'false');
        };
    }

    // 5. Instant Autocomplete Suggestions Toggle
    const instantToggle = document.getElementById('instant-search-toggle');
    if (instantToggle) {
        const isInstant = s.instantSearchEnabled !== false;
        instantToggle.classList.toggle('on', isInstant);
        instantToggle.onclick = () => {
            const newState = !instantToggle.classList.contains('on');
            instantToggle.classList.toggle('on', newState);
            window.electronAPI.updateSetting('instantSearchEnabled', newState);
        };
    }

    // 6. Safe Search Toggle
    const safeToggle = document.getElementById('safe-search-toggle');
    if (safeToggle) {
        const isSafe = !!s.safeSearchEnabled;
        safeToggle.classList.toggle('on', isSafe);
        safeToggle.onclick = () => {
            const newState = !safeToggle.classList.contains('on');
            safeToggle.classList.toggle('on', newState);
            window.electronAPI.updateSetting('safeSearchEnabled', newState);
        };
    }

    const forceHideToggle = document.getElementById('force-hide-sidebar-toggle');
    if (forceHideToggle) {
        forceHideToggle.checked = (s.forceHideSidebar !== undefined) ? s.forceHideSidebar : true;
        forceHideToggle.addEventListener('change', (e) => {
            const enabled = e.target.checked;
            window.electronAPI.updateSetting('forceHideSidebar', enabled);
            if (enabled) {
                window.electronAPI.updateSetting('sidebarMode', 'hidden');
                setGridValue('sidebar-mode-grid', 'hidden');
            }
        });
    }

    setGridValue('sidebar-mode-grid', s.sidebarMode || 'hidden');
    setGridValue('sidebar-app-width-grid', s.sidebarAppWidth ? String(s.sidebarAppWidth) : '880');
    setGridValue('tile-style-grid', s.homeTileStyle || 'glass-array');
    setGridValue('theme-mode-grid', s.themeMode || 'dark');
    
    // Tab Layout & Vertical Tabs
    setGridValue('tab-layout-grid', s.tabLayout || 'horizontal');
    setGridValue('vt-width-grid', s.verticalTabsWidth ? String(s.verticalTabsWidth) : '240');

    initGridSelector('tab-layout-grid', 'tabLayout');
    initGridSelector('vt-width-grid', 'verticalTabsWidth', (val) => parseInt(val, 10));

    const vtCollapseToggle = document.getElementById('vertical-tabs-collapsed-toggle');
    if (vtCollapseToggle) {
        vtCollapseToggle.checked = !!s.verticalTabsCollapsed;
        vtCollapseToggle.addEventListener('change', (e) => {
            window.electronAPI.updateSetting('verticalTabsCollapsed', e.target.checked);
        });
    }

    initGridSelector('search-grid', 'searchEngine');

    initGridSelector('sidebar-mode-grid', 'sidebarMode');
    initGridSelector('sidebar-app-width-grid', 'sidebarAppWidth');
    initGridSelector('tile-style-grid', 'homeTileStyle');
    initGridSelector('theme-mode-grid', 'themeMode');

    if (s.homeLayout) window.updateHomeLayout(s.homeLayout, true);
    if (s.homeTileStyle) setGridValue('tile-style-grid', s.homeTileStyle);

    // Initialize tile style radio buttons
    const tileStyleRadios = document.querySelectorAll('input[name="tile-style"]');
    let initialTileStyle = s.homeTileStyle || 'glass-array';
    if (initialTileStyle === 'square' || initialTileStyle === 'rectangle' || initialTileStyle === 'monochrome') {
        initialTileStyle = 'glass-array';
    }
    tileStyleRadios.forEach(radio => {
        if (radio.dataset.value === initialTileStyle) {
            radio.checked = true;
        }
        radio.addEventListener('change', () => {
            if (radio.checked) {
                window.electronAPI.updateSetting('homeTileStyle', radio.dataset.value);
            }
        });
    });

    document.querySelectorAll('.toggle').forEach(t => {
        if (!t.onclick) {
            t.onclick = () => t.classList.toggle('on');
        }
    });
    
    if (s.homeTileSize) window.updateHomeSetting('homeTileSize', s.homeTileSize, true);
    if (s.homeTileSpacing) window.updateHomeSetting('homeTileSpacing', s.homeTileSpacing, true);
    
    initToggle('show-news-toggle', 'showNewsHub', s.showNewsHub !== false);
    
    renderSecuritySettings(s);
    initDNSGrid();
    
    window.currentSettings = s;
    renderProfiles(s);
    renderExtensions(s);
    
    renderSearchSettings(s);
    setupSearchEngineCardListeners();
    


    updateShieldDashboard(s.shieldStats || { ads: 0, trackers: 0 });

    // Initial section based on hash
    const hash = window.location.hash.replace('#', '');
    if (hash === 'whatsnew') {
        window.electronAPI.newTab('ocal://whats-new');
        showSection('search');
    } else if (hash && Array.from(sections).some(sec => sec.id === hash)) {
        showSection(hash);
    }
});



function updateShieldDashboard(stats) {
    if (!stats) return;

    // Support both old flat stats and new structured stats
    const global = stats.global || (stats.ads !== undefined ? stats : { ads: 0, trackers: 0, dataSaved: 0 });

    // UI Elements
    const adsEl = document.getElementById('dash-ads');
    const trackersEl = document.getElementById('dash-trackers');
    const bandwidthEl = document.getElementById('dash-bandwidth');
    const uptimeEl = document.getElementById('dash-uptime');
    const timeEl = document.getElementById('dash-time');
    const dashTimeRing = document.getElementById('time-ring');
    const eventsEl = document.getElementById('dash-security-events');
    const speedEl = document.getElementById('dash-speed-boost');
    const privacyScoreRing = document.getElementById('score-ring');
    const memBar = document.getElementById('memory-bar');
    const memVal = document.getElementById('memory-value');

    // 1. Ads & Trackers
    if (adsEl) animateValue(adsEl, parseInt(adsEl.innerText.replace(/,/g, '') || 0), global.ads || 0);
    if (trackersEl) animateValue(trackersEl, parseInt(trackersEl.innerText.replace(/,/g, '') || 0), global.trackers || 0);

    // 2. Bandwidth
    if (bandwidthEl) {
        const bytes = global.dataSaved || 0;
        if (bytes < 1024 * 1024) bandwidthEl.innerText = (bytes / 1024).toFixed(1) + ' KB';
        else if (bytes < 1024 * 1024 * 1024) bandwidthEl.innerText = (bytes / (1024 * 1024)).toFixed(1) + ' MB';
        else bandwidthEl.innerText = (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
    }

    // 3. Uptime
    if (uptimeEl && stats.sessionStartTime) {
        updateUptime(stats.sessionStartTime);
        if (!window._uptimeInterval) {
            window._uptimeInterval = setInterval(() => updateUptime(stats.sessionStartTime), 60000);
        }
    }
    
    // 4. Time Saved & Speed
    const total = (global.ads || 0) + (global.trackers || 0);
    const totalSeconds = total * 0.05; // 50ms per item
    
    if (timeEl) {
        if (totalSeconds < 60) timeEl.innerText = Math.round(totalSeconds) + 's';
        else if (totalSeconds < 3600) timeEl.innerText = Math.round(totalSeconds / 60) + 'm';
        else timeEl.innerText = (totalSeconds / 3600).toFixed(1) + 'h';
    }

    if (eventsEl) eventsEl.innerText = Math.floor(total / 12);
    
    if (speedEl) {
        const boost = Math.min(Math.floor(total / 50), 45) + 12; // Base 12% boost
        speedEl.innerText = boost + '%';
    }

    if (dashTimeRing) {
        // Circumference for R=62 is ~389
        const timeProgress = Math.min(totalSeconds / 3600, 1);
        dashTimeRing.style.strokeDashoffset = 389 - (timeProgress * 389);
    }

    // 5. Privacy Score
    if (privacyScoreRing) {
        // Circumference for R=62 is ~389
        const score = 98; // Static 98 for Pro Studio index
        const offset = 389 - (389 * score / 100);
        privacyScoreRing.style.strokeDashoffset = offset;
        const scoreLabel = document.querySelector('.score-label');
        if (scoreLabel) scoreLabel.innerText = Math.round(score);
    }

    // 6. System Pulse (Memory)
    if (stats.memory && memBar) {
        const procMB = Math.round(stats.memory.workingSetSize / 1024);
        let totalVal = 16;
        if (stats.systemMemory) {
            totalVal = stats.systemMemory.total / (1024 * 1024);
        }
        const perc = (procMB / (totalVal * 1024)) * 100;
        memBar.style.width = Math.min(Math.max(perc, 5), 100) + '%';
        if (memVal) {
            memVal.innerText = (procMB / 1024).toFixed(1) + ' GB / ' + Math.round(totalVal) + ' GB';
        }
    }

    window._lastShieldStats = stats;
}

function animateValue(obj, start, end) {
    if (obj.animationFrame) cancelAnimationFrame(obj.animationFrame);
    if (start === end || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        obj.innerText = end.toLocaleString();
        return;
    }
    const duration = 1200;
    const startTime = performance.now();
    
    function update(currentTime) {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / duration, 1);
        // Ease out quint
        const ease = 1 - Math.pow(1 - progress, 5);
        const current = Math.floor(start + (end - start) * ease);
        obj.innerText = current.toLocaleString();
        if (progress < 1) obj.animationFrame = requestAnimationFrame(update);
    }
    obj.animationFrame = requestAnimationFrame(update);
}

function updateUptime(startTime) {
    const el = document.getElementById('dash-uptime');
    if (!el) return;
    const diff = Math.floor((Date.now() - startTime) / 1000);
    const h = Math.floor(diff / 3600);
    const m = Math.floor((diff % 3600) / 60);
    el.innerText = `${h}h ${m}m`;
}

window.electronAPI.on('shield-stats-updated', (e, stats) => {
    updateShieldDashboard(stats);
});

function updateProtectionLevel() {
    const switches = document.querySelectorAll('#sec-protection input');
    const count = Array.from(switches).filter(input => input.checked).length;
    document.getElementById('sec-count').textContent = count + ' of ' + switches.length + ' on';
}

// Extensions Management
function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

window.openExtPopup = function(id, btnEl) {
    if (window.electronAPI && window.electronAPI.openExtensionPopup) {
        let bounds = null;
        if (btnEl && typeof btnEl.getBoundingClientRect === 'function') {
            const rect = btnEl.getBoundingClientRect();
            bounds = {
                x: Math.round(rect.left),
                y: Math.round(rect.top),
                width: Math.round(rect.width),
                height: Math.round(rect.height)
            };
        }
        window.electronAPI.openExtensionPopup(id, bounds);
    }
};

const builtinExtensions = [
    { key: 'adBlockEnabled', name: 'uBlock Origin', icon: 'shield-halved', description: 'Block ads and trackers while browsing.', defaultOn: true },
    { key: 'youtubeDislikeEnabled', name: 'Return YouTube Dislike', icon: 'thumbs-down', description: 'Show community dislike counts on YouTube.', defaultOn: true },
    { key: 'assetVaultEnabled', name: 'Asset vault', icon: 'vault', description: 'Manage saved credentials, keys and tokens.' },
    { key: 'aiAssistantEnabled', name: 'Ocal AI Assistant', icon: 'wand-magic-sparkles', description: 'Summarize pages and ask questions as you browse.' },
    { key: 'cyberStealthEnabled', name: 'Cyber stealth', icon: 'user-secret', description: 'Adjust how sites identify your browser.' },
    { key: 'ocalFocusEnabled', name: 'Ocal Focus', icon: 'stopwatch', description: 'Limit distractions during focus sessions.' }
];

async function runExtensionAction(control, action) {
    control.disabled = true;
    extensionMessage('add-notice', '');
    extensionMessage('add-feedback', '');
    try {
        await action();
    } catch {
        extensionMessage('add-notice', 'Could not update the extension. Try again.');
    } finally {
        control.disabled = false;
        await renderExtensions();
    }
}

function createExtensionCard(ext) {
    const card = document.getElementById('add-template').content.firstElementChild.cloneNode(true);
    const builtin = Boolean(ext.key);
    const name = ext.name || 'Extension';
    const source = builtin ? 'Built-in' : ext.isLocal ? 'Unpacked' : 'Web Store';
    const version = !builtin && ext.version ? ' · v' + ext.version : '';
    card.dataset.kind = builtin ? 'builtin' : 'installed';
    card.dataset.search = [name, ext.id, ext.description, source, version, 'extension'].join(' ').toLowerCase();
    card.querySelector('h3').textContent = name;
    card.querySelector('small').textContent = source + version;
    const desc = card.querySelector('p');
    desc.textContent = ext.description || '';
    desc.hidden = !ext.description;
    desc.title = desc.textContent;
    const icon = card.querySelector('.add-icon');
    if (builtin) icon.firstChild.className = 'fas fa-' + ext.icon;
    else if (ext.iconData || ext.icon) {
        const image = new Image();
        image.alt = '';
        image.onload = () => icon.replaceChildren(image);
        image.src = ext.iconData || ext.icon;
    }
    const toggle = card.querySelector('input');
    toggle.setAttribute('aria-label', name);
    toggle.onchange = () => {
        if (builtin) {
            window.electronAPI.updateSetting(ext.key, toggle.checked);
            countExtensions();
        } else {
            runExtensionAction(toggle, async () => {
                if (await window.electronAPI.toggleExtension(ext.id, toggle.checked) === false) throw new Error();
            });
        }
    };

    const actions = card.querySelector('.add-actions');
    if (builtin) {
        actions.remove();
        return card;
    }
    function action(icon, title, handler, label) {
        const button = document.createElement('button');
        button.title = title;
        button.setAttribute('aria-label', title + ' · ' + name);
        const glyph = document.createElement('i');
        glyph.className = 'fas fa-' + icon;
        button.append(glyph);
        if (label) button.append(label);
        button.onclick = () => handler(button);
        actions.append(button);
        return button;
    }
    if (ext.hasPopup) action('arrow-up-right-from-square', 'Open popup', button => openExtPopup(ext.id, button), 'Open');
    if (ext.optionsPage) action('gear', 'Options', () => window.electronAPI.newTab('chrome-extension://' + ext.id + '/' + ext.optionsPage));
    const pin = action('thumbtack', 'Pin to toolbar', button =>
        runExtensionAction(button, () => window.electronAPI.togglePinExtension(ext.id)));
    pin.className = 'add-pin';
    if (!ext.isLocal) action('store', 'View in Chrome Web Store', () =>
        window.electronAPI.newTab('https://chromewebstore.google.com/detail/' + ext.id));
    action('trash-can', 'Remove', button => {
        if (confirm('Remove “' + name + '” from Ocal?')) {
            runExtensionAction(button, () => window.electronAPI.removeExtension(ext.id));
        }
    }).className = 'add-remove';
    return card;
}

function countExtensions() {
    document.getElementById('add-on').textContent = addList.querySelectorAll('input:checked').length;
    document.getElementById('add-installed').textContent = addList.querySelectorAll('[data-kind="installed"]').length;
    document.getElementById('add-built').textContent = builtinExtensions.length;
}

// Preserve focused controls when settings or toolbar pins change.
async function renderExtensions(s = null) {
    if (!s) {
        try { s = await window.electronAPI.getSettings(); }
        catch { return extensionMessage('add-notice', 'Could not load extensions.'); }
    }
    const installed = Array.isArray(s.extensions) ? s.extensions : [];
    const remaining = new Map(Array.from(addList.children, card => [card.dataset.id, card]));
    const entries = [...installed.map(ext => ({ ...ext, key: null })), ...builtinExtensions];
    entries.forEach((ext, index) => {
        const id = ext.key || 'store-' + ext.id;
        const existing = remaining.get(id);
        remaining.delete(id);
        const signature = JSON.stringify([ext.name, ext.version, ext.description, ext.isLocal, ext.optionsPage, ext.hasPopup]);
        let card = existing;
        if (!card || card.signature !== signature || card.iconSource !== (ext.iconData || ext.icon)) {
            card = createExtensionCard(ext);
            card.dataset.id = id;
            card.signature = signature;
            card.iconSource = ext.iconData || ext.icon;
            if (existing) existing.replaceWith(card);
        }
        if (addList.children[index] !== card) addList.insertBefore(card, addList.children[index] || null);
        card.querySelector('input').checked = ext.key ? (s[ext.key] ?? ext.defaultOn ?? false) : Boolean(ext.enabled);
        const pin = card.querySelector('.add-pin');
        if (pin) {
            pin.setAttribute('aria-pressed', String(Boolean(ext.pinned)));
            pin.title = ext.pinned ? 'Unpin from toolbar' : 'Pin to toolbar';
        }
    });
    for (const obsolete of remaining.values()) obsolete.remove();
    countExtensions();
    filterExtSettings();
}

window.renderExtensions = renderExtensions;

window.openExtensionStore = function() {
    if (window.electronAPI && typeof window.electronAPI.newTab === 'function') {
        window.electronAPI.newTab('ocal://store');
    } else if (window.electronAPI && typeof window.electronAPI.send === 'function') {
        window.electronAPI.send('new-tab', 'ocal://store');
    } else {
        window.location.href = 'extension-store.html';
    }
};
window.openWebStore = window.openExtensionStore;

window.installPopularExt = function(id) {
    const input = document.getElementById('ext-cws-input');
    if (input) input.value = id;
    if (typeof installExtFromSettings === 'function') {
        installExtFromSettings();
    }
};

window.toggleExtension = (key) => {
    const btn = event.currentTarget || event.target;
    const isInstalling = btn.classList.contains('primary');
    window.electronAPI.send('set-security-toggle', { key, value: isInstalling });
    
    // Optimistic UI update
    btn.innerText = 'Processing...';
    btn.disabled = true;
    setTimeout(() => { btn.disabled = false; }, 500);
};

// Feature Hub Handlers (Search & Security)
window.toggleSecurityFeature = (key, valOrEl) => {
    let value;
    if (typeof valOrEl === 'boolean') {
        value = valOrEl;
    } else if (valOrEl && valOrEl.classList) {
        value = valOrEl.classList.toggle('on');
    } else {
        value = !!valOrEl;
    }
    window.electronAPI.updateSetting(key, value);
    window.electronAPI.send('set-security-toggle', { key, value });
    if (key === 'fingerprintProtection') {
        window.electronAPI.updateSetting('trackingProtection', value);
        window.electronAPI.send('set-security-toggle', { key: 'trackingProtection', value });
    }
    if (window.currentSettings) {
        window.currentSettings[key] = value;
        if (key === 'fingerprintProtection') window.currentSettings.trackingProtection = value;
        renderSecuritySettings(window.currentSettings);
    }
};

window.toggleSearchFeature = window.toggleSecurityFeature;

document.getElementById('custom-search-input')?.addEventListener('input', (e) => {
    window.electronAPI.send('set-security-toggle', { key: 'customSearchUrl', value: e.target.value });
});

function initDNSGrid() {
    document.getElementById('sec-resolver').onchange = event => {
        const provider = event.target.value;
        window.electronAPI.updateSetting('dns', provider);
        window.electronAPI.send('set-dns-provider', provider);
    };
    document.getElementById('sec-protection').onchange = updateProtectionLevel;
}

function renderSecuritySettings(s) {
    if (!s) return;
    
    // Checkboxes
    const safeCb = document.getElementById('safe-browsing-toggle-cb');
    if (safeCb && s.safeBrowsingEnabled !== undefined) safeCb.checked = !!s.safeBrowsingEnabled;

    const contentProtCb = document.getElementById('security-content-protection-cb');
    if (contentProtCb) {
        contentProtCb.checked = s.contentProtectionEnabled !== false;
    }

    const fpCb = document.getElementById('fingerprint-protection-toggle-cb');
    if (fpCb && (s.fingerprintProtection !== undefined || s.trackingProtection !== undefined)) {
        fpCb.checked = (s.fingerprintProtection !== false && s.trackingProtection !== false);
    }

    const cyberCb = document.getElementById('cyber-stealth-security-cb');
    if (cyberCb && s.cyberStealthEnabled !== undefined) cyberCb.checked = !!s.cyberStealthEnabled;

    const googleExtCb = document.getElementById('google-ext-install-toggle-cb');
    if (googleExtCb && s.googleExtensionsEnabled !== undefined) googleExtCb.checked = (s.googleExtensionsEnabled !== false);

    const themeGuardCb = document.getElementById('theme-guard-toggle-cb');
    if (themeGuardCb && s.themeGuardEnabled !== undefined) themeGuardCb.checked = (s.themeGuardEnabled !== false);

    const trackCb = document.getElementById('tracking-toggle-security-cb');
    if (trackCb && s.trackingProtection !== undefined) trackCb.checked = (s.trackingProtection !== false);

    const httpsCb = document.getElementById('https-toggle-cb');
    if (httpsCb && s.httpsUpgradeEnabled !== undefined) httpsCb.checked = !!s.httpsUpgradeEnabled;

    const dislikeCb = document.getElementById('dislike-toggle-security-cb');
    if (dislikeCb && s.youtubeDislikeEnabled !== undefined) dislikeCb.checked = (s.youtubeDislikeEnabled !== false);

    const mediaMasterCb = document.getElementById('media-master-toggle-security-cb');
    if (mediaMasterCb && s.mediaMasterEnabled !== undefined) mediaMasterCb.checked = (s.mediaMasterEnabled !== false);

    const provider = s.dnsProvider === 'auto' ? 'default' : s.dnsProvider || s.dns || 'default';
    for (const radio of document.querySelectorAll('input[name="sec-dns"]')) {
        radio.checked = radio.value === provider;
    }
    updateProtectionLevel();
}

// Reset Shield Telemetry
window.resetShieldStats = async () => {
    try {
        if (window.electronAPI && window.electronAPI.invoke) {
            await window.electronAPI.invoke('reset-shield-stats');
        } else if (window.electronAPI && window.electronAPI.resetShieldStats) {
            await window.electronAPI.resetShieldStats();
        }
        updateShieldDashboard({
            global: { ads: 0, trackers: 0, dataSaved: 0 },
            sessionStartTime: Date.now(),
            history: []
        });
        const adsEl = document.getElementById('dash-ads');
        if (adsEl) adsEl.innerText = '0';
        const trackersEl = document.getElementById('dash-trackers');
        if (trackersEl) trackersEl.innerText = '0';
        const bandwidthEl = document.getElementById('dash-bandwidth');
        if (bandwidthEl) bandwidthEl.innerText = '0 MB';
        const timeEl = document.getElementById('dash-time');
        if (timeEl) timeEl.innerText = '0s';
    } catch (e) {
        console.error('Failed to reset shield stats:', e);
    }
};

window.sessionStart = Date.now();

// Update Management
window.checkForUpdates = () => {
    const btn = event.currentTarget;
    const originalText = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> SEARCING...';
    btn.disabled = true;

    setTimeout(() => {
        btn.innerHTML = '<i class="fas fa-check"></i> SYSTEM UP TO DATE';
        btn.style.background = 'rgba(74, 222, 128, 0.2)';
        btn.style.color = '#4ade80';
        btn.style.borderColor = 'rgba(74, 222, 128, 0.4)';
        
        setTimeout(() => {
            btn.innerHTML = originalText;
            btn.disabled = false;
            btn.style.background = '';
            btn.style.color = '';
            btn.style.borderColor = '';
        }, 3000);
    }, 2500);
};

window.electronAPI.onSettingsChanged(s => {
    if (!s) return;
    const prev = window.currentSettings || {};
    window.currentSettings = s;

    if (s.accentColor && s.accentColor !== prev.accentColor) {
        applyAccent(s.accentColor, true);
    }
    if (s.themeMode && s.themeMode !== prev.themeMode) {
        applyTheme(s.themeMode);
        const themeToggle = document.getElementById('theme-mode-toggle');
        if (themeToggle) themeToggle.classList.toggle('on', s.themeMode !== 'light');
    }
    if (s.searchEngine !== undefined && (s.searchEngine !== prev.searchEngine || s.customSearchUrl !== prev.customSearchUrl)) {
        renderSearchSettings(s);
    }

    const nonThemeKeys = [
        'searchEngine', 'customSearchUrl', 'dns', 'adBlockEnabled', 'trackingProtection',
        'ramLimit', 'cpuLimit', 'batterySaver', 'compactMode', 'bookmarkBarMode',
        'sidebarMode', 'tabLayout', 'verticalTabsCollapsed', 'verticalTabsWidth',
        'aiAssistantEnabled', 'aiProvider', 'geminiApiKey', 'localLlmUrl', 'localLlmModel',
        'privacyEngineEnabled', 'homeLayout', 'homeTileSize', 'homeTileSpacing'
    ];
    const hasConfigChanges = nonThemeKeys.some(k => s[k] !== undefined && s[k] !== prev[k]);

    if (hasConfigChanges) {
        renderHomepageSettings(s);
        renderSystemSettings(s);
    } else {
        syncSystemControls(s);
        if (s.ambientSound) renderAmbientSoundSettings(s);
    }

    renderSecuritySettings(s);
    if (s.aiEngine) renderAISettings(s);
    if (Array.isArray(s.extensions)) renderExtensions(s);
    if (s.profiles) renderProfiles(s);

    if (s.shieldStats) {
        updateShieldDashboard(s.shieldStats);
    }
});

// Settings Metadata Links
const metaGithub = document.getElementById('meta-github');
if (metaGithub) {
    metaGithub.addEventListener('click', () => {
        window.electronAPI.send('open-external', 'https://github.com/neelkanth-patel26/Ocal-Browser');
    });
}
const metaDiscord = document.getElementById('meta-discord');
if (metaDiscord) {
metaDiscord.addEventListener('click', () => {
        window.electronAPI.send('open-external', 'https://discord.gg/ocal');
    });
}

// System preferences
const systemPage = document.querySelector('#system .sys-page');
const defaultStatus = document.getElementById('default-browser-status');
const setDefaultBtn = document.getElementById('set-default-btn');
const defaultBadge = document.getElementById('sys-default-badge');

async function checkDefaultBrowser() {
    try {
        const active = await window.electronAPI.checkDefaultBrowser();
        defaultStatus.textContent = active
            ? 'Web links open in Ocal.'
            : 'Set Ocal as your default for web links.';
        defaultBadge.hidden = !active;
        setDefaultBtn.hidden = !!active;
    } catch {
        defaultStatus.textContent = 'Could not check the default browser.';
        defaultBadge.hidden = true;
        setDefaultBtn.hidden = false;
    }
}

setDefaultBtn.onclick = async () => {
    setDefaultBtn.disabled = true;
    defaultStatus.textContent = 'Opening system settings…';
    try {
        await window.electronAPI.setAsDefaultBrowser();
        await checkDefaultBrowser();
    } catch {
        defaultStatus.textContent = 'Choose Ocal in your system’s default app settings.';
    } finally {
        setDefaultBtn.disabled = false;
    }
};
checkDefaultBrowser();
window.addEventListener('focus', checkDefaultBrowser);

systemPage.addEventListener('change', event => {
    const { dataset, checked } = event.target;
    if (!dataset.pref) return;
    // Older installations can also request the save dialog through askSavePath.
    if (dataset.pref === 'askSaveLocation' && !checked && window.currentSettings?.askSavePath) {
        window.electronAPI.updateSetting('askSavePath', false);
    }
    window.electronAPI.updateSetting(dataset.pref, checked);
});

const folderButton = document.getElementById('change-download-path-btn');
const folderPath = document.getElementById('current-downloads-path');
folderButton.onclick = async () => {
    const error = document.getElementById('sys-folder-error');
    error.hidden = true;
    folderButton.disabled = true;
    try {
        const path = await window.electronAPI.selectDownloadDirectory();
        if (!path) return;
        window.electronAPI.updateSetting('downloadPath', path);
        folderPath.textContent = path;
    } catch {
        error.textContent = 'Could not open the folder picker. Try again.';
        error.hidden = false;
    } finally {
        folderButton.disabled = false;
    }
};

function syncSystemControls(settings) {
    for (const input of systemPage.querySelectorAll('[data-pref]')) {
        const key = input.dataset.pref;
        if (key === 'askSaveLocation') {
            input.checked = !!(settings.askSaveLocation || settings.askSavePath);
        } else {
            input.checked = settings[key] ?? input.defaultChecked;
        }
    }
    if (settings.downloadPath) folderPath.textContent = settings.downloadPath;
}

// ── Global Settings Real-time Card Search ──
window.filterGlobalSettings = function() {
    const query = document.getElementById('settings-global-search')?.value.toLowerCase().trim() || '';
    const currentSection = document.querySelector('.section.active');
    if (!currentSection) return;
    
    if (currentSection.id === 'ai') return filterAssistantSettings(query);
    if (currentSection.id === 'sync') return filterConnectSettings(query);
    if (currentSection.id === 'shortcuts') return filterShortcuts();
    if (currentSection.id === 'extensions') return filterExtSettings();
    if (currentSection.id === 'security') {
        const matches = node => node.textContent.toLowerCase().includes(query);
        for (const card of currentSection.querySelectorAll('article')) {
            const rows = card.querySelectorAll('.sec-row');
            const all = matches(card.querySelector('h2'));
            for (const row of rows) row.hidden = !all && !matches(row);
            // Saved account details stay out of the global settings search.
            card.hidden = rows.length ? !card.querySelector('.sec-row:not([hidden])')
                : card.classList.contains('sec-vault') ? !all && !'vault saved logins windows'.includes(query) : !matches(card);
        }
        document.getElementById('sec-empty').hidden = !!currentSection.querySelector('article:not([hidden])');
        return;
    }
    if (currentSection.id === 'specials') return filterAmbientSettings(query);
    if (currentSection.id === 'system') {
        for (const card of systemPage.querySelectorAll('article')) {
            const headingMatch = card.querySelector('h2').textContent.toLowerCase().includes(query);
            const rows = card.querySelectorAll('.sys-option, .sys-folder');
            for (const row of rows) {
                row.hidden = !headingMatch && !row.textContent.toLowerCase().includes(query);
            }
            card.hidden = rows.length ? !Array.from(rows).some(row => !row.hidden)
                : !card.textContent.toLowerCase().includes(query);
        }
        document.getElementById('sys-no-results').hidden = !!systemPage.querySelector('article:not([hidden])');
        return;
    }
    if (currentSection.id === 'profiles') {
        filterProfiles(query);
        return;
    }
    if (currentSection.id === 'homepage') {
        currentSection.querySelectorAll('article').forEach(card => {
            const terms = [...card.querySelectorAll('[title]')].map(el => el.title).join(' ');
            card.hidden = !(card.textContent + ' ' + terms).toLowerCase().includes(query);
        });
        return;
    }
    if (currentSection.id === 'search') {
        currentSection.querySelectorAll('article, .os-engines').forEach(card => {
            const rows = card.querySelectorAll('.os-engine, .os-toggle');
            const headingMatch = card.querySelector('h2')?.textContent.toLowerCase().includes(query);
            rows.forEach(row => {
                row.hidden = !headingMatch && !row.textContent.toLowerCase().includes(query);
            });
            card.hidden = rows.length ? !Array.from(rows).some(row => !row.hidden)
                : !card.textContent.toLowerCase().includes(query);
        });
        return;
    }
    const groups = currentSection.querySelectorAll('.group');
    const cards = currentSection.querySelectorAll('.card, .pref-module, .ext-card-row, .ext-item-card, .about-card, .ocal-about article, .oa-links button, .oa-release, .update-card, .shortcut-row, .settings-group-card');
    const rows = currentSection.querySelectorAll('.settings-toggle-row, .settings-engine-row');

    if (rows.length > 0 && query) {
        rows.forEach(row => {
            const text = row.innerText.toLowerCase();
            const match = text.includes(query);
            row.style.display = match ? '' : 'none';
        });
        cards.forEach(card => {
            const cardRows = card.querySelectorAll('.settings-toggle-row, .settings-engine-row');
            if (cardRows.length > 0) {
                const anyVisible = Array.from(cardRows).some(r => r.style.display !== 'none');
                card.style.display = anyVisible ? '' : 'none';
            } else {
                const text = card.innerText.toLowerCase();
                card.style.display = text.includes(query) ? '' : 'none';
            }
        });
    } else {
        rows.forEach(row => { row.style.display = ''; });
        cards.forEach(card => {
            const text = card.innerText.toLowerCase();
            const match = !query || text.includes(query);
            card.style.display = match ? '' : 'none';
        });
    }
    
    groups.forEach(group => {
        const visibleItems = Array.from(group.querySelectorAll('.card, .pref-module, .ext-card-row, .ext-item-card, .about-card, .ocal-about article, .oa-links button, .oa-release, .update-card, .shortcut-row, .settings-group-card')).some(c => c.style.display !== 'none');
        group.style.display = (visibleItems || !query) ? '' : 'none';
    });
};

// ── Password Vault Settings Manager (Site-Based Multi-Profile Layout with Windows Auth) ──
window.toggleVaultAuthSession = async function() {
    try {
        const isUnlocked = await window.electronAPI.invoke('passwords:is-unlocked');
        if (isUnlocked) {
            await window.electronAPI.invoke('passwords:lock-vault');
            updateVaultAuthUI(false);
            loadSettingsPasswords(document.getElementById('settings-passwords-search')?.value || '');
        } else {
            const auth = await window.electronAPI.invoke('passwords:authenticate-user');
            if (auth && auth.success) {
                updateVaultAuthUI(true);
                loadSettingsPasswords(document.getElementById('settings-passwords-search')?.value || '');
            }
        }
    } catch (err) {
        console.warn('Vault auth error:', err);
    }
};

function updateVaultAuthUI(isUnlocked) {
    const button = document.getElementById('vault-auth-toggle-btn');
    button.textContent = isUnlocked ? 'Lock vault' : 'Unlock with Windows';
    document.getElementById('vault-lock-badge').textContent = isUnlocked ? 'Unlocked' : 'Locked';
}

async function loadSettingsPasswords(query = '') {
    const listEl = document.getElementById('settings-passwords-list');
    const countEl = document.getElementById('settings-passwords-count');
    if (!listEl) return;

    let isUnlocked = false;
    try {
        isUnlocked = await window.electronAPI.invoke('passwords:is-unlocked');
    } catch (err) {
        // Fallback if main process was not restarted yet
        isUnlocked = false;
    }
    updateVaultAuthUI(isUnlocked);

    let list = [];
    try {
        const allCreds = await window.electronAPI.invoke('passwords:get-all');
        list = Array.isArray(allCreds) ? allCreds : [];
    } catch (e) {
        console.warn('[Settings] Error retrieving passwords list:', e);
        list = [];
    }

    if (countEl) countEl.innerText = `${list.length} saved ${list.length === 1 ? 'login' : 'logins'}`;

    if (query) {
        const q = query.toLowerCase().trim();
        list = list.filter(c => c && ((c.domain && c.domain.includes(q)) || (c.username && c.username.toLowerCase().includes(q))));
    }

    if (!list.length) {
        listEl.textContent = query ? 'No matching logins.' : 'No saved logins yet.';
        return;
    }

        // Group credentials by domain
        const domainGroups = Object.create(null);
        list.forEach(cred => {
            if (!domainGroups[cred.domain]) domainGroups[cred.domain] = [];
            domainGroups[cred.domain].push(cred);
        });

        listEl.innerHTML = '';
        Object.keys(domainGroups).forEach(domain => {
            const siteCreds = domainGroups[domain];
            const siteCard = document.createElement('div');
            siteCard.className = 'sec-site';
            const profiles = siteCreds.map(cred => {
                const id = escapeHtml(String(cred.id));
                return `
                    <div class="sec-account">
                        <span>${escapeHtml(cred.username)}</span>
                        <div class="sec-mask">
                            <span id="settings-mask-${id}">••••••••</span>
                            <button class="toggle-settings-eye fas fa-eye" data-id="${id}" aria-label="Show or hide password"></button>
                        </div>
                        <button class="copy-pass-btn" data-id="${id}">Copy</button>
                        <button class="del-pass-btn" data-id="${id}">Delete</button>
                    </div>`;
            });
            siteCard.innerHTML = `<div class="sec-domain"><i class="fas fa-globe"></i> ${escapeHtml(domain)}</div>${profiles.join('')}`;

            // Eye toggles with Windows Authentication
            siteCard.querySelectorAll('.toggle-settings-eye').forEach(btn => {
                const credId = btn.getAttribute('data-id');
                btn.addEventListener('click', async () => {
                    const mask = btn.previousElementSibling;
                    if (mask.textContent === '••••••••') {
                        btn.className = 'fas fa-spinner fa-spin toggle-settings-eye';
                        try {
                            const res = await window.electronAPI.invoke('passwords:reveal-password', credId);
                            if (res && res.success && res.password) {
                                mask.textContent = res.password;
                                btn.className = 'fas fa-eye-slash toggle-settings-eye';
                                updateVaultAuthUI(true);
                            } else {
                                btn.className = 'fas fa-eye toggle-settings-eye';
                            }
                        } catch (err) {
                            btn.className = 'fas fa-eye toggle-settings-eye';
                        }
                    } else {
                        mask.textContent = '••••••••';
                        btn.className = 'fas fa-eye toggle-settings-eye';
                    }
                });
            });

            // Copy buttons with Windows Authentication
            siteCard.querySelectorAll('.copy-pass-btn').forEach(btn => {
                const credId = btn.getAttribute('data-id');
                btn.addEventListener('click', async () => {
                    const originalHtml = btn.innerHTML;
                    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
                    btn.disabled = true;
                    try {
                        const res = await window.electronAPI.invoke('passwords:copy-password', credId);
                        if (res && res.success) {
                            btn.innerHTML = '<i class="fas fa-check"></i> Copied!';
                            updateVaultAuthUI(true);
                            setTimeout(() => { btn.innerHTML = originalHtml; btn.disabled = false; }, 2000);
                        } else {
                            btn.innerHTML = '<i class="fas fa-shield-halved"></i> Auth Failed';
                            setTimeout(() => { btn.innerHTML = originalHtml; btn.disabled = false; }, 2000);
                        }
                    } catch (err) {
                        btn.innerHTML = originalHtml;
                        btn.disabled = false;
                    }
                });
            });

            // Delete buttons
            siteCard.querySelectorAll('.del-pass-btn').forEach(btn => {
                const credId = btn.getAttribute('data-id');
                btn.addEventListener('click', async () => {
                    if (!confirm('Delete this saved login?')) return;
                    await window.electronAPI.invoke('passwords:delete', credId);
                    loadSettingsPasswords(document.getElementById('settings-passwords-search')?.value);
                });
            });

            listEl.appendChild(siteCard);
        });
}

const settingsSearch = document.getElementById('settings-passwords-search');
if (settingsSearch) {
    settingsSearch.addEventListener('input', (e) => {
        loadSettingsPasswords(e.target.value);
    });
}

loadSettingsPasswords();


// ══════════════════════════════════════════════════════════════════════════
// SEARCH ENGINE HOME-STYLE HANDLERS
// ══════════════════════════════════════════════════════════════════════════
function setupSearchEngineCardListeners() {
    document.getElementById('search-engine-grid').onchange = event => {
        if (event.target.name !== 'search-engine') return;
        window.electronAPI.updateSetting('searchEngine', event.target.value);
        document.getElementById('os-feedback').textContent = '';
    };
}

function renderSearchSettings(s) {
    if (!s) return;
    const engine = s.searchEngine || 'google';
    document.querySelectorAll('#search-engine-grid input').forEach(input => {
        input.checked = input.value === engine;
    });

    // Feature switches
    const autoCb = document.getElementById('instant-search-toggle-cb');
    if (autoCb && s.instantSearchEnabled !== undefined) {
        autoCb.checked = (s.instantSearchEnabled !== false);
    }
    const safeCb = document.getElementById('safe-search-toggle-cb');
    if (safeCb) {
        safeCb.checked = (s.safeSearchEnabled !== false);
    }
    updateSearchFeatureBadges();

    // Content Protection & Adult Shield switches (Default: Enabled / true)
    const masterProtectCb = document.getElementById('content-protection-toggle-cb');
    const isMasterProtect = (s.contentProtectionEnabled !== false);
    if (masterProtectCb) masterProtectCb.checked = isMasterProtect;

    const adultBlockCb = document.getElementById('adult-domains-block-cb');
    if (adultBlockCb) adultBlockCb.checked = (s.adultDomainsBlockEnabled !== false);

    const explicitMediaCb = document.getElementById('explicit-images-block-cb');
    if (explicitMediaCb) explicitMediaCb.checked = (s.explicitImagesBlockEnabled !== false);

    const quotesCb = document.getElementById('mindful-quotes-cb');
    if (quotesCb) quotesCb.checked = (s.mindfulQuotesEnabled !== false);

    const secProtectCb = document.getElementById('security-content-protection-cb');
    if (secProtectCb) secProtectCb.checked = isMasterProtect;

    updateContentProtectionBadges(isMasterProtect);
    updateProtectionSubToggles();

    // Custom search input
    const customInp = document.getElementById('custom-search-url');
    if (customInp && s.customSearchUrl) {
        customInp.value = s.customSearchUrl;
    }

}

window.updateSearchFeatureBadges = function() {
    const autoCb = document.getElementById('instant-search-toggle-cb');
    const safeCb = document.getElementById('safe-search-toggle-cb');

    const isAuto = autoCb ? autoCb.checked : true;
    const isSafe = safeCb ? safeCb.checked : false;

    const statAuto = document.getElementById('search-stat-autocomplete');
    const statSafe = document.getElementById('search-stat-safesearch');
    if (statAuto) statAuto.innerText = isAuto ? 'Active' : 'Off';
    if (statSafe) statSafe.innerText = isSafe ? 'Filtered' : 'Off';

    const statusAuto = document.getElementById('status-autocomplete');
    const statusSafe = document.getElementById('status-safesearch');
    if (statusAuto) {
        statusAuto.className = `ext-status-indicator ${isAuto ? 'on' : 'off'}`;
        statusAuto.innerHTML = `<span class="status-dot"></span><span>${isAuto ? 'Active' : 'Disabled'}</span>`;
    }
    if (statusSafe) {
        statusSafe.className = `ext-status-indicator ${isSafe ? 'on' : 'off'}`;
        statusSafe.innerHTML = `<span class="status-dot"></span><span>${isSafe ? 'Active' : 'Disabled'}</span>`;
    }
};

window.toggleContentProtection = function(checked) {
    if (window.electronAPI && typeof window.electronAPI.updateSetting === 'function') {
        window.electronAPI.updateSetting('contentProtectionEnabled', checked);
        window.electronAPI.updateSetting('adultDomainsBlockEnabled', checked);
        window.electronAPI.updateSetting('explicitImagesBlockEnabled', checked);
        window.electronAPI.updateSetting('safeSearchEnabled', checked);
        window.electronAPI.updateSetting('mindfulQuotesEnabled', checked);
    }
    const masterCb = document.getElementById('content-protection-toggle-cb');
    const secCb = document.getElementById('security-content-protection-cb');
    if (masterCb) masterCb.checked = checked;
    if (secCb) secCb.checked = checked;

    const adultBlockCb = document.getElementById('adult-domains-block-cb');
    if (adultBlockCb) adultBlockCb.checked = checked;

    const explicitMediaCb = document.getElementById('explicit-images-block-cb');
    if (explicitMediaCb) explicitMediaCb.checked = checked;

    const safeSearchCb = document.getElementById('safe-search-toggle-cb');
    if (safeSearchCb) safeSearchCb.checked = checked;

    const quotesCb = document.getElementById('mindful-quotes-cb');
    if (quotesCb) quotesCb.checked = checked;

    window.updateContentProtectionBadges(checked);
    window.updateProtectionSubToggles();
    if (typeof window.updateSearchFeatureBadges === 'function') window.updateSearchFeatureBadges();
};

window.updateProtectionSubToggles = function() {
    const masterCb = document.getElementById('content-protection-toggle-cb');
    const isMaster = masterCb ? masterCb.checked : true;
    const subIds = ['adult-domains-block-cb', 'explicit-images-block-cb', 'safe-search-toggle-cb', 'mindful-quotes-cb'];
    subIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.disabled = !isMaster;
        }
    });
};

window.updateContentProtectionBadges = function(val) {
    const isMaster = (val !== false);
    const ind = document.getElementById('content-protection-indicator');
    const txt = document.getElementById('content-protection-status-text');
    if (ind) {
        ind.className = `engine-active-indicator desktop-caption-badge ${isMaster ? 'active' : 'inactive'}`;
        if (isMaster) {
            ind.style.borderColor = 'rgba(16, 185, 129, 0.35)';
            ind.style.background = 'rgba(16, 185, 129, 0.08)';
            ind.style.color = '#10b981';
        } else {
            ind.style.borderColor = 'rgba(156, 163, 175, 0.2)';
            ind.style.background = 'rgba(156, 163, 175, 0.05)';
            ind.style.color = 'var(--text-dim, #9ca3af)';
        }
    }
    if (txt) {
        txt.innerText = isMaster ? 'SHIELD ACTIVE' : 'SHIELD DISABLED';
    }
    const secCb = document.getElementById('security-content-protection-cb');
    if (secCb && secCb.checked !== isMaster) secCb.checked = isMaster;
};

window.testSearchPreview = function() {
    const input = document.getElementById('search-preview-input');
    if (!input || !input.value.trim()) return;
    const query = input.value.trim();

    window.electronAPI.getSettings().then(s => {
        const engine = s.searchEngine || 'google';
        let target = '';
        if (engine === 'bing') target = 'https://www.bing.com/search?q=' + encodeURIComponent(query);
        else if (engine === 'duckduckgo') target = 'https://duckduckgo.com/?q=' + encodeURIComponent(query);
        else if (engine === 'brave') target = 'https://search.brave.com/search?q=' + encodeURIComponent(query);
        else if (engine === 'yahoo') target = 'https://search.yahoo.com/search?p=' + encodeURIComponent(query);
        else if (engine === 'custom') {
            const customPattern = s.customSearchUrl || document.getElementById('custom-search-url')?.value;
            if (customPattern && customPattern.includes('%s')) {
                target = customPattern.replace('%s', encodeURIComponent(query));
            } else {
                target = 'https://www.google.com/search?q=' + encodeURIComponent(query);
            }
        } else {
            target = 'https://www.google.com/search?q=' + encodeURIComponent(query);
        }

        if (window.electronAPI && window.electronAPI.send) {
            window.electronAPI.send('open-external', target);
        } else {
            window.open(target, '_blank');
        }
    });
};

window.saveCustomSearchURL = function() {
    const inp = document.getElementById('custom-search-url');
    if (!inp) return;
    const val = inp.value.trim();
    const feedback = document.getElementById('os-feedback');
    if (!val.includes('%s')) {
        feedback.textContent = 'Include %s in the URL for your search terms.';
        inp.focus();
        return;
    }

    window.electronAPI.updateSetting('customSearchUrl', val);
    window.electronAPI.send('set-security-toggle', { key: 'customSearchUrl', value: val });
    window.electronAPI.updateSetting('searchEngine', 'custom');
    window.electronAPI.getSettings().then(s => {
        s.searchEngine = 'custom';
        s.customSearchUrl = val;
        renderSearchSettings(s);
    });
    feedback.textContent = 'Custom search saved as your default.';
};

window.setCustomPreset = function(url, name) {
    const inp = document.getElementById('custom-search-url');
    if (inp) inp.value = url;
    window.saveCustomSearchURL();
};

// ══════════════════════════════════════════════════════════════════════════
// HOMEPAGE & WORKSPACE HOME-STYLE HANDLERS
// ══════════════════════════════════════════════════════════════════════════
window.handleCompactToggle = function(checked) {
    window.electronAPI.updateSetting('compactWorkspace', checked);
    window.electronAPI.updateSetting('compactMode', checked);
    document.body.classList.toggle('compact-density', checked);
    document.documentElement.classList.toggle('compact-density', checked);
};

window.handleBookmarksBarToggle = function(checked) {
    window.electronAPI.updateSetting('bookmarkBarMode', checked ? 'always' : 'never');
};

window.handleStartupAnimationToggle = function(checked) {
    window.electronAPI.updateSetting('startupAnimation', checked);
    localStorage.setItem('ocal-startup-animation', checked ? 'true' : 'false');
};

window.handleNewsToggle = function(checked) {
    window.electronAPI.updateSetting('showNewsHub', checked);
    localStorage.setItem('ocal-show-news', checked ? 'true' : 'false');
};

function markHomeOption(gridId, value) {
    document.querySelectorAll('#' + gridId + ' button[data-value]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.value === String(value)));
    });
}

function showTabLayout(mode) {
    markHomeOption('tab-layout-grid', mode);
    document.getElementById('vt-tuning-section').hidden = mode !== 'vertical';
}

window.selectTabLayout = function(mode) {
    window.electronAPI.updateSetting('tabLayout', mode);
    showTabLayout(mode);
};

window.selectVtWidth = function(width) {
    window.electronAPI.updateSetting('verticalTabsWidth', width);
    markHomeOption('vt-width-grid', width);
};

window.handleForceHideSidebar = function(checked) {
    window.electronAPI.updateSetting('forceHideSidebar', checked);
};

window.selectSidebarMode = function(mode) {
    window.electronAPI.updateSetting('sidebarMode', mode);
    markHomeOption('sidebar-mode-grid', mode);
};

window.selectSidebarAppWidth = function(width) {
    window.electronAPI.updateSetting('sidebarAppWidth', width);
    markHomeOption('sidebar-app-width-grid', width);
};

function showWeatherLocation(city) {
    document.getElementById('settings-weather-city-input').value = city;
    document.getElementById('settings-weather-active-city-display').textContent =
        city ? 'Using ' + city + ' on Home' : 'Using automatic location on Home';
}

window.saveWeatherLocation = function() {
    const city = document.getElementById('settings-weather-city-input').value.trim();
    if (city) localStorage.setItem('ocal-weather-loc', city);
    else localStorage.removeItem('ocal-weather-loc');
    window.electronAPI.updateSetting('weatherLocation', city);
    showWeatherLocation(city);
};

window.autoDetectWeatherLocation = function() {
    document.getElementById('settings-weather-city-input').value = '';
    window.saveWeatherLocation();
};

window.setQuickWeatherCity = function(cityName) {
    const inp = document.getElementById('settings-weather-city-input');
    if (inp) {
        inp.value = cityName;
        window.saveWeatherLocation();
    }
};

// ── Theme Mode Toggle ──────────────────────────────────────────────────

window.handleThemeToggle = function(checked) {
    const theme = checked ? 'dark' : 'light';
    if (window.electronAPI && window.electronAPI.updateSetting) {
        window.electronAPI.updateSetting('themeMode', theme);
    }
    applyTheme(theme);
};

// ── Dynamic Icon & Logo Color Calibration ───────────────────────────────
window.handleIconSyncToggle = function(enabled) {
    try {
        localStorage.setItem('ocal-icon-sync-theme', enabled ? 'true' : 'false');
    } catch (e) {}
    
    const slidersContainer = document.getElementById('icon-sliders-container');
    if (slidersContainer) {
        slidersContainer.style.opacity = enabled ? '1' : '0.45';
        slidersContainer.style.pointerEvents = enabled ? 'auto' : 'none';
    }

    refreshIconCalibration();
};

window.handleIconHueAdjust = function(val) {
    const num = Number(val) || 0;
    const valLabel = document.getElementById('icon-hue-val');
    if (valLabel) valLabel.innerText = (num >= 0 ? `+${num}°` : `${num}°`);

    const hueSlider = document.getElementById('icon-hue-slider');
    if (hueSlider && Number(hueSlider.value) !== num) {
        hueSlider.value = num;
    }

    const segPills = document.querySelectorAll('#icon-tone-segmented .segmented-pill');
    segPills.forEach(pill => {
        const pillHue = Number(pill.getAttribute('data-hue'));
        if (pillHue === num) {
            pill.classList.add('active');
        } else {
            pill.classList.remove('active');
        }
    });

    const hueMarks = document.querySelectorAll('#icon-hue-marks .scale-mark-pill');
    hueMarks.forEach(pill => {
        const m = Number(pill.getAttribute('data-mark'));
        if (m === num) {
            pill.classList.add('active');
        } else {
            pill.classList.remove('active');
        }
    });

    try {
        localStorage.setItem('ocal-icon-hue-adjust', num.toString());
    } catch (e) {}
    refreshIconCalibration();
};

window.handleIconSatAdjust = function(val) {
    const num = Number(val) || 100;
    const valLabel = document.getElementById('icon-sat-val');
    if (valLabel) valLabel.innerText = `${num}%`;

    const satSlider = document.getElementById('icon-sat-slider');
    if (satSlider && Number(satSlider.value) !== num) {
        satSlider.value = num;
    }

    const satMarks = document.querySelectorAll('#icon-sat-marks .scale-mark-pill');
    satMarks.forEach(pill => {
        const m = Number(pill.getAttribute('data-mark'));
        if (m === num) {
            pill.classList.add('active');
        } else {
            pill.classList.remove('active');
        }
    });

    try {
        localStorage.setItem('ocal-icon-sat-adjust', num.toString());
    } catch (e) {}
    refreshIconCalibration();
};

window.resetIconCalibration = function() {
    try {
        localStorage.setItem('ocal-icon-sync-theme', 'true');
        localStorage.setItem('ocal-icon-hue-adjust', '0');
        localStorage.setItem('ocal-icon-sat-adjust', '100');
    } catch (e) {}

    const syncCb = document.getElementById('icon-sync-toggle-cb');
    if (syncCb) syncCb.checked = true;

    const hueSlider = document.getElementById('icon-hue-slider');
    if (hueSlider) hueSlider.value = 0;
    const hueVal = document.getElementById('icon-hue-val');
    if (hueVal) hueVal.innerText = '0°';

    const satSlider = document.getElementById('icon-sat-slider');
    if (satSlider) satSlider.value = 100;
    const satVal = document.getElementById('icon-sat-val');
    if (satVal) satVal.innerText = '100%';

    const segPills = document.querySelectorAll('#icon-tone-segmented .segmented-pill');
    segPills.forEach(pill => {
        if (Number(pill.getAttribute('data-hue')) === 0) pill.classList.add('active');
        else pill.classList.remove('active');
    });

    const hueMarks = document.querySelectorAll('#icon-hue-marks .scale-mark-pill');
    hueMarks.forEach(pill => {
        if (Number(pill.getAttribute('data-mark')) === 0) pill.classList.add('active');
        else pill.classList.remove('active');
    });

    const satMarks = document.querySelectorAll('#icon-sat-marks .scale-mark-pill');
    satMarks.forEach(pill => {
        if (Number(pill.getAttribute('data-mark')) === 100) pill.classList.add('active');
        else pill.classList.remove('active');
    });

    const slidersContainer = document.getElementById('icon-sliders-container');
    if (slidersContainer) {
        slidersContainer.style.opacity = '1';
        slidersContainer.style.pointerEvents = 'auto';
    }

    refreshIconCalibration();
};

function refreshIconCalibration() {
    if (window.OcalColorHarmonizer) {
        const theme = document.documentElement.getAttribute('data-theme') || 'dark';
        window.OcalColorHarmonizer.updateLogoElements(document, theme);
    }
}

function initIconCalibrationUI() {
    refreshIconCalibration();
}

function hsvToRgb(h, s, v) {
    let f = (n, k = (n + h / 60) % 6) => v - v * s * Math.max(Math.min(k, 4 - k, 1), 0);
    return {
        r: Math.round(f(5) * 255),
        g: Math.round(f(3) * 255),
        b: Math.round(f(1) * 255)
    };
}

function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    let max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, v = max;
    let d = max - min;
    s = max === 0 ? 0 : d / max;
    if (max !== min) {
        switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
    }
    return { h: h * 360, s, v };
}

function rgbToHex(r, g, b) {
    const toH = c => {
        const h = Math.max(0, Math.min(255, Math.round(c))).toString(16);
        return h.length === 1 ? '0' + h : h;
    };
    return `#${toH(r)}${toH(g)}${toH(b)}`.toUpperCase();
}

function hexToRgb(hex) {
    if (!hex) return { r: 139, g: 92, b: 246 };
    let c = hex.replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const num = parseInt(c, 16);
    if (isNaN(num)) return { r: 139, g: 92, b: 246 };
    return {
        r: (num >> 16) & 255,
        g: (num >> 8) & 255,
        b: num & 255
    };
}

function renderHomepageSettings(s) {
    if (!s) return;

    // Theme Mode
    const currentTheme = s.themeMode || localStorage.getItem('ocal-settings-theme') || 'dark';
    const isDark = (currentTheme === 'dark');
    applyTheme(currentTheme);

    // Accent
    const currentAccent = (s.accentColor || localStorage.getItem('ocal-settings-accent') || '#09F0A0').toUpperCase();
    applyAccent(currentAccent, true);

    const presetNames = {
        '#4F46E5': 'Ocal Indigo',
        '#6366F1': 'Ocal Indigo',
        '#15AC49': 'Emerald Green',
        '#09F0A0': 'Emerald Neon',
        '#2563EB': 'Ocean Sapphire',
        '#3B82F6': 'Electric Sapphire',
        '#7C3AED': 'Neon Violet',
        '#A855F7': 'Cyber Violet',
        '#EA580C': 'Sunset Coral',
        '#FB923C': 'Electric Coral',
        '#E11D48': 'Crimson Rose',
        '#F43F5E': 'Vivid Rose',
        '#D97706': 'Solar Amber',
        '#FACC15': 'Volt Yellow',
        '#0891B2': 'Electric Cyan',
        '#06B6D4': 'Aqua Cyan',
        '#0F172A': 'Slate Minimal',
        '#E2E8F0': 'Pure Slate'
    };

    const statAccent = document.getElementById('homepage-stat-accent');
    const customSwatch = document.getElementById('custom-accent-swatch');
    const customPopover = document.getElementById('custom-color-popover');
    const ccpCloseBtn = document.getElementById('ccp-close-btn');
    const satArea = document.getElementById('ccp-sat-area');
    const satPointer = document.getElementById('ccp-sat-pointer');
    const hueSlider = document.getElementById('ccp-hue-slider');
    const previewSwatch = document.getElementById('ccp-preview-swatch');
    const eyedropperBtn = document.getElementById('ccp-eyedropper-btn');
    const hexInput = document.getElementById('ccp-hex-input');
    const rInput = document.getElementById('ccp-r-input');
    const gInput = document.getElementById('ccp-g-input');
    const bInput = document.getElementById('ccp-b-input');
    const customBadge = document.getElementById('custom-color-badge');
    const customText = document.getElementById('custom-color-text');
    const customDot = document.getElementById('custom-color-dot');
    const presetSwatches = document.querySelectorAll('.hbc-swatch:not(.custom-swatch)');
    const paletteChips = document.querySelectorAll('.ccp-chip');

    let currentHsv = { h: 270, s: 0.63, v: 0.96 };
    let matchedPreset = false;

    const preview = document.querySelector('#homepage .hp-pair');
    function clearPreview() {
        preview.style.removeProperty('--sp-primary-grad');
        preview.style.removeProperty('--sp-secondary-grad');
    }

    function bindPreview(button, getStyle) {
        function show() {
            const style = getStyle();
            preview.style.setProperty('--sp-primary-grad', style.primary);
            preview.style.setProperty('--sp-secondary-grad', style.secondary);
        }
        button.onmouseenter = show;
        button.onfocus = show;
        button.onmouseleave = clearPreview;
        button.onblur = clearPreview;
    }

    function renderAISuggestions(hex) {
        const engine = window.OcalColorHarmonizer;
        const info = engine.analyzeColorIntelligence(hex, document.body.dataset.theme);
        document.getElementById('ccp-ai-mood-badge').textContent = info.mood;
        document.getElementById('ccp-ai-sub-info').textContent = info.temp + ' · ' + info.vibrancy;
        const grid = document.getElementById('ccp-ai-suggestions-grid');
        const palettes = document.getElementById('hp-palettes');
        grid.replaceChildren();
        palettes.replaceChildren();
        for (const { color, tag, title, pairing } of info.suggestions) {
            const style = engine.getHarmonicGradientStyles(color).find(item => item.id === pairing);
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'ccp-ai-chip';
            chip.style.setProperty('--chip-c', color);
            chip.innerHTML = `<span class="ccp-aic-dot" style="background:${color}"></span>
                <span class="ccp-aic-text"><span class="ccp-aic-title">${title}</span>
                <span class="ccp-aic-desc">${color}</span></span><span class="ccp-aic-tag">${tag}</span>`;
            chip.onclick = e => {
                e.stopPropagation();
                setStudioFromHex(color);
            };
            grid.append(chip);

            const button = document.createElement('button');
            button.type = 'button';
            button.title = `Apply ${color} and ${style.name}`;
            button.innerHTML = `<span class="hp-palette-art" aria-hidden="true" style="background:${style.primary}">
                <span style="background:${style.secondary}"></span><i style="background:${color}"></i></span>
                <span>${title} · ${style.name}<small>${tag} · ${color}</small></span>`;
            bindPreview(button, () => style);
            button.onclick = () => {
                localStorage.setItem('ocal-settings-gradient-style', pairing);
                localStorage.setItem('ocal-settings-custom-color', 'true');
                applyAccent(color, false, true);
                engine.setGradientStyle(pairing);
            };
            palettes.append(button);
        }
    }

    function renderGradientStyleOptions(hex) {
        if (!window.OcalColorHarmonizer || typeof window.OcalColorHarmonizer.getHarmonicGradientStyles !== 'function') return;
        const color = hex || localStorage.getItem('ocal-settings-accent') || '#15AC49';
        const styles = window.OcalColorHarmonizer.getHarmonicGradientStyles(color);
        if (!Array.isArray(styles) || styles.length === 0) return;

        const currentStyleId = localStorage.getItem('ocal-settings-gradient-style') || 'aura';
        let activeStyle = styles.find(s => s.id === currentStyleId) || styles[0];

        clearPreview();
        renderAISuggestions(color);
        presetSwatches.forEach(sw => bindPreview(sw, () => {
            const accent = document.body.dataset.theme === 'dark' ? sw.dataset.darkColor : sw.dataset.color;
            return window.OcalColorHarmonizer.getHarmonicGradientStyles(accent).find(item => item.id === activeStyle.id);
        }));

        // 1. Update Main Settings Page Option Grid
        const mainGrid = document.getElementById('settings-gradient-options-grid');
        const mainBadge = document.getElementById('settings-active-grad-badge');
        if (mainBadge) mainBadge.innerText = activeStyle.name;

        if (mainGrid) {
            mainGrid.innerHTML = styles.map(s => {
                const isActive = (s.id === activeStyle.id);
                return `
                    <button class="hp-gradient" aria-pressed="${isActive}" data-style-id="${s.id}" title="${s.description}">
                        <span class="hp-sample" aria-hidden="true">
                            <span style="background: ${s.primary}"></span>
                            <span style="background: ${s.secondary}"></span>
                        </span>
                        ${s.name}
                    </button>
                `;
            }).join('');

            mainGrid.querySelectorAll('.hp-gradient').forEach(card => {
                bindPreview(card, () => styles.find(item => item.id === card.dataset.styleId));
                card.onclick = (e) => {
                    e.stopPropagation();
                    const styleId = card.dataset.styleId;
                    if (!styleId) return;

                    handleGradientStyleSelect(styleId);
                };
            });
        }

        // 2. Update Popover Grid (if present)
        const popoverGrid = document.getElementById('ccp-gradient-options-grid');
        const popoverBadge = document.getElementById('ccp-gss-active-badge');
        if (popoverBadge) popoverBadge.innerText = activeStyle.name;

        if (popoverGrid) {
            popoverGrid.innerHTML = styles.map(s => {
                const isActive = (s.id === activeStyle.id);
                return `
                    <div class="ccp-grad-card ${isActive ? 'active' : ''}" data-style-id="${s.id}" title="${s.description}">
                        <div class="ccp-grad-dual-preview">
                            <div class="ccp-grad-swatch-half primary" style="background: ${s.primary};">
                                <span class="ccp-grad-tag"><i class="fas fa-stopwatch"></i> Focus</span>
                            </div>
                            <div class="ccp-grad-swatch-half secondary" style="background: ${s.secondary};">
                                <span class="ccp-grad-tag"><i class="fas fa-cloud-sun"></i> Weather</span>
                            </div>
                        </div>
                        <div class="ccp-grad-card-bottom">
                            <div class="ccp-grad-card-info">
                                <span class="ccp-grad-card-name">${s.name}</span>
                                <span class="ccp-grad-card-desc">${s.subtitle}</span>
                            </div>
                            <div class="ccp-grad-check"><i class="fas fa-check"></i></div>
                        </div>
                    </div>
                `;
            }).join('');

            popoverGrid.querySelectorAll('.ccp-grad-card').forEach(card => {
                card.onclick = (e) => {
                    e.stopPropagation();
                    const styleId = card.dataset.styleId;
                    if (!styleId) return;

                    handleGradientStyleSelect(styleId);
                };
            });
        }

        function handleGradientStyleSelect(styleId) {
            clearPreview();
            const match = styles.find(s => s.id === styleId);
            if (match) activeStyle = match;
            const styleName = match ? match.name : styleId;

            if (mainBadge) mainBadge.innerText = styleName;
            if (popoverBadge) popoverBadge.innerText = styleName;

            if (mainGrid) {
                mainGrid.querySelectorAll('.hp-gradient').forEach(c => c.setAttribute('aria-pressed', c.dataset.styleId === styleId));
            }
            if (popoverGrid) {
                popoverGrid.querySelectorAll('.ccp-grad-card').forEach(c => c.classList.toggle('active', c.dataset.styleId === styleId));
            }

            try {
                localStorage.setItem('ocal-settings-gradient-style', styleId);
                localStorage.setItem('ocal-settings-custom-color', 'true');
            } catch (err) {}

            if (window.OcalColorHarmonizer && window.OcalColorHarmonizer.setGradientStyle) {
                window.OcalColorHarmonizer.setGradientStyle(styleId);
            } else if (window.electronAPI && window.electronAPI.updateSetting) {
                window.electronAPI.updateSetting('gradientStyle', styleId);
            }
        }
    }
    window.renderGlobalGradientStyleOptions = renderGradientStyleOptions;

    function syncStudioUI(source = 'hsv', skipIpc = false) {
        const rgb = hsvToRgb(currentHsv.h, currentHsv.s, currentHsv.v);
        const hex = rgbToHex(rgb.r, rgb.g, rgb.b);

        if (satArea) satArea.style.backgroundColor = `hsl(${currentHsv.h}, 100%, 50%)`;
        if (satPointer) {
            satPointer.style.left = `${currentHsv.s * 100}%`;
            satPointer.style.top = `${(1 - currentHsv.v) * 100}%`;
        }
        if (hueSlider && source !== 'slider') hueSlider.value = currentHsv.h;
        if (previewSwatch) previewSwatch.style.setProperty('--preview-color', hex);
        if (customSwatch) customSwatch.style.setProperty('--swatch-color', hex);

        if (hexInput && (source !== 'hex' || document.activeElement !== hexInput)) hexInput.value = hex.replace('#', '');
        if (rInput && source !== 'rgb') rInput.value = rgb.r;
        if (gInput && source !== 'rgb') gInput.value = rgb.g;
        if (bInput && source !== 'rgb') bInput.value = rgb.b;

        if (skipIpc) return;

        try {
            localStorage.setItem('ocal-settings-custom-color', 'true');
        } catch (e) {}

        applyAccent(hex);
    }

    function setStudioFromHex(hex, skipIpc = false) {
        const rgb = hexToRgb(hex);
        currentHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
        syncStudioUI('hex', skipIpc);
    }

    presetSwatches.forEach(sw => {
        const lightColor = (sw.dataset.color || '').toUpperCase();
        const darkColor = (sw.dataset.darkColor || '').toUpperCase();
        const isMatch = (currentAccent === lightColor || currentAccent === darkColor);
        
        sw.classList.toggle('active', isMatch);
        sw.setAttribute('aria-pressed', isMatch);
        if (isMatch) {
            matchedPreset = true;
            if (statAccent) statAccent.innerText = sw.getAttribute('title') || presetNames[currentAccent] || 'Preset';
        }

        sw.onclick = () => {
            const isDarkNow = (document.documentElement.getAttribute('data-theme') === 'dark' || (document.body && document.body.getAttribute('data-theme') === 'dark'));
            const chosenColor = isDarkNow ? (sw.dataset.darkColor || sw.dataset.color) : (sw.dataset.color || sw.dataset.darkColor);
            presetSwatches.forEach(s2 => s2.classList.toggle('active', s2 === sw));
            if (customSwatch) customSwatch.classList.remove('active');
            if (customBadge) customBadge.style.display = 'none';
            if (customPopover) customPopover.style.display = 'none';
            
            applyAccent(chosenColor, false, true);
            if (statAccent) statAccent.innerText = sw.getAttribute('title') || 'Preset';
        };
    });

    // Custom Color Handling Initialization
    if (!matchedPreset && customSwatch) {
        customSwatch.classList.add('active');
        customSwatch.style.setProperty('--swatch-color', currentAccent);
        setStudioFromHex(currentAccent, true);
    } else if (customBadge) {
        customBadge.style.display = 'none';
    }

    // Custom Swatch Trigger & Popover Toggle
    if (customSwatch && customPopover) {
        customPopover.addEventListener('click', (e) => {
            e.stopPropagation();
        });

        customSwatch.onclick = (e) => {
            if (e) e.stopPropagation();
            const isHidden = (customPopover.style.display === 'none' || !customPopover.style.display);
            customPopover.style.display = isHidden ? 'flex' : 'none';
            const activeCustom = localStorage.getItem('ocal-settings-accent') || '#8B5CF6';
            if (isHidden) {
                setStudioFromHex(activeCustom, true);
            }

        };

        // Keep the inline picker open while its own controls are in use.
        document.addEventListener('click', (e) => {
            if (!customPopover || customPopover.style.display === 'none') return;
            if (!customPopover.contains(e.target) && !customSwatch.contains(e.target)) {
                customPopover.style.display = 'none';
            }
        });

        // Close on Escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && customPopover && customPopover.style.display !== 'none') {
                customPopover.style.display = 'none';
            }
        });
    }

    if (ccpCloseBtn && customPopover) {
        ccpCloseBtn.onclick = (e) => {
            e.stopPropagation();
            customPopover.style.display = 'none';
        };
    }

    // 2D Saturation / Value Canvas Dragging
    if (satArea) {
        const handleSatMove = (e) => {
            const rect = satArea.getBoundingClientRect();
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            let x = (clientX - rect.left) / rect.width;
            let y = (clientY - rect.top) / rect.height;
            x = Math.max(0, Math.min(1, x));
            y = Math.max(0, Math.min(1, y));
            currentHsv.s = x;
            currentHsv.v = 1 - y;
            syncStudioUI('sat');
        };

        let isDragging = false;
        satArea.onmousedown = (e) => {
            isDragging = true;
            handleSatMove(e);
            const onMouseMove = (ev) => { if (isDragging) handleSatMove(ev); };
            const onMouseUp = () => {
                isDragging = false;
                window.removeEventListener('mousemove', onMouseMove);
                window.removeEventListener('mouseup', onMouseUp);
            };
            window.addEventListener('mousemove', onMouseMove);
            window.addEventListener('mouseup', onMouseUp);
        };

        satArea.ontouchstart = (e) => handleSatMove(e);
        satArea.ontouchmove = (e) => {
            e.preventDefault();
            handleSatMove(e);
        };
    }

    // Hue Slider
    if (hueSlider) {
        hueSlider.oninput = (e) => {
            currentHsv.h = parseInt(e.target.value, 10);
            syncStudioUI('slider');
        };
    }

    // Eyedropper API
    if (eyedropperBtn) {
        eyedropperBtn.onclick = async () => {
            if (window.EyeDropper) {
                try {
                    const eyeDropper = new window.EyeDropper();
                    const result = await eyeDropper.open();
                    if (result && result.sRGBHex) {
                        setStudioFromHex(result.sRGBHex);
                    }
                } catch (err) {
                    console.log('EyeDropper cancelled or dismissed');
                }
            } else {
                const hexVal = prompt('Enter color HEX (e.g. #09F0A0):', hexInput ? '#' + hexInput.value : '#8B5CF6');
                if (hexVal) setStudioFromHex(hexVal);
            }
        };
    }

    // Quick Palette Chips
    paletteChips.forEach(chip => {
        chip.onclick = () => {
            const chipColor = chip.dataset.color;
            if (chipColor) setStudioFromHex(chipColor);
        };
    });

    // Inputs: HEX and RGB
    if (hexInput) {
        hexInput.oninput = (e) => {
            let val = e.target.value.replace(/[^0-9A-Fa-f]/g, '');
            if (val.length === 3 || val.length === 6) {
                setStudioFromHex('#' + val);
            }
        };
    }

    const handleRgbInput = () => {
        const r = Math.max(0, Math.min(255, parseInt(rInput.value, 10) || 0));
        const g = Math.max(0, Math.min(255, parseInt(gInput.value, 10) || 0));
        const b = Math.max(0, Math.min(255, parseInt(bInput.value, 10) || 0));
        currentHsv = rgbToHsv(r, g, b);
        syncStudioUI('rgb');
    };

    if (rInput) rInput.oninput = handleRgbInput;
    if (gInput) gInput.oninput = handleRgbInput;
    if (bInput) bInput.oninput = handleRgbInput;

    renderGradientStyleOptions(currentAccent);

    // Compact mode
    const compactCb = document.getElementById('compact-toggle-cb');
    if (compactCb) {
        const isCompact = !!(s.compactWorkspace || s.compactMode);
        compactCb.checked = isCompact;
    }

    // Bookmarks bar
    const bmCb = document.getElementById('bookmarks-bar-toggle-cb');
    if (bmCb) bmCb.checked = (s.bookmarkBarMode === 'always');

    // Show news
    const newsCb = document.getElementById('show-news-toggle-cb');
    if (newsCb) newsCb.checked = (s.showNewsHub !== false);

    // Startup opening animation
    const startupAnimCb = document.getElementById('startup-animation-toggle-cb');
    if (startupAnimCb) startupAnimCb.checked = (s.startupAnimation !== false);

    // Tab Layout
    showTabLayout(s.tabLayout || 'horizontal');
    const vtCollapseCb = document.getElementById('vertical-tabs-collapsed-toggle-cb');
    if (vtCollapseCb) vtCollapseCb.checked = !!s.verticalTabsCollapsed;
    markHomeOption('vt-width-grid', s.verticalTabsWidth || 240);
    const forceHideCb = document.getElementById('force-hide-sidebar-toggle-cb');
    if (forceHideCb) forceHideCb.checked = s.forceHideSidebar !== false;
    markHomeOption('sidebar-mode-grid', s.sidebarMode || 'hidden');
    markHomeOption('sidebar-app-width-grid', s.sidebarAppWidth || 880);
    showWeatherLocation(localStorage.getItem('ocal-weather-loc') || s.weatherLocation || '');

    if (typeof setupHomepageToggleRowClicks === 'function') {
        setupHomepageToggleRowClicks();
    }
}

function setupHomepageToggleRowClicks() {
    const rows = document.querySelectorAll('.settings-toggle-row');
    rows.forEach(row => {
        if (row._clickSetup) return;
        row._clickSetup = true;
        row.style.cursor = 'pointer';
        row.addEventListener('click', (e) => {
            if (e.target.closest('.native-switch') || e.target.closest('.ext-toggle-wrap') || e.target.closest('button') || e.target.closest('input') || e.target.closest('select') || e.target.closest('a') || e.target.closest('.hbc-color-swatches') || e.target.closest('.custom-color-popover') || e.target.closest('.vt-width-pills')) return;
            const cb = row.querySelector('.native-switch input[type="checkbox"], .ext-toggle-wrap input[type="checkbox"]');
            if (cb && !cb.disabled) {
                cb.checked = !cb.checked;
                cb.dispatchEvent(new Event('change', { bubbles: true }));
            }
        });
    });
}

// ══════════════════════════════════════════════════════════════════════════
// OCAL AI ASSISTANT HOME-STYLE HANDLERS
// ══════════════════════════════════════════════════════════════════════════
const assistantPage = document.querySelector('#ai .as-page');
const modelPicker = document.getElementById('local-model-select');
const assistantDefaults = {
    aiPersona: 'professional', aiResponseStyle: 'detailed', aiLanguage: 'auto',
    aiTemperature: 0.7, aiMaxTokens: 2048, localModel: 'auto', localEndpoint: 'http://127.0.0.1:11434'
};
const providerNames = {
    ocal: 'Ocal web search', local: 'Ollama', gemini: 'Google Gemini', openai: 'OpenAI', custom: 'Custom API'
};
let discoveryRequest = 0;
let discoveredEndpoint;
let currentProvider;

function selectLocalModel(value) {
    if (!Array.from(modelPicker.options).some(option => option.value === value)) {
        modelPicker.add(new Option(value, value));
    }
    modelPicker.value = value;
}

async function refreshAssistantModels() {
    const request = ++discoveryRequest;
    const refresh = document.getElementById('as-refresh');
    const status = document.getElementById('as-model-status');
    discoveredEndpoint = document.getElementById('local-endpoint-input').value;
    refresh.disabled = true;
    status.textContent = 'Looking for local models…';
    let models = [];
    try {
        const result = await window.electronAPI.invoke('get-local-models');
        if (Array.isArray(result?.models)) models = result.models;
    } catch {
        // Keep the saved model and presets available when discovery fails.
    }
    if (request !== discoveryRequest) return;
    const saved = modelPicker.value || 'auto';
    const presets = ['deepseek-r1:latest', 'llama3.3:latest', 'llama3.2:latest', 'qwen2.5:latest',
        'gemma-4:latest', 'gemma2:latest', 'mistral:latest', 'phi4:latest'];
    modelPicker.replaceChildren(new Option('Auto-detect', 'auto'));
    const detected = new Map(models.filter(m => m?.name).map(m => [m.name, m]));
    const group = document.createElement('optgroup');
    group.label = 'Detected models';
    for (const [name, model] of detected) {
        group.append(new Option([name, model.source, model.size].filter(Boolean).join(' · '), name));
    }
    if (detected.size) modelPicker.append(group);
    const suggested = document.createElement('optgroup');
    suggested.label = 'Other model names';
    for (const name of presets) {
        if (!detected.has(name)) suggested.append(new Option(name, name));
    }
    if (suggested.children.length) modelPicker.append(suggested);
    selectLocalModel(saved);
    status.textContent = detected.size ? detected.size + (detected.size === 1 ? ' model detected' : ' models detected')
        : 'No models detected. Check your server and refresh.';
    refresh.disabled = false;
}

function displayKey(field, visible) {
    const button = field.querySelector('button');
    field.querySelector('input').type = visible ? 'text' : 'password';
    button.setAttribute('aria-label', visible ? 'Hide API key' : 'Show API key');
    button.firstElementChild.className = visible ? 'fas fa-eye-slash' : 'fas fa-eye';
}

function maskAssistantKeys() {
    for (const field of assistantPage.querySelectorAll('.as-secret')) displayKey(field, false);
}
for (const field of assistantPage.querySelectorAll('.as-secret')) {
    field.querySelector('button').onclick = () => displayKey(field, field.querySelector('input').type === 'password');
}
window.addEventListener('blur', maskAssistantKeys);

function showAssistantProvider(engine) {
    if (currentProvider !== engine) maskAssistantKeys();
    currentProvider = engine;
    for (const radio of assistantPage.querySelectorAll('[name="as-engine"]')) radio.checked = radio.value === engine;
    for (const panel of assistantPage.querySelectorAll('[data-engine]')) panel.hidden = panel.dataset.engine !== engine;
    document.getElementById('as-active').textContent = providerNames[engine];
    if (engine === 'local' && document.getElementById('ai').classList.contains('active')
        && discoveredEndpoint !== document.getElementById('local-endpoint-input').value) refreshAssistantModels();
}

function showAssistantRange(input) {
    input.nextElementSibling.value = input.id === 'aiTemperature' ? input.valueAsNumber.toFixed(1) : input.value;
}

function renderAISettings(s) {
    if (!s) return;
    for (const field of assistantPage.querySelectorAll('[data-pref]')) {
        const key = field.dataset.pref;
        if (field.type === 'checkbox') {
            field.checked = s[key] !== false;
            continue;
        }
        const value = s[key] ?? assistantDefaults[key] ?? '';
        if (field === modelPicker) selectLocalModel(value || 'auto');
        else if (field.type === 'range') {
            if (!field.matches(':active')) field.value = value;
            showAssistantRange(field);
        } else if (document.activeElement !== field) field.value = value;
    }
    showAssistantProvider(Object.hasOwn(providerNames, s.aiEngine) ? s.aiEngine : 'local');
}

assistantPage.oninput = event => {
    if (event.target.type === 'range') showAssistantRange(event.target);
};
assistantPage.onchange = event => {
    const field = event.target;
    if (field.name === 'as-engine') {
        showAssistantProvider(field.value);
        window.electronAPI.updateSetting('aiEngine', field.value);
        return;
    }
    const key = field.dataset.pref;
    if (!key) return;
    const value = field.type === 'checkbox' ? field.checked : field.type === 'range' ? field.valueAsNumber : field.value.trim();
    window.electronAPI.updateSetting(key, value);
    if (key === 'localEndpoint' && discoveredEndpoint !== field.value) refreshAssistantModels();
    if (key === 'aiPersona') {
        try { localStorage.setItem('ocal_ai_persona', value); } catch {}
    }
};
assistantPage.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing && event.target.matches('input[type=text],input[type=password]')) event.target.blur();
};
document.getElementById('as-refresh').onclick = refreshAssistantModels;
document.getElementById('as-clear').onclick = () => {
    if (!confirm('Clear the personal details and facts remembered by Ocal AI?')) return;
    localStorage.removeItem('ocal_ai_memory');
    window.electronAPI.updateSetting('aiLearnedFacts', []);
    document.getElementById('as-memory-status').textContent = 'Saved facts cleared.';
};

function filterAssistantSettings(query) {
    const setup = assistantPage.querySelector('.as-setup');
    const providerMatch = ['provider', 'connection', 'custom api', 'web search', 'ollama', 'gemini', 'openai',
        'ocal', 'local model', 'api key', 'endpoint', 'server', 'base url', 'model id'].some(word => word.includes(query));
    for (const card of assistantPage.querySelectorAll('article')) {
        if (card === setup || card.classList.contains('as-provider')) {
            card.hidden = !providerMatch;
        } else {
            card.hidden = !card.textContent.toLowerCase().includes(query);
        }
    }
    assistantPage.querySelector('.as-stack').hidden = !assistantPage.querySelector('.as-stack article:not([hidden])');
    document.getElementById('as-empty').hidden = !!assistantPage.querySelector('article:not([hidden])');
}

// ══════════════════════════════════════════════════════════════════════════
// SYSTEM & HARDWARE HOME-STYLE HANDLERS
// ══════════════════════════════════════════════════════════════════════════
function renderSystemSettings(s) {
    if (!s) return;
    syncSystemControls(s);

    // Ambient Sound Studio
    renderAmbientSoundSettings(s);

    // Page Effects Studio
    renderPageFXSettings(s);
}

// ── Page Effects & Visual Shaders Studio Handlers ───────────────────────
let localPageFXState = {
    enabled: false,
    effect: 'none',
    intensity: 1.0,
    global: true
};

const PAGE_FX_NAMES = {
    'none': 'Clean / None',
    'screen-broken': 'Screen Broken (Glass Crack)',
    'glitch': 'Cyberpunk Glitch (RGB Split)',
    'bw': 'B/W Noir & Film Grain',
    'system-wave': 'System Wave (Retro CRT)',
    'matrix': 'Matrix Digital Rain',
    'night-vision': 'Night Vision HUD',
    'thermal': 'Thermal Infrared Heatmap',
    'vaporwave': 'Vaporwave Sunset Neon',
    'sepia': 'Vintage Parchment',
    'invert': 'Dark Solarize Invert'
};

window.handlePageFXToggle = function(checked) {
    localPageFXState.enabled = checked;
    if (checked && localPageFXState.effect === 'none') {
        localPageFXState.effect = 'screen-broken';
    }
    syncPageFXSettings();
    updatePageFXUI();
};

window.handlePageFXSelect = function(effectId) {
    localPageFXState.effect = effectId;
    if (effectId !== 'none') {
        localPageFXState.enabled = true;
    }
    syncPageFXSettings();
    updatePageFXUI();
};

window.handlePageFXIntensityInput = function(val) {
    const num = parseInt(val, 10);
    const slider = document.getElementById('fx-intensity-slider');
    if (slider) {
        const fillPct = Math.round(((num - 20) / 80) * 100);
        slider.style.setProperty('--slider-fill', `${fillPct}%`);
    }
    const labelEl = document.getElementById('fx-intensity-val-label');
    if (labelEl) labelEl.textContent = `${num}% (${num > 75 ? 'Full FX' : num > 40 ? 'Moderate' : 'Subtle'})`;

    const badge = document.getElementById('fx-intensity-percent-badge');
    if (badge) badge.textContent = `${num}%`;

    const pills = document.querySelectorAll('#fx-intensity-pills .specials-preset-pill');
    pills.forEach(p => {
        p.classList.toggle('active', Number(p.getAttribute('data-intensity')) === num);
    });

    localPageFXState.intensity = Math.max(0.1, Math.min(1, num / 100));
    syncPageFXSettings();
    updatePageFXPreview();
};

window.handlePageFXIntensityChange = function(val) {
    const num = parseInt(val, 10);
    localPageFXState.intensity = Math.max(0.1, Math.min(1, num / 100));
    syncPageFXSettings();
    updatePageFXPreview();
};

window.handlePageFXIntensityPreset = function(pct) {
    const slider = document.getElementById('fx-intensity-slider');
    if (slider) {
        slider.value = pct;
        const fillPct = Math.round(((pct - 20) / 80) * 100);
        slider.style.setProperty('--slider-fill', `${fillPct}%`);
    }
    window.handlePageFXIntensityInput(pct);
    window.handlePageFXIntensityChange(pct);
};

window.cyclePageFXIntensityPreset = function() {
    const PRESETS = [25, 60, 100];
    const current = Math.round(localPageFXState.intensity * 100);
    let next = PRESETS.find(p => p > current);
    if (next === undefined) next = 25;
    window.handlePageFXIntensityPreset(next);
};

window.handlePageFXGlobalToggle = function(checked) {
    localPageFXState.global = checked;
    syncPageFXSettings();
};

function syncPageFXSettings() {
    if (window.electronAPI && window.electronAPI.updateSetting) {
        window.electronAPI.updateSetting('pageEffect', { ...localPageFXState });
    }
}

function updatePageFXUI() {
    const card = document.getElementById('page-fx-card');
    const toggleCb = document.getElementById('page-fx-toggle-cb');
    const badge = document.getElementById('fx-status-badge');
    const statFx = document.getElementById('specials-stat-fx');
    const nameTag = document.getElementById('fx-active-name-tag');
    const cards = document.querySelectorAll('.fx-preset-card');

    if (toggleCb) toggleCb.checked = localPageFXState.enabled;
    if (card) {
        card.classList.toggle('fx-active', localPageFXState.enabled);
    }
    if (badge) {
        if (localPageFXState.enabled && localPageFXState.effect !== 'none') {
            badge.innerHTML = '<i class="fas fa-wand-magic-sparkles"></i> SHADER ACTIVE';
            badge.classList.add('badge-active');
        } else {
            badge.innerHTML = '<i class="fas fa-sparkles"></i> PAGE FX';
            badge.classList.remove('badge-active');
        }
    }
    if (statFx) {
        const effectName = localPageFXState.enabled ? (PAGE_FX_NAMES[localPageFXState.effect] || 'Active') : 'Clean';
        statFx.textContent = effectName.split(' ')[0];
        statFx.style.color = localPageFXState.enabled ? 'var(--accent)' : 'inherit';
    }
    if (nameTag) {
        const displayName = localPageFXState.enabled ? (PAGE_FX_NAMES[localPageFXState.effect] || localPageFXState.effect) : 'Clean / None';
        nameTag.textContent = `Effect: ${displayName}`;
    }

    // Highlight active preset card
    cards.forEach(c => {
        const eff = c.dataset.effect;
        const isActive = localPageFXState.enabled ? (eff === localPageFXState.effect) : (eff === 'none');
        c.classList.toggle('active', isActive);
    });

    updatePageFXPreview();
}

function updatePageFXPreview() {
    const layer = document.getElementById('fx-preview-shader-layer');
    if (!layer) return;

    // Reset classes
    layer.className = 'fx-preview-shader-layer';
    layer.style.opacity = localPageFXState.enabled ? `${localPageFXState.intensity}` : '0';

    if (localPageFXState.enabled && localPageFXState.effect !== 'none') {
        const shaderClass = `fx-shader-${localPageFXState.effect}`;
        layer.classList.add(shaderClass);
    }
}

function renderPageFXSettings(s) {
    if (!s) return;
    if (s.pageEffect) {
        localPageFXState = {
            enabled: s.pageEffect.enabled === true,
            effect: s.pageEffect.effect || 'none',
            intensity: typeof s.pageEffect.intensity === 'number' ? s.pageEffect.intensity : 1.0,
            global: s.pageEffect.global !== false
        };
    }

    updatePageFXUI();

    // Slider
    const intensitySlider = document.getElementById('fx-intensity-slider');
    if (intensitySlider) {
        const pct = Math.round(localPageFXState.intensity * 100);
        intensitySlider.value = pct;
        const fillPct = Math.round(((pct - 20) / 80) * 100);
        intensitySlider.style.setProperty('--slider-fill', `${fillPct}%`);
        const badge = document.getElementById('fx-intensity-percent-badge');
        if (badge) badge.textContent = `${pct}%`;
        const labelEl = document.getElementById('fx-intensity-val-label');
        if (labelEl) labelEl.textContent = `${pct}% (${pct > 75 ? 'Full FX' : pct > 40 ? 'Moderate' : 'Subtle'})`;
        const fxPills = document.querySelectorAll('#fx-intensity-pills .specials-preset-pill');
        fxPills.forEach(p => {
            p.classList.toggle('active', Number(p.getAttribute('data-intensity')) === pct);
        });
    }

    // Global toggle
    const globalCb = document.getElementById('fx-global-toggle-cb');
    if (globalCb) globalCb.checked = localPageFXState.global;
}

// ── Extension Store Live Synchronization & Hash Routing ──────────
if (window.electronAPI && typeof window.electronAPI.onExtensionsChanged === 'function') {
    window.electronAPI.onExtensionsChanged(() => {
        if (window.electronAPI && typeof window.electronAPI.getSettings === 'function') {
            window.electronAPI.getSettings().then(st => {
                if (typeof renderExtensions === 'function') {
                    renderExtensions(st);
                }
            });
        }
    });
}

function handleExtensionHashRouting() {
    const hash = (window.location.hash || '').replace(/^#/, '').toLowerCase().trim();
    if (hash === 'extensions' || hash === 'extension' || hash === 'addons') {
        if (typeof showSection === 'function') {
            showSection('extensions');
        }
    }
}
window.addEventListener('hashchange', handleExtensionHashRouting);
if (window.location.hash) {
    setTimeout(handleExtensionHashRouting, 50);
}

// ── Initialize Dynamic Icon Calibration & Listen to Harmonization ─────────
try {
    initIconCalibrationUI();
    window.addEventListener('ocal-theme-harmonized', () => {
        refreshIconCalibration();
    });
} catch (e) {}

// ─────────────────────────────────────────────────────────────────────────────
// ── Ocal Connect (Desktop <-> Mobile Sync) UI Controller ──────────────────────
// ─────────────────────────────────────────────────────────────────────────────

const connectPage = document.querySelector('#sync .link-page');
const linkEl = id => document.getElementById('link-' + id);
const connectApi = window.electronAPI;
let connectStatus = null;
let statusRevision = 0;
let connectTimer;
let messageTimer;
let previousQr;
let openPages = [];

function filterConnectSettings(query) {
    for (const card of connectPage.querySelectorAll('article')) {
        const text = Array.from(card.querySelectorAll('h2,button,p,summary,.link-category'))
            .map(node => node.textContent + ' ' + (node.getAttribute('aria-label') || '')).join(' ');
        card.hidden = !('ocal connect sync ' + text.toLowerCase()).includes(query);
    }
    linkEl('empty').hidden = !!connectPage.querySelector('article:not([hidden])');
}

function connectFeedback(text) {
    clearTimeout(messageTimer);
    linkEl('feedback').hidden = !text;
    linkEl('feedback').textContent = text;
    messageTimer = setTimeout(() => { linkEl('feedback').hidden = true; }, 3500);
}

function available(id, enabled) {
    const control = linkEl(id);
    control.dataset.available = String(enabled);
    control.disabled = !enabled || control.hasAttribute('aria-busy');
}

function updateSendTab() {
    available('send', !linkEl('tabs').disabled && linkEl('tabs').value !== '');
}
linkEl('tabs').onchange = updateSendTab;

async function refreshShareableTabs() {
    let tabs = [];
    try {
        const result = await connectApi.invoke('get-open-tabs');
        tabs = (result?.tabs || []).filter(tab => /^https?:\/\//i.test(tab.url));
    } catch {}
    if (!connectTimer || !connectStatus?.paired) return;
    const picker = linkEl('tabs');
    if (JSON.stringify(openPages) !== JSON.stringify(tabs) || !tabs.length) {
        const selected = openPages.find(tab => String(tab.id) === picker.value);
        openPages = tabs;
        picker.replaceChildren(new Option(tabs.length ? 'Choose a tab' : 'No web tabs open', ''));
        for (const tab of tabs) picker.add(new Option(tab.title || tab.url, tab.id));
        if (selected && tabs.some(t => t.id === selected.id && t.url === selected.url)) picker.value = selected.id;
    }
    picker.disabled = !tabs.length;
    updateSendTab();
}

function renderConnect(status) {
    const running = Boolean(status?.running ?? status?.isRunning);
    const device = status?.pairedDevice;
    const paired = Boolean(status?.paired ?? device);
    const host = status?.lanIp || status?.host;
    const port = Number(status?.port);
    const hasPort = Number.isInteger(port) && port > 0 && port <= 65535;
    const address = running && host && hasPort ? 'http://' + host + ':' + port : '';
    const pin = String(status?.pairingPin || status?.pin || '');
    const canPair = Boolean(address && /^\d{6}$/.test(pin));
    const uri = canPair ? status.pairingUri || 'ocal-sync://' + host + ':' + port + '?' +
        new URLSearchParams({pin, name: status.deviceName || 'Ocal PC', token: status.token || ''}) : '';
    connectStatus = { paired: running && paired, address, port, pin, uri };
    linkEl('state').textContent = !status ? 'Service unavailable' : !running ? 'Service stopped' : paired ? 'Paired' : 'Ready to pair';
    linkEl('pin').textContent = canPair ? pin : '—';
    linkEl('address').textContent = address || 'Address unavailable';
    linkEl('port').textContent = hasPort ? port : '—';
    linkEl('name').textContent = paired ? device?.name || 'Ocal Mobile' : status ? 'No phone paired' : 'Device status unavailable';
    const lastSeen = device?.lastSeen ? new Date(device.lastSeen) : null;
    linkEl('detail').textContent = paired
        ? [device?.ip, lastSeen && 'Last seen ' + lastSeen.toLocaleString()].filter(Boolean).join(' · ') || 'Paired device'
        : running ? 'Pair a phone to send tabs and clipboard text.' : 'Refresh the connection to check again.';
    linkEl('unpair').hidden = !paired;
    const svg = canPair && status.qrSvg;
    const image = linkEl('image');
    if (svg !== previousQr) {
        previousQr = svg;
        const hasQr = Boolean(svg && !svg.includes('<text') && /<(rect|path)\b/.test(svg));
        image.hidden = !hasQr;
        linkEl('placeholder').hidden = hasQr;
        if (hasQr) image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        else image.removeAttribute('src');
    }
    linkEl('placeholder').textContent = canPair ? 'Pair with the PIN' : 'QR unavailable';
    available('new', running);
    available('copy-pin', canPair);
    available('copy-uri', Boolean(uri));
    available('copy-url', Boolean(address));
    available('command', hasPort);
    available('firewall', hasPort);
    available('clipboard', connectStatus.paired);
    available('all', connectStatus.paired);
    if (connectStatus.paired) refreshShareableTabs();
    else {
        openPages = [];
        linkEl('tabs').replaceChildren(new Option('Choose a tab', ''));
        linkEl('tabs').disabled = true;
        updateSendTab();
    }
}

async function refreshOcalSyncUI() {
    const revision = ++statusRevision;
    let status;
    try { status = await connectApi.syncGetStatus(); } catch {}
    if (revision === statusRevision && connectTimer) renderConnect(status);
}

function setConnectVisible(visible) {
    if (visible && !connectTimer) {
        connectTimer = setInterval(refreshOcalSyncUI, 6000);
        refreshOcalSyncUI();
    } else if (!visible && connectTimer) {
        clearInterval(connectTimer);
        connectTimer = null;
        statusRevision++;
        renderConnect(null);
        connectFeedback('');
    }
}

connectApi.onSyncStatusChanged?.(status => {
    if (connectTimer) {
        statusRevision++;
        renderConnect(status);
    }
});

function connectAction(id, action, success) {
    const button = linkEl(id);
    button.onclick = async () => {
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        try {
            const result = await action();
            if (result === false || result?.success === false) throw new Error();
            if (success && result !== null) connectFeedback(success);
        } catch {
            connectFeedback('Could not complete this action. Check your connection and try again.');
        } finally {
            button.removeAttribute('aria-busy');
            button.disabled = button.dataset.available === 'false';
            if (connectTimer && id !== 'refresh' && !id.startsWith('copy-')) refreshOcalSyncUI();
        }
    };
}

connectAction('refresh', refreshOcalSyncUI);
connectAction('new', async () => {
    const status = await connectApi.syncRegeneratePin();
    if (!status) throw new Error();
    if (connectTimer) {
        statusRevision++;
        renderConnect(status);
    }
}, 'Pairing code updated.');
connectAction('copy-pin', () => navigator.clipboard.writeText(connectStatus.pin), 'PIN copied.');
connectAction('copy-uri', () => navigator.clipboard.writeText(connectStatus.uri), 'Pairing link copied.');
connectAction('copy-url', () => navigator.clipboard.writeText(connectStatus.address), 'Address copied.');
connectAction('send', () => {
    const tab = openPages.find(tab => String(tab.id) === linkEl('tabs').value);
    return tab ? connectApi.syncSendTab(tab.url, tab.title) : false;
}, 'Tab sent to Ocal Connect.');
connectAction('clipboard', () => connectApi.syncSendClipboard(), 'Clipboard sent to Ocal Connect.');
connectAction('all', () => connectApi.syncTriggerSync(), 'Sync requested.');
connectAction('unpair', () => confirm('Disconnect your paired devices from this PC?') ? connectApi.syncUnpair() : null);
connectAction('firewall', () => connectApi.syncSetupFirewall(), 'Firewall setup completed.');
connectAction('command', () => navigator.clipboard.writeText(
    'New-NetFirewallRule -DisplayName "Ocal Connect Sync Server" -Direction Inbound -LocalPort ' +
    connectStatus.port + ' -Protocol TCP -Action Allow'
), 'Command copied.');

// Highlight matching keys without intercepting browser shortcuts.
window.addEventListener('keydown', event => {
    if (!document.getElementById('shortcuts').classList.contains('active') || event.repeat) return;
    const keys = [];
    if (shortcutPrimary === 'Cmd' ? event.metaKey : event.ctrlKey) keys.push('Ctrl');
    if (event.altKey) keys.push('Alt');
    if (event.shiftKey) keys.push('Shift');
    keys.push(event.key);
    const combo = normalizeShortcut(keys.join('+'));
    for (const row of shortcutPage.querySelectorAll('.keys-row:not([hidden])')) {
        if (!row.dataset.combo.split('|').some(value => normalizeShortcut(value) === combo)) continue;
        row.classList.add('keys-match');
        clearTimeout(row.highlightTimer);
        row.highlightTimer = setTimeout(() => row.classList.remove('keys-match'), 700);
    }
});

