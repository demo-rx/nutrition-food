(function () {
  const NOTE_KEY = 'hnp-coach-notes';
  const SLOT_FA = {
    breakfast: 'صبحانه',
    snackAm: 'میان‌وعده ۱',
    lunch: 'ناهار',
    snackPm: 'میان‌وعده ۲',
    dinner: 'شام',
    snackNight: 'در طول روز ۲ واحد میوه',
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
    if (isStaticHost() && window.HNP && typeof HNP.pullRemoteUser === 'function') {
      try { await HNP.pullRemoteUser(); } catch { /* keep local session if pull fails */ }
    }
    let user = viewer();
    if (!user || user.role === 'coach' || user.coachDeskId && user.role !== 'athlete') {
      return { user, coach: null, note: null, coachId: '' };
    }
    let coach = null;
    let note = null;
    let thread = [];
    let athletePlan = null;
    let dietRequest = null;
    let coachRequest = user.coachRequest || null;
    let requestCoach = null;
    let connectedAt = null;
    let purchases = [];
    if (user.token && !isStaticHost()) {
      try {
        const meRes = await fetch('/api/me', { headers: { Authorization: 'Bearer ' + user.token } });
        const me = await readJson(meRes);
        if (meRes.ok && me?.user && typeof HNP.applyServerUser === 'function') {
          HNP.applyServerUser({ user: me.user, token: user.token });
          user = viewer() || user;
          coachRequest = user.coachRequest || me.user.coachRequest || null;
        }
        const res = await fetch('/api/me/followup', {
          headers: { Authorization: 'Bearer ' + user.token },
        });
        const data = await readJson(res);
        if (res.ok && data) {
          coach = data.coach || null;
          note = data.note || null;
          thread = Array.isArray(data.thread) ? data.thread : [];
          athletePlan = data.athletePlan || null;
          dietRequest = data.dietRequest || null;
          coachRequest = data.coachRequest || coachRequest;
          requestCoach = data.requestCoach || null;
          connectedAt = data.connectedAt || null;
          purchases = Array.isArray(data.purchases) ? data.purchases : [];
          if (Array.isArray(data.weights) && data.weights.length) writeWeightLog(data.weights);
        }
      } catch {
        /* local fallback */
      }
    }
    const coachId = String(user.coachId || '');
    const historyCoachId = !coachId && coachRequest?.status === 'ended' ? String(coachRequest.coachId || '') : '';
    const noteCoachId = coachId || historyCoachId;
    if (coachId && typeof HNP.expireDietRequest === 'function') {
      const beforeExpire = typeof HNP.dietRequestOf === 'function' ? HNP.dietRequestOf(coachId) : null;
      HNP.expireDietRequest(coachId);
      const afterExpire = typeof HNP.dietRequestOf === 'function' ? HNP.dietRequestOf(coachId) : null;
      if (isStaticHost() && typeof HNP.syncMyDietRemote === 'function' && beforeExpire?.status !== afterExpire?.status) {
        try { await HNP.syncMyDietRemote(); } catch { /* desk still shows local cycle */ }
      }
    }
    if (!athletePlan && noteCoachId && typeof HNP.athletePlanOf === 'function') athletePlan = HNP.athletePlanOf(noteCoachId);
    if (athletePlan) {
      const days = athletePlan.days && typeof athletePlan.days === 'object' ? athletePlan.days : {};
      athletePlan = {
        ...athletePlan,
        days,
        dietStatus: athletePlan.dietStatus || (Object.keys(days).length ? 'pending' : ''),
        dietBought: Boolean(athletePlan.dietBought) || athletePlan.dietStatus === 'accepted',
      };
      if (noteCoachId && typeof HNP.saveAthletePlan === 'function') HNP.saveAthletePlan(noteCoachId, athletePlan);
    }
    if (typeof HNP.trimSpecializedPlanner === 'function') HNP.trimSpecializedPlanner();
    if (noteCoachId && typeof HNP.dietRequestOf === 'function') dietRequest = dietRequest || HNP.dietRequestOf(noteCoachId);
    if (!coach && coachId) coach = await loadCoach(coachId);
    if (!requestCoach && coachRequest?.coachId) requestCoach = await loadCoach(coachRequest.coachId);
    if (!note && noteCoachId) note = localNote(noteCoachId, athleteIdOf(user));
    if (note && noteCoachId) {
      saveLocalNote(noteCoachId, athleteIdOf(user), {
        text: note.text,
        at: note.at || Date.now(),
        coachName: note.coachName || coach?.name || requestCoach?.name || '',
      });
    }
    if (noteCoachId && thread.length) writeThread(noteCoachId, thread);
    else if (noteCoachId) thread = readThread(noteCoachId);
    if (coachId && (athletePlan?.dietBought || athletePlan?.dietStatus === 'accepted') && typeof HNP.markSpecializedDiet === 'function') {
      HNP.markSpecializedDiet(coachId);
    }
    if (!connectedAt && coachId) connectedAt = coachRequest?.acceptedAt || coachRequest?.at || null;
    if (!purchases.length) purchases = localPurchases(user);
    return { user, coach, note, coachId, thread, athletePlan, dietRequest, coachRequest, requestCoach, connectedAt, purchases, historyCoachId };
  }

  function specializedTaken(state) {
    const coachId = state?.coachId || '';
    if (state?.athletePlan?.dietBought || state?.athletePlan?.dietStatus === 'accepted') return true;
    return Boolean(window.HNP && HNP.tookSpecializedDiet && HNP.tookSpecializedDiet(coachId));
  }

  function specializedOpen(state) {
    const cycle = typeof HNP.dietCycle === 'function'
      ? HNP.dietCycle(state?.dietRequest, state?.athletePlan)
      : { key: '' };
    return ['requested', 'seen', 'preparing', 'ready', 'paid'].includes(cycle.key);
  }

  function hidePublicDiet(state) {
    return specializedTaken(state) || specializedOpen(state);
  }

  function todayDietLines(dateKey) {
    const lines = [];
    (HNP.SLOT_ORDER || []).forEach((slot) => {
      const planned = HNP.getCoachSlot(dateKey, slot);
      if (planned?.name) lines.push(`${slotLabel(slot)}: ${planned.name}`);
    });
    return lines;
  }

  function slotChoiceList(slotData) {
    if (!slotData) return [];
    const name = String(slotData.name || '').trim();
    const alts = Array.isArray(slotData.alts) ? slotData.alts : [];
    return [name, ...alts].map((item) => String(item || '').trim()).filter(Boolean);
  }

  function choiceKey(list) {
    return [...new Set((list || []).map((item) => String(item || '').trim()).filter(Boolean))].sort().join('\n');
  }

  function choiceText(list) {
    return (list || []).join(' یا ');
  }

  function newSlotChoices(plan, slot) {
    const menu = plan?.dietMenu && typeof plan.dietMenu === 'object' ? plan.dietMenu : {};
    const saved = Array.isArray(menu[slot]) ? menu[slot].map((item) => String(item || '').trim()).filter(Boolean) : [];
    if (saved.length) return saved;
    const today = HNP.dateKey(new Date());
    const dates = Object.keys(plan?.days || {}).filter((key) => key >= today).sort();
    return slotChoiceList(dates.length ? (plan.days[dates[0]] || {})[slot] : null);
  }

  function plannerCompareDate() {
    const today = HNP.dateKey(new Date());
    if (todayDietLines(today).length) return today;
    const all = typeof HNP.getCoachPlan === 'function' ? HNP.getCoachPlan() : {};
    return Object.keys(all || {}).filter((key) => key >= today && todayDietLines(key).length).sort()[0] || today;
  }

  function plannerHasUpcomingDiet() {
    const today = HNP.dateKey(new Date());
    if (todayDietLines(today).length) return true;
    if (typeof HNP.getCoachPlan !== 'function') return false;
    const all = HNP.getCoachPlan() || {};
    return Object.keys(all).some((key) => key >= today && todayDietLines(key).length);
  }

  function isDietRevision(plan) {
    return Boolean(plan?.dietBought) && String(plan?.dietStatus || '') === 'pending' && plannerHasUpcomingDiet();
  }

  function dietDiffRows(plan) {
    const date = plannerCompareDate();
    return (HNP.SLOT_ORDER || []).map((slot) => {
      const prev = slotChoiceList(HNP.getCoachSlot(date, slot));
      const next = newSlotChoices(plan, slot);
      if (!prev.length && !next.length) return null;
      return { slot, prev, next, changed: choiceKey(prev) !== choiceKey(next) };
    }).filter(Boolean);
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
    const dietFile = '';
    let sport = '';
    if (sportFile && (ownedSport || state.user?.ownedSport?.[state.coachId] || state.coachId)) {
      sport = todaySportBlock(await fetchText(sportFile), date);
    }
    const dietFallback = '';
    return { diet, dietFallback, sport, ownedDiet, ownedSport, dietFile, sportFile };
  }

  function showDeskErr(text) {
    const err = document.getElementById('err');
    if (!err) return;
    err.hidden = !text;
    err.textContent = text || '';
  }

  function parsePlanText(text) {
    if (window.HNP_PARSE_PLAN && typeof HNP_PARSE_PLAN.parseChoiceListPlan === 'function') {
      return HNP_PARSE_PLAN.parseChoiceListPlan(text);
    }
    return null;
  }

  async function parseDietFile(file) {
    const res = await fetch(publicAsset(file));
    if (!res.ok) throw new Error('فایل رژیم پیدا نشد');
    const name = String(file).split('/').pop() || 'plan.txt';
    const blob = await res.blob();
    const asText = /\.txt$/i.test(name) || String(blob.type || '').startsWith('text/');
    if (asText) {
      const parsed = parsePlanText(await blob.text());
      if (parsed) return parsed;
    }
    if (isStaticHost()) throw new Error('رژیم خوانده نشد');
    const body = new FormData();
    body.append('photo', new File([blob], name, { type: blob.type || 'text/plain' }));
    const response = await fetch('/api/parse-meal-plan', { method: 'POST', body });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'رژیم خوانده نشد');
    return data;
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
      const data = await parseDietFile(file);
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
      const sportPlan = { week, dates: {} };
      localStorage.setItem(key, JSON.stringify(sportPlan));
      const user = viewer();
      if (user?.token && !isStaticHost()) {
        fetch('/api/me/sport', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ sport: sportPlan }),
        }).catch(() => {});
      }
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

  function ownedFilesHtml(kind, hidePublicDiet) {
    const diet = kind === 'diet';
    const plans = hidePublicDiet && diet ? [] : ownedFiles(kind);
    const title = diet ? 'فایل‌های رژیم من' : 'فایل‌های ورزشی من';
    const empty = diet
      ? (hidePublicDiet
        ? 'تا برنامه تخصصی تأیید نشده، فایل رژیم عمومی اینجا نمی‌آید.'
        : 'هنوز فایل رژیمی نداری. از صفحه مربی رژیم را بگیر.')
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

  const GOAL_FA = {
    lose: 'کاهش وزن',
    gain: 'افزایش حجم',
    fit: 'تناسب اندام',
    perf: 'عملکرد ورزشی',
  };
  const STATUS_FA = {
    followed: 'مطابق برنامه',
    altOk: 'جایگزین مجاز',
    substitute: 'غذای دیگری خورده',
    missed: 'ثبت نشده',
  };

  function userScope() {
    const user = viewer() || {};
    return user.id || user.email || 'guest';
  }

  function weightKey() {
    return `hnp-weight-log::${userScope()}`;
  }

  function messageKey(coachId) {
    return `hnp-athlete-message::${coachId || ''}:${userScope()}`;
  }

  function threadKey(coachId) {
    return `hnp-coach-thread::${coachId || ''}:${userScope()}`;
  }

  function readWeightLog() {
    try {
      const rows = JSON.parse(localStorage.getItem(weightKey()) || '[]');
      return Array.isArray(rows) ? rows.filter((row) => row && row.date && Number(row.kg) > 0) : [];
    } catch {
      return [];
    }
  }

  function writeWeightLog(rows) {
    localStorage.setItem(weightKey(), JSON.stringify(rows.slice(0, 60)));
  }

  function readAthleteMessage(coachId) {
    try {
      return JSON.parse(localStorage.getItem(messageKey(coachId)) || 'null');
    } catch {
      return null;
    }
  }

  function writeAthleteMessage(coachId, message) {
    localStorage.setItem(messageKey(coachId), JSON.stringify(message));
  }

  function readThread(coachId) {
    try {
      const rows = JSON.parse(localStorage.getItem(threadKey(coachId)) || '[]');
      if (Array.isArray(rows) && rows.length) return rows.filter((row) => row && row.text);
    } catch {
      /* fall through */
    }
    const saved = readAthleteMessage(coachId);
    return saved?.text ? [{ from: 'athlete', text: saved.text, at: saved.at, coachId }] : [];
  }

  function writeThread(coachId, rows) {
    localStorage.setItem(threadKey(coachId), JSON.stringify((rows || []).slice(-20)));
  }

  function parseKg(value) {
    const n = Number(faToEn(value).replace(',', '.'));
    return Number.isFinite(n) ? n : NaN;
  }

  function todaySportStatus() {
    const key = HNP.dateKey(new Date());
    let plan = {};
    try { plan = JSON.parse(localStorage.getItem(`hnp-sport-plan::${userScope()}`) || '{}'); } catch { plan = {}; }
    const saved = plan.dates && plan.dates[key];
    if (saved && Array.isArray(saved.exercises) && saved.exercises.length) {
      const done = saved.exercises.filter((item) => item && item.done).length;
      return { total: saved.exercises.length, done, title: saved.title || 'تمرین امروز' };
    }
    const weekDay = sportDayNumber(new Date());
    const fromWeek = plan.week && plan.week[weekDay];
    const exercises = Array.isArray(fromWeek?.exercises) ? fromWeek.exercises : [];
    return { total: exercises.length, done: 0, title: fromWeek?.title || '' };
  }

  function todayReport() {
    const date = new Date();
    const key = HNP.dateKey(date);
    const totals = typeof HNP.dayTotals === 'function' ? HNP.dayTotals(key) : { calories: 0, count: 0 };
    const slots = [];
    (HNP.SLOT_ORDER || []).forEach((slot) => {
      const result = typeof HNP.slotStatus === 'function' ? HNP.slotStatus(key, slot) : { status: 'none' };
      if (!result || result.status === 'none') return;
      slots.push({ slot, status: result.status });
    });
    return { totals, slots, sport: todaySportStatus() };
  }

  function goalHtml() {
    const profile = typeof HNP.getProfile === 'function' ? HNP.getProfile() : {};
    const target = typeof HNP.getCalorieTarget === 'function' ? HNP.getCalorieTarget() : 2000;
    const eaten = todayReport().totals.calories || 0;
    const goal = GOAL_FA[profile.goal] || 'هنوز نوع هدف ثبت نشده';
    const targetWeight = profile.targetWeight ? `${fa(profile.targetWeight)} کیلو` : 'هنوز وزن هدف ثبت نشده';
    const options = Object.keys(GOAL_FA).map((key) => `<option value="${key}" ${profile.goal === key ? 'selected' : ''}>${GOAL_FA[key]}</option>`).join('');
    return `<section class="athlete-desk-card">
      <h3>هدف تغذیه امروز</h3>
      <p>هدف کالری: ${fa(target)}</p>
      <p>کالری ثبت‌شده امروز: ${fa(Math.round(eaten))}</p>
      <p>نوع هدف: ${esc(goal)}</p>
      <p>وزن هدف: ${esc(targetWeight)}</p>
      <label class="desk-field">نوع هدف
        <select id="desk-goal">
          <option value="">انتخاب کن</option>
          ${options}
        </select>
      </label>
      <label class="desk-field">وزن هدف (کیلو)
        <input id="desk-target-weight" type="text" inputmode="decimal" value="${esc(profile.targetWeight || '')}" placeholder="مثلاً ۶۵">
      </label>
      <label class="desk-field">هدف کالری روزانه
        <input id="desk-calorie-target" type="text" inputmode="numeric" value="${esc(target)}" placeholder="۲۰۰۰">
      </label>
      <button type="button" class="btn btn-primary" id="btn-save-goal">ذخیره هدف تغذیه</button>
      <p class="note" id="goal-status" hidden></p>
    </section>`;
  }

  function todayReportHtml() {
    const report = todayReport();
    const lines = report.slots.length
      ? `<ul>${report.slots.map((item) => `<li>${esc(slotLabel(item.slot))}: ${esc(STATUS_FA[item.status] || item.status)}</li>`).join('')}</ul>`
      : '<p class="my-coach-empty">برای امروز وعده برنامه‌ای نیست.</p>';
    const sportLine = report.sport.total
      ? `تمرین امروز: ${fa(report.sport.done)} از ${fa(report.sport.total)} حرکت انجام شده`
      : 'تمرین امروز: برنامه‌ای برای تیک زدن نیست';
    return `<section class="athlete-desk-card">
      <h3>گزارش امروز</h3>
      <p>وعده‌های ثبت‌شده: ${fa(report.totals.count || 0)}</p>
      <p>کالری امروز: ${fa(Math.round(report.totals.calories || 0))}</p>
      <p>${esc(sportLine)}</p>
      ${lines}
    </section>`;
  }

  function weightChartHtml(rows) {
    const points = rows.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(-8);
    if (points.length < 2) return '';
    const values = points.map((row) => Number(row.kg));
    const min = Math.min(...values) - 1;
    const max = Math.max(...values) + 1;
    const span = max - min || 1;
    const coords = points.map((row, i) => {
      const x = 24 + (i * 272) / (points.length - 1);
      const y = 24 + (1 - (Number(row.kg) - min) / span) * 92;
      return { x, y, row };
    });
    const line = coords.map((point, i) => `${i ? 'L' : 'M'}${point.x},${point.y}`).join(' ');
    const dots = coords.map((point) => `<circle cx="${point.x}" cy="${point.y}" r="4" fill="#15803d"></circle>`).join('');
    return `<svg class="desk-weight-chart" viewBox="0 0 320 140" role="img" aria-label="نمودار وزن">${line ? `<path d="${line}" fill="none" stroke="#16a34a" stroke-width="2.5"></path>` : ''}${dots}</svg>`;
  }

  function weightHtml() {
    const rows = readWeightLog().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const profile = typeof HNP.getProfile === 'function' ? HNP.getProfile() : {};
    const latest = rows[0];
    const target = Number(profile.targetWeight);
    let progress = 'هنوز وزنی ثبت نشده.';
    if (latest && target > 0) {
      const gap = Math.round((Number(latest.kg) - target) * 10) / 10;
      progress = gap === 0
        ? 'به وزن هدف رسیدی.'
        : `آخرین وزن ${fa(latest.kg)} کیلو است و تا هدف ${fa(Math.abs(gap))} کیلو فاصله داری.`;
    } else if (latest) {
      progress = `آخرین وزن ثبت‌شده ${fa(latest.kg)} کیلو است.`;
    }
    const history = rows.length
      ? `<ul class="desk-weight-list">${rows.slice(0, 8).map((row) => `<li>${esc(new Date(`${row.date}T12:00:00`).toLocaleDateString('fa-IR'))}: ${fa(row.kg)} کیلو</li>`).join('')}</ul>`
      : '';
    return `<section class="athlete-desk-card">
      <h3>ثبت وزن امروز</h3>
      <label class="desk-field">وزن امروز (کیلو)
        <input id="desk-weight" type="text" inputmode="decimal" placeholder="مثلاً ۶۸">
      </label>
      <button type="button" class="btn btn-primary" id="btn-save-weight">ذخیره وزن</button>
      <p class="note" id="weight-status" hidden></p>
      <h3>پیشرفت وزن</h3>
      <p>${esc(progress)}</p>
      ${weightChartHtml(rows)}
      ${history}
    </section>`;
  }

  function messageHtml(coachId) {
    if (!coachId) return '';
    const thread = readThread(coachId);
    const history = thread.length
      ? thread.slice(-8).map((item) => {
        const who = item.from === 'coach' ? 'مربی' : 'تو';
        const when = item.at ? new Date(item.at).toLocaleDateString('fa-IR') : '';
        return `<div class="my-coach-note"><strong>${who}</strong><p>${esc(item.text)}</p>${when ? `<small>${esc(when)}</small>` : ''}</div>`;
      }).join('')
      : '<p class="my-coach-empty">هنوز پیامی رد و بدل نشده.</p>';
    return `<section class="athlete-desk-card">
      <h3>پیام به مربی</h3>
      <div class="desk-thread">${history}</div>
      <label class="desk-field">پیام جدید
        <textarea id="desk-coach-message" maxlength="500" placeholder="مثلاً امروز ناهار را کامل خوردم"></textarea>
      </label>
      <button type="button" class="btn btn-primary" id="btn-save-message">ارسال پیام</button>
      <p class="note" id="message-status" hidden></p>
    </section>`;
  }

  function dietPriceLabel(coach) {
    const price = Number(coach?.planPrice ?? 99000);
    return `${fa(price.toLocaleString('en-US'))} تومان`;
  }

  function dietPlanHtml(plan, coach) {
    const status = plan?.dietStatus || '';
    if (status === 'accepted') {
      return `<section class="athlete-desk-card"><h3>برنامه غذایی مربی</h3><p class="note">این برنامه را خریدی، قبول کردی و وارد برنامه غذایی‌ات شد.</p></section>`;
    }
    if (status === 'declined') {
      return `<section class="athlete-desk-card"><h3>برنامه غذایی مربی</h3><p class="note">این برنامه را رد کردی. برنامه غذایی‌ات عوض نشد.</p></section>`;
    }
    if (status !== 'pending') return '';
    const today = HNP.dateKey(new Date());
    const dates = Object.keys(plan?.days || {}).filter((key) => key >= today).sort();
    if (!dates.length) return '';
    const menu = plan?.dietMenu && typeof plan.dietMenu === 'object' ? plan.dietMenu : {};
    const firstDay = plan.days[dates[0]] || {};
    const lines = (HNP.SLOT_ORDER || []).map((slot) => {
      const saved = Array.isArray(menu[slot]) ? menu[slot] : [];
      const planned = firstDay[slot];
      const choices = (saved.length ? saved : [planned?.name, ...(planned?.alts || [])])
        .map((item) => String(item || '').trim())
        .filter(Boolean);
      if (!choices.length) return '';
      return `<li><b>${esc(slot === 'snackNight' ? SLOT_FA.snackNight : slotLabel(slot))}:</b> ${choices.map(esc).join(' یا ')}</li>`;
    }).filter(Boolean);
    if (!lines.length) return '';
    const notes = String(plan?.dietNotes || '').trim();
    const bought = Boolean(plan?.dietBought);
    const revision = isDietRevision(plan);
    const diff = revision ? dietDiffRows(plan) : [];
    const changedCount = diff.filter((row) => row.changed).length;
    const diffHtml = revision
      ? `<ul class="diet-diff">${diff.map((row) => {
        const label = row.slot === 'snackNight' ? SLOT_FA.snackNight : slotLabel(row.slot);
        if (!row.changed) {
          return `<li><b>${esc(label)}</b><span>همان قبلی</span></li>`;
        }
        return `<li class="is-changed"><b>${esc(label)} عوض شده</b><span>قبلی: ${esc(choiceText(row.prev) || 'خالی')}</span><span>جدید: ${esc(choiceText(row.next) || 'خالی')}</span></li>`;
      }).join('')}</ul>`
      : `<ul>${lines.join('')}</ul>`;
    const revisionActions = revision
      ? `<button type="button" class="btn btn-primary" id="btn-replace-diet-plan">پلن جدید را جایگزین کن</button>
      <button type="button" class="btn btn-secondary" id="btn-merge-diet-plan">فقط تغییرهای جدید را به پلن اضافه کن</button>
      <button type="button" class="btn btn-secondary" id="btn-later-diet-plan">فعلاً نه</button>
      <button type="button" class="btn btn-secondary" id="btn-decline-diet-plan">رد کن</button>`
      : '';
    return `<section class="athlete-desk-card" id="${revision ? 'diet-revision' : 'diet-plan-card'}">
      <h3>برنامه غذایی مربی</h3>
      <p class="note">${revision
        ? 'مربی در این برنامه تغییر داده. پلنر هنوز برنامه قبلی است. خودت انتخاب کن برنامه جدید جایش بنشیند، یا فقط تغییرهای جدید به پلن فعلی اضافه شود.'
        : (bought ? 'پرداخت موفق بود. اگر تأیید کنی وارد برنامه غذایی‌ات می‌شود.' : 'برنامه آماده شده. پرداخت هنوز انجام نشده. بعد از خرید و تأیید، برنامه غذایی‌ات پر می‌شود.')}</p>
      <p class="note">${revision
        ? (changedCount ? `${fa(changedCount)} وعده عوض شده. این برنامه برای ${fa(dates.length)} روز است.` : `متن وعده‌ها همان است. این برنامه برای ${fa(dates.length)} روز است.`)
        : `این برنامه برای ${fa(dates.length)} روز است. هر وعده چند انتخاب دارد.`}</p>
      ${diffHtml}
      ${notes ? `<p class="note">${esc(notes).replace(/\n/g, '<br>')}</p>` : ''}
      ${revisionActions}
      <p class="note" id="athlete-plan-status" hidden></p>
    </section>`;
  }

  function sportPlanHtml(plan) {
    const status = plan?.sportStatus || '';
    if (status === 'accepted') {
      return `<section class="athlete-desk-card"><h3>برنامه ورزشی مربی</h3><p class="note">این برنامه را قبول کردی و وارد برنامه ورزشی‌ات شد.</p></section>`;
    }
    if (status === 'declined') {
      return `<section class="athlete-desk-card"><h3>برنامه ورزشی مربی</h3><p class="note">این برنامه را رد کردی. برنامه ورزشی‌ات عوض نشد.</p></section>`;
    }
    if (status !== 'pending') return '';
    const today = HNP.dateKey(new Date());
    const dates = Object.keys(plan?.sportDays || {}).filter((key) => key >= today).sort().slice(0, 7);
    if (!dates.length) return '';
    const blocks = dates.map((key) => {
      const day = plan.sportDays[key] || {};
      const lines = (day.exercises || []).map((item) => `<li>${esc(item.name || item)}</li>`).join('');
      if (!lines) return '';
      const title = key === today ? 'امروز' : new Date(`${key}T12:00:00`).toLocaleDateString('fa-IR');
      return `<p class="my-coach-name">${esc(title)}${day.title ? ` · ${esc(day.title)}` : ''}</p><ul>${lines}</ul>`;
    }).filter(Boolean);
    if (!blocks.length) return '';
    return `<section class="athlete-desk-card">
      <h3>برنامه ورزشی مربی</h3>
      <p class="note">اگر تأیید کنی وارد برنامه ورزشی‌ات می‌شود.</p>
      ${blocks.join('')}
      <button type="button" class="btn btn-primary" id="btn-accept-sport-plan">تأیید و بگذار در برنامه ورزشی</button>
      <button type="button" class="btn btn-secondary" id="btn-decline-sport-plan">رد کن</button>
      <p class="note" id="athlete-sport-status" hidden></p>
    </section>`;
  }

  function dietCycleHtml(coachId, dietRequest, athletePlan, coach) {
    if (!coachId) return '';
    const cycle = typeof HNP.dietCycle === 'function'
      ? HNP.dietCycle(dietRequest, athletePlan)
      : { key: 'none', label: '', canRequest: true, steps: [] };
    const steps = (cycle.steps || []).map((step) => (
      `<li class="diet-cycle-step is-${esc(step.state)}"><span>${esc(step.label)}</span></li>`
    )).join('');
    const orderId = dietRequest?.id ? `<p class="diet-order-id">شناسه سفارش: <strong dir="ltr">${esc(dietRequest.id)}</strong></p>` : '';
    const orderDateFa = (ms) => {
      const n = Number(ms || 0);
      return n ? new Date(n).toLocaleDateString('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' }) : '';
    };
    const orderDates = cycle.registeredAt
      ? `<p class="note">تاریخ ثبت سفارش: ${esc(orderDateFa(cycle.registeredAt))}</p>
      ${cycle.dueAt ? `<p class="note">مهلت تحویل: ${esc(orderDateFa(cycle.dueAt))}</p>` : ''}
      ${cycle.delayed ? '<p class="diet-order-delay">تأخیر در تحویل</p>' : ''}`
      : '';
    const declineNote = cycle.key === 'declined' && cycle.declineReason
      ? `<p class="note">دلیل رد مربی: ${esc(cycle.declineReason)}</p>`
      : '';
    const historyRows = Array.isArray(dietRequest?.history) ? dietRequest.history : [];
    const historyHtml = historyRows.length
      ? `<details class="diet-order-history"><summary>سابقه سفارش‌های قبلی</summary><ul>${historyRows.map((row) => `<li><strong dir="ltr">${esc(row.id || 'بدون شناسه')}</strong> · ${esc(row.status || '')}</li>`).join('')}</ul></details>`
      : '';
    const snap = dietRequest?.snapshot && typeof dietRequest.snapshot === 'object' ? dietRequest.snapshot : null;
    const snapHtml = snap
      ? `<p class="note">اطلاعات ثبت‌شده برای تدوین برنامه: قد ${esc(snap.heightCm || '—')}، وزن ${esc(snap.weightKg || '—')}، وزن هدف ${esc(snap.targetWeight || '—')}${snap.allergies ? `، حساسیت: ${esc(snap.allergies)}` : ''}</p>`
      : '';
    const requestBtn = cycle.canRequest
      ? `<p class="note">اگر رژیم مخصوص خودت را می‌خواهی، نه فایل عمومی مربی، درخواست بده. مربی در میز کارش می‌بیند و برایت برنامه می‌نویسد.</p>
      <label class="desk-field">حساسیت یا غذای ممنوع
        <textarea id="diet-order-allergies" maxlength="400" placeholder="اگر نداری خالی بگذار"></textarea>
      </label>
      <button type="button" class="btn btn-primary" id="btn-diet-request">درخواست رژیم تخصصی</button>`
      : '';
    const buyLabel = window.HNP && HNP.isPremium()
      ? 'خرید برنامه غذایی'
      : 'خرید برنامه غذایی';
    const revision = cycle.key === 'paid' && isDietRevision(athletePlan);
    const canSell = !coach || (coach.approved !== false && coach.active !== false);
    const sellNote = coach && coach.approved === false
      ? '<p class="note">این مربی هنوز تأیید نشده و سفارش پولی نمی‌گیرد.</p>'
      : (coach && coach.active === false
        ? '<p class="note">این مربی الان فعال نیست و سفارش پولی نمی‌گیرد.</p>'
        : '');
    const nextBtn = cycle.key === 'ready'
      ? `${canSell ? `<button type="button" class="btn btn-primary" id="btn-buy-diet-plan">${esc(buyLabel)}</button>` : sellNote}
      <button type="button" class="btn btn-secondary" id="btn-decline-diet-plan">رد کن</button>`
      : (cycle.key === 'paid'
        ? (revision
          ? '<button type="button" class="btn btn-primary" id="btn-goto-diet-revision">ببین چه چیزی عوض شده</button>'
          : `<button type="button" class="btn btn-primary" id="btn-accept-diet-plan">تأیید و بگذار در برنامه غذایی</button>
      <button type="button" class="btn btn-secondary" id="btn-decline-diet-plan">رد کن</button>`)
        : '');
    const cycleLabel = revision
      ? 'مربی برنامه غذایی را تغییر داده. پایین، زیر برنامه غذایی مربی، انتخاب کن پلن جدید جایش بنشیند یا فقط تغییرها اضافه شود.'
      : cycle.label;
    return `<section class="athlete-desk-card diet-cycle-card">
      <h3>وضعیت رژیم تخصصی</h3>
      ${orderId}
      ${orderDates}
      <p class="diet-cycle-now">${esc(cycleLabel)}</p>
      ${declineNote}
      ${snapHtml}
      <ol class="diet-cycle">${steps}</ol>
      ${requestBtn}
      ${nextBtn}
      ${historyHtml}
      <p class="note" id="diet-request-status" hidden></p>
    </section>`;
  }

  function userCardsHtml(coachId, athletePlan, coach, dietRequest) {
    return `${goalHtml()}${todayReportHtml()}${weightHtml()}${dietPlanHtml(athletePlan, coach)}${sportPlanHtml(athletePlan)}${messageHtml(coachId)}`;
  }

  async function saveTodayWeight() {
    const status = document.getElementById('weight-status');
    const kg = parseKg(document.getElementById('desk-weight')?.value || '');
    if (!(kg >= 30 && kg <= 250)) {
      if (status) {
        status.hidden = false;
        status.textContent = 'وزن را بین ۳۰ تا ۲۵۰ کیلو بنویس';
      }
      return;
    }
    const date = HNP.dateKey(new Date());
    const rows = readWeightLog().filter((row) => row.date !== date);
    rows.unshift({ date, kg: Math.round(kg * 10) / 10, at: Date.now() });
    writeWeightLog(rows);
    const user = viewer();
    if (user?.token && !isStaticHost()) {
      try {
        await fetch('/api/me/weights', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ date, kg }),
        });
      } catch {
        /* local copy stays */
      }
    }
    await paintAthleteDesk();
  }

  async function saveAthleteMessage(coachId) {
    const status = document.getElementById('message-status');
    const text = String(document.getElementById('desk-coach-message')?.value || '').replace(/\s+/g, ' ').trim();
    if (text.length < 2) {
      if (status) {
        status.hidden = false;
        status.textContent = 'پیام را بنویس';
      }
      return;
    }
    const message = { text: text.slice(0, 500), at: Date.now(), coachId, from: 'athlete' };
    writeAthleteMessage(coachId, message);
    writeThread(coachId, [...readThread(coachId), message]);
    const user = viewer();
    if (user?.token && !isStaticHost()) {
      try {
        const res = await fetch('/api/me/coach-message', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: message.text }),
        });
        const data = await readJson(res);
        if (res.ok && Array.isArray(data?.thread)) writeThread(coachId, data.thread);
      } catch {
        /* local copy stays */
      }
    }
    await paintAthleteDesk();
  }

  async function saveDeskGoal() {
    const status = document.getElementById('goal-status');
    const profile = typeof HNP.getProfile === 'function' ? HNP.getProfile() : {};
    const goal = String(document.getElementById('desk-goal')?.value || '').trim();
    const targetWeight = faToEn(document.getElementById('desk-target-weight')?.value || '').trim();
    const calorie = Number(faToEn(document.getElementById('desk-calorie-target')?.value || ''));
    if (!goal || !(Number(targetWeight) >= 30 && Number(targetWeight) <= 250) || !(calorie >= 1000 && calorie <= 5000)) {
      if (status) {
        status.hidden = false;
        status.textContent = 'نوع هدف، وزن هدف و کالری بین ۱۰۰۰ تا ۵۰۰۰ را کامل کن';
      }
      return;
    }
    try {
      HNP.setCalorieTarget(calorie);
      await HNP.saveProfile({ ...profile, goal, targetWeight, music: profile.music });
      if (status) {
        status.hidden = false;
        status.textContent = 'هدف تغذیه ذخیره شد';
      }
      await paintAthleteDesk();
    } catch (err) {
      if (status) {
        status.hidden = false;
        status.textContent = err.message || 'هدف ذخیره نشد';
      }
    }
  }

  function applyDietPlan(plan) {
    const today = HNP.dateKey(new Date());
    const dates = Object.keys(plan?.days || {}).filter((key) => key >= today);
    if (!dates.length || typeof HNP.setCoachSlot !== 'function') return false;
    dates.forEach((key) => {
      const slots = plan.days[key] || {};
      (HNP.SLOT_ORDER || []).forEach((slot) => {
        const name = slots[slot]?.name;
        if (name) HNP.setCoachSlot(key, slot, { name, alts: slots[slot].alts || [] });
      });
    });
    if (typeof HNP.trimSpecializedPlanner === 'function') HNP.trimSpecializedPlanner();
    return true;
  }

  function applyDietPlanChanges(plan) {
    const today = HNP.dateKey(new Date());
    const dates = Object.keys(plan?.days || {}).filter((key) => key >= today);
    if (!dates.length || typeof HNP.setCoachSlot !== 'function') return false;
    dates.forEach((key) => {
      const slots = plan.days[key] || {};
      (HNP.SLOT_ORDER || []).forEach((slot) => {
        const nextChoices = slotChoiceList(slots[slot]).length
          ? slotChoiceList(slots[slot])
          : newSlotChoices({ ...plan, days: { [key]: slots } }, slot);
        const prevChoices = slotChoiceList(HNP.getCoachSlot(key, slot));
        if (choiceKey(prevChoices) === choiceKey(nextChoices)) return;
        const name = String(slots[slot]?.name || nextChoices[0] || '').trim();
        HNP.setCoachSlot(key, slot, { name, alts: slots[slot]?.alts || nextChoices.slice(1) });
      });
    });
    if (typeof HNP.trimSpecializedPlanner === 'function') HNP.trimSpecializedPlanner();
    return true;
  }

  function applySportPlan(plan) {
    const today = HNP.dateKey(new Date());
    const dates = Object.keys(plan?.sportDays || {}).filter((key) => key >= today);
    if (!dates.length) return false;
    const key = `hnp-sport-plan::${sportScope()}`;
    let sport = {};
    try { sport = JSON.parse(localStorage.getItem(key) || '{}'); } catch { sport = {}; }
    if (!sport.dates || typeof sport.dates !== 'object') sport.dates = {};
    dates.forEach((date) => {
      const day = plan.sportDays[date] || {};
      sport.dates[date] = {
        title: day.title || 'تمرین مربی',
        exercises: (day.exercises || []).map((item) => ({ name: item.name || item, done: false })),
      };
    });
    localStorage.setItem(key, JSON.stringify(sport));
    const user = viewer();
    if (user?.token && !isStaticHost()) {
      fetch('/api/me/sport', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sport }),
      }).catch(() => {});
    }
    return true;
  }

  async function answerAssignedPlan(kind, accept, plan, mode) {
    const status = document.getElementById(kind === 'sport' ? 'athlete-sport-status' : 'athlete-plan-status');
    const user = viewer();
    if (kind === 'diet' && mode === 'later') {
      if (status) {
        status.hidden = false;
        status.textContent = 'پلنر عوض نشد. هر وقت خواستی از همین‌جا انتخاب کن.';
      }
      return;
    }
    if (accept) {
      if (kind === 'diet' && !plan?.dietBought) {
        showDeskErr('اول برنامه غذایی را بخر');
        return;
      }
      const already = kind === 'sport'
        ? Boolean(Object.keys(plan?.sportDays || {}).length)
        : todayDietLines(HNP.dateKey(new Date())).length > 0;
      const revision = kind === 'diet' && isDietRevision(plan);
      const ask = kind === 'sport'
        ? 'این برنامه ورزشی وارد پلنر ورزشی‌ات شود؟'
        : (revision && mode === 'changes'
          ? 'فقط وعده‌هایی که عوض شده در پلنر به‌روز شود؟'
          : (already ? 'برنامه غذایی فعلی عوض شود و برنامه جدید جایش بنشیند؟' : 'این برنامه وارد برنامه غذایی‌ات شود؟'));
      if (!window.confirm(ask)) return;
    }
    if (user?.token && !isStaticHost()) {
      try {
        const res = await fetch('/api/me/assigned-plan', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind, accept }),
        });
        const data = await readJson(res);
        if (!res.ok) {
          showDeskErr(data?.error || 'تأیید ثبت نشد');
          return;
        }
      } catch {
        showDeskErr('تأیید ثبت نشد');
        return;
      }
    } else if (isStaticHost() && plan && typeof HNP.saveAthletePlan === 'function') {
      const coachId = String(user?.coachId || '');
      const next = { ...plan };
      if (kind === 'sport') next.sportStatus = accept ? 'accepted' : 'declined';
      else {
        next.dietStatus = accept ? 'accepted' : 'declined';
        next.dietBought = Boolean(next.dietBought) || accept;
        if (typeof HNP.setDietRequest === 'function') HNP.setDietRequest(coachId, accept ? 'accepted' : 'declined', accept ? {} : { declinedBy: 'athlete' });
        if (accept && typeof HNP.markSpecializedDiet === 'function') HNP.markSpecializedDiet(coachId);
      }
      HNP.saveAthletePlan(coachId, next);
      if (typeof HNP.syncMyDietRemote === 'function') {
        try { await HNP.syncMyDietRemote(); } catch (err) {
          showDeskErr(err.message || 'تأیید در حساب مشترک ذخیره نشد');
          return;
        }
      }
    }
    if (accept) {
      if (kind === 'sport') applySportPlan(plan);
      else if (mode === 'changes') applyDietPlanChanges(plan);
      else applyDietPlan(plan);
    }
    if (status) {
      status.hidden = false;
      status.textContent = accept
        ? (kind === 'sport'
          ? 'برنامه وارد پلنر ورزشی شد'
          : (mode === 'changes' ? 'فقط تغییرهای جدید به پلنر اضافه شد' : 'برنامه وارد پلنر غذایی شد'))
        : 'برنامه رد شد و پلنر عوض نشد';
    }
    await paintAthleteDesk();
  }

  async function buyAssignedDiet() {
    const status = document.getElementById('athlete-plan-status');
    const user = viewer();
    const coachId = String(user?.coachId || '');
    try {
      const coach = window.HNP_COACHES ? await HNP_COACHES.getCoach(coachId) : null;
      if (coach && (coach.approved === false || coach.active === false)) {
        showDeskErr(coach.approved === false
          ? 'این مربی هنوز تأیید نشده و سفارش پولی نمی‌گیرد'
          : 'این مربی الان فعال نیست و سفارش پولی نمی‌گیرد');
        return;
      }
    } catch {
      /* server still checks */
    }
    if (!HNP.isPremium()) {
      location.href = 'subscribe.html?next=' + encodeURIComponent('athlete-desk.html?buy=diet');
      return;
    }
    if (isStaticHost() || !user?.token) {
      const coachId = String(user?.coachId || '');
      const plan = typeof HNP.athletePlanOf === 'function' ? HNP.athletePlanOf(coachId) : null;
      if (!plan || !plan.days || !Object.keys(plan.days).length) {
        showDeskErr('مربی هنوز برنامه غذایی برایت ننوشته');
        return;
      }
      const next = { ...plan, dietBought: true };
      if (typeof HNP.saveAthletePlan === 'function') HNP.saveAthletePlan(coachId, next);
      if (typeof HNP.setDietRequest === 'function') HNP.setDietRequest(coachId, 'paid');
      if (typeof HNP.markSpecializedDiet === 'function') HNP.markSpecializedDiet(coachId);
      if (typeof HNP.syncMyDietRemote === 'function') {
        try { await HNP.syncMyDietRemote(); } catch (err) {
          showDeskErr(err.message || 'خرید در حساب مشترک ذخیره نشد');
          if (status) status.hidden = true;
          return;
        }
      }
      showDeskErr('');
      await paintAthleteDesk();
      return;
    }
    if (status) {
      status.hidden = false;
      status.textContent = 'در حال ثبت خرید…';
    }
    try {
      const res = await fetch('/api/me/assigned-diet-buy', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await readJson(res);
      if (!res.ok) {
        showDeskErr(data?.error || 'خرید ثبت نشد');
        if (status) status.hidden = true;
        return;
      }
      if (data?.user) HNP.applyServerUser({ user: data.user, token: user.token });
      if (typeof HNP.markSpecializedDiet === 'function') HNP.markSpecializedDiet(viewer()?.coachId);
      showDeskErr('');
      await paintAthleteDesk();
    } catch {
      showDeskErr('خرید ثبت نشد');
      if (status) status.hidden = true;
    }
  }

  function showDietOrderStatus(text) {
    const status = document.getElementById('diet-request-status');
    if (!status) {
      showDeskErr(text);
      return;
    }
    status.hidden = !text;
    status.textContent = text || '';
  }

  async function sendDietRequest() {
    const user = viewer();
    const allergies = String(document.getElementById('diet-order-allergies')?.value || '').trim();
    const coachId = String(user?.coachId || '');
    if (!coachId) {
      showDeskErr('اول مربی را انتخاب کن');
      return;
    }
    if (isStaticHost() || !user?.token) {
      const placed = typeof HNP.placeDietOrder === 'function'
        ? HNP.placeDietOrder(coachId, allergies)
        : { ok: false, error: 'سفارش ثبت نشد' };
      if (!placed.ok) {
        showDietOrderStatus(placed.error || 'سفارش ثبت نشد');
        if (placed.code === 'profile') showDeskErr(placed.error);
        return;
      }
      if (placed.already) {
        await paintAthleteDesk();
        showDietOrderStatus(placed.message || 'سفارش باز داری. سفارش تکراری ثبت نمی‌شود.');
        return;
      }
      if (typeof HNP.syncMyDietRemote === 'function') {
        try { await HNP.syncMyDietRemote(); } catch (err) {
          showDeskErr(err.message || 'درخواست در حساب مشترک ذخیره نشد');
          return;
        }
      }
      showDeskErr('');
      await paintAthleteDesk();
      showDietOrderStatus(placed.dietRequest?.id ? `سفارش ثبت شد. شناسه: ${placed.dietRequest.id}` : 'سفارش ثبت شد.');
      return;
    }
    showDietOrderStatus('در حال ثبت درخواست…');
    try {
      const res = await fetch('/api/me/diet-request', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ allergies }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        const extra = data?.code === 'profile' ? ' از صفحه پروفایل کامل کن.' : '';
        showDeskErr((data?.error || 'درخواست ثبت نشد') + extra);
        showDietOrderStatus((data?.error || 'درخواست ثبت نشد') + extra);
        return;
      }
      showDeskErr('');
      await paintAthleteDesk();
      if (data?.already) showDietOrderStatus(data.message || 'سفارش باز داری. سفارش تکراری ثبت نمی‌شود.');
      else showDietOrderStatus(data?.dietRequest?.id ? `سفارش ثبت شد. شناسه: ${data.dietRequest.id}` : 'سفارش ثبت شد.');
    } catch {
      showDeskErr('درخواست ثبت نشد');
      showDietOrderStatus('درخواست ثبت نشد');
    }
  }

  function bindUserCards(coachId, athletePlan) {
    const goalBtn = document.getElementById('btn-save-goal');
    if (goalBtn) goalBtn.addEventListener('click', () => saveDeskGoal());
    const weightBtn = document.getElementById('btn-save-weight');
    if (weightBtn) weightBtn.addEventListener('click', () => saveTodayWeight());
    const requestBtn = document.getElementById('btn-diet-request');
    if (requestBtn) requestBtn.addEventListener('click', () => sendDietRequest());
    const messageBtn = document.getElementById('btn-save-message');
    if (messageBtn) messageBtn.addEventListener('click', () => saveAthleteMessage(coachId));
    const buyDiet = document.getElementById('btn-buy-diet-plan');
    if (buyDiet) buyDiet.addEventListener('click', () => buyAssignedDiet());
    const acceptDiet = document.getElementById('btn-accept-diet-plan');
    if (acceptDiet) acceptDiet.addEventListener('click', () => answerAssignedPlan('diet', true, athletePlan));
    const replaceDiet = document.getElementById('btn-replace-diet-plan');
    if (replaceDiet) replaceDiet.addEventListener('click', () => answerAssignedPlan('diet', true, athletePlan, 'replace'));
    const mergeDiet = document.getElementById('btn-merge-diet-plan');
    if (mergeDiet) mergeDiet.addEventListener('click', () => answerAssignedPlan('diet', true, athletePlan, 'changes'));
    const laterDiet = document.getElementById('btn-later-diet-plan');
    if (laterDiet) laterDiet.addEventListener('click', () => answerAssignedPlan('diet', false, athletePlan, 'later'));
    const gotoRevision = document.getElementById('btn-goto-diet-revision');
    if (gotoRevision) gotoRevision.addEventListener('click', () => {
      document.getElementById('diet-revision')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    const declineDiet = document.getElementById('btn-decline-diet-plan');
    if (declineDiet) declineDiet.addEventListener('click', () => answerAssignedPlan('diet', false, athletePlan));
    const acceptSport = document.getElementById('btn-accept-sport-plan');
    if (acceptSport) acceptSport.addEventListener('click', () => answerAssignedPlan('sport', true, athletePlan));
    const declineSport = document.getElementById('btn-decline-sport-plan');
    if (declineSport) declineSport.addEventListener('click', () => answerAssignedPlan('sport', false, athletePlan));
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

  function faDate(ts) {
    const n = Number(ts);
    if (!n) return 'قبل از ثبت تاریخ';
    return new Date(n).toLocaleDateString('fa-IR');
  }

  function localPurchases(user) {
    const rows = [];
    const ownedDiet = user?.ownedDiet && typeof user.ownedDiet === 'object' ? user.ownedDiet : {};
    const ownedSport = user?.ownedSport && typeof user.ownedSport === 'object' ? user.ownedSport : {};
    const specialized = user?.specializedDiet && typeof user.specializedDiet === 'object' ? user.specializedDiet : {};
    Object.keys(ownedDiet).forEach((id) => {
      if (ownedDiet[id]) rows.push({ kind: 'diet', coachId: id, coachName: '', label: 'رژیم عمومی' });
    });
    Object.keys(ownedSport).forEach((id) => {
      if (ownedSport[id]) rows.push({ kind: 'sport', coachId: id, coachName: '', label: 'برنامه ورزشی' });
    });
    Object.keys(specialized).forEach((id) => {
      if (specialized[id]) rows.push({ kind: 'specialized', coachId: id, coachName: '', label: 'رژیم تخصصی' });
    });
    ownedFiles('diet').forEach((plan) => {
      rows.push({ kind: 'diet-file', coachId: plan.coachId || '', coachName: plan.coachName || '', label: plan.name || 'فایل رژیم' });
    });
    ownedFiles('sport').forEach((plan) => {
      rows.push({ kind: 'sport-file', coachId: plan.coachId || '', coachName: plan.coachName || '', label: plan.name || 'فایل ورزشی' });
    });
    if (user?.subscriptionUntil) {
      rows.push({ kind: 'subscription', coachId: '', coachName: '', label: 'اشتراک ماهانه', until: user.subscriptionUntil });
    }
    const seen = new Set();
    return rows.filter((row) => {
      const key = [row.kind, row.coachId, row.label].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function purchaseHistoryHtml(state) {
    const rows = Array.isArray(state?.purchases) ? state.purchases : localPurchases(state?.user || viewer());
    if (!rows.length) {
      return `<section class="athlete-desk-card">
        <h3>سابقه خرید</h3>
        <p class="my-coach-empty">هنوز خرید ثبت‌شده‌ای نداری.</p>
      </section>`;
    }
    return `<section class="athlete-desk-card">
      <h3>سابقه خرید</h3>
      <ul class="coach-relation-list">
        ${rows.map((row) => {
          const who = row.coachName ? ` · ${esc(row.coachName)}` : '';
          const until = row.until ? ` تا ${esc(faDate(row.until))}` : '';
          return `<li><strong>${esc(row.label || 'خرید')}</strong>${who}${until}</li>`;
        }).join('')}
      </ul>
      <p class="note">قطع اتصال این سابقه و فایل‌های خریده‌شده را پاک نمی‌کند.</p>
    </section>`;
  }

  function retentionHtml() {
    return `<section class="athlete-desk-card">
      <h3>سیاست نگهداری اطلاعات</h3>
      <ul class="coach-relation-list">
        <li>بعد از قطع اتصال، مربی اطلاعات جدید تو را نمی‌بیند و نمی‌تواند برنامه یا پیام تازه بنویسد.</li>
        <li>برنامه پرشده پلنر، فایل‌های خریده‌شده، اشتراک، یادداشت و گفتگوی قبلی پیش تو می‌ماند.</li>
        <li>سابقه سفارش و پرداخت حذف نمی‌شود. رژیم تخصصی تأییدشده و درخواست قبلی هم پاک نمی‌شود.</li>
      </ul>
    </section>`;
  }

  function relationshipHtml(state) {
    const coach = state.coach || (state.coachId ? { id: state.coachId, name: 'مربی انتخاب‌شده' } : null);
    const ended = !state.coachId && state.coachRequest?.status === 'ended';
    const endedCoach = ended ? (state.requestCoach || { id: state.coachRequest.coachId, name: 'مربی قبلی' }) : null;
    const connectedRow = coach
      ? `<article class="coach-relation-item">
          <strong>${esc(coach.name || 'مربی')}</strong>
          <span>وضعیت: متصل</span>
          <span>تاریخ اتصال: ${esc(faDate(state.connectedAt || state.coachRequest?.acceptedAt || state.coachRequest?.at))}</span>
          <a class="btn btn-secondary" href="coach.html?id=${encodeURIComponent(coach.id)}">صفحه مربی</a>
          <button type="button" class="btn btn-secondary coach-disconnect-btn" id="btn-ask-disconnect">قطع اتصال</button>
          <div class="coach-cancel-confirm" id="disconnect-confirm" hidden>
            <p>قطع اتصال را تأیید کن. بعد از قطع، مربی اطلاعات جدید تو را نمی‌بیند و نمی‌تواند برنامه یا پیام تازه بنویسد. برنامه پرشده، فایل‌های خریده‌شده و سابقه خرید پیش تو می‌ماند.</p>
            <button type="button" class="btn btn-primary" id="btn-disconnect-yes">بله، اتصال قطع شود</button>
            <button type="button" class="btn btn-secondary" id="btn-disconnect-no">نه، بماند</button>
          </div>
          <p class="note" id="disconnect-msg" hidden></p>
        </article>`
      : `<p class="my-coach-empty">الان مربی متصلی نداری.</p>`;
    const endedRow = endedCoach
      ? `<article class="coach-relation-item is-ended">
          <strong>${esc(endedCoach.name || 'مربی قبلی')}</strong>
          <span>وضعیت: قطع‌شده</span>
          <span>تاریخ قطع: ${esc(faDate(state.coachRequest?.endedAt))}</span>
          <span>تاریخ اتصال: ${esc(faDate(state.coachRequest?.acceptedAt))}</span>
        </article>`
      : '';
    return `<section class="athlete-desk-card" id="coach-relations">
      <h3>مربیان متصل</h3>
      ${connectedRow}
      ${endedRow}
    </section>`;
  }

  function showDisconnectMsg(text, bad) {
    const el = document.getElementById('disconnect-msg');
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || '';
    el.classList.toggle('is-bad', Boolean(bad));
  }

  function bindDisconnect() {
    const ask = document.getElementById('btn-ask-disconnect');
    const box = document.getElementById('disconnect-confirm');
    const yes = document.getElementById('btn-disconnect-yes');
    const no = document.getElementById('btn-disconnect-no');
    if (ask && box) {
      ask.addEventListener('click', () => {
        box.hidden = false;
        ask.hidden = true;
      });
    }
    if (no && box && ask) {
      no.addEventListener('click', () => {
        box.hidden = true;
        ask.hidden = false;
      });
    }
    if (yes) {
      yes.addEventListener('click', async () => {
        const token = (HNP.currentUser() || {}).token || '';
        showDisconnectMsg('در حال قطع اتصال…');
        const result = window.HNP_COACHES && typeof HNP_COACHES.clearCoach === 'function'
          ? await HNP_COACHES.clearCoach(token)
          : { ok: false, error: 'قطع اتصال انجام نشد' };
        if (!result.ok) {
          showDisconnectMsg(result.error || 'قطع اتصال انجام نشد', true);
          return;
        }
        await paintAthleteDesk();
      });
    }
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
      const req = state.coachRequest || {};
      const pending = req.status === 'pending';
      const rejected = req.status === 'rejected';
      const ended = req.status === 'ended';
      const coachName = state.requestCoach?.name || '';
      const lead = pending
        ? `درخواست اتصال برای ${coachName || 'مربی'} فرستاده شد. منتظر پذیرش مربی بمان.`
        : (rejected
          ? `درخواست اتصال رد شد.${req.reason ? ` دلیل: ${req.reason}` : ''} می‌توانی مربی دیگری انتخاب کنی یا دوباره درخواست بدهی.`
          : (ended
            ? `اتصال با ${coachName || 'مربی قبلی'} قطع شد. مربی دیگر اطلاعات جدید تو را نمی‌بیند. سابقه خرید و فایل‌های قبلی پیش تو می‌ماند.`
            : 'هنوز مربی انتخاب نکردی. صفحه مربی را ببین و اگر خواستی درخواست اتصال بفرست.'));
      box.innerHTML = `
        ${relationshipHtml(state)}
        <section class="athlete-desk-card">
          <div class="my-coach-head">
            <div>
              <p>${esc(lead)}</p>
            </div>
          </div>
          <div class="my-coach-actions">
            <a class="btn btn-secondary" href="coaches.html">دیدن مربی‌ها</a>
            ${pending && req.coachId ? `<a class="btn btn-secondary" href="coach.html?id=${encodeURIComponent(req.coachId)}">صفحه همین مربی</a>` : ''}
          </div>
        </section>
        ${retentionHtml()}
        ${purchaseHistoryHtml(state)}
        ${ended && state.note ? `<section class="athlete-desk-card">${noteHtml(state.note, 'یادداشت قبلی مربی پیش تو می‌ماند.')}</section>` : ''}
        ${userCardsHtml('', null)}
        ${ownedFilesHtml('diet')}
        ${ownedFilesHtml('sport')}`;
      bindDisconnect();
      bindOwnedFiles();
      bindUserCards('', null);
      return;
    }
    const hidePublic = hidePublicDiet(state);
    const bits = await todayBits(state);
    const photo = publicAsset(state.coach?.photo || '');
    const dietHtml = bits.diet.length
      ? `<ul>${bits.diet.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>`
      : bits.dietFallback
        ? linesHtml(bits.dietFallback)
        : `<p class="my-coach-empty">${specializedTaken(state) ? 'برای امروز وعده‌ای در پلنر نیست.' : 'برای امروز وعده‌ای در پلنر نیست. برنامه غذایی بعد از نوشتن مربی، خرید و تأیید پر می‌شود.'}</p>`;
    const sportHtml = bits.sport
      ? linesHtml(bits.sport)
      : '<p class="my-coach-empty">برنامه ورزشی امروز در فایل مربی پیدا نشد.</p>';
    const assignedDiet = state.athletePlan?.dietStatus || '';
    const canAddDiet = false;
    const todayPlanHref = `plan.html?date=${encodeURIComponent(HNP.dateKey(new Date()))}`;
    box.innerHTML = `
      <section class="athlete-desk-card">
        <div class="my-coach-head">
          ${photo ? `<img src="${esc(photo)}" alt="">` : ''}
          <div>
            <p class="my-coach-name">${esc(state.coach?.name || 'مربی انتخاب‌شده')}</p>
            <p>${esc(state.coach?.title || state.coach?.specialty || '')}</p>
          </div>
        </div>
        <p class="my-coach-progress">${esc(weekLine())}</p>
      </section>
      ${relationshipHtml(state)}
      ${retentionHtml()}
      ${purchaseHistoryHtml(state)}
      ${dietCycleHtml(state.coachId, state.dietRequest, state.athletePlan, state.coach)}
      <section class="athlete-desk-card">
        <h3>غذای امروز</h3>
        ${dietHtml}
        <p class="note">بقیه برنامه غذایی، از جمله روزهای بعد و انتخاب‌های هر وعده، در پلنر است.</p>
        <div class="my-coach-actions">
          <a class="btn btn-primary" href="${todayPlanHref}">دیدن بقیه در پلنر</a>
        </div>
        ${canAddDiet ? '<button type="button" class="btn btn-primary" id="btn-add-diet">اضافه کن به پلنر غذاییم</button>' : ''}
        <p class="note" id="desk-plan-status" hidden></p>
      </section>
      <section class="athlete-desk-card">
        <h3>ورزش امروز</h3>
        ${sportHtml}
        ${bits.sportFile ? '<button type="button" class="btn btn-primary" id="btn-add-sport">اضافه کن به پلنر ورزشی</button>' : ''}
      </section>
      ${userCardsHtml(state.coachId, state.athletePlan, state.coach, state.dietRequest)}
      ${ownedFilesHtml('diet', hidePublic)}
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
    bindDisconnect();
    bindOwnedFiles();
    bindUserCards(state.coachId, state.athletePlan);
  }

  async function boot() {
    if (!window.HNP) return;
    await paintAthleteDesk();
    const params = new URLSearchParams(location.search);
    if (params.get('buy') === 'diet' && HNP.isPremium() && document.getElementById('btn-buy-diet-plan')) {
      history.replaceState({}, '', 'athlete-desk.html');
      await buyAssignedDiet();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  document.addEventListener('i18n:change', boot);
})();
