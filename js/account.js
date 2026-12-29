/* Demo account layer — localStorage only, no server, not a real auth system. */

const HNP = (() => {
  const USERS_KEY = 'hnp-users';
  const SESSION_KEY = 'hnp-session';
  const PENDING_KEY = 'hnp-pending-scan';
  const LOG_KEY = 'hnp-meal-log';
  const PLAN_KEY = 'hnp-coach-plan';
  const WEEK_TEMPLATE_KEY = 'hnp-coach-week';
  const ROLE_KEY = 'hnp-role';
  const CAPACITY_KEY = 'hnp-coach-capacity';

  const SLOT_ORDER = ['breakfast', 'snackAm', 'lunch', 'snackPm', 'dinner', 'snackNight'];

  const SLOTS = {
    breakfast: { fa: 'صبحانه', en: 'Breakfast' },
    snackAm: { fa: 'میان‌وعده ۱', en: 'Snack 1' },
    lunch: { fa: 'ناهار', en: 'Lunch' },
    snackPm: { fa: 'میان‌وعده ۲', en: 'Snack 2' },
    dinner: { fa: 'شام', en: 'Dinner' },
    snackNight: { fa: 'قبل خواب', en: 'Before sleep' },
  };

  function scope() {
    const session = readJsonRaw(SESSION_KEY, null);
    return session?.id || session?.email || 'guest';
  }

  function sk(key) {
    return `${key}::${scope()}`;
  }

  function readJsonRaw(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function getUsers() {
    return readJson(USERS_KEY, {});
  }

  function saveUsers(users) {
    writeJson(USERS_KEY, users);
  }

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function normalizePhone(raw) {
    const digits = String(raw || '')
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/\D/g, '');
    let phone = digits;
    if (phone.startsWith('98') && phone.length === 12) phone = `0${phone.slice(2)}`;
    if (phone.startsWith('9') && phone.length === 10) phone = `0${phone}`;
    return /^09\d{9}$/.test(phone) ? phone : '';
  }

  function getSession() {
    return readJsonRaw(SESSION_KEY, null);
  }

  function isAdminEmail(email) {
    const adminEmail = String(window.HNP_ADMIN_EMAIL || '').trim().toLowerCase();
    return Boolean(adminEmail) && normalizeEmail(email) === adminEmail;
  }

  function isStaticHost() {
    const host = String(location.hostname || '');
    return host.endsWith('github.io') || host.endsWith('workers.dev');
  }

  function useRemoteDb() {
    return Boolean(isStaticHost() && window.HNP_DB && HNP_DB.ready());
  }

  function dbToken() {
    return String((getSession() || {}).dbToken || '');
  }

  function currentUser() {
    const session = getSession();
    if (!session?.email) return null;
    const admin = Boolean(session.admin || isAdminEmail(session.email));
    if (session.token) return { ...session, admin, coachRequest: session.coachRequest || null };
    const user = getUsers()[session.email];
    if (!user) {
      return {
        ...session,
        admin,
        name: session.name || (admin ? String(window.HNP_ADMIN_NAME || '').trim() : '') || session.email,
      };
    }
    const { password, salt, hash, ...safeUser } = user;
    const adminName = admin ? String(window.HNP_ADMIN_NAME || '').trim() : '';
    const storedCoachId = Object.prototype.hasOwnProperty.call(user, 'coachId') ? (user.coachId || null) : (session.coachId || null);
    const storedRequest = Object.prototype.hasOwnProperty.call(user, 'coachRequest') ? (user.coachRequest || null) : (session.coachRequest || null);
    return {
      ...safeUser,
      email: session.email,
      id: user.id || session.id,
      name: session.name || user.name || adminName || session.email,
      role: session.role || user.role,
      admin,
      premium: Boolean(session.premium || user.premium || session.subscriptionUntil),
      subscriptionUntil: session.subscriptionUntil || user.subscriptionUntil || null,
      coachId: storedCoachId,
      coachRequest: storedRequest,
      planTaken: Boolean(session.planTaken || user.planTaken),
      ownedDiet: session.ownedDiet || user.ownedDiet || {},
      ownedSport: session.ownedSport || user.ownedSport || {},
      specializedDiet: { ...(user.specializedDiet || {}), ...(session.specializedDiet || {}) },
      dietRequests: { ...(user.dietRequests || {}), ...(session.dietRequests || {}) },
      athletePlans: { ...(user.athletePlans || {}), ...(session.athletePlans || {}) },
      coachDeskId: session.coachDeskId || user.coachDeskId || null,
      profile: session.profile || user.profile || {},
      dbToken: session.dbToken || '',
    };
  }

  function specializedDietMap(user = currentUser()) {
    return user?.specializedDiet && typeof user.specializedDiet === 'object' ? user.specializedDiet : {};
  }

  function tookSpecializedDiet(coachId, user = currentUser()) {
    const id = String(coachId || '').trim();
    return Boolean(id && specializedDietMap(user)[id]);
  }

  function markSpecializedDiet(coachId) {
    const session = getSession();
    const id = String(coachId || '').trim();
    if (!session?.email || !id) return currentUser();
    const specializedDiet = { ...specializedDietMap(), [id]: true };
    writeJson(SESSION_KEY, { ...session, specializedDiet, planTaken: true });
    const users = getUsers();
    const key = normalizeEmail(session.email);
    if (users[key]) {
      users[key] = { ...users[key], specializedDiet: { ...(users[key].specializedDiet || {}), [id]: true }, planTaken: true };
      writeJson(USERS_KEY, users);
    }
    return currentUser();
  }

  function patchCurrentUser(patch) {
    const session = getSession();
    if (!session?.email) return currentUser();
    writeJson(SESSION_KEY, { ...session, ...patch });
    const users = getUsers();
    const key = normalizeEmail(session.email);
    if (users[key]) {
      users[key] = { ...users[key], ...patch };
      saveUsers(users);
    }
    return currentUser();
  }

  const DIET_CYCLE_MS = 7 * 24 * 60 * 60 * 1000;

  function dietNum(value) {
    const digits = String(value || '')
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[^\d.]/g, '');
    return Number(digits);
  }

  function makeDietOrderId() {
    return `DS-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }

  function dietOrderSnapshot(user, allergies) {
    const profile = user?.profile && typeof user.profile === 'object' ? user.profile : {};
    return {
      heightCm: String(profile.heightCm || '').trim(),
      weightKg: String(profile.weightKg || '').trim(),
      goal: String(profile.goal || '').trim(),
      targetWeight: String(profile.targetWeight || '').trim(),
      sport: String(profile.sport || '').trim(),
      activity: String(profile.activity || '').trim(),
      injuries: String(profile.injuries || '').trim(),
      diabetes: profile.diabetes === '1' || profile.diabetes === true,
      highBp: profile.highBp === '1' || profile.highBp === true,
      highChol: profile.highChol === '1' || profile.highChol === true,
      goalNote: String(profile.goalNote || '').trim(),
      allergies: String(allergies || '').trim().slice(0, 400),
      age: String(profile.age || '').trim(),
      gender: String(profile.gender || '').trim(),
    };
  }

  function missingDietOrderFields(user = currentUser()) {
    const profile = user?.profile && typeof user.profile === 'object' ? user.profile : {};
    const missing = [];
    const height = dietNum(profile.heightCm);
    const weight = dietNum(profile.weightKg);
    const target = dietNum(profile.targetWeight);
    if (!(height >= 80 && height <= 250)) missing.push('قد');
    if (!(weight >= 30 && weight <= 250)) missing.push('وزن فعلی');
    if (!String(profile.goal || '').trim()) missing.push('نوع هدف');
    if (!(target >= 30 && target <= 250)) missing.push('وزن هدف');
    return missing;
  }

  function dietOrderHistory(raw) {
    return (Array.isArray(raw) ? raw : [])
      .map((item) => dietRequestRecord(item, true))
      .filter(Boolean)
      .slice(0, 12);
  }

  function archiveDietOrder(prev) {
    if (!prev || !prev.status) return [];
    const history = dietOrderHistory(prev.history);
    const copy = { ...prev };
    delete copy.history;
    history.unshift(copy);
    return history.slice(0, 12);
  }

  function dietRequestRecord(raw, skipHistory) {
    if (!raw || typeof raw !== 'object' || !raw.status) return null;
    const next = {
      id: String(raw.id || '').trim(),
      coachId: String(raw.coachId || '').trim(),
      athleteId: String(raw.athleteId || '').trim(),
      athleteEmail: String(raw.athleteEmail || '').trim(),
      status: String(raw.status),
      at: raw.at || null,
      seenAt: raw.seenAt || null,
      preparingAt: raw.preparingAt || null,
      readyAt: raw.readyAt || null,
      paidAt: raw.paidAt || null,
      declinedAt: raw.declinedAt || null,
      declinedBy: raw.declinedBy || '',
      declineReason: String(raw.declineReason || '').trim(),
      expiredAt: raw.expiredAt || null,
      snapshot: raw.snapshot && typeof raw.snapshot === 'object' ? raw.snapshot : null,
    };
    if (!skipHistory) next.history = dietOrderHistory(raw.history);
    return next;
  }

  function lastPlanDay(plan) {
    const keys = Object.keys(plan?.days && typeof plan.days === 'object' ? plan.days : {}).sort();
    return keys[keys.length - 1] || '';
  }

  function dietCycle(request, plan, todayKey = dateKey(new Date()), now = Date.now()) {
    const req = dietRequestRecord(request);
    const planStatus = String(plan?.dietStatus || '');
    const bought = Boolean(plan?.dietBought) || planStatus === 'accepted';
    const status = String(req?.status || '');
    const openOrder = ['requested', 'seen', 'preparing', 'ready', 'sent', 'paid'].includes(status);
    let key = 'none';
    if (status === 'expired') key = 'expired';
    else if (status === 'declined') key = 'declined';
    else if (status === 'accepted' || (planStatus === 'accepted' && !openOrder)) {
      const last = lastPlanDay(plan);
      key = last && todayKey && last < todayKey ? 'expired' : 'accepted';
    } else if (status === 'paid' || (bought && planStatus === 'pending')) key = 'paid';
    else if (status === 'ready' || status === 'sent' || planStatus === 'pending') key = 'ready';
    else if (status === 'preparing') key = 'preparing';
    else if (status === 'seen') key = 'seen';
    else if (status === 'requested') key = 'requested';
    else if (planStatus === 'declined') key = 'declined';
    const openedAt = Number(req?.at || 0);
    const readyAt = Number(req?.readyAt || plan?.dietAt || plan?.at || 0);
    const paidAt = Number(req?.paidAt || 0);
    if (key === 'ready' && readyAt && now - readyAt > DIET_CYCLE_MS) key = 'expired';
    if (key === 'paid' && paidAt && now - paidAt > DIET_CYCLE_MS) key = 'expired';
    const dueAt = openedAt ? openedAt + DIET_CYCLE_MS : 0;
    const delayed = Boolean(dueAt && now > dueAt && ['requested', 'seen', 'preparing'].includes(key));
    const declinedBy = req?.declinedBy === 'coach' ? 'coach' : (key === 'declined' ? (req?.declinedBy || 'athlete') : '');
    const labels = {
      none: 'هنوز درخواست رژیم تخصصی ندادی.',
      requested: 'درخواست ارسال شد. مربی هنوز آن را ندیده.',
      seen: 'مربی درخواست را دید.',
      preparing: 'مربی در حال آماده‌سازی رژیم است.',
      ready: 'برنامه آماده شده. پرداخت هنوز انجام نشده.',
      paid: 'پرداخت موفق بود. برنامه را تأیید کن تا وارد پلنر شود.',
      accepted: 'برنامه تأیید شد و وارد برنامه غذایی‌ات شد.',
      declined: declinedBy === 'coach' ? 'مربی درخواست را رد کرد.' : 'درخواست یا برنامه رد شده.',
      expired: 'درخواست یا برنامه منقضی شده.',
    };
    const order = ['requested', 'seen', 'preparing', 'ready', 'paid', 'accepted'];
    const currentIndex = order.indexOf(key);
    const steps = [
      { key: 'requested', label: 'درخواست ارسال شد' },
      { key: 'seen', label: 'مربی درخواست را دید' },
      { key: 'preparing', label: 'مربی در حال آماده‌سازی رژیم' },
      { key: 'ready', label: 'برنامه آماده شده' },
      { key: 'paid', label: (key === 'paid' || key === 'accepted') ? 'پرداخت موفق بود' : (key === 'ready' ? 'پرداخت هنوز انجام نشده' : 'پرداخت') },
      { key: 'accepted', label: 'برنامه وارد پلنر شد' },
    ].map((step, index) => ({
      ...step,
      state: key === 'declined' || key === 'expired'
        ? (currentIndex >= 0 && index < currentIndex ? 'done' : 'idle')
        : (key === 'accepted' || currentIndex > index ? 'done' : (currentIndex === index ? 'now' : 'idle')),
    }));
    return {
      key,
      label: labels[key] || labels.none,
      canRequest: key === 'none' || key === 'declined' || key === 'expired',
      declinedBy,
      declineReason: String(req?.declineReason || '').trim(),
      registeredAt: openedAt || 0,
      dueAt,
      delayed,
      steps,
      request: req,
    };
  }

  function ensureDietOrderMeta(user, coachId, request) {
    const current = dietRequestRecord(request);
    if (!user || !coachId || !current) return current;
    let changed = false;
    if (!current.id) {
      current.id = makeDietOrderId();
      changed = true;
    }
    if (!current.coachId) {
      current.coachId = String(coachId);
      changed = true;
    }
    if (!current.athleteId) {
      current.athleteId = String(user.id || user.email || '');
      changed = true;
    }
    if (!current.athleteEmail) {
      current.athleteEmail = String(user.email || '');
      changed = true;
    }
    if (changed && user.email) writeDietRequest(user.email, coachId, current);
    return current;
  }

  function dietRequestOf(coachId, user = currentUser()) {
    const id = String(coachId || '').trim();
    if (!id) return null;
    const stored = dietRequestRecord(user?.dietRequests && typeof user.dietRequests === 'object' ? user.dietRequests[id] : null);
    if (stored) return ensureDietOrderMeta(user, id, stored);
    const plan = user?.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans[id] : null;
    if (plan && ((plan.days && Object.keys(plan.days).length) || plan.dietStatus)) {
      const status = plan.dietStatus === 'accepted' ? 'accepted' : (plan.dietStatus === 'declined' ? 'declined' : 'sent');
      return ensureDietOrderMeta(user, id, dietRequestRecord({
        status,
        at: plan.dietAt || plan.at || null,
        readyAt: plan.dietAt || plan.at || null,
      }));
    }
    return null;
  }

  function writeDietRequest(email, coachId, next) {
    const users = getUsers();
    const key = normalizeEmail(email);
    if (!key || !users[key]) return next;
    users[key] = {
      ...users[key],
      dietRequests: { ...(users[key].dietRequests || {}), [coachId]: next },
    };
    saveUsers(users);
    const session = getSession();
    if (session?.email && normalizeEmail(session.email) === key) {
      writeJson(SESSION_KEY, { ...session, dietRequests: users[key].dietRequests });
    }
    return next;
  }

  function setDietRequest(coachId, status, extra) {
    const id = String(coachId || '').trim();
    if (!id) return null;
    const user = currentUser() || {};
    const prev = dietRequestOf(id, user) || {};
    const nextStatus = String(status || '');
    const next = nextStatus === 'requested'
      ? {
        ...prev,
        id: prev.id || makeDietOrderId(),
        coachId: id,
        athleteId: String(user.id || user.email || ''),
        athleteEmail: String(user.email || ''),
        status: 'requested',
        at: Date.now(),
      }
      : {
        ...prev,
        ...(extra && typeof extra === 'object' ? extra : {}),
        status: nextStatus,
        at: prev.at || Date.now(),
      };
    if (nextStatus === 'seen' && !next.seenAt) next.seenAt = Date.now();
    if (nextStatus === 'preparing' && !next.preparingAt) next.preparingAt = Date.now();
    if ((nextStatus === 'sent' || nextStatus === 'ready') && !next.readyAt) next.readyAt = Date.now();
    if (nextStatus === 'paid' && !next.paidAt) next.paidAt = Date.now();
    if (nextStatus === 'declined' && !next.declinedAt) next.declinedAt = Date.now();
    if (nextStatus === 'expired' && !next.expiredAt) next.expiredAt = Date.now();
    const dietRequests = { ...(user.dietRequests || {}), [id]: next };
    patchCurrentUser({ dietRequests });
    return next;
  }

  function expireDietRequest(coachId, user = currentUser()) {
    const id = String(coachId || '').trim();
    if (!id || !user) return dietCycle(null, null);
    const request = dietRequestOf(id, user);
    const plan = athletePlanOf(id, user);
    const cycle = dietCycle(request, plan);
    if (cycle.key === 'expired' && request && request.status !== 'expired') {
      if (user.email && normalizeEmail(user.email) === normalizeEmail((currentUser() || {}).email || '')) {
        setDietRequest(id, 'expired');
      } else if (user.email) {
        writeDietRequest(user.email, id, { ...(request || {}), status: 'expired', expiredAt: Date.now() });
      }
    }
    return dietCycle(dietRequestOf(id, currentUser() || user), plan);
  }

  function placeDietOrder(coachId, allergies) {
    const id = String(coachId || '').trim();
    const user = currentUser();
    if (!user || !id) return { ok: false, error: 'اول مربی را انتخاب کن' };
    if (!user.coachId || String(user.coachId) !== id) {
      return { ok: false, error: 'سفارش فقط برای مربی متصل ثبت می‌شود' };
    }
    expireDietRequest(id, user);
    const current = dietRequestOf(id, currentUser() || user);
    const cycle = dietCycle(current, athletePlanOf(id, currentUser() || user));
    if (current && !cycle.canRequest) {
      return {
        ok: true,
        already: true,
        dietRequest: current,
        message: 'سفارش باز داری. سفارش تکراری ثبت نمی‌شود.',
      };
    }
    const missing = missingDietOrderFields(currentUser() || user);
    if (missing.length) {
      return {
        ok: false,
        code: 'profile',
        missing,
        error: `برای ثبت سفارش این‌ها را در پروفایل کامل کن: ${missing.join('، ')}`,
      };
    }
    const history = current && (cycle.key === 'declined' || cycle.key === 'expired')
      ? archiveDietOrder(current)
      : dietOrderHistory(current?.history);
    const live = currentUser() || user;
    const next = {
      id: makeDietOrderId(),
      coachId: id,
      athleteId: String(live.id || live.email || ''),
      athleteEmail: String(live.email || ''),
      status: 'requested',
      at: Date.now(),
      snapshot: dietOrderSnapshot(live, allergies),
      history,
    };
    const dietRequests = { ...(live.dietRequests || {}), [id]: next };
    patchCurrentUser({ dietRequests });
    return { ok: true, dietRequest: next };
  }

  function patchAthleteDietRequest(athleteId, coachId, status, extra) {
    const email = findUserEmailByAthleteId(athleteId);
    const id = String(coachId || '').trim();
    if (!email || !id) return null;
    const users = getUsers();
    const user = users[email] || {};
    const prev = dietRequestOf(id, user) || {};
    const nextStatus = String(status || prev.status || '');
    const next = {
      ...prev,
      ...(extra && typeof extra === 'object' ? extra : {}),
      status: nextStatus,
      at: prev.at || Date.now(),
    };
    if (nextStatus === 'seen' && !next.seenAt) next.seenAt = Date.now();
    if (nextStatus === 'preparing' && !next.preparingAt) next.preparingAt = Date.now();
    if ((nextStatus === 'sent' || nextStatus === 'ready') && !next.readyAt) next.readyAt = Date.now();
    if (nextStatus === 'declined' && !next.declinedAt) next.declinedAt = Date.now();
    if (nextStatus === 'expired' && !next.expiredAt) next.expiredAt = Date.now();
    writeDietRequest(email, id, next);
    return next;
  }

  function athletePlanOf(coachId, user = currentUser()) {
    const id = String(coachId || '').trim();
    const plan = id && user?.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans[id] : null;
    return plan && typeof plan === 'object' ? plan : null;
  }

  function saveAthletePlan(coachId, plan) {
    const id = String(coachId || '').trim();
    if (!id || !plan) return null;
    const user = currentUser() || {};
    const athletePlans = { ...(user.athletePlans || {}), [id]: plan };
    patchCurrentUser({ athletePlans });
    return plan;
  }

  function findUserEmailByAthleteId(athleteId) {
    const needle = String(athleteId || '').trim();
    if (!needle) return '';
    const users = getUsers();
    return Object.keys(users).find((email) => users[email]?.id === needle || email === needle) || '';
  }

  function saveAthletePlanFor(athleteId, coachId, plan, dietRequest) {
    const email = findUserEmailByAthleteId(athleteId);
    const id = String(coachId || '').trim();
    if (!email || !id || !plan) return null;
    const users = getUsers();
    const prev = users[email] || {};
    users[email] = {
      ...prev,
      athletePlans: { ...(prev.athletePlans || {}), [id]: plan },
      dietRequests: dietRequest
        ? { ...(prev.dietRequests || {}), [id]: dietRequest }
        : (prev.dietRequests || {}),
    };
    saveUsers(users);
    const session = getSession();
    if (session?.email && normalizeEmail(session.email) === email) {
      writeJson(SESSION_KEY, {
        ...session,
        athletePlans: users[email].athletePlans,
        dietRequests: users[email].dietRequests,
      });
    }
    return users[email];
  }

  let remoteDeskCache = null;

  function coachAthletes(coachId) {
    const ids = (Array.isArray(coachId) ? coachId : [coachId]).map((item) => String(item || '').trim()).filter(Boolean);
    if (!ids.length) return [];
    const users = getUsers();
    return Object.keys(users).map((email) => {
      const user = users[email];
      const id = String(user?.coachId || '');
      if (!user || user.role === 'coach' || !ids.includes(id)) return null;
      if (remoteDeskCache && !remoteDeskCache.athletes.has(email)) return null;
      const plan = athletePlanOf(id, user);
      let request = dietRequestOf(id, user);
      const cycle = dietCycle(request, plan);
      if (cycle.key === 'expired' && request && request.status !== 'expired') {
        request = writeDietRequest(email, id, { ...request, status: 'expired', expiredAt: Date.now() });
      }
      return {
        id: user.id || email,
        email,
        name: user.name || email,
        coachId: id,
        planTaken: Boolean(user.planTaken),
        subscribed: Boolean(user.premium || user.subscriptionUntil),
        athletePlan: plan,
        dietRequest: request,
        flags: {
          dietRequested: ['requested', 'seen', 'preparing'].includes(cycle.key),
          dietCycle: cycle.key,
          dietDelayed: Boolean(cycle.delayed),
          loggedToday: (() => {
            const today = dateKey(new Date());
            const todayLog = user.bundle?.log?.[today] || user.meals?.[today] || {};
            return SLOT_ORDER.some((slot) => Array.isArray(todayLog[slot]) && todayLog[slot].length);
          })(),
          weightGap: (() => {
            const weights = Array.isArray(user.weightLog) ? user.weightLog : [];
            const latest = weights[0];
            const target = Number(user.profile?.targetWeight);
            return Boolean(latest && target > 0 && Math.abs(Number(latest.kg) - target) >= 1);
          })(),
          unanswered: false,
        },
        thread: [],
        days: [],
        weights: Array.isArray(user.weightLog) ? user.weightLog : [],
      };
    }).filter(Boolean);
  }

  function setMyCoach(coachId) {
    const session = getSession();
    if (!session?.email) return null;
    const id = String(coachId || '').trim() || null;
    const users = getUsers();
    const key = normalizeEmail(session.email);
    const prevId = String(session.coachId || users[key]?.coachId || '').trim();
    const changed = String(session.coachId || '') !== String(id || '');
    const ownedSport = { ...(session.ownedSport || {}) };
    const ownedDiet = { ...(session.ownedDiet || {}) };
    if (id) ownedSport[id] = true;
    const prevReq = (session.coachRequest && typeof session.coachRequest === 'object' ? session.coachRequest : null)
      || (users[key]?.coachRequest && typeof users[key].coachRequest === 'object' ? users[key].coachRequest : null);
    let nextRequest = session.coachRequest || null;
    if (!id) {
      if (prevReq && (prevReq.status === 'pending' || prevReq.status === 'rejected')) nextRequest = null;
      else if (prevId) {
        nextRequest = {
          coachId: prevId,
          status: 'ended',
          at: prevReq?.at || prevReq?.acceptedAt || null,
          acceptedAt: prevReq?.acceptedAt || null,
          endedAt: Date.now(),
          reason: '',
        };
      } else nextRequest = null;
    }
    const next = { ...session, coachId: id, ownedSport, ownedDiet, coachRequest: nextRequest };
    if (!id && changed) next.planTaken = Boolean(session.planTaken);
    writeJson(SESSION_KEY, next);
    if (users[key]) {
      const patch = {
        ...users[key],
        coachId: id,
        ownedSport: { ...(users[key].ownedSport || {}), ...ownedSport },
        ownedDiet: { ...(users[key].ownedDiet || {}), ...ownedDiet },
        coachRequest: nextRequest,
      };
      users[key] = patch;
      writeJson(USERS_KEY, users);
    }
    if (!id && prevId) {
      const req = dietRequestOf(prevId);
      const plan = typeof athletePlanOf === 'function' ? athletePlanOf(prevId) : null;
      const cycle = dietCycle(req, plan);
      if (['requested', 'seen', 'preparing', 'ready', 'paid'].includes(cycle.key)) {
        setDietRequest(prevId, 'declined', { declinedBy: 'athlete', endedWithCoach: true });
      }
    }
    return currentUser();
  }

  function coachRequestOf(user = currentUser()) {
    const req = user?.coachRequest && typeof user.coachRequest === 'object' ? user.coachRequest : null;
    if (!req || !req.coachId || !req.status) return null;
    return req;
  }

  function requestCoach(coachId) {
    const session = getSession();
    if (!session?.email) return null;
    const id = String(coachId || '').trim();
    if (!id) return currentUser();
    const coachRequest = { coachId: id, status: 'pending', at: Date.now(), reason: '' };
    writeJson(SESSION_KEY, { ...session, coachId: null, coachRequest });
    const users = getUsers();
    const key = normalizeEmail(session.email);
    if (users[key]) {
      users[key] = { ...users[key], coachId: null, coachRequest };
      writeJson(USERS_KEY, users);
    }
    return currentUser();
  }

  function coachIdList(coachId) {
    return (Array.isArray(coachId) ? coachId : [coachId]).map((item) => String(item || '').trim()).filter(Boolean);
  }

  function coachCapacityMap() {
    return readJson(CAPACITY_KEY, {});
  }

  function studentCapacityOf(coachId) {
    const n = Number(coachCapacityMap()[String(coachId || '')]);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(Math.max(Math.round(n), 1), 500);
  }

  function connectedStudentCount(coachId) {
    const ids = coachIdList(coachId);
    if (!ids.length) return 0;
    return Object.keys(getUsers()).filter((email) => {
      const user = getUsers()[email];
      if (!user || user.role === 'coach' || !ids.includes(String(user.coachId || ''))) return false;
      if (remoteDeskCache && !remoteDeskCache.athletes.has(email)) return false;
      return true;
    }).length;
  }

  function coachHasCapacity(coachId) {
    const cap = studentCapacityOf(coachId);
    if (!cap) return true;
    return connectedStudentCount(coachId) < cap;
  }

  function setCoachCapacity(coachId, raw) {
    const id = String(coachId || '').trim();
    if (!id) return { ok: false, error: 'مربی مشخص نیست' };
    const current = connectedStudentCount(id);
    let studentCapacity = 0;
    if (!(raw === '' || raw == null || Number(raw) === 0)) {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 1 || n > 500) {
        return { ok: false, error: 'ظرفیت را عدد بین ۱ تا ۵۰۰ بنویس، یا خالی بگذار تا سقف نداشته باشد' };
      }
      studentCapacity = Math.round(n);
      if (studentCapacity < current) {
        return { ok: false, error: `ظرفیت نمی‌تواند از تعداد شاگرد فعلی (${current}) کمتر باشد` };
      }
    }
    const map = coachCapacityMap();
    map[id] = studentCapacity;
    writeJson(CAPACITY_KEY, map);
    return {
      ok: true,
      studentCapacity,
      connectedCount: current,
      acceptingStudents: coachHasCapacity(id),
    };
  }

  function findStoredAthlete(athleteId) {
    const users = getUsers();
    const wanted = String(athleteId || '').trim();
    const email = Object.keys(users).find((key) => {
      const user = users[key];
      return user && user.role !== 'coach' && (String(user.id || '') === wanted || key === wanted);
    });
    return email ? { email, user: users[email], users } : null;
  }

  function syncAthleteSession(email, patch) {
    const session = getSession();
    if (session?.email && normalizeEmail(session.email) === normalizeEmail(email)) {
      writeJson(SESSION_KEY, { ...session, ...patch });
    }
  }

  function initialRequestProfile(user, email) {
    const profile = user.profile && typeof user.profile === 'object' ? user.profile : {};
    const name = [profile.firstName || user.name, profile.lastName].filter(Boolean).join(' ').trim() || user.name || email;
    return {
      id: user.id || email,
      email,
      name,
      phone: profile.phone || user.phone || '',
      age: profile.age || '',
      gender: profile.gender || '',
      city: profile.city || '',
      sport: profile.sport || '',
      goal: profile.goal || '',
      activity: profile.activity || '',
      heightCm: profile.heightCm || '',
      weightKg: profile.weightKg || '',
      targetWeight: profile.targetWeight || '',
      experienceYears: profile.experienceYears || '',
      injuries: profile.injuries || '',
      diabetes: profile.diabetes === '1' || profile.diabetes === true,
      highBp: profile.highBp === '1' || profile.highBp === true,
      highChol: profile.highChol === '1' || profile.highChol === true,
      goalNote: profile.goalNote || '',
    };
  }

  function coachConnectionRequests(coachId) {
    const ids = coachIdList(coachId);
    if (!ids.length) return [];
    const users = getUsers();
    return Object.keys(users).map((email) => {
      const user = users[email];
      const req = user?.coachRequest && typeof user.coachRequest === 'object' ? user.coachRequest : null;
      if (!user || user.role === 'coach' || user.coachId) return null;
      if (remoteDeskCache && !remoteDeskCache.requests.has(email)) return null;
      if (!req || req.status !== 'pending' || !ids.includes(String(req.coachId || ''))) return null;
      return { ...initialRequestProfile(user, email), requestedAt: req.at || null };
    }).filter(Boolean).sort((a, b) => Number(b.requestedAt || 0) - Number(a.requestedAt || 0));
  }

  function acceptCoachRequest(athleteId, coachId) {
    const found = findStoredAthlete(athleteId);
    if (!found) return { ok: false, error: 'ورزشکار پیدا نشد' };
    const ids = coachIdList(coachId);
    const pending = found.user.coachRequest && typeof found.user.coachRequest === 'object' ? found.user.coachRequest : null;
    if (!pending || pending.status !== 'pending' || !ids.includes(String(pending.coachId || ''))) {
      return { ok: false, error: 'این درخواست مال تو نیست' };
    }
    if (found.user.coachId) return { ok: false, error: 'این ورزشکار الان مربی دیگری دارد' };
    if (!coachHasCapacity(pending.coachId)) {
      return { ok: false, error: 'ظرفیت پذیرش شاگرد پر است. اول ظرفیت را بیشتر کن' };
    }
    const coachRequest = {
      coachId: pending.coachId,
      status: 'accepted',
      at: pending.at || Date.now(),
      acceptedAt: Date.now(),
      reason: '',
    };
    const ownedSport = { ...(found.user.ownedSport || {}), [pending.coachId]: true };
    found.users[found.email] = { ...found.user, coachId: pending.coachId, ownedSport, coachRequest };
    saveUsers(found.users);
    syncAthleteSession(found.email, { coachId: pending.coachId, ownedSport, coachRequest });
    return {
      ok: true,
      connectedCount: connectedStudentCount(pending.coachId),
      studentCapacity: studentCapacityOf(pending.coachId),
    };
  }

  function applyRemoteUser(remote, extra) {
    const user = remote && typeof remote === 'object' ? remote : null;
    if (!user?.email) return currentUser();
    const email = normalizeEmail(user.email);
    const users = getUsers();
    const prev = users[email] || {};
    const asAdmin = Boolean(user.admin || isAdminEmail(email));
    const adminName = asAdmin ? String(window.HNP_ADMIN_NAME || '').trim() : '';
    const nextProfile = user.profile && typeof user.profile === 'object' ? user.profile : (prev.profile || {});
    const profileName = [nextProfile.firstName, nextProfile.lastName].filter(Boolean).join(' ').trim();
    users[email] = {
      ...prev,
      id: user.id || prev.id || `local-${email}`,
      email,
      phone: user.phone || prev.phone || '',
      name: profileName || adminName || user.name || prev.name || email,
      role: user.role || prev.role || 'athlete',
      admin: asAdmin,
      coachId: user.coachId || null,
      coachDeskId: user.coachDeskId || prev.coachDeskId || null,
      coachRequest: user.coachRequest && typeof user.coachRequest === 'object' ? user.coachRequest : null,
      ownedSport: user.ownedSport && typeof user.ownedSport === 'object' ? user.ownedSport : (prev.ownedSport || {}),
      ownedDiet: user.ownedDiet && typeof user.ownedDiet === 'object' ? user.ownedDiet : (prev.ownedDiet || {}),
      profile: nextProfile,
      dietRequests: user.dietRequests && typeof user.dietRequests === 'object' ? user.dietRequests : (prev.dietRequests || {}),
      athletePlans: user.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans : (prev.athletePlans || {}),
      specializedDiet: user.specializedDiet && typeof user.specializedDiet === 'object' ? user.specializedDiet : (prev.specializedDiet || {}),
      premium: Boolean(user.premium || user.subscriptionUntil || prev.premium),
      subscriptionUntil: user.subscriptionUntil || prev.subscriptionUntil || null,
      planTaken: Boolean(user.planTaken || prev.planTaken || Object.keys(user.specializedDiet || prev.specializedDiet || {}).length),
    };
    saveUsers(users);
    const session = getSession() || {};
    if (!session.email || normalizeEmail(session.email) === email) {
      writeJson(SESSION_KEY, {
        ...session,
        id: users[email].id,
        email,
        phone: users[email].phone,
        name: users[email].name,
        role: users[email].role,
        admin: asAdmin,
        premium: users[email].premium,
        subscriptionUntil: users[email].subscriptionUntil,
        coachId: users[email].coachId,
        coachRequest: users[email].coachRequest,
        coachDeskId: users[email].coachDeskId,
        ownedSport: users[email].ownedSport,
        ownedDiet: users[email].ownedDiet,
        profile: users[email].profile,
        dietRequests: users[email].dietRequests,
        athletePlans: users[email].athletePlans,
        specializedDiet: users[email].specializedDiet,
        planTaken: users[email].planTaken,
        dbToken: extra?.dbToken || session.dbToken || '',
      });
    }
    return currentUser();
  }

  function cacheRemoteUsers(rows) {
    const users = getUsers();
    (Array.isArray(rows) ? rows : []).forEach((user) => {
      const email = normalizeEmail(user?.email);
      if (!email) return;
      const prev = users[email] || {};
      users[email] = {
        ...prev,
        id: user.id || prev.id || email,
        email,
        name: user.name || prev.name || email,
        role: user.role || prev.role || 'athlete',
        phone: user.phone || prev.phone || '',
        coachId: user.coachId || null,
        coachRequest: user.coachRequest && typeof user.coachRequest === 'object' ? user.coachRequest : null,
        profile: user.profile && typeof user.profile === 'object' ? user.profile : (prev.profile || {}),
        ownedSport: user.ownedSport && typeof user.ownedSport === 'object' ? user.ownedSport : (prev.ownedSport || {}),
        ownedDiet: user.ownedDiet && typeof user.ownedDiet === 'object' ? user.ownedDiet : (prev.ownedDiet || {}),
        dietRequests: user.dietRequests && typeof user.dietRequests === 'object' ? user.dietRequests : (prev.dietRequests || {}),
        athletePlans: user.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans : (prev.athletePlans || {}),
        specializedDiet: user.specializedDiet && typeof user.specializedDiet === 'object' ? user.specializedDiet : (prev.specializedDiet || {}),
      };
    });
    saveUsers(users);
  }

  async function remoteAuth(email, password, name, phone, role, mode) {
    const localKey = email.includes('@') ? email : (phone ? `${phone}@phone.local` : '');
    if (!localKey) throw new Error('شماره موبایل یا ایمیل را بنویس.');
    let data;
    if (mode === 'signup') {
      data = await HNP_DB.register(localKey, password, name, phone, role);
    } else {
      try {
        data = await HNP_DB.login(localKey, password, phone);
      } catch (err) {
        if (/ساخته نشده/.test(String(err.message || ''))) throw err;
        const local = getUsers()[localKey];
        if (mode !== 'signup' && local && String(local.password || '') === String(password) && /اشتباه/.test(String(err.message || ''))) {
          try {
            data = await HNP_DB.register(localKey, password, local.name || name, local.phone || phone, local.role || role);
          } catch {
            throw err;
          }
        } else {
          throw err;
        }
      }
    }
    const remoteUser = data?.user || data;
    const localBefore = getUsers()[localKey] || {};
    const pendingBefore = localBefore.coachRequest && typeof localBefore.coachRequest === 'object' ? localBefore.coachRequest : null;
    const localPremium = Boolean(localBefore.premium || (localBefore.subscriptionUntil && Number(localBefore.subscriptionUntil) > Date.now()));
    const localUntil = localBefore.subscriptionUntil || null;
    const localDietBefore = localBefore.dietRequests && typeof localBefore.dietRequests === 'object' ? localBefore.dietRequests : {};
    const localPlansBefore = localBefore.athletePlans && typeof localBefore.athletePlans === 'object' ? localBefore.athletePlans : {};
    const localSpecialBefore = localBefore.specializedDiet && typeof localBefore.specializedDiet === 'object' ? localBefore.specializedDiet : {};
    applyRemoteUser(remoteUser, { dbToken: data?.token || '' });
    let coach = null;
    if (window.HNP_SUPA && HNP_SUPA.ready()) {
      if ((data?.created || mode === 'signup') && (remoteUser.role === 'coach' || role === 'coach')) {
        coach = await HNP_SUPA.publishCoach({ email: localKey, name: remoteUser.name || name });
      } else {
        coach = await HNP_SUPA.findCoach(localKey);
      }
    }
    if (coach && data?.token) {
      try { await HNP_DB.setCoachDesk(data.token, coach.id); } catch { /* desk id stays local if rpc fails */ }
      applyRemoteUser({ ...remoteUser, role: 'coach', coachDeskId: coach.id }, { dbToken: data.token });
      setRole('coach');
    }
    if (pendingBefore?.status === 'pending' && pendingBefore.coachId && !remoteUser.coachId && remoteUser.coachRequest?.status !== 'pending' && data?.token) {
      try {
        const pushed = await HNP_DB.requestCoach(data.token, pendingBefore.coachId);
        applyRemoteUser(pushed, { dbToken: data.token });
      } catch { /* keep remote state */ }
    }
    if (data?.token && (localPremium || localUntil) && !(remoteUser.premium || remoteUser.subscriptionUntil) && typeof HNP_DB.syncSubscription === 'function') {
      try {
        const synced = await HNP_DB.syncSubscription(data.token, true, localUntil);
        applyRemoteUser(synced, { dbToken: data.token });
      } catch { /* local premium stays on this device until the next sync */ }
    }
    if (data?.token && remoteUser.role !== 'coach') {
      await pushLocalDietIfRemoteEmpty(data.token, remoteUser, localDietBefore, localPlansBefore, localSpecialBefore);
    }
    return { created: Boolean(data?.created || mode === 'signup'), user: currentUser() };
  }

  function dietMapEmpty(map) {
    return !map || typeof map !== 'object' || !Object.keys(map).length;
  }

  async function pushLocalDietIfRemoteEmpty(token, remoteUser, localDiet, localPlans, localSpecial) {
    if (!token || typeof HNP_DB.saveMyDiet !== 'function') return currentUser();
    const remoteDiet = remoteUser?.dietRequests && typeof remoteUser.dietRequests === 'object' ? remoteUser.dietRequests : {};
    const remotePlans = remoteUser?.athletePlans && typeof remoteUser.athletePlans === 'object' ? remoteUser.athletePlans : {};
    const remoteSpecial = remoteUser?.specializedDiet && typeof remoteUser.specializedDiet === 'object' ? remoteUser.specializedDiet : {};
    if (!dietMapEmpty(remoteDiet) || !dietMapEmpty(remotePlans) || !dietMapEmpty(remoteSpecial)) return currentUser();
    if (dietMapEmpty(localDiet) && dietMapEmpty(localPlans) && dietMapEmpty(localSpecial)) return currentUser();
    try {
      const saved = await HNP_DB.saveMyDiet(token, localDiet || {}, localPlans || {}, localSpecial || {});
      return applyRemoteUser(saved, { dbToken: token });
    } catch {
      return currentUser();
    }
  }

  async function syncMyDietRemote() {
    if (!useRemoteDb()) return currentUser();
    const token = dbToken();
    if (!token) throw new Error('برای همگام‌سازی حساب، یک‌بار خارج شو و دوباره وارد شو');
    const user = currentUser() || {};
    const remote = await HNP_DB.saveMyDiet(token, user.dietRequests || {}, user.athletePlans || {}, user.specializedDiet || {});
    return applyRemoteUser(remote, { dbToken: token });
  }

  async function syncAthleteDietRemote(athleteId, coachIds) {
    if (!useRemoteDb()) return null;
    const token = dbToken();
    if (!token) throw new Error('برای همگام‌سازی حساب، یک‌بار خارج شو و دوباره وارد شو');
    const email = findUserEmailByAthleteId(athleteId);
    const user = email ? (getUsers()[email] || {}) : {};
    const remote = await HNP_DB.coachSaveAthleteDiet(
      token,
      athleteId,
      coachIdList(coachIds),
      user.dietRequests || {},
      user.athletePlans || {}
    );
    cacheRemoteUsers([remote]);
    return remote;
  }

  async function pullRemoteUser() {
    if (!useRemoteDb()) return currentUser();
    const token = dbToken();
    if (!token) return currentUser();
    const local = currentUser() || {};
    const remote = await HNP_DB.me(token);
    applyRemoteUser(remote, { dbToken: token });
    if (remote?.role !== 'coach') {
      await pushLocalDietIfRemoteEmpty(token, remote, local.dietRequests || {}, local.athletePlans || {}, local.specializedDiet || {});
    }
    return currentUser();
  }

  async function pullCoachDesk(coachIds) {
    if (!useRemoteDb()) return null;
    const token = dbToken();
    if (!token) throw new Error('برای همگام‌سازی حساب، یک‌بار خارج شو و دوباره وارد شو');
    const data = await HNP_DB.coachDesk(token, coachIdList(coachIds));
    const athletes = Array.isArray(data?.athletes) ? data.athletes : [];
    const requests = Array.isArray(data?.connectionRequests) ? data.connectionRequests : [];
    cacheRemoteUsers([...athletes, ...requests]);
    remoteDeskCache = {
      athletes: new Set(athletes.map((user) => normalizeEmail(user?.email)).filter(Boolean)),
      requests: new Set(requests.map((user) => normalizeEmail(user?.email)).filter(Boolean)),
    };
    const deskId = coachIdList(coachIds)[0] || '';
    if (deskId) {
      const map = coachCapacityMap();
      map[deskId] = Number(data?.studentCapacity || 0);
      writeJson(CAPACITY_KEY, map);
    }
    return data;
  }

  async function pullCoachCapacity(coachId) {
    if (!useRemoteDb()) return null;
    const data = await HNP_DB.capacity(String(coachId || ''));
    const id = String(coachId || '').trim();
    if (id) {
      const map = coachCapacityMap();
      map[id] = Number(data?.studentCapacity || 0);
      writeJson(CAPACITY_KEY, map);
    }
    return data;
  }

  async function requestCoachRemote(coachId) {
    if (!useRemoteDb()) return requestCoach(coachId);
    const token = dbToken();
    if (!token) throw new Error('برای همگام‌سازی حساب، یک‌بار خارج شو و دوباره وارد شو');
    const remote = await HNP_DB.requestCoach(token, coachId);
    return applyRemoteUser(remote, { dbToken: token });
  }

  async function clearCoachRemote() {
    if (!useRemoteDb()) return setMyCoach(null);
    const token = dbToken();
    if (!token) throw new Error('برای همگام‌سازی حساب، یک‌بار خارج شو و دوباره وارد شو');
    const remote = await HNP_DB.clearCoach(token);
    return applyRemoteUser(remote, { dbToken: token });
  }

  async function acceptCoachRequestRemote(athleteId, coachId) {
    if (!useRemoteDb()) return acceptCoachRequest(athleteId, coachId);
    const token = dbToken();
    if (!token) return { ok: false, error: 'برای همگام‌سازی حساب، یک‌بار خارج شو و دوباره وارد شو' };
    try {
      return await HNP_DB.acceptRequest(token, athleteId, coachIdList(coachId));
    } catch (err) {
      return { ok: false, error: err.message || 'پذیرش انجام نشد' };
    }
  }

  async function rejectCoachRequestRemote(athleteId, coachId, reason) {
    if (!useRemoteDb()) return rejectCoachRequest(athleteId, coachId, reason);
    const token = dbToken();
    if (!token) return { ok: false, error: 'برای همگام‌سازی حساب، یک‌بار خارج شو و دوباره وارد شو' };
    try {
      return await HNP_DB.rejectRequest(token, athleteId, coachIdList(coachId), reason);
    } catch (err) {
      return { ok: false, error: err.message || 'رد درخواست انجام نشد' };
    }
  }

  async function setCoachCapacityRemote(coachId, raw) {
    if (!useRemoteDb()) return setCoachCapacity(coachId, raw);
    const token = dbToken();
    if (!token) return { ok: false, error: 'برای همگام‌سازی حساب، یک‌بار خارج شو و دوباره وارد شو' };
    let studentCapacity = 0;
    if (!(raw === '' || raw == null || Number(raw) === 0)) studentCapacity = Number(raw);
    try {
      const saved = await HNP_DB.setCapacity(token, coachId, studentCapacity);
      const map = coachCapacityMap();
      map[String(coachId || '')] = Number(saved?.studentCapacity || 0);
      writeJson(CAPACITY_KEY, map);
      return saved;
    } catch (err) {
      return { ok: false, error: err.message || 'ظرفیت ذخیره نشد' };
    }
  }

  function rejectCoachRequest(athleteId, coachId, reason) {
    const found = findStoredAthlete(athleteId);
    if (!found) return { ok: false, error: 'ورزشکار پیدا نشد' };
    const ids = coachIdList(coachId);
    const pending = found.user.coachRequest && typeof found.user.coachRequest === 'object' ? found.user.coachRequest : null;
    if (!pending || pending.status !== 'pending' || !ids.includes(String(pending.coachId || ''))) {
      return { ok: false, error: 'این درخواست مال تو نیست' };
    }
    const text = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (text.length < 3) return { ok: false, error: 'دلیل رد درخواست را بنویس' };
    const coachRequest = {
      coachId: pending.coachId,
      status: 'rejected',
      at: pending.at || Date.now(),
      rejectedAt: Date.now(),
      reason: text,
    };
    found.users[found.email] = { ...found.user, coachId: null, coachRequest };
    saveUsers(found.users);
    syncAthleteSession(found.email, { coachId: null, coachRequest });
    return { ok: true };
  }

  function isLoggedIn() {
    return Boolean(currentUser());
  }

  function isPremium() {
    const user = currentUser();
    if (user?.subscriptionUntil && Number(user.subscriptionUntil) > Date.now()) return true;
    return Boolean(user?.premium);
  }

  function applyServerUser(payload) {
    const user = payload.user;
    writeJson(SESSION_KEY, {
      id: user.id,
      email: user.email,
      phone: user.phone || '',
      name: user.name,
      role: user.role,
      admin: Boolean(user.admin),
      token: payload.token,
      coachId: user.coachId,
      coachRequest: user.coachRequest && typeof user.coachRequest === 'object' ? user.coachRequest : null,
      planTaken: Boolean(user.planTaken),
      ownedDiet: user.ownedDiet && typeof user.ownedDiet === 'object' ? user.ownedDiet : {},
      ownedSport: user.ownedSport && typeof user.ownedSport === 'object' ? user.ownedSport : {},
      specializedDiet: user.specializedDiet && typeof user.specializedDiet === 'object' ? user.specializedDiet : {},
      dietRequests: user.dietRequests && typeof user.dietRequests === 'object' ? user.dietRequests : {},
      athletePlans: user.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans : {},
      coachDeskId: user.coachDeskId || null,
      subscriptionUntil: user.subscriptionUntil,
      premium: user.subscribed,
      profile: user.profile || {},
    });
  }

  function displayName(user = currentUser()) {
    if (!user) return 'مهمان';
    const profile = user.profile || {};
    const fromProfile = [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim();
    if (fromProfile) return fromProfile;
    if (user.admin) {
      const adminName = String(window.HNP_ADMIN_NAME || user.name || '').trim();
      if (adminName) return adminName;
    }
    return String(user.name || '').trim() || 'ورزشکار';
  }

  function getProfile() {
    const user = currentUser();
    if (!user) return {};
    const profile = { ...(user.profile || {}) };
    if (!profile.firstName && user.name) {
      const [first, ...rest] = String(user.name).split(/\s+/);
      profile.firstName = first || '';
      if (!profile.lastName) profile.lastName = rest.join(' ');
    }
    return profile;
  }

  async function saveProfile(input) {
    const session = getSession();
    if (!session) throw new Error('اول وارد شو');
    const profile = {
      firstName: String(input.firstName || '').trim(),
      lastName: String(input.lastName || '').trim(),
      birthDate: String(input.birthDate || '').trim(),
      age: (() => {
        const iso = String(input.birthDate || '').trim();
        if (!iso) return String(input.age || '').trim();
        const born = new Date(`${iso}T00:00:00`);
        if (Number.isNaN(born.getTime())) return '';
        const now = new Date();
        let years = now.getFullYear() - born.getFullYear();
        const month = now.getMonth() - born.getMonth();
        if (month < 0 || (month === 0 && now.getDate() < born.getDate())) years -= 1;
        return years >= 0 && years < 120 ? String(years) : '';
      })(),
      gender: String(input.gender || '').trim(),
      marital: String(input.marital || '').trim(),
      city: String(input.city || '').trim(),
      phone: String(input.phone || '').trim(),
      sport: String(input.sport || '').trim(),
      goal: String(input.goal || '').trim(),
      activity: String(input.activity || '').trim(),
      heightCm: String(input.heightCm || '').trim(),
      weightKg: String(input.weightKg || '').trim(),
      experienceYears: String(input.experienceYears || '').trim(),
      injuries: String(input.injuries || '').trim(),
      diabetes: input.diabetes === '1' || input.diabetes === true ? '1' : '',
      highBp: input.highBp === '1' || input.highBp === true ? '1' : '',
      highChol: input.highChol === '1' || input.highChol === true ? '1' : '',
      targetWeight: String(input.targetWeight || '').trim(),
      goalNote: String(input.goalNote || '').trim(),
      startWeight: String(input.startWeight || '').trim(),
      startDate: String(input.startDate || '').trim(),
      progressNote: String(input.progressNote || '').trim(),
      music: Array.isArray(input.music)
        ? input.music.map((item) => (
          typeof item === 'string'
            ? { id: '', name: item.trim() }
            : { id: String(item.id || ''), name: String(item.name || '').trim() }
        )).filter((item) => item.name).slice(0, 20)
        : [],
    };
    const full = [profile.firstName, profile.lastName].filter(Boolean).join(' ');
    if (useRemoteDb()) {
      const token = dbToken();
      if (!token) throw new Error('برای همگام‌سازی حساب، یک‌بار خارج شو و دوباره وارد شو');
      const remote = await HNP_DB.saveProfile(token, profile);
      applyRemoteUser(remote, { dbToken: token });
    } else if (session.token) {
      const res = await fetch('/api/me/profile', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(profile),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'ذخیره نشد');
      applyServerUser({ token: session.token, user: data.user });
    } else if (session.email) {
      const { users, user } = ensureLocalUser(session.email);
      user.profile = profile;
      if (full) user.name = full;
      users[session.email] = user;
      saveUsers(users);
      writeJson(SESSION_KEY, { ...session, name: full || session.name, profile });
    }
    if (profile.heightCm && profile.weightKg) {
      try { saveBmi(profile.heightCm, profile.weightKg); } catch { /* later */ }
    }
    return currentUser();
  }

  async function pullBundle() {
    const session = getSession();
    if (!session?.token) return;
    try {
      const res = await fetch('/api/me/bundle', { headers: { Authorization: `Bearer ${session.token}` } });
      if (!res.ok) return;
      const data = await res.json();
      const bundle = data.bundle || {};
      if (bundle.log) writeJson(sk(LOG_KEY), bundle.log);
      if (bundle.plan) writeJson(sk(PLAN_KEY), bundle.plan);
      if (bundle.week) writeJson(sk(WEEK_TEMPLATE_KEY), bundle.week);
    } catch {
      /* offline */
    }
  }

  let syncTimer = 0;
  function pushBundle() {
    const session = getSession();
    if (!session?.token) return;
    fetch('/api/me/bundle', {
      method: 'PUT',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
      body: JSON.stringify({
        bundle: {
          log: readJson(sk(LOG_KEY), {}),
          plan: readJson(sk(PLAN_KEY), {}),
          week: readJson(sk(WEEK_TEMPLATE_KEY), null),
        },
      }),
    }).catch(() => {});
  }

  function scheduleSync() {
    const session = getSession();
    if (!session?.token) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = 0;
      pushBundle();
    }, 200);
  }

  window.addEventListener('pagehide', () => {
    if (!syncTimer) return;
    clearTimeout(syncTimer);
    syncTimer = 0;
    pushBundle();
  });

  async function registerOrLogin(email, password, name, options) {
    const phone = normalizePhone(options?.phone);
    const key = normalizeEmail(email);
    const mode = options?.mode === 'signup' || options?.mode === 'login' ? options.mode : '';
    if (!phone && (!key || !key.includes('@'))) {
      throw new Error('شماره موبایل یا ایمیل را بنویس.');
    }
    if (!password || String(password).length < 4) {
      throw new Error(typeof I18N !== 'undefined' ? I18N.t('auth.badPass') : 'Password too short.');
    }

    const role = options?.role === 'coach' ? 'coach' : 'athlete';
    const payload = { email: key, password, name, phone, role };
    setRole(role);
    if (useRemoteDb()) {
      return remoteAuth(key, password, name, phone, role, mode);
    }
    try {
      let res;
      if (mode === 'signup') {
        res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } else {
        res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: key, password, phone }),
        });
        if (!mode && res.status === 401) {
          res = await fetch('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (res.status === 409) {
            throw new Error(typeof I18N !== 'undefined' ? I18N.t('auth.wrong') : 'Wrong password.');
          }
        }
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'login failed');
      applyServerUser(data);
      await pullBundle();
      return { created: mode === 'signup', user: currentUser() };
    } catch (err) {
      if (/ایمیل|رمز|موبایل|شماره/.test(String(err.message || ''))) throw err;
      if (useRemoteDb()) {
        return remoteAuth(key, password, name, phone, role, mode);
      }
      const localKey = key.includes('@') ? key : (phone ? `${phone}@phone.local` : '');
      if (!localKey) throw err;
      const users = getUsers();
      const existing = users[localKey];
      const created = !existing;
      if (!existing) {
        users[localKey] = {
          id: `local-${localKey}`,
          name: String(name || '').trim() || localKey.split('@')[0],
          password: String(password),
          phone,
          role,
          premium: false,
          bmi: null,
          meals: {},
          lastScan: null,
        };
      } else if (existing.password !== String(password)) {
        throw new Error(typeof I18N !== 'undefined' ? I18N.t('auth.wrong') : 'Wrong password.');
      }
      const record = users[localKey];
      let coach = null;
      if (window.HNP_SUPA && HNP_SUPA.ready()) {
        if (created && role === 'coach') {
          coach = await HNP_SUPA.publishCoach({ email: localKey, name: record.name });
        } else {
          coach = await HNP_SUPA.findCoach(localKey);
        }
      }
      if (coach) {
        record.role = 'coach';
        record.coachDeskId = coach.id;
        setRole('coach');
      }
      const asAdmin = isAdminEmail(localKey);
      const adminName = String(window.HNP_ADMIN_NAME || '').trim();
      const adminSubUntil = Date.UTC(2026, 10, 27, 8, 30, 0);
      if (asAdmin) {
        record.admin = true;
        record.role = record.role === 'coach' ? 'coach' : (record.role || 'athlete');
        if (adminName) record.name = adminName;
        if (!record.subscriptionUntil) {
          record.subscriptionUntil = adminSubUntil;
          record.premium = true;
        } else if (!record.premium) {
          record.premium = true;
        }
      }
      saveUsers(users);
      writeJson(SESSION_KEY, {
        id: record.id,
        email: localKey,
        phone: record.phone || phone || '',
        name: asAdmin
          ? (adminName || String(record.name || '').trim() || localKey)
          : record.name,
        role: coach ? 'coach' : (record.role || role),
        admin: asAdmin,
        premium: Boolean(record.premium || record.subscriptionUntil),
        subscriptionUntil: record.subscriptionUntil || null,
        coachDeskId: coach ? coach.id : (record.coachDeskId || null),
      });
      return { created, user: currentUser() };
    }
  }

  async function sendPhoneOtp(phone, mode) {
    const normalized = normalizePhone(phone);
    if (!normalized) throw new Error('شماره موبایل را بنویس.');
    const res = await fetch('/api/auth/otp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: normalized, mode: mode === 'signup' ? 'signup' : 'login' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'کد ارسال نشد');
    return data;
  }

  async function verifyPhoneOtp(phone, code, name, mode, role) {
    const normalized = normalizePhone(phone);
    if (!normalized) throw new Error('شماره موبایل را بنویس.');
    const asCoach = role === 'coach';
    if (mode === 'signup') setRole(asCoach ? 'coach' : 'athlete');
    const res = await fetch('/api/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: normalized,
        code,
        name,
        role: asCoach ? 'coach' : 'athlete',
        mode: mode === 'signup' ? 'signup' : 'login',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'کد اشتباه است');
    applyServerUser(data);
    await pullBundle();
    return { user: currentUser() };
  }

  async function logout() {
    const session = getSession();
    if (session?.token) {
      try {
        await fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${session.token}` } });
      } catch {
        /* ignore */
      }
    }
    const dbTok = session?.dbToken;
    if (dbTok && useRemoteDb()) {
      try { await HNP_DB.logout(dbTok); } catch { /* local logout still happens */ }
    }
    localStorage.removeItem(SESSION_KEY);
  }

  async function upgradePremium() {
    const session = getSession();
    if (!session?.email) throw new Error(typeof I18N !== 'undefined' ? I18N.t('auth.needLogin') : 'Please log in first.');
    if (session.token) {
      const res = await fetch('/api/subscribe', { method: 'POST', headers: { Authorization: `Bearer ${session.token}` } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'subscribe failed');
      applyServerUser({ token: session.token, user: data.user });
      return;
    }
    const users = getUsers();
    users[session.email].premium = true;
    saveUsers(users);
    if (useRemoteDb() && dbToken() && typeof HNP_DB.syncSubscription === 'function') {
      const synced = await HNP_DB.syncSubscription(dbToken(), true, users[session.email].subscriptionUntil || null);
      applyRemoteUser(synced, { dbToken: dbToken() });
    }
  }

  function ensureLocalUser(email) {
    const users = getUsers();
    const key = normalizeEmail(email);
    if (!key) return { users, user: null };
    if (!users[key]) {
      const session = getSession();
      users[key] = {
        id: session?.id || `local-${key}`,
        password: '',
        premium: Boolean(session?.premium),
        bmi: null,
        meals: {},
        lastScan: null,
      };
    }
    if (!users[key].meals || typeof users[key].meals !== 'object') users[key].meals = {};
    return { users, user: users[key] };
  }

  function saveBmi(heightCm, weightKg) {
    const h = Number(heightCm);
    const w = Number(weightKg);
    if (!h || !w) return;
    const pack = { heightCm: h, weightKg: w };
    try { localStorage.setItem('hnp-bmi-profile', JSON.stringify(pack)); } catch { /* ignore */ }
    writeJson(sk('hnp-bmi-profile'), pack);
    const session = getSession();
    if (!session?.email) return;
    const { users, user } = ensureLocalUser(session.email);
    if (!user) return;
    user.bmi = pack;
    saveUsers(users);
  }

  function saveLastScan(scan) {
    writeJson(sk(PENDING_KEY), {
      scan,
      savedAt: Date.now(),
    });
    const session = getSession();
    if (!session?.email) return;
    const { users, user } = ensureLocalUser(session.email);
    if (!user) return;
    user.lastScan = scan;
    saveUsers(users);
  }

  function getLastScan() {
    const user = currentUser();
    if (user?.lastScan) return user.lastScan;
    return readJson(sk(PENDING_KEY), null)?.scan || null;
  }

  function getPendingScan() {
    return readJson(sk(PENDING_KEY), null);
  }

  function clearPendingSlot() {
    const pending = readJson(sk(PENDING_KEY), null);
    if (!pending) return;
    delete pending.slot;
    writeJson(sk(PENDING_KEY), pending);
  }

  function setPendingSlot(slot) {
    const pending = readJson(sk(PENDING_KEY), null) || {};
    pending.slot = slot;
    pending.savedAt = Date.now();
    writeJson(sk(PENDING_KEY), pending);
  }

  function dateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function guessSlot(date = new Date()) {
    const hour = date.getHours();
    if (hour < 10) return 'breakfast';
    if (hour < 12) return 'snackAm';
    if (hour < 15) return 'lunch';
    if (hour < 18) return 'snackPm';
    if (hour < 21) return 'dinner';
    return 'snackNight';
  }

  const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

  function faDigits(value) {
    return String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
  }

  function pickFoodName(nameObj, lang) {
    if (!nameObj || typeof nameObj === 'string') return String(nameObj || '').trim();
    return String(nameObj[lang] || nameObj.fa || nameObj.en || nameObj.ar || '').trim();
  }

  function describeScanPlate(scan, lang) {
    const ui = lang || (typeof I18N !== 'undefined' && I18N.getLang ? I18N.getLang() : 'fa');
    const rows = Array.isArray(scan?.components) ? scan.components : [];
    const parts = rows
      .map((item) => {
        const label = pickFoodName(item.name, ui);
        const grams = Math.round(Number(item.grams) || 0);
        if (!label) return '';
        if (grams <= 0) return label;
        if (ui === 'en') return `${grams} g ${label}`;
        const n = faDigits(grams);
        const unit = ui === 'ar' ? 'غرام' : 'گرم';
        return `${n} ${unit} ${label}`;
      })
      .filter(Boolean);
    if (parts.length) return parts.join(' + ');
    return pickFoodName(scan?.foodName, ui);
  }

  function mealFromScan(scan, slot, date) {
    return {
      id: `meal-${Date.now()}`,
      source: 'scan',
      offPlan: true,
      slot,
      date,
      nameFa: describeScanPlate(scan, 'fa') || scan.foodName?.fa || 'غذا',
      nameEn: describeScanPlate(scan, 'en') || scan.foodName?.en || 'Food',
      nameAr: describeScanPlate(scan, 'ar') || scan.foodName?.ar || '',
      calories: Number(scan.calories) || 0,
      protein: Number(scan.protein) || 0,
      fat: Number(scan.fat) || 0,
      carbs: Number(scan.carbs) || 0,
      sugar: Number(scan.sugar) || 0,
      salt: Number(scan.salt) || 0,
      fiber: Number(scan.fiber) || 0,
      saturatedFat: Number(scan.saturatedFat) || 0,
      components: scan.components || [],
      scan,
    };
  }

  function emptyDay() {
    return Object.fromEntries(SLOT_ORDER.map((slot) => [slot, []]));
  }

  function allMeals(day) {
    return SLOT_ORDER.flatMap((slot) => day[slot] || []);
  }

  function getLog() {
    return readJson(sk(LOG_KEY), {});
  }

  function rememberFood(meal) {
    const name = String(meal?.nameFa || meal?.nameEn || meal?.nameAr || meal?.name || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (name.length < 2) return;
    const user = currentUser();
    if (!user?.token) return;
    fetch('/api/foods', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + user.token },
      body: JSON.stringify({
        name,
        calories: meal.calories,
        protein: meal.protein,
        fat: meal.fat,
        sugar: meal.sugar,
        carbs: meal.carbs,
        fiber: meal.fiber,
        salt: meal.salt,
        saturatedFat: meal.saturatedFat,
        grams: meal.grams,
      }),
    }).catch(() => {});
  }

  function addMeal(meal) {
    const log = getLog();
    const day = meal.date;
    if (!log[day]) log[day] = emptyDay();
    if (!log[day][meal.slot]) log[day][meal.slot] = [];
    log[day][meal.slot].push(meal);
    writeJson(sk(LOG_KEY), log);
    scheduleSync();
    rememberFood(meal);

    const session = getSession();
    if (session?.email) {
      const { users, user } = ensureLocalUser(session.email);
      if (user) {
        if (!user.meals[day]) user.meals[day] = emptyDay();
        if (!user.meals[day][meal.slot]) user.meals[day][meal.slot] = [];
        user.meals[day][meal.slot].push(meal);
        if (meal.scan) user.lastScan = meal.scan;
        saveUsers(users);
      }
    }
    return meal;
  }

  function isConfirmMeal(meal) {
    return meal.source === 'confirm' || meal.confirmed;
  }

  function addManualMeal({ date, slot, nameFa, grams, amount, unit, calories, sugar }) {
    const name = nameFa || 'وعده';
    const unitId = unit || 'g';
    const qty = Number(amount) > 0 ? Number(amount) : Number(grams) > 0 ? Number(grams) : 0;
    const g = amountToGrams(name, unitId, qty || servingGrams(name));
    const nut = nutritionForGrams(name, g);
    if (calories !== '' && calories != null && Number.isFinite(Number(calories))) {
      nut.calories = Number(calories);
    }
    if (sugar !== '' && sugar != null && Number.isFinite(Number(sugar))) {
      nut.sugar = Number(sugar);
    }
    return addMeal({
      id: `meal-${Date.now()}`,
      source: 'manual',
      offPlan: true,
      slot,
      date,
      nameFa: name,
      nameEn: name,
      unit: unitId,
      amount: qty || g,
      ...nut,
      grams: g,
      components: [],
    });
  }

  function removeMeal(date, slot, id) {
    const want = String(id || '');
    const log = getLog();
    if (log[date]?.[slot]) {
      log[date][slot] = log[date][slot].filter((item) => String(item.id) !== want);
      writeJson(sk(LOG_KEY), log);
      scheduleSync();
    }
    const session = getSession();
    if (!session?.email) return;
    const users = getUsers();
    const user = users[session.email];
    if (!user?.meals?.[date]?.[slot]) return;
    user.meals[date][slot] = user.meals[date][slot].filter((item) => String(item.id) !== want);
    saveUsers(users);
  }

  function getDayMeals(date) {
    const raw = getLog()[date] || emptyDay();
    const day = emptyDay();
    SLOT_ORDER.forEach((slot) => {
      const list = raw[slot] || [];
      day[slot] = list.map((meal) => {
        if (Number(meal.calories) > 0 && !isConfirmMeal(meal)) return meal;
        if (isConfirmMeal(meal)) {
          const eatenName = meal.nameFa || meal.nameEn || meal.nameAr || '';
          return { ...meal, slot, ...estimateNutrition(eatenName) };
        }
        const eatenName = meal.nameFa || meal.nameEn || meal.nameAr || '';
        return { ...meal, slot, ...estimateNutrition(eatenName) };
      });
    });
    return day;
  }

  function dayTotals(date) {
    const all = allMeals(getDayMeals(date));
    return all.reduce(
      (sum, meal) => {
        sum.calories += Number(meal.calories) || 0;
        sum.sugar += Number(meal.sugar) || 0;
        sum.protein += Number(meal.protein) || 0;
        sum.fat += Number(meal.fat) || 0;
        sum.count += 1;
        return sum;
      },
      { calories: 0, sugar: 0, protein: 0, fat: 0, count: 0 }
    );
  }

  function addDays(date, n) {
    const copy = new Date(date);
    copy.setDate(copy.getDate() + n);
    return copy;
  }

  function rangeKeys(from, to) {
    const keys = [];
    const cur = new Date(from);
    cur.setHours(12, 0, 0, 0);
    const end = new Date(to);
    end.setHours(23, 59, 59, 0);
    while (cur <= end) {
      keys.push(dateKey(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return keys;
  }

  function periodRange(kind) {
    const end = new Date();
    end.setHours(12, 0, 0, 0);
    const start = new Date(end);
    if (kind === 'day') start.setDate(end.getDate());
    else if (kind === 'week') start.setDate(end.getDate() - 6);
    else if (kind === 'month') start.setDate(end.getDate() - 29);
    else if (kind === 'six') start.setMonth(end.getMonth() - 6);
    else start.setFullYear(end.getFullYear() - 1);
    return { start, end };
  }

  function getCalorieTarget() {
    const n = Number(localStorage.getItem('hnp-calorie-target'));
    return n > 800 && n < 6000 ? n : 2000;
  }

  function setCalorieTarget(value) {
    localStorage.setItem('hnp-calorie-target', String(value));
  }

  function rangeReport(kind) {
    const dailyTarget = getCalorieTarget();
    const { start, end } = periodRange(kind);
    const keys = rangeKeys(start, end);
    const days = keys.map((key) => {
      const totals = dayTotals(key);
      const meals = allMeals(getDayMeals(key));
      return { key, meals, ...totals };
    });
    const totals = days.reduce(
      (sum, day) => {
        sum.calories += day.calories;
        sum.sugar += day.sugar;
        sum.protein += day.protein;
        sum.fat += day.fat;
        sum.count += day.count;
        return sum;
      },
      { calories: 0, sugar: 0, protein: 0, fat: 0, count: 0 }
    );
    const dayCount = keys.length;
    const targetTotal = dailyTarget * dayCount;
    const deficit = targetTotal - totals.calories;
    const kg = deficit / 7700;
    return { kind, start, end, days, totals, dayCount, dailyTarget, targetTotal, deficit, kg };
  }

  function getRole() {
    return localStorage.getItem(ROLE_KEY) === 'coach' ? 'coach' : 'athlete';
  }

  function setRole(role) {
    localStorage.setItem(ROLE_KEY, role === 'coach' ? 'coach' : 'athlete');
  }

  function getCoachPlan() {
    return readJson(sk(PLAN_KEY), {});
  }

  function getCoachSlot(date, slot) {
    return getCoachPlan()[date]?.[slot] || null;
  }

  function getDayPlan(date) {
    return getCoachPlan()[date] || {};
  }

  function asNameList(value) {
    const parts = Array.isArray(value) ? value : String(value || '').split(/[,،]/);
    return parts.map((item) => String(item).trim()).filter(Boolean);
  }

  function setCoachSlot(date, slot, { name, alts }) {
    const plan = getCoachPlan();
    if (!plan[date]) plan[date] = {};
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      delete plan[date][slot];
      if (!Object.keys(plan[date]).length) delete plan[date];
    } else {
      plan[date][slot] = {
        name: cleanName,
        alts: asNameList(alts),
      };
    }
    writeJson(sk(PLAN_KEY), plan);
    scheduleSync();
  }

  function parseDateKey(key) {
    const [y, m, d] = String(key).split('-').map(Number);
    return new Date(y, m - 1, d, 12);
  }

  function numNut(value) {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : 0;
  }

  function estimateNutrition(name) {
    const t = String(name || '');
    if (/بادام|گردو|تخمه/.test(t) && !/نان/.test(t)) return { calories: 220, protein: 7, fat: 19, sugar: 2, carbs: 8, fiber: 4, salt: 0, saturatedFat: 2 };
    if (/جو دوسر|اسکوپ پروتئین/.test(t) && /شیر/.test(t)) return { calories: 280, protein: 22, fat: 6, sugar: 8, carbs: 32, fiber: 4, salt: 0.3, saturatedFat: 2 };
    if (/تخم/.test(t) && /سیب زمینی/.test(t)) return { calories: 360, protein: 22, fat: 12, sugar: 4, carbs: 32, fiber: 3, salt: 0.6, saturatedFat: 4 };
    if (/ماست ایسلندی|کره بادام/.test(t)) return { calories: 420, protein: 28, fat: 16, sugar: 8, carbs: 32, fiber: 3, salt: 0.5, saturatedFat: 4 };
    if (/عدس|لوبیا/.test(t) && /برنج|پلو/.test(t)) return { calories: 520, protein: 28, fat: 12, sugar: 5, carbs: 70, fiber: 10, salt: 1, saturatedFat: 3 };
    if (/عدس|لوبیا/.test(t)) return { calories: 380, protein: 16, fat: 5, sugar: 4, carbs: 62, fiber: 11, salt: 0.8, saturatedFat: 1 };
    if (/مرغ|ماهی|تن ماهی|ران/.test(t)) return { calories: 480, protein: 38, fat: 10, sugar: 3, carbs: 48, fiber: 2, salt: 0.8, saturatedFat: 2 };
    if (/قیمه|کتلت|کوبیده|استیک|دل و جگر|خورش|قرمه/.test(t)) return { calories: 520, protein: 32, fat: 16, sugar: 5, carbs: 52, fiber: 5, salt: 1, saturatedFat: 5 };
    if (/ماکارونی|پاستا/.test(t)) return { calories: 500, protein: 28, fat: 14, sugar: 4, carbs: 62, fiber: 4, salt: 0.9, saturatedFat: 4 };
    if (/برنج|پلو/.test(t)) return { calories: 450, protein: 12, fat: 8, sugar: 4, carbs: 78, fiber: 4, salt: 0.6, saturatedFat: 2 };
    if (/تخم|املت|نیمرو/.test(t)) return { calories: 240, protein: 14, fat: 14, sugar: 3, carbs: 12, fiber: 1, salt: 0.5, saturatedFat: 4 };
    if (/نان|پنیر|گردو|سنگک|تافتون/.test(t)) return { calories: 300, protein: 12, fat: 12, sugar: 3, carbs: 34, fiber: 3, salt: 0.7, saturatedFat: 4 };
    if (/جو دوسر|سوپ/.test(t)) return { calories: 220, protein: 8, fat: 5, sugar: 6, carbs: 34, fiber: 4, salt: 0.7, saturatedFat: 2 };
    if (/موز/.test(t)) return { calories: 105, protein: 1, fat: 0, sugar: 14, carbs: 27, fiber: 3, salt: 0, saturatedFat: 0 };
    if (/پرتقال|نارنگی/.test(t)) return { calories: 70, protein: 1, fat: 0, sugar: 12, carbs: 16, fiber: 3, salt: 0, saturatedFat: 0 };
    if (/هندوانه|طالبی|خربزه/.test(t)) return { calories: 50, protein: 1, fat: 0, sugar: 10, carbs: 12, fiber: 1, salt: 0, saturatedFat: 0 };
    if (/سیب/.test(t)) return { calories: 80, protein: 0, fat: 0, sugar: 16, carbs: 21, fiber: 3, salt: 0, saturatedFat: 0 };
    if (/کیوی/.test(t)) return { calories: 50, protein: 1, fat: 0, sugar: 7, carbs: 12, fiber: 2, salt: 0, saturatedFat: 0 };
    if (/خرما/.test(t)) return { calories: 23, protein: 0, fat: 0, sugar: 5, carbs: 6, fiber: 1, salt: 0, saturatedFat: 0 };
    if (/هلو|گلابی|آلو|انار|زرد آلو|میوه/.test(t)) return { calories: 70, protein: 1, fat: 0, sugar: 13, carbs: 18, fiber: 2, salt: 0, saturatedFat: 0 };
    if (/بادام/.test(t)) return { calories: 80, protein: 3, fat: 7, sugar: 1, carbs: 3, fiber: 1, salt: 0, saturatedFat: 0.5 };
    if (/شیر|ماست|دوغ/.test(t)) return { calories: 100, protein: 6, fat: 3, sugar: 10, carbs: 12, fiber: 0, salt: 0.3, saturatedFat: 2 };
    if (/سالاد|خیار|کاهو|چای/.test(t)) return { calories: 40, protein: 2, fat: 1, sugar: 3, carbs: 6, fiber: 2, salt: 0.2, saturatedFat: 0 };
    return { calories: 220, protein: 8, fat: 7, sugar: 6, carbs: 28, fiber: 3, salt: 0.5, saturatedFat: 2 };
  }

  function servingGrams(name) {
    const t = String(name || '');
    if (/بادام|گردو|تخمه/.test(t) && !/نان/.test(t)) return 30;
    if (/خرما/.test(t)) return 20;
    if (/نان|سنگک|تافتون/.test(t)) return 80;
    if (/موز|پرتقال|نارنگی|سیب|کیوی|هلو|گلابی|آلو|انار|میوه|هندوانه|طالبی/.test(t)) return 120;
    if (/شیر|ماست|دوغ/.test(t)) return 200;
    if (/برنج|پلو|خورش|مرغ|ماهی|عدس|لوبیا|ماکارونی|پاستا|قیمه|کتلت/.test(t)) return 300;
    return 100;
  }

  function scaleNut(nut, factor) {
    const round = (n) => Math.round(Number(n || 0) * factor * 10) / 10;
    return {
      calories: Math.round(Number(nut.calories || 0) * factor),
      protein: round(nut.protein),
      fat: round(nut.fat),
      sugar: round(nut.sugar),
      carbs: round(nut.carbs),
      fiber: round(nut.fiber),
      salt: round(nut.salt),
      saturatedFat: round(nut.saturatedFat),
    };
  }

  function nutritionForGrams(name, grams) {
    const base = servingGrams(name);
    const g = Number(grams) > 0 ? Number(grams) : base;
    return { ...scaleNut(estimateNutrition(name), g / base), grams: Math.round(g) };
  }

  const MEASURE_UNITS = [
    { id: 'g', fa: 'گرم', en: 'grams' },
    { id: 'tbsp', fa: 'قاشق غذاخوری', en: 'tablespoon' },
    { id: 'tsp', fa: 'قاشق مرباخوری', en: 'teaspoon' },
    { id: 'piece', fa: 'عدد', en: 'piece' },
    { id: 'cup', fa: 'لیوان', en: 'cup' },
    { id: 'halfCup', fa: 'نصف لیوان', en: 'half cup' },
    { id: 'scoop', fa: 'اسکوپ', en: 'scoop' },
    { id: 'halfScoop', fa: 'نصف اسکوپ', en: 'half scoop' },
    { id: 'matchbox', fa: 'قوطی کبریت', en: 'matchbox' },
    { id: 'palm', fa: 'کف دست', en: 'palm' },
  ];

  function unitLabel(unitId, lang) {
    const unit = MEASURE_UNITS.find((item) => item.id === unitId) || MEASURE_UNITS[0];
    return lang === 'en' ? unit.en : unit.fa;
  }

  function gramsPerUnit(name, unitId) {
    const t = String(name || '');
    if (unitId === 'g') return 1;
    if (unitId === 'tbsp') {
      if (/مربا|عسل|کره/.test(t)) return 20;
      if (/برنج|پلو|ماکارونی|جو/.test(t)) return 15;
      return 15;
    }
    if (unitId === 'tsp') return /مربا|عسل|کره/.test(t) ? 7 : 5;
    if (unitId === 'cup') return /شیر|دوغ|ماست|عدس|لوبیا|هندوانه/.test(t) ? 200 : 200;
    if (unitId === 'halfCup') return 100;
    if (unitId === 'scoop' || unitId === 'halfScoop') return unitId === 'scoop' ? 30 : 15;
    if (unitId === 'matchbox') return 30;
    if (unitId === 'palm') return 90;
    if (unitId === 'piece') {
      if (/بادام/.test(t)) return 1.2;
      if (/گردو/.test(t)) return 5;
      if (/خرما/.test(t)) return 8;
      if (/تخم/.test(t)) return 50;
      if (/سیب|موز|هلو|گلابی|کیوی|پرتقال|نارنگی/.test(t)) return 120;
      if (/آلو/.test(t)) return 40;
      if (/زرد آلو/.test(t)) return 25;
      if (/ران|کتلت|کوبیده/.test(t)) return 90;
      if (/بادنجان/.test(t)) return 150;
      return 50;
    }
    return 1;
  }

  function amountToGrams(name, unitId, amount) {
    const n = Number(amount);
    const qty = n > 0 ? n : 1;
    return Math.round(qty * gramsPerUnit(name, unitId || 'g') * 10) / 10;
  }

  function nutritionOf(item) {
    const n = {
      calories: numNut(item?.calories),
      protein: numNut(item?.protein),
      fat: numNut(item?.fat),
      sugar: numNut(item?.sugar),
      carbs: numNut(item?.carbs),
      fiber: numNut(item?.fiber),
      salt: numNut(item?.salt),
      saturatedFat: numNut(item?.saturatedFat),
    };
    if (n.calories) return n;
    return estimateNutrition(item?.name);
  }

  function cloneDaySlots(slots) {
    const out = {};
    SLOT_ORDER.forEach((slot) => {
      const item = slots?.[slot];
      if (!item?.name) return;
      out[slot] = {
        name: String(item.name).trim(),
        alts: asNameList(item.alts),
        ...nutritionOf(item),
      };
    });
    return out;
  }

  function weekStart(date) {
    const copy = new Date(date);
    const diff = (copy.getDay() + 1) % 7;
    copy.setDate(copy.getDate() - diff);
    copy.setHours(12, 0, 0, 0);
    return copy;
  }

  function ownedPlans() {
    return readJson(sk('hnp-owned-plans'), []);
  }

  function addOwnedPlan(plan) {
    const kind = plan.kind || 'diet';
    const list = ownedPlans().filter(
      (item) => !(item.coachId === plan.coachId && (item.kind || 'diet') === kind)
    );
    list.unshift({
      coachId: plan.coachId,
      kind,
      name: plan.name,
      coachName: plan.coachName,
      file: plan.file,
      savedAt: Date.now(),
    });
    writeJson(sk('hnp-owned-plans'), list);
    return list;
  }

  function applyParsedPlan(parsed, fromDate) {
    writeJson(sk(PLAN_KEY), {});
    writeJson(sk(LOG_KEY), {});
    localStorage.removeItem(sk(PENDING_KEY));

    const session = getSession();
    if (session?.email) {
      const users = getUsers();
      if (users[session.email]) {
        users[session.email].meals = {};
        users[session.email].lastScan = null;
        saveUsers(users);
      }
    }

    const days = Array.isArray(parsed?.days) ? parsed.days : [];
    const byOffset = new Map();
    days.forEach((day) => {
      const off = Number(day.offset);
      if (Number.isFinite(off)) byOffset.set(((off % 7) + 7) % 7, day.slots);
    });
    const dailySlots = days[0]?.slots || {};
    const template = [];
    for (let i = 0; i < 7; i++) {
      template[i] = cloneDaySlots(byOffset.get(i) || dailySlots);
    }
    writeJson(sk(WEEK_TEMPLATE_KEY), template);

    const ref = parseDateKey(fromDate);
    const plan = {};
    const cursor = new Date(ref.getFullYear(), ref.getMonth(), 1, 12);
    const last = new Date(ref.getFullYear(), ref.getMonth() + 3, 0, 12);
    while (cursor <= last) {
      const clean = template[(cursor.getDay() + 1) % 7];
      if (clean && Object.keys(clean).length) {
        plan[dateKey(cursor)] = JSON.parse(JSON.stringify(clean));
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    writeJson(sk(PLAN_KEY), plan);
    scheduleSync();
    return new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate();
  }

  function getWeekTemplate() {
    const saved = readJson(sk(WEEK_TEMPLATE_KEY), null);
    if (Array.isArray(saved) && saved.length === 7) return saved;
    const plan = getCoachPlan();
    const template = [{}, {}, {}, {}, {}, {}, {}];
    Object.keys(plan).forEach((key) => {
      const off = (parseDateKey(key).getDay() + 1) % 7;
      if (!Object.keys(template[off]).length) template[off] = plan[key];
    });
    return template;
  }

  function specializedPlannerActive(user = currentUser()) {
    if (!user) return false;
    const coachId = String(user.coachId || '');
    if (coachId && tookSpecializedDiet(coachId, user)) return true;
    const plans = user.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans : {};
    return Object.values(plans).some((plan) => plan && (plan.dietBought || plan.dietStatus === 'accepted' || plan.dietStatus === 'pending'));
  }

  function retainedSpecializedPlan(user = currentUser()) {
    if (!user) return null;
    const coachId = String(user.coachId || '');
    if (coachId) return athletePlanOf(coachId, user);
    const req = user.coachRequest && typeof user.coachRequest === 'object' ? user.coachRequest : null;
    if (req?.status === 'ended' && req.coachId) {
      const ended = athletePlanOf(req.coachId, user);
      if (ended) return ended;
    }
    const plans = user.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans : {};
    return Object.keys(plans).map((id) => plans[id]).find((plan) => plan && (plan.dietBought || plan.dietStatus === 'accepted' || plan.dietStatus === 'pending')) || null;
  }

  function restoreRetainedPlanner(user = currentUser()) {
    const assigned = retainedSpecializedPlan(user);
    if (!assigned || String(assigned.dietStatus || '') !== 'accepted') return 0;
    const days = assigned.days && typeof assigned.days === 'object' ? assigned.days : {};
    const keys = Object.keys(days);
    if (!keys.length) return 0;
    const plan = getCoachPlan();
    let changed = 0;
    keys.forEach((key) => {
      if (plan[key] && Object.keys(plan[key]).length) return;
      plan[key] = JSON.parse(JSON.stringify(days[key]));
      changed += 1;
    });
    if (!changed) return 0;
    writeJson(sk(PLAN_KEY), plan);
    scheduleSync();
    return changed;
  }

  function trimSpecializedPlanner() {
    const user = currentUser();
    if (!specializedPlannerActive(user)) return 0;
    restoreRetainedPlanner(user);
    const assigned = retainedSpecializedPlan(user);
    const today = dateKey(new Date());
    const assignedDays = assigned?.days && typeof assigned.days === 'object' ? assigned.days : {};
    const keys = Object.keys(assignedDays).sort();
    const first = keys[0] || '';
    const last = keys[keys.length - 1] || '';
    const accepted = String(assigned?.dietStatus || '') === 'accepted';
    const pendingBought = Boolean(assigned?.dietBought) && String(assigned?.dietStatus || '') === 'pending';
    const expired = Boolean(accepted && last && last < today);
    const plan = getCoachPlan();
    let changed = 0;
    Object.keys(plan).forEach((key) => {
      let drop = false;
      if (!keys.length || expired) drop = key >= today;
      else if (accepted) drop = !assignedDays[key];
      else if (pendingBought) drop = Boolean(last && key > last) || Boolean(first && key >= today && key < first);
      else drop = key >= today;
      if (!drop) return;
      delete plan[key];
      changed += 1;
    });
    if (!changed) return 0;
    writeJson(sk(PLAN_KEY), plan);
    scheduleSync();
    return changed;
  }

  function ensureMonthPlan(date) {
    trimSpecializedPlanner();
    if (specializedPlannerActive()) return 0;
    const template = getWeekTemplate();
    if (template.every((day) => !day || !Object.keys(day).length)) return 0;
    const plan = getCoachPlan();
    const year = date.getFullYear();
    const month = date.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    let filled = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const cursor = new Date(year, month, day, 12);
      const key = dateKey(cursor);
      if (plan[key] && Object.keys(plan[key]).length) continue;
      const slots = template[(cursor.getDay() + 1) % 7];
      if (!slots || !Object.keys(slots).length) continue;
      plan[key] = JSON.parse(JSON.stringify(slots));
      filled += 1;
    }
    writeJson(sk(PLAN_KEY), plan);
    scheduleSync();
    return filled;
  }

  function planOptions(planned) {
    if (!planned?.name) return [];
    const seen = new Set();
    return [planned.name, ...asNameList(planned.alts)].filter((name) => {
      const key = normalizeName(name);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function isPlanOption(planned, name) {
    return planOptions(planned).some((option) => namesMatch(name, option));
  }

  function confirmSlotFollowed(date, slot, chosenName) {
    const planned = getCoachSlot(date, slot);
    if (!planned?.name) return null;
    const chosen = String(chosenName || planned.name).replace(/\s+/g, ' ').trim();
    if (!isPlanOption(planned, chosen)) return null;
    const nut = estimateNutrition(chosen);
    const log = getLog();
    if (!log[date]) log[date] = emptyDay();
    const meal = {
      id: `meal-${Date.now()}`,
      source: 'confirm',
      confirmed: true,
      coachPick: true,
      slot,
      date,
      nameFa: chosen,
      nameEn: chosen,
      ...nut,
      components: [],
    };
    log[date][slot] = [meal];
    writeJson(sk(LOG_KEY), log);
    const session = getSession();
    if (session?.email) {
      const { users, user } = ensureLocalUser(session.email);
      if (user) {
        if (!user.meals[date]) user.meals[date] = emptyDay();
        user.meals[date][slot] = [meal];
        saveUsers(users);
      }
    }
    scheduleSync();
    return meal;
  }

  function normalizeName(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[\s\-_/]/g, '')
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک');
  }

  function namesMatch(a, b) {
    const left = normalizeName(a);
    const right = normalizeName(b);
    if (!left || !right) return false;
    return left === right || left.includes(right) || right.includes(left);
  }

  function eatenNames(meals) {
    return meals.flatMap((meal) => [meal.nameFa, meal.nameEn, meal.nameAr].filter(Boolean));
  }

  function isCoachPickMeal(meal) {
    return isConfirmMeal(meal);
  }

  function isOffPlanLog(meal) {
    return meal.offPlan || meal.source === 'manual' || meal.source === 'scan';
  }

  function slotStatus(date, slot) {
    const planned = getCoachSlot(date, slot);
    const eaten = getDayMeals(date)[slot] || [];
    if (!planned?.name) return { status: 'none', planned: null, eaten };
    if (!eaten.length) return { status: 'missed', planned, eaten };
    if (eaten.some(isOffPlanLog)) {
      return { status: 'substitute', planned, eaten };
    }
    if (eaten.every((meal) => isCoachPickMeal(meal))) {
      return { status: 'followed', planned, eaten };
    }
    const names = eatenNames(eaten);
    if (names.some((name) => isPlanOption(planned, name))) {
      return { status: 'followed', planned, eaten };
    }
    return { status: 'substitute', planned, eaten };
  }

  function rangeCompliance(kind) {
    const { start, end } = periodRange(kind);
    const keys = rangeKeys(start, end);
    const counts = { followed: 0, altOk: 0, substitute: 0, missed: 0, planned: 0 };
    const details = [];
    keys.forEach((date) => {
      SLOT_ORDER.forEach((slot) => {
        const result = slotStatus(date, slot);
        if (result.status === 'none') return;
        counts.planned += 1;
        counts[result.status] += 1;
        details.push({ date, slot, ...result });
      });
    });
    const done = counts.followed + counts.altOk;
    const rate = counts.planned ? Math.round((done / counts.planned) * 100) : 0;
    return { start, end, counts, details, rate };
  }

  function dayPlanCounts(date) {
    let planned = 0;
    let followed = 0;
    SLOT_ORDER.forEach((slot) => {
      const result = slotStatus(date, slot);
      if (result.status === 'none') return;
      planned += 1;
      if (result.status === 'followed' || result.status === 'altOk') followed += 1;
    });
    return { planned, followed };
  }

  function burndownForMonth(monthDate) {
    const year = monthDate.getFullYear();
    const month = monthDate.getMonth();
    const monthStart = new Date(year, month, 1, 12);
    const monthEnd = new Date(year, month + 1, 0, 12);
    const keys = rangeKeys(monthStart, monthEnd);
    const first = keys.findIndex((date) => dayPlanCounts(date).planned > 0);
    if (first < 0) {
      return { start: monthStart, end: monthEnd, total: 0, gap: 0, points: [] };
    }
    const span = keys.slice(first);
    const daily = span.map((date) => ({ date, ...dayPlanCounts(date) }));
    const total = daily.reduce((sum, day) => sum + day.planned, 0);
    const todayKey = dateKey(new Date());
    let done = 0;
    const points = daily.map((day, i) => {
      const past = day.date <= todayKey;
      if (past) done += day.followed;
      const n = daily.length;
      const ideal = total * (1 - (i + 1) / n);
      const remaining = past ? total - done : null;
      const gap = remaining == null ? 0 : remaining - ideal;
      return {
        label: day.date.slice(8),
        date: day.date,
        remaining,
        ideal: Math.round(ideal * 10) / 10,
        gap: Math.round(gap * 10) / 10,
        week: Math.min(4, Math.floor(i / 7) + 1),
      };
    });
    const lastActual = [...points].reverse().find((p) => p.remaining != null);
    return {
      start: span[0],
      end: dateKey(monthEnd),
      total,
      gap: lastActual ? Math.round(lastActual.gap) : 0,
      points,
    };
  }

  function planBurndown(kind) {
    const { start, end } = periodRange(kind);
    if (kind === 'six' || kind === 'year') {
      const points = [];
      const cursor = new Date(start.getFullYear(), start.getMonth(), 1, 12);
      const last = new Date(end.getFullYear(), end.getMonth(), 1, 12);
      while (cursor <= last) {
        const month = burndownForMonth(cursor);
        const lastActual = [...month.points].reverse().find((p) => p.remaining != null);
        points.push({
          label: `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`,
          remaining: lastActual ? lastActual.remaining : month.total,
          ideal: 0,
          gap: month.gap,
        });
        cursor.setMonth(cursor.getMonth() + 1);
      }
      const gap = points.reduce((sum, p) => sum + (Number(p.gap) || 0), 0);
      return { mode: 'months', start, end: dateKey(end), total: 0, gap: Math.round(gap), points };
    }
    const month = burndownForMonth(end);
    return { mode: 'days', ...month };
  }

  function getBmiProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(sk('hnp-bmi-profile')) || 'null');
      const heightCm = Number(saved?.heightCm);
      const weightKg = Number(saved?.weightKg);
      if (!heightCm || !weightKg) return null;
      const bmi = Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10;
      let cat = 'obese';
      if (bmi < 18.5) cat = 'under';
      else if (bmi < 25) cat = 'normal';
      else if (bmi < 30) cat = 'over';
      return { heightCm, weightKg, bmi, cat };
    } catch {
      return null;
    }
  }

  return {
    SLOTS,
    SLOT_ORDER,
    allMeals,
    getCalorieTarget,
    setCalorieTarget,
    rangeReport,
    getRole,
    setRole,
    getCoachSlot,
    getDayPlan,
    getCoachPlan,
    setCoachSlot,
    applyParsedPlan,
    ownedPlans,
    addOwnedPlan,
    ensureMonthPlan,
    trimSpecializedPlanner,
    planOptions,
    confirmSlotFollowed,
    slotStatus,
    rangeCompliance,
    planBurndown,
    currentUser,
    applyServerUser,
    setMyCoach,
    coachRequestOf,
    requestCoach,
    useRemoteDb,
    pullRemoteUser,
    syncMyDietRemote,
    syncAthleteDietRemote,
    pullCoachDesk,
    pullCoachCapacity,
    requestCoachRemote,
    clearCoachRemote,
    acceptCoachRequestRemote,
    rejectCoachRequestRemote,
    setCoachCapacityRemote,
    studentCapacityOf,
    connectedStudentCount,
    coachHasCapacity,
    setCoachCapacity,
    coachConnectionRequests,
    acceptCoachRequest,
    rejectCoachRequest,
    tookSpecializedDiet,
    markSpecializedDiet,
    dietRequestOf,
    setDietRequest,
    placeDietOrder,
    missingDietOrderFields,
    dietCycle,
    expireDietRequest,
    patchAthleteDietRequest,
    athletePlanOf,
    saveAthletePlan,
    saveAthletePlanFor,
    coachAthletes,
    displayName,
    getProfile,
    saveProfile,
    isLoggedIn,
    isPremium,
    registerOrLogin,
    sendPhoneOtp,
    verifyPhoneOtp,
    logout,
    upgradePremium,
    saveBmi,
    getBmiProfile,
    saveLastScan,
    getLastScan,
    getPendingScan,
    setPendingSlot,
    clearPendingSlot,
    dateKey,
    guessSlot,
    describeScanPlate,
    mealFromScan,
    addMeal,
    addManualMeal,
    servingGrams,
    nutritionForGrams,
    MEASURE_UNITS,
    unitLabel,
    amountToGrams,
    removeMeal,
    getDayMeals,
    dayTotals,
    guessSlot: guessSlot,
    mealFromScan: mealFromScan,
    dayTotals: dayTotals,
    getDayMeals: getDayMeals,
    registerOrLogin: registerOrLogin,
    getLastScan: getLastScan,
  };
})();
window.HNP = HNP;
