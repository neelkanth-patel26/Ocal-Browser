(() => {
    'use strict';

    // ── 1. ARCADE CATALOG (100% Client-Side, Open in New Tab with Official ocal:// URLs) ──
    const games = [
        {
            id: 'pulse',
            title: 'Ocal Pulse',
            subtitle: 'Neon Dash Runner',
            category: 'arcade',
            bg: 'rgba(245, 158, 11, 0.12)',
            description: 'Time each jump to clear the obstacles as the pace picks up.',
            controls: 'Space / Up Arrow / Tap to jump',
            url: 'ocal://pulse',
            tag: 'Runner · Offline',
            scoreKey: 'ocalPulseHighScore'
        },
        {
            id: 'snake',
            title: 'Ocal Snake',
            subtitle: 'Cyber Slither Engine',
            category: 'arcade',
            bg: 'rgba(16, 185, 129, 0.12)',
            description: 'Collect fruit and keep your growing tail out of your way.',
            controls: 'Arrow keys or WASD to steer',
            url: 'ocal://snake',
            tag: 'Classic · Offline',
            scoreKey: 'ocalSnakeHighScore'
        },
        {
            id: 'grid',
            title: 'Ocal Grid',
            subtitle: 'Glass Tetris',
            category: 'puzzle',
            bg: 'rgba(59, 130, 246, 0.12)',
            description: 'Turn falling blocks and fill rows to clear the board.',
            controls: '← → Move · ↑ Rotate · ↓ Soft drop · Space Hard drop',
            url: 'ocal://tetris',
            tag: 'Tetris · Offline',
            scoreKey: 'ocalGridHighScore'
        },
        {
            id: '2048',
            title: 'Ocal 2048',
            subtitle: 'Neon Numbers Puzzle',
            category: 'puzzle',
            bg: 'rgba(249, 115, 22, 0.12)',
            description: 'Slide matching tiles together to reach 2048.',
            controls: 'Arrow keys, WASD, or Touch swipe',
            url: 'ocal://2048',
            tag: 'Puzzle · Offline',
            scoreKey: 'ocal2048HighScore'
        },
        {
            id: 'pong',
            title: 'Ocal Pong',
            subtitle: 'Retro Cyber Duel',
            category: 'retro',
            bg: 'rgba(6, 182, 212, 0.12)',
            description: 'Beat the computer in a race to seven points.',
            controls: 'Mouse, Touch, W / S, or ↑ / ↓ to steer paddle',
            url: 'ocal://pong',
            tag: '1v1 AI · Offline',
            scoreKey: 'ocalPongWins'
        },
        {
            id: 'breakout',
            title: 'Ocal Breakout',
            subtitle: 'Neon Brick Breaker',
            category: 'retro',
            bg: 'rgba(236, 72, 153, 0.12)',
            description: 'Bounce the ball off your paddle to clear every brick.',
            controls: 'Mouse, Touch, or ← → Arrow keys to steer paddle',
            url: 'ocal://breakout',
            tag: 'Arcade · Offline',
            scoreKey: 'ocalBreakoutHighScore'
        },
        {
            id: 'hexgl',
            title: 'HexGL Racer',
            subtitle: 'Futuristic 3D WebGL',
            category: 'racing',
            bg: 'rgba(139, 92, 246, 0.12)',
            description: 'Race a hovercraft through a city circuit and brake into tight turns.',
            controls: 'Arrow keys: Steer & Accelerate · A / D: Airbrakes',
            url: 'ocal://hexgl',
            tag: '3D WebGL · Offline',
            scoreKey: null
        }
    ];

    // ── 2. DOM ELEMENTS ──
    const searchInput = document.getElementById('game-search');
    const filterButtons = document.querySelectorAll('.filter-btn');
    const filterButtonsByCategory = new Map(Array.from(filterButtons, button =>
        [button.dataset.filter, button.textContent.trim()]));
    const gamesGrid = document.getElementById('games-grid');
    const emptyState = document.getElementById('empty-state');
    const clearSearchBtn = document.getElementById('clear-search-btn');
    const themeToggleBtn = document.getElementById('theme-toggle');

    document.getElementById('game-count').textContent = games.length;

    // State
    let activeFilter = 'all';

    // ── 3. HIGH SCORE HELPER ──
    function getHighScore(game) {
        if (!game || !game.scoreKey) return '—';
        try {
            const val = localStorage.getItem(game.scoreKey);
            if (!(Number(val) > 0)) return '';
            const num = parseInt(val, 10);
            return isNaN(num) ? val : num.toLocaleString();
        } catch (_) {
            return '';
        }
    }

    // ── 4. LAUNCH GAME IN NEW TAB WITH CLEAN URL ──
    function launchGame(game) {
        if (!game || !game.url) return;
        if (window.electronAPI && typeof window.electronAPI.newTab === 'function') {
            window.electronAPI.newTab(game.url);
        } else {
            window.open(game.url, '_blank');
        }
    }

    // ── 5. RENDER CATALOG GRID ──
    function render() {
        const query = (searchInput?.value || '').trim().toLowerCase();
        const filtered = games.filter(game => {
            const matchesCat = activeFilter === 'all' || game.category === activeFilter;
            const textCorpus = `${game.title} ${game.subtitle} ${game.category} ${game.description} ${game.tag} ${game.url}`.toLowerCase();
            const matchesQuery = !query || textCorpus.includes(query);
            return matchesCat && matchesQuery;
        });

        gamesGrid.replaceChildren();
        emptyState.hidden = filtered.length !== 0;

        for (const game of filtered) {
            const card = document.createElement('article');
            const featured = game.id === 'pulse' && !query && activeFilter === 'all';
            card.className = featured ? 'game-card featured' : 'game-card';
            card.dataset.gameId = game.id;
            card.style.setProperty('--art', game.bg);
            const category = filterButtonsByCategory.get(game.category);
            card.innerHTML = `
                <div class="art" aria-hidden="true">
                    <svg viewBox="0 0 ${game.id === 'pulse' ? '320 140' : '240 100'}">
                        <use href="#art-${game.id}"></use>
                    </svg>
                </div>
                <div class="info">
                    <div class="meta">
                        <span>${featured ? '<i class="fas fa-star"></i> Featured' : category}</span>
                        <span class="best" hidden></span>
                    </div>
                    <h2>${game.title}</h2>
                    <p>${game.description}</p>
                    <div class="controls"><i class="fas fa-keyboard"></i> ${game.controls}</div>
                    <a href="${game.url}" class="play" aria-label="Play ${game.title} in a new tab">
                        <i class="fas fa-play"></i> Play
                    </a>
                </div>`;

            const best = game.scoreKey && getHighScore(game);
            if (best) {
                const score = card.querySelector('.best');
                score.textContent = (game.id === 'pong' ? 'Wins ' : 'Best ') + best;
                score.hidden = false;
            }
            card.querySelector('a').onclick = event => {
                event.preventDefault();
                launchGame(game);
            };
            gamesGrid.appendChild(card);
        }
    }

    // ── 6. EVENT LISTENERS ──
    // Filter Buttons
    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            filterButtons.forEach(b => {
                b.classList.remove('active');
                b.setAttribute('aria-pressed', 'false');
            });
            btn.classList.add('active');
            btn.setAttribute('aria-pressed', 'true');
            activeFilter = btn.dataset.filter || 'all';
            render();
        });
    });

    // Search Input
    searchInput?.addEventListener('input', render);

    // Clear Search
    clearSearchBtn?.addEventListener('click', () => {
        if (searchInput) searchInput.value = '';
        activeFilter = 'all';
        filterButtons.forEach(b => {
            const isAll = b.dataset.filter === 'all';
            b.classList.toggle('active', isAll);
            b.setAttribute('aria-pressed', String(isAll));
        });
        render();
        searchInput?.focus();
    });

    // Global Keydown: Press "/" to search
    window.addEventListener('keydown', (e) => {
        if (e.key === '/' && document.activeElement !== searchInput && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
            e.preventDefault();
            searchInput?.focus();
            searchInput?.select();
        }
    });

    function applyTheme() {
        const theme = localStorage.getItem('ocal-settings-theme') || 'dark';
        const accent = localStorage.getItem('ocal-settings-accent');
        document.documentElement.dataset.theme = theme;
        document.documentElement.style.colorScheme = theme;
        window.OcalColorHarmonizer?.applyHarmonizedTheme(accent, theme, document, false, false,
            localStorage.getItem('ocal-settings-gradient-style'));
        themeToggleBtn.querySelector('i').className = theme === 'dark' ? 'fas fa-sun' : 'fas fa-moon';
    }

    themeToggleBtn.onclick = () => {
        localStorage.setItem('ocal-settings-theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
        applyTheme();
    };

    window.addEventListener('storage', e => {
        if (['ocal-settings-theme', 'ocal-settings-accent', 'ocal-settings-gradient-style'].includes(e.key)) {
            applyTheme();
        } else if (games.some(game => game.scoreKey === e.key)) {
            render();
        }
    });

    applyTheme();
    render();

    // Check if URL specified a game to launch directly (e.g., ?play=snake or #2048)
    const urlParams = new URLSearchParams(window.location.search);
    const autoPlayParam = urlParams.get('play') || window.location.hash.replace(/^#/, '');
    if (autoPlayParam) {
        const targetGame = games.find(g => g.id === autoPlayParam);
        if (targetGame) {
            launchGame(targetGame);
        }
    }
})();
