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

function hexToRgb(hex) {
    if (!hex) return { r: 139, g: 92, b: 246 };
    let c = hex.replace('#', '').trim();
    if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
    if (c.length !== 6) return { r: 139, g: 92, b: 246 };
    const num = parseInt(c, 16);
    if (isNaN(num)) return { r: 139, g: 92, b: 246 };
    return {
        r: (num >> 16) & 255,
        g: (num >> 8) & 255,
        b: num & 255
    };
}

function applyThemeSettings(s) {
    if (!s) return;
    const isLight = s.themeMode === 'light';
    document.body.setAttribute('data-theme', isLight ? 'light' : 'dark');

    const rawColor = (isLight ? (s.accentColorLight || s.accentColor) : (s.accentColorDark || s.accentColor)) || s.accentColor || (isLight ? '#058f60' : '#09f0a0');
    const accent = getModeAccent(rawColor, isLight);
    const { r, g, b } = hexToRgb(accent);

    document.documentElement.style.setProperty('--accent', accent);
    const brightness = (299 * r + 587 * g + 114 * b) / 1000;
    document.documentElement.style.setProperty('--on-accent', brightness > 150 ? '#15161a' : '#fff');
}

window.applyThemeSettings = applyThemeSettings;

window.electronAPI?.invoke?.('get-settings').then(s => applyThemeSettings(s)).catch(() => {});
window.electronAPI?.on?.('settings-changed', (e, s) => applyThemeSettings(s));
