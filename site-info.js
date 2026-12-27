// This runs in the Site Info popup module
let currentOrigin = '';

window.electronAPI.onUpdateSiteInfo((data) => {
    if (!data) return;
    const isPrivate = !!data.isPrivate;
    if (isPrivate) {
        document.documentElement.classList.add('inprivate-mode');
        document.body.classList.add('inprivate-mode');
        document.documentElement.setAttribute('data-theme', 'inprivate');
        document.body.setAttribute('data-theme', 'inprivate');

    } else {
        document.documentElement.classList.remove('inprivate-mode');
        document.body.classList.remove('inprivate-mode');
        const t = localStorage.getItem('ocal-settings-theme') || 'dark';
        document.documentElement.setAttribute('data-theme', t);
        document.body.setAttribute('data-theme', t);
    }
    document.getElementById('private-data-note').hidden = !isPrivate;
    document.getElementById('regular-data-note').hidden = isPrivate;
    document.querySelectorAll('.screen').forEach(screen => screen.classList.toggle('active', screen.id === 'main-screen'));
    currentOrigin = '';
    const mainTitle = document.querySelector('#main-screen .sip-title');
    const secDomain = document.querySelector('#security-screen .sip-domain');
    
    try {
        const url = new URL(data.url);
        currentOrigin = url.origin;
        let displayName = url.hostname;
        if (!displayName || displayName === 'null' || url.protocol === 'file:') {
            displayName = isPrivate ? 'InPrivate Browsing' : 'Ocal Browser';
        }
        if (mainTitle) mainTitle.textContent = displayName;
        if (secDomain) secDomain.textContent = displayName;
    } catch (e) {
        const displayName = isPrivate ? 'InPrivate Browsing' : 'Ocal Browser';
        if (mainTitle) mainTitle.textContent = displayName;
        if (secDomain) secDomain.textContent = displayName;
    }

    document.getElementById('cookies-domain-display').textContent = mainTitle.textContent;

    // The popup receives a URL, not a certificate validation result.
    const https = currentOrigin.startsWith('https://');
    const http = currentOrigin.startsWith('http://');
    document.querySelectorAll('.sip-row-title').forEach(title => {
        title.textContent = https ? 'HTTPS connection' : http ? 'Unencrypted connection' : 'Local page';
    });
    document.querySelectorAll('.sip-row-desc').forEach(desc => {
        desc.textContent = https ? 'View connection and certificate details.' : http ? 'Avoid entering sensitive information.' : 'No web connection for this page.';
    });
    if (https) securityScreen.querySelector('.sip-row-desc').textContent = 'Open the certificate to see its issuer and expiration date.';
    document.querySelectorAll('.sip-row-icon i').forEach(icon => {
        icon.className = https ? 'fas fa-shield-halved' : http ? 'fas fa-triangle-exclamation' : 'fas fa-file';
    });
    document.getElementById('view-cert-btn').hidden = !https;

    // Restore toggle states from passed data (fetched from session in main process)
    if (data.permissions) {
        updateToggle('toggle-notifications', data.permissions.notifications);
        updateToggle('toggle-popups', data.permissions.popups);
        updateToggle('toggle-sound', data.permissions.audio);
        updateToggle('toggle-camera', data.permissions.camera);
        updateToggle('toggle-microphone', data.permissions.microphone);
        updateToggle('toggle-geolocation', data.permissions.geolocation);
    }
});

function updateToggle(id, state) {
    const el = document.getElementById(id);
    if (el) el.setAttribute('aria-checked', String(state === 'allow' || state === true));
}

// Navigation
const mainScreen = document.getElementById('main-screen');
const securityScreen = document.getElementById('security-screen');
const cookiesScreen = document.getElementById('cookies-screen');

document.getElementById('go-to-security').onclick = () => {
    mainScreen.classList.remove('active');
    securityScreen.classList.add('active');
};

document.getElementById('back-sec-to-main').onclick = () => {
    securityScreen.classList.remove('active');
    mainScreen.classList.add('active');
};

document.getElementById('cookies-btn').onclick = () => {
    mainScreen.classList.remove('active');
    cookiesScreen.classList.add('active');
    refreshCookiesList();
};

document.getElementById('back-cook-to-main').onclick = () => {
    cookiesScreen.classList.remove('active');
    mainScreen.classList.add('active');
};

document.getElementById('cookies-done-btn').onclick = () => {
    cookiesScreen.classList.remove('active');
    mainScreen.classList.add('active');
};

// Site Data Management
async function refreshCookiesList() {
    const list = document.getElementById('cookies-list');
    list.innerHTML = `<div style="padding:20px; text-align:center; color:var(--text-muted); font-size:12px;"><i class="fas fa-spinner fa-spin"></i> Loading...</div>`;
    
    window.electronAPI.send('get-site-data', currentOrigin);
}

window.electronAPI.on('update-site-data', (domains) => {
    const list = document.getElementById('cookies-list');
    const domainDisplay = document.querySelector('#cookies-screen .sip-domain');
    try { domainDisplay.textContent = new URL(currentOrigin).hostname; } catch(e) {}

    if (!domains || domains.length === 0) {
        list.innerHTML = `<div style="padding:40px 20px; text-align:center; color:var(--text-muted); font-size:12px;">No data stored on your device.</div>`;
        return;
    }

    list.innerHTML = '';
    domains.forEach(domain => {
        const item = document.createElement('div');
        item.className = 'cookie-item';
        item.innerHTML = `
            <img src="https://www.google.com/s2/favicons?domain=${domain}&sz=32" class="cookie-favicon">
            <div class="cookie-domain"></div>
            <button class="cookie-action" title="Delete site data"><i class="fas fa-trash-can"></i></button>
        `;
        
        item.querySelector('.cookie-domain').textContent = domain;
        item.querySelector('.cookie-action').onclick = () => {
            window.electronAPI.send('delete-site-data', { origin: currentOrigin, domain });
            item.style.opacity = '0.5';
            item.style.pointerEvents = 'none';
        };
        
        list.appendChild(item);
    });
});

document.getElementById('view-cert-btn').onclick = () => {
    try {
        const host = new URL(currentOrigin).hostname;
        window.electronAPI.send('new-tab', `ocal://certificate-viewer?host=${host}`);
        window.electronAPI.send('hide-site-info');
    } catch(e) {}
};

document.getElementById('manage-data-link').onclick = (e) => {
    e.preventDefault();
    window.electronAPI.send('open-settings', 'general');
};

// Close Logic
document.querySelectorAll('.sip-close').forEach(btn => {
    btn.onclick = () => window.electronAPI.send('hide-site-info');
});

// Permission Toggling
document.querySelectorAll('.sip-toggle').forEach(toggle => {
    toggle.setAttribute('aria-label', toggle.previousElementSibling.textContent.trim());
    toggle.onclick = (e) => {
        e.stopPropagation();
        const isOn = toggle.getAttribute('aria-checked') !== 'true';
        updateToggle(toggle.id, isOn);
        const permission = toggle.id.replace('toggle-', ''); // notifications, popups, sound
        
        window.electronAPI.send('update-site-permission', {
            origin: currentOrigin,
            permission: permission,
            value: isOn ? 'allow' : 'block'
        });
    };
});

document.querySelectorAll('.sip-reset-btn').forEach(btn => {
    btn.onclick = () => {
        if (!currentOrigin) return;
        window.electronAPI.send('reset-site-permissions', currentOrigin);
        document.querySelectorAll('.sip-toggle').forEach(t => updateToggle(t.id, false));
    };
});

document.getElementById('site-settings-btn').onclick = () => {
    try {
        const host = new URL(currentOrigin).hostname;
        window.electronAPI.send('open-site-settings', host);
    } catch(e) {}
};

window.onblur = () => {
    window.electronAPI.send('hide-site-info');
};

function applyTheme(settings) {
    if (!settings || document.body.classList.contains('inprivate-mode')) return;
    window.OcalColorHarmonizer.applyHarmonizedTheme(settings.accentColor, settings.themeMode, document, false, null, settings.gradientStyle);
}

window.electronAPI.getSettings().then(applyTheme);
window.electronAPI.onSettingsChanged(applyTheme);
