// ===== BOOKS + OVERVIEW (loaded after app.js; shares its helpers, Supabase client and fics) =====
const BOOK_GENRES = ['Fantasy', 'Sci-Fi', 'Romance', 'Mystery', 'Non-fiction', 'Classics'];
let lib = 'overview';          // 'overview' | 'fics' | 'books'
let bpage = 'dashboard';       // 'dashboard' | 'library'
let books = [], editingBookId = null, bookFormTags = [];
let bookFormProgressUnit = 'pages';
let goodreadsRequest;
let bsort = { by: 'date_read', dir: 'desc' };

const estimateBookAmount = (amount, total, otherTotal) => Math.round(clamp(amount / total, 0, 1) * otherTotal);
const canEstimateBookProgress = b => ['Reading', 'Paused', 'DNF'].includes(b.status) && b.page_count > 0 && b.word_count > 0;
function bPages(b) {
    if (b.status === 'Read') return b.page_count || 0;
    if (b.progress_unit === 'words' && canEstimateBookProgress(b)) {
        return estimateBookAmount(b.words_read || 0, b.word_count, b.page_count);
    }
    return b.pages_read || 0;
}
function bWords(b) {
    if (b.status === 'Read') return b.word_count || 0;
    if (b.progress_unit !== 'words' && canEstimateBookProgress(b)) {
        return estimateBookAmount(b.pages_read || 0, b.page_count, b.word_count);
    }
    return b.words_read || 0;
}
const bookProgressPercent = (amount, total) => total ? clamp(Math.round(amount / total * 100), 0, 100) : 0;
function bPct(b) {
    if (b.status === 'Read') return 100;
    return b.progress_unit === 'words' ? bookProgressPercent(bWords(b), b.word_count)
        : bookProgressPercent(bPages(b), b.page_count);
}
const genrePool = () => [...new Set([...BOOK_GENRES, ...books.flatMap(b => b.categories || [])])]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
const compact = n => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const tile = (l, v) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;
const emptyMsg = t => `<div class="empty">${t}</div>`;

const ficItem = f => ({ kind: 'Fic', id: f.id, title: f.title, sub: f.ship, status: f.status, p: pct(f), date: f.date_read || '', created_at: f.created_at });
const bookItem = b => ({ kind: 'Book', id: b.id, title: b.title, sub: b.author, status: b.status, p: bPct(b), date: b.date_read || '', created_at: b.created_at });
const allItems = () => [...fics.map(ficItem), ...books.map(bookItem)];
const kindTag = i => `<span class="kind ${i.kind.toLowerCase()}">${i.kind}</span>`;
const itemTitle = i => `<button type="button" class="mini-title" data-open="${i.kind}:${esc(i.id)}">${esc(i.title || 'Untitled')}</button>`;
const byDateDesc = (a, b) => b.date.localeCompare(a.date) || byNewestCreated(a, b);

// ===== DATA =====
async function loadBooks() {
    const { data, error } = await sb.from('books').select('*');
    if (error) { books = []; return toast('Could not load books. Have you created the books table? ' + error.message, true); }
    books = data || [];
}

// ===== NAVIGATION =====
function syncLibUI() {
    document.body.dataset.lib = lib;
    document.querySelectorAll('#lib-nav button').forEach(b => b.classList.toggle('active', b.dataset.lib === lib));
    buildNav();
}
function showLib(l) {
    lib = l; syncLibUI();
    ['overview-page', 'dashboard-page', 'ship-page', 'manage-tags-page', 'books-dashboard-page', 'books-page']
        .forEach(id => $(id).classList.remove('active'));
    if (l === 'overview') { $('overview-page').classList.add('active'); renderOverview(); }
    else if (l === 'books') goBooks(bpage);
    else go(page);
}
function goBooks(p) {
    bpage = p;
    ['overview-page', 'dashboard-page', 'ship-page', 'manage-tags-page'].forEach(id => $(id).classList.remove('active'));
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.page === p));
    $('books-dashboard-page').classList.toggle('active', p === 'dashboard');
    $('books-page').classList.toggle('active', p === 'library');
    if (p === 'dashboard') renderBooksDash(); else renderBooks();
}
function refreshView() {
    if (lib === 'overview') renderOverview();
    else if (lib === 'books') goBooks(bpage);
    else if (page === 'dashboard' || page === 'manage-tags') go(page);
    else renderFics();
}

// ===== OVERVIEW =====
function renderOverview() {
    const thisYear = $('ov-this-year').getAttribute('aria-pressed') === 'true';
    const now = new Date();
    const yearStart = `${now.getFullYear()}-01-01`;
    const yearEnd = today();
    const inRange = date => !thisYear || (date >= yearStart && date <= yearEnd);
    const ficStats = thisYear ? fics.filter(f => inRange(f.date_read) || (f.rereads || []).some(inRange)) : fics;
    const bookStats = thisYear ? books.filter(b => inRange(b.date_read)) : books;
    const wordEntries = [...fanficWordEntries(), ...bookWordEntries()].filter(entry => inRange(entry.date));
    const n = (list, s) => list.filter(x => x.status === s).length;
    const words = thisYear ? wordEntries.reduce((sum, entry) => sum + (Number(entry.words) || 0), 0)
        : fics.reduce((sum, f) => sum + (Number(wordsRead(f)) || 0), 0)
          + books.reduce((sum, b) => sum + Number(bWords(b)), 0);
    const favs = [...ficStats, ...bookStats].filter(x => x.rating === 'Favorite').length;
    $('ov-stats').innerHTML = [
        ['Reading now', n(fics, 'Reading') + n(books, 'Reading')], ['Fics read', n(ficStats, 'Read')], ['Books read', n(bookStats, 'Read')],
        ['Favorites', favs], ['Words read', compact(words)],
    ].map(([l, v]) => tile(l, v)).join('');

    const items = allItems();
    const reading = items.filter(i => i.status === 'Reading').sort(byDateDesc);
    $('ov-reading').innerHTML = reading.length ? reading.map(i => `<div class="mini"><div>${itemTitle(i)}${kindTag(i)}<br><small>${esc(i.sub)}</small>
        <div class="mini-bar"><i style="width:${i.p}%"></i></div></div><small>${i.p}%</small></div>`).join('')
        : emptyMsg('Nothing in progress. Set a fic or book to Reading to see it here.');
    const recent = items.filter(i => i.status === 'Read' && i.date && inRange(i.date)).sort(byDateDesc).slice(0, 8);
    $('ov-recent').innerHTML = recent.length ? recent.map(i => `<div class="mini"><div>${itemTitle(i)}${kindTag(i)}<br><small>${esc(i.sub)}</small></div><small>${esc(i.date)}</small></div>`).join('')
        : emptyMsg('Nothing finished yet.');
    renderMonthlyWordBars('ov-months', wordEntries, now, true, thisYear ? now.getMonth() + 1 : 12);
}

function bookWordEntries() {
    return books.filter(book => book.status === 'Read' && book.date_read)
        .map(book => ({ date: book.date_read, words: bWords(book), kind: 'book' }));
}

// ===== BOOKS DASHBOARD =====
function renderBooksDash() {
    const by = s => books.filter(b => b.status === s).length;
    $('bk-stats').innerHTML = [
        ['Total books', books.length], ['Read', by('Read')], ['To read', by('To Read')],
        ['Favorites', books.filter(b => b.rating === 'Favorite').length], ['Pages read', compact(books.reduce((s, b) => s + bPages(b), 0))],
    ].map(([l, v]) => tile(l, v)).join('');
    $('bk-total-words').textContent = books.reduce((sum, book) => sum + Number(bWords(book)), 0).toLocaleString();
    const longest = books.filter(book => book.word_count > 0)
        .sort((a, b) => b.word_count - a.word_count || a.title.localeCompare(b.title))
        .slice(0, 3);
    $('bk-longest').hidden = longest.length === 0;
    $('bk-longest-list').innerHTML = longest.map(book =>
        `<li>${itemTitle(bookItem(book))}<strong>${Number(book.word_count).toLocaleString()}</strong></li>`
    ).join('');
    renderMonthlyWordBars('bk-monthly-words', bookWordEntries());

    const reading = books.filter(b => b.status === 'Reading').sort((a, b) => (b.date_started || '').localeCompare(a.date_started || ''));
    $('bk-reading').innerHTML = reading.length ? reading.map(b => {
        const i = bookItem(b);
        return `<div class="mini"><div>${itemTitle(i)}<br><small>${esc(b.author)}</small><div class="mini-bar"><i style="width:${i.p}%"></i></div></div><small>${i.p}%</small></div>`;
    }).join('')
        : emptyMsg('Nothing in progress. Set a book to Reading to track it here.');
    const want = books.filter(b => b.status === 'To Read').sort((a, b) => (a.title || '').localeCompare(b.title || '')).slice(0, 10);
    $('bk-want').innerHTML = want.length ? want.map(b => `<div class="mini">${itemTitle(bookItem(b))}<small>${esc(b.author)}</small></div>`).join('')
        : emptyMsg('Your want-to-read list is empty.');
    const recent = books.filter(b => b.status === 'Read' && b.date_read)
        .sort((a, b) => b.date_read.localeCompare(a.date_read) || byNewestCreated(a, b))
        .slice(0, Math.max(3, reading.length));
    $('bk-recent').innerHTML = recent.length ? recent.map(b => `<div class="mini">${itemTitle(bookItem(b))}<small>${esc(b.rating !== 'N/A' ? b.rating + ' · ' : '')}${esc(b.date_read)}</small></div>`).join('')
        : emptyMsg('No finished books yet.');
}

// ===== BOOKS LIBRARY =====
function visibleBooks() {
    let list = [...books];
    const q = $('bf-search').value.trim().toLowerCase(), st = $('bf-status').value, rt = $('bf-rating').value, g = $('bf-genre').value;
    if (q) list = list.filter(b => (b.title || '').toLowerCase().includes(q) || (b.author || '').toLowerCase().includes(q));
    if (st) list = list.filter(b => b.status === st);
    if (rt) list = list.filter(b => b.rating === rt);
    if (g) list = list.filter(b => (b.categories || []).includes(g));
    const k = bsort.by;
    list.sort((a, b) => {
        let r;
        if (k === 'title' || k === 'author') r = (a[k] || '').localeCompare(b[k] || '');
        else if (k === 'page_count') r = (a.page_count || 0) - (b.page_count || 0);
        else if (k === 'rating') r = (RANK[a.rating] ?? 0) - (RANK[b.rating] ?? 0);
        else {
            r = (a.date_read || '').localeCompare(b.date_read || '');
            if (!r) return byNewestCreated(a, b);
        }
        return bsort.dir === 'asc' ? r : -r;
    });
    return list;
}
function renderBooks() {
    const cur = $('bf-genre').value;
    $('bf-genre').innerHTML = '<option value="">All categories</option>' + genrePool().map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('');
    $('bf-genre').value = cur;
    const list = visibleBooks();
    $('bf-title').textContent = `Filters & sort (${list.length})`;
    const text = ['title', 'author'].includes(bsort.by);
    $('bf-dir').textContent = bsort.dir === 'asc' ? (text ? 'A to Z' : bsort.by === 'date_read' ? 'Oldest first' : 'Lowest first')
        : (text ? 'Z to A' : bsort.by === 'date_read' ? 'Newest first' : 'Highest first');
    $('books').innerHTML = list.length ? list.map(bookCard).join('') : emptyMsg('No books match. Add one or loosen the filters.');
}
function bookCard(b) {
    const p = bPct(b), cats = b.categories || [];
    return `<article class="fic-card" data-bid="${esc(b.id)}">
    <div class="fic-head"><div><h3 class="fic-title">${esc(b.title)}</h3><div class="fic-author">by ${esc(b.author)}</div></div>
        <div class="fic-links"><button class="btn-edit">Edit</button><button class="btn-del">Delete</button></div></div>
    ${b.summary ? `<div><strong>Summary</strong><p class="fic-summary">${esc(b.summary)}</p><button class="more" type="button">More</button></div>` : ''}
    ${b.review ? `<div><strong>My review</strong><p class="fic-summary">${esc(b.review)}</p><button class="more" type="button">More</button></div>` : ''}
    ${cats.length ? `<div class="fic-tags">${cats.map(c => `<span class="tag">${esc(c)}</span>`).join('')}</div>` : ''}
    ${['Read', 'Reading', 'Paused', 'DNF'].includes(b.status) ? `<div class="tiny"><i><b style="width:${p}%"></b></i><span>${p}% read</span></div>` : ''}
    <div class="fic-details">
      <div><span>Pages:</span> ${(b.page_count || 0).toLocaleString()}</div>
      ${b.word_count ? `<div><span>Words:</span> ${b.word_count.toLocaleString()}</div>` : ''}
      <div><span>Rating:</span> ${esc(b.rating)}</div>
      <div><span>Status:</span> ${esc(b.status)}</div>
      <div><span>Date read:</span> ${esc(b.date_read || 'N/A')}</div>
    </div></article>`;
}

// ===== BOOK MODAL =====
function openBookModal(b) {
    goodreadsRequest?.abort();
    editingBookId = b ? b.id : null;
    $('bk-modal-title').textContent = b ? 'Edit book' : 'Add book';
    $('book-form').reset();
    $('bk-title').value = b?.title || ''; $('bk-author').value = b?.author || '';
    $('bk-summary').value = b?.summary || '';
    $('bk-pages').value = b?.page_count || ''; $('bk-pagesread').value = b?.pages_read || 0;
    $('bk-words').value = b?.word_count || ''; $('bk-wordsread').value = b?.words_read || 0;
    bookFormProgressUnit = b?.progress_unit || 'pages';
    $('bk-progress-unit').value = bookFormProgressUnit;
    $('bk-rating').value = b?.rating || 'N/A'; $('bk-status').value = b?.status || 'Read';
    $('bk-date').value = b ? (b.date_read || '') : today();
    $('bk-reading-method').value = b ? (b.reading_method || '') : 'listened';
    $('bk-owned').value = !b ? 'no' : b.owned == null ? '' : b.owned ? 'yes' : 'no';
    $('bk-review').value = b?.review || ''; $('bk-tag-search').value = '';
    bookFormTags = [...(b?.categories || [])];
    syncBookProg(); renderBookTags(); $('book-modal').classList.add('active');
}
function closeBookModal() {
    goodreadsRequest?.abort();
    $('book-modal').classList.remove('active');
    resetEditorSize('book-form');
}
function changeBookProgressUnit() {
    const unit = $('bk-progress-unit').value;
    const previousTotal = Number($('bk-' + bookFormProgressUnit).value);
    const total = Number($('bk-' + unit).value);
    if (unit !== bookFormProgressUnit && previousTotal > 0 && total > 0) {
        const amount = Number($('bk-' + bookFormProgressUnit + 'read').value);
        $('bk-' + unit + 'read').value = estimateBookAmount(amount, previousTotal, total);
    }
    bookFormProgressUnit = unit;
    syncBookProg();
}
function syncBookProg(src) {
    const unit = $('bk-progress-unit').value;
    const total = Number($('bk-' + unit).value) || 0;
    const finished = $('bk-status').value === 'Read';
    const slider = $('bk-range');
    const percentInput = $('bk-pct');
    const enteredPercent = src === 'range' ? Number(slider.value)
        : src === 'pct' ? clamp(Number(percentInput.value), 0, 100) : null;
    for (const option of ['pages', 'words']) {
        const input = $('bk-' + option + 'read');
        const optionTotal = Number($('bk-' + option).value) || 0;
        const active = option === unit;
        $('bk-' + option + 'read-label').hidden = !active;
        input.disabled = !active || finished;
        input.max = optionTotal || '';
        if (finished) input.value = optionTotal;
        else if (active && total && enteredPercent !== null) input.value = Math.round(enteredPercent / 100 * total);
        else if (optionTotal && Number(input.value) > optionTotal) input.value = optionTotal;
    }
    slider.disabled = percentInput.disabled = finished || !total;
    const percent = finished ? 100 : enteredPercent
        ?? bookProgressPercent(Number($('bk-' + unit + 'read').value), total);
    if (src !== 'range') slider.value = percent;
    if (src !== 'pct') percentInput.value = percent;
    const otherUnit = unit === 'pages' ? 'words' : 'pages';
    const otherTotal = Number($('bk-' + otherUnit).value) || 0;
    const estimate = $('bk-progress-estimate');
    estimate.hidden = !total || !otherTotal;
    if (!estimate.hidden) {
        const amount = Number($('bk-' + unit + 'read').value) || 0;
        const converted = finished ? otherTotal : estimateBookAmount(amount, total, otherTotal);
        const label = converted === 1 ? otherUnit.slice(0, -1) : otherUnit;
        estimate.textContent = `≈ ${converted.toLocaleString()} ${label} read`;
    }
}
function renderBookTags() {
    const q = $('bk-tag-search').value.trim().toLowerCase();
    $('bk-tags-box').innerHTML = genrePool().concat(bookFormTags.filter(t => !genrePool().includes(t)))
        .filter(t => bookFormTags.includes(t) || t.toLowerCase().includes(q))
        .map(t => `<button type="button" class="tag-btn${bookFormTags.includes(t) ? ' on' : ''}" data-t="${esc(t)}">${esc(t)}</button>`).join('');
}

function parseGoodreads(html) {
    const source = document.createElement('template');
    source.innerHTML = html;
    function readJson(script) {
        try { return JSON.parse(script?.textContent); } catch { return null; }
    }
    const state = readJson(source.content.querySelector('#__NEXT_DATA__'))?.props?.pageProps?.apolloState;
    const bookQuery = Object.entries(state?.ROOT_QUERY || {}).find(([key]) => key.startsWith('getBookByLegacyId('));
    const book = state?.[bookQuery?.[1]?.__ref];
    const contributor = state?.[book?.primaryContributorEdge?.node?.__ref];
    const structured = [...source.content.querySelectorAll('script[type="application/ld+json"]')]
        .map(readJson).flatMap(data => data?.['@graph'] || data || [])
        .find(data => [data?.['@type']].flat().includes('Book'));
    const title = book?.title || structured?.name;
    const author = contributor?.name || [structured?.author].flat()
        .map(person => typeof person === 'string' ? person : person?.name).filter(Boolean).join(', ');
    if (!title || !author) throw new Error('No Goodreads book found. Copy the full source from the book page.');

    const description = document.createElement('template');
    description.innerHTML = (book?.description || structured?.description || '').replace(/<br\s*\/?\s*>/gi, '\n');
    return {
        title, author,
        summary: description.content.textContent.trim(),
        pages: Number(book?.details?.numPages || structured?.numberOfPages) || 0,
        categories: (book?.bookGenres || []).map(entry => entry.genre?.name).filter(Boolean),
    };
}

function importGoodreads(html) {
    const book = parseGoodreads(html);
    $('bk-title').value = book.title;
    $('bk-author').value = book.author;
    if (book.summary) $('bk-summary').value = book.summary;
    if (book.pages) $('bk-pages').value = book.pages;
    const known = new Set(bookFormTags.map(tag => tag.toLowerCase()));
    for (const category of book.categories) {
        const key = category.toLowerCase();
        if (!known.has(key)) bookFormTags.push(category);
        known.add(key);
    }
    syncBookProg();
    renderBookTags();
    toast('Book details imported');
}

async function fetchGoodreads() {
    let url;
    try { url = new URL($('bk-goodreads-link').value.trim()); } catch { }
    if (url?.protocol !== 'https:' || !['www.goodreads.com', 'goodreads.com'].includes(url.host)
        || !/^\/book\/show\/\d+(?:[.-][\w.-]+)?\/?$/.test(url.pathname)) {
        return toast('Enter a Goodreads book link first.', true);
    }
    const request = new AbortController();
    goodreadsRequest = request;
    const button = $('bk-goodreads-fetch');
    button.disabled = true;
    button.textContent = 'Fetching…';
    try {
        const response = await fetch(`${SUPABASE_URL}/functions/v1/fetch-goodreads?path=${encodeURIComponent(url.pathname)}`, {
            headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
            signal: request.signal,
        });
        if (!response.ok) throw new Error('Goodreads could not be fetched.');
        const html = await response.text();
        if (!request.signal.aborted) importGoodreads(html);
    } catch (error) {
        if (!request.signal.aborted) toast('Could not import from the link. Try pasting the Goodreads page source.', true);
    } finally {
        goodreadsRequest = undefined;
        button.disabled = false;
        button.textContent = 'Fetch from Goodreads';
    }
}

async function onBookSubmit(e) {
    e.preventDefault();
    const status = $('bk-status').value, pc = parseInt($('bk-pages').value) || 0;
    const ownership = $('bk-owned').value;
    const data = {
        title: $('bk-title').value.trim(), author: $('bk-author').value.trim(), page_count: pc,
        pages_read: status === 'Read' ? pc : (parseInt($('bk-pagesread').value) || 0), status, rating: $('bk-rating').value,
        word_count: Number($('bk-words').value) || 0,
        words_read: Number($('bk-wordsread').value) || 0,
        progress_unit: $('bk-progress-unit').value,
        summary: $('bk-summary').value.trim(), review: $('bk-review').value,
        categories: bookFormTags,
        date_read: $('bk-date').value || (status === 'Read' ? today() : null),
        reading_method: $('bk-reading-method').value || null,
        owned: ownership ? ownership === 'yes' : null,
    };
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    if (editingBookId) {
        const { error } = await sb.from('books').update(data).eq('id', editingBookId);
        btn.disabled = false;
        if (error) return toast('Save failed: ' + error.message, true);
        Object.assign(books.find(b => b.id === editingBookId), data);
    } else {
        const { data: row, error } = await sb.from('books').insert([data]).select().single();
        btn.disabled = false;
        if (error) return toast('Save failed: ' + error.message, true);
        books.push(row);
    }
    closeBookModal(); refreshView(); toast('Saved');
}

// ===== EVENTS =====
document.addEventListener('DOMContentLoaded', () => {
    fillSelect($('bk-status'), STATUSES); fillSelect($('bk-rating'), RATINGS);
    fillSelect($('bf-status'), STATUSES, true); fillSelect($('bf-rating'), RATINGS, true);

    $('lib-nav').addEventListener('click', e => { if (e.target.dataset.lib) showLib(e.target.dataset.lib); });
    $('ov-this-year').addEventListener('click', e => {
        const button = e.currentTarget;
        button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
        renderOverview();
    });
    $('ov-add-fic').addEventListener('click', () => openModal());
    for (const id of ['ov-add-book', 'bk-add-btn', 'bk-add-btn2']) $(id).addEventListener('click', () => openBookModal());

    const openItem = e => {
        const el = e.target.closest('[data-open]'); if (!el) return;
        const [kind, id] = el.dataset.open.split(':');
        if (kind === 'Fic') { const f = fics.find(x => String(x.id) === id); if (f) openModal(f); }
        else { const b = books.find(x => String(x.id) === id); if (b) openBookModal(b); }
    };
    for (const id of ['overview-page', 'books-dashboard-page']) $(id).addEventListener('click', openItem);

    $('bf-search').addEventListener('input', debounce(renderBooks, 200));
    ['bf-status', 'bf-rating', 'bf-genre'].forEach(i => $(i).addEventListener('change', renderBooks));
    $('bf-sort').addEventListener('change', e => { bsort.by = e.target.value; bsort.dir = ['title', 'author'].includes(bsort.by) ? 'asc' : 'desc'; renderBooks(); });
    $('bf-dir').addEventListener('click', () => { bsort.dir = bsort.dir === 'asc' ? 'desc' : 'asc'; renderBooks(); });

    $('books').addEventListener('click', async e => {
        const c = e.target.closest('.fic-card'); if (!c) return;
        const b = books.find(x => String(x.id) === c.dataset.bid);
        if (e.target.classList.contains('btn-edit')) openBookModal(b);
        else if (e.target.classList.contains('btn-del')) {
            if (!confirm(`Delete "${b.title}"?`)) return;
            const { error } = await sb.from('books').delete().eq('id', b.id);
            if (error) return toast('Delete failed: ' + error.message, true);
            books = books.filter(x => x.id !== b.id); renderBooks(); toast('Deleted');
        } else if (e.target.classList.contains('more')) {
            const s = e.target.previousElementSibling; s.classList.toggle('open');
            e.target.textContent = s.classList.contains('open') ? 'Less' : 'More';
        }
    });

    $('book-form').addEventListener('submit', onBookSubmit);
    $('bk-word-search').addEventListener('click', () => {
        const title = $('bk-title').value.trim();
        if (!title) {
            $('bk-title').focus();
            return toast('Enter a book title first.', true);
        }
        const query = new URLSearchParams({ q: title + ' word count' });
        window.open(`https://www.google.com/search?${query}`, '_blank', 'noopener,noreferrer');
    });
    $('bk-goodreads-fetch').addEventListener('click', fetchGoodreads);
    $('bk-goodreads-parse').addEventListener('click', () => {
        goodreadsRequest?.abort();
        try { importGoodreads($('bk-goodreads-source').value); }
        catch (error) { toast(error.message, true); }
    });
    $('bk-close').addEventListener('click', closeBookModal); $('bk-cancel').addEventListener('click', closeBookModal);
    $('book-modal').addEventListener('click', e => { if (e.target.id === 'book-modal') closeBookModal(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeBookModal(); });
    for (const id of ['bk-pages', 'bk-words', 'bk-pagesread', 'bk-wordsread']) {
        $(id).addEventListener('input', () => syncBookProg());
    }
    $('bk-range').addEventListener('input', () => syncBookProg('range'));
    $('bk-pct').addEventListener('input', () => syncBookProg('pct'));
    $('bk-status').addEventListener('change', () => syncBookProg());
    $('bk-progress-unit').addEventListener('change', changeBookProgressUnit);
    $('bk-tag-search').addEventListener('input', renderBookTags);
    $('bk-tag-search').addEventListener('keydown', e => {
        if (e.key !== 'Enter') return; e.preventDefault();
        const t = e.target.value.trim(); if (!t) return;
        const existing = genrePool().find(p => p.toLowerCase() === t.toLowerCase()) || t;
        if (!bookFormTags.includes(existing)) bookFormTags.push(existing);
        e.target.value = ''; renderBookTags();
    });
    $('bk-tags-box').addEventListener('click', e => {
        const t = e.target.dataset.t; if (!t) return;
        bookFormTags = bookFormTags.includes(t) ? bookFormTags.filter(x => x !== t) : [...bookFormTags, t]; renderBookTags();
    });
});
