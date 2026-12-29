(function () {
  const REVIEW_KEY = 'hnp-page-coach-reviews';
  const MARKET_KEY = 'hnp-coach-market';

  function apiBase() {
    return String(window.HNP_API || '').replace(/\/$/, '');
  }

  function isStaticHost() {
    const host = String(location.hostname || '');
    return host.endsWith('github.io') || host.endsWith('workers.dev');
  }

  function publicAsset(src) {
    const value = String(src || '');
    if (!value) return '';
    if (/^https?:/i.test(value)) return value;
    if (isStaticHost() && value.startsWith('/')) return value.slice(1);
    return value;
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

  function localPhoto(id) {
    try {
      const map = JSON.parse(localStorage.getItem('hnp-page-coach-photos') || '{}');
      return map[id] || '';
    } catch {
      return '';
    }
  }

  function normalizeCoach(coach) {
    if (!coach) return null;
    const photo = coach.photo || localPhoto(coach.id) || '';
    return {
      ...coach,
      photo: /^data:/i.test(photo) ? photo : publicAsset(photo),
      planFile: publicAsset(coach.planFile),
      sportPlanFile: publicAsset(coach.sportPlanFile),
      videos: Array.isArray(coach.videos) ? coach.videos : [],
      reviews: Array.isArray(coach.reviews) ? coach.reviews : [],
      athleteCount: Number(coach.athleteCount) || 0,
      owner: Boolean(coach.owner),
      planPublished: Boolean(coach.planPublished || coach.planFile),
      sportPlanPublished: Boolean(coach.sportPlanPublished),
      planTable: coach.planTable || null,
      planPrice: (() => {
        if (Number(coach.planPrice) > 0) return Number(coach.planPrice);
        try {
          const map = JSON.parse(localStorage.getItem('hnp-coach-prices') || '{}');
          if (Number(map[coach.id]) > 0) return Number(map[coach.id]);
        } catch { /* ignore */ }
        return 99000;
      })(),
      sportPlanPrice: Number(coach.sportPlanPrice) > 0 ? Number(coach.sportPlanPrice) : 129000,
      sportPlanName: coach.sportPlanName || '',
      credentials: String(coach.credentials || coach.bio || '').trim(),
      approved: coach.approved == null ? true : Boolean(coach.approved),
      active: coach.active == null ? (coach.approved == null ? true : Boolean(coach.approved)) : Boolean(coach.active),
    };
  }

  function marketMap() {
    try {
      return JSON.parse(localStorage.getItem(MARKET_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function coachMarketOf(id) {
    const row = marketMap()[String(id || '')];
    if (!row || typeof row !== 'object') return null;
    return {
      approved: Boolean(row.approved),
      active: Boolean(row.active) && Boolean(row.approved),
    };
  }

  function applyMarket(coach) {
    if (!coach || !isStaticHost()) return coach;
    const flags = coachMarketOf(coach.id);
    if (!flags) return coach;
    return { ...coach, approved: flags.approved, active: flags.active };
  }

  function applyCapacity(coach) {
    if (!coach || !isStaticHost() || !window.HNP) return coach;
    const connectedCount = typeof HNP.connectedStudentCount === 'function' ? HNP.connectedStudentCount(coach.id) : Number(coach.connectedCount || 0);
    const studentCapacity = typeof HNP.studentCapacityOf === 'function' ? HNP.studentCapacityOf(coach.id) : Number(coach.studentCapacity || 0);
    const acceptingStudents = typeof HNP.coachHasCapacity === 'function' ? HNP.coachHasCapacity(coach.id) : coach.acceptingStudents !== false;
    return { ...coach, connectedCount, studentCapacity, acceptingStudents };
  }

  function setCoachMarket(id, patch) {
    const coachId = String(id || '').trim();
    if (!coachId) return null;
    const map = marketMap();
    const prev = coachMarketOf(coachId) || { approved: false, active: false };
    const approved = Object.prototype.hasOwnProperty.call(patch || {}, 'approved')
      ? Boolean(patch.approved)
      : prev.approved;
    const active = approved && (Object.prototype.hasOwnProperty.call(patch || {}, 'active')
      ? Boolean(patch.active)
      : prev.active || Boolean(patch?.approved));
    map[coachId] = { approved, active: approved ? active : false };
    localStorage.setItem(MARKET_KEY, JSON.stringify(map));
    return map[coachId];
  }

  function localReviewsMap() {
    try {
      return JSON.parse(localStorage.getItem(REVIEW_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function mergeReviews(coach) {
    const extra = localReviewsMap()[coach.id] || [];
    const seen = new Set((coach.reviews || []).map((item) => `${item.name}|${item.text}|${item.at}`));
    const added = extra.filter((item) => !seen.has(`${item.name}|${item.text}|${item.at}`));
    return { ...coach, reviews: [...added, ...(coach.reviews || [])] };
  }

  function saveLocalReview(coachId, entry) {
    const all = localReviewsMap();
    const list = Array.isArray(all[coachId]) ? all[coachId] : [];
    all[coachId] = [entry, ...list].slice(0, 40);
    localStorage.setItem(REVIEW_KEY, JSON.stringify(all));
  }

  async function loadCatalog() {
    if (!isStaticHost()) {
      try {
        const response = await fetch(`${apiBase()}/api/coaches`);
        const data = await readJson(response);
        if (response.ok && data?.coaches) {
          return data.coaches.map(normalizeCoach).filter(Boolean).map(applyMarket).map(applyCapacity);
        }
      } catch {
        /* fall through to static catalog */
      }
    }
    let coaches = [];
    try {
      const response = await fetch('data/coaches.json');
      const data = await readJson(response);
      coaches = (data?.coaches || []).map(normalizeCoach).filter(Boolean).map(applyMarket).map(applyCapacity);
    } catch {
      coaches = [];
    }
    if (isStaticHost() && window.HNP_SUPA) {
      try {
        const extra = await HNP_SUPA.listCoaches();
        const seen = new Set(coaches.map((coach) => coach.id));
        extra.forEach((coach) => {
          const normalized = normalizeCoach({
            ...coach,
            approved: coach.approved == null ? false : coach.approved,
            active: coach.active == null ? false : coach.active,
          });
          if (!normalized || seen.has(normalized.id)) return;
          const sameName = coaches.some((item) => String(item.name || '').trim() === String(normalized.name || '').trim());
          if (sameName) return;
          coaches.push(applyCapacity(applyMarket(normalized)));
        });
      } catch {
        /* keep the static catalog */
      }
    }
    return coaches;
  }

  async function listCoaches() {
    const coaches = await loadCatalog();
    return coaches.map(mergeReviews);
  }

  async function getCoach(id) {
    if (!isStaticHost()) {
      try {
        const headers = {};
        const token = (window.HNP && HNP.currentUser() || {}).token;
        if (token) headers.Authorization = 'Bearer ' + token;
        const response = await fetch(`${apiBase()}/api/coaches/${encodeURIComponent(id)}`, { headers });
        const data = await readJson(response);
        if (response.ok && data?.coach) return applyCapacity(applyMarket(normalizeCoach(data.coach)));
      } catch {
        /* fall through */
      }
    }
    const coaches = await listCoaches();
    return applyCapacity(applyMarket(coaches.find((item) => item.id === id) || null));
  }

  async function postReview(id, payload) {
    if (!isStaticHost()) {
      try {
        const response = await fetch(`${apiBase()}/api/coaches/${encodeURIComponent(id)}/reviews`, {
          method: 'POST',
          headers: payload.headers,
          body: payload.body,
        });
        const data = await readJson(response);
        if (response.ok) return { ok: true, reviews: data?.reviews };
        if (data?.error) return { ok: false, error: data.error };
      } catch {
        /* static fallback */
      }
    }
    saveLocalReview(id, payload.entry);
    return { ok: true };
  }

  async function claimCoach(id, token) {
    if (window.HNP && typeof HNP.tookSpecializedDiet === 'function' && HNP.tookSpecializedDiet(id)) {
      return { ok: false, error: 'رژیم تخصصی گرفتی. دیگر رژیم عمومی این مربی را نمی‌گیری' };
    }
    if (window.HNP && typeof HNP.dietCycle === 'function') {
      const cycle = HNP.dietCycle(HNP.dietRequestOf(id), HNP.athletePlanOf(id));
      if (['requested', 'seen', 'preparing', 'ready', 'paid'].includes(cycle.key)) {
        return { ok: false, error: 'درخواست رژیم تخصصی ثبت شده. رژیم عمومی دیگر داده نمی‌شود' };
      }
    }
    const listed = await getCoach(id);
    if (listed && (listed.approved === false || listed.active === false)) {
      return { ok: false, error: listed.approved === false ? 'این مربی هنوز تأیید نشده و سفارش پولی نمی‌گیرد' : 'این مربی الان فعال نیست و سفارش پولی نمی‌گیرد' };
    }
    if (isStaticHost() || !token) return { ok: true, static: true };
    try {
      const response = await fetch(`${apiBase()}/api/me/coach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ coachId: id }),
      });
      const data = await readJson(response);
      if (response.ok) return { ok: true, already: Boolean(data?.already), user: data?.user || null };
      return { ok: false, error: data?.error || 'خرید ثبت نشد' };
    } catch {
      return { ok: true, static: true };
    }
  }

  async function claimSportPlan(id, token) {
    const listed = await getCoach(id);
    if (listed && (listed.approved === false || listed.active === false)) {
      return { ok: false, error: listed.approved === false ? 'این مربی هنوز تأیید نشده و سفارش پولی نمی‌گیرد' : 'این مربی الان فعال نیست و سفارش پولی نمی‌گیرد' };
    }
    if (isStaticHost() || !token) return { ok: true, static: true };
    try {
      const response = await fetch(`${apiBase()}/api/me/coach/sport`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ coachId: id }),
      });
      const data = await readJson(response);
      if (response.ok) return { ok: true, already: Boolean(data?.already), ...data };
      return { ok: false, error: data?.error || 'خرید ثبت نشد' };
    } catch {
      return { ok: true, static: true };
    }
  }

  async function selectCoach(id, token) {
    const coachId = String(id || '').trim();
    if (!coachId) return { ok: false, error: 'مربی مشخص نیست' };
    if (isStaticHost() || !token) {
      if (window.HNP && typeof HNP.pullRemoteUser === 'function') {
        try { await HNP.pullRemoteUser(); } catch { /* keep local session if pull fails */ }
      }
      if (window.HNP && typeof HNP.pullCoachCapacity === 'function') {
        try { await HNP.pullCoachCapacity(coachId); } catch { /* capacity stays local */ }
      }
      if (window.HNP && typeof HNP.tookSpecializedDiet === 'function' && HNP.tookSpecializedDiet(coachId)) {
        return { ok: false, error: 'رژیم تخصصی گرفتی. دیگر رژیم عمومی این مربی را نمی‌گیری' };
      }
      const viewer = (window.HNP && HNP.currentUser()) || {};
      if (viewer.coachId) return { ok: false, error: 'فقط یک مربی می‌توانی انتخاب کنی' };
      const pending = window.HNP && typeof HNP.coachRequestOf === 'function' ? HNP.coachRequestOf(viewer) : viewer.coachRequest;
      if (pending?.status === 'pending' && String(pending.coachId || '') === coachId) {
        return { ok: true, static: true, pending: true, already: true };
      }
      if (pending?.status === 'pending') {
        return { ok: false, error: 'یک درخواست اتصال باز داری. اول همان را لغو کن' };
      }
      if (window.HNP && typeof HNP.coachHasCapacity === 'function' && !HNP.coachHasCapacity(coachId)) {
        return { ok: false, error: 'ظرفیت پذیرش شاگرد این مربی پر است' };
      }
      try {
        if (window.HNP && typeof HNP.requestCoachRemote === 'function') await HNP.requestCoachRemote(coachId);
        else if (window.HNP && typeof HNP.requestCoach === 'function') HNP.requestCoach(coachId);
      } catch (err) {
        return { ok: false, error: err.message || 'درخواست اتصال ثبت نشد' };
      }
      return { ok: true, static: true, pending: true };
    }
    try {
      const response = await fetch(`${apiBase()}/api/me/coach/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ coachId }),
      });
      const data = await readJson(response);
      if (response.ok) {
        if (data?.user && window.HNP && typeof HNP.applyServerUser === 'function') {
          HNP.applyServerUser({ user: data.user, token });
        } else if (window.HNP && typeof HNP.requestCoach === 'function') {
          HNP.requestCoach(coachId);
        }
        return { ok: true, pending: true, user: data?.user || null };
      }
      return { ok: false, error: data?.error || 'درخواست اتصال ثبت نشد' };
    } catch {
      if (window.HNP && typeof HNP.requestCoach === 'function') HNP.requestCoach(coachId);
      return { ok: true, static: true, pending: true };
    }
  }

  async function clearCoach(token) {
    if (isStaticHost() || !token) {
      try {
        if (window.HNP && typeof HNP.clearCoachRemote === 'function') await HNP.clearCoachRemote();
        else if (window.HNP && typeof HNP.setMyCoach === 'function') HNP.setMyCoach(null);
      } catch (err) {
        return { ok: false, error: err.message || 'قطع اتصال انجام نشد' };
      }
      return { ok: true, static: true };
    }
    try {
      const response = await fetch(`${apiBase()}/api/me/coach/clear`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
      });
      const data = await readJson(response);
      if (response.ok) {
        if (data?.user && window.HNP && typeof HNP.applyServerUser === 'function') {
          HNP.applyServerUser({ user: data.user, token });
        } else if (window.HNP && typeof HNP.setMyCoach === 'function') {
          HNP.setMyCoach(null);
        }
        return { ok: true, user: data?.user || null };
      }
      return { ok: false, error: data?.error || 'لغو نشد' };
    } catch {
      if (window.HNP && typeof HNP.setMyCoach === 'function') HNP.setMyCoach(null);
      return { ok: true, static: true };
    }
  }

  function rememberLocalPhoto(id, photo) {
    if (!id || !photo) return;
    try {
      const map = JSON.parse(localStorage.getItem('hnp-page-coach-photos') || '{}');
      map[id] = photo;
      localStorage.setItem('hnp-page-coach-photos', JSON.stringify(map));
    } catch { /* ignore */ }
  }

  function fileToDataUrl(file, maxSide = 720, quality = 0.72) {
    return new Promise((resolve, reject) => {
      if (!file || typeof file === 'string') {
        resolve('');
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('خواندن عکس نشد'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('عکس خراب است'));
        img.onload = () => {
          const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
          const width = Math.max(1, Math.round((img.width || 1) * scale));
          const height = Math.max(1, Math.round((img.height || 1) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  async function saveOwnCoach(id, form) {
    if (isStaticHost()) {
      const photoFile = form.get('photo');
      let localPhotoUrl = '';
      if (photoFile && typeof photoFile !== 'string' && photoFile.size) {
        try {
          localPhotoUrl = await fileToDataUrl(photoFile);
          rememberLocalPhoto(id, localPhotoUrl);
        } catch (err) {
          return { ok: false, error: err.message || 'عکس ذخیره نشد' };
        }
      }
      if (window.HNP_SUPA && HNP_SUPA.ready() && HNP_SUPA.canEdit(id)) {
        const saved = await HNP_SUPA.saveCoach(id, form);
        if (saved.ok) {
          if (saved.coach?.photo) rememberLocalPhoto(id, saved.coach.photo);
          else if (localPhotoUrl) rememberLocalPhoto(id, localPhotoUrl);
          const coach = saved.coach ? normalizeCoach(saved.coach) : normalizeCoach({ id, photo: localPhotoUrl });
          return { ok: true, coach };
        }
        if (localPhotoUrl) {
          return {
            ok: true,
            coach: normalizeCoach({ ...(await getCoach(id) || { id }), photo: localPhotoUrl, owner: true }),
            warning: saved.error || 'عکس فقط در این مرورگر ذخیره شد',
          };
        }
        return saved;
      }
      if (localPhotoUrl) {
        return {
          ok: true,
          coach: normalizeCoach({ ...(await getCoach(id) || { id }), photo: localPhotoUrl, owner: true }),
          warning: 'عکس در این مرورگر ذخیره شد. برای ذخیرهٔ دائمی روی گیت باید با همین مرورگر مربی ساخته باشی.',
        };
      }
      return { ok: false, error: 'روی گیت برای ویرایش مربی، با همین مرورگر به‌عنوان مربی وارد/ثبت‌نام کن' };
    }
    const token = (window.HNP && HNP.currentUser() || {}).token;
    if (!token) return { ok: false, error: 'برای ذخیره عکس و رژیم با سرور لوکال وارد شو' };
    try {
      const response = await fetch(`${apiBase()}/api/coaches/${encodeURIComponent(id)}/self`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        body: form,
      });
      const data = await readJson(response);
      if (response.ok) return { ok: true, coach: data?.coach ? normalizeCoach(data.coach) : null };
      return { ok: false, error: data?.error || 'ذخیره نشد' };
    } catch {
      return { ok: false, error: 'ذخیره نشد. سرور لوکال را روشن کن.' };
    }
  }

  async function setOwnSportSale(id, publish) {
    const token = (window.HNP && HNP.currentUser() || {}).token;
    if (!token) return { ok: false, error: 'وارد شو' };
    try {
      const response = await fetch(
        `${apiBase()}/api/coaches/${encodeURIComponent(id)}/self/${publish ? 'sport-publish' : 'sport-unpublish'}`,
        { method: 'POST', headers: { Authorization: 'Bearer ' + token } }
      );
      const data = await readJson(response);
      if (response.ok) return { ok: true, coach: data?.coach ? normalizeCoach(data.coach) : null };
      return { ok: false, error: data?.error || 'انجام نشد' };
    } catch {
      return { ok: false, error: 'انجام نشد. سرور لوکال را روشن کن.' };
    }
  }

  async function setOwnPlanSale(id, publish) {
    const token = (window.HNP && HNP.currentUser() || {}).token;
    if (!token) return { ok: false, error: 'وارد شو' };
    try {
      const response = await fetch(
        `${apiBase()}/api/coaches/${encodeURIComponent(id)}/self/${publish ? 'publish' : 'unpublish'}`,
        { method: 'POST', headers: { Authorization: 'Bearer ' + token } }
      );
      const data = await readJson(response);
      if (response.ok) return { ok: true, coach: data?.coach ? normalizeCoach(data.coach) : null };
      return { ok: false, error: data?.error || 'انجام نشد' };
    } catch {
      return { ok: false, error: 'انجام نشد. سرور لوکال را روشن کن.' };
    }
  }

  window.HNP_COACHES = {
    listCoaches,
    getCoach,
    postReview,
    claimCoach,
    claimSportPlan,
    selectCoach,
    clearCoach,
    saveOwnCoach,
    setOwnPlanSale,
    setOwnSportSale,
    setCoachMarket,
    coachMarketOf,
    publicAsset,
  };
})();
