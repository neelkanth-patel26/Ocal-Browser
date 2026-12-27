let currentGroupId = null;
const popupPanel = document.getElementById('popup-panel');
const nameInput = document.getElementById('group-name');
const colors = document.querySelectorAll('.color-dot');

function hidePopup() {
    popupPanel.hidden = true;
    currentGroupId = null;
    window.electronAPI.send('hide-tab-group-popup');
}

function selectColor(color) {
    popupPanel.style.setProperty('--group-color', color);
    for (const dot of colors) {
        dot.setAttribute('aria-pressed', String(dot.dataset.color === color.toLowerCase()));
    }
}

window.electronAPI.on('show-popup', (_, pos) => {
    popupPanel.hidden = false;
    const x = Math.min(pos.x, window.innerWidth - popupPanel.offsetWidth - 8);
    const y = Math.min(pos.y, window.innerHeight - popupPanel.offsetHeight - 8);
    popupPanel.style.left = Math.max(8, Math.round(x)) + 'px';
    popupPanel.style.top = Math.max(8, Math.round(y)) + 'px';
    nameInput.focus();
});

window.electronAPI.on('group-data', (_, group) => {
    currentGroupId = group.id;
    nameInput.value = group.name || '';
    selectColor(group.color || '#a855f7');
    if (!popupPanel.hidden) nameInput.select();
});

nameInput.oninput = () => {
    if (currentGroupId) window.electronAPI.send('update-group', { groupId: currentGroupId, name: nameInput.value });
};

for (const dot of colors) {
    const color = dot.dataset.color;
    dot.style.setProperty('--swatch', color);
    dot.onclick = () => {
        if (!currentGroupId) return;
        selectColor(color);
        window.electronAPI.send('update-group', { groupId: currentGroupId, color });
    };
}

document.getElementById('ungroup-btn').onclick = () => {
    if (!currentGroupId) return;
    window.electronAPI.send('ungroup', currentGroupId);
    hidePopup();
};
document.getElementById('backdrop').onmousedown = hidePopup;
document.getElementById('close-btn').onclick = hidePopup;
window.addEventListener('keydown', e => {
    if (e.isComposing || popupPanel.hidden) return;
    if (e.key === 'Escape' || (e.key === 'Enter' && e.target === nameInput)) hidePopup();
});

function applyTheme(settings) {
    if (settings?.themeMode) document.body.dataset.theme = settings.themeMode;
}
window.electronAPI.getSettings().then(applyTheme);
window.electronAPI.onSettingsChanged(applyTheme);
window.electronAPI.send('request-tab-group-data');
