// ── Ocal Browser Hi-Res Studio Music Player & Smart Library ───────────────────
let allTracks = [];
let filteredTracks = [];
let currentTrackIndex = -1;
let activeFilter = 'all';
let isShuffle = false;
let repeatMode = 0; // 0: off, 1: repeat all, 2: repeat one
let isSeeking = false;
let visualizerMode = 'bars'; // 'bars' | 'mirror' | 'wave'
let favorites = new Set();

// Audio & Web Audio DSP State
let activeAudio = null;
let audioCtx = null;
let audioSourceNode = null;
let preampNode = null;
let bassNode = null;
let punchNode = null;
let highsNode = null;
let airNode = null;
let eqNodes = [];
let pannerNode = null;
let compressorNode = null;
let analyserNode = null;
let canvasAnimFrame = null;
let spatial8dTimer = null;
let spatial8dAngle = 0;
let surroundMode = 'cinema';

// DOM Elements
const musicScanStatus = document.getElementById('music-scan-status');
const musicStatCount = document.getElementById('music-stat-count');
const playlistCountBadge = document.getElementById('playlist-count-badge');
const playlistTracksContainer = document.getElementById('playlist-tracks-container');
const playlistSearchInput = document.getElementById('playlist-search-input');
const searchClearBtn = document.getElementById('search-clear-btn');

const nowPlayingTitle = document.getElementById('now-playing-title');
const nowPlayingSub = document.getElementById('now-playing-sub');
const trackFormatTag = document.getElementById('track-format-tag');
const vinylArt = document.getElementById('vinyl-art');
const spectrumCanvas = document.getElementById('studio-spectrum-canvas');

const playerTimeCur = document.getElementById('player-time-cur');
const playerTimeDur = document.getElementById('player-time-dur');
const playerSeekBar = document.getElementById('player-seek-bar');
const playerPlayBtn = document.getElementById('player-play-btn');
const playerPrevBtn = document.getElementById('player-prev-btn');
const playerNextBtn = document.getElementById('player-next-btn');
const playerShuffleBtn = document.getElementById('player-shuffle-btn');
const playerRepeatBtn = document.getElementById('player-repeat-btn');
const playerMuteBtn = document.getElementById('player-mute-btn');
const playerVolBar = document.getElementById('player-vol-bar');
const playerVolPct = document.getElementById('player-vol-pct');

const localAudioFileInput = document.getElementById('local-audio-file-input');
const btnImportAudio = document.getElementById('btn-import-audio');
const libraryDropZone = document.getElementById('library-drop-zone');

// ── Initialization ─────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
    // 1. Load favorites from storage
    try {
        const storedFavs = JSON.parse(localStorage.getItem('ocal-music-favs') || '[]');
        favorites = new Set(storedFavs);
    } catch (e) {
        favorites = new Set();
    }

    // 2. Sync theme & accent
    function applyMusicTheme(settings) {
        if (!settings) return;
        const theme = settings.themeMode || document.body.dataset.theme;
        document.body.dataset.theme = document.documentElement.dataset.theme = theme;
        document.documentElement.style.colorScheme = theme;
        document.documentElement.style.background = 'var(--music-bg)';
        const accent = settings.accentColor || localStorage.getItem('ocal-settings-accent');
        window.OcalColorHarmonizer?.applyHarmonizedTheme(accent, theme, document, false, false,
            localStorage.getItem('ocal-settings-gradient-style'));
    }
    window.electronAPI?.getSettings?.().then(applyMusicTheme).catch(() => {});
    window.electronAPI?.on?.('settings-changed', (event, settings = event) => applyMusicTheme(settings));

    initModeSwitcher();
    initControls();
    initAudioDspSuite();
    initDragAndDrop();
    startSpectrumVisualizer();

    // 3. Scan Device for Music
    await scanDeviceMusic();

    // 4. Handle URL track parameter (e.g. ?song=... or ?track=...)
    handleUrlParams();
});

// ── Studio Mode Switcher (Deck / EQ / 3D / Bass) ───────────────────────────
function initModeSwitcher() {
    const modeBtns = document.querySelectorAll('.mode-tab-btn');
    const viewSections = {
        deck: document.getElementById('view-deck'),
        eq: document.getElementById('view-eq'),
        spatial: document.getElementById('view-spatial'),
        bass: document.getElementById('view-bass')
    };

    modeBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const targetView = btn.getAttribute('data-view');
            modeBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            Object.keys(viewSections).forEach(v => {
                if (viewSections[v]) {
                    viewSections[v].style.display = (v === targetView) ? 'flex' : 'none';
                }
            });
        });
    });

    // Visualizer Mode Selector
    const visBarsBtn = document.getElementById('vis-bars-btn');
    const visMirrorBtn = document.getElementById('vis-mirror-btn');
    const visWaveBtn = document.getElementById('vis-wave-btn');

    function setVisualizerMode(mode) {
        visualizerMode = mode;
        if (visBarsBtn) visBarsBtn.classList.toggle('active', mode === 'bars');
        if (visMirrorBtn) visMirrorBtn.classList.toggle('active', mode === 'mirror');
        if (visWaveBtn) visWaveBtn.classList.toggle('active', mode === 'wave');
    }

    if (visBarsBtn) visBarsBtn.onclick = () => setVisualizerMode('bars');
    if (visMirrorBtn) visMirrorBtn.onclick = () => setVisualizerMode('mirror');
    if (visWaveBtn) visWaveBtn.onclick = () => setVisualizerMode('wave');
}

// ── Device Scanner & Audio Import ──────────────────────────────────────────
async function scanDeviceMusic() {
    if (musicScanStatus) musicScanStatus.innerText = 'Analyzing storage for audio...';

    try {
        if (window.electronAPI && window.electronAPI.invoke) {
            allTracks = await window.electronAPI.invoke('scan-system-audio') || [];
        }
    } catch (e) {
        console.error('Scan error:', e);
        allTracks = [];
    }

    updateTrackCounts();
    applyFilter();
}

function updateTrackCounts() {
    if (musicStatCount) musicStatCount.innerText = allTracks.length;
    document.querySelector('.stats-lbl').textContent = allTracks.length === 1 ? 'Track' : 'Tracks';
    if (currentTrackIndex < 0) {
        nowPlayingTitle.textContent = allTracks.length ? 'Ready to play' : 'Add your music';
        nowPlayingSub.textContent = allTracks.length ? 'Choose a track from your library.' : 'Drop files here or press play to browse.';
    }
    if (musicScanStatus) musicScanStatus.innerText = allTracks.length ? 'Your local music library' : 'Import audio to get started';
}

// ── Drag & Drop and Direct File Import ─────────────────────────────────────
function initDragAndDrop() {
    if (btnImportAudio && localAudioFileInput) {
        libraryDropZone.onclick = () => localAudioFileInput.click();
        btnImportAudio.onclick = () => localAudioFileInput.click();
        localAudioFileInput.onchange = (e) => {
            const files = Array.from(e.target.files || []);
            handleImportedFiles(files);
        };
    }

    window.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (libraryDropZone) libraryDropZone.classList.add('drag-active');
    });

    window.addEventListener('dragleave', (e) => {
        if (!e.relatedTarget && libraryDropZone) {
            libraryDropZone.classList.remove('drag-active');
        }
    });

    window.addEventListener('drop', (e) => {
        e.preventDefault();
        if (libraryDropZone) libraryDropZone.classList.remove('drag-active');
        const files = Array.from(e.dataTransfer?.files || []);
        if (files.length > 0) {
            handleImportedFiles(files);
        }
    });
}

function handleImportedFiles(files) {
    const audioFiles = files.filter(f => f.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|ogg|aac|wma)$/i.test(f.name));
    if (audioFiles.length === 0) return;

    let firstAddedIdx = -1;
    audioFiles.reverse().forEach((file, i) => {
        const filePath = file.path ? ('file:///' + file.path.replace(/\\/g, '/')) : URL.createObjectURL(file);
        const name = file.name;
        const newTrack = {
            name: name,
            title: name.replace(/\.[^/.]+$/, ''),
            artist: 'Imported audio',
            path: filePath,
            size: file.size,
            format: (name.split('.').pop() || 'AUDIO').toUpperCase(),
            category: 'all'
        };
        allTracks.unshift(newTrack);
        if (i === 0) firstAddedIdx = 0;
    });

    updateTrackCounts();
    applyFilter();

    if (firstAddedIdx >= 0) {
        playTrack(firstAddedIdx);
    }
}

// ── Smart Playlist Rendering ───────────────────────────────────────────────
function applyFilter() {
    const query = playlistSearchInput ? playlistSearchInput.value.trim().toLowerCase() : '';

    filteredTracks = allTracks.filter(track => {
        const matchQuery = !query || 
            track.title.toLowerCase().includes(query) || 
            (track.artist && track.artist.toLowerCase().includes(query)) ||
            track.name.toLowerCase().includes(query);

        if (!matchQuery) return false;
        if (activeFilter === 'all') return true;
        if (activeFilter === 'favorites') {
            return favorites.has(track.path || track.name);
        }
        if (activeFilter === 'lossless') {
            const fmt = (track.format || '').toUpperCase();
            return fmt.includes('FLAC') || fmt.includes('WAV') || fmt.includes('DSD') || fmt.includes('LOSSLESS');
        }
        return track.category === activeFilter;
    });

    const count = filteredTracks.length;
    playlistCountBadge.hidden = count === allTracks.length;
    playlistCountBadge.textContent = count + ' of ' + allTracks.length;
    renderPlaylist();
}

function renderPlaylist() {
    if (!playlistTracksContainer) return;
    playlistTracksContainer.innerHTML = '';

    if (filteredTracks.length === 0) {
        playlistTracksContainer.innerHTML = `
            <div class="loading-state">
                <i class="fas fa-music"></i>
                <span>${allTracks.length ? 'No matching tracks' : 'Your library is empty'}</span>
            </div>
        `;
        return;
    }

    filteredTracks.forEach((track) => {
        const isCurrent = (currentTrackIndex >= 0 && allTracks[currentTrackIndex] === track);
        const isPlaying = isCurrent && activeAudio && !activeAudio.paused;
        const trackKey = track.path || track.name;
        const isFav = favorites.has(trackKey);

        const el = document.createElement('div');
        el.className = `track-card-row ${isCurrent ? 'playing' : ''}`;
        
        el.innerHTML = `
            <div class="track-row-left">
                <div class="track-play-indicator">
                    ${isPlaying ? `
                        <div class="playing-equalizer-bars">
                            <span class="eq-bar"></span>
                            <span class="eq-bar"></span>
                            <span class="eq-bar"></span>
                        </div>
                    ` : `<i class="fas fa-play"></i>`}
                </div>
                <div class="track-info-cluster">
                    <span class="track-item-title" title="${escapeHtml(track.title)}">${escapeHtml(track.title)}</span>
                    <span class="track-item-sub">${escapeHtml(track.artist || 'Local audio')}</span>
                </div>
            </div>
            <div class="track-row-right">
                <span class="track-format-tag">${escapeHtml(track.format || 'AUDIO')}</span>
                <button class="track-fav-btn ${isFav ? 'active' : ''}" title="Favorite Track">
                    <i class="fas fa-heart"></i>
                </button>
            </div>
        `;

        // Favorite Button Toggle
        const favBtn = el.querySelector('.track-fav-btn');
        if (favBtn) {
            favBtn.setAttribute('aria-pressed', String(isFav));
            favBtn.onclick = (e) => {
                e.stopPropagation();
                if (favorites.has(trackKey)) {
                    favorites.delete(trackKey);
                    favBtn.classList.remove('active');
                } else {
                    favorites.add(trackKey);
                    favBtn.classList.add('active');
                }
                favBtn.setAttribute('aria-pressed', String(favorites.has(trackKey)));
                localStorage.setItem('ocal-music-favs', JSON.stringify(Array.from(favorites)));
                if (activeFilter === 'favorites') applyFilter();
            };
        }

        el.onclick = () => {
            const realIdx = allTracks.indexOf(track);
            if (realIdx >= 0) {
                if (currentTrackIndex === realIdx && activeAudio) {
                    togglePlay();
                } else {
                    playTrack(realIdx);
                }
            }
        };

        const indicator = el.querySelector('.track-play-indicator');
        indicator.tabIndex = 0;
        indicator.setAttribute('role', 'button');
        indicator.setAttribute('aria-label', (isPlaying ? 'Pause ' : 'Play ') + track.title);
        indicator.onkeydown = event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                el.click();
            }
        };
        playlistTracksContainer.appendChild(el);
    });
}

// ── Web Audio DSP & Spectrum Visualizer Engine ─────────────────────────────
function ensureAudioContext() {
    if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
            audioCtx = new AudioContextClass();
        }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

function initAudioDspSuite() {
    // 10-Band EQ Presets
    const eqPresets = {
        flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        bass: [6, 5, 3, 1, 0, 0, 0, 0, 0, 0],
        vocal: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1],
        rock: [5, 3, 1, 0, -1, 0, 2, 3, 4, 4],
        pop: [-1, 1, 3, 4, 4, 3, 1, -1, 2, 3],
        electronic: [5, 4, 1, 0, -2, 2, 1, 2, 4, 5]
    };

    document.querySelectorAll('.preset-pill').forEach(pill => {
        pill.onclick = () => {
            document.querySelectorAll('.preset-pill').forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            const presetName = pill.getAttribute('data-preset');
            const values = eqPresets[presetName] || eqPresets.flat;

            document.querySelectorAll('.v-eq-slider').forEach((slider, idx) => {
                const val = values[idx] || 0;
                slider.value = val;
                const valLbl = slider.closest('.v-fader-col')?.querySelector('.fader-val');
                if (valLbl) valLbl.innerText = (val > 0 ? '+' : '') + val + 'dB';
                if (eqNodes[idx]) eqNodes[idx].gain.value = val;
            });
        };
    });

    // Reset EQ
    const btnResetEq = document.getElementById('btn-reset-eq');
    if (btnResetEq) {
        btnResetEq.onclick = () => {
            document.querySelector('.preset-pill[data-preset="flat"]')?.click();
        };
    }

    // Vertical EQ Sliders
    document.querySelectorAll('.v-eq-slider').forEach((slider, idx) => {
        slider.oninput = () => {
            document.querySelector('.preset-pill.active')?.classList.remove('active');
            const val = parseFloat(slider.value);
            const valLbl = slider.closest('.v-fader-col')?.querySelector('.fader-val');
            if (valLbl) valLbl.innerText = (val > 0 ? '+' : '') + val + 'dB';
            if (eqNodes[idx]) eqNodes[idx].gain.value = val;
        };
    });

    // 3D Spatial Chips
    document.querySelectorAll('.spatial-chip').forEach(chip => {
        chip.onclick = () => {
            document.querySelectorAll('.spatial-chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            surroundMode = chip.getAttribute('data-mode') || 'cinema';

            if (surroundMode === 'spatial8d') {
                startSpatial8d();
            } else {
                stopSpatial8d();
            }
        };
    });

    // Spatial Depth Slider
    const spatialDepthSlider = document.getElementById('app-spatial-depth-slider');
    const spatialDepthVal = document.getElementById('app-spatial-depth-val');
    if (spatialDepthSlider) {
        spatialDepthSlider.oninput = () => {
            const pct = Math.round(parseFloat(spatialDepthSlider.value) * 100);
            if (spatialDepthVal) spatialDepthVal.innerText = `${pct}%`;
            if (pannerNode && surroundMode !== 'spatial8d') {
                pannerNode.pan.value = (parseFloat(spatialDepthSlider.value) - 0.5) * 0.4;
            }
        };
    }

    // Bass & Highs Sliders
    const bassSlider = document.getElementById('app-bass-slider');
    const highsSlider = document.getElementById('app-highs-slider');

    if (bassSlider) {
        bassSlider.oninput = () => {
            const val = parseFloat(bassSlider.value);
            const valBadge = document.getElementById('app-bass-val');
            if (valBadge) valBadge.innerText = `+${val} dB`;
            if (bassNode) bassNode.gain.value = val;
            if (punchNode) punchNode.gain.value = val * 0.6;
        };
    }

    if (highsSlider) {
        highsSlider.oninput = () => {
            const val = parseFloat(highsSlider.value);
            const valBadge = document.getElementById('app-highs-val');
            if (valBadge) valBadge.innerText = `+${val} dB`;
            if (highsNode) highsNode.gain.value = val;
            if (airNode) airNode.gain.value = val * 0.7;
        };
    }
}

function attachAudioDsp() {
    if (!activeAudio || !audioCtx) return;

    try {
        audioSourceNode = audioCtx.createMediaElementSource(activeAudio);

        // Preamp
        preampNode = audioCtx.createGain();
        preampNode.gain.value = 1.15;

        // Sub-Bass & Punch
        bassNode = audioCtx.createBiquadFilter();
        bassNode.type = 'lowshelf';
        bassNode.frequency.value = 60;
        bassNode.gain.value = parseFloat(document.getElementById('app-bass-slider')?.value || 6);

        punchNode = audioCtx.createBiquadFilter();
        punchNode.type = 'peaking';
        punchNode.frequency.value = 110;
        punchNode.Q.value = 1.2;
        punchNode.gain.value = bassNode.gain.value * 0.6;

        // Vocal Highs & Air Exciter
        highsNode = audioCtx.createBiquadFilter();
        highsNode.type = 'highshelf';
        highsNode.frequency.value = 3600;
        highsNode.gain.value = parseFloat(document.getElementById('app-highs-slider')?.value || 4);

        airNode = audioCtx.createBiquadFilter();
        airNode.type = 'peaking';
        airNode.frequency.value = 10500;
        airNode.Q.value = 1.1;
        airNode.gain.value = highsNode.gain.value * 0.7;

        // 10-Band EQ
        const freqs = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
        eqNodes = freqs.map(freq => {
            const filter = audioCtx.createBiquadFilter();
            filter.type = 'peaking';
            filter.frequency.value = freq;
            filter.Q.value = 1.4;
            const slider = document.querySelector(`.v-eq-slider[data-freq="${freq}"]`);
            filter.gain.value = slider ? parseFloat(slider.value) : 0;
            return filter;
        });

        // 3D Panner
        pannerNode = audioCtx.createStereoPanner();
        pannerNode.pan.value = 0;

        // Mastering Compressor
        compressorNode = audioCtx.createDynamicsCompressor();
        compressorNode.threshold.value = -16;
        compressorNode.knee.value = 24;
        compressorNode.ratio.value = 3.5;
        compressorNode.attack.value = 0.003;
        compressorNode.release.value = 0.22;

        // Visualizer Analyser
        analyserNode = audioCtx.createAnalyser();
        analyserNode.fftSize = 256;
        analyserNode.smoothingTimeConstant = 0.8;

        // Connect graph
        let prev = audioSourceNode;
        prev.connect(preampNode);
        prev = preampNode;

        prev.connect(bassNode);
        prev = bassNode;

        prev.connect(punchNode);
        prev = punchNode;

        prev.connect(highsNode);
        prev = highsNode;

        prev.connect(airNode);
        prev = airNode;

        eqNodes.forEach(node => {
            prev.connect(node);
            prev = node;
        });

        prev.connect(pannerNode);
        pannerNode.connect(compressorNode);
        compressorNode.connect(analyserNode);
        analyserNode.connect(audioCtx.destination);

        startSpectrumVisualizer();
    } catch (e) {
        console.warn('Audio DSP graph attach error:', e);
    }
}

// ── Real-Time Spectrum Canvas Visualizer (Studio Grade) ──────────────────
function startSpectrumVisualizer() {
    stopSpectrumVisualizer();
    if (!spectrumCanvas) return;
    const ctx = spectrumCanvas.getContext('2d');

    let samples = new Uint8Array(0);
    const render = () => {
        const rect = spectrumCanvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.round(rect.width * dpr);
        const height = Math.round(rect.height * dpr);
        if (!width || !height) {
            canvasAnimFrame = requestAnimationFrame(render);
            return;
        }
        if (spectrumCanvas.width !== width || spectrumCanvas.height !== height) {
            spectrumCanvas.width = width;
            spectrumCanvas.height = height;
        }
        ctx.clearRect(0, 0, width, height);
        const live = activeAudio && !activeAudio.paused && analyserNode;
        const wave = visualizerMode === 'wave';
        if (live) {
            const size = wave ? analyserNode.fftSize : analyserNode.frequencyBinCount;
            if (samples.length !== size) samples = new Uint8Array(size);
            if (wave) analyserNode.getByteTimeDomainData(samples);
            else analyserNode.getByteFrequencyData(samples);
        }

        // Keep a quiet, stationary pattern while paused.
        if (wave) {
            ctx.lineWidth = 2 * dpr;
            ctx.strokeStyle = live ? '#fffd' : '#fff7';
            ctx.beginPath();
            const count = live ? samples.length : 180;
            for (let i = 0; i < count; i++) {
                const t = i / (count - 1);
                const value = live ? (samples[i] - 128) / 128 : Math.sin(t * Math.PI * 6) * 0.2;
                ctx.lineTo(t * width, height * (0.5 + value * 0.45));
            }
            ctx.stroke();
        } else {
            const count = Math.max(2, Math.floor(rect.width / 8));
            const step = width / count;
            const barWidth = step * 0.52;
            ctx.fillStyle = live ? '#fffd' : '#fff7';
            ctx.beginPath();
            for (let i = 0; i < count; i++) {
                const t = i / count;
                const level = live
                    ? samples[Math.floor(t ** 1.5 * samples.length)] / 255
                    : 0.12 + 0.08 * Math.cos(t * 31) + 0.06 * Math.sin(t * 71);
                const h = barWidth + Math.max(0, level) * (height - barWidth);
                const y = visualizerMode === 'mirror' ? (height - h) / 2 : height - h;
                ctx.roundRect(i * step + (step - barWidth) / 2, y, barWidth, h, barWidth / 2);
            }
            ctx.fill();
        }
        canvasAnimFrame = requestAnimationFrame(render);
    };

    canvasAnimFrame = requestAnimationFrame(render);
}

function stopSpectrumVisualizer() {
    if (canvasAnimFrame) {
        cancelAnimationFrame(canvasAnimFrame);
        canvasAnimFrame = null;
    }
    if (spectrumCanvas) {
        const ctx = spectrumCanvas.getContext('2d');
        ctx.clearRect(0, 0, spectrumCanvas.width, spectrumCanvas.height);
    }
}

function startSpatial8d() {
    if (surroundMode !== 'spatial8d') return;
    stopSpatial8d();
    spatial8dTimer = setInterval(() => {
        if (pannerNode && audioCtx) {
            spatial8dAngle += 0.04;
            pannerNode.pan.value = Math.sin(spatial8dAngle) * 0.75;
        }
    }, 40);
}

function stopSpatial8d() {
    if (spatial8dTimer) {
        clearInterval(spatial8dTimer);
        spatial8dTimer = null;
    }
    if (pannerNode) pannerNode.pan.value = 0;
}

// ── Track Playback ─────────────────────────────────────────────────────────
function playTrack(index) {
    if (index < 0 || index >= allTracks.length) return;
    currentTrackIndex = index;
    const track = allTracks[index];

    ensureAudioContext();

    nowPlayingTitle.textContent = nowPlayingTitle.title = track.title;
    if (nowPlayingSub) nowPlayingSub.innerText = track.artist || 'Local audio';
    if (trackFormatTag) trackFormatTag.innerText = track.format || 'MASTER';

    if (activeAudio) {
        stopSpatial8d();
        activeAudio.pause();
        activeAudio.src = '';
    }

    const fileUrl = track.path.startsWith('file:') || track.path.startsWith('blob:') ? track.path : ('file:///' + track.path.replace(/\\/g, '/'));
    const audio = new Audio();
    activeAudio = audio;
    audio.crossOrigin = 'anonymous';
    audio.volume = Number(playerVolBar.value);
    audio.src = fileUrl;
    playerSeekBar.value = 0;
    playerSeekBar.style.setProperty('--seek-pct', '0%');
    playerTimeCur.textContent = playerTimeDur.textContent = '0:00';
    document.getElementById('deck-status-tag').textContent = 'Loading';

    attachAudioDsp();

    activeAudio.addEventListener('loadedmetadata', () => {
        if (audio !== activeAudio) return;
        if (playerTimeDur) playerTimeDur.innerText = formatTime(activeAudio.duration || 0);
    });

    activeAudio.addEventListener('timeupdate', () => {
        if (audio !== activeAudio) return;
        if (!isSeeking && activeAudio && activeAudio.duration) {
            const progress = (activeAudio.currentTime / activeAudio.duration) * 100;
            if (playerSeekBar) {
                playerSeekBar.value = progress;
                playerSeekBar.style.setProperty('--seek-pct', progress + '%');
            }
            if (playerTimeCur) playerTimeCur.innerText = formatTime(activeAudio.currentTime);
            if (playerTimeDur) playerTimeDur.innerText = formatTime(activeAudio.duration);
        }
    });

    activeAudio.addEventListener('ended', () => {
        if (audio !== activeAudio) return;
        if (repeatMode === 2) { // Repeat one
            activeAudio.currentTime = 0;
            activeAudio.play();
        } else if (repeatMode === 1) { // Repeat all
            playNext();
        } else {
            if (currentTrackIndex < allTracks.length - 1) {
                playNext();
            } else {
                updatePlayerUi(false);
            }
        }
    });

    activeAudio.addEventListener('play', () => {
        if (audio !== activeAudio) return;
        updatePlayerUi(true);
        startSpatial8d();
    });

    activeAudio.addEventListener('pause', () => {
        if (audio !== activeAudio) return;
        updatePlayerUi(false);
        stopSpatial8d();
    });

    audio.play().catch(e => {
        if (audio !== activeAudio) return;
        console.warn('Playback error:', e);
        updatePlayerUi(false);
        document.getElementById('deck-status-tag').textContent = 'Playback failed';
    });

    renderPlaylist();
}

function togglePlay() {
    if (!allTracks.length) {
        localAudioFileInput.click();
        return;
    }
    ensureAudioContext();
    if (currentTrackIndex === -1 && allTracks.length > 0) {
        playTrack(0);
        return;
    }

    if (activeAudio) {
        if (activeAudio.paused) {
            activeAudio.play();
        } else {
            activeAudio.pause();
        }
    }
}

function playNext() {
    if (allTracks.length === 0) return;
    if (isShuffle) {
        const nextIdx = Math.floor(Math.random() * allTracks.length);
        playTrack(nextIdx);
    } else {
        const nextIdx = (currentTrackIndex + 1) % allTracks.length;
        playTrack(nextIdx);
    }
}

function playPrev() {
    if (allTracks.length === 0) return;
    if (activeAudio && activeAudio.currentTime > 3) {
        activeAudio.currentTime = 0;
        return;
    }
    const prevIdx = (currentTrackIndex - 1 + allTracks.length) % allTracks.length;
    playTrack(prevIdx);
}

function updatePlayerUi(isPlaying) {
    document.getElementById('deck-status-tag').textContent = isPlaying ? 'Playing' : 'Paused';
    document.getElementById('dsp-rate-badge').textContent = audioCtx ? (audioCtx.sampleRate / 1000) + ' kHz' : 'Local audio';
    if (playerPlayBtn) {
        playerPlayBtn.innerHTML = `<i class="fas fa-${isPlaying ? 'pause' : 'play'}"></i>`;
    }
    if (vinylArt) {
        vinylArt.style.animationPlayState = isPlaying ? 'running' : 'paused';
    }
    renderPlaylist();
}

// ── Controls Initialization ────────────────────────────────────────────────
function initControls() {
    if (playerPlayBtn) playerPlayBtn.onclick = togglePlay;
    if (playerNextBtn) playerNextBtn.onclick = playNext;
    if (playerPrevBtn) playerPrevBtn.onclick = playPrev;

    if (playerShuffleBtn) {
        playerShuffleBtn.onclick = () => {
            isShuffle = !isShuffle;
            playerShuffleBtn.classList.toggle('active', isShuffle);
        };
    }

    if (playerRepeatBtn) {
        playerRepeatBtn.onclick = () => {
            repeatMode = (repeatMode + 1) % 3;
            playerRepeatBtn.classList.toggle('active', repeatMode > 0);
            playerRepeatBtn.classList.toggle('mode-one', repeatMode === 2);
            playerRepeatBtn.title = repeatMode === 2 ? 'Repeat Current Track' : (repeatMode === 1 ? 'Repeat All Tracks' : 'Repeat Off');
        };
    }

    // Seek bar
    if (playerSeekBar) {
        playerSeekBar.oninput = () => {
            isSeeking = true;
            playerSeekBar.style.setProperty('--seek-pct', playerSeekBar.value + '%');
            if (activeAudio && activeAudio.duration) {
                const time = (playerSeekBar.value / 100) * activeAudio.duration;
                if (playerTimeCur) playerTimeCur.innerText = formatTime(time);
            }
        };
        playerSeekBar.onchange = () => {
            if (activeAudio && activeAudio.duration) {
                activeAudio.currentTime = (playerSeekBar.value / 100) * activeAudio.duration;
            }
            playerSeekBar.style.setProperty('--seek-pct', playerSeekBar.value + '%');
            isSeeking = false;
        };
    }

    // Volume & Mute
    if (playerVolBar) {
        playerVolBar.style.setProperty('--vol-pct', (parseFloat(playerVolBar.value || 1) * 100) + '%');
        playerVolBar.oninput = () => {
            const val = parseFloat(playerVolBar.value);
            playerVolBar.style.setProperty('--vol-pct', (val * 100) + '%');
            if (playerVolPct) playerVolPct.innerText = `${Math.round(val * 100)}%`;
            if (activeAudio) activeAudio.volume = val;
            updateVolIcon(val);
        };
    }

    if (playerMuteBtn) {
        playerMuteBtn.onclick = () => {
            if (!activeAudio) return;
            if (activeAudio.volume > 0) {
                activeAudio.dataset.prevVol = activeAudio.volume;
                activeAudio.volume = 0;
                if (playerVolBar) {
                    playerVolBar.value = 0;
                    playerVolBar.style.setProperty('--vol-pct', '0%');
                }
                if (playerVolPct) playerVolPct.innerText = '0%';
                updateVolIcon(0);
            } else {
                const prev = parseFloat(activeAudio.dataset.prevVol || 1);
                activeAudio.volume = prev;
                if (playerVolBar) {
                    playerVolBar.value = prev;
                    playerVolBar.style.setProperty('--vol-pct', (prev * 100) + '%');
                }
                if (playerVolPct) playerVolPct.innerText = `${Math.round(prev * 100)}%`;
                updateVolIcon(prev);
            }
        };
    }

    function updateVolIcon(vol) {
        if (!playerMuteBtn) return;
        if (vol === 0) {
            playerMuteBtn.innerHTML = '<i class="fas fa-volume-xmark"></i>';
        } else if (vol < 0.5) {
            playerMuteBtn.innerHTML = '<i class="fas fa-volume-low"></i>';
        } else {
            playerMuteBtn.innerHTML = '<i class="fas fa-volume-high"></i>';
        }
    }

    // Smart Filter Chips
    document.querySelectorAll('.filter-chip').forEach(chip => {
        chip.onclick = () => {
            document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            activeFilter = chip.getAttribute('data-filter') || 'all';
            applyFilter();
        };
    });

    // Search Input
    if (playlistSearchInput) {
        playlistSearchInput.oninput = () => {
            const hasText = playlistSearchInput.value.trim().length > 0;
            if (searchClearBtn) searchClearBtn.style.display = hasText ? 'flex' : 'none';
            applyFilter();
        };
    }

    if (searchClearBtn) {
        searchClearBtn.onclick = () => {
            if (playlistSearchInput) playlistSearchInput.value = '';
            searchClearBtn.style.display = 'none';
            applyFilter();
        };
    }

    // Global Studio Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT' || (e.target.tagName === 'BUTTON' && e.code === 'Space')) return;
        if (e.code === 'Space') {
            e.preventDefault();
            togglePlay();
        } else if (e.code === 'KeyN') {
            playNext();
        } else if (e.code === 'KeyP') {
            playPrev();
        } else if (e.code === 'KeyM') {
            playerMuteBtn?.click();
        } else if (e.code === 'ArrowRight') {
            if (activeAudio) activeAudio.currentTime = Math.min(activeAudio.duration, activeAudio.currentTime + 5);
        } else if (e.code === 'ArrowLeft') {
            if (activeAudio) activeAudio.currentTime = Math.max(0, activeAudio.currentTime - 5);
        }
    });
}

// ── Helpers ────────────────────────────────────────────────────────────────
function formatTime(seconds) {
    if (isNaN(seconds) || seconds < 0) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;')
                      .replace(/</g, '&lt;')
                      .replace(/>/g, '&gt;')
                      .replace(/"/g, '&quot;')
                      .replace(/'/g, '&#039;');
}

function handleUrlParams() {
    try {
        const params = new URLSearchParams(window.location.search);
        const file = params.get('file') || params.get('path') || params.get('song') || params.get('track');
        if (!file) return;

        const decodedPath = file;
        const normalizedTarget = decodedPath.replace(/\\/g, '/').toLowerCase();

        // Check if track is already in allTracks
        const existingIdx = allTracks.findIndex(t => {
            const p = (t.path || '').replace(/\\/g, '/').toLowerCase();
            return p === normalizedTarget || p.endsWith(normalizedTarget);
        });

        if (existingIdx >= 0) {
            playTrack(existingIdx);
            return;
        }

        // Add as a new track at the top of library
        const filename = decodedPath.replace(/\\/g, '/').split('/').pop() || 'Loaded Audio';
        const title = filename.replace(/\.[^/.]+$/, '');
        const ext = (filename.split('.').pop() || 'AUDIO').toUpperCase();

        const newTrack = {
            name: filename,
            title: title,
            artist: 'Local audio',
            path: decodedPath,
            size: 0,
            format: ext,
            category: 'all'
        };

        allTracks.unshift(newTrack);
        updateTrackCounts();
        applyFilter();
        playTrack(0);
    } catch (err) {
        console.warn('Error handling URL params in music player:', err);
    }
}

