const { ipcRenderer } = require('electron');

const vbRange = document.getElementById('vb-range');
const vbValue = document.getElementById('vb-value');
const vbStatusSub = document.getElementById('vb-status-sub');
const vbLevelText = document.getElementById('vb-level-text');
const vbResetBtn = document.getElementById('vb-reset-btn');
const boostMasterToggle = document.getElementById('boost-master-toggle');
const limiterToggle = document.getElementById('limiter-toggle');
const presetButtons = document.querySelectorAll('.vb-preset');

let previousBoostValue = 150;

ipcRenderer.on('settings-changed', (e, s) => {
    if (s && s.themeMode) document.body.setAttribute('data-theme', s.themeMode);
    if (s && s.accentColor) window.OcalColorHarmonizer.applyHarmonizedTheme(s.accentColor, s.themeMode, document, false, null, s.gradientStyle);
    if (vbRange) updateSliderProgress(parseInt(vbRange.value, 10));
});

ipcRenderer.invoke('get-settings').then(settings => {
    if (settings && settings.themeMode) document.body.setAttribute('data-theme', settings.themeMode);
    if (settings && settings.accentColor) window.OcalColorHarmonizer.applyHarmonizedTheme(settings.accentColor, settings.themeMode, document, false, null, settings.gradientStyle);
    syncCurrentBoost();
}).catch(() => {
    syncCurrentBoost();
});

function updateSliderProgress(val) {
    if (!vbRange) return;
    const min = parseFloat(vbRange.min) || 100;
    const max = parseFloat(vbRange.max) || 500;
    const pct = ((val - min) / (max - min)) * 100;
    vbRange.style.setProperty('--progress', pct + '%');

}

function setVolumeUI(val, notify = true) {
    val = Math.max(100, Math.min(500, Math.round(val)));
    
    if (vbRange) vbRange.value = val;
    if (vbValue) vbValue.textContent = `${val}%`;

    if (vbStatusSub) {
        if (val === 100) {
            vbStatusSub.textContent = 'Standard Output';
        } else if (val <= 200) {
            vbStatusSub.textContent = `Amplified ${(val / 100).toFixed(1)}x`;
        } else if (val <= 400) {
            vbStatusSub.textContent = `High Boost ${(val / 100).toFixed(1)}x`;
        } else {
            vbStatusSub.textContent = 'Maximum Power';
        }
    }

    if (vbLevelText) {
        if (val === 100) {
            vbLevelText.textContent = 'STANDARD';
        } else if (val <= 200) {
            vbLevelText.textContent = 'BOOSTED';
        } else if (val <= 400) {
            vbLevelText.textContent = 'HIGH';
        } else {
            vbLevelText.textContent = 'MAXIMUM';
        }
    }

    if (boostMasterToggle) {
        boostMasterToggle.checked = val > 100;
    }

    if (val > 100) {
        previousBoostValue = val;
    }

    presetButtons.forEach(btn => {
        const pVal = parseInt(btn.dataset.preset, 10);
        btn.classList.toggle('active', pVal === val);
    });

    updateSliderProgress(val);

    if (notify) {
        const gain = val / 100;
        ipcRenderer.send('set-volume-boost', { gain });
    }
}

function syncCurrentBoost() {
    ipcRenderer.invoke('get-volume-boost').then(gain => {
        const val = Math.round((gain || 1.0) * 100);
        setVolumeUI(val, false);
    }).catch(() => {
        setVolumeUI(100, false);
    });
}

if (vbRange) {
    vbRange.addEventListener('input', (e) => {
        setVolumeUI(parseInt(e.target.value, 10), true);
    });
}

presetButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        const pVal = parseInt(btn.dataset.preset, 10);
        setVolumeUI(pVal, true);
    });
});

if (vbResetBtn) {
    vbResetBtn.addEventListener('click', () => {
        setVolumeUI(100, false);
        ipcRenderer.send('reset-volume-boost');
    });
}

if (boostMasterToggle) {
    boostMasterToggle.addEventListener('change', () => {
        if (boostMasterToggle.checked) {
            setVolumeUI(previousBoostValue > 100 ? previousBoostValue : 150, true);
        } else {
            setVolumeUI(100, false);
            ipcRenderer.send('reset-volume-boost');
        }
    });
}

// Restore saved state of anti-clipping limiter
try {
    const savedLimiter = localStorage.getItem('ocal-vb-limiter');
    if (limiterToggle && savedLimiter !== null) {
        limiterToggle.checked = savedLimiter === 'true';
    }
} catch (e) {}

if (limiterToggle) {
    limiterToggle.addEventListener('change', () => {
        try {
            localStorage.setItem('ocal-vb-limiter', limiterToggle.checked ? 'true' : 'false');
        } catch (e) {}
    });
}

ipcRenderer.on('show-popup', () => {
    syncCurrentBoost();
});
