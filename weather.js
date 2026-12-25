let currentUnit = localStorage.getItem('ocal-weather-unit') || 'C';
let currentCityName = localStorage.getItem('ocal-weather-loc') || localStorage.getItem('ocal-settings-weather-location') || 'Ahmedabad';
let lastWeather = null;
let viewMode = 'hourly';
const $ = id => document.getElementById(id);

const btnUnit = document.getElementById('btn-unit');
btnUnit.textContent = `°${currentUnit}`;

function fmtT(c, withUnit = false) {
    if (c === undefined || c === null || isNaN(c)) return '--°';
    const v = currentUnit === 'F' ? Math.round(c * 9 / 5 + 32) : Math.round(c);
    return withUnit ? `${v}°${currentUnit}` : `${v}°`;
}

function fmtSpd(kmh) {
    if (kmh === undefined || kmh === null || isNaN(kmh)) return '--';
    return currentUnit === 'F' ? `${Math.round(kmh * 0.621371)} mph` : `${Math.round(kmh)} km/h`;
}

function weatherSvg(kind, size = 24) {
    const s = `width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" style="display:block;"`;
    switch (kind) {
        case 'sun':
            return `<svg ${s}>
                <circle cx="16" cy="16" r="6.5" fill="#FBBF24"/>
                <circle cx="16" cy="16" r="9.5" fill="#F59E0B" opacity="0.22"/>
                <g stroke="#F59E0B" stroke-width="2" stroke-linecap="round">
                    <line x1="16" y1="3" x2="16" y2="5.5"/><line x1="16" y1="26.5" x2="16" y2="29"/>
                    <line x1="3" y1="16" x2="5.5" y2="16"/><line x1="26.5" y1="16" x2="29" y2="16"/>
                    <line x1="6.8" y1="6.8" x2="8.6" y2="8.6"/><line x1="23.4" y1="23.4" x2="25.2" y2="25.2"/>
                    <line x1="25.2" y1="6.8" x2="23.4" y2="8.6"/><line x1="8.6" y1="23.4" x2="6.8" y2="25.2"/>
                </g>
            </svg>`;
        case 'moon':
            return `<svg ${s}>
                <path d="M21.8 19.6A8.5 8.5 0 0 1 12.4 10.2a8.5 8.5 0 1 0 9.4 9.4Z" fill="#FBBF24"/>
                <circle cx="22.5" cy="9.5" r="1.4" fill="#FDE047"/>
                <circle cx="25.5" cy="13.5" r="0.9" fill="#FDE047" opacity="0.75"/>
            </svg>`;
        case 'partly-day':
            return `<svg ${s}>
                <circle cx="12" cy="12" r="5" fill="#FBBF24"/>
                <g stroke="#F59E0B" stroke-width="1.7" stroke-linecap="round">
                    <line x1="12" y1="3.5" x2="12" y2="5"/><line x1="3.5" y1="12" x2="5" y2="12"/>
                    <line x1="6" y1="6" x2="7.2" y2="7.2"/><line x1="18" y1="6" x2="16.8" y2="7.2"/>
                </g>
                <path d="M11.5 24h11a4.5 4.5 0 0 0 .6-8.95A6 6 0 0 0 11.4 13.5a4.5 4.5 0 0 0 .1 10.5Z" fill="#CBD5E1"/>
                <path d="M11.5 24h11a4.5 4.5 0 0 0 .6-8.95A6 6 0 0 0 11.4 13.5a4.5 4.5 0 0 0 .1 10.5Z" fill="#F8FAFC" opacity="0.7"/>
            </svg>`;
        case 'partly-night':
            return `<svg ${s}>
                <path d="M15.2 12.8A5.2 5.2 0 0 1 9.5 7.1a5.2 5.2 0 1 0 5.7 5.7Z" fill="#FBBF24"/>
                <path d="M11.5 24h11a4.5 4.5 0 0 0 .6-8.95A6 6 0 0 0 11.4 13.5a4.5 4.5 0 0 0 .1 10.5Z" fill="#CBD5E1"/>
            </svg>`;
        case 'cloud':
            return `<svg ${s}>
                <path d="M9.5 23.5h13.5a4.8 4.8 0 0 0 .6-9.55A6.5 6.5 0 0 0 10.8 12.2a4.8 4.8 0 0 0-1.3 11.3Z" fill="#94A3B8"/>
                <path d="M9.5 23.5h13.5a4.8 4.8 0 0 0 .6-9.55A6.5 6.5 0 0 0 10.8 12.2a4.8 4.8 0 0 0-1.3 11.3Z" fill="#E2E8F0" opacity="0.55"/>
            </svg>`;
        case 'fog':
            return `<svg ${s}>
                <path d="M9.5 18.5h13a4 4 0 0 0 .5-7.95A5.5 5.5 0 0 0 12 9.2a4 4 0 0 0-2.5 9.3Z" fill="#94A3B8" opacity="0.85"/>
                <g stroke="#94A3B8" stroke-width="2" stroke-linecap="round">
                    <line x1="7" y1="22" x2="25" y2="22"/><line x1="9" y1="25.5" x2="23" y2="25.5"/>
                </g>
            </svg>`;
        case 'rain':
            return `<svg ${s}>
                <path d="M9.5 19.5h13a4.3 4.3 0 0 0 .5-8.55A6 6 0 0 0 11.2 9.4a4.4 4.4 0 0 0-1.7 10.1Z" fill="#94A3B8"/>
                <g stroke="#38BDF8" stroke-width="2.1" stroke-linecap="round">
                    <line x1="11.5" y1="22.5" x2="10" y2="26.5"/>
                    <line x1="16.5" y1="22.5" x2="15" y2="26.5"/>
                    <line x1="21.5" y1="22.5" x2="20" y2="26.5"/>
                </g>
            </svg>`;
        case 'snow':
            return `<svg ${s}>
                <path d="M9.5 19.5h13a4.3 4.3 0 0 0 .5-8.55A6 6 0 0 0 11.2 9.4a4.4 4.4 0 0 0-1.7 10.1Z" fill="#CBD5E1"/>
                <g fill="#7DD3FC">
                    <circle cx="11.5" cy="24" r="1.6"/><circle cx="16.5" cy="25.5" r="1.6"/><circle cx="21.5" cy="24" r="1.6"/>
                </g>
            </svg>`;
        case 'storm':
            return `<svg ${s}>
                <path d="M9.5 19.5h13a4.3 4.3 0 0 0 .5-8.55A6 6 0 0 0 11.2 9.4a4.4 4.4 0 0 0-1.7 10.1Z" fill="#64748B"/>
                <path d="M17 19l-3.5 5.5h3l-1.5 4.5 4.5-6h-3l1.5-4Z" fill="#FBBF24"/>
            </svg>`;
        default:
            return weatherSvg('sun', size);
    }
}

function wmo(code, isDay = 1) {
    const c = parseInt(code, 10);
    switch (c) {
        case 0: return { short: 'Clear', text: 'Clear', icon: isDay ? 'sun' : 'moon' };
        case 1: return { short: 'Mainly Clear', text: 'Mainly Clear', icon: isDay ? 'partly-day' : 'partly-night' };
        case 2: return { short: 'Partly Cloudy', text: 'Partly Cloudy', icon: isDay ? 'partly-day' : 'partly-night' };
        case 3: return { short: 'Cloudy', text: 'Overcast', icon: 'cloud' };
        case 45: case 48: return { short: 'Fog', text: 'Misty', icon: 'fog' };
        case 51: case 53: case 55: return { short: 'Drizzle', text: 'Light Drizzle', icon: 'rain' };
        case 61: case 63: case 65: return { short: 'Rain', text: 'Rainy', icon: 'rain' };
        case 71: case 73: case 75: case 77: return { short: 'Snow', text: 'Snowy', icon: 'snow' };
        case 80: case 81: case 82: return { short: 'Showers', text: 'Rain Showers', icon: 'rain' };
        case 95: case 96: case 99: return { short: 'Storm', text: 'Thunderstorm', icon: 'storm' };
        case 56: case 57: case 66: case 67: return { short: 'Freezing rain', text: 'Freezing rain', icon: 'rain' };
        case 85: case 86: return { short: 'Snow', text: 'Snow showers', icon: 'snow' };
        default: return { short: 'Unavailable', text: 'Unavailable', icon: null };
    }
}

function renderForecast() {
    if (!lastWeather) return;
    const daily = viewMode === 'daily';
    const slots = lastWeather[viewMode].slice(0, daily ? 7 : 8);
    $('slots').replaceChildren();
    for (const slot of slots) {
        const item = document.createElement('div');
        item.className = 'slot';
        const label = document.createElement('span');
        label.textContent = daily ? slot.day : slot.time;
        item.append(label);
        const condition = wmo(slot.weatherCode, slot.isDay);
        const icon = document.createElement('div');
        icon.setAttribute('role', 'img');
        icon.setAttribute('aria-label', condition.text);
        icon.title = condition.text;
        if (condition.icon) icon.innerHTML = weatherSvg(condition.icon, 34);
        item.append(icon);
        const temp = document.createElement('b');
        temp.textContent = fmtT(daily ? slot.high : slot.temp);
        item.append(temp);
        if (daily) {
            const low = document.createElement('small');
            low.textContent = fmtT(slot.low);
            item.append(low);
        }
        $('slots').append(item);
    }
    $('legend').textContent = !slots.length ? 'Forecast unavailable' :
        daily ? 'Daily highs and lows' : 'Hourly temperature · Local time';
    if (daily && slots.length) {
        const note = document.createElement('span');
        note.textContent = ' · The line shows daily highs';
        $('legend').append(note);
    }
    const values = slots.map(s => daily ? s.high : s.temp);
    $('wave-line').removeAttribute('d');
    $('wave-area').removeAttribute('d');
    if (values.length < 2 || !values.every(Number.isFinite)) return;
    const min = Math.min(...values);
    const range = Math.max(2, Math.max(...values) - min);
    const step = 800 / values.length;
    const y = values.map(v => 50 - (v - min) * 38 / range);
    let path = 'M ' + step / 2 + ' ' + y[0];
    for (let i = 1; i < y.length; i++) {
        const mid = i * step;
        path += ' C ' + [mid, y[i-1], mid, y[i], mid + step/2, y[i]].join(' ');
    }
    $('wave-line').setAttribute('d', path);
    $('wave-area').setAttribute('d', path + ' L ' + (800-step/2) + ' 64 L ' + step/2 + ' 64 Z');
}

function renderAll(w) {
    lastWeather = w;
    const {current: cur, today} = w;
    const condition = wmo(cur.weatherCode, cur.isDay);
    $('location').textContent = w.cityName;
    $('side-city').textContent = w.cityName.split(',')[0];
    $('side-temp').textContent = fmtT(cur.temp, true);
    $('hero-icon').innerHTML = condition.icon ? weatherSvg(condition.icon, 78) : '';
    $('hero-title').textContent = condition.text;
    $('side-high').textContent = fmtT(today.high);
    $('side-low').textContent = fmtT(today.low);
    $('side-feels').textContent = fmtT(cur.feelsLike);
    $('wind').textContent = fmtSpd(cur.windSpeed);
    $('gust').textContent = fmtSpd(today.windGusts);
    $('direction').textContent = cur.direction == null ? '--' :
        ['N','NE','E','SE','S','SW','W','NW'][Math.round(cur.direction / 45) % 8] + ' · ' + cur.direction + '°';
    $('humidity').textContent = cur.humidity == null ? '--' : cur.humidity + '%';
    $('dew').textContent = fmtT(today.dewPoint);
    const pop = w.hourly[0]?.pop;
    $('precip').textContent = pop == null ? '--' : pop + '%';
    $('pressure').textContent = cur.pressure == null ? '--' : Math.round(cur.pressure) + ' hPa';
    $('uv').textContent = cur.uvIndex == null ? '--' : Number(cur.uvIndex).toFixed(1);
    $('visibility').textContent = cur.visibility == null ? '--' : currentUnit === 'F' ?
        (cur.visibility * .621371).toFixed(1) + ' mi' : Number(cur.visibility).toFixed(1) + ' km';
    $('sunrise').textContent = today.sunrise || '--';
    $('sunset').textContent = today.sunset || '--';
    const t = today.sunProgress;
    const visible = Number.isFinite(t) && t >= 0 && t <= 1;
    $('sun').setAttribute('visibility', visible ? 'visible' : 'hidden');
    if (visible) $('sun').setAttribute('transform', 'translate(' + (10 + 240*t) + ' ' + (70 - 228*t*(1-t)) + ')');
    renderForecast();
}

// Open-Meteo returns city-local timestamps. Keep clock calculations independent of the device timezone.
function normalize(data, cityName) {
    const {current: c, hourly: h, daily: d} = data;
    const hour = h.time.indexOf(c.time.slice(0,13) + ':00');
    if (hour < 0 || c.temperature_2m == null) throw new Error('Incomplete forecast');
    const minutes = iso => Number(iso?.slice(11,13)) * 60 + Number(iso?.slice(14,16));
    const rise = minutes(d.sunrise[0]), set = minutes(d.sunset[0]);
    return {
        cityName,
        localTime: c.time.slice(11,16),
        current: {
            temp: c.temperature_2m, feelsLike: c.apparent_temperature, humidity: c.relative_humidity_2m,
            windSpeed: c.wind_speed_10m, direction: c.wind_direction_10m, pressure: c.pressure_msl,
            visibility: h.visibility[hour] == null ? null : h.visibility[hour] / 1000,
            uvIndex: d.uv_index_max[0], cloudCover: c.cloud_cover, weatherCode: c.weather_code, isDay: c.is_day
        },
        today: {
            high: d.temperature_2m_max[0], low: d.temperature_2m_min[0], dewPoint: h.dew_point_2m[hour],
            windGusts: c.wind_gusts_10m, sunrise: d.sunrise[0]?.slice(11,16), sunset: d.sunset[0]?.slice(11,16),
            sunProgress: set > rise ? (minutes(c.time) - rise) / (set - rise) : null
        },
        hourly: h.time.slice(hour,hour+12).map((time,i) => ({
            time: i ? time.slice(11,16) : 'Now', temp: h.temperature_2m[hour+i],
            pop: h.precipitation_probability[hour+i], weatherCode: h.weather_code[hour+i],
            wind: h.wind_speed_10m[hour+i], isDay: h.is_day[hour+i]
        })),
        daily: d.time.slice(0,7).map((date,i) => ({
            day: i ? new Date(date).toLocaleDateString('en',{weekday:'short',timeZone:'UTC'}) : 'Today',
            date: new Date(date).toLocaleDateString('en',{month:'short',day:'numeric',timeZone:'UTC'}),
            high: d.temperature_2m_max[i], low: d.temperature_2m_min[i], weatherCode: d.weather_code[i],
            pop: d.precipitation_probability_max[i] == null ? '--' : d.precipitation_probability_max[i] + '%'
        }))
    };
}

function stored(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

async function request(url) {
    const res = await fetch(url, {signal: AbortSignal.timeout(12000)});
    if (!res.ok) throw new Error('Weather service unavailable');
    return res.json();
}

async function findCities(query) {
    const data = await request('https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=' + encodeURIComponent(query));
    return (data.results || []).map(r => ({
        name: [...new Set([r.name,r.admin1,r.country].filter(Boolean))].join(', '),
        lat: r.latitude, lon: r.longitude, query
    }));
}

let revision = 0;
async function fetchWeather(location) {
    const id = ++revision;
    $('status').textContent = 'Updating weather…';
    $('btn-refresh').setAttribute('aria-busy','true');
    try {
        let city = location;
        if (typeof location === 'string') {
            const saved = stored('ocal-weather-coords');
            city = saved && [saved.query,saved.name].includes(location) ? saved : (await findCities(location))[0];
        }
        if (id !== revision) return;
        if (!city) {
            $('status').textContent = 'City not found. Try a different spelling.';
            return;
        }
        const params = new URLSearchParams({
            latitude: city.lat, longitude: city.lon, timezone: 'auto',
            current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
            hourly: 'temperature_2m,dew_point_2m,precipitation_probability,weather_code,visibility,is_day,wind_speed_10m',
            daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max'
        });
        const data = await request('https://api.open-meteo.com/v1/forecast?' + params);
        if (id !== revision) return;
        const weather = normalize(data, city.name);
        renderAll(weather);
        currentCityName = city.name;
        $('status').textContent = 'Conditions at ' + weather.localTime + ' local time';
        localStorage.setItem('ocal-weather-loc', city.name);
        localStorage.setItem('ocal-weather-coords', JSON.stringify({...city, query: city.name}));
        localStorage.setItem('ocal-cached-weather', JSON.stringify(weather));
    } catch (error) {
        if (id !== revision) return;
        $('status').textContent = lastWeather ? 'Update failed · Showing saved conditions' : 'Weather unavailable · Refresh to retry';
        console.warn('Weather update failed', error);
    } finally {
        if (id === revision) $('btn-refresh').setAttribute('aria-busy','false');
    }
}

document.querySelectorAll('[data-view]').forEach(button => {
    button.onclick = () => {
        viewMode = button.dataset.view;
        document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b === button));
        renderForecast();
    };
});
btnUnit.onclick = () => {
    currentUnit = currentUnit === 'C' ? 'F' : 'C';
    localStorage.setItem('ocal-weather-unit', currentUnit);
    btnUnit.textContent = '°' + currentUnit;
    if (lastWeather) renderAll(lastWeather);
};
$('btn-refresh').onclick = () => fetchWeather(currentCityName);
$('btn-theme').onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('ocal-settings-theme', next);
    applyWeatherTheme(next);
};
$('btn-home').onclick = () => {
    if (window.electronAPI?.navigateTo) window.electronAPI.navigateTo('ocal://home');
    else window.location.href = 'home.html';
};

const input = $('city-input');
const dropdown = $('search-dropdown');
let timer, searchId = 0;
function dismiss() {
    clearTimeout(timer);
    searchId++;
    dropdown.hidden = true;
}
function selectCity(city) {
    dismiss();
    input.value = '';
    fetchWeather(city);
}
input.oninput = () => {
    dismiss();
    const q = input.value.trim();
    if (q.length < 2) return;
    const id = searchId;
    timer = setTimeout(async () => {
        try {
            const results = await findCities(q);
            if (id !== searchId) return;
            dropdown.replaceChildren();
            for (const city of results) {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = city.name;
                button.onclick = () => selectCity(city);
                dropdown.append(button);
            }
            dropdown.hidden = !results.length;
        } catch { /* Enter can retry the search. */ }
    }, 250);
};
input.form.onsubmit = e => {
    e.preventDefault();
    if (input.value.trim()) selectCity(input.value.trim());
};
input.form.onkeydown = e => {
    if (e.key === 'Escape') { dismiss(); input.focus(); }
    if (e.key === 'ArrowDown' && e.target === input && !dropdown.hidden) {
        e.preventDefault();
        dropdown.firstElementChild.focus();
    }
};
document.addEventListener('click', e => { if (!input.form.contains(e.target)) dismiss(); });
$('location').textContent = currentCityName;
const cached = stored('ocal-cached-weather');
if (cached?.current && cached.today && cached.cityName && Array.isArray(cached.hourly) && Array.isArray(cached.daily)) {
    renderAll(cached);
}
fetchWeather(currentCityName);
