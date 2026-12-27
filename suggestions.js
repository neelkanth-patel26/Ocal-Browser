let selectedIndex = -1;
let flatItems = [];

// ── DOM References ────────────────────────────────────────────────────────
const list = document.getElementById('suggestion-list');

// Inject refinements bar dynamically if not present
let refinementsBar = document.getElementById('refinements');
if (!refinementsBar) {
    refinementsBar = document.createElement('div');
    refinementsBar.id = 'refinements';
    refinementsBar.style.cssText = 'display:none; flex-wrap:wrap; gap:6px; padding:6px 10px 2px;';
    const container = document.getElementById('container');
    if (container) container.insertBefore(refinementsBar, list);
}

// ── IPC: Receive suggestions from main process ────────────────────────────
// preload.js: onSuggestionsUpdated: (cb) => ipcRenderer.on('update-suggestions', (e, d) => cb(d))
// callback receives (data) only
window.electronAPI.onSuggestionsUpdated((data) => {
    renderSuggestions(data);
    // The host restores its initial height on every query, even for equal-sized lists.
    requestAnimationFrame(reportHeight);
});

function renderSuggestions(data) {
    if (!list) return;
    list.innerHTML = '';
    if (refinementsBar) {
        refinementsBar.innerHTML = '';
        refinementsBar.style.display = 'none';
    }
    flatItems = [];
    selectedIndex = -1;

    if (!data) return;

    // 1. Render Refinements (horizontal pills)
    if (refinementsBar && data.refinements && data.refinements.length > 0) {
        refinementsBar.style.display = 'flex';
        data.refinements.forEach(r => {
            const pill = document.createElement('div');
            pill.className = 'refinement-pill';
            pill.textContent = r;
            pill.onclick = () => window.electronAPI.send('suggestion-selected', r);
            refinementsBar.appendChild(pill);
        });
    }

    // Collapse repeated search visits that differ only by tracking parameters.
    const seen = new Set();
    function uniqueVisit(result) {
        const key = result.searchKey || result.url;
        if (!key) return true;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }

    // 2. Best Match
    if (data.bestMatch) {
        addHeader('Top Result');
        const top = describeVisit(data.bestMatch);
        uniqueVisit(top);
        addSuggestionItem(top, true);
    }

    // 3. History/bookmarks + search suggestions
    const history = (data.suggestions || []).filter(s => s.type === 'history' || s.type === 'bookmark')
        .map(describeVisit).filter(uniqueVisit);
    const search  = (data.suggestions || []).filter(s => s.type === 'search');

    if (history.length > 0) {
        addHeader('Recently Visited');
        history.forEach(s => addSuggestionItem(s));
    }
    if (search.length > 0) {
        addHeader('Search Suggestions');
        search.forEach(s => addSuggestionItem(s));
    }
}

function addHeader(text) {
    const header = document.createElement('li');
    header.className = 'section-header';
    header.textContent = text;
    list.appendChild(header);
}

// Keep the original URL for navigation. Only the label and subtitle are shortened.
function describeVisit(result) {
    if (!result.url) return result;
    let url;
    try {
        url = new URL(/^[a-z][\w+.-]*:\/\//i.test(result.url) ? result.url : 'https://' + result.url);
    } catch {
        return result;
    }
    const host = url.host.replace(/^www\./i, '');
    const google = /^google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/i.test(host);
    const title = (result.text || '').trim();
    const rawTitle = !title || title === result.url ||
        title.replace(/^https?:\/\/(www\.)?|^www\./i, '').startsWith(host + '/');

    if (google && url.pathname.startsWith('/sorry/') && result.type === 'history') {
        return { ...result, label: 'Google verification', destination: host };
    }
    const query = url.searchParams.get('q')?.trim();
    if (google && url.pathname === '/search' && query && result.type === 'history') {
        const mode = url.searchParams.get('tbm') || url.searchParams.get('udm') || '';
        return { ...result, label: query, destination: 'Google Search · ' + host,
            searchKey: JSON.stringify([host, query, mode]) };
    }

    let page = url.pathname.split('/').filter(Boolean).pop() || '';
    try { page = decodeURIComponent(page); } catch { /* Keep malformed escapes readable. */ }
    const label = rawTitle ? page.replace(/[-_]+/g, ' ') || host : title;
    return { ...result, label, destination: label === host ? '' : host };
}

function addSuggestionItem(s, isBest = false) {
    const item = document.createElement('li');
    item.className = `suggestion-item${isBest ? ' best-match' : ''}`;

    const iconClass = s.type === 'history'  ? 'fa-clock-rotate-left' :
                      s.type === 'bookmark' ? 'fa-bookmark' : 'fa-magnifying-glass';

    let iconHtml = `<i class="fas ${iconClass}"></i>`;
    if ((s.type === 'history' || s.type === 'bookmark') && s.url) {
        try {
            const domain = new URL(s.url.startsWith('http') ? s.url : 'https://' + s.url).hostname;
            if (domain && domain.includes('.')) {
                iconHtml = `<img src="https://www.google.com/s2/favicons?domain=${domain}&sz=32" class="suggestion-favicon" onerror="const i=document.createElement('i');i.className='fas ${iconClass}';this.replaceWith(i);">`;
            }
        } catch (e) {}
    }

    const badge = s.type === 'history' ? 'Visit' : s.type === 'bookmark' ? 'Saved' : 'Search';

    item.innerHTML = `
        <div class="icon">${iconHtml}</div>
        <div class="text-group">
            <span class="query"></span>
        </div>
        <div class="action-badge">${badge}</div>`;

    item.querySelector('.query').textContent = s.label || s.text || s.url || '';
    if (s.destination) {
        const destination = document.createElement('span');
        destination.className = 'destination';
        destination.textContent = s.destination;
        item.querySelector('.text-group').appendChild(destination);
    }
    item.onclick = () => {
        window.electronAPI.send('suggestion-selected', s.url || s.text);
    };

    flatItems.push({ element: item, data: s });
    list.appendChild(item);
}

// ── Keyboard Navigation ───────────────────────────────────────────────────
window.addEventListener('keydown', (e) => {
    if (flatItems.length === 0) return;
    if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedIndex = (selectedIndex + 1) % flatItems.length;
        updateSelection();
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedIndex = (selectedIndex - 1 + flatItems.length) % flatItems.length;
        updateSelection();
    } else if (e.key === 'Enter') {
        if (selectedIndex >= 0) {
            const item = flatItems[selectedIndex].data;
            window.electronAPI.send('suggestion-selected', item.url || item.text);
        }
    } else if (e.key === 'Escape') {
        window.electronAPI.send('hide-suggestions');
    }
});

function updateSelection() {
    flatItems.forEach((item, idx) => {
        item.element.classList.toggle('selected', idx === selectedIndex);
    });
    if (selectedIndex >= 0) {
        flatItems[selectedIndex].element.scrollIntoView({ block: 'nearest' });
    }
}

// ── Dynamic Resize ────────────────────────────────────────────────────────
function reportHeight() {
    if (Math.abs(window.innerHeight - document.body.offsetHeight) <= 1) return;
    window.electronAPI.send('resize-suggestions', document.body.offsetHeight);
}
new ResizeObserver(reportHeight).observe(document.body);

// ── Settings & Theme ──────────────────────────────────────────────────────
function applyTheme(settings) {
    if (!settings || document.body.classList.contains('inprivate-mode')) return;
    window.OcalColorHarmonizer.applyHarmonizedTheme(settings.accentColor, settings.themeMode, document, false, null, settings.gradientStyle);
}

window.electronAPI.getSettings().then(applyTheme);
window.electronAPI.onSettingsChanged(applyTheme);
