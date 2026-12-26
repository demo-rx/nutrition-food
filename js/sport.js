const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const SPORT_KEY = 'hnp-sport-plan';

let selectedDate = new Date();

function toPersianDigits(num) {
  return String(num).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

function scope() {
  const user = HNP.currentUser() || {};
  return user.id || user.email || 'guest';
}

function storageKey() {
  return `${SPORT_KEY}::${scope()}`;
}

function readPlan() {
  try {
    return JSON.parse(localStorage.getItem(storageKey()) || '{}');
  } catch {
    return {};
  }
}

function writePlan(plan) {
  localStorage.setItem(storageKey(), JSON.stringify(plan));
  const user = HNP.currentUser() || {};
  const host = String(location.hostname || '');
  if (!user.token || host.endsWith('github.io') || host.endsWith('workers.dev')) return;
  fetch('/api/me/sport', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sport: plan }),
  }).catch(() => {});
}

function faToEn(value) {
  return String(value || '').replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)));
}

function sportDayNumber(date) {
  return [2, 3, 4, 5, 6, 7, 1][date.getDay()];
}

function parseSportPlan(text) {
  const raw = String(text || '').replace(/\r/g, '');
  const days = {};
  const re = /روز\s*([0-9۰-۹]+)\s*[—\-:]?\s*([^\n]*)\n([\s\S]*?)(?=\nروز\s*[0-9۰-۹]|$)/g;
  let match;
  while ((match = re.exec(raw))) {
    const num = Number(faToEn(match[1]));
    if (!num) continue;
    const title = String(match[2] || '').replace(/^[—\-:]\s*/, '').trim() || `روز ${toPersianDigits(num)}`;
    const exercises = String(match[3] || '')
      .split('\n')
      .map((line) => line.replace(/^[\s\-•]+/, '').trim())
      .filter(Boolean);
    days[num] = { title, exercises };
  }
  return days;
}

function dayPlan(date) {
  const plan = readPlan();
  const key = HNP.dateKey(date);
  if (plan.dates && plan.dates[key]) return plan.dates[key];
  const weekDay = sportDayNumber(date);
  const fromWeek = plan.week && plan.week[weekDay];
  if (fromWeek) {
    return {
      title: fromWeek.title,
      exercises: (fromWeek.exercises || []).map((name) => ({ name, done: false })),
    };
  }
  return { title: 'تمرین امروز', exercises: [] };
}

function saveDay(date, day) {
  const plan = readPlan();
  if (!plan.dates) plan.dates = {};
  plan.dates[HNP.dateKey(date)] = day;
  writePlan(plan);
}

function applySportFile(text) {
  const week = parseSportPlan(text);
  if (!Object.keys(week).length) throw new Error('تمرین داخل فایل پیدا نشد');
  const plan = readPlan();
  plan.week = week;
  plan.dates = {};
  writePlan(plan);
}

function showToast(text) {
  const toast = document.getElementById('toast');
  toast.hidden = false;
  toast.textContent = text;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { toast.hidden = true; }, 2200);
}

function paintUser() {
  const user = HNP.currentUser();
  const nameEl = document.getElementById('user-name');
  if (!user) return;
  nameEl.textContent = HNP.displayName(user);
}

function ownedSportFiles() {
  if (typeof HNP.ownedPlans !== 'function') return [];
  return HNP.ownedPlans().filter((item) => item.kind === 'sport' && item.file);
}

function paintOwned() {
  const box = document.getElementById('sport-owned');
  const empty = document.getElementById('sport-owned-empty');
  const files = ownedSportFiles();
  empty.hidden = Boolean(files.length);
  box.innerHTML = files.map((plan) => `
    <div class="sport-file">
      <strong>${plan.name}</strong>
      <span>${plan.coachName || ''}</span>
      <button type="button" class="btn btn-secondary" data-sport-file="${plan.file}">بگذار در برنامهٔ ورزشی</button>
    </div>
  `).join('');
  box.querySelectorAll('[data-sport-file]').forEach((btn) => {
    btn.addEventListener('click', () => loadSportFile(btn.dataset.sportFile));
  });
}

async function loadSportFile(url) {
  if (!url) return;
  if (Object.keys(readPlan().week || {}).length && !window.confirm('مطمئنی می‌خواهی برنامهٔ ورزشی فعلی را عوض کنی؟')) return;
  const res = await fetch(url);
  if (!res.ok) {
    showToast('فایل ورزشی پیدا نشد');
    return;
  }
  try {
    applySportFile(await res.text());
    render();
    showToast('برنامه ورزشی ذخیره شد');
  } catch (err) {
    showToast(err.message || 'برنامه ورزشی خوانده نشد');
  }
}

function startOfWeek(date) {
  const copy = new Date(date);
  copy.setHours(12, 0, 0, 0);
  copy.setDate(copy.getDate() - ((copy.getDay() + 1) % 7));
  return copy;
}

function renderWeek() {
  const start = startOfWeek(selectedDate);
  const selectedKey = HNP.dateKey(selectedDate);
  const cells = [];
  for (let i = 0; i < 7; i += 1) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    const key = HNP.dateKey(date);
    const day = dayPlan(date);
    const done = day.exercises.length && day.exercises.every((item) => item.done);
    cells.push(`<button type="button" class="week-cell ${key === selectedKey ? 'selected' : ''}" data-day="${key}"><span class="week-day">${toPersianDigits(date.getDate())}</span><span class="week-cal">${day.exercises.length ? (done ? 'انجام' : 'تمرین') : '—'}</span></button>`);
  }
  const strip = document.getElementById('week-strip');
  strip.innerHTML = cells.join('');
  strip.querySelectorAll('[data-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedDate = new Date(`${btn.dataset.day}T12:00:00`);
      render();
    });
  });
}

function renderDay() {
  const day = dayPlan(selectedDate);
  document.getElementById('day-label').textContent = selectedDate.toLocaleDateString('fa-IR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  document.getElementById('sport-title').textContent = day.title || 'تمرین امروز';
  const list = document.getElementById('sport-list');
  const empty = document.getElementById('sport-empty');
  empty.hidden = Boolean(day.exercises.length);
  list.innerHTML = day.exercises.map((item, index) => `
    <label class="sport-move ${item.done ? 'is-done' : ''}">
      <input type="checkbox" data-move="${index}" ${item.done ? 'checked' : ''}>
      <span>${item.name}</span>
    </label>
  `).join('');
  list.querySelectorAll('[data-move]').forEach((input) => {
    input.addEventListener('change', () => {
      const current = dayPlan(selectedDate);
      const item = current.exercises[Number(input.dataset.move)];
      if (!item) return;
      item.done = input.checked;
      saveDay(selectedDate, current);
      render();
    });
  });
}

function render() {
  paintOwned();
  renderWeek();
  renderDay();
}

document.getElementById('btn-prev').addEventListener('click', () => {
  selectedDate.setDate(selectedDate.getDate() - 1);
  render();
});
document.getElementById('btn-next').addEventListener('click', () => {
  selectedDate.setDate(selectedDate.getDate() + 1);
  render();
});
document.getElementById('btn-add-move').addEventListener('click', () => {
  const input = document.getElementById('sport-new');
  const name = String(input.value || '').trim();
  if (!name) {
    showToast('نام تمرین را بنویس');
    return;
  }
  const day = dayPlan(selectedDate);
  day.exercises.push({ name, done: false });
  saveDay(selectedDate, day);
  input.value = '';
  render();
  showToast('تمرین ذخیره شد');
});

paintUser();
render();
