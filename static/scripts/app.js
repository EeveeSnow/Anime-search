const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const { picks, formats, translations } = JSON.parse($('#catalog').textContent);
const ru = document.documentElement.lang === 'ru';
const t = (text) => translations[text] ?? text;
const titleOf = (item) => (ru && item.ruTitle) || item.title;
const descriptionOf = (item) => (ru && item.ruDescription) || item.description;
$('#language').onclick = () => {
  document.cookie = `lang=${ru ? 'en' : 'ru'}; Path=/; Max-Age=31536000; SameSite=Lax`;
  location.reload();
};
const design = Number(document.body.dataset.design);
const params = () => new URLSearchParams(location.search);
const keys = ['genre', 'year', 'format', 'sort'];
const catalog = new Map(picks.map((item) => [item.id, item]));
const dialog = $('dialog');
const searchBox = $('#search input');
const watchKey = 'aniscope.watchlist';
let saved = [];
try {
  saved = JSON.parse(localStorage.getItem(watchKey) || '[]');
  if (!Array.isArray(saved)) saved = [];
} catch {
  /* Storage can be disabled. Keep this session usable. */
}

let results = [];
let page = 1;
let request;
let selected;
let noticeTimer;
let mode = design === 4 ? 'list' : 'grid';
const escapeText = (text) =>
  String(text ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );
const icon = (name) =>
  `<svg class="icon i-${name}" aria-hidden="true"><use href="/static/img/icons.svg#${name}"></use></svg>`;
const isSaved = (id) => saved.some((item) => item.id === id);
const isWatchlist = () => params().get('view') === 'saved';
const rating = (item) =>
  item.score ? `<span class="score">${icon('star')}${(item.score / 10).toFixed(1)}</span>` : '';
const series = new Intl.PluralRules('ru');
const episodeCount = (item) =>
  item.episodes && item.format !== 'MOVIE'
    ? ru
      ? `${item.episodes} ${{ one: 'серия', few: 'серии', many: 'серий' }[series.select(item.episodes)]}`
      : `${item.episodes} episode${item.episodes === 1 ? '' : 's'}`
    : '';
const metadata = (item) =>
  `<div class="meta">${rating(item)}${[item.year, t(formats[item.format]), episodeCount(item)]
    .filter(Boolean)
    .map((value) => `<span>${escapeText(value)}</span>`)
    .join('')}</div>`;

function bookmark(item, compact = false) {
  const active = isSaved(item.id);
  const title = escapeText(titleOf(item));
  const label = ru
    ? `${active ? 'Убрать из списка' : 'Добавить в список'} «${title}»`
    : active
      ? `Remove ${title} from watchlist`
      : `Add ${title} to watchlist`;
  return `<button data-save="${item.id}" aria-label="${label}" title="${label}" aria-pressed="${active}"
    class="${compact ? 'pin' : 'secondary'}">${
      compact
        ? icon('bookmark')
        : icon(active ? 'check' : 'plus') + (active ? t('In watchlist') : t('Watchlist'))
    }</button>`;
}

function notify(text) {
  clearTimeout(noticeTimer);
  $('#notice').textContent = text;
  noticeTimer = setTimeout(() => ($('#notice').textContent = ''), 2600);
}

function toggleSaved(id) {
  const item = catalog.get(id);
  saved = isSaved(id) ? saved.filter((entry) => entry.id !== id) : [item, ...saved];
  notify(isSaved(id) ? t('Added to watchlist') : t('Removed from watchlist'));
  try {
    localStorage.setItem(watchKey, JSON.stringify(saved));
  } catch {
    notify(t('Storage unavailable. Changes last until you reload.'));
  }
  $$('[data-save="' + id + '"]').forEach((button) => {
    const focused = button.matches(':focus-visible');
    const container = button.parentElement;
    button.outerHTML = bookmark(item, button.classList.contains('pin'));
    if (focused) container.querySelector('[data-save]').focus({ preventScroll: true });
  });
  if (isWatchlist()) load();
}

const featured = design === 5 ? [21519, 164, 199, 106286, 20954] : [154587, 113415, 171018, 140960, 21519];
const art = { 154587: '/static/art/frieren.webp', 21519: '/static/art/your-name.webp' };
let slide = 0;
function feature(index) {
  const el = $('.feature');
  if (!el) return;
  slide = (index + featured.length) % featured.length;
  const item = picks.find((pick) => pick.id === featured[slide]);
  const title = escapeText(titleOf(item));
  el.innerHTML = `
    <img class="scenery" data-id="${item.id}" src="${art[item.id] || item.banner}" alt="" fetchpriority="high">
    <div class="lead">
      <div class="feature-label">${icon(design === 5 ? 'clapperboard' : 'sparkles')}${design === 5 ? t('Film collection') : t('Spotlight')}</div>
      <h1>${title}</h1>
      ${metadata(item)}
      <p>${escapeText(descriptionOf(item))}</p>
      <div class="actions">
        <button class="primary" data-open="${item.id}">${icon('info')}${t('View details')}</button>
        ${bookmark(item)}
      </div>
    </div>
    <div class="pager">
      <button data-slide="${slide - 1}" aria-label="${t('Previous title')}">${icon('chevron-left')}</button>
      <div class="dots">${featured.map((id, i) => `<button data-slide="${i}" aria-label="${t('Show')} ${escapeText(titleOf(catalog.get(id)))}" aria-pressed="${slide === i}"></button>`).join('')}</div>
      <button data-slide="${slide + 1}" aria-label="${t('Next title')}">${icon('chevron-right')}</button>
    </div>`;
}

function cover(item, landscape = false) {
  const image = (landscape && item.banner) || item.cover;
  return `<div class="cover">${icon('tv')}${
    image ? `<img loading="lazy" src="${escapeText(image)}" alt="">` : ''
  }</div>`;
}

function card(item) {
  return `<article data-id="${item.id}">
    <button class="entry" data-open="${item.id}">
      ${cover(item, design === 5 && mode === 'grid')}
      <div class="copy">
        <h3>${escapeText(titleOf(item))}</h3>
        ${metadata(item)}
        <p>${escapeText(item.genres.slice(0, 3).map(t).join(', '))}</p>
      </div>
    </button>
    ${bookmark(item, true)}
  </article>`;
}

function externalLink(href, name) {
  return `<a href="${escapeText(href)}" rel="noopener noreferrer" target="_blank">${escapeText(name)}${icon('arrow-up-right')}</a>`;
}

function details(item, preview) {
  const streams = Object.entries(item.streams).filter(([, url]) => url.startsWith('https://'));
  const links = [
    item.trailer &&
      externalLink('https://www.youtube.com/watch?v=' + encodeURIComponent(item.trailer), t('Trailer')),
    externalLink('https://anilist.co/anime/' + item.id, 'AniList'),
    item.mal && externalLink('https://myanimelist.net/anime/' + item.mal, 'MyAnimeList'),
  ];
  return `<div class="still">${item.banner ? `<img src="${escapeText(item.banner)}" alt="">` : ''}</div>
    <div class="detail-body">
      <div class="identity">
        ${cover(item)}
        <div>
          <h2 id="${preview ? 'preview-title' : 'detail-title'}">${escapeText(titleOf(item))}</h2>
          <p lang="ja">${escapeText(item.native)}</p>
          ${metadata(item)}
        </div>
      </div>
      <div class="actions">${bookmark(item)}${preview ? `<button class="primary" data-open="${item.id}">${t('View details')}</button>` : ''}</div>
      <div class="tags">${item.genres.map((genre) => `<span>${escapeText(t(genre))}</span>`).join('')}</div>
      <p class="synopsis">${escapeText(descriptionOf(item) || t('No synopsis available yet.'))}</p>
      ${item.studio ? `<p>${t('Studio')} · ${escapeText(item.studio)}</p>` : ''}
      ${streams.length ? `<h3>${t('Where to watch')}</h3><div class="links">${streams.map(([name, url]) => externalLink(url, name)).join('')}</div>` : ''}
      <div class="links related">${links.filter(Boolean).join('')}</div>
    </div>`;
}

function selectItem(item) {
  selected = item.id;
  $('#preview').innerHTML = details(item, true);
  $('#preview').scrollTop = 0;
  $$('.entry').forEach((button) =>
    button.setAttribute('aria-pressed', Number(button.dataset.open) === selected),
  );
}

function openItem(item) {
  $('#details').innerHTML = details(item, false);
  dialog.showModal();
  dialog.scrollTop = 0;
}

function render() {
  $('#results').className = mode;
  $$('[data-mode]').forEach((button) => button.setAttribute('aria-pressed', button.dataset.mode === mode));
  $('#results').innerHTML = results.map(card).join('');
  if (design === 4) {
    $('#preview').hidden = !results.length;
    if (results.length) selectItem(results.find((item) => item.id === selected) || results[0]);
  }
}

function updateChrome(state) {
  const query = state.get('q') || '';
  const sort = state.get('sort');
  const filtered = keys.some((key) => state.get(key));
  const home = !isWatchlist() && !query && !filtered;
  const active = isWatchlist() ? 'saved' : sort === 'score' ? 'top' : 'discover';
  $$('[data-nav]').forEach((a) => {
    if (a.dataset.nav === active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  $$('#switcher a').forEach((a) => (a.search = location.search));
  searchBox.value = query;
  keys.forEach((key) => ($('#' + key).value = state.get(key) || ''));
  $('#sort option[value="trending"]').disabled = isWatchlist();
  $('#sort option[value="popular"]').disabled = isWatchlist();
  $('#filters').classList.toggle('has-filter', Boolean(state.get('format') || state.get('year') || sort));
  if ($('.opening')) $('.opening').hidden = !home;
  document.body.classList.toggle('home', home);
  const heading = isWatchlist()
    ? ['bookmark', t('Watchlist')]
    : query
      ? ['search', ru ? `Результаты по запросу «${query}»` : `Results for “${query}”`]
      : sort === 'score'
        ? ['trophy', 'Top rated']
        : sort === 'trending'
          ? ['trending-up', 'Trending now']
          : sort === 'newest'
            ? ['calendar', 'Newest releases']
            : home
              ? ['flame', 'Popular picks']
              : ['compass', 'Browse anime'];
  $('#heading').innerHTML = icon(heading[0]) + escapeText(t(heading[1]));
  return home;
}

function savedResults(state) {
  const items = saved.filter(
    (item) =>
      (!state.get('genre') || item.genres.includes(state.get('genre'))) &&
      (!state.get('format') || state.get('format') === item.format) &&
      (!state.get('year') || state.get('year') === String(item.year)),
  );
  const sortKey = { score: 'score', newest: 'year' }[state.get('sort')];
  if (sortKey) items.sort((a, b) => b[sortKey] - a[sortKey]);
  return items;
}

async function load(append = false) {
  request?.abort();
  request = new AbortController();
  const { signal } = request;
  const state = params();
  const home = updateChrome(state);
  const next = append ? page + 1 : 1;
  $('#more').hidden = true;
  $('#status').textContent = '';
  if (!append) {
    results = [];
    render();
  }
  let data;
  if (isWatchlist()) data = { items: savedResults(state) };
  else if (home) data = { items: picks };
  else {
    $('#status').textContent = append ? '' : t('Searching anime…');
    $('#more').textContent = t('Loading…');
    $('#more').hidden = !append;
    $('#more').disabled = true;
    state.set('page', next);
    try {
      const response = await fetch('/api/anime?' + state, { signal });
      data = await response.json();
      if (!response.ok) throw new Error();
    } catch {
      if (signal.aborted) return;
      $('#more').hidden = true;
      $('#status').innerHTML = `${t('Could not load titles.')} <button id="retry">${t('Try again')}</button>`;
      $('#retry').onclick = () => load(append);
      return;
    }
  }
  page = next;
  $('#more').hidden = !data.more;
  $('#more').disabled = false;
  $('#more').textContent = t('Load more');
  if (!append && !dialog.open) {
    catalog.clear();
    picks.forEach((item) => catalog.set(item.id, item));
  }
  data.items.forEach((item) => catalog.set(item.id, item));
  results = [...results, ...data.items];
  render();
  const message = data.offline
    ? `${t('Live search is unavailable. Showing local matches only.')} <button id="retry">${t('Retry')}</button> `
    : '';
  const empty =
    isWatchlist() && !saved.length
      ? t('Use the bookmark on a poster to save anime here.')
      : t('No matches. Try another title or clear your filters.');
  $('#status').innerHTML =
    message + (!results.length ? `<p>${empty} <a href="/${design}">${t('Back to Discover')}</a></p>` : '');
  if ($('#retry')) $('#retry').onclick = () => load();
}

function navigate(state) {
  history.pushState(null, '', location.pathname + (state.size ? '?' + state : ''));
  load();
  window.scrollTo(0, 0);
}

$('#search').onsubmit = (event) => {
  event.preventDefault();
  const q = searchBox.value.trim();
  navigate(new URLSearchParams(q ? { q } : {}));
};
searchBox.addEventListener('search', () => {
  if (!searchBox.value && params().has('q')) navigate(new URLSearchParams());
});
$('#filters').onclick = () => {
  $('#options').hidden = !$('#options').hidden;
  $('#filters').setAttribute('aria-expanded', !$('#options').hidden);
};
keys.forEach((key) => {
  $('#' + key).onchange = (event) => {
    const state = params();
    if (event.target.value) state.set(key, event.target.value);
    else state.delete(key);
    navigate(state);
  };
});
$('#reset').onclick = () => {
  const state = params();
  keys.forEach((key) => state.delete(key));
  navigate(state);
};
$('#more').onclick = () => load(true);
$('#random').onclick = () => {
  const pool = results.length ? results : picks;
  openItem(pool[Math.floor(Math.random() * pool.length)]);
};
$('.close').onclick = () => dialog.close();
dialog.onclick = (event) => {
  if (event.target === dialog) dialog.close();
};
document.addEventListener('click', (event) => {
  if (!event.target.closest('#switcher')) $('#switcher').open = false;
  const button = event.target.closest('button');
  if (!button) return;
  const { save, open, slide, mode: view } = button.dataset;
  if (save) toggleSaved(Number(save));
  if (open) {
    const item = catalog.get(Number(open));
    if (design === 4 && button.matches('.entry') && matchMedia('(min-width: 951px)').matches)
      selectItem(item);
    else openItem(item);
  }
  if (slide !== undefined) {
    const label = button.getAttribute('aria-label');
    feature(Number(slide));
    $$('.pager button')
      .find((b) => b.getAttribute('aria-label') === label)
      ?.focus({ preventScroll: true });
  }
  if (view) {
    mode = view;
    render();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') $('#switcher').open = false;
  if (event.key === '/' && !dialog.open && !event.target.matches('input, select, textarea')) {
    event.preventDefault();
    searchBox.focus();
  }
});
document.addEventListener(
  'error',
  (event) => {
    if (event.target.matches?.('img')) event.target.hidden = true;
  },
  true,
);
window.onpopstate = () => load();
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    try {
      saved = JSON.parse(localStorage.getItem(watchKey) || '[]');
    } catch {}
    feature(slide);
    load();
  }
});
feature(0);
load();
