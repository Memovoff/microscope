// Lazily loaded field notebook: the atlas grid, the task list and the journal.
// Kept out of the main bundle so opening the microscope does not pay for UI
// that most visits never open.

import { ATLAS, TASKS, atlasEntry } from './atlas.js';
import { STAINS, sampleById } from './samples.js';
import { JOURNAL_LIMIT } from './progress.js';

const MODE_LABEL = { bf: 'BF', df: 'DF', ph: 'PH', fl: 'FL' };

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function discoveredSet(progress) {
  return new Set(progress.discovered);
}

function atlasCard(entry, found) {
  const meta = found
    ? `${esc(entry.size)} · ${esc(entry.speed)}`
    : `открывается с ${entry.minMag}×`;
  return `
    <button class="atlas-card ${found ? 'is-found' : 'is-locked'}" type="button"
      data-entry="${esc(entry.id)}" style="--entry:${entry.color}">
      <span class="atlas-glyph" aria-hidden="true">${glyph(entry.id)}</span>
      <span class="atlas-card-text">
        <b>${found ? esc(entry.name) : '???'}</b>
        <i>${found ? esc(entry.latin) : esc(entry.name)}</i>
        <small>${meta}</small>
      </span>
      <em>${found ? 'найдено' : 'не найдено'}</em>
    </button>
  `;
}

function glyph(type) {
  switch (type) {
    case 'paramecium':
      return '<svg viewBox="0 0 40 24"><path d="M4 15c3-9 28-13 32-4 2 5-4 9-12 9S3 22 4 15Z"/><path d="M8 8c3 2 5 3 8 2M20 6c3 2 5 3 8 2"/></svg>';
    case 'euglena':
      return '<svg viewBox="0 0 40 24"><path d="M6 14c4-8 20-10 26-5 4 4-3 9-12 9S3 19 6 14Z"/><circle cx="11" cy="12" r="2"/><path d="M6 14c-3 0-4 3-2 5"/></svg>';
    case 'diatom':
      return '<svg viewBox="0 0 40 24"><rect x="6" y="5" width="28" height="14" rx="7"/><path d="M13 6v12M20 5v14M27 6v12"/></svg>';
    case 'rotifer':
      return '<svg viewBox="0 0 40 24"><circle cx="14" cy="11" r="6"/><path d="M20 13c6 0 9 4 9 8M10 6l-3-3M18 6l3-3"/></svg>';
    case 'amoeba':
      return '<svg viewBox="0 0 40 24"><path d="M5 14c-1-6 5-9 10-8 3-4 9-3 11 1 6 0 9 6 5 10-4 4-10 1-14 2-5 2-11-1-12-5Z"/></svg>';
    case 'bacterium':
      return '<svg viewBox="0 0 40 24"><rect x="10" y="8" width="20" height="8" rx="4"/><path d="M15 8v8M25 8v8"/></svg>';
    case 'tardigrade':
      return '<svg viewBox="0 0 40 24"><ellipse cx="20" cy="12" rx="11" ry="6"/><path d="M11 17v4M17 18v4M23 18v4M29 17v4M9 8V4M31 8V4"/></svg>';
    case 'stentor':
      return '<svg viewBox="0 0 40 24"><path d="M28 4c-8 0-13 6-14 12l-2 4h6c4-6 8-8 14-8 0-5-1-8-4-8Z"/><path d="M12 20h8"/></svg>';
    case 'vorticella':
      return '<svg viewBox="0 0 40 24"><path d="M12 8c4-3 9-1 9 3s-5 5-9 2"/><path d="M16 13c0 5 4 6 8 8"/></svg>';
    case 'volvox':
      return '<svg viewBox="0 0 40 24"><circle cx="20" cy="12" r="10"/><circle cx="16" cy="9" r="1.6"/><circle cx="25" cy="11" r="1.6"/><circle cx="19" cy="17" r="1.6"/><circle cx="24" cy="16" r="2.4"/></svg>';
    case 'desmid':
      return '<svg viewBox="0 0 40 24"><path d="M20 3c-6 0-9 4-8 8 1 3 4 3 8 1 4 2 7 2 8-1 1-4-2-8-8-8ZM20 12c-4 2-7 2-8 5-1 4 2 6 8 6s9-2 8-6c-1-3-4-3-8-5Z"/></svg>';
    default:
      return '<svg viewBox="0 0 40 24"><circle cx="20" cy="12" r="8"/></svg>';
  }
}

function atlasTab(progress) {
  const found = discoveredSet(progress);
  const cards = ATLAS.map((entry) => atlasCard(entry, found.has(entry.id))).join('');
  return `
    <div class="atlas-summary">
      <p><b>${found.size}</b> из <b>${ATLAS.length}</b> обитателей отмечено в журнале.
      Наведите перекрестие на организм, увеличьте его и удержите в центре — карточка откроется сама.</p>
      <p class="atlas-tip">Порог увеличения: 4× — колонии, 10× — крупные инфузории, 40× — мелкие клетки, 100× — бактерии.</p>
    </div>
    <div class="atlas-grid">${cards}</div>
  `;
}

function tasksTab(progress) {
  const tasks = progress.tasks;
  const done = Object.keys(tasks).length;
  const items = TASKS.map((task) => {
    const complete = Boolean(tasks[task.id]);
    return `
      <li class="task ${complete ? 'is-done' : ''}">
        <span class="task-check" aria-hidden="true">${complete ? '✓' : ''}</span>
        <div>
          <b>${esc(task.title)}</b>
          <p>${esc(task.hint)}</p>
        </div>
        <em>${complete ? 'выполнено' : 'открыто'}</em>
      </li>
    `;
  }).join('');
  return `
    <div class="atlas-summary">
      <p>Выполнено <b>${done}</b> из <b>${TASKS.length}</b>. Задания отмечаются автоматически,
      когда microscope видит нужное действие.</p>
    </div>
    <ul class="task-list">${items}</ul>
  `;
}

function journalTab(progress) {
  const entries = progress.journal;
  if (!entries.length) {
    return `
      <div class="journal-empty">
        <h3>Дневник пуст</h3>
        <p>Посмотрите в окуляр, наведите резкость и нажмите «В дневник» или клавишу J.
        Снимок сохранится вместе с пробой, режимом и увеличением.</p>
      </div>
    `;
  }
  const items = entries
    .map((entry) => {
      const stain = STAINS[entry.stain] ?? null;
      const when = new Date(entry.at || Date.now());
      const stamp = `${String(when.getDate()).padStart(2, '0')}.${String(when.getMonth() + 1).padStart(2, '0')} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
      return `
        <figure class="journal-entry" data-journal="${esc(entry.id)}">
          <img src="${esc(entry.dataUrl)}" alt="${esc(entry.label)}" loading="lazy" />
          <figcaption>
            <b>${esc(entry.label ?? 'Наблюдение')}</b>
            <small>${esc(entry.sampleLabel ?? sampleById(entry.sample).label)} · ${MODE_LABEL[entry.mode] ?? esc(entry.mode)} · ${esc(entry.objective ?? '?')}× · ${stamp}${stain ? ` · ${esc(stain.label)}` : ''}</small>
          </figcaption>
          <button type="button" class="journal-del" data-del="${esc(entry.id)}" aria-label="Удалить запись">×</button>
        </figure>
      `;
    })
    .join('');
  return `
    <div class="atlas-summary">
      <p>Хранятся последние <b>${JOURNAL_LIMIT}</b> снимков. Дневник живёт в браузере и никуда не отправляется.</p>
    </div>
    <div class="journal-grid">${items}</div>
  `;
}

export function mountAtlas({ progress, onClose } = {}) {
  const modal = document.getElementById('atlas-modal');
  const body = document.getElementById('atlas-body');
  const tabs = document.getElementById('atlas-tabs');
  const progressEl = document.getElementById('atlas-progress');
  const taskCount = document.getElementById('task-count');
  const journalCount = document.getElementById('journal-count');
  let current = 'atlas';

  function close() {
    modal.hidden = true;
    document.removeEventListener('keydown', onKey);
    onClose?.();
  }

  function onKey(e) {
    if (e.key === 'Escape') close();
  }

  function refresh() {
    const found = progress.discoveredCount;
    progressEl.textContent = `${found}/${ATLAS.length}`;
    taskCount.textContent = String(progress.completedCount);
    journalCount.textContent = String(progress.journal.length);
    if (current === 'atlas') body.innerHTML = atlasTab(progress);
    else if (current === 'tasks') body.innerHTML = tasksTab(progress);
    else body.innerHTML = journalTab(progress);
    if (current === 'atlas') {
      for (const card of body.querySelectorAll('.atlas-card')) {
        card.addEventListener('click', () => openEntry(card.dataset.entry));
      }
    }
    if (current === 'journal') {
      for (const btn of body.querySelectorAll('[data-del]')) {
        btn.addEventListener('click', () => {
          progress.removeJournal(btn.dataset.del);
          refresh();
        });
      }
    }
  }

  function openEntry(id) {
    const entry = atlasEntry(id);
    if (!entry) return;
    const found = discoveredSet(progress).has(id);
    if (!found) return;
    body.innerHTML = `
      <article class="atlas-detail" style="--entry:${entry.color}">
        <button type="button" class="atlas-back" data-back="1">← весь атлас</button>
        <div class="atlas-detail-head">
          <span class="atlas-glyph atlas-glyph-big" aria-hidden="true">${glyph(entry.id)}</span>
          <div>
            <h3>${esc(entry.name)}</h3>
            <p class="atlas-latin">${esc(entry.latin)}</p>
          </div>
        </div>
        <dl class="atlas-facts">
          <div><dt>Размер</dt><dd>${esc(entry.size)}</dd></div>
          <div><dt>Скорость</dt><dd>${esc(entry.speed)}</dd></div>
          <div><dt>Питание</dt><dd>${esc(entry.food)}</dd></div>
          <div><dt>Минимум</dt><dd>${entry.minMag}×</dd></div>
        </dl>
        <p>${esc(entry.fact)}</p>
        <h4>Как найти</h4>
        <p>${esc(entry.see)}</p>
      </article>
    `;
    body.querySelector('[data-back]')?.addEventListener('click', () => {
      current = 'atlas';
      setTab('atlas');
    });
  }

  function setTab(tab) {
    current = tab;
    for (const btn of tabs.querySelectorAll('button')) {
      btn.classList.toggle('is-active', btn.dataset.tab === tab);
    }
    refresh();
  }

  for (const btn of tabs.querySelectorAll('button')) {
    btn.addEventListener('click', () => setTab(btn.dataset.tab));
  }
  document.getElementById('atlas-close').addEventListener('click', close);
  document.getElementById('atlas-scrim').addEventListener('click', close);

  function open(tab = 'atlas') {
    modal.hidden = false;
    current = tab;
    document.addEventListener('keydown', onKey);
    setTab(tab);
  }

  return { open, close, refresh };
}
