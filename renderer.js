const addressInput = document.getElementById('address-input');
const tabList      = document.getElementById('tab-list');
const newTabBtn    = document.getElementById('new-tab-btn');
const bookmarkBar  = document.getElementById('bookmark-bar');

let tabs = [];
let activeTabId = null;
let currentBookmarks = [];
let currentFolders = [];
let tabGroups = [];
let lastSettings = null;

// ── HTML Fullscreen ────────────────────────────────────────────────────────
window.electronAPI.onHtmlFullscreen((isFullscreen) => {
    document.body.classList.toggle('fullscreen', isFullscreen);
    fsUrlOverlaySetVisible(isFullscreen);
});

// ── Fullscreen URL Bar Overlay ──────────────────────────────────────────────
(function initFsUrlOverlay() {
    const overlay      = document.getElementById('fs-url-overlay');
    const pill         = document.getElementById('fs-url-pill');
    const urlSummary   = document.getElementById('fs-url-summary');
    const inputWrap    = document.getElementById('fs-url-input-wrap');
    const fsInput      = document.getElementById('fs-address-input');
    const goBtn        = document.getElementById('fs-url-go-btn');
    const closeBtn     = document.getElementById('fs-url-close-btn');
    const lockIcon     = document.getElementById('fs-url-lock-icon');

    let hideTimer = null;
    let isExpanded = false;

    function showPill() {
        if (!overlay) return;
        overlay.style.display = 'flex';
        clearTimeout(hideTimer);
        if (!isExpanded) {
            hideTimer = setTimeout(hidePill, 3500);
        }
    }

    function hidePill() {
        if (isExpanded) return;
        if (overlay) overlay.style.display = 'none';
    }

    function expandInput() {
        if (!overlay || !pill || !inputWrap) return;
        isExpanded = true;
        clearTimeout(hideTimer);
        pill.style.display = 'none';
        inputWrap.style.display = 'flex';
        overlay.style.display = 'flex';
        // Pre-fill with current URL
        const currentUrl = addressInput ? addressInput.value : '';
        fsInput.value = currentUrl;
        setTimeout(() => {
            fsInput.focus();
            fsInput.select();
        }, 50);
        // Update lock icon based on HTTPS
        if (lockIcon) {
            if (currentUrl.startsWith('https://')) {
                lockIcon.className = 'fas fa-lock fs-url-lock-icon';
                lockIcon.style.color = 'var(--accent, #09f0a0)';
            } else {
                lockIcon.className = 'fas fa-lock-open fs-url-lock-icon';
                lockIcon.style.color = '#ffa750';
            }
        }
    }

    function collapseInput() {
        if (!overlay || !pill || !inputWrap) return;
        isExpanded = false;
        inputWrap.style.display = 'none';
        pill.style.display = 'flex';
        clearTimeout(hideTimer);
        hideTimer = setTimeout(hidePill, 2000);
    }

    function navigateFs() {
        const val = fsInput ? fsInput.value.trim() : '';
        if (!val) return;
        collapseInput();
        // Trigger navigation same way main address bar does
        if (addressInput) {
            addressInput.value = val;
            addressInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        }
    }

    // Expose to outer scope for fullscreen toggle
    window.fsUrlOverlaySetVisible = function(visible) {
        if (!overlay) return;
        if (visible) {
            showPill();
        } else {
            clearTimeout(hideTimer);
            isExpanded = false;
            if (inputWrap) inputWrap.style.display = 'none';
            if (pill) pill.style.display = 'flex';
            overlay.style.display = 'none';
        }
    };

    // Hover near top of screen to reveal pill in fullscreen
    document.addEventListener('mousemove', (e) => {
        if (!document.body.classList.contains('fullscreen')) return;
        if (e.clientY < 60) {
            showPill();
        }
    });

    // Pill click → expand input
    if (pill) pill.addEventListener('click', expandInput);

    // Go button
    if (goBtn) goBtn.addEventListener('click', navigateFs);

    // Close button
    if (closeBtn) closeBtn.addEventListener('click', collapseInput);

    // Enter key in input
    if (fsInput) {
        fsInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); navigateFs(); }
            if (e.key === 'Escape') { e.preventDefault(); collapseInput(); }
        });
    }

    // Sync URL summary whenever address bar changes
    if (addressInput) {
        const syncSummary = () => {
            if (urlSummary) {
                const val = addressInput.value || '';
                try {
                    const host = val.startsWith('http') ? new URL(val).hostname : val;
                    urlSummary.textContent = host || val || 'Click to navigate...';
                } catch { urlSummary.textContent = val || 'Click to navigate...'; }
            }
        };
        addressInput.addEventListener('input', syncSummary);
        // Also sync on tab switch via MutationObserver
        new MutationObserver(syncSummary).observe(addressInput, { attributes: true, attributeFilter: ['value'] });
    }
})();


// Horizontal scroll for tab bar on mouse wheel
if (tabList) {
    tabList.addEventListener('wheel', (e) => {
        if (e.deltaY !== 0) {
            e.preventDefault();
            tabList.scrollLeft += e.deltaY * 0.8;
        }
    }, { passive: false });
}


window.electronAPI.on('load-progress', (e, { id, progress }) => {
    // 1. Progress bar removed from UI - only handling internal tab states
    
    // 2. Update the specific tab's internal loading state
    const targetTab = tabs.find(t => t.id === id);
    if (targetTab) {
        const wasLoading = targetTab.loading;
        targetTab.loading = progress > 0 && progress < 100;
        
        // Only re-render if the loading state actually changed (start or finish)
        if (wasLoading !== targetTab.loading) {
            renderTabs();
        }
    }
});

// ── Tab Rendering ──────────────────────────────────────────────────────────
function renderTabs() {
    const selectionChanged = tabList.dataset.activeId !== String(activeTabId);
    tabList.dataset.activeId = activeTabId;
    tabList.innerHTML = '';
    const groupContainers = new Map();

    tabs.forEach((tab, index) => {
        let parentContainer = tabList;

        // If tab is in a group, setup or retrieve its group container
        if (tab.groupId) {
            const group = tabGroups.find(g => g.id === tab.groupId) || { id: tab.groupId, color: '#a855f7', name: '', collapsed: false };

            if (!groupContainers.has(tab.groupId)) {
                const groupContainer = document.createElement('div');
                groupContainer.className = 'tab-group-container' + (group.collapsed ? ' collapsed' : '');
                groupContainer.style.setProperty('--group-color', group.color || '#a855f7');
                groupContainer.dataset.groupId = group.id;

                const header = document.createElement('button');
                header.type = 'button';
                header.className = 'tab-group-header';
                const tabCount = tabs.filter(t => t.groupId === group.id).length;
                const summary = `${group.name || 'Tab group'} · ${tabCount} ${tabCount === 1 ? 'tab' : 'tabs'}`;
                header.title = `${summary}
Click to ${group.collapsed ? 'expand' : 'collapse'} · Right-click for options`;
                header.setAttribute('aria-label', summary);
                header.setAttribute('aria-expanded', String(!group.collapsed));
                header.innerHTML = `
                    <span class="tab-group-dot"></span>
                    <span class="tab-group-name"></span>
                    <span class="tab-group-count">${tabCount}</span>
                    <i class="fas fa-chevron-down" aria-hidden="true"></i>
                `;
                header.querySelector('.tab-group-name').textContent = group.name || '';

                header.onclick = (e) => {
                    e.stopPropagation();
                    window.electronAPI.send('toggle-group-collapse', group.id);
                };

                header.ondragover = (e) => {
                    const tabIndex = parseInt(e.dataTransfer.getData('tab-index'));
                    const tab = tabs[tabIndex];
                    if (tab && tab.isSplit) return;
                    e.preventDefault();
                    header.classList.add('drag-over');
                };
                header.ondragleave = () => header.classList.remove('drag-over');
                header.ondrop = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    header.classList.remove('drag-over');
                    groupContainer.classList.remove('drag-over');
                    const tabIndex = parseInt(e.dataTransfer.getData('tab-index'));
                    const tab = tabs[tabIndex];
                    if (tab && tab.isSplit) {
                        showToast('Split screen tabs cannot join tab groups. Group other tabs instead.', 'fa-layer-group');
                        return;
                    }
                    if (tab && tab.id) {
                        window.electronAPI.send('add-to-group', { tabId: tab.id, groupId: group.id });
                    }
                };

                header.oncontextmenu = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = header.getBoundingClientRect();
                    window.electronAPI.send('open-tab-group-popup', { 
                        groupId: group.id, 
                        x: rect.left, 
                        y: rect.bottom + 5 
                    });
                };

                groupContainer.ondragover = (e) => {
                    const tabIndex = parseInt(e.dataTransfer.getData('tab-index'));
                    const tab = tabs[tabIndex];
                    if (tab && tab.isSplit) return;
                    e.preventDefault();
                    groupContainer.classList.add('drag-over');
                };
                groupContainer.ondragleave = (e) => {
                    if (!groupContainer.contains(e.relatedTarget)) {
                        groupContainer.classList.remove('drag-over');
                    }
                };
                groupContainer.ondrop = (e) => {
                    groupContainer.classList.remove('drag-over');
                    const tabIndex = parseInt(e.dataTransfer.getData('tab-index'));
                    const tab = tabs[tabIndex];
                    if (tab && tab.isSplit) return;
                    if (tab && tab.id && tab.groupId !== group.id) {
                        e.preventDefault();
                        e.stopPropagation();
                        window.electronAPI.send('add-to-group', { tabId: tab.id, groupId: group.id });
                    }
                };

                groupContainer.appendChild(header);
                tabList.appendChild(groupContainer);
                groupContainers.set(tab.groupId, groupContainer);
            }

            parentContainer = groupContainers.get(tab.groupId);
        }

        const group = tab.groupId ? tabGroups.find(g => g.id === tab.groupId) : null;
        const isCollapsed = group && group.collapsed;

        const el = document.createElement('div');
        el.className = `tab-item ${tab.id === activeTabId ? 'active' : ''} ${tab.groupId ? 'grouped' : ''} ${isCollapsed ? 'collapsed' : ''} ${tab.isSplit ? 'split-tab' : ''}`;
        if (tab.groupId && group) {
            el.style.setProperty('--group-color', group.color);
        }
        el.draggable = tabs.length > 1;

        el.ondragstart = (e) => {
            e.dataTransfer.setData('tab-index', index);
            el.classList.add('dragging');
            if (!tab.isSplit) {
                window.electronAPI.send('tab-drag-start', tab.id);
            }
            tabList.classList.add('dragging-active');
        };

        el.ondragover = (e) => {
            e.preventDefault();
            const rect = el.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const isCenter = x > rect.width * 0.25 && x < rect.width * 0.75;
            
            const draggedIndex = parseInt(e.dataTransfer.getData('tab-index'));
            const draggedTab = tabs[draggedIndex];
            const isSplitInvolved = tab.isSplit || (draggedTab && draggedTab.isSplit);

            if (isCenter && !isSplitInvolved) {
                el.classList.add('group-target');
                el.classList.remove('drag-over');
            } else {
                el.classList.add('drag-over');
                el.classList.remove('group-target');
            }
        };

        el.ondragleave = () => el.classList.remove('drag-over', 'group-target');

        el.ondrop = (e) => {
            e.preventDefault();
            e.stopPropagation();
            el.classList.remove('drag-over', 'group-target');
            const fromIndex = parseInt(e.dataTransfer.getData('tab-index'));
            const toIndex = index;
            
            const rect = el.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const isGroupDrop = x > rect.width * 0.25 && x < rect.width * 0.75;

            if (fromIndex !== toIndex) {
                const sourceTab = tabs[fromIndex];
                const targetTab = tabs[toIndex];

                if (isGroupDrop) {
                    // DO NOT ACCEPT GROUPING IF EITHER TAB IS A SPLIT SCREEN TAB
                    if (sourceTab?.isSplit || targetTab?.isSplit) {
                        showToast('Split screen tabs cannot join tab groups. Group other tabs instead.', 'fa-layer-group');
                        return;
                    }
                    if (targetTab.groupId) {
                        window.electronAPI.send('add-to-group', { tabId: sourceTab.id, groupId: targetTab.groupId });
                    } else {
                        window.electronAPI.send('create-tab-group', { 
                            name: '', 
                            color: '#a855f7', 
                            tabIds: [sourceTab.id, targetTab.id] 
                        });
                    }
                } else {
                    window.electronAPI.send('reorder-tabs', { fromIndex, toIndex });
                }
            }
        };

        el.ondragend = () => {
            el.classList.remove('dragging', 'drag-over', 'group-target');
            window.electronAPI.send('tab-drag-end');
            tabList.classList.remove('dragging-active');
        };

        el.oncontextmenu = (e) => {
            e.preventDefault();
            showTabContextMenu(e, tab.id);
        };
        
        if (tab.isSplit) {
            el.classList.add('split-tab');
            const activeSide = tab.focusedSide || 'left';
            const isTabActive = tab.id === activeTabId;
            const active1 = (isTabActive && activeSide === 'left') ? 'active' : '';
            const active2 = (isTabActive && activeSide === 'right') ? 'active' : '';
            
            const fakeTab1 = { url: tab.url, favicon: tab.favicon, emoji: tab.emoji };
            const fakeTab2 = { url: tab.url2, favicon: tab.favicon2, emoji: tab.emoji2 };
            const isGroupActive = ((tab.id == activeTabId || String(tab.id) === String(activeTabId)) && !!(tab.groupId || (group && group.id)));
            const tint1 = (isGroupActive && activeSide === 'left') ? '#FFFFFF' : (group ? group.color : null);
            const tint2 = (isGroupActive && activeSide === 'right') ? '#FFFFFF' : (group ? group.color : null);
            const iconHtml1 = getTabIconHtml(fakeTab1, tint1);
            const iconHtml2 = getTabIconHtml(fakeTab2, tint2);
            
            const title1 = getSimplifiedTitle(tab.title, tab.url);
            const title2 = getSimplifiedTitle(tab.title2, tab.url2);

            el.innerHTML = `
                <div class="sub-tab-half ${active1}" data-side="left" title="${title1}">
                    ${iconHtml1}
                    <span class="sub-title">${title1}</span>
                </div>
                <div class="sub-tab-divider"></div>
                <div class="sub-tab-half ${active2}" data-side="right" title="${title2}">
                    ${iconHtml2}
                    <span class="sub-title">${title2}</span>
                </div>
                ${(tab.audible || tab.muted) ? `
                    <button class="tab-audio-btn ${tab.muted ? 'is-muted' : 'is-playing'}" data-tab-id="${tab.id}" title="${tab.muted ? 'Unmute tab' : 'Mute tab'}" aria-label="${tab.muted ? 'Unmute tab' : 'Mute tab'}">
                        <i class="fas ${tab.muted ? 'fa-volume-xmark' : 'fa-volume-high'}"></i>
                    </button>
                ` : ''}
                <button class="tab-close" data-id="${tab.id}" title="Close split workspace" aria-label="Close split workspace"><i class="fas fa-times"></i></button>
            `;

            el.querySelectorAll('.sub-tab-half').forEach(half => {
                half.onclick = (e) => {
                    e.stopPropagation();
                    const side = half.getAttribute('data-side');
                    tab.focusedSide = side;
                    window.electronAPI.send('focus-split-side', { tabId: tab.id, side });
                    if (activeTabId !== tab.id) {
                        activeTabId = tab.id;
                        window.electronAPI.switchTab(tab.id);
                    }
                    renderTabs();
                };
            });
        } else {
            el.classList.remove('split-tab');
            const isGroupActive = ((tab.id == activeTabId || String(tab.id) === String(activeTabId)) && !!(tab.groupId || (group && group.id)));
            const tabTint = isGroupActive ? '#FFFFFF' : (group ? 'var(--group-ink)' : null);
            const iconHtml = getTabIconHtml(tab, tabTint);
            const simplifiedTitle = getSimplifiedTitle(tab.title, tab.url);
            el.innerHTML = `
                ${iconHtml}
                <span class="tab-title">${simplifiedTitle}</span>
                ${(tab.audible || tab.muted) ? `
                    <button class="tab-audio-btn ${tab.muted ? 'is-muted' : 'is-playing'}" data-tab-id="${tab.id}" title="${tab.muted ? 'Unmute tab' : 'Mute tab'}" aria-label="${tab.muted ? 'Unmute tab' : 'Mute tab'}">
                        <i class="fas ${tab.muted ? 'fa-volume-xmark' : 'fa-volume-high'}"></i>
                    </button>
                ` : ''}
                <button class="tab-close" data-id="${tab.id}" title="Close tab" aria-label="Close tab"><i class="fas fa-times"></i></button>
            `;
        }

        el.onclick = (e) => {
            const audioBtn = e.target.closest('.tab-audio-btn');
            if (audioBtn) {
                e.stopPropagation();
                e.preventDefault();
                const tid = audioBtn.getAttribute('data-tab-id') || tab.id;
                window.electronAPI.send('toggle-tab-mute', tid);
                return;
            }
            if (e.target.closest('.tab-close')) return;
            if (e.target.closest('.sub-tab-half')) return;
            if (activeTabId !== tab.id) {
                activeTabId = tab.id;
                window.electronAPI.switchTab(tab.id);
                renderTabs();
                updatePageTimeChip(tab.id);
                updateMediaMasterIcon(tab.id);
            }
        };
        parentContainer.appendChild(el);
    });

    if (selectionChanged && tabList.clientWidth) {
        tabList.querySelector('.tab-item.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    // Capture-phase delegated listener for horizontal tabs (#tab-list)
    const tabListEl = document.getElementById('tab-list');
    if (tabListEl && !tabListEl.dataset.tabCloseDelegated) {
        tabListEl.dataset.tabCloseDelegated = 'true';
        tabListEl.addEventListener('click', (e) => {
            const audioBtn = e.target.closest('.tab-audio-btn');
            if (audioBtn) {
                e.stopPropagation();
                e.preventDefault();
                const tabId = audioBtn.getAttribute('data-tab-id');
                if (tabId) {
                    window.electronAPI.send('toggle-tab-mute', tabId);
                }
                return;
            }
            const closeBtn = e.target.closest('.tab-close');
            if (closeBtn) {
                e.stopPropagation();
                e.preventDefault();
                const tabId = closeBtn.getAttribute('data-id');
                if (tabId) {
                    window.electronAPI.closeTab(tabId);
                }
            }
        }, true);
    }

    // Direct button listener fallback
    document.querySelectorAll('.tab-close').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            e.preventDefault();
            const tabId = btn.getAttribute('data-id');
            if (tabId) {
                window.electronAPI.closeTab(tabId);
            }
        };
    });

    // ── Render Vertical Tabs (Arc / Crescent / Edge style) ────────
    const vtTabList = document.getElementById('vt-tab-list');
    const vtTabCount = document.getElementById('vt-tab-count');
    if (vtTabCount) {
        vtTabCount.textContent = tabs.length;
    }

    if (vtTabList) {
        const previousScroll = vtTabList.scrollTop;
        const focusedGroup = document.activeElement?.dataset.groupId;
        vtTabList.innerHTML = '';
        const vtProcessedGroups = new Map();

        tabs.forEach((tab, index) => {
            if (tab.groupId && !vtProcessedGroups.has(tab.groupId)) {
                const group = tabGroups.find(g => g.id === tab.groupId);
                if (group) {
                    // Create wrapper container
                    const groupWrapper = document.createElement('div');
                    groupWrapper.className = 'vt-group-wrapper';
                    groupWrapper.style.setProperty('--group-color', group.color);

                    const groupHeader = document.createElement('button');
                    groupHeader.type = 'button';
                    groupHeader.setAttribute('aria-expanded', String(!group.collapsed));
                    groupHeader.dataset.groupId = group.id;
                    groupHeader.className = 'vt-group-header' + (!group.name ? ' no-name' : '') + (group.collapsed ? ' collapsed' : '');
                    groupHeader.style.setProperty('--group-color', group.color);
                    const groupTitle = group.name?.trim() || 'Tab group';
                    const groupCount = tabs.filter(t => t.groupId === group.id).length;
                    groupHeader.innerHTML = `
                        <span class="vt-group-header-left">
                            <span class="vt-group-dot"></span>
                            <span class="vt-group-name"></span>
                        </span>
                        <span class="vt-group-header-right">
                            <span class="vt-group-badge">${groupCount}</span>
                            <i class="fas fa-chevron-down vt-group-chevron"></i>
                        </span>
                    `;
                    groupHeader.querySelector('.vt-group-name').textContent = groupTitle;
                    groupHeader.setAttribute('aria-label', groupTitle + ', ' + groupCount + (groupCount === 1 ? ' tab' : ' tabs'));
                    groupHeader.title = `${groupTitle} (Click to toggle collapse)`;
                    groupHeader.onclick = () => window.electronAPI.send('toggle-group-collapse', group.id);

                    groupHeader.ondragover = (e) => {
                        const tabIndex = parseInt(e.dataTransfer.getData('tab-index'));
                        const tab = tabs[tabIndex];
                        if (tab && tab.isSplit) return;
                        e.preventDefault();
                        groupHeader.classList.add('drag-over');
                    };
                    groupHeader.ondragleave = () => groupHeader.classList.remove('drag-over');
                    groupHeader.ondrop = (e) => {
                        e.preventDefault();
                        groupHeader.classList.remove('drag-over');
                        const tabIndex = parseInt(e.dataTransfer.getData('tab-index'));
                        const tab = tabs[tabIndex];
                        if (tab && tab.isSplit) {
                            showToast('Split screen tabs cannot join tab groups. Group other tabs instead.', 'fa-layer-group');
                            return;
                        }
                        if (tab && tab.id) {
                            window.electronAPI.send('add-to-group', { tabId: tab.id, groupId: group.id });
                        }
                    };

                    groupHeader.oncontextmenu = (e) => {
                        e.preventDefault();
                        const rect = groupHeader.getBoundingClientRect();
                        window.electronAPI.send('open-tab-group-popup', { 
                            groupId: group.id, 
                            x: rect.left, 
                            y: rect.bottom + 5 
                        });
                    };
                    groupWrapper.appendChild(groupHeader);
                    vtTabList.appendChild(groupWrapper);
                    vtProcessedGroups.set(tab.groupId, groupWrapper);
                }
            }

            const group = tab.groupId ? tabGroups.find(g => g.id === tab.groupId) : null;
            const wrapper = vtProcessedGroups.get(tab.groupId);
            if (wrapper && tab.id === activeTabId) wrapper.classList.add('contains-active');
            if (group?.collapsed) return;

            const vtEl = document.createElement('div');
            vtEl.className = `vt-tab-item ${tab.id === activeTabId ? 'active' : ''} ${tab.groupId ? 'grouped' : ''} ${tab.isSplit ? 'split-tab' : ''}`;
            if (tab.groupId && group) {
                vtEl.style.setProperty('--group-color', group.color);
            }
            vtEl.draggable = tabs.length > 1;

            vtEl.ondragstart = (e) => {
                e.dataTransfer.setData('tab-index', index);
                vtEl.classList.add('dragging');
                if (!tab.isSplit) {
                    window.electronAPI.send('tab-drag-start', tab.id);
                }
                vtTabList.classList.add('dragging-active');
            };

            vtEl.ondragover = (e) => {
                e.preventDefault();
                vtEl.classList.add('drag-over');
            };

            vtEl.ondragleave = () => vtEl.classList.remove('drag-over');

            vtEl.ondrop = (e) => {
                e.preventDefault();
                vtEl.classList.remove('drag-over');
                const fromIndex = parseInt(e.dataTransfer.getData('tab-index'));
                const toIndex = index;
                if (tabs[fromIndex] && fromIndex !== toIndex) {
                    window.electronAPI.send('reorder-tabs', { fromIndex, toIndex });
                }
            };

            vtEl.ondragend = () => {
                vtEl.classList.remove('dragging', 'drag-over');
                window.electronAPI.send('tab-drag-end');
                vtTabList.classList.remove('dragging-active');
            };

            vtEl.oncontextmenu = (e) => {
                e.preventDefault();
                showTabContextMenu(e, tab.id);
            };

            const simplifiedTitle = getSimplifiedTitle(tab.title, tab.url);
            const isGroupActive = ((tab.id == activeTabId || String(tab.id) === String(activeTabId)) && !!(tab.groupId || (group && group.id)));
            const tabTint = isGroupActive ? '#FFFFFF' : (group ? group.color : null);
            const iconHtml = getTabIconHtml(tab, tabTint);

            if (tab.isSplit) {
                const active1 = ((tab.id == activeTabId || String(tab.id) === String(activeTabId)) && tab.focusedSide === 'left') ? 'active' : '';
                const active2 = ((tab.id == activeTabId || String(tab.id) === String(activeTabId)) && tab.focusedSide === 'right') ? 'active' : '';
                const fakeTab1 = { url: tab.url, favicon: tab.favicon, emoji: tab.emoji, id: tab.id, groupId: tab.groupId };
                const fakeTab2 = { url: tab.url2, favicon: tab.favicon2, emoji: tab.emoji2, id: tab.id, groupId: tab.groupId };
                const tint1 = (isGroupActive && tab.focusedSide === 'left') ? '#FFFFFF' : (group ? group.color : null);
                const tint2 = (isGroupActive && tab.focusedSide === 'right') ? '#FFFFFF' : (group ? group.color : null);
                const iconHtml1 = getTabIconHtml(fakeTab1, tint1);
                const iconHtml2 = getTabIconHtml(fakeTab2, tint2);
                const title1 = getSimplifiedTitle(tab.title, tab.url);
                const title2 = getSimplifiedTitle(tab.title2, tab.url2);

                vtEl.innerHTML = `
                    <div class="vt-tab-content vt-split-content">
                        <div class="vt-split-pane ${active1}" data-side="left">
                            ${iconHtml1}
                            <span class="vt-split-title"></span>
                        </div>
                        <div class="vt-split-divider"></div>
                        <div class="vt-split-pane ${active2}" data-side="right">
                            ${iconHtml2}
                            <span class="vt-split-title"></span>
                        </div>
                    </div>
                    ${(tab.audible || tab.muted) ? `
                        <button class="vt-audio-btn ${tab.muted ? 'is-muted' : 'is-playing'}" data-tab-id="${tab.id}" title="${tab.muted ? 'Unmute tab' : 'Mute tab'}" aria-label="${tab.muted ? 'Unmute tab' : 'Mute tab'}">
                            <i class="fas ${tab.muted ? 'fa-volume-xmark' : 'fa-volume-high'}"></i>
                        </button>
                    ` : ''}
                    <button class="vt-tab-close" data-id="${tab.id}" title="Close split workspace"><i class="fas fa-times"></i></button>
                `;

                vtEl.querySelectorAll('.vt-split-pane').forEach(pane => {
                    pane.title = pane.dataset.side === 'left' ? title1 : title2;
                    pane.querySelector('.vt-split-title').textContent = pane.title;
                    pane.onclick = (e) => {
                        e.stopPropagation();
                        const side = pane.getAttribute('data-side');
                        tab.focusedSide = side;
                        window.electronAPI.send('focus-split-side', { tabId: tab.id, side });
                        if (activeTabId !== tab.id) {
                            activeTabId = tab.id;
                            window.electronAPI.switchTab(tab.id);
                        }
                        renderTabs();
                    };
                });
            } else {
                vtEl.title = tab.title || tab.url || 'Tab';
                vtEl.innerHTML = `
                    <div class="vt-tab-favicon">${iconHtml}</div>
                    <div class="vt-tab-info">
                        <span class="vt-tab-title"></span>
                    </div>
                    ${(tab.audible || tab.muted) ? `
                        <button class="vt-audio-btn ${tab.muted ? 'is-muted' : 'is-playing'}" data-tab-id="${tab.id}" title="${tab.muted ? 'Unmute tab' : 'Mute tab'}" aria-label="${tab.muted ? 'Unmute tab' : 'Mute tab'}">
                            <i class="fas ${tab.muted ? 'fa-volume-xmark' : 'fa-volume-high'}"></i>
                        </button>
                    ` : ''}
                    <button class="vt-tab-close" data-id="${tab.id}" title="Close tab"><i class="fas fa-times"></i></button>
                `;
                vtEl.querySelector('.vt-tab-title').textContent = simplifiedTitle;
            }

            vtEl.onclick = (e) => {
                const audioBtn = e.target.closest('.vt-audio-btn');
                if (audioBtn) {
                    e.stopPropagation();
                    e.preventDefault();
                    const tid = audioBtn.getAttribute('data-tab-id') || tab.id;
                    window.electronAPI.send('toggle-tab-mute', tid);
                    return;
                }
                if (e.target.closest('.vt-tab-close')) return;
                if (e.target.closest('.vt-split-pane')) return;
                if (activeTabId !== tab.id) {
                    activeTabId = tab.id;
                    window.electronAPI.switchTab(tab.id);
                    renderTabs();
                    updatePageTimeChip(tab.id);
                    updateMediaMasterIcon(tab.id);
                }
            };

            // Append grouped tabs into their wrapper, ungrouped into vtTabList
            if (tab.groupId && vtProcessedGroups.has(tab.groupId)) {
                vtProcessedGroups.get(tab.groupId).appendChild(vtEl);
            } else {
                vtTabList.appendChild(vtEl);
            }
        });

        vtTabList.scrollTop = previousScroll;
        if (selectionChanged && vtTabList.clientHeight) {
            vtTabList.querySelector('.vt-tab-item.active, .contains-active > .collapsed')?.scrollIntoView({ block: 'nearest' });
        }
        if (focusedGroup) {
            const header = Array.from(vtTabList.querySelectorAll('.vt-group-header')).find(el => el.dataset.groupId === focusedGroup);
            header?.focus({ preventScroll: true });
        }
        vtTabList.querySelectorAll('.vt-tab-close').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                window.electronAPI.closeTab(btn.getAttribute('data-id'));
            };
        });
    }
}

window.electronAPI.onTabsChanged((data) => {
    tabs = data.tabs;
    activeTabId = data.activeTabId;
    tabGroups = data.groups || [];
    const active = tabs.find(t => t.id === activeTabId);
    
    const splitBtn = document.getElementById('split-screen-btn');
    if (splitBtn) {
        splitBtn.classList.toggle('active', active ? !!active.isSplit : false);
    }
    
    if (active && addressInput) {
        syncOmnibox(active.url);
        updatePageTimeChip(active.id);
        updateSidebarActiveStates(active.url);
    }
    if (lastSettings) applyGlobalSettings(lastSettings);
    renderTabs();
    if (activeTabId) updateMediaMasterIcon(activeTabId);
    if (typeof checkTabAudioDucking === 'function') checkTabAudioDucking();
});

window.electronAPI.onUpdateURL((data) => {
    const tab = tabs.find(t => t.id === data.id);
    if (tab) { 
        if (data.side && tab.isSplit) {
            tab.focusedSide = data.side;
        }
        if (data.side === 'right' && tab.isSplit) {
            tab.url2 = data.url;
            if (data.title) tab.title2 = data.title;
            if (data.favicon) tab.favicon2 = data.favicon;
        } else {
            tab.url = data.url; 
            if (data.title) tab.title = data.title;
            if (data.favicon) tab.favicon = data.favicon;
        }
    }
    if (data.id === activeTabId && addressInput) {
        syncOmnibox(data.url);
        updatePageTimeChip(data.id);
        if (lastSettings) applyGlobalSettings(lastSettings);
        updateMediaMasterIcon(data.id); // Refresh for navigation
        updateSidebarActiveStates(data.url);
    }
    renderTabs();
});

window.electronAPI.onFaviconUpdated((data) => {
    const tab = tabs.find(t => t.id === data.id);
    if (tab) {
        tab.favicon = data.favicon;
        renderTabs();
    }
});

window.electronAPI.on('tab-audio-status-changed', (e, { id, isAudible, muted }) => {
    const tab = tabs.find(t => t.id === id);
    if (tab) {
        tab.audible = isAudible;
        if (muted !== undefined) tab.muted = muted;
        renderTabs();
    }
    if (typeof checkTabAudioDucking === 'function') checkTabAudioDucking();
});

window.electronAPI.on('tab-media-status-changed', (e, { id, isPlaying }) => {
    const tab = tabs.find(t => t.id === id);
    if (tab) {
        tab.isPlayingMedia = isPlaying;
    }
    if (typeof checkTabAudioDucking === 'function') checkTabAudioDucking();
});

window.electronAPI.on('split-side-focused', (e, { tabId, side }) => {
    const tab = tabs.find(t => t.id === tabId);
    if (tab) {
        tab.focusedSide = side;
        renderTabs();
    }
});

function syncOmnibox(url) {
    if (url && (url.includes('offline.html') || url.startsWith('ocal://offline'))) {
        url = 'ocal://offline';
    }
    const isHome = !url || url.includes('home.html');
    const displayUrl = isHome ? '' : formatDisplayUrl(url);
    if (addressInput) addressInput.value = displayUrl;

    const identityBtn = document.getElementById('identity-btn');
    
    if (identityBtn) {
        if (isHome || url.startsWith('ocal://') || url.startsWith('file://') || url.startsWith('chrome-extension://')) {
            identityBtn.style.display = 'none';
        } else {
            identityBtn.style.display = 'flex';
            const isHttp = url.startsWith('http://');
            if (isHttp) {
                identityBtn.innerHTML = '<i class="fas fa-lock-open site-lock-icon insecure"></i>';
                identityBtn.classList.add('insecure');
                identityBtn.title = 'Connection is not secure (HTTP)';
            } else {
                identityBtn.innerHTML = '<i class="fas fa-lock site-lock-icon secure"></i>';
                identityBtn.classList.remove('insecure');
                identityBtn.title = 'Connection is secure (HTTPS)';
            }
        }
    }
    
    updatePrettyUrl(displayUrl);
    updateOmniboxIcon(url);
    updateHeartStatus(url);
}

function updatePrettyUrl(url) {
    const prettyEl = document.getElementById('pretty-url');
    if (!prettyEl) return;
    if (!url) { prettyEl.innerHTML = ''; return; }

    // Intercept offline page immediately so file path never renders
    if (url.includes('offline.html') || url.startsWith('ocal://offline')) {
        prettyEl.innerHTML = `<span class="protocol">ocal://</span><span class="domain">offline</span>`;
        return;
    }

    if (url.startsWith('chrome-extension://')) {
        const afterScheme = url.replace('chrome-extension://', '');
        const slashIdx = afterScheme.indexOf('/');
        const extId = slashIdx !== -1 ? afterScheme.substring(0, slashIdx) : afterScheme;
        const extPath = slashIdx !== -1 ? afterScheme.substring(slashIdx) : '';
        prettyEl.innerHTML = `<span class="protocol">chrome-extension://</span><span class="domain">${extId}</span><span class="path">${extPath}</span>`;
        return;
    }

    if (url.startsWith('ocal://')) {
        const parts = url.split(' / ');
        if (parts.length > 1) {
            prettyEl.innerHTML = `<span class="protocol">ocal://</span><span class="domain">${parts[0].replace('ocal://', '')}</span><span class="slash">/</span><span class="path">${parts[1]}</span>`;
        } else {
            prettyEl.innerHTML = `<span class="protocol">ocal://</span><span class="domain">${url.replace('ocal://', '')}</span>`;
        }
        return;
    }

    try {
        let rawUrl = url;
        if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://') && !rawUrl.startsWith('file://') && !rawUrl.startsWith('ocal://') && !rawUrl.startsWith('chrome-extension://')) {
            rawUrl = 'https://' + rawUrl;
        }
        const urlObj = new URL(rawUrl);
        const isHttp = urlObj.protocol === 'http:';
        const protocol = urlObj.protocol + '//';
        if (urlObj.protocol === 'file:') {
            if (url.includes('offline.html')) {
                prettyEl.innerHTML = `<span class="protocol">ocal://</span><span class="domain">offline</span>`;
                return;
            }
            const decodedPath = decodeURIComponent(urlObj.pathname).replace(/^\/([A-Za-z]:)/, '$1');
            prettyEl.innerHTML = `<span class="protocol">file:///</span><span class="path">${decodedPath}</span>`;
            return;
        }
        const domain = urlObj.hostname || '';
        const path = urlObj.pathname + urlObj.search + urlObj.hash;
        
        prettyEl.innerHTML = `<span class="protocol ${isHttp ? 'insecure' : ''}">${protocol}</span>${domain ? `<span class="domain">${domain}</span>` : ''}<span class="path">${path === '/' || path === '///' ? '' : path}</span>`;
    } catch (e) {
        prettyEl.innerText = url;
    }
}

function updateHeartStatus(url) {
    const heartBtn = document.getElementById('bookmark-heart-btn');
    if (!heartBtn) return;
    const isBookmarked = currentBookmarks.some(b => b.url === url);
    heartBtn.classList.toggle('active', isBookmarked);
    heartBtn.innerHTML = '<i data-lucide="heart"></i>';
    if (window.IconEnhancer) window.IconEnhancer.enhance(heartBtn);
}

function formatDisplayUrl(url) {
    if (!url) return '';
    if (url.includes('offline.html') || (url.startsWith('file://') && url.includes('offline.html')) || url.startsWith('ocal://offline')) {
        return 'ocal://offline';
    }
    if (url.startsWith('chrome-extension://')) return url;
    if (url.includes('home.html')) return '';
    if (url.includes('settings.html') || url.startsWith('ocal://settings')) {
        try {
            let section = '';
            if (url.includes('#')) {
                section = url.split('#')[1];
            } else if (url.startsWith('ocal://settings/')) {
                section = url.split('ocal://settings/')[1];
            }
            if (section) {
                const secClean = section.split('/')[0].split('?')[0];
                return `ocal://settings / ${secClean.toLowerCase()}`;
            }
        } catch(e) {}
        return 'ocal://settings';
    }
    if (url.includes('certificate-viewer.html')) {
        try {
            const host = new URL(url).searchParams.get('host');
            return `ocal://certificate-viewer?host=${host}`;
        } catch(e) {}
        return 'ocal://certificate-viewer';
    }
    if (url.includes('photo-editor.html') || url.startsWith('ocal://photo-view') || url.startsWith('ocal://photo-editor') || url.startsWith('ocal://image-viewer')) {
        try {
            const u = new URL(url.startsWith('file://') || url.startsWith('ocal://') ? url : 'http://' + url);
            const fileParam = u.searchParams.get('file');
            if (fileParam) {
                const fileName = decodeURIComponent(fileParam.split('/').pop().split('\\').pop().split('?')[0]);
                return `ocal://photo-view / ${fileName}`;
            }
        } catch(e) {}
        return 'ocal://photo-view';
    }
    if (url.includes('pdf-viewer.html') || url.startsWith('ocal://pdf-viewer') || url.startsWith('ocal://pdf')) {
        try {
            const u = new URL(url);
            const fileParam = u.searchParams.get('file');
            if (fileParam) {
                const fileName = decodeURIComponent(fileParam.split('/').pop().split('\\').pop().split('?')[0]);
                return `ocal://pdf / ${fileName}`;
            }
        } catch(e) {}
        return 'ocal://pdf';
    }
    if (url.includes('file-manager.html') || url.startsWith('ocal://file-manager')) return 'ocal://file-manager';
    if (url.includes('music-player.html') || url.startsWith('ocal://music-player') || url.startsWith('ocal://music')) {
        try {
            const u = new URL(url.startsWith('file://') || url.startsWith('ocal://') ? url : 'http://' + url);
            const songParam = u.searchParams.get('song') || u.searchParams.get('track');
            if (songParam) {
                const songName = decodeURIComponent(songParam.split('/').pop().split('\\').pop());
                return `ocal://music / ${songName}`;
            }
        } catch(e) {}
        return 'ocal://music';
    }
    if (url.includes('extension-store.html') || (url.startsWith('file://') && url.includes('extension-store')) || url.startsWith('ocal://store') || url.startsWith('ocal://webstore') || url.startsWith('ocal://extension-store')) {
        return 'ocal://store';
    }
    if (url.includes('extensions.html') || (url.startsWith('file://') && url.includes('extensions.html')) || url.startsWith('ocal://extensions')) {
        return 'ocal://extensions';
    }
    if (url.includes('ai-sidebar.html') || url.startsWith('ocal://ai-sidebar') || url.startsWith('ocal://ai')) return 'ocal://ai';
    if (url.includes('hexgl') || url.startsWith('ocal://hexgl') || url.startsWith('ocal://arcade/hexgl')) return 'ocal://hexgl';
    if (url.includes('games.html') || url.startsWith('ocal://games') || url.startsWith('ocal://arcade')) return 'ocal://games';
    if (url.includes('snake.html') || url.startsWith('ocal://snake')) return 'ocal://snake';
    if (url.includes('tetris.html') || url.startsWith('ocal://tetris') || url.startsWith('ocal://grid')) return 'ocal://tetris';
    if (url.includes('game.html') || url.startsWith('ocal://pulse') || url.startsWith('ocal://runner')) return 'ocal://pulse';
    if (url.includes('2048.html') || url.startsWith('ocal://2048')) return 'ocal://2048';
    if (url.includes('pong.html') || url.startsWith('ocal://pong')) return 'ocal://pong';
    if (url.includes('breakout.html') || url.startsWith('ocal://breakout')) return 'ocal://breakout';
    if (url.includes('focus.html') || url.startsWith('ocal://focus') || url.startsWith('ocal://focus-flow')) return 'ocal://focus';
    if (url.includes('mindful-shield.html') || url.startsWith('ocal://mindful-shield') || url.startsWith('ocal://safe-shield')) return 'ocal://mindful-shield';
    if (url.includes('whats-new.html')) return 'ocal://whats-new';
    if (url.includes('onboarding.html') || url.includes('welcome.html')) return 'ocal://onboarding';
    if (url.includes('suspended.html')) return 'ocal://suspended';
    if (url.includes('ssl-warning.html') || url.startsWith('ocal://ssl-warning')) {
        try {
            const u = new URL(url.startsWith('file://') || url.startsWith('ocal://') ? url : 'https://' + url);
            const target = u.searchParams.get('url');
            if (target) return target;
        } catch(e) {}
        return 'ocal://privacy-error';
    }
    if (url.includes('security-warning.html') || url.startsWith('ocal://security-warning')) {
        try {
            const u = new URL(url.startsWith('file://') || url.startsWith('ocal://') ? url : 'https://' + url);
            const target = u.searchParams.get('url');
            if (target) return target;
        } catch(e) {}
        return 'ocal://security-warning';
    }
    if (url.includes('offline.html') || (url.startsWith('file://') && url.includes('offline.html')) || url.startsWith('ocal://offline')) {
        return 'ocal://offline';
    }
    return url;
}

function getSimplifiedTitle(title, url) {
    if (!title) return 'New Tab';
    if (!url || url.includes('home.html') || url.startsWith('ocal://home')) return 'Home';
    if (url.includes('photo-editor.html') || url.startsWith('ocal://photo-view') || url.startsWith('ocal://photo-editor') || url.startsWith('ocal://image-viewer')) {
        try {
            const u = new URL(url);
            const fileParam = u.searchParams.get('file');
            if (fileParam) {
                const fileName = decodeURIComponent(fileParam.split('/').pop().split('\\').pop().split('?')[0]);
                return fileName || 'Photo View';
            }
        } catch(e) {}
        return 'Photo View';
    }
    if (url.includes('ai-sidebar.html') || url.startsWith('ocal://ai-sidebar') || url.startsWith('ocal://ai')) return 'Ocal AI';
    if (url.includes('site-settings.html') || url.startsWith('ocal://site-settings')) {
        try {
            const u = new URL(url);
            const hostParam = u.searchParams.get('host');
            if (hostParam) return `Site Settings (${hostParam})`;
        } catch(e) {}
        return 'Site Settings';
    }
    if (url.includes('ssl-warning.html') || url.startsWith('ocal://ssl-warning')) return 'Privacy Error';
    if (url.includes('security-warning.html') || url.startsWith('ocal://security-warning')) return 'Security Warning';
    if (url.includes('music-player.html') || url.startsWith('ocal://music-player') || url.startsWith('ocal://music')) return 'Ocal AI Music Player';
    if (url.includes('extension-store.html') || url.startsWith('ocal://store') || url.startsWith('ocal://webstore') || url.startsWith('ocal://extension-store')) return 'Ocal Web Store';
    if (url.includes('extensions.html') || url.startsWith('ocal://extensions')) return 'Extensions';
    if (url.includes('settings.html') || url.startsWith('ocal://settings')) return 'Settings';
    if (url.includes('downloads.html') || url.startsWith('ocal://downloads')) return 'Downloads';
    if (url.includes('bookmarks.html') || url.startsWith('ocal://bookmarks') || url.startsWith('ocal://saves')) return 'Bookmarks';
    if (url.includes('history.html') || url.startsWith('ocal://history')) return 'History';
    if (url.includes('games.html') || url.startsWith('ocal://games')) return 'Games';
    if (url.includes('hexgl') || url.startsWith('ocal://hexgl') || url.startsWith('ocal://arcade/hexgl')) return 'HexGL Racer';
    if (url.includes('2048.html') || url.startsWith('ocal://2048')) return '2048';
    if (url.includes('pong.html') || url.startsWith('ocal://pong')) return 'Cyber Pong';
    if (url.includes('breakout.html') || url.startsWith('ocal://breakout')) return 'Neon Breakout';
    if (url.includes('snake.html') || url.startsWith('ocal://snake')) return 'Retro Snake';
    if (url.includes('tetris.html') || url.startsWith('ocal://tetris')) return 'Cyber Grid';
    if (url.includes('game.html') || url.startsWith('ocal://pulse')) return 'Neon Pulse';
    if (url.includes('focus.html') || url.startsWith('ocal://focus')) return 'Focus Flow';
    if (url.includes('mindful-shield.html') || url.startsWith('ocal://mindful-shield')) return 'Mindful Shield';
    if (url.includes('whats-new.html') || url.startsWith('ocal://whats-new')) return "What's New";
    if (url.includes('onboarding.html') || url.includes('welcome.html') || url.startsWith('ocal://onboarding') || url.startsWith('ocal://welcome')) return "Welcome to Ocal";
    if (url.includes('certificate-viewer.html') || url.startsWith('ocal://certificate-viewer')) return "Certificate Explorer";
    if (url.includes('offline.html') || url.startsWith('ocal://offline')) return "No Internet";
    if (url.includes('suspended.html') || url.startsWith('ocal://suspended')) {
        try {
            const u = new URL(url.startsWith('file://') || url.startsWith('ocal://') ? url : 'https://' + url);
            const targetTitle = u.searchParams.get('title');
            if (targetTitle) return targetTitle;
            const target = u.searchParams.get('url');
            if (target) {
                const domain = new URL(target).hostname;
                return domain;
            }
        } catch(e) {}
        return 'Tab Suspended';
    }
    if (url.includes('pdf-viewer.html') || url.startsWith('ocal://pdf-viewer') || url.startsWith('ocal://pdf')) {
        try {
            const u = new URL(url);
            const fileParam = u.searchParams.get('file');
            if (fileParam) {
                const fileName = decodeURIComponent(fileParam.split('/').pop().split('\\').pop().split('?')[0]);
                if (fileName.length > 18) return fileName.substring(0, 16) + '..';
                return fileName;
            }
        } catch(e) {}
        return 'PDF Viewer';
    }
    
    let t = title ? title.trim() : '';
    if (t.toLowerCase().endsWith('.html')) {
        t = t.replace(/\.html$/i, '').replace(/[-_]/g, ' ');
        t = t.charAt(0).toUpperCase() + t.slice(1);
    }
    
    // If title is just generic "Home" or "Ocal Home" or empty but URL is an actual site (e.g. Spotify), derive clean site brand
    if ((/^(home|ocal home|index|new tab)$/i.test(t) || !t) && url && !url.startsWith('ocal://') && !url.includes('home.html')) {
        try {
            const host = new URL(url.startsWith('http') ? url : 'https://' + url).hostname.replace(/^www\./, '');
            const hostParts = host.split('.');
            if (hostParts.length >= 2) {
                const brand = hostParts[hostParts.length - 2];
                if (brand && brand.length > 1) {
                    return brand.charAt(0).toUpperCase() + brand.slice(1);
                }
            }
        } catch(e) {}
    }

    return t || title || 'Tab';
}

function getTabIconHtml(tab, tintColor) {
    if (!tab) return '';
    if (tab.emoji) {
        const url = getEmojiSvgUrl(tab.emoji);
        if (url) {
            return `<img src="${url}" class="tab-favicon tab-emoji-img" onerror="this.replaceWith('${tab.emoji}')" style="background: transparent; border: none; box-shadow: none;">`;
        }
        return `<span class="tab-favicon tab-emoji" style="font-style: normal; display: inline-flex; align-items: center; justify-content: center; font-size: 14px; width: 14px; height: 14px; line-height: 1; background: transparent;">${tab.emoji}</span>`;
    }

    const isGroupActive = (typeof activeTabId !== 'undefined' && (tab.id == activeTabId || String(tab.id) === String(activeTabId)) && (tab.groupId || tintColor === '#FFFFFF' || tintColor === 'white')) || tintColor === '#FFFFFF' || tintColor === 'white';
    const defaultColor = isGroupActive ? 'var(--group-active-icon, #FFFFFF) !important' : 'var(--accent)';
    const accentColor = isGroupActive ? 'var(--group-active-icon, #FFFFFF) !important' : (tintColor ? `${tintColor} !important` : defaultColor);

    if (tab.loading) {
        return `<i class="fas fa-circle-notch tab-favicon spinner" style="color:${accentColor}"></i>`;
    }
    
    const url = tab.url || '';

    // Internal pages take strict priority over any external or stale tab.favicon
    if (url.includes('ssl-warning.html') || url.startsWith('ocal://ssl-warning')) {
        return `<i class="fas fa-lock-open tab-favicon" style="color: #f59e0b;"></i>`;
    }
    if (url.includes('security-warning.html') || url.startsWith('ocal://security-warning')) {
        return `<i class="fas fa-triangle-exclamation tab-favicon" style="color: #ef4444;"></i>`;
    }
    if (url.includes('suspended.html') || url.startsWith('ocal://suspended')) {
        try {
            const u = new URL(url.startsWith('file://') || url.startsWith('ocal://') ? url : 'https://' + url);
            const target = u.searchParams.get('url');
            if (target) {
                const domain = new URL(target).hostname;
                if (domain && domain.includes('.')) {
                    return `<img src="https://www.google.com/s2/favicons?domain=${domain}&sz=32" class="tab-favicon" onerror="const i=document.createElement('i'); i.className='fas fa-moon tab-favicon'; ${tintColor ? `i.style.color='${tintColor}';` : ''} this.replaceWith(i);">`;
                }
            }
        } catch(e) {}
        return `<i class="fas fa-moon tab-favicon" style="color:${accentColor}"></i>`;
    }

    if (!url || url.includes('home.html') || url.startsWith('ocal://home')) return `<i class="fas fa-house tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('settings.html') || url.startsWith('ocal://settings')) return `<i class="fas fa-gear tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('extension-store.html') || url.startsWith('ocal://store') || url.startsWith('ocal://webstore') || url.startsWith('ocal://extension-store')) {
        return `<i class="fas fa-bag-shopping tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    }
    if (url.includes('extensions.html') || url.startsWith('ocal://extensions')) return `<i class="fas fa-puzzle-piece tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('music-player.html') || url.startsWith('ocal://music-player') || url.startsWith('ocal://music')) return `<i class="fas fa-compact-disc tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('site-settings.html') || url.startsWith('ocal://site-settings')) return `<i class="fas fa-sliders tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('pdf-viewer.html') || url.endsWith('.pdf') || url.startsWith('ocal://pdf-viewer') || url.startsWith('ocal://pdf')) return `<i class="fas fa-file-pdf tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('file-manager.html') || url.startsWith('ocal://file-manager') || url.includes('doc-viewer.html') || url.startsWith('ocal://doc-viewer')) return `<i class="fas fa-folder-tree tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('ai-sidebar.html') || url.startsWith('ocal://ai-sidebar') || url.startsWith('ocal://ai')) return `<i class="fas fa-wand-magic-sparkles tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('downloads.html') || url.startsWith('ocal://downloads')) return `<i class="fas fa-circle-down tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('bookmarks.html') || url.startsWith('ocal://bookmarks') || url.startsWith('ocal://saves')) return `<i class="fas fa-bookmark tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('history.html') || url.startsWith('ocal://history')) return `<i class="fas fa-clock-rotate-left tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('whats-new.html') || url.startsWith('ocal://whats-new')) return `<i class="fas fa-wand-magic-sparkles tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('onboarding.html') || url.includes('welcome.html') || url.startsWith('ocal://onboarding') || url.startsWith('ocal://welcome')) return `<i class="fas fa-compass tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('certificate-viewer.html') || url.startsWith('ocal://certificate-viewer')) return `<i class="fas fa-shield-halved tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('photo-editor.html') || url.startsWith('ocal://photo-view') || url.startsWith('ocal://photo-editor') || url.startsWith('ocal://image-viewer')) return `<i class="fas fa-image tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('offline.html') || url.startsWith('ocal://offline')) return `<i class="fas fa-bolt tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    if (url.includes('game.html') || url.includes('games.html') || url.includes('snake.html') || url.includes('tetris.html') || url.startsWith('ocal://games') || url.startsWith('ocal://snake') || url.startsWith('ocal://tetris') || url.startsWith('ocal://runner') || url.startsWith('ocal://game')) {
        return `<i class="fas fa-gamepad tab-favicon solid-icon" style="color:${accentColor}"></i>`;
    }

    // External webpage favicon
    if (tab.favicon) return `<img src="${tab.favicon}" class="tab-favicon">`;
    
    // Search Engines
    if (url.includes('google.com')) return '<i class="fab fa-google tab-favicon" style="color:#4285F4"></i>';
    if (url.includes('bing.com')) return '<i class="fas fa-b tab-favicon" style="color:#00a1f1"></i>';
    if (url.includes('duckduckgo.com')) return '<i class="fas fa-shield-cat tab-favicon" style="color:#de5833"></i>';
    if (url.includes('brave.com')) return '<i class="fa-brands fa-brave tab-favicon" style="color:#ff1b2d"></i>';
    if (url.includes('yahoo.com')) return '<i class="fa-brands fa-yahoo tab-favicon" style="color:#6001d2"></i>';
    
    // Fallback to dynamic favicon query
    if (url && (url.startsWith('http') || url.includes('.'))) {
        try {
            const domain = new URL(url.startsWith('http') ? url : 'https://' + url).hostname;
            if (domain && domain.includes('.')) {
                return `<img src="https://www.google.com/s2/favicons?domain=${domain}&sz=32" class="tab-favicon" onerror="const i=document.createElement('i'); i.className='fas fa-globe tab-favicon solid-icon'; ${tintColor ? `i.style.color='${tintColor}';` : ''} this.replaceWith(i);">`;
            }
        } catch (e) {}
    }

    return `<i class="fas fa-globe tab-favicon solid-icon" ${tintColor ? `style="color:${tintColor}"` : ''}></i>`;
}

function updateOmniboxIcon(url) {
    const iconContainer = document.querySelector('.omnibox-icon');
    if (!iconContainer) return;

    const engine = lastSettings?.searchEngine || 'google';
    const isFocused = addressInput && (document.activeElement === addressInput);

    if (isFocused) {
        if (engine === 'ocal') {
            iconContainer.innerHTML = '<i class="fas fa-shield-halved" style="color:var(--accent); font-size:13px;"></i>';
        } else if (engine === 'google') {
            iconContainer.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" style="color:var(--text-dim)"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="currentColor"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="currentColor"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="currentColor"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="currentColor"/></svg>`;
        } else if (engine === 'bing') {
            iconContainer.innerHTML = '<i class="fas fa-b" style="color:var(--text-dim); font-size:13px;"></i>';
        } else if (engine === 'duckduckgo') {
            iconContainer.innerHTML = `
                <svg width="15" height="15" viewBox="0 0 32 32" style="display:block;flex-shrink:0;" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
                    <g transform="matrix(.266667 0 0 .266667 -17.954934 -5.057333)">
                        <circle cx="127.332" cy="78.966" r="51.15" fill="#de5833"/>
                        <defs><path id="ddg_rf_A" d="M178.684 78.824c0 28.316-23.035 51.354-51.354 51.354-28.313 0-51.348-23.04-51.348-51.354s23.036-51.35 51.348-51.35c28.318 0 51.354 23.036 51.354 51.35z"/></defs>
                        <clipPath id="ddg_rf_B"><use xlink:href="#ddg_rf_A" href="#ddg_rf_A"/></clipPath>
                        <g clip-path="url(#ddg_rf_B)">
                            <path d="M148.293 155.158c-1.8-8.285-12.262-27.04-16.23-34.97s-7.938-19.1-6.13-26.322c.328-1.312-3.436-11.308-2.354-12.015 8.416-5.5 10.632.6 14.002-1.862 1.734-1.273 4.1 1.047 4.7-1.06 2.158-7.567-3.006-20.76-8.77-26.526-1.885-1.88-4.77-3.06-8.03-3.687-1.254-1.713-3.275-3.36-6.138-4.88-3.188-1.697-10.12-3.938-13.717-4.535-2.492-.4-3.055.287-4.12.46.992.088 5.7 2.414 6.615 2.55-.916.62-3.607-.028-5.324.742-.865.392-1.512 1.877-1.506 2.58 4.9-.496 12.574-.016 17.1 2-3.602.4-9.08.867-11.436 2.105-6.848 3.608-9.873 12.035-8.07 22.133 1.804 10.075 9.738 46.85 12.262 59.13 2.525 12.264-5.408 20.2-10.455 22.354l5.408.363-1.8 3.967c6.484.72 13.695-1.44 13.695-1.44-1.438 3.965-11.176 5.412-11.176 5.412s4.7 1.438 12.258-1.447l12.263-4.688 3.604 9.373 6.854-6.847 2.885 7.2c.014-.001 5.424-1.808 3.62-10.103z" fill="#d5d7d8"/>
                            <path d="M150.47 153.477c-1.795-8.3-12.256-27.043-16.228-34.98s-7.935-19.112-6.13-26.32c.335-1.3.34-6.668 1.43-7.38 8.4-5.494 7.812-.184 11.187-2.645 1.74-1.27 3.133-2.806 3.738-4.912 2.164-7.572-3.006-20.76-8.773-26.53-1.88-1.88-4.768-3.062-8.023-3.686-1.252-1.718-3.27-3.36-6.13-4.882-5.4-2.862-12.074-4.006-18.266-2.883 1 .1 3.256 2.138 4.168 2.273-1.38.936-5.053.815-5.03 2.896 4.916-.492 10.303.285 14.834 2.297-3.602.4-6.955 1.3-9.3 2.543-6.854 3.603-8.656 10.812-6.854 20.914 1.807 10.097 9.742 46.873 12.256 59.126 2.527 12.26-5.402 20.188-10.45 22.354l5.408.36-1.8 3.973c6.484.72 13.695-1.44 13.695-1.44-1.438 3.974-11.176 5.406-11.176 5.406s4.686 1.44 12.258-1.445l12.27-4.688 3.604 9.373 6.852-6.85 2.9 7.215c-.016.007 5.388-1.797 3.58-10.088z" fill="#fff"/>
                            <path d="M109.02 70.69c0-2.093 1.693-3.787 3.79-3.787 2.1 0 3.785 1.694 3.785 3.787s-1.695 3.786-3.785 3.786c-2.096.001-3.79-1.692-3.79-3.786z" fill="#2d4f8e"/>
                            <path d="M113.507 69.43a.98.98 0 0 1 .98-.983c.543 0 .984.438.984.983s-.44.984-.984.984c-.538.001-.98-.44-.98-.984z" fill="#fff"/>
                            <path d="M134.867 68.445c0-1.793 1.46-3.25 3.252-3.25 1.8 0 3.256 1.457 3.256 3.25 0 1.8-1.455 3.258-3.256 3.258a3.26 3.26 0 0 1-3.252-3.258z" fill="#2d4f8e"/>
                            <path d="M138.725 67.363c0-.463.38-.843.838-.843a.84.84 0 0 1 .846.843c0 .47-.367.842-.846.842a.84.84 0 0 1-.838-.842z" fill="#fff"/>
                            <linearGradient id="ddg_rf_C" gradientUnits="userSpaceOnUse" x1="105.318" y1="60.979" x2="113.887" y2="60.979"><stop offset=".006" stop-color="#6176b9"/><stop offset=".691" stop-color="#394a9f"/></linearGradient>
                            <path d="M113.886 59.718s-2.854-1.3-5.63.453-2.668 3.523-2.668 3.523-1.473-3.283 2.453-4.892 5.844.916 5.844.916z" fill="url(#ddg_rf_C)"/>
                            <linearGradient id="ddg_rf_D" gradientUnits="userSpaceOnUse" x1="132.273" y1="58.371" x2="140.078" y2="58.371"><stop offset=".006" stop-color="#6176b9"/><stop offset=".691" stop-color="#394a9f"/></linearGradient>
                            <path d="M140.078 59.458s-2.05-1.172-3.643-1.152c-3.27.043-4.162 1.488-4.162 1.488s.55-3.445 4.732-2.754c2.268.377 3.073 2.418 3.073 2.418z" fill="url(#ddg_rf_D)"/>
                        </g>
                        <path d="M124.4 85.295c.38-2.3 6.3-6.625 10.5-6.887 4.2-.265 5.5-.205 9-1.043s12.535-3.088 15.033-4.242c2.504-1.156 13.104.572 5.63 4.738-3.232 1.8-11.943 5.13-18.172 6.987-6.22 1.86-10-1.776-12.06 1.28-1.646 2.432-.334 5.762 7.1 6.453 10.037.93 19.66-4.52 20.72-1.625s-8.625 6.508-14.525 6.623c-5.893.1-17.77-3.896-19.555-5.137s-4.165-4.13-3.67-7.148z" fill="#fdd20a"/>
                        <path d="M128.943 115.592s-14.102-7.52-14.332-4.47c-.238 3.056 0 15.5 1.643 16.45s13.396-6.108 13.396-6.108zm5.403-.474s9.635-7.285 11.754-6.815c2.1.48 2.582 15.5.7 16.23-1.88.7-12.908-3.813-12.908-3.813z" fill="#65bc46"/>
                        <path d="M125.53 116.4c0 4.932-.7 7.05 1.4 7.52s6.104 0 7.518-.938.232-7.28-.232-8.465c-.477-1.174-8.696-.232-8.696 1.884z" fill="#43a244"/>
                        <path d="M126.426 115.292c0 4.933-.707 7.05 1.4 7.52 2.106.48 6.104 0 7.52-.938 1.4-.94.23-7.28-.236-8.466-.473-1.173-8.692-.227-8.692 1.885z" fill="#65bc46"/>
                    </g>
                </svg>
            `;
        } else if (engine === 'brave') {
            iconContainer.innerHTML = '<i class="fa-brands fa-brave" style="color:var(--text-dim); font-size:14px;"></i>';
        } else if (engine === 'yahoo') {
            iconContainer.innerHTML = '<i class="fa-brands fa-yahoo" style="color:var(--text-dim); font-size:14px;"></i>';
        } else {
            iconContainer.innerHTML = '<i class="fas fa-magnifying-glass" style="color:var(--text-dim); font-size:13px;"></i>';
        }
        return;
    }

    if (url && (url.includes('ssl-warning.html') || url.startsWith('ocal://ssl-warning'))) {
        iconContainer.innerHTML = '<i class="fas fa-lock-open" style="color:var(--warn, #f59e0b); font-size:13px;"></i>';
        return;
    }
    if (url && (url.includes('security-warning.html') || url.startsWith('ocal://security-warning'))) {
        iconContainer.innerHTML = '<i class="fas fa-triangle-exclamation" style="color:var(--danger, #ef4444); font-size:13px;"></i>';
        return;
    }
    if (url && (url.includes('music-player.html') || url.startsWith('ocal://music-player') || url.startsWith('ocal://music'))) {
        iconContainer.innerHTML = '<i class="fas fa-compact-disc" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('extension-store.html') || url.startsWith('ocal://store') || url.startsWith('ocal://webstore') || url.startsWith('ocal://extension-store'))) {
        iconContainer.innerHTML = '<i class="fas fa-bag-shopping" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('extensions.html') || url.startsWith('ocal://extensions'))) {
        iconContainer.innerHTML = '<i class="fas fa-puzzle-piece" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('settings.html') || url.startsWith('ocal://settings'))) {
        iconContainer.innerHTML = '<i class="fas fa-gear" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('pdf-viewer.html') || url.endsWith('.pdf') || url.startsWith('ocal://pdf-viewer') || url.startsWith('ocal://pdf'))) {
        iconContainer.innerHTML = '<i class="fas fa-file-pdf" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('file-manager.html') || url.startsWith('ocal://file-manager') || url.includes('doc-viewer.html') || url.startsWith('ocal://doc-viewer'))) {
        iconContainer.innerHTML = '<i class="fas fa-folder-tree" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('ai-sidebar.html') || url.startsWith('ocal://ai-sidebar') || url.startsWith('ocal://ai'))) {
        iconContainer.innerHTML = '<i class="fas fa-sparkles" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('downloads.html') || url.startsWith('ocal://downloads'))) {
        iconContainer.innerHTML = '<i class="fas fa-circle-down" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('bookmarks.html') || url.startsWith('ocal://bookmarks') || url.startsWith('ocal://saves'))) {
        iconContainer.innerHTML = '<i class="fas fa-bookmark" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('history.html') || url.startsWith('ocal://history'))) {
        iconContainer.innerHTML = '<i class="fas fa-clock-rotate-left" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('whats-new.html') || url.startsWith('ocal://whats-new'))) {
        iconContainer.innerHTML = '<i class="fas fa-wand-magic-sparkles" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('onboarding.html') || url.includes('welcome.html') || url.startsWith('ocal://onboarding') || url.startsWith('ocal://welcome'))) {
        iconContainer.innerHTML = '<i class="fas fa-compass" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('certificate-viewer.html') || url.startsWith('ocal://certificate-viewer'))) {
        iconContainer.innerHTML = '<i class="fas fa-shield-halved" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('photo-editor.html') || url.startsWith('ocal://photo-view') || url.startsWith('ocal://photo-editor') || url.startsWith('ocal://image-viewer'))) {
        iconContainer.innerHTML = '<i class="fas fa-image" style="color:var(--accent)"></i>';
        return;
    }
    if (url && (url.includes('offline.html') || url.startsWith('ocal://offline'))) {
        iconContainer.innerHTML = '<i class="fas fa-bolt" style="color:var(--accent); font-size:13px;"></i>';
        return;
    }
    if (url && (url.includes('game.html') || url.includes('games.html') || url.includes('snake.html') || url.includes('tetris.html') || url.startsWith('ocal://games') || url.startsWith('ocal://snake') || url.startsWith('ocal://tetris') || url.startsWith('ocal://runner') || url.startsWith('ocal://game'))) {
        iconContainer.innerHTML = '<i class="fas fa-gamepad" style="color:var(--accent)"></i>';
        return;
    }

    // Default: Show CURRENT SEARCH ENGINE icon if on home/internal
    if (!url || url.includes('home.html') || url.startsWith('ocal://home')) {
        if (engine === 'ocal') {
            iconContainer.innerHTML = '<i class="fas fa-shield-halved" style="color:#09f0a0; font-size:13px;"></i>';
        } else if (engine === 'google') {
            iconContainer.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" style="color:var(--accent)"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="currentColor"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="currentColor"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="currentColor"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="currentColor"/></svg>`;
        } else if (engine === 'bing') {
            iconContainer.innerHTML = '<i class="fas fa-b" style="color:var(--accent); font-size:13px;"></i>';
        } else if (engine === 'duckduckgo') {
            iconContainer.innerHTML = `
                <svg width="15" height="15" viewBox="0 0 32 32" style="display:block;flex-shrink:0;" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
                    <g transform="matrix(.266667 0 0 .266667 -17.954934 -5.057333)">
                        <circle cx="127.332" cy="78.966" r="51.15" fill="#de5833"/>
                        <defs><path id="ddg_rh_A" d="M178.684 78.824c0 28.316-23.035 51.354-51.354 51.354-28.313 0-51.348-23.04-51.348-51.354s23.036-51.35 51.348-51.35c28.318 0 51.354 23.036 51.354 51.35z"/></defs>
                        <clipPath id="ddg_rh_B"><use xlink:href="#ddg_rh_A" href="#ddg_rh_A"/></clipPath>
                        <g clip-path="url(#ddg_rh_B)">
                            <path d="M148.293 155.158c-1.8-8.285-12.262-27.04-16.23-34.97s-7.938-19.1-6.13-26.322c.328-1.312-3.436-11.308-2.354-12.015 8.416-5.5 10.632.6 14.002-1.862 1.734-1.273 4.1 1.047 4.7-1.06 2.158-7.567-3.006-20.76-8.77-26.526-1.885-1.88-4.77-3.06-8.03-3.687-1.254-1.713-3.275-3.36-6.138-4.88-3.188-1.697-10.12-3.938-13.717-4.535-2.492-.4-3.055.287-4.12.46.992.088 5.7 2.414 6.615 2.55-.916.62-3.607-.028-5.324.742-.865.392-1.512 1.877-1.506 2.58 4.9-.496 12.574-.016 17.1 2-3.602.4-9.08.867-11.436 2.105-6.848 3.608-9.873 12.035-8.07 22.133 1.804 10.075 9.738 46.85 12.262 59.13 2.525 12.264-5.408 20.2-10.455 22.354l5.408.363-1.8 3.967c6.484.72 13.695-1.44 13.695-1.44-1.438 3.965-11.176 5.412-11.176 5.412s4.7 1.438 12.258-1.447l12.263-4.688 3.604 9.373 6.854-6.847 2.885 7.2c.014-.001 5.424-1.808 3.62-10.103z" fill="#d5d7d8"/>
                            <path d="M150.47 153.477c-1.795-8.3-12.256-27.043-16.228-34.98s-7.935-19.112-6.13-26.32c.335-1.3.34-6.668 1.43-7.38 8.4-5.494 7.812-.184 11.187-2.645 1.74-1.27 3.133-2.806 3.738-4.912 2.164-7.572-3.006-20.76-8.773-26.53-1.88-1.88-4.768-3.062-8.023-3.686-1.252-1.718-3.27-3.36-6.13-4.882-5.4-2.862-12.074-4.006-18.266-2.883 1 .1 3.256 2.138 4.168 2.273-1.38.936-5.053.815-5.03 2.896 4.916-.492 10.303.285 14.834 2.297-3.602.4-6.955 1.3-9.3 2.543-6.854 3.603-8.656 10.812-6.854 20.914 1.807 10.097 9.742 46.873 12.256 59.126 2.527 12.26-5.402 20.188-10.45 22.354l5.408.36-1.8 3.973c6.484.72 13.695-1.44 13.695-1.44-1.438 3.974-11.176 5.406-11.176 5.406s4.686 1.44 12.258-1.445l12.27-4.688 3.604 9.373 6.852-6.85 2.9 7.215c-.016.007 5.388-1.797 3.58-10.088z" fill="#fff"/>
                            <path d="M109.02 70.69c0-2.093 1.693-3.787 3.79-3.787 2.1 0 3.785 1.694 3.785 3.787s-1.695 3.786-3.785 3.786c-2.096.001-3.79-1.692-3.79-3.786z" fill="#2d4f8e"/>
                            <path d="M113.507 69.43a.98.98 0 0 1 .98-.983c.543 0 .984.438.984.983s-.44.984-.984.984c-.538.001-.98-.44-.98-.984z" fill="#fff"/>
                            <path d="M134.867 68.445c0-1.793 1.46-3.25 3.252-3.25 1.8 0 3.256 1.457 3.256 3.25 0 1.8-1.455 3.258-3.256 3.258a3.26 3.26 0 0 1-3.252-3.258z" fill="#2d4f8e"/>
                            <path d="M138.725 67.363c0-.463.38-.843.838-.843a.84.84 0 0 1 .846.843c0 .47-.367.842-.846.842a.84.84 0 0 1-.838-.842z" fill="#fff"/>
                            <linearGradient id="ddg_rh_C" gradientUnits="userSpaceOnUse" x1="105.318" y1="60.979" x2="113.887" y2="60.979"><stop offset=".006" stop-color="#6176b9"/><stop offset=".691" stop-color="#394a9f"/></linearGradient>
                            <path d="M113.886 59.718s-2.854-1.3-5.63.453-2.668 3.523-2.668 3.523-1.473-3.283 2.453-4.892 5.844.916 5.844.916z" fill="url(#ddg_rh_C)"/>
                            <linearGradient id="ddg_rh_D" gradientUnits="userSpaceOnUse" x1="132.273" y1="58.371" x2="140.078" y2="58.371"><stop offset=".006" stop-color="#6176b9"/><stop offset=".691" stop-color="#394a9f"/></linearGradient>
                            <path d="M140.078 59.458s-2.05-1.172-3.643-1.152c-3.27.043-4.162 1.488-4.162 1.488s.55-3.445 4.732-2.754c2.268.377 3.073 2.418 3.073 2.418z" fill="url(#ddg_rh_D)"/>
                        </g>
                        <path d="M124.4 85.295c.38-2.3 6.3-6.625 10.5-6.887 4.2-.265 5.5-.205 9-1.043s12.535-3.088 15.033-4.242c2.504-1.156 13.104.572 5.63 4.738-3.232 1.8-11.943 5.13-18.172 6.987-6.22 1.86-10-1.776-12.06 1.28-1.646 2.432-.334 5.762 7.1 6.453 10.037.93 19.66-4.52 20.72-1.625s-8.625 6.508-14.525 6.623c-5.893.1-17.77-3.896-19.555-5.137s-4.165-4.13-3.67-7.148z" fill="#fdd20a"/>
                        <path d="M128.943 115.592s-14.102-7.52-14.332-4.47c-.238 3.056 0 15.5 1.643 16.45s13.396-6.108 13.396-6.108zm5.403-.474s9.635-7.285 11.754-6.815c2.1.48 2.582 15.5.7 16.23-1.88.7-12.908-3.813-12.908-3.813z" fill="#65bc46"/>
                        <path d="M125.53 116.4c0 4.932-.7 7.05 1.4 7.52s6.104 0 7.518-.938.232-7.28-.232-8.465c-.477-1.174-8.696-.232-8.696 1.884z" fill="#43a244"/>
                        <path d="M126.426 115.292c0 4.933-.707 7.05 1.4 7.52 2.106.48 6.104 0 7.52-.938 1.4-.94.23-7.28-.236-8.466-.473-1.173-8.692-.227-8.692 1.885z" fill="#65bc46"/>
                    </g>
                </svg>
            `;
        } else if (engine === 'brave') {
            iconContainer.innerHTML = '<i class="fa-brands fa-brave" style="color:var(--accent); font-size:14px;"></i>';
        } else if (engine === 'yahoo') {
            iconContainer.innerHTML = '<i class="fa-brands fa-yahoo" style="color:var(--accent); font-size:14px;"></i>';
        } else {
            iconContainer.innerHTML = '<i class="fas fa-house" style="color:var(--accent); font-size:13px;"></i>';
        }
        return;
    }

    // Specific search domains
    if (url.includes('localhost:8080') || url.startsWith('ocal://search')) {
        iconContainer.innerHTML = '<i class="fas fa-shield-halved" style="color:#09f0a0; font-size:13px;"></i>';
        return;
    }
    if (url.includes('google.com')) {
        iconContainer.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" style="color:#4285F4"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="currentColor"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="currentColor"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="currentColor"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="currentColor"/></svg>`;
        return;
    }
    if (url.includes('bing.com')) {
        iconContainer.innerHTML = '<i class="fas fa-b" style="color:#00a1f1; font-size:13px;"></i>';
        return;
    }
    if (url.includes('duckduckgo.com')) {
        iconContainer.innerHTML = '<i class="fas fa-shield-cat" style="color:#de5833; font-size:13px;"></i>';
        return;
    }
    if (url.includes('brave.com')) {
        iconContainer.innerHTML = '<i class="fa-brands fa-brave" style="color:#ff1b2d; font-size:14px;"></i>';
        return;
    }
    if (url.includes('yahoo.com')) {
        iconContainer.innerHTML = '<i class="fa-brands fa-yahoo" style="color:#6001d2; font-size:14px;"></i>';
        return;
    }

    // Try to load active tab favicon
    const activeTab = tabs.find(t => t.id === activeTabId);
    if (activeTab && activeTab.favicon) {
        iconContainer.innerHTML = `<img src="${activeTab.favicon}" class="omnibox-favicon" style="width: 14px; height: 14px; border-radius: 3px; object-fit: contain;" onerror="const i=document.createElement('i'); i.className='fas fa-globe'; i.style.color='var(--accent)'; i.style.fontSize='13px'; this.replaceWith(i);">`;
        return;
    }

    // Web URL domain fallback
    try {
        const domain = new URL(url.startsWith('http') ? url : 'https://' + url).hostname;
        if (domain && domain.includes('.')) {
            iconContainer.innerHTML = `<img src="https://www.google.com/s2/favicons?domain=${domain}&sz=32" class="omnibox-favicon" style="width: 14px; height: 14px; border-radius: 3px; object-fit: contain;" onerror="const i=document.createElement('i'); i.className='fas fa-globe'; i.style.color='var(--accent)'; i.style.fontSize='13px'; this.replaceWith(i);">`;
            return;
        }
    } catch (e) {}

    iconContainer.innerHTML = '<i class="fas fa-globe" style="color:var(--accent); font-size: 13px;"></i>';
}

window.electronAPI.onUpdateTitle((data) => {
    const tab = tabs.find(t => t.id === data.id);
    if (tab) {
        if (data.side === 'right' && tab.isSplit) {
            tab.title2 = data.title;
        } else {
            tab.title = data.title;
        }
        renderTabs();
    }
});

// ── Navigation ─────────────────────────────────────────────────────────────
if (newTabBtn) newTabBtn.onclick = () => window.electronAPI.newTab();

let suggestTimeout;
if (addressInput) {
    addressInput.addEventListener('input', () => {
        clearTimeout(suggestTimeout);
        const query = addressInput.value.trim();
        if (!query) {
            window.electronAPI.send('hide-suggestions');
            return;
        }
        suggestTimeout = setTimeout(() => {
            if (lastSettings && lastSettings.instantSearchEnabled === false) return;
            const omnibox = document.getElementById('omnibox');
            if (!omnibox) return;
            const rect = omnibox.getBoundingClientRect();
            window.electronAPI.send('suggest-search', query);
            window.electronAPI.send('show-suggestions', {
                x: rect.left,
                y: rect.top,
                width: rect.width,
                height: rect.height
            });
            omnibox.classList.add('has-suggestions');
        }, 0);

        // Keep pretty-url in sync so it doesn't "disappear" on blur
        updatePrettyUrl(addressInput.value);
    });

    addressInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { 
            window.electronAPI.send('hide-suggestions');
            window.electronAPI.navigateTo(addressInput.value); 
            addressInput.blur(); 
        }
        if (e.key === 'Escape') {
            window.electronAPI.send('hide-suggestions');
            addressInput.blur();
        }
    });
    // Select all on focus and update icon
    addressInput.addEventListener('focus', () => {
        addressInput.select();
        const active = tabs.find(t => t.id === activeTabId);
        updateOmniboxIcon(active ? active.url : '');
    });

    // Revert/Sync on blur
    addressInput.addEventListener('blur', () => {
        const active = tabs.find(t => t.id === activeTabId);
        if (active && (!addressInput.value.trim() || addressInput.value === formatDisplayUrl(active.url))) {
            syncOmnibox(active.url);
        } else {
            updatePrettyUrl(addressInput.value);
            updateOmniboxIcon(active ? active.url : '');
        }
    });
}

window.electronAPI.on('execute-suggestion', (e, text) => {
    addressInput.value = text;
    window.electronAPI.navigateTo(text);
    addressInput.blur();
});

window.electronAPI.on('suggestions-hidden', () => {
    const omnibox = document.getElementById('omnibox');
    if (omnibox) omnibox.classList.remove('has-suggestions');
});

window.electronAPI.on('focus-address-bar', () => {
    if (addressInput) {
        addressInput.focus();
        addressInput.select();
    }
});

// ── Window Controls + Sidebar Buttons ─────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    const minBtn   = document.getElementById('min-btn');
    const maxBtn   = document.getElementById('max-btn');
    const tabArea  = document.querySelector('.tab-bar');
    const closeBtn = document.getElementById('close-btn');

    if (minBtn)   minBtn.onclick   = () => window.electronAPI.minimize();
    if (maxBtn)   maxBtn.onclick   = () => window.electronAPI.maximize();
    if (closeBtn) closeBtn.onclick = () => window.electronAPI.close();

    // ── Vertical Tabs Actions ───────────────────────────
    const vtNewTabBtn = document.getElementById('vt-new-tab-btn');
    if (vtNewTabBtn) vtNewTabBtn.onclick = () => window.electronAPI.newTab();

    const vtToggleCollapseBtn = document.getElementById('vt-toggle-collapse-btn');
    if (vtToggleCollapseBtn) {
        vtToggleCollapseBtn.onclick = () => {
            const isCurrentlyCollapsed = document.body.classList.contains('vertical-tabs-collapsed');
            animateVerticalTabs(!isCurrentlyCollapsed);
        };
    }

    const toggleVtTopBtn = document.getElementById('toggle-vertical-tabs-top-btn');
    if (toggleVtTopBtn) toggleVtTopBtn.onclick = () => window.electronAPI.send('toggle-vertical-tabs');

    const toggleVtNavBtn = document.getElementById('toggle-vertical-tabs-nav-btn');
    if (toggleVtNavBtn) toggleVtNavBtn.onclick = () => window.electronAPI.send('toggle-vertical-tabs');

    const vtSwitchHorizontalBtn = document.getElementById('vt-switch-horizontal-btn');
    if (vtSwitchHorizontalBtn) vtSwitchHorizontalBtn.onclick = () => window.electronAPI.send('toggle-vertical-tabs');

    const vtSettingsBtn = document.getElementById('vt-settings-btn');
    if (vtSettingsBtn) vtSettingsBtn.onclick = () => window.electronAPI.navigateTo('ocal://settings');

    // Nav Window Controls (Vertical Tabs mode)
    const navMinBtn   = document.getElementById('nav-min-btn');
    const navMaxBtn   = document.getElementById('nav-max-btn');
    const navCloseBtn = document.getElementById('nav-close-btn');

    if (navMinBtn)   navMinBtn.onclick   = () => window.electronAPI.minimize();
    if (navMaxBtn)   navMaxBtn.onclick   = () => window.electronAPI.maximize();
    if (navCloseBtn) navCloseBtn.onclick = () => window.electronAPI.close();

    // ── Windows 11 Native Snap Tool Controller ──────────────────────────
    function initWin11SnapLayouts() {
        let hoverTimer = null;
        let autoDismissTimer = null;
        let leaveTimer = null;
        let snapOpen = false;

        function triggerNativeSnap() {
            clearTimeout(hoverTimer);
            clearTimeout(autoDismissTimer);
            clearTimeout(leaveTimer);
            snapOpen = true;

            if (window.electronAPI && typeof window.electronAPI.triggerNativeSnap === 'function') {
                window.electronAPI.triggerNativeSnap();
            } else if (window.electronAPI && typeof window.electronAPI.send === 'function') {
                window.electronAPI.send('trigger-native-snap');
            }

            // Stay for some time (3.5s) then auto-dismiss if not interacted with, so it does not stick forever
            autoDismissTimer = setTimeout(() => {
                dismissNativeSnap();
            }, 3500);
        }

        function dismissNativeSnap() {
            clearTimeout(hoverTimer);
            clearTimeout(autoDismissTimer);
            clearTimeout(leaveTimer);
            leaveTimer = null;
            if (!snapOpen) return;
            snapOpen = false;

            if (window.electronAPI && typeof window.electronAPI.dismissNativeSnap === 'function') {
                window.electronAPI.dismissNativeSnap();
            } else if (window.electronAPI && typeof window.electronAPI.send === 'function') {
                window.electronAPI.send('dismiss-native-snap');
            }
        }

        // Attach hover & right-click listeners to both horizontal maxBtn and vertical navMaxBtn
        [maxBtn, navMaxBtn].filter(Boolean).forEach(btn => {
            btn.addEventListener('mouseenter', () => {
                clearTimeout(hoverTimer);
                clearTimeout(leaveTimer);
                // Dwell time: user must stay on button for 500ms before it triggers (not on brief mouse pass)
                hoverTimer = setTimeout(() => {
                    triggerNativeSnap();
                }, 500);
            });

            btn.addEventListener('mouseleave', () => {
                clearTimeout(hoverTimer);
                // When mouse leaves button, give a 1.8s grace period to click a snap zone, then auto-dismiss
                if (snapOpen) {
                    clearTimeout(leaveTimer);
                    leaveTimer = setTimeout(() => {
                        dismissNativeSnap();
                    }, 1800);
                }
            });

            btn.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                clearTimeout(hoverTimer);
                triggerNativeSnap();
            });

            btn.addEventListener('click', () => {
                dismissNativeSnap();
            });
        });

        // Dismiss if user clicks anywhere in the window
        window.addEventListener('mousedown', () => {
            if (snapOpen) {
                dismissNativeSnap();
            }
        }, true);

        // If user moves mouse away from the top-right corner where the snap tool is located
        window.addEventListener('mousemove', (e) => {
            if (snapOpen) {
                const isFar = (e.clientY > 360) || (e.clientX < window.innerWidth - 420);
                if (isFar) {
                    if (!leaveTimer) {
                        leaveTimer = setTimeout(() => {
                            dismissNativeSnap();
                        }, 500);
                    }
                } else {
                    clearTimeout(leaveTimer);
                    leaveTimer = null;
                }
            }
        });

        // Keyboard Shortcut: Alt + Z to toggle Windows 11 Native Snap Tool
        window.addEventListener('keydown', (e) => {
            if (e.altKey && (e.key === 'z' || e.key === 'Z')) {
                e.preventDefault();
                if (snapOpen) {
                    dismissNativeSnap();
                } else {
                    triggerNativeSnap();
                }
            } else if (e.key === 'Escape' && snapOpen) {
                dismissNativeSnap();
            }
        });
    }

    initWin11SnapLayouts();

    // ── Navigation Controls ─────────────────────────────
    const backBtn    = document.getElementById('back-btn');
    const forwardBtn = document.getElementById('forward-btn');
    const reloadBtn  = document.getElementById('reload-btn');

    if (backBtn)    backBtn.onclick    = () => window.electronAPI.send('nav-back');
    if (forwardBtn) forwardBtn.onclick = () => window.electronAPI.send('nav-forward');
    if (reloadBtn)  reloadBtn.onclick  = () => window.electronAPI.send('nav-reload');

    window.electronAPI.onMaximized((isMax) => {
        document.body.classList.toggle('maximized', isMax);
        const maxIcon = isMax
            ? '<svg width="12" height="12" viewBox="0 0 12 12"><path d="M4 4V2.5h5.5V8H8 M2.5 4h5.5v5.5H2.5z" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>'
            : '<svg width="12" height="12" viewBox="0 0 12 12"><rect x="2.5" y="2.5" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';
        if (maxBtn) maxBtn.innerHTML = maxIcon;
        if (navMaxBtn) navMaxBtn.innerHTML = maxIcon;
    });

    const aiBtn  = document.getElementById('ai-toolbar-btn');
    const bmBtn  = document.getElementById('bookmarks-sidebar-btn');
    const hiBtn  = document.getElementById('history-sidebar-btn');
    const mnBtn  = document.getElementById('burger-menu-btn');
    const dlBtn  = document.getElementById('download-icon-btn');
    const extBtn = document.getElementById('extensions-toolbar-btn');
    const fmBtn  = document.getElementById('file-manager-btn');
    const omniFmBtn = document.getElementById('omni-file-manager-btn');

    if (aiBtn) aiBtn.onclick = () => window.electronAPI.send('toggle-ai-sidebar');
    if (extBtn) {
        extBtn.onclick = (e) => {
            e.stopPropagation();
            const rect = extBtn.getBoundingClientRect();
            window.electronAPI.send('show-extensions-dropdown', {
                x: rect.left,
                y: rect.top + rect.height,
                width: rect.width
            });
        };
    }
    let currentActiveSidebarTab = 'bookmarks';
    function toggleSidebarWithTab(tab) {
        const isOpen = document.body.classList.contains('sidebar-open');
        if (isOpen && currentActiveSidebarTab === tab) {
            window.electronAPI.send('toggle-sidebar', false);
        } else {
            currentActiveSidebarTab = tab;
            window.electronAPI.send('toggle-sidebar', true);
            window.electronAPI.send('switch-sidebar-tab', tab);
        }
    }
    window.toggleSidebarWithTab = toggleSidebarWithTab;

    if (bmBtn) bmBtn.onclick = () => toggleSidebarWithTab('bookmarks');
    if (hiBtn) hiBtn.onclick = () => toggleSidebarWithTab('history');
    if (fmBtn) fmBtn.onclick = () => window.electronAPI.navigateTo('ocal://file-manager');
    if (omniFmBtn) {
        omniFmBtn.onclick = (e) => {
            e.stopPropagation();
            if (e.ctrlKey || e.metaKey) {
                window.electronAPI.send('new-tab', { url: 'ocal://file-manager' });
            } else {
                window.electronAPI.navigateTo('ocal://file-manager');
            }
        };
    }
    const screenBtn = document.getElementById('screenshot-btn');
    if (screenBtn) {
        screenBtn.onclick = (e) => {
            e.stopPropagation();
            window.electronAPI.send('capture-screenshot', 'visible');
            showToast('Capturing screenshot...', 'fa-camera');
        };
    }
    if (mnBtn) mnBtn.onclick = () => window.electronAPI.send('open-settings');
    
    // ── Split Screen Helper Popover UI Logic ─────────────────────────
    const splitBtn = document.getElementById('split-screen-btn');
    const splitHelperPopover = document.getElementById('split-helper-popover');
    const splitHelperClose = document.getElementById('split-helper-close');

    function toggleSplitHelperPopover(show) {
        if (!splitHelperPopover) return;
        const isVisible = splitHelperPopover.style.display !== 'none';
        const shouldShow = show !== undefined ? show : !isVisible;
        
        if (shouldShow) {
            const active = tabs.find(t => t.id === activeTabId);
            const footerActions = document.getElementById('split-helper-active-actions');
            if (footerActions) {
                footerActions.style.display = (active && active.isSplit) ? 'flex' : 'none';
            }
            
            if (splitBtn) {
                const rect = splitBtn.getBoundingClientRect();
                splitHelperPopover.style.top = `${rect.bottom + 8}px`;
                splitHelperPopover.style.right = `${Math.max(10, window.innerWidth - rect.right - 20)}px`;
            }
            splitHelperPopover.style.display = 'block';
        } else {
            splitHelperPopover.style.display = 'none';
        }
    }

    if (splitBtn) {
        splitBtn.onclick = (e) => {
            e.stopPropagation();
            window.electronAPI.send('toggle-split-screen');
        };
    }

    if (splitHelperClose) {
        splitHelperClose.onclick = () => toggleSplitHelperPopover(false);
    }

    document.addEventListener('click', (e) => {
        if (splitHelperPopover && !splitHelperPopover.contains(e.target) && e.target !== splitBtn) {
            toggleSplitHelperPopover(false);
        }
    });

    const shHome = document.getElementById('sh-opt-home');
    const shDup = document.getElementById('sh-opt-duplicate');
    const shExp = document.getElementById('sh-opt-explorer');
    const shGames = document.getElementById('sh-opt-games');
    const shSwap = document.getElementById('sh-act-swap');
    const shExit = document.getElementById('sh-act-exit');

    if (shHome) shHome.onclick = () => { window.electronAPI.send('split-with-url', { targetUrl: 'home.html' }); toggleSplitHelperPopover(false); };
    if (shDup) shDup.onclick = () => { 
        const active = tabs.find(t => t.id === activeTabId);
        const targetUrl = (active && active.url) ? active.url : 'home.html';
        window.electronAPI.send('split-with-url', { targetUrl }); 
        toggleSplitHelperPopover(false); 
    };
    if (shExp) shExp.onclick = () => { window.electronAPI.send('split-with-url', { targetUrl: 'ocal://file-manager' }); toggleSplitHelperPopover(false); };
    if (shGames) shGames.onclick = () => { window.electronAPI.send('split-with-url', { targetUrl: 'ocal://games' }); toggleSplitHelperPopover(false); };
    if (shSwap) shSwap.onclick = () => { window.electronAPI.send('swap-split-panes'); toggleSplitHelperPopover(false); };
    if (shExit) shExit.onclick = () => { window.electronAPI.send('exit-split'); toggleSplitHelperPopover(false); };
    
    const sbPrivateBtn = document.getElementById('sb-private-btn');
    const sbSavesBtn = document.getElementById('sb-saves-btn');
    const sbHistoryBtn = document.getElementById('sb-history-btn');
    const sbSettingsBtn = document.getElementById('sb-settings-btn');
    const sbLogoBtn = document.getElementById('sidebar-logo-btn');
    const sbBookBtn = document.getElementById('sb-book-btn');
    const sbGamesBtn = document.getElementById('sb-games-btn');

    if (sbPrivateBtn) sbPrivateBtn.onclick = () => window.electronAPI.send('open-private-window');
    if (sbSavesBtn) sbSavesBtn.onclick = () => toggleSidebarWithTab('bookmarks');
    if (sbHistoryBtn) sbHistoryBtn.onclick = () => toggleSidebarWithTab('history');
    if (sbSettingsBtn) sbSettingsBtn.onclick = () => window.electronAPI.send('open-settings');
    if (sbLogoBtn) sbLogoBtn.onclick = () => {
        const isOpen = document.body.classList.contains('sidebar-open');
        window.electronAPI.send('toggle-sidebar', !isOpen);
    };

    // Bookmarks and Games Hub Top Shortcuts Click Handling
    if (sbBookBtn) {
        sbBookBtn.onclick = () => {
            window.electronAPI.navigateTo('ocal://home'); // Navigate to home/start page
        };
    }
    if (sbGamesBtn) {
        sbGamesBtn.onclick = () => {
            window.electronAPI.navigateTo('ocal://games'); // Navigate to Ocal Games hub
        };
    }

    document.querySelectorAll('.left-sidebar .social-btn').forEach(btn => {
        btn.onclick = () => {
            const url = btn.getAttribute('data-url');
            if (url) {
                const accent = getComputedStyle(btn).getPropertyValue('--accent').trim();
                window.electronAPI.send('toggle-web-app', url, accent);
            }
        };
    });

    const floatingWebAppCloseBtn = document.getElementById('floating-webapp-close-btn');
    if (floatingWebAppCloseBtn) {
        floatingWebAppCloseBtn.onclick = () => {
            window.electronAPI.send('close-all-sidebars');
        };
    }

    // Note: global popup dismissal handled by unified window mousedown listener

    let currentWebAppWidth = 780;

    function updateWebAppControlsPosition(width) {
        if (width) currentWebAppWidth = width;
        const floatingBar = document.getElementById('floating-webapp-bar');
        const presetsMenu = document.getElementById('webapp-presets-menu');
        const resizeHandle = document.getElementById('webapp-resize-handle');
        const sidebarW = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w')) || 48;
        const totalPos = sidebarW + currentWebAppWidth + 6;

        if (floatingBar) {
            floatingBar.style.display = 'flex';
            floatingBar.style.left = `${totalPos + 10}px`;
        }
        if (presetsMenu) {
            presetsMenu.style.left = `${totalPos + 10}px`;
        }
        if (resizeHandle) {
            resizeHandle.style.display = 'flex';
            resizeHandle.style.left = `${totalPos - 12}px`;
        }
    }

    window.electronAPI.on('web-app-opened', (e, data) => {
        const openedUrl = (data && data.url) ? data.url : data;
        const width = (data && data.width) ? data.width : 780;
        
        updateWebAppControlsPosition(width);

        document.querySelectorAll('.left-sidebar .social-btn').forEach(btn => {
            const btnUrl = btn.getAttribute('data-url');
            if (btnUrl === openedUrl) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
        const sbBookBtn = document.getElementById('sb-book-btn');
        const sbGamesBtn = document.getElementById('sb-games-btn');
        if (sbBookBtn) sbBookBtn.classList.remove('active');
        if (sbGamesBtn) sbGamesBtn.classList.remove('active');
    });

    window.electronAPI.on('web-app-resized', (e, data) => {
        if (data && data.width) {
            updateWebAppControlsPosition(data.width);
        }
    });

    window.electronAPI.on('web-app-closed', () => {
        const floatingBar = document.getElementById('floating-webapp-bar');
        const presetsMenu = document.getElementById('webapp-presets-menu');
        const resizeHandle = document.getElementById('webapp-resize-handle');
        if (floatingBar) floatingBar.style.display = 'none';
        if (presetsMenu) presetsMenu.style.display = 'none';
        if (resizeHandle) resizeHandle.style.display = 'none';

        document.querySelectorAll('.left-sidebar .social-btn').forEach(btn => {
            btn.classList.remove('active');
        });
        const activeTab = tabs.find(t => t.id === activeTabId);
        if (activeTab) {
            updateSidebarActiveStates(activeTab.url);
        } else {
            updateSidebarActiveStates('');
        }
    });

    // WebApp Floating Bar Action Event Handlers
    const shrinkBtn = document.getElementById('webapp-shrink-btn');
    const expandBtn = document.getElementById('webapp-expand-btn');
    const presetsBtn = document.getElementById('webapp-presets-btn');
    const presetsMenu = document.getElementById('webapp-presets-menu');
    const floatingCloseBtn = document.getElementById('floating-webapp-close-btn');

    if (shrinkBtn) {
        shrinkBtn.onclick = () => {
            const newWidth = Math.max(380, currentWebAppWidth - 80);
            window.electronAPI.send('resize-sidebar-app', newWidth);
        };
    }
    if (expandBtn) {
        expandBtn.onclick = () => {
            const newWidth = Math.min(1300, currentWebAppWidth + 80);
            window.electronAPI.send('resize-sidebar-app', newWidth);
        };
    }
    if (presetsBtn && presetsMenu) {
        presetsBtn.onclick = (e) => {
            e.stopPropagation();
            const isVisible = presetsMenu.style.display === 'flex';
            presetsMenu.style.display = isVisible ? 'none' : 'flex';
        };
        document.addEventListener('click', (e) => {
            if (presetsMenu && !presetsMenu.contains(e.target) && e.target !== presetsBtn) {
                presetsMenu.style.display = 'none';
            }
        });
    }

    document.querySelectorAll('.preset-opt-btn').forEach(btn => {
        btn.onclick = () => {
            const targetWidth = parseInt(btn.getAttribute('data-width')) || 680;
            window.electronAPI.send('resize-sidebar-app', targetWidth);
            if (presetsMenu) presetsMenu.style.display = 'none';
        };
    });

    if (floatingCloseBtn) {
        floatingCloseBtn.onclick = () => {
            window.electronAPI.send('close-web-app');
        };
    }

    // Resize Handle Drag Logic
    const webappResizeHandle = document.getElementById('webapp-resize-handle');
    if (webappResizeHandle) {
        let isResizing = false;

        webappResizeHandle.addEventListener('mousedown', (e) => {
            isResizing = true;
            webappResizeHandle.classList.add('resizing');
            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';
            e.preventDefault();
        });

        window.addEventListener('mousemove', (e) => {
            if (!isResizing) return;
            const sidebarW = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w')) || 48;
            const currentWidth = e.clientX - sidebarW - 6;
            if (currentWidth >= 340 && currentWidth <= 1200) {
                updateWebAppControlsPosition(currentWidth);
                if (window.electronAPI && window.electronAPI.send) {
                    window.electronAPI.send('resize-sidebar-app', currentWidth);
                }
            }
        });

        window.addEventListener('mouseup', () => {
            if (isResizing) {
                isResizing = false;
                webappResizeHandle.classList.remove('resizing');
                document.body.style.cursor = '';
                document.body.style.userSelect = '';
            }
        });
    }
    
    if (extBtn) extBtn.onclick = () => {
        const rect = extBtn.getBoundingClientRect();
        window.electronAPI.send('show-extensions-dropdown', { x: rect.left, y: rect.bottom, width: rect.width });
    };
    
    // Wire to new dedicated Downloads Module
    if (dlBtn) dlBtn.onclick = () => toggleSidebarWithTab('downloads');
    
    // Auto-reveal the popup when a background download starts
    window.electronAPI.on('open-downloads-popup-ui', () => {
        if (dlBtn) dlBtn.onclick();
    });

    const mediaBtn = document.getElementById('media-master-btn');
    if (mediaBtn) {
        mediaBtn.onclick = (e) => {
            e.stopPropagation();
            const rect = mediaBtn.getBoundingClientRect();
            window.electronAPI.send('show-media-popup', {
                x: rect.left,
                y: rect.bottom + 5,
                width: rect.width,
                tabId: activeTabId
            });
        };
    }

    const pipBtn = document.getElementById('pip-btn');
    if (pipBtn) pipBtn.onclick = () => window.electronAPI.send('trigger-smart-pip');

    window.electronAPI.on('video-detected', (e, detected) => {
        if (pipBtn) pipBtn.style.display = detected ? 'flex' : 'none';
        // Auto-hide PIP button after 10s if no update
        if (detected) {
            setTimeout(() => { if (pipBtn) pipBtn.style.display = 'none'; }, 10000);
        }
    });

    const heartBtn = document.getElementById('bookmark-heart-btn');
    if (heartBtn) {
        heartBtn.onclick = () => {
            const activeTab = tabs.find(t => t.id === activeTabId);
            if (!activeTab || !activeTab.url || activeTab.url.includes('home.html')) return;
            
            const isBookmarked = currentBookmarks.some(b => b.url === activeTab.url);
            window.electronAPI.send('toggle-bookmark', {
                title: activeTab.title || 'Untitled',
                url: activeTab.url
            });

            showToast(isBookmarked ? 'Removed from Bookmarks' : 'Added to Bookmarks', isBookmarked ? 'fa-heart-crack' : 'fa-heart');
        };
    }


    window.electronAPI.send('request-tabs');
    window.electronAPI.getSettings().then(s => {
        applyGlobalSettings(s);
        currentBookmarks = s.bookmarks || [];
        currentFolders   = s.folders   || [];
        renderBookmarkBar();
        
        // Initial Power-Up Icon state
        const sStatus = document.getElementById('shield-status');
        const pStatus = document.getElementById('proxy-status');
        
        if (sStatus) {
            sStatus.style.display = 'flex';
            sStatus.classList.toggle('inactive', s.adBlockEnabled === false && s.trackingProtection === false);
            sStatus.onclick = (e) => {
                e.stopPropagation();
                const rect = sStatus.getBoundingClientRect();
                window.electronAPI.send('show-shield-popup', { 
                    x: rect.left, 
                    y: rect.top, 
                    width: rect.width, 
                    height: rect.height,
                    tabId: activeTabId
                });
            };
        }
        
        if (pStatus) {
            pStatus.style.display = 'none'; // Feature removed
        }
    });

    if (window.electronAPI && window.electronAPI.onSettingsChanged) {
        window.electronAPI.onSettingsChanged((s) => {
            if (s) {
                applyGlobalSettings(s);
            }
        });
    }
});

function hexToRgba(hex, alpha) {
    let r = 0, g = 0, b = 0;
    if (hex.length === 4) {
        r = parseInt(hex[1] + hex[1], 16);
        g = parseInt(hex[2] + hex[2], 16);
        b = parseInt(hex[3] + hex[3], 16);
    } else if (hex.length === 7) {
        r = parseInt(hex.substring(1, 3), 16);
        g = parseInt(hex.substring(3, 5), 16);
        b = parseInt(hex.substring(5, 7), 16);
    }
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getContrastColor(hex) {
    if (!hex) return '#ffffff';
    let c = hex.toString().trim().replace(/^#/, '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    if (c.length !== 6) return '#ffffff';
    const r = parseInt(c.substring(0, 2), 16);
    const g = parseInt(c.substring(2, 4), 16);
    const b = parseInt(c.substring(4, 6), 16);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return luma > 145 ? '#111111' : '#ffffff';
}

function getModeAccent(color, isLight) {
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

// ── Settings ───────────────────────────────────────────────────────────────
let logoTemplate;
let lastLogoColor;
let logoTimer;

function updateOcalIcon() {
    const logo = document.getElementById('sidebar-logo-img');
    if (!logo) return;
    const color = getComputedStyle(logo).getPropertyValue('--accent').trim();
    if (!/^#[0-9a-f]{6}$/i.test(color) || color === lastLogoColor) return;
    lastLogoColor = color;
    clearTimeout(logoTimer);
    // Debounce the Windows icon export while the accent picker is moving.
    logoTimer = setTimeout(async () => {
        try {
            logoTemplate ??= window.electronAPI.invoke('ocal-logo-template');
            const template = await logoTemplate;
            if (color !== lastLogoColor) return;
            const [r, g, b] = color.slice(1).match(/../g).map(v => parseInt(v, 16));
            const ring = r * .299 + g * .587 + b * .114 > 175 ? '#19191c' : '#fff';
            const svg = template.replace('color="#F43F5E"', 'color="' + color + '"')
                .replace('fill="#fff"', 'fill="' + ring + '"');
            logo.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
            await logo.decode();
            if (color !== lastLogoColor) return;
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 512;
            canvas.getContext('2d').drawImage(logo, 0, 0, 512, 512);
            window.electronAPI.send('ocal-window-icon', canvas.toDataURL('image/png'));
        } catch (error) {
            lastLogoColor = logoTemplate = undefined;
            console.warn('Could not render the Ocal icon', error);
        }
    }, 180);
}

function applyGlobalSettings(s) {
    lastSettings = s;
    const theme = s.themeMode || 'dark';
    const isLight = theme === 'light';
    const baseAccent = s.accentColor || (isLight ? '#15AC49' : '#09F0A0');

    if (s.activeThemeCombo && window.OcalColorHarmonizer && window.OcalColorHarmonizer.applyComboTheme) {
        window.OcalColorHarmonizer.applyComboTheme(s.activeThemeCombo.id, s.activeThemeCombo.mode);
    } else if (window.OcalColorHarmonizer && window.OcalColorHarmonizer.applyHarmonizedTheme) {
        window.OcalColorHarmonizer.applyHarmonizedTheme(baseAccent, theme, document);
    } else {
        const activeAccent = baseAccent;
        const contrastColor = getContrastColor(activeAccent);

        document.documentElement.style.setProperty('--accent', activeAccent);
        document.documentElement.style.setProperty('--accent-glow', `color-mix(in srgb, ${activeAccent} 30%, transparent)`);
        document.documentElement.style.setProperty('--accent-dim', hexToRgba(activeAccent, 0.15));
        document.documentElement.style.setProperty('--accent-border', hexToRgba(activeAccent, 0.4));
        document.documentElement.style.setProperty('--accent-text', contrastColor);

        document.body.style.setProperty('--accent', activeAccent);
        document.body.style.setProperty('--accent-glow', `color-mix(in srgb, ${activeAccent} 30%, transparent)`);
        document.body.style.setProperty('--accent-dim', hexToRgba(activeAccent, 0.15));
        document.body.style.setProperty('--accent-border', hexToRgba(activeAccent, 0.4));
        document.body.style.setProperty('--accent-text', contrastColor);
    }

    document.body.classList.toggle('compact-mode', !!s.compactMode);
    document.body.classList.toggle('battery-saver', !!s.batterySaver);
    document.documentElement.setAttribute('data-theme', theme);
    document.body.setAttribute('data-theme', theme);
    if (window.OcalColorHarmonizer && window.OcalColorHarmonizer.updateLogoElements) {
        window.OcalColorHarmonizer.updateLogoElements(document, theme);
    }
    updateOcalIcon();
    
    const isHide = s.sidebarMode === 'hidden';
    document.body.classList.toggle('sidebar-visible', s.sidebarMode === 'visible');
    document.body.classList.toggle('sidebar-hidden', isHide);
    document.body.classList.toggle('sidebar-autohide', s.sidebarMode === 'autohide');

    // ── Vertical Tabs Layout Settings ──
    const isVertical = s.tabLayout === 'vertical';
    document.body.classList.toggle('tab-layout-vertical', isVertical);
    if (!document.body.classList.contains('vt-is-animating')) {
        document.body.classList.toggle('vertical-tabs-collapsed', isVertical && !!s.verticalTabsCollapsed);
        const vtW = s.verticalTabsCollapsed ? 56 : (s.verticalTabsWidth || 240);
        document.documentElement.style.setProperty('--vt-width', `${vtW}px`);
        document.documentElement.style.setProperty('--vt-text-opacity', s.verticalTabsCollapsed ? '0' : '1');
    }

    const vtCollapseIcon = document.getElementById('vt-collapse-icon');
    if (vtCollapseIcon) {
        vtCollapseIcon.className = s.verticalTabsCollapsed ? 'fas fa-chevron-right' : 'fas fa-chevron-left';
    }

    const navWinControls = document.getElementById('nav-window-controls');
    if (navWinControls) {
        navWinControls.style.display = isVertical ? 'flex' : 'none';
    }
    
    // Update Power-Up Icons
    const sStatus = document.getElementById('shield-status');
    const pStatus = document.getElementById('proxy-status');
    const aiBtn = document.getElementById('ai-toolbar-btn');

    if (sStatus) {
        sStatus.style.display = 'flex';
        sStatus.classList.toggle('inactive', s.adBlockEnabled === false && s.trackingProtection === false);
    }
    if (pStatus) pStatus.style.display = 'none';
    if (aiBtn) aiBtn.style.display = s.aiAssistantEnabled ? 'flex' : 'none';

    // ── Global Ambient Audio Sync ──
    syncGlobalAmbientSound(s.ambientSound);
}

let globalAmbientAudio = null;
let ambientFadeInterval = null;
let isAmbientDucked = false;
let ambientTargetVolume = 0.35;

function checkTabAudioDucking() {
    if (!lastSettings || !lastSettings.ambientSound || !lastSettings.ambientSound.enabled) {
        return;
    }
    if (lastSettings.ambientSound.smartDucking === false) {
        if (isAmbientDucked) {
            handleAmbientDucking(false);
        }
        return;
    }
    const isAnyTabNoisy = Array.isArray(tabs) && tabs.some(t => (t.audible || t.isPlayingMedia) && !t.muted);
    handleAmbientDucking(isAnyTabNoisy);
}

function handleAmbientDucking(shouldDuck) {
    if (!lastSettings || !lastSettings.ambientSound || !lastSettings.ambientSound.enabled) {
        isAmbientDucked = false;
        return;
    }
    if (lastSettings.ambientSound.smartDucking === false) {
        if (isAmbientDucked) {
            isAmbientDucked = false;
            if (globalAmbientAudio && globalAmbientAudio.paused) {
                globalAmbientAudio.volume = Math.max(0, Math.min(1, ambientTargetVolume));
                globalAmbientAudio.play().catch(e => console.warn(e));
            }
            if (window.electronAPI && window.electronAPI.send) {
                window.electronAPI.send('ambient-ducking-changed', false);
            }
        }
        return;
    }

    if (shouldDuck) {
        if (isAmbientDucked) return;
        isAmbientDucked = true;

        if (window.electronAPI && window.electronAPI.send) {
            window.electronAPI.send('ambient-ducking-changed', true);
        }

        if (!globalAmbientAudio) return;

        if (ambientFadeInterval) {
            clearInterval(ambientFadeInterval);
            ambientFadeInterval = null;
        }

        // Smooth fade-out over 450ms (18 steps of 25ms)
        const fadeDuration = 450;
        const intervalTime = 25;
        const totalSteps = Math.round(fadeDuration / intervalTime);
        const startVol = globalAmbientAudio.volume;
        let step = 0;

        ambientFadeInterval = setInterval(() => {
            step++;
            const progress = Math.min(1, step / totalSteps);
            // Ease-out
            const eased = 1 - Math.pow(1 - progress, 2);
            const currentVol = Math.max(0, startVol * (1 - eased));
            if (globalAmbientAudio) {
                globalAmbientAudio.volume = currentVol;
            }
            if (step >= totalSteps || currentVol <= 0.005) {
                clearInterval(ambientFadeInterval);
                ambientFadeInterval = null;
                if (globalAmbientAudio) {
                    globalAmbientAudio.volume = 0;
                    globalAmbientAudio.pause();
                }
            }
        }, intervalTime);

    } else {
        if (!isAmbientDucked) return;
        isAmbientDucked = false;

        if (window.electronAPI && window.electronAPI.send) {
            window.electronAPI.send('ambient-ducking-changed', false);
        }

        if (!globalAmbientAudio) return;

        if (ambientFadeInterval) {
            clearInterval(ambientFadeInterval);
            ambientFadeInterval = null;
        }

        const targetVol = typeof ambientTargetVolume === 'number' ? ambientTargetVolume : (lastSettings.ambientSound.volume || 0.35);
        if (targetVol <= 0) return;

        globalAmbientAudio.volume = 0;
        const p = globalAmbientAudio.play();
        if (p !== undefined) {
            p.catch(e => console.warn('[Ambient] Resume play warning:', e));
        }

        // Smooth fade-in over 650ms (26 steps of 25ms)
        const fadeDuration = 650;
        const intervalTime = 25;
        const totalSteps = Math.round(fadeDuration / intervalTime);
        let step = 0;

        ambientFadeInterval = setInterval(() => {
            step++;
            const progress = Math.min(1, step / totalSteps);
            // Ease-in
            const eased = Math.pow(progress, 1.4);
            const currentVol = Math.min(targetVol, targetVol * eased);
            if (globalAmbientAudio) {
                globalAmbientAudio.volume = currentVol;
            }
            if (step >= totalSteps || currentVol >= targetVol - 0.005) {
                clearInterval(ambientFadeInterval);
                ambientFadeInterval = null;
                if (globalAmbientAudio) {
                    globalAmbientAudio.volume = Math.max(0, Math.min(1, targetVol));
                }
            }
        }, intervalTime);
    }
}

let localAmbientTrack = null;

function ambientPlaybackFailed(track) {
    const ambient = lastSettings?.ambientSound;
    if (ambient?.enabled && ambient.track === track) {
        window.electronAPI.updateSetting('ambientSound', { ...ambient, enabled: false, failedTrack: track });
    }
}

function syncGlobalAmbientSound(ambient) {
    if (!ambient || !ambient.enabled) {
        if (ambientFadeInterval) {
            clearInterval(ambientFadeInterval);
            ambientFadeInterval = null;
        }
        if (globalAmbientAudio) {
            globalAmbientAudio.pause();
        }
        if (isAmbientDucked) window.electronAPI.send('ambient-ducking-changed', false);
        isAmbientDucked = false;
        return;
    }

    const trackFile = ambient.track || 'Ocal.mp3';
    let trackSrc = 'music/' + encodeURIComponent(trackFile);
    if (trackFile.startsWith('local:')) {
        if (localAmbientTrack?.id !== trackFile) {
            globalAmbientAudio?.pause();
            const request = localAmbientTrack = { id: trackFile };
            window.electronAPI.invoke('get-ambient-source', trackFile).then(src => {
                if (request !== localAmbientTrack) return;
                if (!src) throw new Error('Unknown audio file');
                request.src = src;
                if (lastSettings?.ambientSound?.track === trackFile) syncGlobalAmbientSound(lastSettings.ambientSound);
            }).catch(() => {
                if (localAmbientTrack === request) {
                    localAmbientTrack = null;
                    ambientPlaybackFailed(trackFile);
                }
            });
            return;
        }
        trackSrc = localAmbientTrack.src;
        if (!trackSrc) return;
    }

    if (!globalAmbientAudio) {
        globalAmbientAudio = new Audio();
        globalAmbientAudio.loop = true;
        globalAmbientAudio.onerror = () => ambientPlaybackFailed(globalAmbientAudio.getAttribute('data-current-track'));
    }

    if (globalAmbientAudio.error || globalAmbientAudio.getAttribute('data-current-track') !== trackFile) {
        globalAmbientAudio.setAttribute('data-current-track', trackFile);
        globalAmbientAudio.src = trackSrc;
        globalAmbientAudio.load();
    }

    ambientTargetVolume = typeof ambient.volume === 'number' ? ambient.volume : 0.35;

    // Check if any tab is currently playing audio before starting or resetting volume
    const isAnyTabNoisy = Array.isArray(tabs) && tabs.some(t => (t.audible || t.isPlayingMedia) && !t.muted);
    if (ambient.smartDucking !== false && isAnyTabNoisy) {
        clearInterval(ambientFadeInterval);
        ambientFadeInterval = null;
        isAmbientDucked = true;
        if (window.electronAPI && window.electronAPI.send) {
            window.electronAPI.send('ambient-ducking-changed', true);
        }
        if (globalAmbientAudio) {
            globalAmbientAudio.volume = 0;
            globalAmbientAudio.pause();
        }
        return;
    }

    if (isAmbientDucked) {
        clearInterval(ambientFadeInterval);
        ambientFadeInterval = null;
        isAmbientDucked = false;
        window.electronAPI.send('ambient-ducking-changed', false);
    }

    if (!ambientFadeInterval) {
        globalAmbientAudio.volume = Math.max(0, Math.min(1, ambientTargetVolume));
    }

    if (globalAmbientAudio.paused) {
        globalAmbientAudio.play().catch(e => console.warn('[Ambient] Global playback policy:', e));
    }
}

window.electronAPI.on('toggle-sidebar', (e, open) => {
    document.body.classList.toggle('sidebar-open', !!open);
    if (!open && typeof currentActiveSidebarTab !== 'undefined') {
        currentActiveSidebarTab = null;
    }
});

window.electronAPI.on('sync-bookmark-visibility', (_event, isBmVisible) => {
    document.body.classList.toggle('hide-bookmarks', !isBmVisible);
});
window.electronAPI.onSettingsChanged((s) => {
    lastSettings = s;
    applyGlobalSettings(s);
    const active = tabs.find(t => t.id === activeTabId);
    if (active) updateOmniboxIcon(active.url);
});
function updatePageTimeChip(tabId) {
    window.electronAPI.invoke('get-shield-stats', tabId).then(stats => {
        const chip = document.getElementById('page-time-chip');
        if (!chip) return;

        if (stats && stats.page) {
            const total = (stats.page.ads || 0) + (stats.page.trackers || 0);
            if (total > 0) {
                const s = total * 0.05;
                chip.innerText = s < 1 ? s.toFixed(1) + 's' : Math.round(s) + 's';
                chip.style.display = 'inline-block';
            } else {
                chip.style.display = 'none';
            }
        } else {
            chip.style.display = 'none';
        }
    });
}
window.electronAPI.on('shield-stats-updated', (e, stats) => {
    if (stats.webContentsId === activeTabId && stats.page) {
        const total = (stats.page.ads || 0) + (stats.page.trackers || 0);
        const chip = document.getElementById('page-time-chip');
        if (chip) {
            if (total > 0) {
                const s = total * 0.05;
                chip.innerText = s < 1 ? s.toFixed(1) + 's' : Math.round(s) + 's';
                chip.style.display = 'inline-block';
            } else {
                chip.style.display = 'none';
            }
        }
    }
});

function updateMediaMasterIcon(tabId) {
    window.electronAPI.invoke('get-tab-media', tabId).then(list => {
        const btn = document.getElementById('media-master-btn');
        const chip = document.getElementById('media-count-chip');
        if (!btn || !chip) return;

        if (list && list.length > 0) {
            btn.style.display = 'flex';
            chip.innerText = list.length;
        } else {
            btn.style.display = 'none';
        }
    });
}

window.electronAPI.on('media-master-updated', (e, { tabId, mediaList }) => {
    if (tabId === activeTabId) {
        const btn = document.getElementById('media-master-btn');
        const chip = document.getElementById('media-count-chip');
        if (!btn || !chip) return;

        if (mediaList && mediaList.length > 0) {
            btn.style.display = 'flex';
            chip.innerText = mediaList.length;
        } else {
            btn.style.display = 'none';
        }
    }
});

// ── YouTube Specific Trigger Bridge ──
window.addEventListener('trigger-media-popup-internal', () => {
    const btn = document.getElementById('media-master-btn');
    if (btn) {
        const rect = btn.getBoundingClientRect();
        window.electronAPI.send('show-media-popup', {
            x: Math.round(rect.left + rect.width / 2),
            y: Math.round(rect.bottom),
            width: Math.round(rect.width),
            tabId: activeTabId
        });
    }
});

window.electronAPI.getSettings().then(s => applyGlobalSettings(s));

window.electronAPI.on('proxy-error', (e, data) => {
    showToast(`Proxy Unstable: ${data.region.toUpperCase()} timed out. Try another region.`, 'fa-circle-exclamation');
});

// ── Bookmark Bar ───────────────────────────────────────────────────────────
function renderBookmarkBar() {
    if (!bookmarkBar) return;
    bookmarkBar.innerHTML = '';

    // Web folder — always first
    const webFolder = document.createElement('div');
    webFolder.className = 'web-folder';
    webFolder.id = 'web-folder-btn';
    webFolder.innerHTML = `<i class="fas fa-folder solid-icon"></i><span>Saves</span>`;
    webFolder.onclick = (e) => {
        e.stopPropagation();
        const rect = webFolder.getBoundingClientRect();
        const folderBms = currentBookmarks.filter(b => !b.folderId);
        window.electronAPI.send('show-bm-dropdown', {
            x: Math.round(rect.left),
            y: Math.round(rect.bottom),
            bookmarks: folderBms,
            folderId: 'saves'
        });
    };
    bookmarkBar.appendChild(webFolder);

    if (currentBookmarks.length > 0 || currentFolders.length > 0) {
        const sep = document.createElement('div');
        sep.style.cssText = 'width:1px;height:14px;background:rgba(255,255,255,0.08);margin:0 6px;flex-shrink:0;align-self:center';
        bookmarkBar.appendChild(sep);
    }

    // Folders from saved data
    currentFolders.forEach(f => {
        if (f.name.toLowerCase() === 'web') return; // Skip if named Web (we use 'Saves' above)
        const el = document.createElement('div');
        el.className = 'bookmark-bar-folder';
        el.innerHTML = `<i class="fas fa-folder solid-icon"></i><span>${f.name}</span>`;
        el.onclick = (e) => {
            e.stopPropagation();
            const rect = el.getBoundingClientRect();
            const folderBms = currentBookmarks.filter(b => b.folderId === f.id);
            window.electronAPI.send('show-bm-dropdown', {
                x: Math.round(rect.left),
                y: Math.round(rect.bottom),
                bookmarks: folderBms,
                folderId: f.id
            });
        };
        bookmarkBar.appendChild(el);
    });

    currentBookmarks.filter(b => !b.folderId).forEach(b => {
        const el = document.createElement('div');
        el.className = 'bookmark-bar-item';
        const domain = (() => { try { return new URL(b.url).hostname; } catch { return ''; } })();
        el.innerHTML = `<img src="https://www.google.com/s2/favicons?domain=${domain}&sz=32" onerror="this.style.display='none'"><span>${b.title}</span>`;
        el.onclick = () => window.electronAPI.navigateTo(b.url);
        bookmarkBar.appendChild(el);
    });
}

if (bookmarkBar) {
    bookmarkBar.addEventListener('wheel', (e) => {
        if (e.deltaY !== 0) {
            e.preventDefault();
            bookmarkBar.scrollLeft += e.deltaY * 0.8;
        }
    }, { passive: false });
}

window.electronAPI.onBookmarksUpdated((data) => {
    currentBookmarks = data.bookmarks || (Array.isArray(data) ? data : []);
    currentFolders   = data.folders   || [];
    renderBookmarkBar();
    const active = tabs.find(t => t.id === activeTabId);
    if (active) updateHeartStatus(active.url);
});

function showToast(msg, icon = 'fa-check') {
    const toast = document.getElementById('bm-toast');
    if (!toast) return;
    toast.innerHTML = `<i class="fas ${icon}"></i><span>${msg}</span>`;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2500);
}

// ── Screenshot ─────────────────────────────────────────────────────────────
const screenshotBtn = document.getElementById('screenshot-btn');
if (screenshotBtn) {
    screenshotBtn.onclick = (e) => {
        e.stopPropagation();
        const rect = screenshotBtn.getBoundingClientRect();
        window.electronAPI.send('open-screenshot-toolbar', {
            x: rect.left - 50,
            y: rect.bottom + 8
        });
    };
}

// ── Global Click-to-Dismiss ──────────────────────────────────────────────


window.addEventListener('mousedown', (e) => {
    // Only close if we're not clicking a button that's supposed to open/control something
    if (!e.target.closest('.toolbar-actions') && 
        !e.target.closest('.omnibox-actions') && 
        !e.target.closest('.nav-controls') &&
        !e.target.closest('.bookmark-bar') &&
        !e.target.closest('.custom-context-menu') &&
        !e.target.closest('.tab-item') &&
        !e.target.closest('.new-tab-btn') &&
        !e.target.closest('.left-sidebar')) {
        window.electronAPI.send('close-all-sidebars');
        window.electronAPI.send('hide-tab-group-popup');
        window.electronAPI.send('hide-downloads-popup');
        hideContextMenu();
    }
});

// ── Context Menus ──────────────────────────────────────────────────────
function showTabContextMenu(e, tabId) {
    e.preventDefault();
    const tab = tabs.find(t => t.id === tabId);
    
    // Find the tab we clicked on to anchor below it
    const tabEl = e.target.closest ? e.target.closest('.tab-item') : null;
    let x = e.pageX;
    let y = e.pageY;
    
    if (tabEl) {
        const tabRect = tabEl.getBoundingClientRect();
        // Compensate for 10px padding on the context menu body
        x = tabRect.left - 10;
        y = tabRect.bottom - 6;
    }
    
    window.electronAPI.send('show-tab-context', {
        x, y,
        tabId: tabId,
        groupId: tab.groupId,
        tabGroups: tabGroups
    });
}

function hideContextMenu() {
    window.electronAPI.send('hide-tab-context');
}

// IPC Triggers from Tab Context View
window.electronAPI.on('close-tab-trigger', (event, tabId) => {
    console.log(`[RENDERER] close-tab-trigger received for tabId:`, tabId);
    window.electronAPI.send('close-tab', tabId);
});
window.electronAPI.on('create-tab-group-trigger', (event, tabId) => {
    console.log(`[RENDERER] create-tab-group-trigger received for tabId:`, tabId);
    window.electronAPI.send('create-tab-group', { name: '', color: '#a855f7', tabIds: [tabId] });
});
window.electronAPI.on('remove-from-group-trigger', (event, tabId) => {
    console.log(`[RENDERER] remove-from-group-trigger received for tabId:`, tabId);
    window.electronAPI.send('remove-from-group', tabId);
});
window.electronAPI.on('add-to-group-trigger', (event, data) => {
    console.log(`[RENDERER] add-to-group-trigger received with data:`, data);
    window.electronAPI.send('add-to-group', { tabId: data.tabId, groupId: data.groupId });
});

window.electronAPI.on('show-toast', (e, msg) => {
    showToast(msg, 'fa-circle-info');
});

window.electronAPI.send('request-tabs');
const identityBtn = document.getElementById('identity-btn');
if (identityBtn) {
    identityBtn.onclick = (e) => {
        e.stopPropagation();
        const rect = identityBtn.getBoundingClientRect();
        // Request the main process to show the modular site info popup
        window.electronAPI.send('show-site-info', {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height
        });
    };
}

// ── Dynamic Left Sidebar Active Highlights ──
function updateSidebarActiveStates(url) {
    if (document.querySelector('.left-sidebar .social-btn.active')) {
        return;
    }
    const sbBookBtn = document.getElementById('sb-book-btn');
    const sbGamesBtn = document.getElementById('sb-games-btn');
    
    if (sbBookBtn) sbBookBtn.classList.remove('active');
    if (sbGamesBtn) sbGamesBtn.classList.remove('active');

    // Treat empty URL (new tabs/start page) or home.html/ocal://home as the bookmarks start page
    if (!url || url === '' || url.includes('home.html') || url.includes('ocal://home')) {
        if (sbBookBtn) sbBookBtn.classList.add('active');
    } else if (url.includes('game.html') || url.includes('games.html') || url.includes('ocal://game')) {
        if (sbGamesBtn) sbGamesBtn.classList.add('active');
    }
}

// ── Split Screen Close Confirmation and Undo Toast Integration ──
let tabIdToClose = null;
const confirmModal = document.getElementById('split-confirm-modal');
const confirmCloseBtn = document.getElementById('split-confirm-close-btn');
const confirmCancelBtn = document.getElementById('split-confirm-cancel-btn');

const undoToast = document.getElementById('split-undo-toast');
const undoBtn = document.getElementById('split-undo-btn');
let undoTimeout = null;

window.electronAPI.on('confirm-close-split-tab', (e, tabId) => {
    tabIdToClose = tabId;
    if (confirmModal) {
        confirmModal.style.display = 'flex';
    }
});

if (confirmCloseBtn) {
    confirmCloseBtn.onclick = () => {
        if (confirmModal) confirmModal.style.display = 'none';
        if (tabIdToClose) {
            window.electronAPI.send('close-tab-confirmed', tabIdToClose);
            tabIdToClose = null;
        }
    };
}

if (confirmCancelBtn) {
    confirmCancelBtn.onclick = () => {
        if (confirmModal) confirmModal.style.display = 'none';
        if (tabIdToClose) {
            window.electronAPI.send('close-tab-cancelled', tabIdToClose);
            tabIdToClose = null;
        }
    };
}

if (confirmModal) {
    confirmModal.onclick = (e) => {
        if (e.target === confirmModal) {
            confirmModal.style.display = 'none';
            if (tabIdToClose) {
                window.electronAPI.send('close-tab-cancelled', tabIdToClose);
                tabIdToClose = null;
            }
        }
    };
}

window.electronAPI.on('show-undo-split-toast', () => {
    if (undoToast) {
        undoToast.classList.add('show');
        clearTimeout(undoTimeout);
        undoTimeout = setTimeout(() => {
            undoToast.classList.remove('show');
        }, 7000);
    }
});

if (undoBtn) {
    undoBtn.onclick = () => {
        if (undoToast) undoToast.classList.remove('show');
        clearTimeout(undoTimeout);
        window.electronAPI.send('restore-last-closed-split-tab');
    };
}

// ── Session Close Confirmation Dialog ──
const sessionConfirmModal = document.getElementById('session-confirm-modal');
const sessionConfirmTitle = document.getElementById('session-confirm-title');
const sessionConfirmDesc = document.getElementById('session-confirm-desc');
const sessionConfirmCloseBtn = document.getElementById('session-confirm-close-btn');
const sessionConfirmCancelBtn = document.getElementById('session-confirm-cancel-btn');

if (sessionConfirmModal) {
    window.electronAPI?.on?.('confirm-session-close', (_, data) => {
        const count = data?.tabCount ?? 1;
        sessionConfirmTitle.textContent = count > 1 ? 'Close all tabs and exit?' : 'Exit Ocal?';
        sessionConfirmDesc.textContent = count > 1
            ? `This will close all ${count} tabs in this window and end your session.`
            : 'This will close the window and end your browsing session.';
        sessionConfirmCloseBtn.textContent = count > 1 ? 'Close all tabs' : 'Exit Ocal';
        if (!sessionConfirmModal.open) sessionConfirmModal.showModal();
        sessionConfirmCancelBtn.focus();
    });

    function finishSessionPrompt(confirmed) {
        if (!sessionConfirmModal.open) return;
        sessionConfirmModal.close();
        window.electronAPI.send(confirmed ? 'session-close-confirmed' : 'session-close-cancelled');
    }

    sessionConfirmCloseBtn.onclick = () => finishSessionPrompt(true);
    sessionConfirmCancelBtn.onclick = () => finishSessionPrompt(false);
    sessionConfirmModal.addEventListener('cancel', event => {
        event.preventDefault();
        finishSessionPrompt(false);
    });
    sessionConfirmModal.addEventListener('click', event => {
        if (event.target !== sessionConfirmModal) return;
        const rect = sessionConfirmModal.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) finishSessionPrompt(false);
    });
}

function getEmojiSvgHtml(emoji) {
    if (!emoji) return '';
    const url = getEmojiSvgUrl(emoji);
    if (url) {
        return `<img src="${url}" class="tab-emoji-img" onerror="this.replaceWith('${emoji}')">`;
    }
    return `<span style="font-size:11px; line-height:1; font-style:normal;">${emoji}</span>`;
}

function getEmojiSvgUrl(emoji) {
    let code = '';
    if (emoji === '💻') code = '1f4bb';
    else if (emoji === '🏠') code = '1f3e0';
    else if (emoji === '🎮') code = '1f3ae';
    else if (emoji === '🎵') code = '1f3b5';
    else if (emoji === '📚') code = '1f4da';
    else if (emoji === '✈️') code = '2708';
    else if (emoji === '🍔') code = '1f354';
    else if (emoji === '💡') code = '1f4a1';
    else if (emoji === '🔥') code = '1f525';
    else if (emoji === '❤️') code = '2764';
    
    if (code) {
        return `https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/svg/${code}.svg`;
    }
    return null;
}

(function initVolumeBooster() {
    const vbBtn = document.getElementById('volume-boost-btn');
    if (!vbBtn) return;

    // Toggle popup view in main process by sending button bounds
    vbBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rect = vbBtn.getBoundingClientRect();
        window.electronAPI.send('toggle-volume-boost-popup', {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height
        });
    });

    // Listen for volume boost changes to toggle the boost active indicator dot
    window.electronAPI.on('volume-boost-changed', (e, { tabId, gain }) => {
        if (gain > 1.0) {
            vbBtn.classList.add('boost-active');
        } else {
            vbBtn.classList.remove('boost-active');
        }
    });

    // Sync state on tab change
    window.electronAPI.onTabsChanged((data) => {
        window.electronAPI.invoke('get-volume-boost').then(gain => {
            if (gain > 1.0) {
                vbBtn.classList.add('boost-active');
            } else {
                vbBtn.classList.remove('boost-active');
            }
        });
    });

    // Initial check
    window.electronAPI.invoke('get-volume-boost').then(gain => {
        if (gain > 1.0) {
            vbBtn.classList.add('boost-active');
        } else {
            vbBtn.classList.remove('boost-active');
        }
    });
})();

// ── Password Vault Topbar Manager ────────────────────────────
(function() {
    const passwordsBtn = document.getElementById('passwords-btn');
    const passwordsBadge = document.getElementById('passwords-badge');

    // Listen for password status updates from main process on tab navigation
    if (window.electronAPI && window.electronAPI.on) {
        window.electronAPI.on('passwords-status-update', (e, data) => {
            const count = data ? data.count : 0;

            if (count > 0) {
                if (passwordsBtn) {
                    passwordsBtn.style.display = 'inline-flex';
                    passwordsBtn.classList.add('passwords-active');
                }
                if (passwordsBadge) {
                    passwordsBadge.style.display = 'flex';
                    passwordsBadge.textContent = count;
                }
            } else {
                if (passwordsBtn) {
                    passwordsBtn.style.display = 'none';
                    passwordsBtn.classList.remove('passwords-active');
                }
                if (passwordsBadge) passwordsBadge.style.display = 'none';
            }
        });
    }

    function togglePopover() {
        if (!passwordsBtn) return;
        const rect = passwordsBtn.getBoundingClientRect();
        if (window.electronAPI && window.electronAPI.send) {
            window.electronAPI.send('show-passwords-popover', {
                x: rect.left,
                y: rect.top,
                width: rect.width,
                height: rect.height
            });
        }
    }

    if (passwordsBtn) passwordsBtn.addEventListener('click', togglePopover);
})();

// ── Real-Time Theme & Logo Color Harmonizer ────────────────────────
(function() {
    function syncMainAppThemeAndLogo() {
        const theme = localStorage.getItem('ocal-settings-theme') || (window.lastSettings && window.lastSettings.themeMode) || 'dark';
        document.documentElement.setAttribute('data-theme', theme);
        document.documentElement.removeAttribute('data-theme-combo');
        if (document.body) {
            document.body.setAttribute('data-theme', theme);
            document.body.removeAttribute('data-theme-combo');
        }
        if (window.OcalColorHarmonizer && window.OcalColorHarmonizer.updateLogoElements) {
            window.OcalColorHarmonizer.updateLogoElements(document, theme);
        }
    }

    syncMainAppThemeAndLogo();

    window.addEventListener('storage', (e) => {
        if (e.newValue === '#a855f7' || e.newValue === '#8b5cf6') return;
        if (e.key === 'ocal-settings-accent' || e.key === 'ocal-settings-theme') {
            syncMainAppThemeAndLogo();
        }
    });

    window.addEventListener('ocal-theme-harmonized', (e) => {
        const d = e && e.detail;
        if (d && d.isPrivate) return; // Never apply private mode themes to main browser shell
        if (d && d.theme) {
            document.documentElement.setAttribute('data-theme', d.theme);
            if (document.body) document.body.setAttribute('data-theme', d.theme);
        }
        if (window.OcalColorHarmonizer && window.OcalColorHarmonizer.updateLogoElements) {
            window.OcalColorHarmonizer.updateLogoElements(document, (d && d.theme) || 'dark');
        }
    });

    // ── Pinned Extensions Toolbar Bar ──────────────────────────────────────────
    async function renderPinnedExtensions() {
        const bar = document.getElementById('pinned-extensions-bar');
        if (!bar || !window.electronAPI || !window.electronAPI.getExtensions) return;

        try {
            const list = await window.electronAPI.getExtensions();
            bar.innerHTML = '';
            const pinnedList = (list || []).filter(ext => ext.enabled && ext.pinned);

            if (pinnedList.length === 0) {
                bar.style.display = 'none';
                return;
            }

            bar.style.display = 'inline-flex';

            // Limit visible icons in topbar to 2 for a clean, compact layout
            const MAX_PINNED_VISIBLE = 2;
            const visibleExtensions = pinnedList.slice(0, MAX_PINNED_VISIBLE);
            const overflowCount = pinnedList.length - MAX_PINNED_VISIBLE;

            visibleExtensions.forEach(ext => {
                const btn = document.createElement('button');
                btn.className = 'pinned-ext-btn';
                btn.title = `${ext.name || 'Extension'}${ext.hasPopup ? ' (Click to open popup)' : (ext.hasOptions ? ' (Click to open options)' : '')}`;
                btn.dataset.extId = ext.id;

                if (ext.iconData) {
                    btn.innerHTML = `<img src="${ext.iconData}" class="pinned-ext-icon" alt="" onerror="this.onerror=null;this.parentElement.innerHTML='<i class=\\'fas fa-puzzle-piece\\' style=\\'font-size: 13px; color: var(--accent);\\'></i>';">`;
                } else {
                    btn.innerHTML = `<i class="fas fa-puzzle-piece" style="font-size: 13px; color: var(--accent);"></i>`;
                }

                btn.onclick = (e) => {
                    e.stopPropagation();
                    const rect = btn.getBoundingClientRect();
                    window.electronAPI.openExtensionPopup(ext.id, {
                        x: rect.left,
                        y: rect.top,
                        width: rect.width,
                        height: rect.height
                    });
                };

                btn.oncontextmenu = (e) => {
                    e.preventDefault();
                    if (confirm(`Unpin "${ext.name}" from toolbar?`)) {
                        window.electronAPI.togglePinExtension(ext.id).then(() => renderPinnedExtensions());
                    }
                };

                bar.appendChild(btn);
            });

            // Overflow badge for extra extensions
            if (overflowCount > 0) {
                const overflowBtn = document.createElement('button');
                overflowBtn.className = 'pinned-ext-btn pinned-ext-overflow-badge';
                overflowBtn.title = `${overflowCount} more extension${overflowCount > 1 ? 's' : ''} installed - Click to view compact list`;
                overflowBtn.innerHTML = `<span>+${overflowCount}</span>`;
                overflowBtn.onclick = (e) => {
                    e.stopPropagation();
                    const rect = overflowBtn.getBoundingClientRect();
                    window.electronAPI.send('show-extensions-dropdown', {
                        x: rect.left,
                        y: rect.bottom,
                        width: rect.width
                    });
                };
                bar.appendChild(overflowBtn);
            }
        } catch (err) {
            console.error('Error rendering pinned extensions:', err);
        }
    }

    if (window.electronAPI) {
        if (window.electronAPI.onExtensionsChanged) {
            window.electronAPI.onExtensionsChanged(() => renderPinnedExtensions());
        }
        if (window.electronAPI.onShowToast) {
            window.electronAPI.onShowToast((data) => {
                if (data && data.message && typeof showToast === 'function') {
                    showToast(data.message, data.icon || 'fa-puzzle-piece');
                }
            });
        }
    }

    // Initial render of pinned extensions
    setTimeout(renderPinnedExtensions, 400);
})();

// ── Toolbar Pill Capsule Collapse & Customization Manager ─────────────────
(function initToolbarCustomizerAndCollapse() {
    const hubBtn = document.getElementById('toolbar-hub-btn');
    const pillCapsule = document.getElementById('toolbar-pill-capsule');
    const collapseBtn = document.getElementById('toolbar-collapse-btn');
    const customizeBtn = document.getElementById('toolbar-customize-btn');
    const backdrop = document.getElementById('toolbar-customize-backdrop');
    const closeBtn = document.getElementById('tc-close-btn');
    const doneBtn = document.getElementById('tc-done-btn');
    const resetBtn = document.getElementById('tc-reset-btn');
    const toolsList = document.getElementById('tc-tools-list');
    const collapsedSwitch = document.getElementById('tc-toggle-collapsed');
    const toolbarActions = document.getElementById('toolbar-actions');

    if (!pillCapsule || !hubBtn) return;

    // Available tools configuration (defaults clean: no duplicate bookmark, no unwanted clutter)
    const TOOLS_METADATA = [
        { id: 'ai-toolbar', name: 'AI Assistant', desc: 'Floating AI sidebar & smart tools', icon: 'fas fa-wand-magic-sparkles', defaultVisible: true },
        { id: 'split-screen', name: 'Split Screen', desc: 'Browse side-by-side tabs and widgets', icon: 'fas fa-columns', defaultVisible: true },
        { id: 'extensions', name: 'Extensions Hub', desc: 'Pinned extensions & extension shortcuts', icon: 'fas fa-puzzle-piece', defaultVisible: true },
        { id: 'volume-boost', name: 'Volume Booster', desc: 'Amplifier & equalizer controls up to 600%', icon: 'fas fa-volume-high', defaultVisible: true },
        { id: 'media-master', name: 'Media Master', desc: 'Floating video & audio detector', icon: 'fas fa-layer-group', defaultVisible: true },
        { id: 'bookmarks', name: 'Bookmarks', desc: 'Bookmarks sidebar (omnibox has heart bookmark)', icon: 'fas fa-bookmark', defaultVisible: false },
        { id: 'file-manager', name: 'System Explorer', desc: 'Internal file & media browser', icon: 'fas fa-folder-tree', defaultVisible: false },
        { id: 'history', name: 'History', desc: 'Recent browsing history sidebar', icon: 'fas fa-clock-rotate-left', defaultVisible: false }
    ];

    // Ensure clean state migration for redesign
    if (localStorage.getItem('ocal-toolbar-clean-v') !== '2') {
        localStorage.removeItem('ocal-toolbar-customization');
        localStorage.setItem('ocal-toolbar-clean-v', '2');
    }

    // Load saved customization
    function getStoredVisibility() {
        const defaults = {};
        TOOLS_METADATA.forEach(t => { defaults[t.id] = t.defaultVisible; });
        try {
            const raw = localStorage.getItem('ocal-toolbar-customization');
            if (raw) {
                const parsed = JSON.parse(raw);
                return Object.assign({}, defaults, parsed);
            }
        } catch (e) {
            console.error('Failed reading ocal-toolbar-customization', e);
        }
        return defaults;
    }

    function saveStoredVisibility(vis) {
        try {
            localStorage.setItem('ocal-toolbar-customization', JSON.stringify(vis));
        } catch (e) {
            console.error('Failed saving ocal-toolbar-customization', e);
        }
    }

    // Apply visibility to DOM elements
    function applyVisibility(vis) {
        TOOLS_METADATA.forEach(t => {
            const isVisible = vis[t.id] === true;
            const el = pillCapsule.querySelector(`[data-tool-id="${t.id}"]`);
            if (el) {
                if (isVisible) {
                    el.classList.remove('tool-custom-hidden');
                } else {
                    el.classList.add('tool-custom-hidden');
                }
            }
        });
    }

    // Collapse to single button state via clean class toggle
    function setCollapsedState(collapsed) {
        const isCol = !!collapsed;
        if (toolbarActions) {
            toolbarActions.classList.toggle('is-collapsed', isCol);
        }
        if (collapsedSwitch) {
            collapsedSwitch.checked = isCol;
        }
        localStorage.setItem('ocal-toolbar-collapsed', isCol ? 'true' : 'false');
    }

    // Initialize state
    const isCollapsedInitially = localStorage.getItem('ocal-toolbar-collapsed') === 'true';
    setCollapsedState(isCollapsedInitially);

    const currentVis = getStoredVisibility();
    applyVisibility(currentVis);

    // A temporary tools view keeps the user's wide-window preference intact.
    const nav = toolbarActions.closest('.nav-bar');
    const omni = nav.querySelector('#omnibox');
    const actions = omni.querySelector('.omnibox-actions');
    function showTools(open) {
        nav.classList.toggle('tools-open', open);
        hubBtn.setAttribute('aria-expanded', String(open));
    }
    new ResizeObserver(([entry]) => {
        const width = entry.contentRect.width;
        const narrow = width < 760;
        if (narrow !== nav.classList.contains('narrow-nav')) showTools(false);
        nav.classList.toggle('narrow-nav', narrow);
        const host = width < 570 ? pillCapsule : omni;
        if (actions.parentElement !== host) {
            if (host === omni) omni.append(actions);
            else pillCapsule.prepend(actions);
        }
    }).observe(nav);

    hubBtn.addEventListener('click', event => {
        event.stopPropagation();
        if (nav.classList.contains('narrow-nav')) showTools(true);
        else setCollapsedState(false);
    });
    collapseBtn?.addEventListener('click', event => {
        event.stopPropagation();
        if (nav.classList.contains('narrow-nav')) showTools(false);
        else setCollapsedState(true);
    });
    document.addEventListener('pointerdown', event => {
        if (nav.classList.contains('tools-open') && !pillCapsule.contains(event.target)) showTools(false);
    });
    document.addEventListener('keydown', event => {
        if (nav.classList.contains('tools-open') &&
            (event.key === 'Escape' || (event.ctrlKey && event.key.toLowerCase() === 'l'))) {
            showTools(false);
            if (event.key === 'Escape') hubBtn.focus();
        }
    }, true);

    // Build the customize modal tools list
    function renderCustomizeList() {
        if (!toolsList) return;
        toolsList.innerHTML = '';
        const vis = getStoredVisibility();

        TOOLS_METADATA.forEach(tool => {
            const row = document.createElement('div');
            row.className = 'tc-tool-row';

            const info = document.createElement('div');
            info.className = 'tc-tool-info';

            const iconWrap = document.createElement('div');
            iconWrap.className = 'tc-tool-icon';
            iconWrap.innerHTML = `<i class="${tool.icon}"></i>`;

            const textWrap = document.createElement('div');
            textWrap.className = 'tc-tool-text';
            textWrap.innerHTML = `<span class="tc-tool-name">${tool.name}</span><span class="tc-tool-desc">${tool.desc}</span>`;

            info.appendChild(iconWrap);
            info.appendChild(textWrap);

            const label = document.createElement('label');
            label.className = 'tc-switch';

            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = vis[tool.id] !== false;
            input.dataset.toolId = tool.id;

            input.addEventListener('change', () => {
                const updatedVis = getStoredVisibility();
                updatedVis[tool.id] = input.checked;
                saveStoredVisibility(updatedVis);
                applyVisibility(updatedVis);
            });

            const slider = document.createElement('span');
            slider.className = 'tc-slider';

            label.appendChild(input);
            label.appendChild(slider);

            row.appendChild(info);
            row.appendChild(label);
            toolsList.appendChild(row);
        });

        if (collapsedSwitch) {
            collapsedSwitch.checked = localStorage.getItem('ocal-toolbar-collapsed') === 'true';
        }
    }

    if (collapsedSwitch) {
        collapsedSwitch.addEventListener('change', () => {
            setCollapsedState(collapsedSwitch.checked);
        });
    }

    function openModal() {
        if (!backdrop) return;
        renderCustomizeList();
        backdrop.style.display = 'flex';
    }

    function closeModal() {
        if (!backdrop) return;
        backdrop.style.display = 'none';
    }

    if (customizeBtn) {
        customizeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openModal();
        });
    }

    // Right click on toolbar actions / capsule opens customization
    if (toolbarActions) {
        toolbarActions.addEventListener('contextmenu', (e) => {
            // Ignore if right-clicking an extension button directly
            if (e.target.closest('.pinned-ext-btn')) return;
            e.preventDefault();
            openModal();
        });
    }

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (doneBtn) doneBtn.addEventListener('click', closeModal);

    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            const defaults = {};
            TOOLS_METADATA.forEach(t => { defaults[t.id] = t.defaultVisible; });
            saveStoredVisibility(defaults);
            applyVisibility(defaults);
            setCollapsedState(false);
            renderCustomizeList();
        });
    }

    if (backdrop) {
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) closeModal();
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && backdrop && backdrop.style.display !== 'none') {
            closeModal();
        }
    });
})();



// ── Ultra-Smooth V-Sync Butter Vertical Tabs Resizing Engine ──
let vtAnimRaf = null;

function animateVerticalTabs(targetCollapsed) {
    if (vtAnimRaf) {
        cancelAnimationFrame(vtAnimRaf);
        vtAnimRaf = null;
    }

    const expandedW = (lastSettings && lastSettings.verticalTabsWidth) ? lastSettings.verticalTabsWidth : 240;
    const collapsedW = 56;
    const targetW = targetCollapsed ? collapsedW : expandedW;

    // Read current exact pixel width
    const currentStyleW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--vt-width')) || (targetCollapsed ? expandedW : collapsedW);
    const startW = currentStyleW;

    if (Math.abs(startW - targetW) < 1) {
        document.documentElement.style.setProperty('--vt-width', `${targetW}px`);
        document.documentElement.style.setProperty('--vt-text-opacity', targetCollapsed ? '0' : '1');
        document.body.classList.toggle('vertical-tabs-collapsed', targetCollapsed);
        if (lastSettings) lastSettings.verticalTabsCollapsed = targetCollapsed;
        window.electronAPI.send('vt-anim-frame', targetW);
        window.electronAPI.send('vt-anim-done', targetCollapsed);
        return;
    }

    // Set animation flag to prevent CSS transitions from conflicting with rAF
    document.body.classList.add('vt-is-animating');
    if (!targetCollapsed) {
        document.body.classList.remove('vertical-tabs-collapsed');
    }

    const duration = 220; // 220ms gold standard butter duration
    const startTime = performance.now();

    function step(now) {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / duration);

        // Quartic ease out: 1 - (1 - t)^4 (gentle start, silky glide into target)
        const eased = 1 - Math.pow(1 - progress, 4);
        const currentW = Math.round(startW + (targetW - startW) * eased);

        // Calculate smooth text opacity
        const textOpacity = targetCollapsed
            ? Math.max(0, Math.min(1, (currentW - 90) / 90))
            : Math.max(0, Math.min(1, (currentW - 90) / 90));

        // Update CSS variables for layout and text opacity
        document.documentElement.style.setProperty('--vt-width', `${currentW}px`);
        document.documentElement.style.setProperty('--vt-text-opacity', textOpacity.toFixed(3));

        // Hardware V-Sync synchronized setBounds on native BrowserView
        window.electronAPI.send('vt-anim-frame', currentW);

        if (progress < 1) {
            vtAnimRaf = requestAnimationFrame(step);
        } else {
            vtAnimRaf = null;
            document.body.classList.remove('vt-is-animating');
            document.body.classList.toggle('vertical-tabs-collapsed', targetCollapsed);
            document.documentElement.style.setProperty('--vt-width', `${targetW}px`);
            document.documentElement.style.setProperty('--vt-text-opacity', targetCollapsed ? '0' : '1');
            if (lastSettings) lastSettings.verticalTabsCollapsed = targetCollapsed;

            const vtCollapseIcon = document.getElementById('vt-collapse-icon');
            if (vtCollapseIcon) {
                vtCollapseIcon.className = targetCollapsed ? 'fas fa-chevron-right' : 'fas fa-chevron-left';
            }

            window.electronAPI.send('vt-anim-frame', targetW);
            window.electronAPI.send('vt-anim-done', targetCollapsed);
        }
    }

    vtAnimRaf = requestAnimationFrame(step);
}

window.electronAPI.on('trigger-vt-collapse-anim', (e, targetCollapsed) => {
    animateVerticalTabs(targetCollapsed);
});


// ── Live Download Notification Dot & Sidebar Indicators ──────────────
let lastKnownCompletedDownloads = 0;
let hasUnacknowledgedDownload = false;

function updateDownloadIndicators(dls) {
    if (!Array.isArray(dls)) return;
    const active = dls.filter(d => d.state === 'progressing');
    const completed = dls.filter(d => d.state === 'completed');

    const dots = [
        document.getElementById('dl-notify-dot'),
        document.getElementById('sb-dl-notify-dot'),
        document.getElementById('vt-dl-notify-dot')
    ].filter(Boolean);

    const buttons = [
        document.getElementById('download-icon-btn'),
        document.getElementById('sb-downloads-btn'),
        document.getElementById('vt-downloads-btn')
    ].filter(Boolean);

    if (active.length > 0) {
        hasUnacknowledgedDownload = false;
        dots.forEach(dot => {
            dot.style.display = 'block';
            dot.className = 'dl-notify-dot active-downloading';
        });

        const latest = active[active.length - 1];
        const pct = latest.total > 0 ? Math.round((latest.received / latest.total) * 100) : 0;
        const speedMb = latest.speed > 0 ? (latest.speed / (1024 * 1024)).toFixed(1) + ' MB/s' : 'Downloading';
        buttons.forEach(btn => {
            btn.title = `Downloading: ${latest.name} (${pct}% • ${speedMb})`;
        });
    } else {
        if (completed.length > lastKnownCompletedDownloads && lastKnownCompletedDownloads !== 0) {
            hasUnacknowledgedDownload = true;
        }
        lastKnownCompletedDownloads = completed.length;

        if (hasUnacknowledgedDownload) {
            dots.forEach(dot => {
                dot.style.display = 'block';
                dot.className = 'dl-notify-dot completed-download';
            });
            buttons.forEach(btn => {
                btn.title = `Download Completed (${completed.length} total)`;
            });
        } else {
            dots.forEach(dot => {
                dot.style.display = 'none';
                dot.className = 'dl-notify-dot';
            });
            buttons.forEach(btn => {
                btn.title = 'Downloads & Files';
            });
        }
    }
}

function clearDownloadNotificationDot() {
    hasUnacknowledgedDownload = false;
    const dots = [
        document.getElementById('dl-notify-dot'),
        document.getElementById('sb-dl-notify-dot'),
        document.getElementById('vt-dl-notify-dot')
    ].filter(Boolean);
    dots.forEach(dot => {
        if (!dot.classList.contains('active-downloading')) {
            dot.style.display = 'none';
            dot.className = 'dl-notify-dot';
        }
    });
}

if (window.electronAPI && window.electronAPI.onDownloadUpdated) {
    window.electronAPI.onDownloadUpdated((dls) => {
        updateDownloadIndicators(dls);
    });
    if (window.electronAPI.getDownloads) {
        window.electronAPI.getDownloads().then(dls => {
            if (dls) {
                lastKnownCompletedDownloads = dls.filter(d => d.state === 'completed').length;
                updateDownloadIndicators(dls);
            }
        }).catch(() => {});
    }
}


    const sbDlBtn = document.getElementById('sb-downloads-btn');
    if (sbDlBtn) {
        sbDlBtn.onclick = () => {
            clearDownloadNotificationDot();
            if (typeof toggleSidebarWithTab === 'function') {
                toggleSidebarWithTab('downloads');
            } else if (typeof window.toggleSidebarWithTab === 'function') {
                window.toggleSidebarWithTab('downloads');
            } else {
                window.electronAPI.send('toggle-sidebar', true);
                window.electronAPI.send('switch-sidebar-tab', 'downloads');
            }
        };
    }
    const vtDlBtn = document.getElementById('vt-downloads-btn');
    if (vtDlBtn) {
        vtDlBtn.onclick = () => {
            clearDownloadNotificationDot();
            if (typeof toggleSidebarWithTab === 'function') {
                toggleSidebarWithTab('downloads');
            } else if (typeof window.toggleSidebarWithTab === 'function') {
                window.toggleSidebarWithTab('downloads');
            } else {
                window.electronAPI.send('toggle-sidebar', true);
                window.electronAPI.send('switch-sidebar-tab', 'downloads');
            }
        };
    }
    const dlBtn = document.getElementById('download-icon-btn');
    if (dlBtn) {
        const origDlClick = dlBtn.onclick;
        dlBtn.onclick = (e) => {
            clearDownloadNotificationDot();
            if (origDlClick) origDlClick.call(dlBtn, e);
        };
    }

