// ===== LOGIN GATE (unchanged) =====
const SITE_PASSWORD = '321123';

// ===== SUPABASE =====
const SUPABASE_URL = 'https://klnntfvzarnoznjdhblf.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtsbm50ZnZ6YXJub3puamRoYmxmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4NDU2OTEsImV4cCI6MjExMTQyMTY5MX0.fFwa70dnn_i11kjrigY3zc5ceFcqQCNDAyh4ygcc8jU';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ===== CONSTANTS =====
const DEFAULT_SHIPS = ['Klance', 'Merthur', 'Hollanov', 'Drarry'];
const RATINGS = ['Favorite', 'Amazing', 'Great', 'Good', 'Fine', 'Bad', 'Terrible', 'N/A'];
const STATUSES = ['Read', 'To Read', 'Reading', 'Paused', 'DNF'];
const DEFAULT_TAGS = ['Angst', 'Fluff', 'Hurt/Comfort', 'Slow Burn', 'Enemies to Lovers'];
const RANK = { Favorite: 7, Amazing: 6, Great: 5, Good: 4, Fine: 3, Bad: 2, Terrible: 1, 'N/A': 0 };

// ===== STATE =====
let fics = [];
let ships = [...DEFAULT_SHIPS];
let page = 'dashboard';
let editingId = null;
let sort = { by: 'date_read', dir: 'desc' };
let tagSel = [];      // tag filter
let formTags = [];    // tags in modal
let formRereads = []; // rereads in modal
let formPartialWords = 0;

// ===== HELPERS =====
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const lastRead = f => (f.rereads && f.rereads.length ? f.rereads[f.rereads.length - 1] : f.date_read) || '';
const byNewestCreated = (a, b) => (b.created_at || '').localeCompare(a.created_at || '');
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const pct = f => f.status === 'Read' ? 100 : f.word_count ? clamp(Math.round((f.words_read || 0) / f.word_count * 100), 0, 100) : 0;
const wordsRead = f => f.status === 'Read' ? (f.word_count || 0) * (1 + (f.rereads || []).length) : (f.words_read || 0);
const getCustomTags = () => { try { return JSON.parse(localStorage.getItem('customTags') || '[]'); } catch { return []; } };
const setCustomTags = t => { try { localStorage.setItem('customTags', JSON.stringify(t)); } catch { } };
const tagPool = () => [...new Set([...DEFAULT_TAGS, ...getCustomTags(), ...fics.flatMap(f => f.tags || [])])]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
let toastTimer;
function toast(msg, isErr) {
    const t = $('toast'); t.textContent = msg; t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ===== INIT =====
document.addEventListener('DOMContentLoaded', () => {
    let savedView;
    try { savedView = JSON.parse(sessionStorage.getItem('tracker-view')); } catch { }
    let viewReady;
    let viewVisible = false;
    const unlock = async () => {
        document.documentElement.dataset.unlocked = '';
        await viewReady;
        $('app').style.display = 'block';
        window.scrollTo({ top: Math.max(0, Number(savedView?.scrollY) || 0), behavior: 'instant' });
        viewVisible = true;
    };
    const tryLogin = () => {
        if ($('password-input').value === SITE_PASSWORD) {
            try { sessionStorage.setItem('site-auth', 'true'); } catch { }
            unlock();
        }
        else { $('login-error').textContent = 'Incorrect password'; $('password-input').value = ''; $('password-input').focus(); }
    };
    $('login-btn').addEventListener('click', tryLogin);
    $('password-input').addEventListener('keydown', e => { if (e.key === 'Enter') tryLogin(); });

    const themeButton = $('theme-btn');
    const setTheme = theme => {
        document.documentElement.dataset.theme = theme;
        const dark = theme === 'dark';
        const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
        themeButton.textContent = dark ? '☀' : '☾';
        themeButton.setAttribute('aria-label', label);
        themeButton.title = label;
    };
    setTheme(document.documentElement.dataset.theme || 'light');
    themeButton.addEventListener('click', () => {
        const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        setTheme(t);
        localStorage.setItem('theme', t);
    });

    fillSelect($('status-filter'), STATUSES, true); fillSelect($('rating-filter'), RATINGS, true);
    fillSelect($('f-status'), STATUSES); fillSelect($('f-rating'), RATINGS);
    try {
        const savedShips = JSON.parse(localStorage.getItem('shipTabs'));
        if (Array.isArray(savedShips) && savedShips.every(ship => typeof ship === 'string')) ships = savedShips;
    } catch { }
    if (['overview', 'fics', 'books'].includes(savedView?.lib)) lib = savedView.lib;
    if (['dashboard', 'manage-tags', 'Misc', ...ships].includes(savedView?.page)) page = savedView.page;
    if (savedView?.bpage === 'library') bpage = 'library';
    $('ov-this-year').setAttribute('aria-pressed', String(savedView?.thisYear === true));
    bindEvents();
    viewReady = loadAll().then(() => document.fonts?.ready);
    if ('unlocked' in document.documentElement.dataset) unlock();
    window.addEventListener('pagehide', () => {
        if (!viewVisible) return;
        try {
            sessionStorage.setItem('tracker-view', JSON.stringify({
                lib, page, bpage, scrollY: window.scrollY,
                thisYear: $('ov-this-year').getAttribute('aria-pressed') === 'true',
            }));
        } catch { }
    });
});

function fillSelect(sel, items, keepFirst) {
    const first = keepFirst ? sel.innerHTML : '';
    sel.innerHTML = first + items.map(i => `<option value="${esc(i)}">${esc(i)}</option>`).join('');
}

function buildNav() {
    const pages = lib === 'books' ? ['dashboard', 'library'] : lib === 'overview' ? [] : ['dashboard', ...ships, 'Misc'];
    const label = p => p === 'dashboard' ? 'Dashboard' : p === 'library' ? 'Library' : esc(p);
    $('nav').innerHTML = pages.map(p => `<button data-page="${esc(p)}">${label(p)}</button>`).join('');
    $('nav').hidden = !pages.length;
}

async function loadAll() {
    const { data, error } = await sb.from('fanfics').select('*');
    if (error) toast('Could not load fanfics: ' + error.message, true);
    else fics = data || [];
    await loadBooks();
    showLib(lib);
}

// ===== NAVIGATION =====
function go(p) {
    if (lib !== 'fics') { lib = 'fics'; syncLibUI(); }
    ['overview-page', 'books-dashboard-page', 'books-page'].forEach(id => $(id).classList.remove('active'));
    page = p;
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.page === p));
    if (p === 'manage-tags') $('settings-btn').setAttribute('aria-current', 'page');
    else $('settings-btn').removeAttribute('aria-current');
    $('dashboard-page').classList.toggle('active', p === 'dashboard');
    $('manage-tags-page').classList.toggle('active', p === 'manage-tags');
    $('ship-page').classList.toggle('active', p !== 'dashboard' && p !== 'manage-tags');
    if (p === 'dashboard') renderDashboard();
    else if (p === 'manage-tags') { renderManageTags(); renderManageShips(); }
    else { $('ship-title').textContent = p; resetFilters(); renderFics(); }
}

// ===== DASHBOARD =====
function fanficWordEntries() {
    return fics.flatMap(fic => {
        const dates = [...(fic.rereads || [])];
        if (fic.status === 'Read' && fic.date_read) dates.push(fic.date_read);
        return dates.map(date => ({ date, words: fic.word_count, kind: 'fic' }));
    });
}

function renderMonthlyWords(now = new Date()) {
    renderMonthlyWordBars('monthly-words', fanficWordEntries(), now);
}

function renderMonthlyWordBars(targetId, entries, now = new Date(), showBreakdown = false, monthCount = 12) {
    const months = Array.from({ length: monthCount }, (_, index) =>
        new Date(now.getFullYear(), now.getMonth() - monthCount + 1 + index, 1)
    );
    const monthKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const totals = new Map(months.map(date => [monthKey(date), { words: 0, bookWords: 0 }]));
    for (const { date, words, kind } of entries) {
        const total = totals.get(date?.slice(0, 7));
        if (!total) continue;
        const count = Math.max(0, Number(words) || 0);
        total.words += count;
        if (kind === 'book') total.bookWords += count;
    }

    const max = Math.max(1, ...[...totals.values()].map(total => total.words));
    const shortMonth = new Intl.DateTimeFormat(undefined, { month: 'short' });
    const fullMonth = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
    const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
    const chart = $(targetId);
    chart.style.setProperty('--month-columns', monthCount);
    chart.innerHTML = months.map(date => {
        const { words, bookWords } = totals.get(monthKey(date));
        const ficWords = words - bookWords;
        const label = `${fullMonth.format(date)}, ${words.toLocaleString()} words`
            + (showBreakdown ? ` (${ficWords.toLocaleString()} fanfiction, ${bookWords.toLocaleString()} books)` : '');
        const height = words / max * 100;
        const bar = showBreakdown
            ? `<div class="monthly-stack" style="height:${height}%"><i class="monthly-fic" style="flex:${ficWords}"></i><i class="monthly-book" style="flex:${bookWords}"></i></div>`
            : `<span style="height:${height}%"></span>`;
        return `<li class="monthly-column" title="${esc(label)}">
            <span class="monthly-label-full">${esc(label)}</span>
            <span class="monthly-value" aria-hidden="true">${compact.format(words)}</span>
            <div class="monthly-track" aria-hidden="true">${bar}</div>
            <span class="monthly-month" aria-hidden="true">${shortMonth.format(date)}</span>
        </li>`;
    }).join('');
}

function renderDashboard() {
    const by = s => fics.filter(f => f.status === s).length;
    const tiles = [
        ['Total fics', fics.length], ['Read', by('Read')], ['To read', by('To Read')],
        ['Paused', by('Paused')], ['DNF', by('DNF')], ['Favorites', fics.filter(f => f.rating === 'Favorite').length],
    ].map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('');
    $('stats').innerHTML = tiles;
    const shipTotals = new Map();
    let totalWords = 0;
    for (const fic of fics) {
        const ship = fic.ship?.trim();
        const words = Number(wordsRead(fic)) || 0;
        totalWords += words;
        if (ship && words > 0) shipTotals.set(ship, (shipTotals.get(ship) || 0) + words);
    }
    $('total-words').textContent = totalWords.toLocaleString();
    const topShips = [...shipTotals]
        .sort(([a, aWords], [b, bWords]) => bWords - aWords || a.localeCompare(b))
        .slice(0, 3);
    $('top-ships').innerHTML = topShips.map(([ship, words]) =>
        `<li><span>${esc(ship)}</span><strong>${words.toLocaleString()}</strong></li>`
    ).join('');
    $('top-ships').hidden = topShips.length === 0;
    renderMonthlyWords();

    const editTitle = f => `<button type="button" class="mini-title" data-edit-fic="${esc(f.id)}">${esc(f.title || 'Untitled')}</button>`;
    const reading = fics.filter(f => f.status === 'Reading')
        .sort((a, b) => (b.date_read || '').localeCompare(a.date_read || ''));
    $('dash-reading').innerHTML = reading.length ? reading.map(f => `<div class="mini"><div>${editTitle(f)}<br><small>${esc(f.ship)}</small>
        ${f.date_read ? `<br><small>${esc(f.date_read)}</small>` : ''}
        <div class="mini-bar"><i style="width:${pct(f)}%"></i></div></div><small>${pct(f)}%</small></div>`).join('')
        : '<div class="empty">Nothing in progress. Set a fic to Reading to track it here.</div>';
    const recent = fics.filter(f => lastRead(f))
        .sort((a, b) => lastRead(b).localeCompare(lastRead(a)) || byNewestCreated(a, b)).slice(0, 6);
    $('dash-recent').innerHTML = recent.length ? recent.map(f => `<div class="mini">${editTitle(f)}<small>${esc(f.ship)} · ${esc(lastRead(f))}</small></div>`).join('')
        : '<div class="empty">No read dates yet.</div>';
}

// ===== FICS LIST =====
function visibleFics() {
    let list = page === 'Misc' ? fics.filter(f => !ships.includes(f.ship)) : fics.filter(f => f.ship === page);
    const total = list.reduce((sum, fic) => sum + (Number(wordsRead(fic)) || 0), 0);
    $('ship-words').textContent = `${total.toLocaleString()} total words read`;
    $('filters-title').textContent = `Filters & sort (${list.length})`;
    const q = $('search-input').value.trim().toLowerCase();
    const st = $('status-filter').value, rt = $('rating-filter').value, ex = $('explicit-filter').value;
    if (q) list = list.filter(f => (f.title || '').toLowerCase().includes(q) || (f.author || '').toLowerCase().includes(q) || (page === 'Misc' && (f.ship || '').toLowerCase().includes(q)));
    if (st) list = list.filter(f => f.status === st);
    if (rt) list = list.filter(f => f.rating === rt);
    if (ex) list = list.filter(f => !!f.explicit === (ex === 'true'));
    if (tagSel.length) list = list.filter(f => tagSel.every(t => (f.tags || []).includes(t)));
    const k = sort.by;
    list.sort((a, b) => {
        let r;
        if (k === 'title' || k === 'author') r = (a[k] || '').localeCompare(b[k] || '');
        else if (k === 'word_count') r = (a.word_count || 0) - (b.word_count || 0);
        else if (k === 'rating') r = (RANK[a.rating] ?? 0) - (RANK[b.rating] ?? 0);
        else if (k === 'rereads') r = (a.rereads || []).length - (b.rereads || []).length;
        else {
            r = lastRead(a).localeCompare(lastRead(b));
            if (!r) return byNewestCreated(a, b);
        }
        return sort.dir === 'asc' ? r : -r;
    });
    return list;
}

function renderFics() {
    const list = visibleFics();
    $('fics').innerHTML = list.length ? list.map(card).join('')
        : '<div class="empty">No fanfics match. Add one or loosen the filters.</div>';
}

function card(f) {
    const reads = f.rereads || [];
    const showBar = ['Read', 'Reading', 'Paused', 'DNF'].includes(f.status);
    const p = pct(f);
    return `<article class="fic-card" data-id="${f.id}">
    <div class="fic-head">
      <div><h3 class="fic-title">${esc(f.title)}</h3>${f.explicit ? '<span class="badge">E</span>' : ''}
        <div class="fic-author">by ${esc(f.author)}</div></div>
      <div class="fic-links"><a href="${esc(f.link)}" target="_blank" rel="noopener noreferrer" aria-label="Open on AO3" title="Open on AO3">🔗</a>
        <button class="btn-edit">Edit</button><button class="btn-del">Delete</button></div>
    </div>
    ${f.summary ? `<p class="fic-summary">${esc(f.summary)}</p><button class="more">More</button>` : ''}
    ${f.review ? `<div><strong>My review</strong><p class="fic-summary">${esc(f.review)}</p><button class="more" type="button">More</button></div>` : ''}
    ${(f.tags || []).length ? `<div class="fic-tags">${f.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
    ${showBar ? `<div class="tiny"><i><b style="width:${p}%"></b></i><span>${p}% read</span></div>` : ''}
    <div class="fic-details">
      ${ships.includes(f.ship) ? '' : `<div><span>Ship:</span> ${esc(f.ship)}</div>`}
      <div><span>Words:</span> ${(f.word_count || 0).toLocaleString()}</div>
      <div><span>Rating:</span> ${esc(f.rating)}</div>
      <div><span>Status:</span> ${esc(f.status)}</div>
      <div><span>Read:</span> ${esc(f.date_read || 'N/A')}</div>
    </div>
    <div class="reread"><button class="btn primary btn-reread">Reread today</button>
      <div><strong>${reads.length + 1}</strong> reads total${reads.length ? ` (Last: ${esc(lastRead(f))})` : ''}</div></div>
    </article>`;
}

// ===== SAVING =====
async function save(id, patch) {
    const { error } = await sb.from('fanfics').update(patch).eq('id', id);
    if (error) { toast('Save failed: ' + error.message, true); renderFics(); return false; }
    Object.assign(fics.find(f => f.id === id), patch);
    return true;
}

async function onListClick(e) {
    const c = e.target.closest('.fic-card'); if (!c) return;
    const f = fics.find(x => String(x.id) === c.dataset.id);
    if (e.target.classList.contains('btn-edit')) openModal(f);
    else if (e.target.classList.contains('btn-del')) {
        if (!confirm(`Delete "${f.title}"?`)) return;
        const { error } = await sb.from('fanfics').delete().eq('id', f.id);
        if (error) return toast('Delete failed: ' + error.message, true);
        fics = fics.filter(x => x.id !== f.id); renderFics(); toast('Deleted');
    } else if (e.target.classList.contains('btn-reread')) {
        if (await save(f.id, { rereads: [...(f.rereads || []), today()] })) { renderFics(); toast('Reread logged for today'); }
    } else if (e.target.classList.contains('more')) {
        const s = e.target.previousElementSibling; s.classList.toggle('open');
        e.target.textContent = s.classList.contains('open') ? 'Less' : 'More';
    }
}

// ===== FILTERS =====
function resetFilters() {
    ['search-input', 'status-filter', 'rating-filter', 'explicit-filter'].forEach(i => $(i).value = '');
    tagSel = []; renderTagFilter(); sort = { by: 'date_read', dir: 'desc' }; $('sort-by').value = 'date_read'; updateDirBtn();
}
function updateDirBtn() {
    const text = ['title', 'author'].includes(sort.by);
    $('sort-dir-btn').textContent = sort.dir === 'asc' ? (text ? 'A to Z' : sort.by === 'date_read' ? 'Oldest first' : 'Lowest first')
        : (text ? 'Z to A' : sort.by === 'date_read' ? 'Newest first' : 'Highest first');
}
function renderTagFilter() {
    $('tf-pills').innerHTML = tagSel.map(t => `<span class="pill">${esc(t)}<button type="button" data-t="${esc(t)}" aria-label="Remove ${esc(t)}">&times;</button></span>`).join('');
    const q = $('tf-input').value.trim().toLowerCase(), box = $('tf-suggest');
    const opts = q ? tagPool().filter(t => !tagSel.includes(t) && t.toLowerCase().includes(q)) : [];
    box.innerHTML = opts.map(t => `<button type="button" data-t="${esc(t)}">${esc(t)}</button>`).join('');
    box.style.display = opts.length ? 'block' : 'none';
}

// ===== MODAL =====
function openModal(f, ship) {
    editingId = f ? f.id : null;
    $('modal-title').textContent = f ? 'Edit fanfic' : 'Add fanfic';
    $('modal-ao3-btn').hidden = !f;
    $('ship-list').innerHTML = [...new Set([...ships, ...fics.map(x => x.ship)])].map(s => `<option value="${esc(s)}">`).join('');
    $('fic-form').reset();
    $('f-ship').value = f ? f.ship : (ship && ship !== 'Misc' && ship !== 'dashboard' ? ship : '');
    $('f-title').value = f?.title || ''; $('f-link').value = f?.link || ''; $('f-author').value = f?.author || '';
    $('f-summary').value = f?.summary || ''; $('f-words').value = f?.word_count || ''; formPartialWords = f?.words_read || 0;
    $('f-review').value = f?.review || '';
    $('f-rating').value = f?.rating || 'N/A'; $('f-status').value = f?.status || 'Read';
    $('f-date').value = f ? (f.date_read || '') : today(); $('f-explicit').checked = !!f?.explicit;
    formTags = [...(f?.tags || [])]; formRereads = [...(f?.rereads || [])];
    $('rereads-sec').hidden = !f; $('tag-search').value = '';
    checkDuplicate();
    syncProg('words'); renderRereads(); renderModalTags(); $('modal').classList.add('active');
}
function syncProg(src) {
    const total = parseInt($('f-words').value) || 0;
    const isRead = $('f-status').value === 'Read';
    for (const id of ['f-range', 'f-pct', 'f-wordsread']) $(id).disabled = isRead;
    if (isRead) {
        $('f-range').value = 100;
        $('f-pct').value = 100;
        $('f-wordsread').value = total;
        return;
    }

    let words = src === 'wordsread' ? parseInt($('f-wordsread').value) || 0 : formPartialWords;
    let p;
    if (src === 'range') p = +$('f-range').value;
    else if (src === 'pct') p = clamp(+$('f-pct').value || 0, 0, 100);
    if (p !== undefined) words = Math.round(p / 100 * total);
    if (total) words = clamp(words, 0, total);
    p = total ? clamp(Math.round(words / total * 100), 0, 100) : (p || 0);
    formPartialWords = words;
    if (src !== 'range') $('f-range').value = p;
    if (src !== 'pct') $('f-pct').value = p;
    if (src !== 'wordsread') $('f-wordsread').value = words;
}
function resetEditorSize(formId) {
    for (const field of $(formId).querySelectorAll('textarea')) {
        field.style.removeProperty('width');
        field.style.removeProperty('height');
    }
}

function closeModal() {
    $('modal').classList.remove('active');
    resetEditorSize('fic-form');
}

function renderModalTags() {
    const q = $('tag-search').value.trim().toLowerCase();
    $('tags-box').innerHTML = tagPool().filter(t => formTags.includes(t) || t.toLowerCase().includes(q))
        .map(t => `<button type="button" class="tag-btn${formTags.includes(t) ? ' on' : ''}" data-t="${esc(t)}">${esc(t)}</button>`).join('');
}
function renderRereads() {
    $('rereads-list').innerHTML = formRereads.map((d, i) => `<div class="rr"><input type="date" value="${esc(d)}" data-i="${i}"><button type="button" class="btn ghost" data-rm="${i}">Remove</button></div>`).join('')
        || '<small>No rereads yet.</small>';
}

function normalizeLink(link) {
    const m = (link || '').match(/\/works\/(\d+)/);
    return m ? `https://archiveofourown.org/works/${m[1]}` : (link || '').trim();
}
function findDuplicateFic() {
    const link = normalizeLink($('f-link').value);
    return link ? fics.find(f => f.id !== editingId && normalizeLink(f.link) === link) : undefined;
}

function checkDuplicate() {
    const match = findDuplicateFic();
    $('dup-warning').hidden = !match;
    $('dup-details').textContent = match
        ? `This link matches “${match.title || 'Untitled'}” in ${match.ship || 'Misc'}.`
        : '';
    $('fic-form').querySelector('[type=submit]').disabled = Boolean(match);
    return match;
}

async function onSubmit(e) {
    e.preventDefault();
    if (checkDuplicate()) return;
    const status = $('f-status').value;
    const data = {
        ship: $('f-ship').value.trim(), title: $('f-title').value.trim(), link: normalizeLink($('f-link').value),
        author: $('f-author').value.trim(), summary: $('f-summary').value, review: $('f-review').value.trim(),
        word_count: parseInt($('f-words').value) || 0,
        words_read: formPartialWords, explicit: $('f-explicit').checked, tags: formTags,
        rating: $('f-rating').value, status, date_read: $('f-date').value || (status === 'Read' ? today() : null),
    };
    if (editingId) data.rereads = formRereads.filter(Boolean); else data.rereads = [];
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    if (editingId) {
        const { error } = await sb.from('fanfics').update(data).eq('id', editingId);
        btn.disabled = false;
        if (error) return toast('Save failed: ' + error.message, true);
        Object.assign(fics.find(f => f.id === editingId), data);
    } else {
        const { data: row, error } = await sb.from('fanfics').insert([data]).select().single();
        btn.disabled = false;
        if (error) return toast('Save failed: ' + error.message, true);
        fics.push(row);
    }
    const scrollY = window.scrollY;
    closeModal();
    refreshView();
    window.scrollTo({ top: scrollY, behavior: 'instant' });
    toast('Saved');
}

// ===== AO3 IMPORT =====
async function fetchFromAO3() {
    const raw = $('f-link').value.trim();
    if (!/(archiveofourown\.(org|com|net|gay)|ao3\.org)/.test(raw)) return toast('Enter a valid AO3 link first.', true);
    const url = normalizeLink(raw) + '?view_adult=true';
    const btn = $('fetch-btn'); btn.textContent = 'Fetching...'; btn.disabled = true;
    try {
        const res = await fetch(`${SUPABASE_URL}/functions/v1/fetch-ao3?url=${encodeURIComponent(url)}`, {
            headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        });
        const body = await res.text();
        if (!res.ok) {
            let msg = res.status === 429 ? 'AO3 is rate limiting requests. Wait a minute or paste the page source.' : `AO3 returned ${res.status}.`;
            try { msg = JSON.parse(body).error || msg; } catch { }
            throw new Error(msg);
        }
        applyParsed(parseAO3(body));
    } catch (err) { toast(err.message + ' Try pasting the page source.', true); }
    finally { btn.textContent = 'Fetch from AO3'; btn.disabled = false; }
}

function parseAO3(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const title = doc.querySelector('.preface h2.title')?.textContent.trim();
    if (!title) return { error: /adult content|proceed/i.test(doc.body?.textContent || '') ? 'AO3 showed its adult-content page. Paste the source from a logged-in browser instead.' : 'No work found in that page.' };
    const list = sel => [...doc.querySelectorAll(sel)].map(a => a.textContent.trim());
    const sum = doc.querySelector('.preface .summary blockquote');
    return {
        title, author: list('.preface a[rel="author"]').join(', ') || 'Anonymous',
        summary: sum ? [...sum.querySelectorAll('p')].map(p => p.textContent.trim()).join('\n\n') || sum.textContent.trim() : '',
        words: parseInt((doc.querySelector('dd.words')?.textContent || '').replace(/,/g, '')) || 0,
        rating: doc.querySelector('dd.rating')?.textContent.trim() || '', freeform: list('dd.freeform a.tag'),
        link: doc.querySelector('link[rel="canonical"]')?.href || doc.querySelector('meta[property="og:url"]')?.content || '',
    };
}

function applyParsed(d, fromSource) {
    if (d.error) return toast(d.error, true);
    $('f-title').value = d.title; $('f-author').value = d.author; $('f-summary').value = d.summary; $('f-words').value = d.words;
    if (/explicit/i.test(d.rating)) $('f-explicit').checked = true;
    const pool = tagPool();
    d.freeform.forEach(t => { const m = pool.find(p => p.toLowerCase() === t.toLowerCase()); if (m && !formTags.includes(m)) formTags.push(m); });
    renderModalTags();
    if (fromSource && !$('f-link').value.trim()) {
        const m = d.link.match(/\/works\/(\d+)/);
        if (m) { $('f-link').value = normalizeLink(d.link); checkDuplicate(); }
    }
    toast('Details filled in. Check them, then save.');
}

function parseSource() {
    const html = $('f-source').value.trim();
    if (!html) return toast('Paste the AO3 page source first.', true);
    const d = parseAO3(html);
    if (!d.error && !d.link) { const m = html.match(/\/works\/(\d+)/); if (m) d.link = `https://archiveofourown.org/works/${m[1]}`; }
    applyParsed(d, true);
}

// ===== SETTINGS =====
function renderManageShips() {
    const tabs = ships.map((ship, index) => `<form class="tag-row ship-row" data-index="${index}">
        <input value="${esc(ship)}" aria-label="Ship name" required>
        <button class="btn primary" type="submit">Save</button>
        <button class="btn secondary ship-delete" type="button" aria-label="Remove ship tab">Delete</button>
    </form>`).join('');
    const untabbed = [...new Set(fics.map(fic => fic.ship))]
        .filter(ship => ship && !ships.includes(ship))
        .sort((a, b) => a.localeCompare(b));
    const libraryShips = untabbed.map(ship => `<div class="tag-row ship-row">
        <span>${esc(ship)}</span>
        <button class="btn secondary" type="button" data-add-ship="${esc(ship)}">Add tab</button>
    </div>`).join('');
    $('ships-list').innerHTML = tabs + (libraryShips ? `<h3 class="untabbed-ships-heading">Ships without tabs</h3>${libraryShips}` : '');
}

function updateShipTabs(nextShips) {
    ships = nextShips;
    try {
        localStorage.setItem('shipTabs', JSON.stringify(ships));
    } catch {
        toast('Ship tabs changed for this session. Browser storage is unavailable.', true);
    }
    buildNav();
    renderManageShips();
}

function validShipName(name, current) {
    if (!name) return false;
    const reserved = ['dashboard', 'manage-tags', 'misc'];
    if (reserved.includes(name.toLowerCase()) || ships.some(ship => ship !== current && ship.toLowerCase() === name.toLowerCase())) {
        toast('Choose a ship name that is not already used by a tab.', true);
        return false;
    }
    return true;
}

function renderManageTags() {
    $('tags-list').innerHTML = tagPool().map(t => `<div class="tag-row" data-t="${esc(t)}"><input value="${esc(t)}" aria-label="Tag name">
        <button class="btn primary t-save">Save</button><button class="btn secondary t-del">Delete</button></div>`).join('');
}
async function rewriteTag(oldT, newT) {
    const hits = fics.filter(f => (f.tags || []).includes(oldT));
    const results = await Promise.all(hits.map(f => {
        const tags = [...new Set((f.tags || []).map(t => t === oldT ? newT : t).filter(t => t !== null && t !== undefined))].filter(Boolean);
        return sb.from('fanfics').update({ tags }).eq('id', f.id).then(r => ({ r, f, tags }));
    }));
    const failed = results.find(x => x.r.error);
    results.filter(x => !x.r.error).forEach(x => x.f.tags = x.tags);
    if (failed) toast('Some fics failed to update: ' + failed.r.error.message, true);
    return !failed;
}
async function onTagClick(e) {
    const row = e.target.closest('.tag-row'); if (!row) return;
    const oldT = row.dataset.t;
    if (e.target.classList.contains('t-save')) {
        const newT = row.querySelector('input').value.trim();
        if (!newT || newT === oldT) return;
        const exists = tagPool().includes(newT);
        if (exists && !confirm(`"${newT}" already exists. Merge "${oldT}" into it?`)) return;
        if (await rewriteTag(oldT, newT)) { setCustomTags([...new Set(getCustomTags().map(t => t === oldT ? newT : t))]); renderManageTags(); toast('Tag updated'); }
    } else if (e.target.classList.contains('t-del')) {
        if (!confirm(`Remove "${oldT}" from all fics?`)) return;
        if (await rewriteTag(oldT, '')) { setCustomTags(getCustomTags().filter(t => t !== oldT)); renderManageTags(); toast('Tag deleted'); }
    }
}

// ===== EVENTS =====
function bindEvents() {
    $('nav').addEventListener('click', e => { const p = e.target.dataset.page; if (p) (lib === 'books' ? goBooks(p) : go(p)); });
    $('settings-btn').addEventListener('click', () => go('manage-tags'));
    $('add-ship-btn').addEventListener('click', () => {
        const name = (prompt('New ship name:') || '').trim();
        if (validShipName(name)) updateShipTabs([...ships, name]);
    });
    $('ships-list').addEventListener('submit', async e => {
        e.preventDefault();
        const row = e.target;
        const oldName = ships[Number(row.dataset.index)];
        const name = row.querySelector('input').value.trim();
        if (name === oldName || !validShipName(name, oldName)) return;
        if (!confirm(`Rename "${oldName}" to "${name}"? This updates the ship name on all fanfics assigned to "${oldName}".`)) return;

        $('add-ship-btn').disabled = true;
        const controls = [...$('ships-list').querySelectorAll('input, button')];
        controls.forEach(control => control.disabled = true);
        try {
            const { error } = await sb.from('fanfics').update({ ship: name }).eq('ship', oldName);
            if (error) throw error;
            fics.forEach(fic => { if (fic.ship === oldName) fic.ship = name; });
            updateShipTabs(ships.map(ship => ship === oldName ? name : ship));
            if (page === oldName) go(name);
            else if (page !== 'manage-tags') go(page);
        } catch (error) {
            toast('Could not rename ship: ' + error.message, true);
        } finally {
            $('add-ship-btn').disabled = false;
            controls.forEach(control => control.disabled = false);
        }
    });
    $('ships-list').addEventListener('click', e => {
        const name = e.target.dataset.addShip;
        if (name !== undefined) {
            if (validShipName(name)) updateShipTabs([...ships, name]);
            return;
        }
        if (!e.target.classList.contains('ship-delete')) return;
        const index = Number(e.target.closest('.ship-row').dataset.index);
        if (!confirm(`Remove the "${ships[index]}" tab? Its fanfics will keep their ship name and appear under Misc.`)) return;
        updateShipTabs(ships.filter((_, i) => i !== index));
    });
    $('dashboard-page').addEventListener('click', e => {
        const title = e.target.closest('[data-edit-fic]');
        if (!title) return;
        const fic = fics.find(f => String(f.id) === title.dataset.editFic);
        if (fic) openModal(fic);
    });
    $('add-fic-btn').addEventListener('click', () => openModal());
    $('add-ship-fic-btn').addEventListener('click', () => openModal(null, page));
    $('close-modal').addEventListener('click', closeModal); $('cancel-btn').addEventListener('click', closeModal);
    $('modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
    $('fic-form').addEventListener('submit', onSubmit);
    $('fetch-btn').addEventListener('click', fetchFromAO3);
    $('parse-btn').addEventListener('click', parseSource);
    for (const id of ['open-ao3-btn', 'modal-ao3-btn']) {
        $(id).addEventListener('click', () => {
            const link = $('f-link').value.trim();
            if (!link) return toast('Enter an AO3 link first.', true);
            window.open(link, '_blank', 'noopener');
        });
    }
    $('f-link').addEventListener('input', checkDuplicate);
    $('dup-open').addEventListener('click', () => {
        const match = checkDuplicate();
        if (match) openModal(match);
    });
    $('f-range').addEventListener('input', () => syncProg('range'));
    $('f-pct').addEventListener('input', () => syncProg('pct'));
    $('f-wordsread').addEventListener('input', () => syncProg('wordsread'));
    $('f-words').addEventListener('input', () => syncProg('words'));
    $('f-status').addEventListener('change', () => syncProg('status'));

    const rerender = () => renderFics();
    $('search-input').addEventListener('input', debounce(rerender, 200));
    ['status-filter', 'rating-filter', 'explicit-filter'].forEach(i => $(i).addEventListener('change', rerender));
    $('sort-by').addEventListener('change', e => {
        sort.by = e.target.value; sort.dir = ['title', 'author'].includes(sort.by) ? 'asc' : 'desc'; updateDirBtn(); renderFics();
    });
    $('sort-dir-btn').addEventListener('click', () => { sort.dir = sort.dir === 'asc' ? 'desc' : 'asc'; updateDirBtn(); renderFics(); });

    $('tf-input').addEventListener('input', renderTagFilter);
    $('tf-suggest').addEventListener('click', e => { const t = e.target.dataset.t; if (t) { tagSel.push(t); $('tf-input').value = ''; renderTagFilter(); renderFics(); } });
    $('tf-pills').addEventListener('click', e => { const t = e.target.dataset.t; if (t) { tagSel = tagSel.filter(x => x !== t); renderTagFilter(); renderFics(); } });

    $('tag-search').addEventListener('input', renderModalTags);
    $('tag-search').addEventListener('keydown', e => {
        if (e.key !== 'Enter') return; e.preventDefault();
        const t = e.target.value.trim(); if (!t) return;
        const existing = tagPool().find(p => p.toLowerCase() === t.toLowerCase()) || t;
        if (!tagPool().includes(existing)) setCustomTags([...getCustomTags(), existing]);
        if (!formTags.includes(existing)) formTags.push(existing);
        e.target.value = ''; renderModalTags();
    });
    $('tags-box').addEventListener('click', e => {
        const t = e.target.dataset.t; if (!t) return;
        formTags = formTags.includes(t) ? formTags.filter(x => x !== t) : [...formTags, t]; renderModalTags();
    });
    $('add-reread-btn').addEventListener('click', () => { formRereads.push(today()); renderRereads(); });
    $('rereads-list').addEventListener('input', e => { if (e.target.dataset.i !== undefined) formRereads[+e.target.dataset.i] = e.target.value; });
    $('rereads-list').addEventListener('click', e => { if (e.target.dataset.rm !== undefined) { formRereads.splice(+e.target.dataset.rm, 1); renderRereads(); } });

    const list = $('fics');
    list.addEventListener('click', onListClick);

    $('add-new-tag-btn').addEventListener('click', () => {
        const t = (prompt('New tag name:') || '').trim(); if (!t) return;
        if (tagPool().some(p => p.toLowerCase() === t.toLowerCase())) return toast('That tag already exists.', true);
        setCustomTags([...getCustomTags(), t]); renderManageTags();
    });
    $('tags-list').addEventListener('click', onTagClick);
}
