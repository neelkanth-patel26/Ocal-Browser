(() => {
    const api = window.electronAPI;
    const page = document.querySelector('#specials .amb-page');
    const el = key => page.querySelector('#amb-' + key);
    const tracks = [
        { id: 'Ocal.mp3', name: 'Ocal Theme' },
        { id: 'ocal [usesuno.com].mp3', name: 'Ocal Suno Beats' },
        { id: 'ocal [usesuno.com] (1).mp3', name: 'Ocal Suno Chill' },
        { id: 'ocal [usesuno.com] (2).mp3', name: 'Ocal Suno Focus' }
    ];
    const defaults = { enabled: false, volume: .35, track: tracks[0].id, smartDucking: true, duckVolume: 0 };
    let state = defaults;
    let ducked = false;
    let restoreVolume = .35;
    let query = '';

    function showError(message) {
        el('error').textContent = message;
        el('error').hidden = !message;
    }

    function update() {
        const selected = tracks.find(t => t.id === state.track);
        const paused = state.smartDucking && ducked;
        const percent = Math.round(state.volume * 100);
        el('name').textContent = selected?.name || 'Unavailable track';
        el('status').textContent = state.failedTrack === state.track ? 'Unable to play this file' : !state.enabled ? 'Paused' : paused ? 'Paused for another tab'
            : !percent ? 'Muted' : 'Playing on repeat';
        el('play').querySelector('span').textContent = state.enabled ? 'Pause' : 'Play';
        el('play').firstElementChild.className = state.enabled ? 'fas fa-pause' : 'fas fa-play';
        el('smart').checked = state.smartDucking;
        el('mute').setAttribute('aria-label', percent ? 'Mute' : 'Unmute');
        el('mute').firstElementChild.className = 'fas fa-volume-' + (!percent ? 'xmark' : percent > 50 ? 'high' : 'low');
        el('level').textContent = percent + '%';
        if (!el('volume').matches(':active')) el('volume').value = percent;
        for (const button of el('library').children) {
            const current = button.dataset.track === state.track;
            button.setAttribute('aria-pressed', String(current));
            button.firstElementChild.className = 'fas fa-' + (current && state.enabled ? 'pause' : 'play');
            button.title = (current && state.enabled ? 'Pause ' : 'Play ') + button.textContent;
        }
    }

    function save(change) {
        state = { ...state, ...change };
        if (state.enabled) delete state.failedTrack;
        update();
        api.updateSetting('ambientSound', state);
    }

    function select(track) {
        save({ track: track.id, enabled: track.id !== state.track || !state.enabled });
    }

    function step(delta) {
        const index = tracks.findIndex(t => t.id === state.track);
        select(tracks[(Math.max(index, 0) + delta + tracks.length) % tracks.length]);
    }

    window.filterAmbientSettings = value => {
        query = value;
        const matches = node => node.textContent.toLowerCase().includes(query);
        const all = matches(page.querySelector('header'));
        for (const card of page.querySelectorAll('article')) card.hidden = !all && !matches(card);
        const library = page.querySelector('.amb-heading');
        for (const button of el('library').children) button.hidden = !all && !matches(library) && !matches(button);
        library.hidden = !el('library').querySelector('button:not([hidden])');
        page.querySelector('.amb-pair').hidden = !page.querySelector('article:not([hidden])');
        el('empty').hidden = !library.hidden || !page.querySelector('.amb-pair').hidden;
    };

    function appendTrack(track) {
        const button = document.createElement('button');
        button.dataset.track = track.id;
        const label = document.createElement('span');
        label.textContent = track.name;
        button.append(document.createElement('i'), label);
        button.onclick = () => select(track);
        el('library').append(button);
    }

    window.renderAmbientSoundSettings = settings => {
        state = { ...defaults, ...settings.ambientSound };
        update();
    };
    el('play').onclick = () => save({ enabled: !state.enabled });
    el('prev').onclick = () => step(-1);
    el('next').onclick = () => step(1);
    el('smart').onchange = e => save({ smartDucking: e.target.checked });
    el('volume').oninput = e => { el('level').textContent = e.target.value + '%'; };
    el('volume').onchange = e => save({ volume: Number(e.target.value) / 100 });
    el('mute').onclick = () => {
        if (state.volume) restoreVolume = state.volume;
        save({ volume: state.volume ? 0 : restoreVolume });
    };
    el('level').onclick = () => save({ volume: [.25, .5, .75, 1].find(v => v > state.volume) || .25 });
    el('add').onclick = async () => {
        el('add').disabled = true;
        showError('');
        try {
            const track = await api.selectCustomAmbientFile();
            if (!track) return;
            if (!tracks.some(t => t.id === track.id)) {
                tracks.push(track);
                appendTrack(track);
            }
            save({ track: track.id, enabled: true });
            window.filterAmbientSettings(query);
        } catch {
            showError('Could not add this audio file. Check that it is available on this device.');
        } finally {
            el('add').disabled = false;
        }
    };

    tracks.forEach(appendTrack);
    update();
    api.getAmbientTracks().then(local => {
        for (const track of local) {
            if (tracks.some(t => t.id === track.id)) continue;
            tracks.push(track);
            appendTrack(track);
        }
        update();
        window.filterAmbientSettings(query);
    }).catch(() => showError('Could not load local audio files.'));
    api.invoke('get-ambient-ducking-state').then(value => { ducked = value === true; update(); });
    api.on('ambient-ducking-state', (_, value) => { ducked = value === true; update(); });
})();
