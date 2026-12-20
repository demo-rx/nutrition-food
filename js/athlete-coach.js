(function () {
  const NOTE_KEY = 'hnp-coach-notes';
  const SLOT_FA = {
    breakfast: 'صبحانه',
    snackAm: 'میان‌وعده ۱',
    lunch: 'ناهار',
    snackPm: 'میان‌وعده ۲',
    dinner: 'شام',
    snackNight: 'قبل خواب',
  };
  const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';

  function fa(num) {
    return String(num).replace(/\d/g, (d) => PERSIAN[Number(d)]);
  }

  function esc(value) {
    return String(value || '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function isStaticHost() {
    const host = String(location.hostname || '');
    return host.endsWith('github.io') || host.endsWith('workers.dev');
  }

  function publicAsset(src) {
    const value = String(src || '');
    if (!value) return '';
    if (/^https?:/i.test(value) || value.startsWith('data:')) return value;
    if (isStaticHost() && value.startsWith('/')) return value.slice(1);
    return value;
  }

  function slotLabel(slot) {
    if (window.I18N && typeof I18N.t === 'function') {
      const text = I18N.t('slot.' + slot);
      if (text && text !== 'slot.' + slot) return text;
    }
    return SLOT_FA[slot] || slot;
  }

  function readNotes() {
    try {
      return JSON.parse(localStorage.getItem(NOTE_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function noteKey(coachId, athleteId) {
    return `${coachId || ''}:${athleteId || ''}`;
  }

  function localNote(coachId, athleteId) {
    const row = readNotes()[noteKey(coachId, athleteId)];
    return row && row.text ? row : null;
  }

  function saveLocalNote(coachId, athleteId, note) {
    const map = readNotes();
    map[noteKey(coachId, athleteId)] = note;
    localStorage.setItem(NOTE_KEY, JSON.stringify(map));
  }

  window.HNP_COACH_NOTES = {
    localNote,
    saveLocalNote,
  };

  function viewer() {
    return (window.HNP && HNP.currentUser && HNP.currentUser()) || null;
  }

  function athleteIdOf(user) {
    return user?.id || user?.email || '';
  }

  async function readJson(response) {
    const raw = await response.text();
    const trimmed = String(raw || '').trim();
    if (!trimmed || trimmed.startsWith('<')) return null;
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }

  async function loadCoach(coachId) {
    if (!coachId) return null;
    if (window.HNP_COACHES && typeof HNP_COACHES.getCoach === 'function') {
      try {
        const found = await HNP_COACHES.getCoach(coachId);
        if (found) return found;
      } catch {
        /* fall through */
      }
    }
    try {
      const headers = {};
      const token = viewer()?.token;
      if (token) headers.Authorization = 'Bearer ' + token;
      const res = await fetch(`/api/coaches/${encodeURIComponent(coachId)}`, { headers });
      const data = await readJson(res);
      if (res.ok && data?.coach) return data.coach;
    } catch {
      /* static catalog */
    }
    try {
      const res = await fetch('data/coaches.json');
      const data = await readJson(res);
      return (data?.coaches || []).find((item) => item.id === coachId) || null;
    } catch {
      return null;
    }
  }

  async function loadFollowup() {
    const user = viewer();
    if (!user || user.role === 'coach' || user.coachDeskId && user.role !== 'athlete') {
      return { user, coach: null, note: null, coachId: '' };
    }
    let coach = null;
    let note = null;
    const coachId = String(user.coachId || '');
    if (user.token && !isStaticHost()) {
      try {
        const res = await fetch('/api/me/followup', {
          headers: { Authorization: 'Bearer ' + user.token },
        });
        const data = await readJson(res);
        if (res.ok && data) {
          coach = data.coach || null;
          note = data.note || null;
        }
      } catch {
        /* local fallback */
      }
    }
    if (!coach && coachId) coach = await loadCoach(coachId);
    if (!note && coachId) note = localNote(coachId, athleteIdOf(user));
    if (note && coachId) {
      saveLocalNote(coachId, athleteIdOf(user), {
        text: note.text,
        at: note.at || Date.now(),
        coachName: note.coachName || coach?.name || '',
      });
    }
    return { user, coach, note, coachId };
  }

  function todayDietLines(dateKey) {
    const lines = [];
    (HNP.SLOT_ORDER || []).forEach((slot) => {
      const planned = HNP.getCoachSlot(dateKey, slot);
      if (planned?.name) lines.push(`${slotLabel(slot)}: ${planned.name}`);
    });
    return lines;
  }

  function sportDayNumber(date) {
    return [2, 3, 4, 5, 6, 7, 1][date.getDay()];
  }

  function todaySportBlock(text, date) {
    const raw = String(text || '').replace(/\r/g, '');
    if (!raw.trim()) return '';
    const day = sportDayNumber(date);
    const persian = fa(day);
    const re = new RegExp(`روز\\s*(${day}|${persian})[^\\n]*([\\s\\S]*?)(?=\\nروز\\s*[0-9۰-۹]|$)`);
    const match = raw.match(re);
    if (match) return match[0].trim();
    return raw.split('\n').slice(0, 8).join('\n').trim();
  }

  function ownedFor(coachId, kind) {
    if (typeof HNP.ownedPlans !== 'function') return null;
    return HNP.ownedPlans().find((item) => item.coachId === coachId && (item.kind || 'diet') === kind) || null;
  }

  async function fetchText(url) {
    if (!url) return '';
    try {
      const res = await fetch(publicAsset(url));
      if (!res.ok) return '';
      return await res.text();
    } catch {
      return '';
    }
  }

  function weekLine() {
    if (typeof HNP.rangeCompliance !== 'function') return '';
    const week = HNP.rangeCompliance('week');
    const planned = week.counts.planned || 0;
    if (!planned) return 'این هفته هنوز وعده‌ای در برنامه نیست.';
    return `این هفته ${fa(week.rate)}٪ مطابق برنامه · ${fa(week.counts.followed + (week.counts.altOk || 0))} از ${fa(planned)} وعده`;
  }

  async function todayBits(state) {
    const date = new Date();
    const key = HNP.dateKey(date);
    const diet = todayDietLines(key);
    const ownedDiet = ownedFor(state.coachId, 'diet');
    const ownedSport = ownedFor(state.coachId, 'sport');
    const sportFile = ownedSport?.file || state.coach?.sportPlanFile || '';
    const dietFile = ownedDiet?.file || state.coach?.planFile || '';
    let sport = '';
    if (sportFile && (ownedSport || state.user?.ownedSport?.[state.coachId] || state.coachId)) {
      sport = todaySportBlock(await fetchText(sportFile), date);
    }
    let dietFallback = '';
    if (!diet.length && dietFile) {
      dietFallback = (await fetchText(dietFile)).trim();
    }
    return { diet, dietFallback, sport, ownedDiet, ownedSport, dietFile, sportFile };
  }

  function showDeskErr(text) {
    const err = document.getElementById('err');
    if (!err) return;
    err.hidden = !text;
    err.textContent = text || '';
  }

  async function addDietToPlanner(file) {
    const status = document.getElementById('desk-plan-status');
    const btn = document.getElementById('btn-add-diet');
    if (!file) {
      showDeskErr('فایل رژیم مربی پیدا نشد');
      return;
    }
    const already = todayDietLines(HNP.dateKey(new Date())).length > 0;
    if (already && !window.confirm('مطمئنی می‌خواهی برنامهٔ فعلی پلنر را عوض کنی؟')) return;
    if (btn) btn.disabled = true;
    if (status) {
      status.hidden = false;
      status.textContent = 'در حال افزودن به پلنر غذایی…';
    }
    showDeskErr('');
    try {
      const res = await fetch(publicAsset(file));
      if (!res.ok) throw new Error('فایل رژیم پیدا نشد');
      const blob = await res.blob();
      const name = String(file).split('/').pop() || 'plan.txt';
      const body = new FormData();
      body.append('photo', new File([blob], name, { type: blob.type || 'text/plain' }));
      const response = await fetch('/api/parse-meal-plan', { method: 'POST', body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'رژیم خوانده نشد');
      HNP.applyParsedPlan(data, HNP.dateKey(new Date()));
      if (status) status.textContent = 'به پلنر غذاییت اضافه شد';
      location.href = 'plan.html';
    } catch (err) {
      showDeskErr(err.message || 'افزودن به پلنر انجام نشد');
      if (status) status.hidden = true;
      if (btn) btn.disabled = false;
    }
  }

  function sportScope() {
    const user = viewer() || {};
    return user.id || user.email || 'guest';
  }

  function faToEn(value) {
    return String(value || '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  }

  function parseSportPlan(text) {
    const raw = String(text || '').replace(/\r/g, '');
    const days = {};
    const re = /روز\s*([0-9۰-۹]+)\s*[—\-:]?\s*([^\n]*)\n([\s\S]*?)(?=\nروز\s*[0-9۰-۹]|$)/g;
    let match;
    while ((match = re.exec(raw))) {
      const num = Number(faToEn(match[1]));
      if (!num) continue;
      const title = String(match[2] || '').replace(/^[—\-:]\s*/, '').trim() || `روز ${fa(num)}`;
      const exercises = String(match[3] || '')
        .split('\n')
        .map((line) => line.replace(/^[\s\-•]+/, '').trim())
        .filter(Boolean);
      days[num] = { title, exercises };
    }
    return days;
  }

  async function addSportToPlanner(file) {
    if (!file) {
      showDeskErr('فایل ورزشی پیدا نشد');
      return;
    }
    try {
      const res = await fetch(publicAsset(file));
      if (!res.ok) throw new Error('فایل ورزشی پیدا نشد');
      const week = parseSportPlan(await res.text());
      if (!Object.keys(week).length) throw new Error('تمرین داخل فایل پیدا نشد');
      const key = `hnp-sport-plan::${sportScope()}`;
      let plan = {};
      try { plan = JSON.parse(localStorage.getItem(key) || '{}'); } catch { plan = {}; }
      if (plan.week && Object.keys(plan.week).length && !window.confirm('مطمئنی می‌خواهی برنامهٔ ورزشی فعلی را عوض کنی؟')) return;
      localStorage.setItem(key, JSON.stringify({ week, dates: {} }));
      location.href = 'sport.html';
    } catch (err) {
      showDeskErr(err.message || 'افزودن به پلنر ورزشی انجام نشد');
    }
  }

  function linesHtml(text) {
    return `<div class="my-coach-pre">${String(text || '').split('\n').map((line) => {
      const html = esc(line).replace(/[0-9۰-۹]+(?:\s*[×xX*]\s*[0-9۰-۹]+)?/g, (chunk) => `<bdi dir="ltr">${chunk}</bdi>`);
      return `<div class="my-coach-line">${html}</div>`;
    }).join('')}</div>`;
  }

  function noteHtml(note, emptyText) {
    if (note?.text) {
      const when = note.at ? new Date(note.at).toLocaleDateString('fa-IR') : '';
      return `<div class="my-coach-note"><strong>یادداشت مربی</strong><p>${esc(note.text)}</p>${when ? `<small>${esc(when)}</small>` : ''}</div>`;
    }
    return `<p class="my-coach-empty">${esc(emptyText)}</p>`;
  }

  function ownedFiles(kind) {
    if (typeof HNP.ownedPlans !== 'function') return [];
    return HNP.ownedPlans().filter((item) => item && item.file && (item.kind || 'diet') === kind);
  }

  function ownedFilesHtml(kind) {
    const diet = kind === 'diet';
    const plans = ownedFiles(kind);
    const title = diet ? 'فایل‌های رژیم من' : 'فایل‌های ورزشی من';
    const empty = diet
      ? 'هنوز فایل رژیمی نداری. از صفحه مربی رژیم را بگیر.'
      : 'هنوز فایل ورزشی نداری. از صفحه مربی برنامه ورزشی را بگیر.';
    if (!plans.length) {
      return `<section class="athlete-desk-card">
        <h3>${title}</h3>
        <p class="my-coach-empty">${empty}</p>
      </section>`;
    }
    return `<section class="athlete-desk-card">
      <h3>${title}</h3>
      ${plans.map((plan) => `<div class="coach-file">
          <strong>${esc(plan.name)}</strong>
          <span>${esc(plan.coachName || '')}</span>
          <button type="button" class="btn btn-secondary" ${diet ? `data-use-plan="${esc(plan.file)}"` : `data-use-sport="${esc(plan.file)}"`}>${diet ? 'بگذار در برنامهٔ غذایی' : 'بگذار در برنامهٔ ورزشی'}</button>
        </div>`).join('')}
    </section>`;
  }

  function bindOwnedFiles() {
    document.querySelectorAll('[data-use-plan]').forEach((btn) => {
      btn.addEventListener('click', () => addDietToPlanner(btn.dataset.usePlan));
    });
    document.querySelectorAll('[data-use-sport]').forEach((btn) => {
      btn.addEventListener('click', () => addSportToPlanner(btn.dataset.useSport));
    });
  }

  function actionsHtml(coach) {
    const id = encodeURIComponent(coach.id);
    return `<div class="my-coach-actions">
      <a class="btn btn-secondary" href="plan.html">برنامه غذایی</a>
      <a class="btn btn-secondary" href="sport.html">برنامه ورزشی</a>
      <a class="btn btn-secondary" href="coach.html?id=${id}">صفحه مربی و فیلم‌ها</a>
      <a class="btn btn-secondary" href="reports.html">گزارش هفته</a>
    </div>`;
  }

  async function paintAthleteDesk() {
    const box = document.getElementById('athlete-desk');
    if (!box) return;
    const user = viewer();
    const role = String(user?.role || '').toLowerCase();
    if (!HNP.isLoggedIn()) {
      location.replace('login.html?next=' + encodeURIComponent('athlete-desk.html'));
      return;
    }
    if (role === 'coach' || (user.coachDeskId && role !== 'athlete' && !user.admin)) {
      location.replace('coach-desk.html');
      return;
    }
    const state = await loadFollowup();
    if (!state.coachId) {
      box.innerHTML = `
        <section class="athlete-desk-card">
          <div class="my-coach-head">
            <div>
              <h2>مربی من</h2>
              <p>هنوز مربی انتخاب نکردی. صفحه مربی را ببین و اگر خواستی انتخاب کن.</p>
            </div>
          </div>
          <div class="my-coach-actions">
            <a class="btn btn-secondary" href="coaches.html">دیدن مربی‌ها</a>
          </div>
        </section>
        ${ownedFilesHtml('diet')}
        ${ownedFilesHtml('sport')}`;
      bindOwnedFiles();
      return;
    }
    const bits = await todayBits(state);
    const photo = publicAsset(state.coach?.photo || '');
    const dietHtml = bits.diet.length
      ? `<ul>${bits.diet.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>`
      : bits.dietFallback
        ? linesHtml(bits.dietFallback)
        : '<p class="my-coach-empty">برای امروز وعده‌ای در پلنر نیست. رژیم مربی را به پلنر غذایی اضافه کن.</p>';
    const sportHtml = bits.sport
      ? linesHtml(bits.sport)
      : '<p class="my-coach-empty">برنامه ورزشی امروز در فایل مربی پیدا نشد.</p>';
    const canAddDiet = Boolean(bits.dietFile);
    box.innerHTML = `
      <section class="athlete-desk-card">
        <div class="my-coach-head">
          ${photo ? `<img src="${esc(photo)}" alt="">` : ''}
          <div>
            <h2>مربی من</h2>
            <p class="my-coach-name">${esc(state.coach?.name || 'مربی انتخاب‌شده')}</p>
            <p>${esc(state.coach?.title || state.coach?.specialty || '')}</p>
          </div>
        </div>
        <p class="my-coach-progress">${esc(weekLine())}</p>
      </section>
      <section class="athlete-desk-card">
        <h3>غذای امروز</h3>
        ${dietHtml}
        ${canAddDiet ? '<button type="button" class="btn btn-primary" id="btn-add-diet">اضافه کن به پلنر غذاییم</button>' : ''}
        <p class="note" id="desk-plan-status" hidden></p>
      </section>
      <section class="athlete-desk-card">
        <h3>ورزش امروز</h3>
        ${sportHtml}
        ${bits.sportFile ? '<button type="button" class="btn btn-primary" id="btn-add-sport">اضافه کن به پلنر ورزشی</button>' : ''}
      </section>
      ${ownedFilesHtml('diet')}
      ${ownedFilesHtml('sport')}
      <section class="athlete-desk-card">
        ${noteHtml(state.note, 'مربی هنوز یادداشتی برای تو ننوشته.')}
        ${actionsHtml(state.coach || { id: state.coachId })}
      </section>
    `;
    const addBtn = document.getElementById('btn-add-diet');
    if (addBtn) addBtn.addEventListener('click', () => addDietToPlanner(bits.dietFile));
    const sportBtn = document.getElementById('btn-add-sport');
    if (sportBtn) sportBtn.addEventListener('click', () => addSportToPlanner(bits.sportFile));
    bindOwnedFiles();
  }

  async function boot() {
    if (!window.HNP) return;
    await paintAthleteDesk();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  document.addEventListener('i18n:change', boot);
})();
