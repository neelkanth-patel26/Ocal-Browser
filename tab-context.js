const menu = document.getElementById('menu-container');
let goBack;

function row(label, icon, action, color) {
    const button = document.createElement('button');
    button.className = 'menu-option';
    button.innerHTML = '<span class="menu-icon-wrap" aria-hidden="true"></span><span class="menu-label"></span>';
    const glyph = button.firstElementChild;
    if (color) {
        glyph.classList.add('group-color');
        glyph.style.setProperty('--group-color', color);
    } else {
        const symbol = document.createElement('i');
        symbol.className = 'fas ' + icon;
        glyph.append(symbol);
    }
    button.lastElementChild.textContent = label;
    button.title = label;
    button.onclick = action;
    menu.append(button);
    return button;
}

function separator() {
    const line = document.createElement('div');
    line.className = 'menu-separator';
    menu.append(line);
}

function resize() {
    menu.scrollTop = 0;
    menu.classList.add('measuring');
    const rect = menu.getBoundingClientRect();
    menu.classList.remove('measuring');
    const padding = 2 * parseFloat(getComputedStyle(document.body).padding);
    window.electronAPI.send('resize-tab-context', {
        width: Math.ceil(rect.width + padding),
        height: Math.ceil(rect.height + padding)
    });
}

function submenu(label, icon, populate) {
    const trigger = row(label, icon, event => {
        const keyboard = event.detail === 0;
        const previous = Array.from(menu.children);
        goBack = () => {
            goBack = null;
            menu.replaceChildren(...previous);
            resize();
            if (keyboard) trigger.focus();
        };
        menu.replaceChildren();
        const back = row(label, 'fa-arrow-left', goBack);
        back.title = 'Back';
        back.setAttribute('aria-label', 'Back to tab actions');
        separator();
        populate();
        resize();
        if (keyboard) back.focus();
    });
    const arrow = document.createElement('i');
    arrow.className = 'fas fa-chevron-right menu-arrow';
    trigger.append(arrow);
}

document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        if (goBack) goBack();
        else window.electronAPI.send('hide-tab-context');
    } else if (event.key === 'ArrowLeft' && goBack) {
        goBack();
    }
});

window.electronAPI.on('render-tab-context', (_, { tabId, groupId, tabGroups, isMuted, isSplit }) => {
    goBack = null;
    menu.replaceChildren();
    const send = (action, extra = {}) => window.electronAPI.send('tab-context-action', { action, tabId, ...extra });

    if (!isSplit) {
        if (groupId) {
            row('Remove from Group', 'fa-object-ungroup', () => send('remove-from-group'));
        } else {
            row('Add to New Group', 'fa-plus', () => send('create-tab-group'));
            if (tabGroups?.length) {
                submenu('Add to Existing Group', 'fa-object-group', () => {
                    tabGroups.forEach((group, index) => {
                        row(group.name?.trim() || 'Group ' + (index + 1), 'fa-layer-group',
                            () => send('add-to-group', { groupId: group.id }), group.color);
                    });
                });
            }
        }
        separator();
    }

    submenu('Tab Emoji', 'fa-face-smile', () => {
        const grid = document.createElement('div');
        grid.className = 'emoji-grid';
        const emojis = ['💻', '🏠', '🎮', '🎵', '📚', '✈️', '🍔', '💡', '🔥', '❤️'];
        for (const emoji of emojis) {
            const item = document.createElement('button');
            item.textContent = emoji;
            item.onclick = () => send('set-tab-emoji', { emoji });
            grid.append(item);
        }
        menu.append(grid);
        separator();
        row('Clear Emoji', 'fa-eraser', () => send('set-tab-emoji', { emoji: null }));
    });
    separator();
    row(isMuted ? 'Unmute Tab' : 'Mute Tab', isMuted ? 'fa-volume-high' : 'fa-volume-xmark', () => {
        window.electronAPI.send('toggle-tab-mute', tabId);
        window.electronAPI.send('hide-tab-context');
    });
    row('Close Tab', 'fa-xmark', () => send('close-tab'));
    resize();
});
