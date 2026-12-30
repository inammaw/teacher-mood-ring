'use strict';

// The four moods. Keep in sync with MOODS in server.js.
const MOODS = {
  happy: { emoji: '😄', label: 'Happy', ml: 'സന്തോഷം' },
  tired: { emoji: '😮‍💨', label: 'Tired', ml: 'ക്ഷീണം' },
  angry: { emoji: '😤', label: 'Angry', ml: 'ദേഷ്യം' },
  sleepy: { emoji: '😴', label: 'Sleepy', ml: 'മയക്കം' },
};
const MOOD_KEYS = Object.keys(MOODS);

const FOOT_TEXT =
  'Moods are quick vibes from students, not official facts. Teachers are people too, so keep it kind.';

const app = document.getElementById('app');

// ---------- Small helpers ----------
function el(tag, props, ...children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === 'text') node.textContent = value;
      else node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    throw new Error(data.error || 'Something went wrong. Please try again.');
  }
  return data;
}

function dayLabel(iso) {
  const date = new Date(iso);
  const now = new Date();
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: 'long' });
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function timeLabel(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function ringMark() {
  return el('span', { class: 'ring-mark', 'aria-hidden': 'true' });
}

function topBar() {
  return el('header', { class: 'topbar' },
    el('a', { class: 'brand', href: '#/', 'aria-label': 'Teacher Mood Ring — home' },
      ringMark(),
      el('span', { text: 'Teacher Mood Ring' })
    ),
    el('span', { class: 'topbar-note', text: 'Student-run' })
  );
}

function footer() {
  return el('p', { class: 'foot', text: FOOT_TEXT });
}

function setRoute(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

// ---------- Home view ----------
function renderHome() {
  app.replaceChildren(
    topBar(),
    el('p', { class: 'kicker ml', lang: 'ml', text: 'ക്ലാസ്സ് കഴിഞ്ഞാൽ ഒരു ടാപ്പ്' }),
    el('h1', { class: 'display', text: 'Walk in knowing the vibe.' }),
    el('p', { class: 'lede' },
      'Tap how your teacher seemed after class. Check the mood before the next one.'
    ),
    el('section', { id: 'home-content' },
      el('p', { class: 'loading', text: 'Loading teachers…' })
    ),
    footer()
  );

  const content = document.getElementById('home-content');
  const addPanel = buildAddPanel((teacher) => setRoute(`#/teacher/${teacher.id}`));
  addPanel.hidden = true;
  addPanel.addEventListener('cancelled', () => addButton.setAttribute('aria-expanded', 'false'));

  api('GET', '/api/teachers')
    .then(({ teachers }) => {
      content.replaceChildren();

      const addButton = el('button', {
        class: 'btn btn-ink',
        type: 'button',
        'aria-expanded': 'false',
        onClick: () => {
          const open = addPanel.hidden;
          addPanel.hidden = !open;
          addButton.setAttribute('aria-expanded', String(open));
          if (open) {
            addPanel.querySelector('input')?.focus();
            addPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        },
      },
        el('span', { class: 'plus', 'aria-hidden': 'true', text: '+' }),
        el('span', { text: 'Add teacher' })
      );

      content.append(
        el('div', { class: 'section-head' },
          el('div', { class: 'side' },
            el('h2', { class: 'eyebrow', text: 'Teachers' }),
            teachers.length ? el('span', { class: 'count', text: String(teachers.length) }) : null
          ),
          addButton
        ),
        addPanel
      );

      if (teachers.length === 0) {
        content.append(
          el('div', { class: 'empty' },
            ringMark(),
            el('h3', { text: 'No teachers yet.' }),
            el('p', { text: 'Add the first one. It takes ten seconds. Then tap a mood after class.' })
          )
        );
        return;
      }

      const roster = el('div', { class: 'roster' });
      for (const teacher of teachers) roster.append(rosterRow(teacher));
      content.append(roster);
    })
    .catch((err) => {
      content.replaceChildren(el('div', { class: 'empty' }, el('p', { text: err.message })));
    });
}

function rosterRow(teacher) {
  const latest = teacher.latest;
  return el('a', { class: 'roster-row', href: `#/teacher/${teacher.id}` },
    el('span', {
      class: 'plate',
      dataset: latest ? { mood: latest.mood } : {},
      'aria-hidden': 'true',
      text: latest ? MOODS[latest.mood].emoji : '?',
    }),
    el('span', { class: 'roster-main' },
      el('span', { class: 'roster-name', text: teacher.name, style: 'display:block' }),
      el('span', { class: 'roster-meta', title: teacherMeta(teacher), text: teacherMeta(teacher), style: 'display:block' })
    ),
    el('span', { class: 'roster-end' },
      latest
        ? [
            el('span', { class: 'roster-mood', text: MOODS[latest.mood].label, style: 'display:block' }),
            el('span', {
              class: 'roster-when',
              text: `${dayLabel(latest.created_at)} · ${timeLabel(latest.created_at)}`,
              style: 'display:block',
            }),
          ]
        : [
            el('span', { class: 'roster-mood is-none', text: 'No mood yet', style: 'display:block' }),
            el('span', { class: 'roster-when', text: 'Be the first', style: 'display:block' }),
          ]
    )
  );
}

function teacherMeta(teacher) {
  return teacher.department ? `${teacher.subject} · ${teacher.department}` : teacher.subject;
}

function buildAddPanel(onAdded) {
  const error = el('p', { class: 'form-error', hidden: true, role: 'alert' });
  const nameInput = el('input', { name: 'name', type: 'text', maxlength: 60, placeholder: 'e.g. Ms. Rivera', autocomplete: 'off', required: true });
  const subjectInput = el('input', { name: 'subject', type: 'text', maxlength: 60, placeholder: 'e.g. Organic Chemistry', autocomplete: 'off', required: true });
  const deptInput = el('input', { name: 'department', type: 'text', maxlength: 60, placeholder: 'e.g. Science', autocomplete: 'off' });
  const submit = el('button', { class: 'btn btn-ink', type: 'submit', text: 'Add to list' });
  const cancel = el('button', { class: 'btn btn-quiet', type: 'button', text: 'Cancel' });

  const form = el('form', {
    class: 'add-panel',
    hidden: true,
    onSubmit: async (event) => {
      event.preventDefault();
      error.hidden = true;
      submit.disabled = true;
      try {
        const { teacher } = await api('POST', '/api/teachers', {
          name: nameInput.value,
          subject: subjectInput.value,
          department: deptInput.value,
        });
        onAdded(teacher);
      } catch (err) {
        error.textContent = err.message;
        error.hidden = false;
        submit.disabled = false;
      }
    },
  },
    el('h3', { text: 'Add a teacher' }),
    el('p', { class: 'hint', text: 'A name and a subject. Department is optional.' }),
    error,
    el('label', { class: 'field' }, el('span', { text: 'Teacher name' }), nameInput),
    el('label', { class: 'field' }, el('span', { text: 'Subject' }), subjectInput),
    el('label', { class: 'field' }, el('span', { text: 'Department · optional' }), deptInput),
    el('div', { class: 'form-actions' }, cancel, submit)
  );

  cancel.addEventListener('click', () => {
    form.hidden = true;
    form.reset();
    error.hidden = true;
    form.dispatchEvent(new CustomEvent('cancelled', { bubbles: true }));
  });

  return form;
}

// ---------- Teacher view ----------
function renderTeacher(id) {
  app.replaceChildren(topBar(), el('p', { class: 'loading', text: 'Loading…' }));

  api('GET', `/api/teachers/${id}`)
    .then(({ teacher }) => drawTeacher(teacher))
    .catch((err) => {
      app.replaceChildren(
        topBar(),
        el('a', { class: 'back', href: '#/', text: '← All teachers' }),
        el('div', { class: 'empty' }, el('p', { text: err.message }))
      );
    });
}

function drawTeacher(teacher, state = {}) {
  const { history } = splitHistory(teacher.history || []);
  app.replaceChildren(
    topBar(),
    el('a', { class: 'back', href: '#/', text: '← All teachers' }),
    el('header', { class: 't-head' },
      el('h1', { class: 'display', text: teacher.name }),
      el('p', { class: 't-meta' },
        teacher.subject,
        teacher.department ? [el('span', { class: 'sep', text: '·' }), teacher.department] : null
      )
    ),
    latestBlock(teacher.latest),
    moodPicker(teacher, state),
    historySection(history, teacher.count),
    footer()
  );
}

function latestBlock(latest) {
  if (!latest) {
    return el('section', { class: 'latest is-empty' },
      el('div', null,
        el('div', { class: 'latest-text', text: 'No mood yet' }),
        el('div', { class: 'latest-sub', text: 'Be the first to share a vibe after class.' })
      )
    );
  }

  const day = dayLabel(latest.created_at);
  const label = MOODS[latest.mood].label.toLowerCase();
  return el('section', { class: 'latest', dataset: { mood: latest.mood } },
    el('span', { class: 'latest-emoji', 'aria-hidden': 'true', text: MOODS[latest.mood].emoji }),
    el('div', null,
      el('div', { class: 'latest-text', text: `${day}: ${label}` }),
      el('div', { class: 'latest-sub', text: `Latest mood · shared at ${timeLabel(latest.created_at)}` })
    )
  );
}

function moodPicker(teacher, state) {
  const message = el('p', {
    class: state.saved ? 'saved-note' : 'picker-error',
    hidden: !state.saved && !state.error,
    role: state.saved ? 'status' : 'alert',
    text: state.saved ? 'Saved. Nanni! The next student will know what to expect.' : state.error || '',
  });

  const buttons = MOOD_KEYS.map((key) => {
    const mood = MOODS[key];
    const selected = state.chosen === key;
    return el('button', {
      class: `mood-btn${selected ? ' is-selected' : ''}`,
      type: 'button',
      dataset: { mood: key },
      'aria-pressed': String(selected),
      'aria-label': `${mood.label} — tap to share this mood`,
      onClick: async () => {
        buttons.forEach((b) => (b.disabled = true));
        try {
          const { teacher: updated } = await api('POST', `/api/teachers/${teacher.id}/moods`, { mood: key });
          drawTeacher(updated, { chosen: key, saved: true });
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (err) {
          buttons.forEach((b) => (b.disabled = false));
          message.className = 'picker-error';
          message.hidden = false;
          message.textContent = err.message;
        }
      },
    },
      el('span', { class: 'emoji', 'aria-hidden': 'true', text: mood.emoji }),
      el('span', { class: 'mood-name' },
        el('span', { text: mood.label }),
        el('span', { class: 'mood-ml ml', lang: 'ml', text: mood.ml })
      )
    );
  });

  return el('section', { class: 'picker' },
    el('h2', { class: 'display-sm', text: 'How was class today?' }),
    el('p', { class: 'picker-sub', text: 'Tap the mood that fits best. Oru tap, that is it.' }),
    el('div', { class: 'mood-grid' }, buttons),
    message
  );
}

function splitHistory(history) {
  // Group newest-first entries by day, keep track of the very latest one.
  const groups = [];
  let first = null;
  for (const entry of history) {
    const when = dayLabel(entry.created_at);
    let group = groups[groups.length - 1];
    if (!group || group.label !== when) {
      group = { label: when, rows: [] };
      groups.push(group);
    }
    if (!first) first = entry;
    group.rows.push(entry);
  }
  return { chosen: null, history: groups, firstId: first ? first.id : null };
}

function historySection(groups, count) {
  const wrap = el('section', { class: 'history' },
    el('div', { class: 'section-head' },
      el('h2', { class: 'eyebrow', text: 'Recent moods' }),
      count ? el('span', { class: 'count', text: `${count} ${count === 1 ? 'mood' : 'moods'} so far` }) : null
    )
  );

  if (!groups.length) {
    wrap.append(
      el('div', { class: 'empty' },
        el('p', { text: 'Nothing here yet. After class, tap a mood above.' })
      )
    );
    return wrap;
  }

  const firstId = groups[0].rows[0].id;
  for (const group of groups) {
    const rows = el('ul', { class: 'h-rows' });
    for (const entry of group.rows) {
      const m = MOODS[entry.mood];
      rows.append(
        el('li', { class: 'h-row' },
          el('span', { class: 'h-plate', dataset: { mood: entry.mood }, 'aria-hidden': 'true', text: m.emoji }),
          el('span', { class: 'h-word', text: m.label }),
          entry.id === firstId ? el('span', { class: 'h-tag', text: 'Last class' }) : null,
          el('span', { class: 'h-time', text: timeLabel(entry.created_at) })
        )
      );
    }
    wrap.append(
      el('div', { class: 'h-group' },
        el('h3', { class: 'h-day', text: group.label }),
        rows
      )
    );
  }
  return wrap;
}

// ---------- Router ----------
function parseRoute() {
  const hash = location.hash.replace(/^#\/?/, '');
  const match = hash.match(/^teacher\/(\d+)$/);
  if (match) return { view: 'teacher', id: Number(match[1]) };
  return { view: 'home' };
}

function render() {
  const route = parseRoute();
  if (route.view === 'teacher') renderTeacher(route.id);
  else renderHome();
}

window.addEventListener('hashchange', () => {
  window.scrollTo(0, 0);
  render();
});

render();
