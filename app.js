(function() {
    'use strict';

    const $ = s => document.querySelector(s);
    const $$ = s => document.querySelectorAll(s);
    const BASE = 'data/';
    const GEOCODE_URL = 'https://nominatim.openstreetmap.org/search';

    let meta = null;
    const searchCache = {};
    const detailCache = {};
    const proximityCache = {};
    let currentView = 'intro';
    let allCounties = [];

    // ── Init ──
    async function init() {
        try {
            const resp = await fetch(BASE + 'meta.json');
            meta = await resp.json();
            renderIntro();
            populateStates();
        } catch (e) {
            $('#search-status').textContent = 'Error loading data.';
        }

        // Tab switching
        $$('.tab').forEach(tab => {
            tab.addEventListener('click', () => {
                $$('.tab').forEach(t => t.classList.remove('active'));
                $$('.search-panel').forEach(p => p.classList.remove('active'));
                tab.classList.add('active');
                const panel = tab.dataset.tab;
                $(`#${panel}-search`).classList.add('active');
                showIntro();
            });
        });

        // County search
        let debounce;
        $('#search-input').addEventListener('input', e => {
            clearTimeout(debounce);
            debounce = setTimeout(() => searchCounty(e.target.value.trim()), 200);
        });

        // State select
        $('#state-select').addEventListener('change', e => {
            if (e.target.value) {
                searchState(e.target.value);
            } else {
                showIntro();
            }
        });

        // Nearby search
        $('#nearby-btn').addEventListener('click', searchNearby);
        $('#addr-input').addEventListener('keydown', e => {
            if (e.key === 'Enter') searchNearby();
        });

        // Back button
        $('#back-btn').addEventListener('click', () => {
            $('#detail').classList.add('hidden');
            $('#results').classList.remove('hidden');
            currentView = 'results';
            window.scrollTo(0, 0);
        });
    }

    // ── Render intro ──
    function renderIntro() {
        if (!meta) return;
        $('#stat-events').textContent = fmt(meta.total_events);
        $('#stat-counties').textContent = fmt(meta.total_counties);
        $('#stat-years').textContent = (meta.years && meta.years.length >= 2)
            ? meta.years[0] + '–' + meta.years[meta.years.length - 1]
            : '—';

        // Trend chart
        if (meta.year_counts) {
            const years = Object.keys(meta.year_counts).sort();
            if (years.length > 1) {
                const maxVal = Math.max(...Object.values(meta.year_counts));
                const bars = years.map(y => {
                    const v = meta.year_counts[y];
                    const h = Math.round(v / maxVal * 100);
                    const label = y.endsWith('0') || y === years[0] || y === years[years.length - 1] ? y : '';
                    return `<div class="bar-col"><div class="bar" style="height:${h}%" title="${y}: ${fmt(v)} events"></div><span class="bar-label">${label}</span></div>`;
                }).join('');
                $('#trend-chart').innerHTML = bars;
            }
        }
    }

    // ── Populate states ──
    function populateStates() {
        const STATES = [
            ['AL','Alabama'],['AK','Alaska'],['AZ','Arizona'],['AR','Arkansas'],
            ['CA','California'],['CO','Colorado'],['CT','Connecticut'],['DE','Delaware'],
            ['FL','Florida'],['GA','Georgia'],['HI','Hawaii'],['ID','Idaho'],
            ['IL','Illinois'],['IN','Indiana'],['IA','Iowa'],['KS','Kansas'],
            ['KY','Kentucky'],['LA','Louisiana'],['ME','Maine'],['MD','Maryland'],
            ['MA','Massachusetts'],['MI','Michigan'],['MN','Minnesota'],['MS','Mississippi'],
            ['MO','Missouri'],['MT','Montana'],['NE','Nebraska'],['NV','Nevada'],
            ['NH','New Hampshire'],['NJ','New Jersey'],['NM','New Mexico'],['NY','New York'],
            ['NC','North Carolina'],['ND','North Dakota'],['OH','Ohio'],['OK','Oklahoma'],
            ['OR','Oregon'],['PA','Pennsylvania'],['RI','Rhode Island'],['SC','South Carolina'],
            ['SD','South Dakota'],['TN','Tennessee'],['TX','Texas'],['UT','Utah'],
            ['VT','Vermont'],['VA','Virginia'],['WA','Washington'],['WV','West Virginia'],
            ['WI','Wisconsin'],['WY','Wyoming'],['DC','District of Columbia'],
            ['PR','Puerto Rico'],['GU','Guam'],['VI','Virgin Islands']
        ];
        STATES.forEach(([abbr, name]) => {
            const opt = document.createElement('option');
            opt.value = abbr.toLowerCase();
            opt.textContent = name;
            $('#state-select').appendChild(opt);
        });
    }

    // ── Search county ──
    async function searchCounty(query) {
        if (!query || query.length < 2) { showIntro(); return; }
        $('#search-status').textContent = 'Searching...';
        $('#detail').classList.add('hidden');
        currentView = 'results';

        const first = query[0].toLowerCase();
        const shardKey = /[a-z]/.test(first) ? first : 'other';

        let entries = searchCache[shardKey];
        if (!entries) {
            try {
                const resp = await fetch(`${BASE}search/search_${shardKey}.json`);
                entries = await resp.json();
                searchCache[shardKey] = entries;
            } catch (e) {
                $('#search-status').textContent = '';
                $('#results').innerHTML = '<p class="no-results">No data for this letter.</p>';
                return;
            }
        }

        const q = query.toLowerCase();
        const matches = entries.filter(e =>
            e.n.toLowerCase().includes(q) ||
            e.c.toLowerCase().includes(q)
        ).slice(0, 50);

        $('#search-status').textContent = matches.length
            ? `Found ${matches.length} matching counties`
            : 'No matching counties found.';
        renderCountyResults(matches);
    }

    // ── Search state ──
    async function searchState(abbr) {
        $('#search-status').textContent = 'Loading...';
        $('#detail').classList.add('hidden');
        currentView = 'results';

        try {
            const resp = await fetch(`${BASE}states/${abbr}.json`);
            const data = await resp.json();
            $('#search-status').textContent = '';
            renderStateResults(data);
        } catch (e) {
            $('#search-status').textContent = 'Error loading state data.';
        }
    }

    // ── Search nearby ──
    async function searchNearby() {
        const addr = $('#addr-input').value.trim();
        if (!addr) return;

        const radius = parseInt($('#radius-select').value);
        $('#nearby-status').textContent = 'Geocoding address...';
        $('#detail').classList.add('hidden');
        currentView = 'results';

        try {
            // Geocode
            const params = new URLSearchParams({
                q: addr,
                format: 'json',
                limit: '1',
                countrycodes: 'us'
            });
            const geoResp = await fetch(`${GEOCODE_URL}?${params}`);
            const geoData = await geoResp.json();

            if (!geoData.length) {
                $('#nearby-status').textContent = 'Address not found. Try a different address or ZIP code.';
                return;
            }

            const lat = parseFloat(geoData[0].lat);
            const lon = parseFloat(geoData[0].lon);
            const displayName = geoData[0].display_name.split(',')[0];
            $('#nearby-status').textContent = `Near "${displayName}" — searching within ${radius} miles...`;

            // Determine which state(s) to check
            const stateAbbr = getStateFromGeo(geoData[0]);
            const statesToCheck = [stateAbbr];
            // Also check neighboring states for border areas
            const neighbors = getNeighborStates(stateAbbr);
            statesToCheck.push(...neighbors.filter(s => s !== stateAbbr));

            // Load proximity data for relevant states
            let allNearby = [];
            for (const st of statesToCheck) {
                if (proximityCache[st]) continue;
                try {
                    const resp = await fetch(`${BASE}proximity/${st.toLowerCase()}.json`);
                    if (resp.ok) {
                        proximityCache[st] = await resp.json();
                    }
                } catch (e) { /* state may not have data */ }
            }

            // Filter counties by distance
            for (const st of statesToCheck) {
                const data = proximityCache[st];
                if (!data || !data.counties) continue;
                for (const c of data.counties) {
                    const dist = haversineDistance(lat, lon, c.lat, c.lon);
                    if (dist <= radius) {
                        allNearby.push({ ...c, dist: Math.round(dist * 10) / 10 });
                    }
                }
            }

            allNearby.sort((a, b) => a.dist - b.dist);
            allNearby = allNearby.slice(0, 100);

            $('#nearby-status').textContent = allNearby.length
                ? `Found ${allNearby.length} counties within ${radius} miles (centered on ${displayName})`
                : `No counties found within ${radius} miles. Try a larger radius.`;
            renderProximityResults(allNearby, radius);
        } catch (e) {
            $('#nearby-status').textContent = 'Error during search. Try again.';
        }
    }

    // ── Render county results ──
    function renderCountyResults(entries) {
        if (!entries.length) {
            $('#results').innerHTML = '<p class="no-results">No matching counties. Try a different name.</p>';
            return;
        }
        let html = '<table class="results-table"><thead><tr><th>County</th><th>State</th><th>Events</th><th>Top Event Types</th><th>Deaths</th><th>Damage</th></tr></thead><tbody>';
        entries.forEach(e => {
            const topTypes = (e.top || []).map(t => t.t).join(', ');
            html += `<tr class="result-row clickable" data-fips="${e.f}" data-name="${e.n}" data-state="${e.s}">
                <td class="county-name">${e.n.split(',')[0]}</td>
                <td>${e.s}</td>
                <td class="num">${fmt(e.t)}</td>
                <td class="types">${topTypes}</td>
                <td class="num">${e.dth ? fmt(e.dth) : '0'}</td>
                <td class="num">${fmtMoney(e.dmg)}</td>
            </tr>`;
        });
        html += '</tbody></table>';
        $('#results').innerHTML = html;
        $('#results').classList.remove('hidden');

        // Click handlers
        $$('.result-row').forEach(row => {
            row.addEventListener('click', () => {
                loadCountyDetail(row.dataset.name);
            });
        });
    }

    // ── Render state results ──
    function renderStateResults(data) {
        let html = `<div class="state-header">
            <h2>${data.state_name}</h2>
            <div class="state-stats">
                <div class="mini-stat"><span class="mini-num">${fmt(data.total_events)}</span> events</div>
                <div class="mini-stat"><span class="mini-num">${fmt(data.total_deaths)}</span> deaths</div>
                <div class="mini-stat"><span class="mini-num">${fmtMoney(data.total_damage)}</span> damage</div>
                <div class="mini-stat"><span class="mini-num">${fmt(data.counties)}</span> counties</div>
            </div>
            <div class="state-top-types"><strong>Most common:</strong> ${(data.top_types || []).map(t => t.t + ' (' + fmt(t.n) + ')').join(', ')}</div>
        </div>`;

        html += '<table class="results-table"><thead><tr><th>County</th><th>Events</th><th>Top Types</th><th>Deaths</th><th>Injuries</th><th>Damage</th></tr></thead><tbody>';
        (data.top_counties || data.all_counties_list || []).forEach(c => {
            const topTypes = (c.top || []).map(t => t.t).join(', ');
            html += `<tr class="result-row clickable" data-fips="${c.f}" data-name="${c.n}, ${data.state}" data-state="${data.state}">
                <td class="county-name">${c.n}</td>
                <td class="num">${fmt(c.t)}</td>
                <td class="types">${topTypes}</td>
                <td class="num">${c.dth ? fmt(c.dth) : '0'}</td>
                <td class="num">${c.inj ? fmt(c.inj) : '0'}</td>
                <td class="num">${fmtMoney(c.dmg)}</td>
            </tr>`;
        });

        // Show remaining counties if there are more than top 50
        if (data.all_count > 50) {
            // Load all from the state data
            const allEntries = [];
            // Re-process top_counties as they contain all data we need
        }

        html += '</tbody></table>';
        $('#results').innerHTML = html;
        $('#results').classList.remove('hidden');

        $$('.result-row').forEach(row => {
            row.addEventListener('click', () => {
                loadCountyDetail(row.dataset.name);
            });
        });
    }

    // ── Render proximity results ──
    function renderProximityResults(entries, radius) {
        if (!entries.length) {
            $('#results').innerHTML = `<p class="no-results">No counties found within ${radius} miles.</p>`;
            return;
        }
        let html = '<table class="results-table"><thead><tr><th>County</th><th>Distance</th><th>Events</th><th>Top Types</th><th>Deaths</th><th>Damage</th></tr></thead><tbody>';
        entries.forEach(e => {
            const topTypes = (e.top || []).map(t => t.t).join(', ');
            html += `<tr class="result-row clickable" data-name="${e.n}, ${e.dist}mi" data-fips="${e.f}">
                <td class="county-name">${e.n}</td>
                <td class="num">${e.dist} mi</td>
                <td class="num">${fmt(e.t)}</td>
                <td class="types">${topTypes}</td>
                <td class="num">${e.dth ? fmt(e.dth) : '0'}</td>
                <td class="num">${fmtMoney(e.dmg)}</td>
            </tr>`;
        });
        html += '</tbody></table>';
        $('#results').innerHTML = html;
        $('#results').classList.remove('hidden');

        $$('.result-row').forEach(row => {
            row.addEventListener('click', () => {
                const display = row.dataset.name.split(', ').slice(0, 2).join(', ');
                loadCountyDetail(display);
            });
        });
    }

    // ── Load county detail ──
    async function loadCountyDetail(displayName) {
        $('#detail-content').innerHTML = '<p class="loading">Loading...</p>';
        $('#detail').classList.remove('hidden');
        $('#results').classList.add('hidden');
        window.scrollTo(0, 0);

        const shard = md5Shard(displayName);

        // Check cache
        if (detailCache[shard]) {
            const found = detailCache[shard].find(d => d.name === displayName);
            if (found) { renderDetail(found); return; }
        }

        try {
            const resp = await fetch(`${BASE}details/${shard}.json`);
            const entries = await resp.json();
            detailCache[shard] = entries;
            const found = entries.find(d => d.name === displayName);
            if (found) {
                renderDetail(found);
            } else {
                $('#detail-content').innerHTML = '<p class="no-results">County detail not found.</p>';
            }
        } catch (e) {
            $('#detail-content').innerHTML = '<p class="no-results">Error loading county detail.</p>';
        }
    }

    // ── Render detail ──
    function renderDetail(d) {
        let html = `<h2>${d.name}</h2>`;

        // Summary stats
        html += `<div class="detail-stats">
            <div class="dstat"><span class="dnum">${fmt(d.total)}</span> events</div>
            <div class="dstat"><span class="dnum">${fmt(d.deaths)}</span> deaths</div>
            <div class="dstat"><span class="dnum">${fmt(d.injuries)}</span> injuries</div>
            <div class="dstat"><span class="dnum">${fmtMoney(d.damage_total)}</span> total damage</div>
        </div>`;

        // Event type breakdown
        html += '<div class="detail-section"><h3>Event Types</h3><div class="type-grid">';
        (d.event_types || []).slice(0, 12).forEach(et => {
            const pct = d.total > 0 ? Math.round(et.count / d.total * 100) : 0;
            html += `<div class="type-item"><span class="type-name">${et.name}</span><span class="type-bar"><span class="type-fill" style="width:${Math.max(pct, 2)}%"></span></span><span class="type-count">${fmt(et.count)} (${pct}%)</span></div>`;
        });
        html += '</div></div>';

        // Yearly trend
        if (d.yearly && Object.keys(d.yearly).length > 1) {
            const years = Object.keys(d.yearly).sort();
            const maxVal = Math.max(...Object.values(d.yearly));
            html += '<div class="detail-section"><h3>Events by Year</h3><div class="trend-chart detail-chart">';
            years.forEach(y => {
                const v = d.yearly[y];
                const h = Math.round(v / maxVal * 100);
                const label = y.endsWith('0') || y === years[0] || y === years[years.length - 1] ? y : '';
                html += `<div class="bar-col"><div class="bar" style="height:${h}%" title="${y}: ${fmt(v)} events"></div><span class="bar-label">${label}</span></div>`;
            });
            html += '</div></div>';
        }

        // Monthly distribution
        if (d.monthly && Object.keys(d.monthly).length > 0) {
            html += '<div class="detail-section"><h3>Seasonal Pattern</h3><div class="month-grid">';
            const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            const maxMon = Math.max(...Object.values(d.monthly));
            months.forEach(m => {
                const v = d.monthly[m] || 0;
                const pct = maxMon > 0 ? Math.round(v / maxMon * 100) : 0;
                html += `<div class="month-cell"><span class="month-name">${m.slice(0,3)}</span><div class="month-bar"><div class="month-fill" style="width:${pct}%"></div></div><span class="month-count">${fmt(v)}</span></div>`;
            });
            html += '</div></div>';
        }

        // Deadliest event
        if (d.deadliest && d.deadliest.deaths > 0) {
            html += `<div class="detail-section"><h3>Deadliest Event</h3>
                <div class="event-card">
                    <div class="event-meta"><strong>${d.deadliest.type}</strong> — ${d.deadliest.date} — <span class="casualty">${d.deadliest.deaths} deaths</span></div>
                    <p class="event-narrative">${d.deadliest.narrative || 'No narrative available.'}</p>
                </div></div>`;
        }

        // Costliest event
        if (d.costliest && d.costliest.damage > 0) {
            html += `<div class="detail-section"><h3>Costliest Event</h3>
                <div class="event-card">
                    <div class="event-meta"><strong>${d.costliest.type}</strong> — ${d.costliest.date} — <span class="casualty">${fmtMoney(d.costliest.damage)} damage</span></div>
                    <p class="event-narrative">${d.costliest.narrative || 'No narrative available.'}</p>
                </div></div>`;
        }

        // Tornado summary
        if (d.tornado && d.tornado.count > 0) {
            html += `<div class="detail-section"><h3>Tornadoes</h3>
                <p><strong>${fmt(d.tornado.count)}</strong> tornadoes recorded`;
            if (d.tornado.ef_scale && Object.keys(d.tornado.ef_scale).length) {
                html += ' — ' + Object.entries(d.tornado.ef_scale).sort().map(([ef, c]) => `${ef}: ${c}`).join(', ');
            }
            if (d.tornado.max_width_yds) html += ` — Max width: ${d.tornado.max_width_yds} yds`;
            if (d.tornado.max_length_mi) html += ` — Max length: ${d.tornado.max_length_mi} mi`;
            html += '</p></div>';
        }

        // Flood summary
        if (d.flood && d.flood.count > 0) {
            html += `<div class="detail-section"><h3>Floods</h3>
                <p><strong>${fmt(d.flood.count)}</strong> flood events`;
            if (d.flood.causes && Object.keys(d.flood.causes).length) {
                html += ' — ' + Object.entries(d.flood.causes).sort((a,b) => b[1]-a[1]).slice(0,4).map(([c,v]) => `${c}: ${v}`).join(', ');
            }
            html += '</p></div>';
        }

        // Recent narratives
        if (d.narratives && d.narratives.length > 0) {
            html += '<div class="detail-section"><h3>Notable Events</h3>';
            d.narratives.forEach(n => {
                const impact = [];
                if (n.deaths) impact.push(`${n.deaths} deaths`);
                if (n.injuries) impact.push(`${n.injuries} injuries`);
                if (n.damage > 0) impact.push(fmtMoney(n.damage) + ' damage');
                html += `<div class="event-card">
                    <div class="event-meta"><strong>${n.type}</strong> — ${n.date}${impact.length ? ' — ' + impact.join(', ') : ''}</div>
                    <p class="event-narrative">${n.narrative || 'No narrative available.'}</p>
                </div>`;
            });
            html += '</div>';
        }

        $('#detail-content').innerHTML = html;
    }

    // ── Utilities ──
    function showIntro() {
        $('#results').classList.remove('hidden');
        $('#results').innerHTML = '';
        $('#detail').classList.add('hidden');
        $('#search-status').textContent = '';
        $('#nearby-status').textContent = '';
    }

    function fmt(n) {
        if (n == null) return '—';
        return Number(n).toLocaleString();
    }

    function fmtMoney(n) {
        if (n == null || n === 0) return '$0';
        if (n >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
        if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
        if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
        return '$' + fmt(Math.round(n));
    }

    // Minimal MD5 implementation (RFC 1321) — must match Python hashlib.md5
    function md5Shard(str) {
        return md5(str).slice(0, 2);
    }

    function md5(string) {
        function md5cycle(x, k) {
            var a = x[0], b = x[1], c = x[2], d = x[3];
            a = ff(a,b,c,d,k[0],7,-680876936);d = ff(d,a,b,c,k[1],12,-389564586);
            c = ff(c,d,a,b,k[2],17,606105819);b = ff(b,c,d,a,k[3],22,-1044525330);
            a = ff(a,b,c,d,k[4],7,-176418897);d = ff(d,a,b,c,k[5],12,1200080426);
            c = ff(c,d,a,b,k[6],17,-1473231341);b = ff(b,c,d,a,k[7],22,-45705983);
            a = ff(a,b,c,d,k[8],7,1770035416);d = ff(d,a,b,c,k[9],12,-1958414417);
            c = ff(c,d,a,b,k[10],17,-42063);b = ff(b,c,d,a,k[11],22,-1990404162);
            a = ff(a,b,c,d,k[12],7,1804603682);d = ff(d,a,b,c,k[13],12,-40341101);
            c = ff(c,d,a,b,k[14],17,-1502002290);b = ff(b,c,d,a,k[15],22,1236535329);
            a = gg(a,b,c,d,k[1],5,-165796510);d = gg(d,a,b,c,k[6],9,-1069501632);
            c = gg(c,d,a,b,k[11],14,643717713);b = gg(b,c,d,a,k[0],20,-373897302);
            a = gg(a,b,c,d,k[5],5,-701558691);d = gg(d,a,b,c,k[10],9,38016083);
            c = gg(c,d,a,b,k[15],14,-660478335);b = gg(b,c,d,a,k[4],20,-405537848);
            a = gg(a,b,c,d,k[9],5,568446438);d = gg(d,a,b,c,k[14],9,-1019803690);
            c = gg(c,d,a,b,k[3],14,-187363961);b = gg(b,c,d,a,k[8],20,1163531501);
            a = gg(a,b,c,d,k[13],5,-1444681467);d = gg(d,a,b,c,k[2],9,-51403784);
            c = gg(c,d,a,b,k[7],14,1735328473);b = gg(b,c,d,a,k[12],20,-1926607734);
            a = hh(a,b,c,d,k[5],4,-378558);d = hh(d,a,b,c,k[8],11,-2022574463);
            c = hh(c,d,a,b,k[11],16,1839030562);b = hh(b,c,d,a,k[14],23,-35309556);
            a = hh(a,b,c,d,k[1],4,-1530992060);d = hh(d,a,b,c,k[4],11,1272893353);
            c = hh(c,d,a,b,k[7],16,-155497632);b = hh(b,c,d,a,k[10],23,-1094730640);
            a = hh(a,b,c,d,k[13],4,681279174);d = hh(d,a,b,c,k[0],11,-358537222);
            c = hh(c,d,a,b,k[3],16,-722521979);b = hh(b,c,d,a,k[6],23,76029189);
            a = hh(a,b,c,d,k[9],4,-640364487);d = hh(d,a,b,c,k[12],11,-421815835);
            c = hh(c,d,a,b,k[15],16,530742520);b = hh(b,c,d,a,k[2],23,-995338651);
            a = ii(a,b,c,d,k[0],6,-198630844);d = ii(d,a,b,c,k[7],10,1126891415);
            c = ii(c,d,a,b,k[14],15,-1416354905);b = ii(b,c,d,a,k[5],21,-57434055);
            a = ii(a,b,c,d,k[12],6,1700485571);d = ii(d,a,b,c,k[3],10,-1894986606);
            c = ii(c,d,a,b,k[10],15,-1051523);b = ii(b,c,d,a,k[1],21,-2054922799);
            a = ii(a,b,c,d,k[8],6,1873313359);d = ii(d,a,b,c,k[15],10,-30611744);
            c = ii(c,d,a,b,k[6],15,-1560198380);b = ii(b,c,d,a,k[13],21,1309151649);
            a = ii(a,b,c,d,k[4],6,-145523070);d = ii(d,a,b,c,k[11],10,-1120210379);
            c = ii(c,d,a,b,k[2],15,718787259);b = ii(b,c,d,a,k[9],21,-343485551);
            x[0] = add32(a,x[0]);x[1] = add32(b,x[1]);
            x[2] = add32(c,x[2]);x[3] = add32(d,x[3]);
        }
        function cmn(q,a,b,x,s,t){a = add32(add32(a,q),add32(x,t));return add32((a<<s)|(a>>>(32-s)),b);}
        function ff(a,b,c,d,x,s,t){return cmn((b&c)|((~b)&d),a,b,x,s,t);}
        function gg(a,b,c,d,x,s,t){return cmn((b&d)|(c&(~d)),a,b,x,s,t);}
        function hh(a,b,c,d,x,s,t){return cmn(b^c^d,a,b,x,s,t);}
        function ii(a,b,c,d,x,s,t){return cmn(c^(b|(~d)),a,b,x,s,t);}
        function md5blk(s){var md5blks=[],i;for(i=0;i<64;i+=4){md5blks[i>>2]=s.charCodeAt(i)+(s.charCodeAt(i+1)<<8)+(s.charCodeAt(i+2)<<16)+(s.charCodeAt(i+3)<<24);}return md5blks;}
        function add32(a,b){return (a+b)&0xFFFFFFFF;}
        function rhex(n){var s='',j;for(j=0;j<4;j++)s+='0123456789abcdef'.charAt((n>>(j*8+4))&0x0F)+'0123456789abcdef'.charAt((n>>(j*8))&0x0F);return s;}
        function hex(x){for(var i=0;i<x.length;i++)x[i]=rhex(x[i]);return x.join('');}

        var n = string.length, state = [1732584193,-271733879,-1732584194,271733878], i;
        for (i=64;i<=n;i+=64) md5cycle(state,md5blk(string.substring(i-64,i)));
        string = string.substring(i-64);
        var tail = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
        for (i=0;i<string.length;i++) tail[i>>2] |= string.charCodeAt(i)<<((i%4)<<3);
        tail[i>>2] |= 0x80<<((i%4)<<3);
        if(i>55){md5cycle(state,tail);for(i=0;i<16;i++)tail[i]=0;}
        tail[14] = n*8;
        md5cycle(state,tail);
        return hex(state);
    }

    function haversineDistance(lat1, lon1, lat2, lon2) {
        const R = 3959; // Earth radius in miles
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI/180) * Math.cos(lat2 * Math.PI/180) *
            Math.sin(dLon/2) * Math.sin(dLon/2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
        return R * c;
    }

    function getStateFromGeo(geo) {
        // Try to extract state from Nominatim display_name or address
        const addr = geo.address || {};
        const state = addr.state || '';
        const STATE_MAP = {
            'alabama':'al','alaska':'ak','arizona':'az','arkansas':'ar',
            'california':'ca','colorado':'co','connecticut':'ct','delaware':'de',
            'florida':'fl','georgia':'ga','hawaii':'hi','idaho':'id',
            'illinois':'il','indiana':'in','iowa':'ia','kansas':'ks',
            'kentucky':'ky','louisiana':'la','maine':'me','maryland':'md',
            'massachusetts':'ma','michigan':'mi','minnesota':'mn','mississippi':'ms',
            'missouri':'mo','montana':'mt','nebraska':'ne','nevada':'nv',
            'new hampshire':'nh','new jersey':'nj','new mexico':'nm','new york':'ny',
            'north carolina':'nc','north dakota':'nd','ohio':'oh','oklahoma':'ok',
            'oregon':'or','pennsylvania':'pa','rhode island':'ri','south carolina':'sc',
            'south dakota':'sd','tennessee':'tn','texas':'tx','utah':'ut',
            'vermont':'vt','virginia':'va','washington':'wa','west virginia':'wv',
            'wisconsin':'wi','wyoming':'wy','district of columbia':'dc',
            'puerto rico':'pr','guam':'gu','virgin islands':'vi'
        };
        return STATE_MAP[state.toLowerCase()] || 'tx'; // fallback to TX (largest state)
    }

    function getNeighborStates(st) {
        const neighbors = {
            'al': ['ms','tn','ga','fl'],
            'ak': [],
            'az': ['ca','nv','ut','nm','co'],
            'ar': ['mo','tn','ms','la','tx','ok'],
            'ca': ['or','nv','az'],
            'co': ['wy','ne','ks','ok','nm','ut','az'],
            'ct': ['ny','ma','ri'],
            'de': ['md','pa','nj'],
            'fl': ['al','ga'],
            'ga': ['tn','nc','sc','fl','al'],
            'hi': [],
            'id': ['mt','wy','ut','nv','or','wa'],
            'il': ['wi','ia','mo','ky','in'],
            'in': ['mi','oh','ky','il'],
            'ia': ['mn','wi','il','mo','ne','sd'],
            'ks': ['ne','mo','ok','co'],
            'ky': ['il','in','oh','wv','va','tn','mo'],
            'la': ['ar','ms','tx'],
            'me': ['nh'],
            'md': ['pa','de','va','wv','dc'],
            'ma': ['nh','vt','ny','ct','ri'],
            'mi': ['oh','in','wi'],
            'mn': ['nd','sd','ia','wi'],
            'ms': ['tn','al','la','ar'],
            'mo': ['ia','il','ky','tn','ar','ok','ks','ne'],
            'mt': ['nd','sd','wy','id'],
            'ne': ['sd','ia','mo','ks','co','wy'],
            'nv': ['id','ut','az','ca','or'],
            'nh': ['me','vt','ma'],
            'nj': ['ny','pa','de'],
            'nm': ['az','co','ok','tx'],
            'ny': ['vt','ma','ct','nj','pa'],
            'nc': ['va','tn','ga','sc'],
            'nd': ['mt','sd','mn'],
            'oh': ['mi','pa','wv','ky','in'],
            'ok': ['ks','mo','ar','tx','nm','co'],
            'or': ['wa','id','nv','ca'],
            'pa': ['ny','nj','oh','wv','md','de'],
            'ri': ['ma','ct'],
            'sc': ['nc','ga'],
            'sd': ['nd','mn','ia','ne','wy','mt'],
            'tn': ['ky','va','nc','ga','al','ms','ar','mo'],
            'tx': ['ok','ar','la','nm'],
            'ut': ['id','wy','co','nm','az','nv'],
            'vt': ['ny','nh','ma'],
            'va': ['md','dc','wv','ky','tn','nc'],
            'wa': ['id','or'],
            'wv': ['oh','pa','md','va','ky'],
            'wi': ['mi','mn','ia','il'],
            'wy': ['mt','sd','ne','co','ut','id'],
            'dc': ['md','va'],
            'pr': [],
            'gu': [],
            'vi': []
        };
        return neighbors[st] || [];
    }

    // ── Start ──
    init();
})();
