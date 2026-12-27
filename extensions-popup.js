// Ocal Browser - Extensions Hub Popup Controller

(function () {
    const listEl = document.getElementById('ext-list');
    const manageBtn = document.getElementById('btn-manage-ext');
    const storeBtn = document.getElementById('btn-open-store');
    const searchContainer = document.getElementById('ext-search-container');
    const searchInput = document.getElementById('ext-search-input');
    const countBadge = document.getElementById('ext-count-badge');

    let allExtensions = [];

    if (manageBtn) {
        manageBtn.onclick = (e) => {
            if (e) e.stopPropagation();
            if (window.electronAPI) {
                if (window.electronAPI.send) {
                    window.electronAPI.send('open-extensions-page');
                } else if (window.electronAPI.newTab) {
                    window.electronAPI.newTab('ocal://settings#extensions');
                } else if (window.electronAPI.navigateTo) {
                    window.electronAPI.navigateTo('ocal://settings#extensions');
                }
                if (window.electronAPI.send) {
                    window.electronAPI.send('hide-extensions-dropdown');
                }
            } else {
                window.location.href = 'settings.html#extensions';
            }
        };
    }

    if (storeBtn) {
        storeBtn.onclick = () => {
            if (window.electronAPI) {
                if (window.electronAPI.send) {
                    window.electronAPI.send('hide-extensions-dropdown');
                }
                if (window.electronAPI.newTab) {
                    window.electronAPI.newTab('ocal://store');
                } else if (window.electronAPI.navigateTo) {
                    window.electronAPI.navigateTo('ocal://store');
                }
            } else {
                window.location.href = 'extension-store.html';
            }
        };
    }

    if (searchInput) {
        searchInput.oninput = () => {
            applyFilter();
        };
    }

    function applyFilter() {
        const q = (searchInput ? searchInput.value : '').trim().toLowerCase();
        if (!q) {
            renderList(allExtensions);
            return;
        }
        const filtered = allExtensions.filter(x => {
            const name = (x.name || '').toLowerCase();
            const desc = (x.desc || x.description || '').toLowerCase();
            return name.includes(q) || desc.includes(q);
        });
        renderList(filtered, true);
    }

    function updateExtensions(items) {
        allExtensions = items;
        countBadge.hidden = items.length === 0;
        countBadge.textContent = items.length;
        searchContainer.hidden = items.length <= 2;
        if (searchContainer.hidden) searchInput.value = '';
        applyFilter();
    }

    async function loadExtensions(items) {
        if (Array.isArray(items)) return updateExtensions(items);
        const api = window.electronAPI;
        try {
            const extensions = api?.getAllExtensions ? await api.getAllExtensions() : await api?.getExtensions?.();
            updateExtensions(extensions || []);
        } catch (err) {
            listEl.innerHTML = '<div class="message">Could not load extensions.<button>Try again</button></div>';
            listEl.querySelector('button').onclick = () => loadExtensions();
            console.error('Failed to load extensions in dropdown:', err);
        }
    }

    function renderList(items, isSearching = false) {
        listEl.replaceChildren();
        if (!items.length) {
            if (isSearching) {
                listEl.innerHTML = '<div class="message">No matching extensions<button>Clear search</button></div>';
                listEl.querySelector('button').onclick = () => {
                    searchInput.value = '';
                    applyFilter();
                    searchInput.focus();
                };
            } else {
                listEl.append(document.getElementById('empty-template').content.cloneNode(true));
            }
            return;
        }

        const marketplace = items.filter(x => x.type !== 'native');
        const native = items.filter(x => x.type === 'native');

        if (marketplace.length > 0 && native.length > 0) {
            const label = document.createElement('div');
            label.className = 'list-section-label';
            label.innerText = `Installed Extensions (${marketplace.length})`;
            listEl.appendChild(label);

        }

        if (marketplace.length > 0) {
            marketplace.forEach(ext => {
                const item = createExtensionItem(ext, false);
                listEl.appendChild(item);
            });
        }

        if (native.length > 0) {
            const label = document.createElement('div');
            label.className = 'list-section-label';
            label.style.marginTop = marketplace.length > 0 ? '8px' : '0px';
            label.innerText = `Built-in Modules (${native.length})`;
            listEl.appendChild(label);

            native.forEach(ext => {
                const item = createExtensionItem(ext, true);
                listEl.appendChild(item);
            });
        }
    }

    function createExtensionItem(ext, isNative) {
        const item = document.createElement('div');
        item.className = 'ext-item';

        const isPinned = Boolean(ext.pinned);
        const hasPopup = Boolean(ext.hasPopup || ext.popup);
        const hasOptions = Boolean(ext.hasOptions || ext.optionsPage);

        item.innerHTML = `
            <button class="identity">
                <span class="ext-icon-wrapper"></span>
                <span class="ext-info">
                    <span class="ext-title"></span>
                    <span class="ext-desc"></span>
                </span>
            </button>
            <label class="switch">
                <input type="checkbox" class="ext-toggle" ${ext.enabled ? 'checked' : ''}>
                <span class="slider"></span>
            </label>
            <div class="tools">${hasPopup ? `
                <button class="btn-open-popup" title="Open extension popup">
                    <i class="fas fa-arrow-up-right-from-square"></i>
                </button>` : ''}${hasOptions && !isNative ? `
                <button class="btn-options" title="Extension options"><i class="fas fa-gear"></i></button>` : ''}${!isNative ? `
                <button class="btn-pin ${isPinned ? 'pinned' : ''}" aria-pressed="${isPinned}" title="${isPinned ? 'Unpin from toolbar' : 'Pin to toolbar'}">
                    <i class="fas fa-thumbtack"></i>
                </button>` : ''}</div>
        `;

        const name = ext.name || 'Extension';
        const identity = item.querySelector('.identity');
        identity.title = name;
        item.querySelector('.ext-title').textContent = name;
        const description = item.querySelector('.ext-desc');
        description.textContent = ext.desc || ext.description || (isNative ? 'Built-in module' : 'Installed extension');
        description.title = description.textContent;
        item.querySelector('.ext-toggle').setAttribute('aria-label', 'Enable ' + name);

        const icon = item.querySelector('.ext-icon-wrapper');
        const fallback = document.createElement('i');
        fallback.className = 'fas ' + (/^fa-[a-z0-9-]+$/.test(ext.icon) ? ext.icon : 'fa-puzzle-piece');
        if (ext.iconData) {
            const image = new Image();
            image.alt = '';
            image.onerror = () => icon.replaceChildren(fallback);
            image.src = ext.iconData;
            icon.append(image);
        } else {
            icon.append(fallback);
        }

        // Action: Open popup or activate extension when clicking icon, info, or popup button
        const openPopupHandler = (e) => {
            e.stopPropagation();
            if (window.electronAPI) {
                if (window.electronAPI.send) {
                    window.electronAPI.send('hide-extensions-dropdown');
                }
                if (window.electronAPI.openExtensionPopup) {
                    const rect = item.getBoundingClientRect();
                    window.electronAPI.openExtensionPopup(ext.id, {
                        x: rect.left,
                        y: rect.top,
                        width: rect.width,
                        height: rect.height
                    });
                }
            }
        };

        identity.onclick = openPopupHandler;
        const popupBtn = item.querySelector('.btn-open-popup');
        if (popupBtn) popupBtn.onclick = openPopupHandler;

        // Action: Open Options page
        const optBtn = item.querySelector('.btn-options');
        if (optBtn) {
            optBtn.onclick = (e) => {
                e.stopPropagation();
                if (window.electronAPI && window.electronAPI.send) {
                    window.electronAPI.send('hide-extensions-dropdown');
                    window.electronAPI.send('new-tab', `chrome-extension://${ext.id}/${(ext.optionsPage || '').replace(/^\//, '')}`);
                }
            };
        }

        // Action: Toggle Pin
        const pinBtn = item.querySelector('.btn-pin');
        if (pinBtn) {
            pinBtn.onclick = async (e) => {
                e.stopPropagation();
                if (window.electronAPI && window.electronAPI.togglePinExtension) {
                    const pinned = await window.electronAPI.togglePinExtension(ext.id);
                    ext.pinned = pinned;
                    pinBtn.classList.toggle('pinned', Boolean(pinned));
                    pinBtn.setAttribute('aria-pressed', String(Boolean(pinned)));
                    pinBtn.title = pinned ? 'Unpin from toolbar' : 'Pin to toolbar';
                }
            };
        }

        // Action: Toggle Enable/Disable
        const toggle = item.querySelector('.ext-toggle');
        if (toggle) {
            toggle.onchange = async (e) => {
                const enabled = e.target.checked;
                ext.enabled = enabled;
                if (isNative) {
                    if (window.electronAPI && window.electronAPI.toggleNativeExtension) {
                        await window.electronAPI.toggleNativeExtension({ id: ext.id, enabled });
                    }
                } else {
                    if (window.electronAPI && window.electronAPI.toggleExtension) {
                        await window.electronAPI.toggleExtension(ext.id, enabled);
                    }
                }
            };
        }

        return item;
    }

    function applyThemeSettings(settings = {}) {
        const mode = settings.themeMode || localStorage.getItem('ocal-settings-theme') || 'dark';
        const accent = settings.accentColor || localStorage.getItem('ocal-settings-accent');
        document.documentElement.dataset.theme = mode;
        document.body.dataset.theme = mode;
        window.OcalColorHarmonizer?.applyHarmonizedTheme(accent, mode, document, false, false,
            localStorage.getItem('ocal-settings-gradient-style'));
    }

    applyThemeSettings();
    const api = window.electronAPI;
    api?.getSettings?.().then(settings => applyThemeSettings(settings || {})).catch(() => {});
    api?.onSettingsChanged?.(applyThemeSettings);
    api?.onRefreshExtensions?.(loadExtensions);
    api?.onExtensionsChanged?.(loadExtensions);
    loadExtensions();
})();
