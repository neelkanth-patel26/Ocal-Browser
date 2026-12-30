'use strict';

const api = window.electronAPI;
const $ = selector => document.querySelector(selector);
const root = document.documentElement;
const steps = [
    ['Look','palette','Make it yours','Choose your colors and a soundtrack for browsing.'],
    ['Layout','table-columns','Arrange your workspace','Choose where your tabs and sidebar appear.'],
    ['Search','magnifying-glass','Pick a search engine','Ocal uses this provider when you search from the address bar.'],
    ['Privacy','shield-halved','Set your preferences','You can change these controls later in Settings.'],
    ['Import','bookmark','Bring your bookmarks','Import from a browser or a file, or start fresh.']
];
const colors = { Rose:'#E11D48', Coral:'#EA580C', Amber:'#D97706', Green:'#15AC49', Cyan:'#0891B2', Blue:'#2563EB', Indigo:'#4F46E5', Violet:'#7C3AED', Slate:'#0F172A' };
const tracks = ['Ocal.mp3','ocal [usesuno.com].mp3','ocal [usesuno.com] (1).mp3','ocal [usesuno.com] (2).mp3'];
const state = {
    themeMode:localStorage.getItem('ocal-settings-theme') || 'light',
    accentColor:localStorage.getItem('ocal-settings-accent') || '#E11D48',
    tabLayout:'horizontal', sidebarMode:'hidden', searchEngine:'google',
    adBlockEnabled:true, fingerprintProtection:true, safeSearchEnabled:false, aiAssistantEnabled:true
};
let step = 0;
let importing = false;
let message = '';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function paint() {
    const color = state.accentColor;
    root.dataset.theme = state.themeMode;
    root.style.setProperty('--accent',color);
    const [r,g,b] = color.slice(1).match(/../g).map(c => parseInt(c,16));
    const bright = .2126*r + .7152*g + .0722*b;
    root.style.setProperty('--headline',state.themeMode === 'dark' || bright < 50 ? '#fff' : '#171722');
}
function save(key,value) {
    state[key] = value;
    api?.updateSetting(key,value);
    if (key === 'sidebarMode') save('forceHideSidebar',value === 'hidden');
    if (key === 'safeSearchEnabled') {
        save('contentProtectionEnabled',value);
        save('adultDomainsBlockEnabled',value);
        localStorage.setItem('ocal-settings-safesearch',value);
    }
    if (key === 'accentColor') localStorage.setItem('ocal-settings-accent',value);
    if (key === 'themeMode') localStorage.setItem('ocal-settings-theme',value);
}
function react(symbol) {
    if (reduced.matches) return;
    $('#reaction').textContent = symbol;
    $('#reaction').animate([{opacity:0},{opacity:1,offset:.3},{opacity:0,transform:'translateY(-42px)'}],850);
    ['.pip','.dot'].forEach((id,i) => $(id).animate(
        [{transform:'none'},{transform:'translateY(-16px)'},{transform:'none'}],
        {duration:350,delay:i*105,easing:'ease-out'}));
}
$('#play').onclick = () => react('♥');
document.addEventListener('pointermove',e => {
    if (reduced.matches) return;
    const box = $('#play').getBoundingClientRect();
    const angle = Math.atan2(e.clientY-box.top-box.height*.55,e.clientX-box.left-box.width/2);
    for (const eyes of document.querySelectorAll('.eyes'))
        eyes.style.transform = 'translate('+5*Math.cos(angle)+'px,'+4*Math.sin(angle)+'px)';
});

function icon(name) {
    return '<i aria-hidden="true" class="fa-solid fa-'+name+'"></i>';
}
function group(title,key,items) {
    return '<div><h3>'+title+'</h3><div class="row">'+items.map(([value,label,glyph]) =>
        `<button class="option" data-key="${key}" data-value="${value}" aria-pressed="${state[key]===value}">${icon(glyph)}${label}</button>`
    ).join('')+'</div></div>';
}
function toggle(key,glyph,title,desc) {
    const on = key === 'sound' ? state.ambientSound.enabled : state[key];
    return `<button class="toggle" data-key="${key}" aria-pressed="${!!on}">${icon(glyph)}<span>${title}<small>${desc}</small></span></button>`;
}
function look() {
    const sound = state.ambientSound;
    const accent = state.accentColor.toUpperCase();
    const swatches = Object.entries(colors).map(([name,color]) =>
        `<button data-key="accentColor" data-value="${color}" style="--color:${color}" title="${name}" aria-pressed="${accent===color}"></button>`).join('');
    return group('Appearance','themeMode',[['light','Light','sun'],['dark','Dark','moon']])+
        `<div><h3>Accent color</h3><div class="swatches">${swatches}
        <label class="custom" title="Custom color" aria-pressed="${!Object.values(colors).includes(accent)}">
        ${icon('eye-dropper')}<input type="color" aria-label="Custom color" value="${accent}"></label></div></div>
        <div>${toggle('sound','headphones','Background music','Play music while you browse.')}
        ${sound.enabled ? `<div class="row" id="sound"><select aria-label="Music track">
        ${['Ocal Theme','Lo-Fi Beats','Ambient Chill','Deep Focus'].map((label,i) =>
            `<option value="${i}" ${tracks[i]===sound.track?'selected':''}>${label}</option>`).join('')}
        </select>${icon('volume-low')}<input type="range" aria-label="Volume" value="${Math.round(sound.volume*100)}"></div>` : ''}</div>`;
}
const safeSearch = () => toggle('safeSearchEnabled','filter','Safe search','Filter explicit results and block adult sites.');
function content() {
    switch(step) {
        case 0: return look();
        case 1: return group('Tabs','tabLayout',[['horizontal','Across the top','window-maximize'],['vertical','On the side','table-columns']])+
            group('Sidebar','sidebarMode',[['visible','Show','eye'],['autohide','Auto-hide','angles-left'],['hidden','Hide','eye-slash']]);
        case 2: return group('Default search','searchEngine',[['google','Google','magnifying-glass'],['duckduckgo','DuckDuckGo','feather'],['brave','Brave','shield'],['bing','Bing','globe']])+safeSearch();
        case 3: return '<div class="stack">'+toggle('adBlockEnabled','ban','Ad blocking','Block ads on supported sites.')+
            toggle('fingerprintProtection','fingerprint','Fingerprint protection','Limit how sites identify your browser.')+safeSearch()+
            toggle('aiAssistantEnabled','wand-magic-sparkles','AI assistant','Show Ocal’s assistant while browsing.')+'</div>';
        case 4: return ['Chrome','Edge','Bookmark file'].map((name,i) =>
            `<button class="import" data-source="${['chrome','edge','file'][i]}" ${importing?'disabled':''}>${icon(['globe','compass','file-import'][i])}${name}</button>`
        ).join('')+'<p role="status"></p>';
    }
}
function render() {
    paint();
    $('nav').innerHTML = steps.map(([name,glyph],i) =>
        `<button data-step="${i}" aria-label="${name}" aria-current="${i===step?'step':'false'}">${icon(glyph)}${name}</button>`).join('');
    $('h2').textContent = steps[step][2];
    $('.heading p').textContent = steps[step][3];
    $('#choices').innerHTML = content();
    if (step === 4) $('[role=status]').textContent = message;
    $('#counter').textContent = (step+1)+' of '+steps.length;
    $('#back').disabled = step === 0;
    $('#next').innerHTML = (step === 4 ? 'Start browsing' : 'Continue')+' '+icon('arrow-right');
}
async function importBookmarks(source) {
    if (importing) return;
    importing = true;
    message = 'Importing bookmarks…';
    render();
    try {
        const result = await (source === 'file' ? api.importBookmarkFile() : api.importBookmarks(source));
        message = result.success ? 'New bookmarks added · '+result.count : result.error === 'Cancelled' ? '' : result.error;
    } catch {
        message = 'Couldn’t import bookmarks. Try a bookmark file instead.';
    } finally {
        importing = false;
        render();
    }
}
function finish() {
    save('setupComplete',true);
    save('hasCompletedOnboarding',true);
    localStorage.setItem('ocal-setup-complete','true');
    localStorage.setItem('ocal-onboarding-completed','true');
    if (api?.navigateTo) api.navigateTo('ocal://home');
    else location.href = 'home.html';
}
function go(index) {
    if (index < 0 || index >= steps.length) return;
    step = index;
    render();
    react(['♥','✦','?','✓','★'][step]);
}
function music(change) {
    const sound = {...state.ambientSound,...change};
    save('ambientSound',sound);
    for (const key of ['enabled','track','volume']) localStorage.setItem('ocal-ambient-sound-'+key,sound[key]);
}
function bind() {
    $('#skip').onclick = finish;
    $('#next').onclick = () => step === 4 ? finish() : go(step+1);
    $('#back').onclick = () => go(step-1);
    $('nav').onclick = e => {
        const target = e.target.closest('button');
        if (target) { go(Number(target.dataset.step)); $('[aria-current=step]').focus({preventScroll:true}); }
    };
    $('#choices').onclick = e => {
        const target = e.target.closest('button');
        if (!target) return;
        const {key,value,source} = target.dataset;
        if (source) return importBookmarks(source);
        const index = [...document.querySelectorAll('#choices button')].indexOf(target);
        if (key === 'sound') music({enabled:!state.ambientSound.enabled});
        else save(key,value ?? !state[key]);
        render();
        document.querySelectorAll('#choices button')[index].focus({preventScroll:true});
        react(key === 'sound' ? '♫' : '♥');
    };
    $('#choices').oninput = e => {
        if (e.target.type === 'color') { state.accentColor = e.target.value; paint(); }
    };
    $('#choices').onchange = e => {
        if (e.target.type === 'color') { save('accentColor',e.target.value); render(); }
        if (e.target.type === 'range') music({volume:Number(e.target.value)/100});
        if (e.target.tagName === 'SELECT') music({track:tracks[e.target.value]});
    };
    document.addEventListener('keydown',e => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.target.matches('input,select')) return;
        if (e.key === 'ArrowRight') go(step+1);
        if (e.key === 'ArrowLeft') go(step-1);
        if (/^[1-5]$/.test(e.key)) go(Number(e.key)-1);
        if (e.key === 'Enter' && e.target === document.body) $('#next').click();
    });
}
async function boot() {
    try { Object.assign(state,await api?.getSettings()); } catch { /* Use local preferences. */ }
    if (!/^#[a-f0-9]{6}$/i.test(state.accentColor)) state.accentColor = '#E11D48';
    state.ambientSound = {enabled:false,track:tracks[0],volume:.35,smartDucking:true,duckVolume:0,...state.ambientSound};
    render();
    bind();
}
boot();
