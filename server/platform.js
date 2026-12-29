const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const store = require('./appStore');
const otp = require('./smsOtp');

const DRAFT_DIR = path.join(__dirname, 'data', 'drafts');
const PUBLIC_PLAN_DIR = path.join(__dirname, '..', 'assets', 'plans');
const COACH_PHOTO_DIR = path.join(__dirname, '..', 'assets', 'coaches');

const uploadDraft = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    const name = String(file.originalname || '').toLowerCase();
    const ok = mime.startsWith('image/') || mime.startsWith('text/') || mime === 'application/pdf' || mime === 'application/x-pdf' || name.endsWith('.txt') || name.endsWith('.pdf');
    cb(ok ? null : new Error('فقط فایل متنی، PDF یا عکس'), ok);
  },
});

function token() {
  return crypto.randomBytes(24).toString('hex');
}

function normalizePhone(raw) {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  let digits = String(raw || '').replace(/[۰-۹]/g, (d) => String(persian.indexOf(d))).replace(/\D/g, '');
  if (digits.startsWith('98') && digits.length === 12) digits = `0${digits.slice(2)}`;
  if (digits.startsWith('9') && digits.length === 10) digits = `0${digits}`;
  return /^09\d{9}$/.test(digits) ? digits : '';
}

function findUser(data, phone, email) {
  const users = Object.values(data.users || {});
  if (phone) {
    const byPhone = users.find((user) => String(user.phone || '') === phone);
    if (byPhone) return byPhone;
  }
  if (email && data.users[email]) return data.users[email];
  return null;
}

function authUser(req) {
  const header = String(req.headers.authorization || '');
  const raw = header.startsWith('Bearer ') ? header.slice(7) : req.body?.token || req.query?.token;
  if (!raw) return null;
  const data = store.load();
  const session = data.sessions[raw];
  if (!session) return null;
  const user = data.users[session.email];
  if (!user) return null;
  return { data, token: raw, user };
}

function safeExt(name, mime) {
  const ext = path.extname(String(name || '')).toLowerCase();
  const allowed = ['.txt', '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif'];
  if (allowed.includes(ext)) return ext;
  const kind = String(mime || '').toLowerCase();
  if (kind.startsWith('image/jpeg')) return '.jpg';
  if (kind.startsWith('image/png')) return '.png';
  if (kind.startsWith('image/webp')) return '.webp';
  if (kind.startsWith('image/gif')) return '.gif';
  if (kind === 'application/pdf' || kind === 'application/x-pdf') return '.pdf';
  if (kind.startsWith('text/')) return '.txt';
  return '';
}

function draftPath(file) {
  const base = path.basename(String(file || ''));
  if (!base || base !== String(file || '')) return null;
  const full = path.join(DRAFT_DIR, base);
  if (!full.startsWith(DRAFT_DIR + path.sep)) return null;
  return full;
}

function isPlanLive(coach) {
  return Boolean(coach?.planFile) && coach.planPublished !== false;
}

function isSportPlanLive(coach) {
  return Boolean(coach?.sportPlanFile) && coach.sportPlanPublished !== false;
}

function coachApproved(coach) {
  return coach?.approved === true;
}

function coachActive(coach) {
  return coachApproved(coach) && coach?.active !== false;
}

function coachCanTakePaidOrder(coach) {
  return coachActive(coach);
}

function paidOrderBlock(coach) {
  if (!coachApproved(coach)) return 'این مربی هنوز تأیید نشده و سفارش پولی نمی‌گیرد';
  if (!coachActive(coach)) return 'این مربی الان فعال نیست و سفارش پولی نمی‌گیرد';
  return '';
}

const SLOT_ORDER = ['breakfast', 'snackAm', 'lunch', 'snackPm', 'dinner', 'snackNight'];
const SLOT_FA = {
  breakfast: 'صبحانه',
  snackAm: 'میان‌وعده ۱',
  lunch: 'ناهار',
  snackPm: 'میان‌وعده ۲',
  dinner: 'شام',
  snackNight: 'قبل خواب',
};
const PLAN_EXPORT_LABEL = {
  breakfast: 'صبحانه',
  snackAm: 'میان وعده ۱',
  lunch: 'ناهار',
  snackPm: 'میان وعده ۲',
  dinner: 'شام',
  snackNight: 'در طول روز 2 واحد میوه',
};

function normalizePlanTable(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const slotsIn = source.slots && typeof source.slots === 'object' ? source.slots : {};
  // migrate old day-grid drafts into choice lists (one option per filled cell)
  if (!Object.keys(slotsIn).length && Array.isArray(source.days)) {
    SLOT_ORDER.forEach((slot) => {
      const choices = [];
      source.days.forEach((day) => {
        const value = String(day?.slots?.[slot] || '').replace(/\s+/g, ' ').trim();
        if (value && !choices.includes(value)) choices.push(value.slice(0, 240));
      });
      slotsIn[slot] = choices;
    });
  }
  return {
    kind: 'choices',
    slots: Object.fromEntries(SLOT_ORDER.map((slot) => {
      const list = Array.isArray(slotsIn[slot]) ? slotsIn[slot] : [];
      const cleaned = list
        .map((item) => String(item || '').replace(/\s+/g, ' ').trim().slice(0, 240))
        .filter(Boolean)
        .slice(0, 12);
      return [slot, cleaned.length ? cleaned : ['']];
    })),
  };
}

function planTableToText(coach, table) {
  const planName = String(coach?.planName || `رژیم ${coach?.name || 'مربی'}`).trim();
  const lines = [`${planName}`, ''];
  const slots = table?.slots || {};
  SLOT_ORDER.forEach((slot) => {
    const choices = (Array.isArray(slots[slot]) ? slots[slot] : [])
      .map((item) => String(item || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    if (!choices.length) return;
    lines.push(`${PLAN_EXPORT_LABEL[slot]}:`);
    choices.forEach((choice, index) => {
      if (index > 0) lines.push('یا');
      lines.push(choice);
    });
    lines.push('');
  });
  return lines.join('\n').trim() + '\n';
}

function writeCoachPlanText(coach, text) {
  fs.mkdirSync(PUBLIC_PLAN_DIR, { recursive: true });
  const publicName = `${coach.id}.txt`;
  fs.writeFileSync(path.join(PUBLIC_PLAN_DIR, publicName), text, 'utf8');
  coach.planFile = `/assets/plans/${publicName}`;
  return coach.planFile;
}

function normalizePlanPrice(value) {
  const digits = String(value ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\D/g, '');
  const num = Number(digits);
  if (!Number.isFinite(num) || num < 0) return 99000;
  return Math.min(Math.round(num), 999999999);
}

function publicCoach(coach, data) {
  const live = isPlanLive(coach);
  const sportLive = isSportPlanLive(coach);
  return {
    id: coach.id,
    name: coach.name,
    title: coach.title || '',
    photo: coach.photo || '',
    rating: coach.rating || null,
    specialty: coach.specialty || '',
    style: coach.style || '',
    audience: coach.audience || '',
    bio: coach.bio || '',
    credentials: coach.credentials || coach.bio || '',
    approved: coachApproved(coach),
    active: coachActive(coach),
    videos: coach.videos || [],
    planName: live && coachCanTakePaidOrder(coach) ? (coach.planName || '') : '',
    planFile: live && coachCanTakePaidOrder(coach) ? coach.planFile : '',
    planPrice: normalizePlanPrice(coach.planPrice ?? 99000),
    sportPlanName: sportLive && coachCanTakePaidOrder(coach) ? (coach.sportPlanName || '') : '',
    sportPlanFile: sportLive && coachCanTakePaidOrder(coach) ? coach.sportPlanFile : '',
    sportPlanPrice: normalizePlanPrice(coach.sportPlanPrice ?? 129000),
    athleteCount: store.athleteCount(data, coach.id),
    connectedCount: store.connectedStudentCount(data, coach.id),
    studentCapacity: store.studentCapacityOf(coach),
    acceptingStudents: store.coachHasCapacity(coach, data),
    reviews: publicReviews(coach),
  };
}

function ownerCoach(coach, data) {
  return {
    ...publicCoach(coach, data),
    owner: true,
    planName: coach.planName || '',
    planFile: coach.planFile || '',
    planPublished: isPlanLive(coach),
    credentials: coach.credentials || coach.bio || '',
    approved: coachApproved(coach),
    active: Boolean(coach.active),
    planTable: coach.planTable || null,
    planPrice: normalizePlanPrice(coach.planPrice ?? 99000),
    sportPlanName: coach.sportPlanName || '',
    sportPlanFile: coach.sportPlanFile || '',
    sportPlanPublished: isSportPlanLive(coach),
    sportPlanPrice: normalizePlanPrice(coach.sportPlanPrice ?? 129000),
    studentCapacity: store.studentCapacityOf(coach),
    connectedCount: store.connectedStudentCount(data, coach.id),
    acceptingStudents: store.coachHasCapacity(coach, data),
  };
}

function publicReviews(coach) {
  const list = Array.isArray(coach?.reviews) ? coach.reviews : [];
  return list.map((item) => ({
    name: String(item.name || 'ورزشکار').slice(0, 80),
    stars: Math.min(5, Math.max(1, Number(item.stars) || 1)),
    text: String(item.text || '').slice(0, 500),
    at: item.at || null,
  })).filter((item) => item.text).reverse();
}

function draftPreview(file) {
  const full = draftPath(file);
  if (!full || !full.endsWith('.txt') || !fs.existsSync(full)) return '';
  return fs.readFileSync(full, 'utf8').slice(0, 20000);
}

function adminCoach(coach) {
  const draft = coach.draft && coach.draft.file ? coach.draft : null;
  return {
    ...publicCoach(coach, { users: {} }),
    athleteCount: undefined,
    live: isPlanLive(coach),
    approved: coachApproved(coach),
    active: coachActive(coach),
    publishedName: isPlanLive(coach) ? (coach.planName || '') : '',
    draft: draft ? {
      originalName: draft.originalName || '',
      planName: draft.planName || '',
      uploadedAt: draft.uploadedAt || null,
      mime: draft.mime || '',
      preview: draftPreview(draft.file),
    } : null,
  };
}

function coachesForViewer(user, data) {
  if (store.isAdmin(user)) return data.coaches || [];
  const email = String(user.email || '').trim().toLowerCase();
  return (data.coaches || []).filter(
    (coach) => String(coach.accountEmail || '').trim().toLowerCase() === email
  );
}

function parseDateKey(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
}

function dateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function weekDates(date) {
  const start = new Date(date);
  start.setDate(start.getDate() - ((start.getDay() + 1) % 7));
  start.setHours(12, 0, 0, 0);
  const keys = [];
  for (let i = 0; i < 7; i += 1) {
    const day = new Date(start);
    day.setDate(start.getDate() + i);
    keys.push(dateKey(day));
  }
  return keys;
}

function rangeDates(fromDate, toDate) {
  const keys = [];
  const cursor = new Date(fromDate);
  cursor.setHours(12, 0, 0, 0);
  const end = new Date(toDate);
  end.setHours(12, 0, 0, 0);
  while (cursor <= end && keys.length < 42) {
    keys.push(dateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}

function cleanText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 240);
}

function normalizeName(value) {
  return cleanText(value)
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

function planOptions(planned) {
  const alts = Array.isArray(planned?.alts) ? planned.alts : String(planned?.alts || '').split(/[,،]/);
  const seen = new Set();
  return [planned?.name, ...alts].filter((name) => {
    const key = normalizeName(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isPlanOption(planned, name) {
  return planOptions(planned).some((option) => namesMatch(name, option));
}

function reviewSlot(planned, eaten) {
  const meals = Array.isArray(eaten) ? eaten : [];
  const names = meals.map((meal) => cleanText(meal.nameFa || meal.nameEn || meal.nameAr)).filter(Boolean);
  if (!planned?.name) {
    return {
      status: names.length ? 'extra' : 'none',
      planned: '',
      eaten: names,
    };
  }
  let status = 'substitute';
  if (!names.length) status = 'missed';
  else if (meals.some((meal) => meal.offPlan || meal.source === 'manual' || meal.source === 'scan')) status = 'substitute';
  else if (meals.every((meal) => meal.source === 'confirm' || meal.confirmed)) status = 'followed';
  else if (names.some((name) => isPlanOption(planned, name))) status = 'followed';
  return { status, planned: cleanText(planned.name), eaten: names };
}

function latestCoachNote(user, coachId) {
  const list = Array.isArray(user?.coachNotes) ? user.coachNotes : [];
  return list
    .filter((item) => !coachId || item.coachId === coachId)
    .sort((a, b) => Number(b.at || 0) - Number(a.at || 0))[0] || null;
}

function coachThread(user, coachId) {
  const list = Array.isArray(user?.coachThread) ? user.coachThread : [];
  const seeded = list.length
    ? list
    : (Array.isArray(user?.athleteMessages) ? user.athleteMessages : []).map((item) => ({
      coachId: item.coachId,
      from: 'athlete',
      text: item.text,
      at: item.at,
    }));
  return seeded
    .filter((item) => item && item.text && (!coachId || item.coachId === coachId))
    .sort((a, b) => Number(a.at || 0) - Number(b.at || 0))
    .slice(-20);
}

function pushThread(user, entry) {
  const prev = Array.isArray(user.coachThread) ? user.coachThread : coachThread(user, '');
  user.coachThread = [...prev, entry].slice(-40);
}

function athletePlanOf(user, coachId) {
  const plans = user?.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans : {};
  const plan = plans[coachId];
  return plan && typeof plan === 'object' ? plan : null;
}

function purchaseHistory(user, data) {
  const coaches = Array.isArray(data?.coaches) ? data.coaches : [];
  const nameOf = (id) => (coaches.find((item) => item.id === id) || {}).name || id;
  const rows = [];
  const ownedDiet = user?.ownedDiet && typeof user.ownedDiet === 'object' ? user.ownedDiet : {};
  const ownedSport = user?.ownedSport && typeof user.ownedSport === 'object' ? user.ownedSport : {};
  Object.keys(ownedDiet).forEach((id) => {
    if (ownedDiet[id]) rows.push({ kind: 'diet', coachId: id, coachName: nameOf(id), label: 'رژیم عمومی' });
  });
  Object.keys(ownedSport).forEach((id) => {
    if (ownedSport[id]) rows.push({ kind: 'sport', coachId: id, coachName: nameOf(id), label: 'برنامه ورزشی' });
  });
  const plans = user?.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans : {};
  Object.keys(plans).forEach((id) => {
    const plan = plans[id] || {};
    if (plan.dietBought || plan.dietStatus === 'accepted') {
      rows.push({ kind: 'specialized', coachId: id, coachName: nameOf(id), label: 'رژیم تخصصی' });
    }
  });
  if (user?.subscriptionUntil) {
    rows.push({ kind: 'subscription', coachId: '', coachName: '', label: 'اشتراک ماهانه', until: user.subscriptionUntil });
  }
  return rows;
}

function tookSpecializedDiet(user, coachId) {
  const plan = athletePlanOf(user, coachId) || {};
  return Boolean(plan.dietBought) || plan.dietStatus === 'accepted';
}

function choiceList(raw) {
  const source = Array.isArray(raw)
    ? raw
    : (raw && typeof raw === 'object'
      ? [raw.name, ...(Array.isArray(raw.alts) ? raw.alts : String(raw.alts || '').split(/[,،]/))]
      : [raw]);
  const seen = new Set();
  return source
    .map((item) => String(item || '').replace(/\s+/g, ' ').trim().slice(0, 240))
    .filter((item) => {
      const key = item.toLowerCase();
      if (!item || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

function slotFromChoices(choices) {
  if (!choices.length) return null;
  return { name: choices[0], alts: choices.slice(1) };
}

function menuFromDays(days) {
  const first = Object.keys(days || {}).sort().map((key) => days[key]).find((slots) => slots && typeof slots === 'object' && Object.keys(slots).length);
  if (!first) return {};
  const menu = {};
  SLOT_ORDER.forEach((slot) => {
    const choices = choiceList(first[slot]);
    if (choices.length) menu[slot] = choices;
  });
  return menu;
}

function monthDatesFrom(startKey) {
  const start = parseDateKey(startKey) || new Date();
  start.setHours(12, 0, 0, 0);
  const dates = [];
  for (let i = 0; i < 30; i += 1) {
    const next = new Date(start);
    next.setDate(start.getDate() + i);
    dates.push(dateKey(next));
  }
  return dates;
}

function assignedPlanView(plan) {
  if (!plan || typeof plan !== 'object') return null;
  const days = plan.days && typeof plan.days === 'object' ? plan.days : {};
  const sportDays = plan.sportDays && typeof plan.sportDays === 'object' ? plan.sportDays : {};
  const storedMenu = plan.dietMenu && typeof plan.dietMenu === 'object' ? plan.dietMenu : {};
  const dietMenu = SLOT_ORDER.some((slot) => choiceList(storedMenu[slot]).length) ? storedMenu : menuFromDays(days);
  return {
    days,
    sportDays,
    dietMenu,
    dietNotes: String(plan.dietNotes || ''),
    coachName: plan.coachName || '',
    at: plan.at || null,
    dietStatus: plan.dietStatus || (Object.keys(days).length ? 'pending' : ''),
    sportStatus: plan.sportStatus || (Object.keys(sportDays).length ? 'pending' : ''),
    dietBought: Boolean(plan.dietBought) || plan.dietStatus === 'accepted',
    dietAt: plan.dietAt || plan.at || null,
    sportAt: plan.sportAt || null,
  };
}

function normalizeSportDay(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const title = String(source.title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const list = Array.isArray(source.exercises)
    ? source.exercises
    : String(source.exercises || source.moves || '').split('\n');
  const exercises = list
    .map((item) => String(item?.name || item || '').replace(/\s+/g, ' ').trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 20)
    .map((name) => ({ name, done: false }));
  return { title: title || 'تمرین مربی', exercises };
}

function ensureAthletePlan(athlete, coach) {
  if (!athlete.athletePlans || typeof athlete.athletePlans !== 'object') athlete.athletePlans = {};
  const prev = athlete.athletePlans[coach.id] && typeof athlete.athletePlans[coach.id] === 'object'
    ? athlete.athletePlans[coach.id]
    : {};
  athlete.athletePlans[coach.id] = {
    days: prev.days && typeof prev.days === 'object' ? prev.days : {},
    sportDays: prev.sportDays && typeof prev.sportDays === 'object' ? prev.sportDays : {},
    dietMenu: prev.dietMenu && typeof prev.dietMenu === 'object' ? prev.dietMenu : menuFromDays(prev.days),
    dietNotes: String(prev.dietNotes || ''),
    coachName: coach.name || prev.coachName || '',
    at: prev.at || null,
    dietStatus: prev.dietStatus || '',
    sportStatus: prev.sportStatus || '',
    dietBought: Boolean(prev.dietBought) || prev.dietStatus === 'accepted',
    dietAt: prev.dietAt || null,
    sportAt: prev.sportAt || null,
  };
  return athlete.athletePlans[coach.id];
}

function sportToday(user, dayKey) {
  const sport = user?.sportPlan && typeof user.sportPlan === 'object' ? user.sportPlan : {};
  const day = sport.dates && sport.dates[dayKey];
  const exercises = Array.isArray(day?.exercises) ? day.exercises : [];
  const done = exercises.filter((item) => item && item.done).length;
  return {
    title: day?.title || '',
    total: exercises.length,
    done,
  };
}

function sportRange(user, dates) {
  return (dates || []).reduce((sum, dayKey) => {
    const day = sportToday(user, dayKey);
    sum.total += day.total;
    sum.done += day.done;
    if (day.total) sum.days += 1;
    return sum;
  }, { total: 0, done: 0, days: 0 });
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

function missingDietOrderFields(user) {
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

function dietCycleKey(request, plan, todayKey = dateKey(new Date()), now = Date.now()) {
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
  return key;
}

function dietOrderTiming(request, plan, now = Date.now()) {
  const req = dietRequestRecord(request);
  const key = dietCycleKey(request, plan, dateKey(new Date()), now);
  const openedAt = Number(req?.at || 0);
  const dueAt = openedAt ? openedAt + DIET_CYCLE_MS : 0;
  return {
    registeredAt: openedAt || 0,
    dueAt,
    delayed: Boolean(dueAt && now > dueAt && ['requested', 'seen', 'preparing'].includes(key)),
    declineReason: String(req?.declineReason || '').trim(),
  };
}

function dietRequestView(user, coachId) {
  if (!coachId) return null;
  const stored = dietRequestRecord(user?.dietRequests && typeof user.dietRequests === 'object' ? user.dietRequests[coachId] : null);
  if (stored) return ensureDietOrderMeta(user, coachId, stored);
  const plan = athletePlanOf(user, coachId);
  if (plan && ((plan.days && Object.keys(plan.days).length) || plan.dietStatus)) {
    const status = plan.dietStatus === 'accepted' ? 'accepted' : (plan.dietStatus === 'declined' ? 'declined' : 'sent');
    return ensureDietOrderMeta(user, coachId, dietRequestRecord({
      status,
      at: plan.dietAt || plan.at || null,
      readyAt: plan.dietAt || plan.at || null,
    }));
  }
  return null;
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
  if (changed) {
    if (!user.dietRequests || typeof user.dietRequests !== 'object') user.dietRequests = {};
    user.dietRequests[coachId] = current;
  }
  return current;
}

function placeDietOrder(user, coachId, allergies) {
  const id = String(coachId || '').trim();
  if (!user || !id) return { ok: false, error: 'اول مربی را انتخاب کن' };
  if (!user.coachId || String(user.coachId) !== id) {
    return { ok: false, error: 'سفارش فقط برای مربی متصل ثبت می‌شود' };
  }
  expireDietRequest(user, id);
  const current = dietRequestView(user, id);
  const cycleKey = dietCycleKey(current, athletePlanOf(user, id));
  if (current && cycleKey !== 'declined' && cycleKey !== 'expired' && cycleKey !== 'none') {
    return {
      ok: true,
      already: true,
      dietRequest: current,
      message: 'سفارش باز داری. سفارش تکراری ثبت نمی‌شود.',
    };
  }
  const missing = missingDietOrderFields(user);
  if (missing.length) {
    return {
      ok: false,
      code: 'profile',
      missing,
      error: `برای ثبت سفارش این‌ها را در پروفایل کامل کن: ${missing.join('، ')}`,
    };
  }
  const history = current && (cycleKey === 'declined' || cycleKey === 'expired')
    ? archiveDietOrder(current)
    : dietOrderHistory(current?.history);
  const next = {
    id: makeDietOrderId(),
    coachId: id,
    athleteId: String(user.id || user.email || ''),
    athleteEmail: String(user.email || ''),
    status: 'requested',
    at: Date.now(),
    snapshot: dietOrderSnapshot(user, allergies),
    history,
  };
  if (!user.dietRequests || typeof user.dietRequests !== 'object') user.dietRequests = {};
  user.dietRequests[id] = next;
  return { ok: true, dietRequest: next };
}

function setDietRequest(user, coachId, status, extra) {
  if (!user.dietRequests || typeof user.dietRequests !== 'object') user.dietRequests = {};
  const prev = dietRequestRecord(user.dietRequests[coachId]) || dietRequestView(user, coachId) || {};
  const nextStatus = String(status || '');
  const next = nextStatus === 'requested'
    ? {
      ...prev,
      id: prev.id || makeDietOrderId(),
      coachId: String(coachId),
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
  user.dietRequests[coachId] = next;
  return next;
}

function expireDietRequest(user, coachId) {
  if (!user || !coachId) return dietRequestView(user, coachId);
  const request = dietRequestView(user, coachId);
  const plan = athletePlanOf(user, coachId);
  const key = dietCycleKey(request, plan);
  if (key === 'expired' && request && request.status !== 'expired') {
    setDietRequest(user, coachId, 'expired');
  }
  return dietRequestView(user, coachId);
}

function athleteFlags(user, review) {
  const today = dateKey(new Date());
  const todayLog = user.bundle?.log?.[today] || {};
  const loggedToday = SLOT_ORDER.some((slot) => Array.isArray(todayLog[slot]) && todayLog[slot].length);
  const latest = review.latestWeight;
  const target = Number(review.targetWeight);
  const weightGap = Boolean(latest && target > 0 && Math.abs(Number(latest.kg) - target) >= 1);
  const last = (review.thread || [])[review.thread.length - 1];
  const requestStatus = review.dietRequest?.status || '';
  const cycleKey = dietCycleKey(review.dietRequest, review.athletePlan);
  return {
    loggedToday,
    weightGap,
    unanswered: Boolean(last && last.from === 'athlete'),
    dietRequested: ['requested', 'seen', 'preparing'].includes(cycleKey) || requestStatus === 'requested',
    dietCycle: cycleKey,
    dietDelayed: dietOrderTiming(review.dietRequest, review.athletePlan).delayed,
  };
}

function findAthleteById(data, athleteId) {
  return Object.values(data.users || {}).find((user) => user.id === athleteId) || null;
}

function pendingCoachRequest(user) {
  const req = user?.coachRequest && typeof user.coachRequest === 'object' ? user.coachRequest : null;
  if (!req || req.status !== 'pending' || !req.coachId) return null;
  return req;
}

function athleteInitialProfile(user) {
  const profile = user.profile && typeof user.profile === 'object' ? user.profile : {};
  const name = [profile.firstName || user.name, profile.lastName].filter(Boolean).join(' ').trim() || user.name || user.email;
  return {
    id: user.id,
    name,
    email: user.email,
    phone: profile.phone || user.phone || '',
    age: profile.age || '',
    birthDate: profile.birthDate || '',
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
    diabetes: profile.diabetes === '1',
    highBp: profile.highBp === '1',
    highChol: profile.highChol === '1',
    goalNote: profile.goalNote || '',
  };
}

function connectionRequestView(user, coachId) {
  const req = pendingCoachRequest(user);
  if (!req || String(req.coachId) !== String(coachId)) return null;
  return {
    ...athleteInitialProfile(user),
    requestedAt: req.at || null,
  };
}

function attachAthleteToCoach(user, coachId) {
  user.coachId = coachId;
  const owned = user.ownedSport && typeof user.ownedSport === 'object' ? user.ownedSport : {};
  user.ownedSport = { ...owned, [coachId]: true };
  const prev = user.coachRequest && typeof user.coachRequest === 'object' ? user.coachRequest : {};
  user.coachRequest = {
    coachId,
    status: 'accepted',
    at: prev.at || Date.now(),
    acceptedAt: Date.now(),
    reason: '',
  };
}

function athleteReview(user, dates, focusKey) {
  const profile = user.profile && typeof user.profile === 'object' ? user.profile : {};
  const name = [profile.firstName || user.name, profile.lastName].filter(Boolean).join(' ').trim() || user.name || user.email;
  const plan = user.bundle?.plan || {};
  const log = user.bundle?.log || {};
  const counts = { followed: 0, substitute: 0, missed: 0, extra: 0 };
  const days = dates.map((date) => {
    const slots = SLOT_ORDER.map((slot) => {
      const result = reviewSlot(plan[date]?.[slot], log[date]?.[slot]);
      if (counts[result.status] != null) counts[result.status] += 1;
      return { slot, label: SLOT_FA[slot], ...result };
    }).filter((slot) => slot.status !== 'none');
    return { date, slots };
  });
  const note = latestCoachNote(user, user.coachId);
  const weights = Array.isArray(user.weightLog)
    ? user.weightLog.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 12)
    : [];
  const focus = focusKey && dates.includes(focusKey) ? focusKey : (dates.includes(dateKey(new Date())) ? dateKey(new Date()) : dates[dates.length - 1]);
  const review = {
    id: user.id,
    name,
    email: user.email,
    planTaken: Boolean(user.planTaken),
    subscribed: Boolean(user.subscriptionUntil && user.subscriptionUntil > Date.now()) || Boolean(user.premium),
    targetWeight: profile.targetWeight || '',
    goal: profile.goal || '',
    weights,
    latestWeight: weights[0] || null,
    sport: sportToday(user, focus),
    sportRange: sportRange(user, dates),
    thread: coachThread(user, user.coachId),
    athletePlan: assignedPlanView(athletePlanOf(user, user.coachId)),
    dietRequest: expireDietRequest(user, user.coachId),
    counts,
    days,
    note: note ? { text: note.text, at: note.at } : null,
  };
  review.flags = athleteFlags(user, review);
  return review;
}

function requireCoachOwner(req, res, coachId) {
  const ctx = authUser(req);
  if (!ctx) {
    res.status(401).json({ error: 'وارد شو' });
    return null;
  }
  const coach = (ctx.data.coaches || []).find((item) => item.id === coachId);
  if (!coach) {
    res.status(404).json({ error: 'مربی پیدا نشد' });
    return null;
  }
  const email = String(ctx.user.email || '').trim().toLowerCase();
  const owns = email && String(coach.accountEmail || '').trim().toLowerCase() === email;
  if (!owns) {
    res.status(403).json({ error: 'فقط صفحهٔ خودت را می‌توانی عوض کنی' });
    return null;
  }
  return { ...ctx, coach };
}

function requireAdmin(req, res) {
  const ctx = authUser(req);
  if (!ctx) {
    res.status(401).json({ error: 'وارد شو' });
    return null;
  }
  if (!store.isAdmin(ctx.user)) {
    res.status(403).json({ error: 'فقط ادمین می‌تواند رژیم را بگذارد' });
    return null;
  }
  return ctx;
}

function mountPlatform(app) {
  app.post('/api/auth/register', (req, res) => {
    const phone = normalizePhone(req.body.phone);
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const key = email.includes('@') ? email : (phone ? `${phone}@phone.local` : '');
    const name = String(req.body.name || '').trim() || (phone || key.split('@')[0]);
    const role = req.body.role === 'coach' ? 'coach' : 'athlete';
    if (!phone && !email.includes('@')) return res.status(400).json({ error: 'شماره موبایل را بنویس' });
    if (password.length < 4) return res.status(400).json({ error: 'رمز حداقل ۴ کاراکتر' });
    const data = store.load();
    if (phone && findUser(data, phone, '')) return res.status(409).json({ error: 'این شماره قبلاً ثبت شده' });
    if (email.includes('@') && data.users[email]) return res.status(409).json({ error: 'این ایمیل قبلاً ثبت شده' });
    const { salt, hash } = store.hashPassword(password);
    const user = {
      id: `u-${Date.now()}`,
      email: key,
      phone: phone || '',
      name,
      role,
      salt,
      hash,
      coachId: null,
      planTaken: false,
      subscriptionUntil: null,
      bundle: {},
    };
    data.users[key] = user;
    store.ensureCoachRecord(data, user);
    const tok = token();
    data.sessions[tok] = { email: key, at: Date.now() };
    store.save(data);
    res.json({ token: tok, user: store.publicUser(user) });
  });

  app.post('/api/auth/login', (req, res) => {
    const phone = normalizePhone(req.body.phone);
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const data = store.load();
    const user = findUser(data, phone, email);
    if (!user || !store.checkPassword(password, user.salt, user.hash)) {
      return res.status(401).json({ error: 'شماره، ایمیل یا رمز اشتباه است' });
    }
    const tok = token();
    data.sessions[tok] = { email: user.email, at: Date.now() };
    store.save(data);
    res.json({ token: tok, user: store.publicUser(user) });
  });

  app.post('/api/auth/otp/send', async (req, res) => {
    const phone = normalizePhone(req.body.phone);
    const mode = req.body.mode === 'signup' ? 'signup' : 'login';
    if (!phone) return res.status(400).json({ error: 'شماره موبایل را بنویس' });
    const data = store.load();
    const existing = findUser(data, phone, '');
    if (mode === 'signup' && existing) return res.status(409).json({ error: 'این شماره قبلاً ثبت شده' });
    if (mode === 'login' && !existing) return res.status(404).json({ error: 'اول ثبت‌نام کن' });
    const result = await otp.issue(phone, req);
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    res.json(result);
  });

  app.post('/api/auth/otp/verify', (req, res) => {
    const phone = normalizePhone(req.body.phone);
    const mode = req.body.mode === 'signup' ? 'signup' : 'login';
    const name = String(req.body.name || '').trim();
    const role = req.body.role === 'coach' ? 'coach' : 'athlete';
    if (!phone) return res.status(400).json({ error: 'شماره موبایل را بنویس' });
    const checked = otp.consume(phone, req.body.code);
    if (checked.error) return res.status(checked.status || 400).json({ error: checked.error });
    const data = store.load();
    let user = findUser(data, phone, '');
    if (mode === 'signup') {
      if (user) return res.status(409).json({ error: 'این شماره قبلاً ثبت شده' });
      const key = `${phone}@phone.local`;
      const { salt, hash } = store.hashPassword(token());
      user = {
        id: `u-${Date.now()}`,
        email: key,
        phone,
        name: name || phone,
        role,
        salt,
        hash,
        coachId: null,
        planTaken: false,
        subscriptionUntil: null,
        bundle: {},
      };
      data.users[key] = user;
      store.ensureCoachRecord(data, user);
    } else if (!user) {
      return res.status(404).json({ error: 'اول ثبت‌نام کن' });
    }
    const tok = token();
    data.sessions[tok] = { email: user.email, at: Date.now() };
    store.save(data);
    res.json({ token: tok, user: store.publicUser(user) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const ctx = authUser(req);
    if (ctx) {
      delete ctx.data.sessions[ctx.token];
      store.save(ctx.data);
    }
    res.json({ ok: true });
  });

  app.get('/api/me', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    res.json({ user: store.publicUser(ctx.user) });
  });

  app.post('/api/me/profile', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const src = req.body && typeof req.body === 'object' ? req.body : {};
    const profile = {
      firstName: String(src.firstName || '').trim(),
      lastName: String(src.lastName || '').trim(),
      birthDate: String(src.birthDate || '').trim(),
      age: (() => {
        const iso = String(src.birthDate || '').trim();
        if (!iso) return String(src.age || '').trim();
        const born = new Date(`${iso}T00:00:00`);
        if (Number.isNaN(born.getTime())) return '';
        const now = new Date();
        let years = now.getFullYear() - born.getFullYear();
        const month = now.getMonth() - born.getMonth();
        if (month < 0 || (month === 0 && now.getDate() < born.getDate())) years -= 1;
        return years >= 0 && years < 120 ? String(years) : '';
      })(),
      gender: String(src.gender || '').trim(),
      marital: String(src.marital || '').trim(),
      city: String(src.city || '').trim(),
      phone: String(src.phone || '').trim(),
      sport: String(src.sport || '').trim(),
      goal: String(src.goal || '').trim(),
      activity: String(src.activity || '').trim(),
      heightCm: String(src.heightCm || '').trim(),
      weightKg: String(src.weightKg || '').trim(),
      experienceYears: String(src.experienceYears || '').trim(),
      injuries: String(src.injuries || '').trim(),
      diabetes: src.diabetes === '1' || src.diabetes === true ? '1' : '',
      highBp: src.highBp === '1' || src.highBp === true ? '1' : '',
      highChol: src.highChol === '1' || src.highChol === true ? '1' : '',
      targetWeight: String(src.targetWeight || '').trim(),
      goalNote: String(src.goalNote || '').trim(),
      startWeight: String(src.startWeight || '').trim(),
      startDate: String(src.startDate || '').trim(),
      progressNote: String(src.progressNote || '').trim(),
      music: Array.isArray(src.music)
        ? src.music.map((item) => (
          typeof item === 'string'
            ? { id: '', name: String(item).trim() }
            : { id: String(item.id || ''), name: String(item.name || '').trim() }
        )).filter((item) => item.name).slice(0, 20)
        : [],
    };
    ctx.user.profile = profile;
    const full = [profile.firstName, profile.lastName].filter(Boolean).join(' ');
    if (full) ctx.user.name = full;
    store.save(ctx.data);
    res.json({ user: store.publicUser(ctx.user) });
  });

  app.post('/api/subscribe', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    ctx.user.subscriptionUntil = Date.now() + 30 * 24 * 60 * 60 * 1000;
    store.save(ctx.data);
    res.json({ user: store.publicUser(ctx.user) });
  });

  app.post('/api/me/coach/select', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    if (ctx.user.role === 'coach') {
      return res.status(403).json({ error: 'انتخاب مربی فقط برای ورزشکار است' });
    }
    if (ctx.user.coachId) {
      return res.status(409).json({ error: 'فقط یک مربی می‌توانی انتخاب کنی' });
    }
    const pending = pendingCoachRequest(ctx.user);
    const coachId = String(req.body.coachId || '');
    const coach = (ctx.data.coaches || []).find((c) => c.id === coachId);
    if (!coach) return res.status(404).json({ error: 'مربی پیدا نشد' });
    if (pending && pending.coachId === coachId) {
      return res.json({ user: store.publicUser(ctx.user), pending: true, already: true });
    }
    if (pending) {
      return res.status(409).json({ error: 'یک درخواست اتصال باز داری. اول همان را لغو کن' });
    }
    if (!store.coachHasCapacity(coach, ctx.data)) {
      return res.status(409).json({ error: 'ظرفیت پذیرش شاگرد این مربی پر است' });
    }
    ctx.user.coachRequest = {
      coachId,
      status: 'pending',
      at: Date.now(),
      reason: '',
    };
    store.save(ctx.data);
    res.json({ user: store.publicUser(ctx.user), pending: true });
  });

  app.post('/api/me/coach/clear', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    if (ctx.user.role === 'coach') {
      return res.status(403).json({ error: 'فقط ورزشکار می‌تواند مربی را غیرفعال کند' });
    }
    const prevCoachId = String(ctx.user.coachId || '');
    const pending = pendingCoachRequest(ctx.user);
    const prevReq = ctx.user.coachRequest && typeof ctx.user.coachRequest === 'object' ? ctx.user.coachRequest : {};
    ctx.user.coachId = null;
    if (pending || (ctx.user.coachRequest && ctx.user.coachRequest.status === 'rejected')) {
      ctx.user.coachRequest = null;
    } else if (prevCoachId) {
      ctx.user.coachRequest = {
        coachId: prevCoachId,
        status: 'ended',
        at: prevReq.at || prevReq.acceptedAt || null,
        acceptedAt: prevReq.acceptedAt || null,
        endedAt: Date.now(),
        reason: '',
      };
      const current = dietRequestRecord(ctx.user.dietRequests && ctx.user.dietRequests[prevCoachId]);
      const plan = athletePlanOf(ctx.user, prevCoachId);
      const cycle = dietCycleKey(current, plan);
      if (['requested', 'seen', 'preparing', 'ready', 'paid'].includes(cycle)) {
        setDietRequest(ctx.user, prevCoachId, 'declined', { declinedBy: 'athlete', endedWithCoach: true });
      }
    }
    store.save(ctx.data);
    res.json({ user: store.publicUser(ctx.user) });
  });

  app.post('/api/me/coach', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const coachId = String(req.body.coachId || '');
    const coach = (ctx.data.coaches || []).find((c) => c.id === coachId);
    if (!coach) return res.status(404).json({ error: 'مربی پیدا نشد' });
    const blocked = paidOrderBlock(coach);
    if (blocked) return res.status(409).json({ error: blocked });
    if (!isPlanLive(coach)) return res.status(404).json({ error: 'رژیم این مربی هنوز منتشر نشده' });
    const email = String(ctx.user.email || '').trim().toLowerCase();
    if (ctx.user.role === 'coach') {
      return res.status(403).json({ error: 'خرید رژیم فقط برای ورزشکار است' });
    }
    if (email && String(coach.accountEmail || '').trim().toLowerCase() === email) {
      return res.status(403).json({ error: 'رژیم صفحهٔ خودت را نمی‌خری' });
    }
    if (tookSpecializedDiet(ctx.user, coachId)) {
      return res.status(409).json({ error: 'رژیم تخصصی گرفتی. دیگر رژیم عمومی این مربی را نمی‌گیری' });
    }
    const requestKey = dietCycleKey(dietRequestView(ctx.user, coachId), athletePlanOf(ctx.user, coachId));
    if (['requested', 'seen', 'preparing', 'ready', 'paid'].includes(requestKey)) {
      return res.status(409).json({ error: 'درخواست رژیم تخصصی ثبت شده. رژیم عمومی دیگر داده نمی‌شود' });
    }
    const ownedDiet = ctx.user.ownedDiet && typeof ctx.user.ownedDiet === 'object' ? ctx.user.ownedDiet : {};
    if (ownedDiet[coachId]) {
      return res.json({
        user: store.publicUser(ctx.user),
        athleteCount: store.athleteCount(ctx.data, coachId),
        already: true,
      });
    }
    ctx.user.planTaken = true;
    ctx.user.ownedDiet = { ...ownedDiet, [coachId]: true };
    store.save(ctx.data);
    res.json({ user: store.publicUser(ctx.user), athleteCount: store.athleteCount(ctx.data, coachId) });
  });

  app.post('/api/me/coach/sport', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const coachId = String(req.body.coachId || '');
    const coach = (ctx.data.coaches || []).find((c) => c.id === coachId);
    if (!coach) return res.status(404).json({ error: 'مربی پیدا نشد' });
    const blocked = paidOrderBlock(coach);
    if (blocked) return res.status(409).json({ error: blocked });
    if (!isSportPlanLive(coach)) {
      return res.status(404).json({ error: 'برنامه ورزشی این مربی هنوز منتشر نشده' });
    }
    const email = String(ctx.user.email || '').trim().toLowerCase();
    if (ctx.user.role === 'coach') {
      return res.status(403).json({ error: 'خرید برنامه ورزشی فقط برای ورزشکار است' });
    }
    if (email && String(coach.accountEmail || '').trim().toLowerCase() === email) {
      return res.status(403).json({ error: 'برنامه صفحهٔ خودت را نمی‌خری' });
    }
    const owned = ctx.user.ownedSport && typeof ctx.user.ownedSport === 'object' ? ctx.user.ownedSport : {};
    if (owned[coachId]) {
      return res.json({
        user: store.publicUser(ctx.user),
        sportPlanFile: coach.sportPlanFile,
        sportPlanName: coach.sportPlanName || '',
        already: true,
      });
    }
    ctx.user.ownedSport = { ...owned, [coachId]: true };
    store.save(ctx.data);
    res.json({
      user: store.publicUser(ctx.user),
      sportPlanFile: coach.sportPlanFile,
      sportPlanName: coach.sportPlanName || '',
    });
  });

  app.put('/api/me/bundle', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const incoming = req.body.bundle && typeof req.body.bundle === 'object' ? req.body.bundle : {};
    const prev = ctx.user.bundle && typeof ctx.user.bundle === 'object' ? ctx.user.bundle : {};
    ctx.user.bundle = { ...prev, ...incoming };
    store.save(ctx.data);
    res.json({ ok: true });
  });

  app.get('/api/me/bundle', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    res.json({ bundle: ctx.user.bundle || {} });
  });

  app.get('/api/me/weights', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    res.json({ weights: Array.isArray(ctx.user.weightLog) ? ctx.user.weightLog : [] });
  });

  app.post('/api/me/weights', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const kg = Number(req.body?.kg);
    const date = String(req.body?.date || '').trim();
    if (!(kg >= 30 && kg <= 250) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'وزن یا تاریخ درست نیست' });
    }
    const row = { date, kg: Math.round(kg * 10) / 10, at: Date.now() };
    const prev = Array.isArray(ctx.user.weightLog) ? ctx.user.weightLog : [];
    ctx.user.weightLog = [row, ...prev.filter((item) => item.date !== date)].slice(0, 60);
    store.save(ctx.data);
    res.json({ weights: ctx.user.weightLog });
  });

  app.post('/api/me/coach-message', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    if (ctx.user.role === 'coach') return res.status(403).json({ error: 'پیام فقط برای ورزشکار است' });
    const coachId = String(ctx.user.coachId || '');
    if (!coachId) return res.status(400).json({ error: 'اول مربی را انتخاب کن' });
    const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (text.length < 2) return res.status(400).json({ error: 'پیام را بنویس' });
    const entry = { coachId, text, at: Date.now() };
    const prev = Array.isArray(ctx.user.athleteMessages) ? ctx.user.athleteMessages : [];
    ctx.user.athleteMessages = [entry, ...prev.filter((item) => item.coachId !== coachId)].slice(0, 12);
    pushThread(ctx.user, { coachId, from: 'athlete', text, at: entry.at });
    store.save(ctx.data);
    res.json({ message: entry, thread: coachThread(ctx.user, coachId) });
  });

  app.post('/api/me/sport', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const sport = req.body?.sport && typeof req.body.sport === 'object' ? req.body.sport : {};
    ctx.user.sportPlan = {
      week: sport.week && typeof sport.week === 'object' ? sport.week : {},
      dates: sport.dates && typeof sport.dates === 'object' ? sport.dates : {},
    };
    store.save(ctx.data);
    res.json({ ok: true });
  });

  app.get('/api/me/followup', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    if (ctx.user.role === 'coach') return res.json({ coach: null, note: null });
    const coachId = String(ctx.user.coachId || '');
    const coach = (ctx.data.coaches || []).find((item) => item.id === coachId) || null;
    const request = store.publicCoachRequest(ctx.user);
    const historyCoachId = !coachId && request?.status === 'ended' ? String(request.coachId || '') : '';
    const noteCoachId = coachId || historyCoachId;
    const note = latestCoachNote(ctx.user, noteCoachId);
    const dietRequest = coachId ? expireDietRequest(ctx.user, coachId) : (historyCoachId ? dietRequestView(ctx.user, historyCoachId) : null);
    if (coachId) store.save(ctx.data);
    const requestCoach = request?.coachId
      ? (ctx.data.coaches || []).find((item) => item.id === request.coachId) || null
      : null;
    res.json({
      coach: coach ? publicCoach(coach, ctx.data) : null,
      note: note ? { text: note.text, at: note.at, coachName: note.coachName || coach?.name || requestCoach?.name || '' } : null,
      thread: noteCoachId ? coachThread(ctx.user, noteCoachId) : [],
      weights: Array.isArray(ctx.user.weightLog) ? ctx.user.weightLog : [],
      athletePlan: coachId ? assignedPlanView(athletePlanOf(ctx.user, coachId)) : (historyCoachId ? assignedPlanView(athletePlanOf(ctx.user, historyCoachId)) : null),
      dietRequest,
      coachRequest: request,
      requestCoach: requestCoach ? publicCoach(requestCoach, ctx.data) : null,
      connectedAt: coachId ? (request?.acceptedAt || request?.at || null) : null,
      purchases: purchaseHistory(ctx.user, ctx.data),
    });
  });

  app.post('/api/me/diet-request', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    if (ctx.user.role === 'coach') return res.status(403).json({ error: 'درخواست رژیم فقط برای ورزشکار است' });
    const coachId = String(ctx.user.coachId || '');
    if (!coachId) return res.status(400).json({ error: 'اول مربی را انتخاب کن' });
    const placed = placeDietOrder(ctx.user, coachId, req.body?.allergies);
    store.save(ctx.data);
    if (!placed.ok) return res.status(placed.code === 'profile' ? 400 : 400).json(placed);
    res.json({
      dietRequest: placed.dietRequest,
      already: Boolean(placed.already),
      message: placed.message || '',
    });
  });

  app.post('/api/me/assigned-plan', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    if (ctx.user.role === 'coach') return res.status(403).json({ error: 'تأیید برنامه فقط برای ورزشکار است' });
    const coachId = String(ctx.user.coachId || '');
    if (!coachId) return res.status(400).json({ error: 'اول مربی را انتخاب کن' });
    const kind = String(req.body?.kind || '') === 'sport' ? 'sport' : 'diet';
    const accept = Boolean(req.body?.accept);
    const plan = athletePlanOf(ctx.user, coachId);
    if (!plan) return res.status(404).json({ error: 'برنامه‌ای از مربی نرسیده' });
    if (kind === 'sport') {
      if (!plan.sportDays || !Object.keys(plan.sportDays).length) return res.status(400).json({ error: 'برنامه ورزشی نرسیده' });
      plan.sportStatus = accept ? 'accepted' : 'declined';
      plan.sportAt = Date.now();
    } else {
      if (!plan.days || !Object.keys(plan.days).length) return res.status(400).json({ error: 'برنامه غذایی نرسیده' });
      const bought = Boolean(plan.dietBought) || plan.dietStatus === 'accepted';
      if (accept && !bought) return res.status(400).json({ error: 'اول برنامه غذایی را بخر' });
      plan.dietBought = bought;
      plan.dietStatus = accept ? 'accepted' : 'declined';
      plan.dietAt = Date.now();
      setDietRequest(ctx.user, coachId, accept ? 'accepted' : 'declined', accept ? {} : { declinedBy: 'athlete' });
    }
    if (!ctx.user.athletePlans || typeof ctx.user.athletePlans !== 'object') ctx.user.athletePlans = {};
    ctx.user.athletePlans[coachId] = plan;
    store.save(ctx.data);
    res.json({ athletePlan: assignedPlanView(plan) });
  });

  app.get('/api/coach/note', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const athlete = findAthleteById(ctx.data, String(req.query.athleteId || ''));
    if (!athlete) return res.status(404).json({ error: 'ورزشکار پیدا نشد' });
    const coach = store.isAdmin(ctx.user)
      ? (allowed.find((item) => item.id === athlete.coachId) || allowed[0])
      : allowed[0];
    if (athlete.coachId !== coach.id) return res.status(403).json({ error: 'این ورزشکار مال تو نیست' });
    const note = latestCoachNote(athlete, coach.id);
    res.json({ note: note ? { text: note.text, at: note.at } : null });
  });

  app.post('/api/coach/note', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const athlete = findAthleteById(ctx.data, String(req.body?.athleteId || ''));
    if (!athlete) return res.status(404).json({ error: 'ورزشکار پیدا نشد' });
    const coach = store.isAdmin(ctx.user)
      ? (allowed.find((item) => item.id === athlete.coachId) || allowed[0])
      : allowed[0];
    if (athlete.coachId !== coach.id) return res.status(403).json({ error: 'این ورزشکار مال تو نیست' });
    const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (text.length < 2) return res.status(400).json({ error: 'یادداشت را بنویس' });
    if (!Array.isArray(athlete.coachNotes)) athlete.coachNotes = [];
    const entry = {
      coachId: coach.id,
      coachName: coach.name || '',
      text,
      at: Date.now(),
    };
    athlete.coachNotes = [entry, ...athlete.coachNotes.filter((item) => item.coachId !== coach.id)].slice(0, 12);
    pushThread(athlete, { coachId: coach.id, from: 'coach', text, at: entry.at });
    store.save(ctx.data);
    res.json({ note: { text: entry.text, at: entry.at, coachName: entry.coachName } });
  });

  app.post('/api/coach/reply', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const athlete = findAthleteById(ctx.data, String(req.body?.athleteId || ''));
    if (!athlete) return res.status(404).json({ error: 'ورزشکار پیدا نشد' });
    const coach = store.isAdmin(ctx.user)
      ? (allowed.find((item) => item.id === athlete.coachId) || allowed[0])
      : allowed[0];
    if (athlete.coachId !== coach.id) return res.status(403).json({ error: 'این ورزشکار مال تو نیست' });
    const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (text.length < 2) return res.status(400).json({ error: 'جواب را بنویس' });
    const entry = { coachId: coach.id, from: 'coach', text, at: Date.now() };
    pushThread(athlete, entry);
    store.save(ctx.data);
    res.json({ thread: coachThread(athlete, coach.id) });
  });

  app.post('/api/coach/athlete-plan', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const athlete = findAthleteById(ctx.data, String(req.body?.athleteId || ''));
    if (!athlete) return res.status(404).json({ error: 'ورزشکار پیدا نشد' });
    const coach = store.isAdmin(ctx.user)
      ? (allowed.find((item) => item.id === athlete.coachId) || allowed[0])
      : allowed[0];
    if (athlete.coachId !== coach.id) return res.status(403).json({ error: 'این ورزشکار مال تو نیست' });
    const request = expireDietRequest(athlete, coach.id);
    const cycleKey = dietCycleKey(request, athletePlanOf(athlete, coach.id));
    if (!request || cycleKey === 'none' || cycleKey === 'declined' || cycleKey === 'expired') {
      return res.status(400).json({ error: 'این ورزشکار هنوز رژیم تخصصی درخواست نکرده' });
    }
    const date = String(req.body?.date || '').trim();
    const extraDates = Array.isArray(req.body?.dates) ? req.body.dates : [];
    const dates = [date, ...extraDates].map((item) => String(item || '').trim()).filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item));
    const monthSend = Boolean(req.body?.month);
    const uniqueDates = monthSend
      ? monthDatesFrom(date || dateKey(new Date()))
      : [...new Set(dates)].slice(0, 14);
    if (!uniqueDates.length) return res.status(400).json({ error: 'تاریخ درست نیست' });
    const slotsIn = req.body?.slots && typeof req.body.slots === 'object' ? req.body.slots : {};
    const slots = {};
    const dietMenu = {};
    SLOT_ORDER.forEach((slot) => {
      const choices = choiceList(slotsIn[slot]);
      if (!choices.length) return;
      dietMenu[slot] = choices;
      slots[slot] = slotFromChoices(choices);
    });
    if (!Object.keys(slots).length) return res.status(400).json({ error: 'حداقل یک وعده با چند انتخاب بنویس' });
    const plan = ensureAthletePlan(athlete, coach);
    if (monthSend) plan.days = {};
    uniqueDates.forEach((item) => { plan.days[item] = slots; });
    plan.dietMenu = dietMenu;
    plan.dietNotes = String(req.body?.notes || '').replace(/\r/g, '').trim().slice(0, 2000);
    plan.coachName = coach.name || '';
    plan.at = Date.now();
    plan.dietAt = plan.at;
    plan.dietStatus = 'pending';
    plan.dietBought = Boolean(plan.dietBought);
    setDietRequest(athlete, coach.id, plan.dietBought ? 'paid' : 'sent');
    store.save(ctx.data);
    res.json({ athletePlan: assignedPlanView(plan), dietRequest: dietRequestView(athlete, coach.id) });
  });

  app.post('/api/coach/diet-request-seen', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const athlete = findAthleteById(ctx.data, String(req.body?.athleteId || ''));
    if (!athlete) return res.status(404).json({ error: 'ورزشکار پیدا نشد' });
    const coach = store.isAdmin(ctx.user)
      ? (allowed.find((item) => item.id === athlete.coachId) || allowed[0])
      : allowed[0];
    if (athlete.coachId !== coach.id) return res.status(403).json({ error: 'این ورزشکار مال تو نیست' });
    const request = expireDietRequest(athlete, coach.id);
    const key = dietCycleKey(request, athletePlanOf(athlete, coach.id));
    if (key === 'requested') setDietRequest(athlete, coach.id, 'seen');
    store.save(ctx.data);
    res.json({ dietRequest: dietRequestView(athlete, coach.id) });
  });

  app.post('/api/coach/diet-request-prepare', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const athlete = findAthleteById(ctx.data, String(req.body?.athleteId || ''));
    if (!athlete) return res.status(404).json({ error: 'ورزشکار پیدا نشد' });
    const coach = store.isAdmin(ctx.user)
      ? (allowed.find((item) => item.id === athlete.coachId) || allowed[0])
      : allowed[0];
    if (athlete.coachId !== coach.id) return res.status(403).json({ error: 'این ورزشکار مال تو نیست' });
    const request = expireDietRequest(athlete, coach.id);
    const key = dietCycleKey(request, athletePlanOf(athlete, coach.id));
    if (key === 'requested' || key === 'seen') setDietRequest(athlete, coach.id, 'preparing');
    store.save(ctx.data);
    res.json({ dietRequest: dietRequestView(athlete, coach.id) });
  });

  app.post('/api/coach/diet-request-decline', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const athlete = findAthleteById(ctx.data, String(req.body?.athleteId || ''));
    if (!athlete) return res.status(404).json({ error: 'ورزشکار پیدا نشد' });
    const coach = store.isAdmin(ctx.user)
      ? (allowed.find((item) => item.id === athlete.coachId) || allowed[0])
      : allowed[0];
    if (athlete.coachId !== coach.id) return res.status(403).json({ error: 'این ورزشکار مال تو نیست' });
    const request = expireDietRequest(athlete, coach.id);
    const key = dietCycleKey(request, athletePlanOf(athlete, coach.id));
    if (!['requested', 'seen', 'preparing'].includes(key)) {
      return res.status(400).json({ error: 'این درخواست دیگر قابل رد کردن نیست' });
    }
    const reason = String(req.body?.reason || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (reason.length < 3) {
      return res.status(400).json({ error: 'دلیل رد سفارش را بنویس' });
    }
    setDietRequest(athlete, coach.id, 'declined', { declinedBy: 'coach', declineReason: reason });
    store.save(ctx.data);
    res.json({ dietRequest: dietRequestView(athlete, coach.id) });
  });

  app.post('/api/me/assigned-diet-buy', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    if (ctx.user.role === 'coach') return res.status(403).json({ error: 'خرید برنامه فقط برای ورزشکار است' });
    const coachId = String(ctx.user.coachId || '');
    if (!coachId) return res.status(400).json({ error: 'اول مربی را انتخاب کن' });
    const coach = (ctx.data.coaches || []).find((item) => item.id === coachId);
    const blocked = paidOrderBlock(coach);
    if (blocked) return res.status(409).json({ error: blocked });
    const plan = athletePlanOf(ctx.user, coachId);
    if (!plan || !plan.days || !Object.keys(plan.days).length) {
      return res.status(404).json({ error: 'مربی هنوز برنامه غذایی برایت ننوشته' });
    }
    plan.dietBought = true;
    setDietRequest(ctx.user, coachId, 'paid');
    ctx.user.planTaken = true;
    if (!ctx.user.athletePlans || typeof ctx.user.athletePlans !== 'object') ctx.user.athletePlans = {};
    ctx.user.athletePlans[coachId] = plan;
    store.save(ctx.data);
    res.json({ athletePlan: assignedPlanView(plan), user: store.publicUser(ctx.user) });
  });

  app.post('/api/coach/athlete-sport', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const athlete = findAthleteById(ctx.data, String(req.body?.athleteId || ''));
    if (!athlete) return res.status(404).json({ error: 'ورزشکار پیدا نشد' });
    const coach = store.isAdmin(ctx.user)
      ? (allowed.find((item) => item.id === athlete.coachId) || allowed[0])
      : allowed[0];
    if (athlete.coachId !== coach.id) return res.status(403).json({ error: 'این ورزشکار مال تو نیست' });
    const date = String(req.body?.date || '').trim();
    const extraDates = Array.isArray(req.body?.dates) ? req.body.dates : [];
    const dates = [date, ...extraDates].map((item) => String(item || '').trim()).filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item));
    const uniqueDates = [...new Set(dates)].slice(0, 14);
    if (!uniqueDates.length) return res.status(400).json({ error: 'تاریخ درست نیست' });
    const day = normalizeSportDay(req.body || {});
    if (!day.exercises.length) return res.status(400).json({ error: 'حداقل یک حرکت برای این روز بنویس' });
    const plan = ensureAthletePlan(athlete, coach);
    uniqueDates.forEach((item) => { plan.sportDays[item] = day; });
    plan.coachName = coach.name || '';
    plan.sportAt = Date.now();
    plan.sportStatus = 'pending';
    store.save(ctx.data);
    res.json({ athletePlan: assignedPlanView(plan) });
  });

  app.get('/api/coach/review', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const isAdmin = store.isAdmin(ctx.user);
    const requested = String(req.query.coachId || '');
    // Non-admins stay locked to their own desk even if a foreign coachId is sent.
    const coach = isAdmin
      ? (allowed.find((item) => item.id === requested) || allowed[0])
      : allowed[0];
    const from = parseDateKey(req.query.from);
    const to = parseDateKey(req.query.to);
    const date = parseDateKey(req.query.date) || new Date();
    const dates = from && to ? rangeDates(from, to) : weekDates(date);
    const focusKey = dateKey(date);
    const athletes = Object.values(ctx.data.users)
      .filter((user) => user.role !== 'coach' && user.coachId === coach.id)
      .map((user) => athleteReview(user, dates, focusKey))
      .sort((a, b) => a.name.localeCompare(b.name, 'fa'));
    const connectionRequests = Object.values(ctx.data.users)
      .filter((user) => user.role !== 'coach' && !user.coachId)
      .map((user) => connectionRequestView(user, coach.id))
      .filter(Boolean)
      .sort((a, b) => Number(b.requestedAt || 0) - Number(a.requestedAt || 0));
    store.save(ctx.data);
    res.json({
      coach: {
        id: coach.id,
        name: coach.name,
        photo: coach.photo || '',
        studentCapacity: store.studentCapacityOf(coach),
        connectedCount: store.connectedStudentCount(ctx.data, coach.id),
        acceptingStudents: store.coachHasCapacity(coach, ctx.data),
      },
      coaches: isAdmin ? allowed.map((item) => ({ id: item.id, name: item.name })) : [],
      admin: isAdmin,
      dates,
      athletes,
      connectionRequests,
    });
  });

  app.post('/api/coach/capacity', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const requested = String(req.body?.coachId || '');
    const coach = store.isAdmin(ctx.user)
      ? (allowed.find((item) => item.id === requested) || allowed[0])
      : allowed[0];
    const raw = req.body?.studentCapacity;
    const n = Number(raw);
    if (raw === '' || raw == null || n === 0) {
      coach.studentCapacity = 0;
    } else if (!Number.isFinite(n) || n < 1 || n > 500) {
      return res.status(400).json({ error: 'ظرفیت را عدد بین ۱ تا ۵۰۰ بنویس، یا خالی بگذار تا سقف نداشته باشد' });
    } else {
      const next = Math.round(n);
      const current = store.connectedStudentCount(ctx.data, coach.id);
      if (next < current) {
        return res.status(409).json({ error: `ظرفیت نمی‌تواند از تعداد شاگرد فعلی (${current}) کمتر باشد` });
      }
      coach.studentCapacity = next;
    }
    store.save(ctx.data);
    res.json({
      studentCapacity: store.studentCapacityOf(coach),
      connectedCount: store.connectedStudentCount(ctx.data, coach.id),
      acceptingStudents: store.coachHasCapacity(coach, ctx.data),
    });
  });

  app.post('/api/coach/connection-accept', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const athlete = findAthleteById(ctx.data, String(req.body?.athleteId || ''));
    if (!athlete) return res.status(404).json({ error: 'ورزشکار پیدا نشد' });
    const coach = store.isAdmin(ctx.user)
      ? (allowed.find((item) => item.id === pendingCoachRequest(athlete)?.coachId) || allowed[0])
      : allowed[0];
    const pending = pendingCoachRequest(athlete);
    if (!pending || pending.coachId !== coach.id) {
      return res.status(403).json({ error: 'این درخواست مال تو نیست' });
    }
    if (athlete.coachId) {
      return res.status(409).json({ error: 'این ورزشکار الان مربی دیگری دارد' });
    }
    if (!store.coachHasCapacity(coach, ctx.data)) {
      return res.status(409).json({ error: 'ظرفیت پذیرش شاگرد پر است. اول ظرفیت را بیشتر کن' });
    }
    attachAthleteToCoach(athlete, coach.id);
    store.save(ctx.data);
    res.json({
      ok: true,
      connectedCount: store.connectedStudentCount(ctx.data, coach.id),
      studentCapacity: store.studentCapacityOf(coach),
    });
  });

  app.post('/api/coach/connection-reject', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    const allowed = coachesForViewer(ctx.user, ctx.data);
    if (!allowed.length) return res.status(403).json({ error: 'این صفحه فقط برای مربی یا ادمین است' });
    const athlete = findAthleteById(ctx.data, String(req.body?.athleteId || ''));
    if (!athlete) return res.status(404).json({ error: 'ورزشکار پیدا نشد' });
    const coach = store.isAdmin(ctx.user)
      ? (allowed.find((item) => item.id === pendingCoachRequest(athlete)?.coachId) || allowed[0])
      : allowed[0];
    const pending = pendingCoachRequest(athlete);
    if (!pending || pending.coachId !== coach.id) {
      return res.status(403).json({ error: 'این درخواست مال تو نیست' });
    }
    const reason = String(req.body?.reason || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (reason.length < 3) {
      return res.status(400).json({ error: 'دلیل رد درخواست را بنویس' });
    }
    athlete.coachRequest = {
      coachId: coach.id,
      status: 'rejected',
      at: pending.at || Date.now(),
      rejectedAt: Date.now(),
      reason,
    };
    store.save(ctx.data);
    res.json({ ok: true });
  });

  app.get('/api/ads', (_req, res) => {
    res.json({ ads: store.load().ads });
  });

  app.get('/api/coaches', (_req, res) => {
    const data = store.load();
    res.json({
      coaches: data.coaches.map((coach) => publicCoach(coach, data)),
    });
  });

  app.get('/api/coaches/:id', (req, res) => {
    const data = store.load();
    const coach = data.coaches.find((item) => item.id === req.params.id);
    if (!coach) return res.status(404).json({ error: 'مربی پیدا نشد' });
    const ctx = authUser(req);
    const email = String(ctx?.user?.email || '').trim().toLowerCase();
    const owns = Boolean(email && String(coach.accountEmail || '').trim().toLowerCase() === email);
    res.json({ coach: owns ? ownerCoach(coach, data) : publicCoach(coach, data) });
  });

  app.post('/api/coaches/:id/self', uploadDraft.fields([
    { name: 'photo', maxCount: 1 },
    { name: 'plan', maxCount: 1 },
    { name: 'sport', maxCount: 1 },
  ]), (req, res) => {
    const ctx = requireCoachOwner(req, res, req.params.id);
    if (!ctx) return;
    const coach = ctx.coach;
    const text = (key, fallback, max) => {
      const raw = req.body && req.body[key];
      if (raw == null) return fallback;
      return String(raw).replace(/\s+/g, ' ').trim().slice(0, max);
    };
    const wantPublish = String(req.body?.publish || '') === '1';
    coach.name = text('name', coach.name, 80) || coach.name;
    coach.title = text('title', coach.title || '', 80);
    coach.specialty = text('specialty', coach.specialty || '', 120);
    coach.style = text('style', coach.style || '', 200);
    coach.audience = text('audience', coach.audience || '', 200);
    coach.bio = text('bio', coach.bio || '', 800);
    coach.credentials = text('credentials', coach.credentials || '', 800);
    coach.planName = text('planName', coach.planName || '', 80);
    coach.sportPlanName = text('sportPlanName', coach.sportPlanName || '', 80);
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'planPrice')) {
      coach.planPrice = normalizePlanPrice(req.body.planPrice);
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'sportPlanPrice')) {
      coach.sportPlanPrice = normalizePlanPrice(req.body.sportPlanPrice);
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'videos')) {
      let raw = req.body.videos;
      if (typeof raw === 'string') {
        try { raw = JSON.parse(raw); } catch { raw = []; }
      }
      const list = Array.isArray(raw) ? raw : [];
      coach.videos = list.map((item) => ({
        title: String(item?.title || '').replace(/\s+/g, ' ').trim().slice(0, 80),
        url: String(item?.url || '').trim().slice(0, 300),
      })).filter((item) => item.title && /^https:\/\//i.test(item.url)).slice(0, 8);
    }
    const photo = req.files?.photo?.[0];
    if (photo) {
      const ext = safeExt(photo.originalname, photo.mimetype);
      if (!ext || !['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) {
        return res.status(400).json({ error: 'عکس مربی را JPG یا PNG بگذار' });
      }
      fs.mkdirSync(COACH_PHOTO_DIR, { recursive: true });
      const filename = `${coach.id}${ext === '.jpeg' ? '.jpg' : ext}`;
      fs.writeFileSync(path.join(COACH_PHOTO_DIR, filename), photo.buffer);
      coach.photo = `/assets/coaches/${filename}`;
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'planTable')) {
      let rawTable = req.body.planTable;
      if (typeof rawTable === 'string') {
        try { rawTable = JSON.parse(rawTable); } catch { rawTable = null; }
      }
      const table = normalizePlanTable(rawTable);
      const filled = SLOT_ORDER.some((slot) => (table.slots[slot] || []).some((item) => String(item || '').trim()));
      if (!filled) return res.status(400).json({ error: 'حداقل چند گزینه برای وعده‌ها بنویس' });
      coach.planTable = table;
      writeCoachPlanText(coach, planTableToText(coach, table));
      coach.planPublished = wantPublish;
      if (!coach.planName) coach.planName = `رژیم ${coach.name}`;
    }
    const plan = req.files?.plan?.[0];
    if (plan) {
      const ext = safeExt(plan.originalname, plan.mimetype);
      if (!ext) return res.status(400).json({ error: 'فایل رژیم باید متن، PDF یا عکس باشد' });
      fs.mkdirSync(PUBLIC_PLAN_DIR, { recursive: true });
      const publicName = `${coach.id}${ext}`;
      fs.writeFileSync(path.join(PUBLIC_PLAN_DIR, publicName), plan.buffer);
      coach.planFile = `/assets/plans/${publicName}`;
      coach.planPublished = wantPublish;
      if (!coach.planName) coach.planName = `رژیم ${coach.name}`;
    }
    const sport = req.files?.sport?.[0];
    if (sport) {
      const ext = safeExt(sport.originalname, sport.mimetype);
      if (ext !== '.txt') return res.status(400).json({ error: 'برنامه ورزشی را فایل متنی TXT بگذار' });
      fs.mkdirSync(PUBLIC_PLAN_DIR, { recursive: true });
      const publicName = `${coach.id}-sport.txt`;
      fs.writeFileSync(path.join(PUBLIC_PLAN_DIR, publicName), sport.buffer);
      coach.sportPlanFile = `/assets/plans/${publicName}`;
      coach.sportPlanPublished = String(req.body?.sportPublish || '') === '1';
      if (!coach.sportPlanName) coach.sportPlanName = `برنامه ورزشی ${coach.name}`;
    }
    store.save(ctx.data);
    res.json({ coach: ownerCoach(coach, ctx.data) });
  });

  app.post('/api/coaches/:id/self/publish', (req, res) => {
    const ctx = requireCoachOwner(req, res, req.params.id);
    if (!ctx) return;
    const coach = ctx.coach;
    if (!coach.planFile && coach.planTable) {
      writeCoachPlanText(coach, planTableToText(coach, normalizePlanTable(coach.planTable)));
    }
    if (!coach.planFile) return res.status(400).json({ error: 'اول فایل یا جدول رژیم را ذخیره کن' });
    coach.planPublished = true;
    if (!coach.planName) coach.planName = `رژیم ${coach.name}`;
    store.save(ctx.data);
    res.json({ coach: ownerCoach(coach, ctx.data) });
  });

  app.post('/api/coaches/:id/self/unpublish', (req, res) => {
    const ctx = requireCoachOwner(req, res, req.params.id);
    if (!ctx) return;
    const coach = ctx.coach;
    if (!coach.planFile) return res.status(400).json({ error: 'رژیمی برای فروش نیست' });
    coach.planPublished = false;
    store.save(ctx.data);
    res.json({ coach: ownerCoach(coach, ctx.data) });
  });

  app.post('/api/coaches/:id/self/sport-publish', (req, res) => {
    const ctx = requireCoachOwner(req, res, req.params.id);
    if (!ctx) return;
    const coach = ctx.coach;
    if (!coach.sportPlanFile) return res.status(400).json({ error: 'اول فایل برنامه ورزشی را ذخیره کن' });
    coach.sportPlanPublished = true;
    if (!coach.sportPlanName) coach.sportPlanName = `برنامه ورزشی ${coach.name}`;
    store.save(ctx.data);
    res.json({ coach: ownerCoach(coach, ctx.data) });
  });

  app.post('/api/coaches/:id/self/sport-unpublish', (req, res) => {
    const ctx = requireCoachOwner(req, res, req.params.id);
    if (!ctx) return;
    const coach = ctx.coach;
    if (!coach.sportPlanFile) return res.status(400).json({ error: 'برنامه ورزشی برای فروش نیست' });
    coach.sportPlanPublished = false;
    store.save(ctx.data);
    res.json({ coach: ownerCoach(coach, ctx.data) });
  });

  app.post('/api/coaches/:id/reviews', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'برای ثبت نظر وارد شو' });
    const coach = ctx.data.coaches.find((item) => item.id === req.params.id);
    if (!coach) return res.status(404).json({ error: 'مربی پیدا نشد' });
    const stars = Math.round(Number(req.body?.stars));
    const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (stars < 1 || stars > 5) return res.status(400).json({ error: 'امتیاز را از ۱ تا ۵ انتخاب کن' });
    if (text.length < 2) return res.status(400).json({ error: 'نظر را بنویس' });
    const profile = ctx.user.profile && typeof ctx.user.profile === 'object' ? ctx.user.profile : {};
    const name = [profile.firstName || ctx.user.name, profile.lastName].filter(Boolean).join(' ').trim() || 'ورزشکار';
    if (!Array.isArray(coach.reviews)) coach.reviews = [];
    const mine = coach.reviews.find((item) => item.userId === ctx.user.id);
    const entry = { userId: ctx.user.id, name, stars, text, at: Date.now() };
    if (mine) Object.assign(mine, entry);
    else coach.reviews.push(entry);
    store.save(ctx.data);
    res.json({ reviews: publicReviews(coach) });
  });

  app.get('/api/admin/coaches', (req, res) => {
    const ctx = requireAdmin(req, res);
    if (!ctx) return;
    res.json({
      coaches: ctx.data.coaches.map((coach) => ({
        ...adminCoach(coach),
        athleteCount: store.athleteCount(ctx.data, coach.id),
      })),
    });
  });

  app.post('/api/admin/coaches/:id/draft', uploadDraft.single('file'), (req, res) => {
    const ctx = requireAdmin(req, res);
    if (!ctx) return;
    const coach = ctx.data.coaches.find((item) => item.id === req.params.id);
    if (!coach) return res.status(404).json({ error: 'مربی پیدا نشد' });
    if (!req.file) return res.status(400).json({ error: 'فایل رژیم را انتخاب کن' });
    const ext = safeExt(req.file.originalname, req.file.mimetype);
    if (!ext) return res.status(400).json({ error: 'فقط فایل متنی، PDF یا عکس' });
    const planName = String(req.body.planName || coach.planName || `رژیم ${coach.name}`).trim().slice(0, 80);
    fs.mkdirSync(DRAFT_DIR, { recursive: true });
    if (coach.draft?.file) {
      const old = draftPath(coach.draft.file);
      if (old && fs.existsSync(old)) fs.unlinkSync(old);
    }
    const filename = `${coach.id}-${Date.now()}${ext}`;
    fs.writeFileSync(path.join(DRAFT_DIR, filename), req.file.buffer);
    coach.draft = {
      file: filename,
      originalName: path.basename(String(req.file.originalname || 'plan' + ext)).slice(0, 120),
      mime: req.file.mimetype || '',
      planName,
      uploadedAt: Date.now(),
    };
    store.save(ctx.data);
    res.json({
      coach: { ...adminCoach(coach), athleteCount: store.athleteCount(ctx.data, coach.id) },
    });
  });

  app.get('/api/admin/coaches/:id/draft', (req, res) => {
    const ctx = requireAdmin(req, res);
    if (!ctx) return;
    const coach = ctx.data.coaches.find((item) => item.id === req.params.id);
    const full = coach?.draft?.file ? draftPath(coach.draft.file) : null;
    if (!full || !fs.existsSync(full)) return res.status(404).json({ error: 'پیش‌نویسی نیست' });
    res.sendFile(full);
  });

  app.post('/api/admin/coaches/:id/publish', (req, res) => {
    const ctx = requireAdmin(req, res);
    if (!ctx) return;
    const coach = ctx.data.coaches.find((item) => item.id === req.params.id);
    if (!coach) return res.status(404).json({ error: 'مربی پیدا نشد' });
    const full = coach.draft?.file ? draftPath(coach.draft.file) : null;
    if (!full || !fs.existsSync(full)) return res.status(400).json({ error: 'اول فایل را برای ممیزی بگذار' });
    const ext = path.extname(full).toLowerCase();
    fs.mkdirSync(PUBLIC_PLAN_DIR, { recursive: true });
    const publicName = `${coach.id}${ext}`;
    fs.copyFileSync(full, path.join(PUBLIC_PLAN_DIR, publicName));
    coach.planFile = `/assets/plans/${publicName}`;
    coach.planName = coach.draft.planName || coach.planName || `رژیم ${coach.name}`;
    coach.planPublished = true;
    store.save(ctx.data);
    res.json({
      coach: { ...adminCoach(coach), athleteCount: store.athleteCount(ctx.data, coach.id) },
    });
  });

  app.post('/api/admin/coaches/:id/unpublish', (req, res) => {
    const ctx = requireAdmin(req, res);
    if (!ctx) return;
    const coach = ctx.data.coaches.find((item) => item.id === req.params.id);
    if (!coach) return res.status(404).json({ error: 'مربی پیدا نشد' });
    coach.planPublished = false;
    store.save(ctx.data);
    res.json({
      coach: { ...adminCoach(coach), athleteCount: store.athleteCount(ctx.data, coach.id) },
    });
  });

  function setCoachMarketFlag(req, res, patch) {
    const ctx = requireAdmin(req, res);
    if (!ctx) return;
    const coach = ctx.data.coaches.find((item) => item.id === req.params.id);
    if (!coach) return res.status(404).json({ error: 'مربی پیدا نشد' });
    Object.assign(coach, patch(coach));
    store.save(ctx.data);
    res.json({
      coach: { ...adminCoach(coach), athleteCount: store.athleteCount(ctx.data, coach.id) },
    });
  }

  app.post('/api/admin/coaches/:id/approve', (req, res) => {
    setCoachMarketFlag(req, res, () => ({ approved: true, active: true }));
  });

  app.post('/api/admin/coaches/:id/unapprove', (req, res) => {
    setCoachMarketFlag(req, res, () => ({ approved: false, active: false }));
  });

  app.post('/api/admin/coaches/:id/activate', (req, res) => {
    const ctx = requireAdmin(req, res);
    if (!ctx) return;
    const coach = ctx.data.coaches.find((item) => item.id === req.params.id);
    if (!coach) return res.status(404).json({ error: 'مربی پیدا نشد' });
    if (!coachApproved(coach)) return res.status(409).json({ error: 'اول مربی را تأیید کن' });
    coach.active = true;
    store.save(ctx.data);
    res.json({
      coach: { ...adminCoach(coach), athleteCount: store.athleteCount(ctx.data, coach.id) },
    });
  });

  app.post('/api/admin/coaches/:id/deactivate', (req, res) => {
    setCoachMarketFlag(req, res, () => ({ active: false }));
  });

  function ratingSummary(data) {
    const ratings = Array.isArray(data.feedback?.ratings) ? data.feedback.ratings : [];
    const count = ratings.length;
    const avg = count
      ? Math.round((ratings.reduce((sum, item) => sum + Number(item.stars || 0), 0) / count) * 10) / 10
      : 0;
    const reviews = ratings
      .slice()
      .sort((a, b) => b.at - a.at)
      .filter((item) => String(item.text || '').trim())
      .map((item) => ({
        name: item.name || '',
        stars: item.stars,
        text: item.text,
        at: item.at,
      }));
    return { avg, count, reviews };
  }

  app.get('/api/ratings', (_req, res) => {
    res.json(ratingSummary(store.load()));
  });

  app.post('/api/feedback', (req, res) => {
    const kind = req.body?.kind === 'rate' ? 'rate' : 'bug';
    const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim().slice(0, 800);
    const page = String(req.body?.page || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    let ctx = authUser(req);
    if (!ctx && kind === 'rate') {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const data = store.load();
      const user = email ? data.users[email] : null;
      if (user) ctx = { data, user };
    }
    if (kind === 'rate' && !ctx) return res.status(401).json({ error: 'برای امتیاز وارد شو' });
    if (kind === 'bug' && text.length < 4) return res.status(400).json({ error: 'مشکل را کمی توضیح بده' });
    const stars = Math.round(Number(req.body?.stars));
    if (kind === 'rate' && (stars < 1 || stars > 5)) return res.status(400).json({ error: 'امتیاز را از ۱ تا ۵ انتخاب کن' });
    const data = ctx?.data || store.load();
    if (!data.feedback || typeof data.feedback !== 'object') data.feedback = { bugs: [], ratings: [] };
    if (!Array.isArray(data.feedback.bugs)) data.feedback.bugs = [];
    if (!Array.isArray(data.feedback.ratings)) data.feedback.ratings = [];
    const profile = ctx?.user?.profile && typeof ctx.user.profile === 'object' ? ctx.user.profile : {};
    const name = ctx
      ? ([profile.firstName || ctx.user.name, profile.lastName].filter(Boolean).join(' ').trim() || ctx.user.email)
      : 'مهمان';
    if (kind === 'bug') {
      data.feedback.bugs.push({
        id: `b-${Date.now()}`,
        userId: ctx?.user?.id || '',
        name,
        email: ctx?.user?.email || '',
        text,
        page,
        at: Date.now(),
      });
      data.feedback.bugs = data.feedback.bugs.slice(-200);
    } else {
      const entry = {
        userId: ctx.user.id,
        name,
        email: ctx.user.email,
        stars,
        text,
        at: Date.now(),
      };
      const mine = data.feedback.ratings.find((item) => item.userId === ctx.user.id);
      if (mine) Object.assign(mine, entry);
      else data.feedback.ratings.push(entry);
    }
    store.save(data);
    res.json({ ok: true, ...ratingSummary(data) });
  });

  app.get('/api/admin/feedback', (req, res) => {
    const ctx = requireAdmin(req, res);
    if (!ctx) return;
    const box = ctx.data.feedback && typeof ctx.data.feedback === 'object' ? ctx.data.feedback : {};
    const bugs = Array.isArray(box.bugs) ? box.bugs.slice().reverse() : [];
    const ratings = Array.isArray(box.ratings) ? box.ratings.slice().sort((a, b) => b.at - a.at) : [];
    const avg = ratings.length
      ? Math.round((ratings.reduce((sum, item) => sum + Number(item.stars || 0), 0) / ratings.length) * 10) / 10
      : 0;
    res.json({ bugs, ratings, avg, count: ratings.length });
  });

  app.get('/api/admin/panel', (req, res) => {
    const ctx = authUser(req);
    if (!ctx) return res.status(401).json({ error: 'وارد شو' });
    if (!store.isAdmin(ctx.user)) return res.status(403).json({ error: 'این صفحه فقط برای ادمین است' });
    const data = ctx.data;
    const box = data.feedback && typeof data.feedback === 'object' ? data.feedback : {};
    const bugs = Array.isArray(box.bugs) ? box.bugs.slice().sort((a, b) => (b.at || 0) - (a.at || 0)) : [];
    const ratings = Array.isArray(box.ratings) ? box.ratings.slice().sort((a, b) => (b.at || 0) - (a.at || 0)) : [];
    const avg = ratings.length
      ? Math.round((ratings.reduce((sum, item) => sum + Number(item.stars || 0), 0) / ratings.length) * 10) / 10
      : 0;
    const coachById = new Map((data.coaches || []).map((coach) => [coach.id, coach]));
    const coachReviews = [];
    (data.coaches || []).forEach((coach) => {
      (coach.reviews || []).forEach((item) => {
        coachReviews.push({
          coachId: coach.id,
          coachName: coach.name || '',
          name: item.name || '',
          stars: item.stars,
          text: item.text || '',
          at: item.at || 0,
        });
      });
    });
    coachReviews.sort((a, b) => (b.at || 0) - (a.at || 0));
    const athletes = Object.values(data.users || {})
      .filter((user) => user.role !== 'coach' && !store.isAdmin(user))
      .map((user) => {
        const profile = user.profile && typeof user.profile === 'object' ? user.profile : {};
        const name = [profile.firstName || user.name, profile.lastName].filter(Boolean).join(' ').trim()
          || user.name
          || user.email
          || '';
        const coach = user.coachId ? coachById.get(user.coachId) : null;
        return {
          id: user.id,
          name,
          email: user.email || '',
          phone: user.phone || '',
          coachId: user.coachId || null,
          coachName: coach?.name || '',
          planTaken: Boolean(user.planTaken),
          subscribed: Boolean(user.subscriptionUntil && user.subscriptionUntil > Date.now()),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'fa'));
    const coaches = (data.coaches || []).map((coach) => ({
      id: coach.id,
      name: coach.name || '',
      title: coach.title || '',
      email: coach.accountEmail || '',
      athleteCount: store.athleteCount(data, coach.id),
      live: isPlanLive(coach),
      approved: coachApproved(coach),
      active: coachActive(coach),
      reviewCount: Array.isArray(coach.reviews) ? coach.reviews.length : 0,
    })).sort((a, b) => a.name.localeCompare(b.name, 'fa'));
    res.json({
      bugs,
      ratings,
      avg,
      count: ratings.length,
      coachReviews,
      athletes,
      coaches,
    });
  });
}

module.exports = { mountPlatform };
