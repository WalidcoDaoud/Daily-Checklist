// =====================================================================
// Checklist Diário
// Tudo é salvo no localStorage do navegador. Estrutura (versão 2):
// {
//   version: 2,
//   settings: { lang, theme, weekStart, hideDone,
//               look: { style, accent, font, check, corners, density, celebration } },
//   groups:   [{ id, name }],
//   habits:   [{ id, name, emoji, color, groupId, days[], target, unit, note, archived,
//                createdAt (dia em que começa, pode ser no futuro), endAt (último dia ou null) }],
//   log:      { "AAAA-MM-DD": { habitId: número feito | "s" (pulado) } },
//   notes:    { "AAAA-MM-DD": "texto" }
// }
// =====================================================================

const STORAGE_KEY = "checklist-diario-v2";
const OLD_KEY = "checklist-diario-v1";

// Cores dos hábitos: tons de tinta (azul, musgo, ameixa, carmim, ferrugem, petróleo, ocre, grafite).
const COLORS = ["#2b4c7e", "#3f6b4f", "#6e4a8a", "#a8323e", "#b0602a", "#2a6f7a", "#9a7b22", "#555c6b"];
// Paleta da versão anterior: converte para a tinta equivalente, na mesma posição.
const OLD_TO_NEW = { "#2f9e6b": "#3f6b4f", "#3b7dd8": "#2b4c7e", "#8a5cd6": "#6e4a8a", "#d6587f": "#a8323e",
                     "#e07b39": "#b0602a", "#c9a227": "#9a7b22", "#2a9fb0": "#2a6f7a", "#7a776f": "#555c6b" };
// No estilo Clássico as tintas aparecem nas cores vivas originais (o que fica salvo não muda).
const NEW_TO_OLD = Object.fromEntries(Object.entries(OLD_TO_NEW).map(([o, n]) => [n, o]));
const shownColor = (hex) => (state.settings.look.style === "classic" && NEW_TO_OLD[hex]) || hex;
const EMOJIS = ["💧", "📚", "🏃", "🧘", "💪", "🥗", "😴", "✍️", "🎯", "🧠", "🦷", "💊",
                "🚶", "🎸", "🌱", "☀️", "🙏", "📵", "🧹", "💻", "🍎", "🛏️", "🚿", "❤️"];
// Visual: dois estilos prontos e as opções que cada pessoa pode ajustar.
const LOOK_PRESETS = {
  stamp:   { style: "stamp",   accent: null, font: "bricolage", check: "stamp",  corners: "soft", density: "comfortable", celebration: "stamp" },
  classic: { style: "classic", accent: null, font: "system",    check: "circle", corners: "soft", density: "comfortable", celebration: "confetti" },
};
const LOOK_OPTIONS = {
  font: ["bricolage", "system", "serif", "rounded"],
  check: ["stamp", "circle", "square"],
  corners: ["soft", "round", "square"],
  density: ["comfortable", "compact"],
  celebration: ["stamp", "confetti", "none"],
};
const FONTS = {
  bricolage: { css: '"Bricolage Grotesque", ui-sans-serif, system-ui, sans-serif' }, // já carregada no index.html
  system: { css: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  serif: { css: '"Literata", Georgia, "Times New Roman", serif',
           url: "https://fonts.googleapis.com/css2?family=Literata:opsz,wght@7..72,400..700&display=swap" },
  rounded: { css: '"Nunito", ui-rounded, system-ui, sans-serif',
             url: "https://fonts.googleapis.com/css2?family=Nunito:wght@400..800&display=swap" },
};
function normalizeLook(look, oldCelebrate) {
  const base = LOOK_PRESETS[look?.style] || LOOK_PRESETS.stamp;
  const out = { ...base, ...(look && typeof look === "object" ? look : {}) };
  out.style = base.style;
  for (const [key, opts] of Object.entries(LOOK_OPTIONS)) if (!opts.includes(out[key])) out[key] = base[key];
  if (out.accent && !/^#[0-9a-f]{6}$/i.test(out.accent)) out.accent = null;
  if (!look && oldCelebrate === false) out.celebration = "none"; // quem tinha desligado o confete
  return out;
}

// Dias da semana no idioma atual (0 = domingo). Textos ficam em i18n.js.
const wdShort = (d) => t("wd.short")[d];
const wdName = (d) => t("wd.name")[d];

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// ---------------------------------------------------------------------
// Datas
// ---------------------------------------------------------------------
function toKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fromKey(k) {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
}
const todayKey = () => toKey(new Date());
function shiftKey(k, days) {
  const d = fromKey(k);
  d.setDate(d.getDate() + days);
  return toKey(d);
}
const weekday = (k) => fromKey(k).getDay();
const daysBetween = (a, b) => Math.round((fromKey(b) - fromKey(a)) / 86400000);
function weekStartOf(k) {
  const diff = (weekday(k) - state.settings.weekStart + 7) % 7;
  return shiftKey(k, -diff);
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------------
// Estado e persistência
// ---------------------------------------------------------------------
function defaultState() {
  return {
    version: 2,
    settings: { lang: detectLang(), theme: "auto", weekStart: 1, hideDone: false, look: { ...LOOK_PRESETS.stamp } },
    groups: [],
    habits: [],
    log: {},
    notes: {},
  };
}
function habitDefaults() {
  return {
    emoji: "", color: COLORS[0], groupId: null, days: [], target: 1,
    unit: "", note: "", archived: false, createdAt: todayKey(), endAt: null,
  };
}
function normalize(d) {
  const s = defaultState();
  s.settings = { ...s.settings, ...(d.settings || {}) };
  s.settings.look = normalizeLook(d.settings?.look, d.settings?.celebrate);
  delete s.settings.celebrate; // substituído por look.celebration
  if (!I18N[s.settings.lang]) s.settings.lang = detectLang();
  s.groups = Array.isArray(d.groups) ? d.groups.filter((g) => g && g.id) : [];
  const groupIds = new Set(s.groups.map((g) => g.id));
  s.habits = (Array.isArray(d.habits) ? d.habits : []).filter((h) => h && h.id && h.name).map((h) => {
    const x = { ...habitDefaults(), ...h };
    x.days = Array.isArray(x.days) ? x.days.filter((n) => n >= 0 && n <= 6) : [];
    x.target = Math.max(1, Math.min(999, parseInt(x.target, 10) || 1));
    if (OLD_TO_NEW[String(x.color).toLowerCase()]) x.color = OLD_TO_NEW[String(x.color).toLowerCase()];
    const isDateKey = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (!isDateKey(x.createdAt)) x.createdAt = todayKey();
    if (!isDateKey(x.endAt) || x.endAt < x.createdAt) x.endAt = null;
    if (!groupIds.has(x.groupId)) x.groupId = null;
    return x;
  });
  s.log = d.log && typeof d.log === "object" ? d.log : {};
  s.notes = d.notes && typeof d.notes === "object" ? d.notes : {};
  return s;
}
// Converte o formato da primeira versão ({habits, log: {data: [ids]}}).
function migrateV1(old) {
  const s = defaultState();
  const dates = Object.keys(old.log || {}).sort();
  const first = dates[0] && dates[0] < todayKey() ? dates[0] : todayKey();
  s.habits = (old.habits || []).map((h, i) => ({
    ...habitDefaults(), id: h.id, name: h.name, createdAt: first, color: COLORS[i % COLORS.length],
  }));
  for (const [k, ids] of Object.entries(old.log || {})) {
    if (!Array.isArray(ids) || !ids.length) continue;
    s.log[k] = {};
    ids.forEach((id) => (s.log[k][id] = 1));
  }
  return s;
}
function isV1(d) {
  return d && Array.isArray(d.habits) && d.log && !d.version &&
    Object.values(d.log).every((v) => Array.isArray(v));
}
function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalize(JSON.parse(raw));
    const old = localStorage.getItem(OLD_KEY);
    if (old) {
      const parsed = JSON.parse(old);
      if (isV1(parsed)) { needsSave = true; return migrateV1(parsed); }
    }
  } catch {
    // Dados ilegíveis: guarda uma cópia antes de qualquer coisa, para não perder nada.
    if (raw) {
      try { localStorage.setItem(`${STORAGE_KEY}-corrompido-${Date.now()}`, raw); } catch {}
      loadProblem = true;
    }
  }
  return defaultState();
}
let needsSave = false, loadProblem = false;
let storageOk = true;
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    storageOk = true;
  } catch {
    if (storageOk) toast(t("toast.saveFail"));
    storageOk = false;
  }
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

let state = load();
if (needsSave) save(); // após migrar da versão 1, grava já no formato novo

// ---------------------------------------------------------------------
// Regras dos hábitos
// ---------------------------------------------------------------------
// O hábito vale de createdAt (início) até endAt (fim, opcional), nos dias da semana escolhidos.
const scheduledOn = (h, k) =>
  k >= h.createdAt && (!h.endAt || k <= h.endAt) && (!h.days.length || h.days.includes(weekday(k)));
const activeHabits = () => state.habits.filter((h) => !h.archived);
const habitsOn = (k) => activeHabits().filter((h) => scheduledOn(h, k));
const rawVal = (h, k) => state.log[k]?.[h.id];
const isSkipped = (h, k) => rawVal(h, k) === "s";
const countOf = (h, k) => (typeof rawVal(h, k) === "number" ? rawVal(h, k) : 0);
const isDone = (h, k) => countOf(h, k) >= h.target;

function setVal(h, k, v) {
  if (!state.log[k]) state.log[k] = {};
  if (v === 0 || v == null) delete state.log[k][h.id];
  else state.log[k][h.id] = v;
  if (!Object.keys(state.log[k]).length) delete state.log[k];
  save();
}
function dayStats(k) {
  const hs = habitsOn(k).filter((h) => !isSkipped(h, k));
  const done = hs.filter((h) => isDone(h, k)).length;
  return { total: hs.length, done, pct: hs.length ? done / hs.length : null };
}
const isPerfect = (k) => { const s = dayStats(k); return s.total > 0 && s.done === s.total; };
const earliestStart = () => activeHabits().reduce((m, h) => (h.createdAt < m ? h.createdAt : m), todayKey());

// Dias seguidos cumpridos. Dias não programados ou pulados não quebram a sequência.
// Se hoje ainda não foi feito, conta a partir de ontem (o dia ainda não acabou).
function currentStreak(h, upTo = todayKey()) {
  let k = upTo, n = 0;
  if (scheduledOn(h, k) && !isDone(h, k)) k = shiftKey(k, -1);
  while (k >= h.createdAt) {
    if (scheduledOn(h, k) && !isSkipped(h, k)) {
      if (isDone(h, k)) n++;
      else break;
    }
    k = shiftKey(k, -1);
  }
  return n;
}
function bestStreak(h) {
  const today = todayKey();
  let best = 0, run = 0;
  for (let k = h.createdAt; k <= today; k = shiftKey(k, 1)) {
    if (!scheduledOn(h, k) || isSkipped(h, k)) continue;
    if (isDone(h, k)) best = Math.max(best, ++run);
    else if (k !== today) run = 0;
  }
  return best;
}
// Percentual de dias cumpridos nos últimos N dias (hoje só conta se já foi feito).
function habitRate(h, n) {
  const today = todayKey();
  let total = 0, done = 0;
  for (let i = 0; i < n; i++) {
    const k = shiftKey(today, -i);
    if (k < h.createdAt) break;
    if (!scheduledOn(h, k) || isSkipped(h, k)) continue;
    if (k === today && !isDone(h, k)) continue;
    total++;
    if (isDone(h, k)) done++;
  }
  return total ? done / total : null;
}
function overallRate(n) {
  const today = todayKey(), start = earliestStart();
  let total = 0, done = 0;
  for (let i = 0; i < n; i++) {
    const k = shiftKey(today, -i);
    if (k < start) break;
    for (const h of habitsOn(k)) {
      if (isSkipped(h, k) || (k === today && !isDone(h, k))) continue;
      total++;
      if (isDone(h, k)) done++;
    }
  }
  return total ? done / total : null;
}
function perfectStreak() {
  let k = todayKey(), n = 0;
  const start = earliestStart();
  if (!isPerfect(k)) k = shiftKey(k, -1);
  while (k >= start) {
    const s = dayStats(k);
    if (s.total) {
      if (s.done === s.total) n++;
      else break;
    }
    k = shiftKey(k, -1);
  }
  return n;
}
function scheduleText(h) {
  if (!h.days.length || h.days.length === 7) return t("sched.everyDay");
  const d = [...h.days].sort((a, b) => ((a - state.settings.weekStart + 7) % 7) - ((b - state.settings.weekStart + 7) % 7));
  if (d.length === 5 && [1, 2, 3, 4, 5].every((x) => d.includes(x))) return t("sched.weekdays");
  if (d.length === 2 && d.includes(0) && d.includes(6)) return t("sched.weekend");
  return d.map(wdName).join(", ");
}
// Data curta no idioma atual ("1 de dez." / "Dec 1"); mostra o ano se não for o atual.
function fmtDate(k) {
  const d = fromKey(k);
  return d.toLocaleDateString(locale(), {
    day: "numeric", month: "short",
    year: d.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  });
}
// Período do hábito para listas: "começa 1 de dez.", "até 7 de dez.", "terminou 3 de nov."
function periodText(h) {
  const today = todayKey(), parts = [];
  if (h.createdAt > today) parts.push(t("period.starts", { date: fmtDate(h.createdAt) }));
  if (h.endAt) parts.push(t(h.endAt < today ? "period.ended" : "period.until", { date: fmtDate(h.endAt) }));
  return parts.join(", ");
}
const pctText = (p) => (p == null ? "—" : Math.round(p * 100) + "%");
const groupName = (id) => state.groups.find((g) => g.id === id)?.name || "";

// ---------------------------------------------------------------------
// Navegação por abas
// ---------------------------------------------------------------------
const VIEWS = ["hoje", "estatisticas", "habitos", "ajustes"];
let currentView = "hoje";
function route() {
  const v = location.hash.slice(1);
  currentView = VIEWS.includes(v) ? v : "hoje";
  if (currentView !== "hoje") reorderMode = false;
  $$(".view").forEach((s) => (s.hidden = s.dataset.view !== currentView));
  $$(".tabbar a").forEach((a) => a.classList.toggle("on", a.dataset.tab === currentView));
  render();
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

function render() {
  applyTheme();
  applyLang();
  if (currentView === "hoje") renderToday();
  if (currentView === "estatisticas") renderStats();
  if (currentView === "habitos") renderManage();
  if (currentView === "ajustes") renderSettings();
}

// ---------------------------------------------------------------------
// Tema
// ---------------------------------------------------------------------
function applyTheme() {
  const theme = state.settings.theme;
  if (theme === "auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
  applyLook();
}

// ---------------------------------------------------------------------
// Visual personalizado (estilo, cor, fonte, marcação, cantos, espaçamento)
// ---------------------------------------------------------------------
const isDarkNow = () =>
  state.settings.theme === "dark" || (state.settings.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);

// Texto sobre a cor de destaque: escuro em cores claras, branco nas escuras.
function onAccentFor(hex, lift) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => c * (1 - lift) + lift);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return lum > 0.45 ? "#1e2433" : "#ffffff";
}

function applyLook() {
  const look = state.settings.look, root = document.documentElement;
  root.dataset.style = look.style;
  root.dataset.check = look.check;
  root.dataset.corners = look.corners;
  root.dataset.density = look.density;
  const font = FONTS[look.font];
  if (font.url && !document.querySelector(`link[data-font="${look.font}"]`)) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = font.url;
    link.dataset.font = look.font;
    document.head.append(link);
  }
  root.style.setProperty("--font", font.css);
  if (look.accent) {
    root.style.setProperty("--accent", `color-mix(in oklab, ${look.accent} calc(100% - var(--hab-lift)), white)`);
    root.style.setProperty("--accent-soft", "color-mix(in srgb, var(--accent) 16%, var(--sheet))");
    root.style.setProperty("--on-accent", onAccentFor(look.accent, isDarkNow() ? 0.28 : 0));
  } else {
    ["--accent", "--accent-soft", "--on-accent"].forEach((p) => root.style.removeProperty(p));
  }
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => applyLook());

const lookIsCustomized = () => {
  const look = state.settings.look, base = LOOK_PRESETS[look.style];
  return Object.keys(base).some((k) => look[k] !== base[k]);
};
function setLook(key, value) {
  state.settings.look = normalizeLook({ ...state.settings.look, [key]: value });
  save();
  applyLook();
  renderSettings();
}

// ---------------------------------------------------------------------
// Idioma
// ---------------------------------------------------------------------
let appliedLang = null;
function applyLang() {
  if (appliedLang === state.settings.lang) return;
  setLang(state.settings.lang);
  applyStaticText();
  appliedLang = state.settings.lang;
}

// ---------------------------------------------------------------------
// HOJE
// ---------------------------------------------------------------------
let viewDate = todayKey();
let reorderMode = false; // modo "Reordenar" da aba Hoje
const CHECK_SVG = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

function renderToday() {
  const today = todayKey();
  const d = fromKey(viewDate);
  const diff = daysBetween(viewDate, today);
  // Destaque: o número do dia grande; ao lado, "Hoje"/"Ontem"/dia da semana e o mês.
  const weekdayName = cap(d.toLocaleDateString(locale(), { weekday: "long" }));
  const monthName = d.toLocaleDateString(locale(), {
    month: "long", year: d.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  });
  $("#dayNum").textContent = d.getDate();
  $("#dateTitle").textContent = diff === 0 ? t("today.title") : diff === 1 ? t("today.yesterday") : weekdayName;
  $("#dateSub").textContent = diff <= 1 ? `${weekdayName}, ${monthName}` : cap(monthName);
  $("#nextDay").disabled = viewDate >= today;
  $("#goToday").hidden = viewDate === today;

  renderWeekStrip();

  const hs = habitsOn(viewDate);
  if (hs.length < 2) reorderMode = false;
  $("#reorderToggle").hidden = hs.length < 2;
  $("#reorderToggle").textContent = reorderMode ? t("today.reorderDone") : t("today.reorder");
  $("#reorderHint").hidden = !reorderMode;
  const stats = dayStats(viewDate);
  const pct = stats.pct == null ? 0 : Math.round(stats.pct * 100);
  $("#progressText").textContent = stats.total ? t("today.progress", { done: stats.done, total: stats.total }) : "";
  $("#progressPct").textContent = stats.total ? `${pct}%` : "";
  $("#barFill").style.width = pct + "%";
  $(".progress").hidden = !stats.total;

  const perfect = isPerfect(viewDate);
  $("#completeBanner").hidden = !perfect;
  $("#completeBanner").classList.toggle("pressed", pressBanner);
  if (perfect) {
    const ps = perfectStreak();
    $("#completeSub").textContent = viewDate === today && ps > 1
      ? t("today.perfectStreak", { n: ps })
      : t("today.allDone");
  }

  // Lista agrupada
  const wrap = $("#todayList");
  wrap.innerHTML = "";
  const hide = state.settings.hideDone && !reorderMode;
  const sections = [...state.groups.map((g) => ({ id: g.id, name: g.name })), { id: null, name: t("group.others") }];
  const useHeaders = state.groups.length > 0;
  let shown = 0;
  for (const sec of sections) {
    const items = hs.filter((h) => h.groupId === sec.id);
    if (!items.length) continue;
    const visible = hide ? items.filter((h) => !isDone(h, viewDate)) : items;
    if (!visible.length) continue;
    if (useHeaders) {
      const title = el("div", "group-title");
      title.append(el("span", "", sec.name));
      const done = items.filter((h) => isDone(h, viewDate)).length;
      title.append(el("span", "", `${done}/${items.length}`));
      wrap.append(title);
    }
    const ul = el("ul", "list");
    visible.forEach((h) => ul.append(todayRow(h)));
    wrap.append(ul);
    shown += visible.length;
  }

  const empty = $("#todayEmpty");
  empty.innerHTML = "";
  if (!activeHabits().length) {
    empty.append(el("p", "", t("today.emptyNone1")));
    empty.append(el("p", "", t("today.emptyNone2")));
    const b = el("button", "btn primary", t("today.createHabit"));
    b.onclick = () => openHabitEditor();
    empty.append(b);
    empty.hidden = false;
  } else if (!hs.length) {
    empty.append(el("p", "", t("today.nothingScheduled")));
    empty.hidden = false;
  } else if (!shown) {
    empty.append(el("p", "", t("today.allHidden")));
    empty.hidden = false;
  } else empty.hidden = true;

  const note = $("#dayNote");
  if (document.activeElement !== note) note.value = state.notes[viewDate] || "";
}

function renderWeekStrip() {
  const strip = $("#weekStrip");
  strip.innerHTML = "";
  const start = weekStartOf(viewDate);
  const today = todayKey();
  for (let i = 0; i < 7; i++) {
    const k = shiftKey(start, i);
    const b = el("button");
    b.type = "button";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", k === viewDate);
    b.setAttribute("aria-label", fromKey(k).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" }));
    const s = dayStats(k);
    const p = k > today || s.pct == null ? 0 : Math.round(s.pct * 100);
    b.className = [k === viewDate && "sel", k === today && "is-today", p === 100 && "full"].filter(Boolean).join(" ");
    b.disabled = k > today;
    b.append(el("span", "wd", wdShort(weekday(k))));
    const ring = el("span", "ring");
    ring.style.setProperty("--p", p);
    ring.append(el("span", "", fromKey(k).getDate()));
    b.append(ring);
    b.onclick = () => { viewDate = k; renderToday(); };
    strip.append(b);
  }
}

// Linha simplificada do modo "Reordenar": só alça, ícone e nome.
function reorderRow(h) {
  const li = el("li", "row reorder");
  li.dataset.id = h.id;
  li.style.setProperty("--c", shownColor(h.color));
  li.append(makeHandle(h, li, () => habitsOn(viewDate).filter((x) => x.groupId === h.groupId), renderToday));
  if (h.emoji) li.append(el("span", "emoji", h.emoji));
  li.append(el("span", "name", h.name));
  return li;
}

function todayRow(h) {
  if (reorderMode) return reorderRow(h);
  const k = viewDate;
  const li = el("li", "row");
  li.dataset.id = h.id;
  li.style.setProperty("--c", shownColor(h.color));
  const done = isDone(h, k), skipped = isSkipped(h, k), c = countOf(h, k);
  li.classList.toggle("done", done);
  li.classList.toggle("skipped", skipped);

  const tick = el("button", "tick");
  tick.type = "button";
  tick.innerHTML = CHECK_SVG;
  tick.style.setProperty("--p", skipped ? 0 : Math.min(100, Math.round((c / h.target) * 100)));
  tick.setAttribute("aria-label", t(done ? "row.uncheck" : skipped ? "row.resume" : "row.check", { name: h.name }));
  if (h.id === justStamped) li.classList.add("pressed");
  tick.onclick = () => update(h, skipped ? 0 : done ? 0 : h.target);
  li.append(tick);

  const main = el("div", "row-main");
  const title = el("div", "row-title");
  if (h.emoji) title.append(el("span", "emoji", h.emoji));
  title.append(el("span", "name", h.name));
  main.append(title);
  const sub = [];
  if (skipped) sub.push(t("row.skipped"));
  else if (h.target > 1) sub.push(`${c}/${h.target}${h.unit ? " " + h.unit : ""}`);
  if (h.note) sub.push(h.note);
  if (sub.length) main.append(el("div", "row-sub", sub.join(", ")));
  main.onclick = () => {
    if (skipped) return openRowMenu(h);
    if (h.target > 1) update(h, c >= h.target ? 0 : c + 1);
    else update(h, done ? 0 : 1);
  };
  li.append(main);

  if (h.target > 1 && !skipped) {
    const counter = el("div", "counter");
    const minus = el("button", "", "−");
    minus.type = "button";
    minus.disabled = c <= 0;
    minus.setAttribute("aria-label", t("row.decrease"));
    minus.onclick = () => update(h, Math.max(0, c - 1));
    const plus = el("button", "", "+");
    plus.type = "button";
    plus.setAttribute("aria-label", t("row.increase"));
    plus.onclick = () => update(h, Math.min(999, c + 1));
    counter.append(minus, plus);
    li.append(counter);
  }

  const st = currentStreak(h, k);
  const streak = el("span", "streak");
  if (st >= 2) {
    streak.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2.2-4.6.3 1.6 1.1 2.6 2.3 3C11 9 11 6 12 3z"/></svg>';
    streak.append(String(st));
  }
  streak.title = t("row.streak");
  li.append(streak);

  const more = el("button", "icon-btn", "⋯");
  more.type = "button";
  more.setAttribute("aria-label", t("row.options", { name: h.name }));
  more.onclick = () => openRowMenu(h);
  li.append(more);
  return li;
}

// Carimbo: o hábito que acabou de ser concluído ganha a animação de carimbo,
// e o dia que acabou de ficar completo ganha o carimbo cinábrio.
let justStamped = null, pressBanner = false;
function update(h, value) {
  const before = isDone(h, viewDate);
  setVal(h, viewDate, value);
  if (!before && isDone(h, viewDate)) justStamped = h.id;
  afterCheck();
}

let wasPerfect = false;
function afterCheck() {
  const nowPerfect = isPerfect(viewDate);
  const justCompleted = nowPerfect && !wasPerfect;
  const celebration = state.settings.look.celebration;
  pressBanner = justCompleted && celebration === "stamp";
  if (justCompleted && celebration === "confetti") confetti();
  wasPerfect = nowPerfect;
  renderToday();
  justStamped = null;
  pressBanner = false;
}

function openRowMenu(h) {
  const k = viewDate;
  const items = [];
  if (isSkipped(h, k)) items.push([t("menu.resume"), () => setVal(h, k, 0)]);
  else items.push([t("menu.skip"), () => setVal(h, k, "s")]);
  if (h.target > 1 && !isSkipped(h, k)) {
    items.push([t("menu.complete"), () => setVal(h, k, h.target)]);
    items.push([t("menu.reset"), () => setVal(h, k, 0)]);
  }
  items.push([t("menu.edit"), () => openHabitEditor(h)]);
  items.push([t("menu.stats"), () => { location.hash = "#estatisticas"; setTimeout(() => document.getElementById("hs-" + h.id)?.scrollIntoView({ block: "center" }), 50); }]);
  showActions(`${h.emoji ? h.emoji + " " : ""}${h.name}`, items, afterCheck);
}

function showActions(title, items, after) {
  const dlg = $("#actionDialog");
  $("#actionTitle").textContent = title;
  const list = $("#actionList");
  list.innerHTML = "";
  for (const [label, fn] of items) {
    const b = el("button", "btn block", label);
    b.onclick = () => { dlg.close(); fn(); after && after(); };
    list.append(b);
  }
  dlg.showModal();
}

$("#prevDay").onclick = () => { viewDate = shiftKey(viewDate, -1); wasPerfect = isPerfect(viewDate); renderToday(); };
$("#nextDay").onclick = () => {
  if (viewDate < todayKey()) { viewDate = shiftKey(viewDate, 1); wasPerfect = isPerfect(viewDate); renderToday(); }
};
$("#goToday").onclick = () => { viewDate = todayKey(); wasPerfect = isPerfect(viewDate); renderToday(); };
$("#reorderToggle").onclick = () => {
  reorderMode = !reorderMode;
  renderToday();
  if (!reorderMode) toast(t("toast.orderSaved"));
};

// Abre o editor completo, aproveitando o que já foi digitado no campo rápido.
$("#quickDetails").onclick = () => {
  openHabitEditor(null, $("#quickInput").value.trim());
};
$("#quickAdd").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("#quickInput").value.trim();
  if (!name) return;
  state.habits.push({
    ...habitDefaults(), id: uid(), name,
    color: COLORS[state.habits.length % COLORS.length],
    createdAt: viewDate < todayKey() ? viewDate : todayKey(),
  });
  $("#quickInput").value = "";
  save();
  renderToday();
  toast(t("toast.added", { name }), t("toast.details"), () => openHabitEditor(state.habits[state.habits.length - 1]));
});

let noteTimer, pendingNote = null;
function flushNote() {
  clearTimeout(noteTimer);
  if (!pendingNote) return;
  const { k, v } = pendingNote;
  pendingNote = null;
  if (v.trim()) state.notes[k] = v;
  else delete state.notes[k];
  save();
}
$("#dayNote").addEventListener("input", (e) => {
  clearTimeout(noteTimer);
  pendingNote = { k: viewDate, v: e.target.value };
  noteTimer = setTimeout(flushNote, 400);
});
$("#dayNote").addEventListener("blur", flushNote);
window.addEventListener("pagehide", flushNote);

// ---------------------------------------------------------------------
// ESTATÍSTICAS
// ---------------------------------------------------------------------
let calMonth = todayKey().slice(0, 7); // "AAAA-MM"

function level(p) {
  if (p == null) return "";
  if (p === 0) return "lv0";
  if (p < 0.4) return "lv1";
  if (p < 0.75) return "lv2";
  if (p < 1) return "lv3";
  return "lv4";
}

function renderStats() {
  const today = todayKey();
  const cards = $("#statCards");
  cards.innerHTML = "";
  const s = dayStats(today);
  const data = [
    [s.total ? `${s.done}/${s.total}` : "—", t("stats.today")],
    [`${perfectStreak()}`, t("stats.perfect")],
    [pctText(overallRate(7)), t("stats.last7")],
    [pctText(overallRate(30)), t("stats.last30")],
  ];
  for (const [v, k] of data) {
    const c = el("div", "card");
    c.append(el("div", "v", v), el("div", "k", k));
    cards.append(c);
  }

  // Calendário do mês
  const [y, m] = calMonth.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  $("#monthTitle").textContent = cap(first.toLocaleDateString(locale(), { month: "long", year: "numeric" }));
  $("#nextMonth").disabled = calMonth >= today.slice(0, 7);
  const cal = $("#calendar");
  cal.innerHTML = "";
  for (let i = 0; i < 7; i++) cal.append(el("div", "wdh", wdName((i + state.settings.weekStart) % 7)));
  const pad = (first.getDay() - state.settings.weekStart + 7) % 7;
  for (let i = 0; i < pad; i++) cal.append(el("span"));
  const daysInMonth = new Date(y, m, 0).getDate();
  for (let d = 1; d <= daysInMonth; d++) {
    const k = toKey(new Date(y, m - 1, d));
    const b = el("button", "", d);
    b.type = "button";
    if (k > today) b.disabled = true;
    else {
      const ds = dayStats(k);
      const lv = level(ds.pct);
      if (lv) b.classList.add(lv);
      b.title = ds.total ? t("stats.dayOf", { done: ds.done, total: ds.total }) : t("stats.nothing");
      b.onclick = () => { viewDate = k; wasPerfect = isPerfect(k); location.hash = "#hoje"; };
    }
    if (k === today) b.classList.add("today");
    cal.append(b);
  }

  // Por hábito
  const box = $("#habitStats");
  box.innerHTML = "";
  const hs = activeHabits();
  if (!hs.length) {
    box.append(el("div", "empty", t("stats.empty")));
    return;
  }
  const WEEKS = 18;
  const gridStart = shiftKey(weekStartOf(today), -7 * (WEEKS - 1));
  for (const h of hs) {
    const p = el("div", "panel hstat");
    p.id = "hs-" + h.id;
    p.style.setProperty("--c", shownColor(h.color));
    const head = el("div", "hstat-head");
    if (h.emoji) head.append(el("span", "emoji", h.emoji));
    head.append(el("span", "name", h.name));
    head.append(el("span", "muted", [scheduleText(h), periodText(h)].filter(Boolean).join(", ")));
    p.append(head);

    const nums = el("div", "hstat-nums");
    const cur = currentStreak(h);
    for (const [v, k] of [[cur, t("stats.current")], [bestStreak(h), t("stats.best")], [pctText(habitRate(h, 30)), t("stats.last30")]]) {
      const d = el("div");
      d.append(el("b", "", v), el("span", "", k));
      nums.append(d);
    }
    p.append(nums);

    const heat = el("div", "heat");
    for (let i = 0; i < WEEKS * 7; i++) {
      const k = shiftKey(gridStart, i);
      const c = el("i");
      let cls, tip = fromKey(k).toLocaleDateString(locale(), { day: "numeric", month: "short" });
      if (k > today) cls = "future";
      else if (k < h.createdAt) cls = "";
      else if (!scheduledOn(h, k)) cls = "off";
      else if (isSkipped(h, k)) { cls = "skip"; tip += ": " + t("heat.skipped"); }
      else if (isDone(h, k)) { cls = "done"; tip += ": " + t("heat.done"); }
      else if (countOf(h, k) > 0) { cls = "part"; tip += `: ${countOf(h, k)}/${h.target}`; }
      else { cls = "miss"; tip += ": " + t(k === today ? "heat.pending" : "heat.missed"); }
      c.className = cls;
      c.title = tip;
      heat.append(c);
    }
    p.append(heat);
    const lg = el("div", "heat-legend");
    const legendItem = (cls, key) => { const s = el("span"); s.append(el("i", cls), t(key)); return s; };
    lg.append(legendItem("done", "heat.done"));
    if (h.target > 1) lg.append(legendItem("part", "heat.partial"));
    lg.append(legendItem("miss", "heat.missed"), legendItem("skip", "heat.skipped"));
    p.append(lg);
    box.append(p);
  }
}
$("#prevMonth").onclick = () => {
  const [y, m] = calMonth.split("-").map(Number);
  calMonth = toKey(new Date(y, m - 2, 1)).slice(0, 7);
  renderStats();
};
$("#nextMonth").onclick = () => {
  const [y, m] = calMonth.split("-").map(Number);
  const next = toKey(new Date(y, m, 1)).slice(0, 7);
  if (next <= todayKey().slice(0, 7)) { calMonth = next; renderStats(); }
};

// ---------------------------------------------------------------------
// HÁBITOS (gerenciar)
// ---------------------------------------------------------------------
function renderManage() {
  const wrap = $("#manageList");
  wrap.innerHTML = "";
  const active = activeHabits();
  const sections = [...state.groups.map((g) => ({ id: g.id, name: g.name, real: true })), { id: null, name: t("group.none"), real: false }];
  sections.forEach((sec, idx) => {
    const items = active.filter((h) => h.groupId === sec.id);
    if (!sec.real && !items.length && state.groups.length) return;
    const block = el("div", "group-block");
    if (state.groups.length) {
      const head = el("div", "group-head");
      const h2 = el("h2", "", sec.name);
      h2.append(el("span", "count", String(items.length)));
      head.append(h2);
      if (sec.real) {
        const g = state.groups.find((x) => x.id === sec.id);
        const up = iconBtn("↑", t("group.up"), () => moveGroup(idx, idx - 1));
        up.disabled = idx === 0;
        const down = iconBtn("↓", t("group.down"), () => moveGroup(idx, idx + 1));
        down.disabled = idx === state.groups.length - 1;
        head.append(up, down, iconBtn("✎", t("group.rename"), () => renameGroup(g)), iconBtn("✕", t("group.delete"), () => deleteGroup(g)));
      }
      block.append(head);
    }
    const ul = el("ul", "manage-list");
    ul.dataset.group = sec.id ?? "";
    items.forEach((h) => ul.append(manageRow(h)));
    block.append(ul);
    wrap.append(block);
  });
  $("#manageEmpty").hidden = active.length > 0 || state.groups.length > 0;

  const arch = state.habits.filter((h) => h.archived);
  $("#archivedBox").hidden = !arch.length;
  $("#archivedCount").textContent = `(${arch.length})`;
  const al = $("#archivedList");
  al.innerHTML = "";
  for (const h of arch) {
    const li = el("li", "mrow");
    li.style.setProperty("--c", shownColor(h.color));
    li.append(el("span", "ink-dot"));
    if (h.emoji) li.append(el("span", "emoji", h.emoji));
    const info = el("div", "info");
    info.append(el("div", "name", h.name));
    li.append(info);
    const r = el("button", "btn", t("habits.restore"));
    r.onclick = () => { h.archived = false; save(); renderManage(); toast(t("toast.restored", { name: h.name })); };
    li.append(r, iconBtn("✕", t("habits.deleteForever"), () => deleteHabit(h)));
    al.append(li);
  }
}
function iconBtn(txt, label, fn) {
  const b = el("button", "icon-btn", txt);
  b.type = "button";
  b.setAttribute("aria-label", label);
  b.title = label;
  b.onclick = fn;
  return b;
}
function manageRow(h) {
  const li = el("li", "mrow");
  li.dataset.id = h.id;
  li.style.setProperty("--c", shownColor(h.color));
  li.append(makeHandle(h, li, () => state.habits.filter((x) => x.groupId === h.groupId && !x.archived), renderManage));
  li.append(el("span", "ink-dot"));
  if (h.emoji) li.append(el("span", "emoji", h.emoji));
  const info = el("div", "info");
  info.append(el("div", "name", h.name));
  const meta = [scheduleText(h)];
  if (h.target > 1) meta.push(t("habits.goal", { n: h.target }) + (h.unit ? " " + h.unit : ""));
  if (periodText(h)) meta.push(periodText(h));
  info.append(el("div", "meta", meta.join(", ")));
  info.onclick = () => openHabitEditor(h);
  li.append(info);
  li.append(iconBtn("✎", t("common.edit"), () => openHabitEditor(h)));
  return li;
}
// ---------------------------------------------------------------------
// Reordenar (usado na aba Hoje e na aba Hábitos)
// ---------------------------------------------------------------------

// Aplica a nova ordem aos hábitos listados. Os que não estão na lista
// (de outros dias da semana, arquivados...) continuam exatamente onde estavam.
function applyOrder(ids) {
  const set = new Set(ids);
  const byId = new Map(state.habits.map((h) => [h.id, h]));
  const slots = [];
  state.habits.forEach((h, i) => { if (set.has(h.id)) slots.push(i); });
  const next = [...state.habits];
  ids.forEach((id, n) => { next[slots[n]] = byId.get(id); });
  state.habits = next;
  save();
}

// Alça ⋮⋮: arrastar com mouse/dedo ou usar as setas ↑ ↓ do teclado.
// pool(): hábitos da mesma lista, na ordem exibida. rerender(): redesenha a tela.
function makeHandle(h, li, pool, rerender) {
  const handle = el("button", "handle", "⋮⋮");
  handle.type = "button";
  handle.setAttribute("aria-label", t("handle.label", { name: h.name }));
  handle.addEventListener("pointerdown", (e) => startDrag(e, li, () => {
    applyOrder([...li.parentElement.querySelectorAll("li[data-id]")].map((x) => x.dataset.id));
    rerender();
  }));
  handle.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const list = pool(), i = list.indexOf(h), j = i + (e.key === "ArrowUp" ? -1 : 1);
    if (i < 0 || j < 0 || j >= list.length) return;
    const ids = list.map((x) => x.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    applyOrder(ids);
    rerender();
    $(`.view:not([hidden]) li[data-id="${h.id}"] .handle`)?.focus();
  });
  return handle;
}

// Arrastar para reordenar (mouse e toque), dentro da mesma lista.
function startDrag(e, li, onDrop) {
  if (e.button > 0) return;
  e.preventDefault();
  const list = li.parentElement;
  li.classList.add("dragging");
  const r0 = li.getBoundingClientRect();
  const grabOffset = e.clientY - (r0.top + r0.height / 2);
  let naturalTop = r0.top;

  const onMove = (ev) => {
    const center = ev.clientY - grabOffset;
    const siblings = [...list.children].filter((x) => x !== li);
    const next = siblings.find((sib) => {
      const r = sib.getBoundingClientRect();
      return center < r.top + r.height / 2;
    });
    if (next ? li.nextElementSibling !== next : list.lastElementChild !== li) {
      next ? list.insertBefore(li, next) : list.appendChild(li);
      li.style.transform = "";
      naturalTop = li.getBoundingClientRect().top;
    }
    li.style.transform = `translateY(${center - r0.height / 2 - naturalTop}px)`;
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    onDrop();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}

function moveGroup(from, to) {
  if (to < 0 || to >= state.groups.length) return;
  const [g] = state.groups.splice(from, 1);
  state.groups.splice(to, 0, g);
  save();
  renderManage();
}
async function newGroup() {
  const name = await ask({ title: t("group.newTitle"), text: t("group.newText"), input: "", ok: t("common.create") });
  if (!name) return null;
  const g = { id: uid(), name };
  state.groups.push(g);
  save();
  return g;
}
async function renameGroup(g) {
  const name = await ask({ title: t("group.renameTitle"), input: g.name, ok: t("common.save") });
  if (name) { g.name = name; save(); renderManage(); }
}
async function deleteGroup(g) {
  const ok = await ask({ title: t("group.deleteTitle", { name: g.name }), text: t("group.deleteText"), ok: t("common.delete"), danger: true });
  if (!ok) return;
  state.groups = state.groups.filter((x) => x.id !== g.id);
  state.habits.forEach((h) => { if (h.groupId === g.id) h.groupId = null; });
  save();
  renderManage();
}
$("#newGroupBtn").onclick = async () => { if (await newGroup()) renderManage(); };
$("#newHabitBtn").onclick = () => openHabitEditor();

// ---------------------------------------------------------------------
// Editor de hábito
// ---------------------------------------------------------------------
let editing = null; // hábito sendo editado (null = novo)
let draft = null;

function openHabitEditor(h = null, presetName = "") {
  editing = h;
  draft = h ? { ...h, days: [...h.days] } : { ...habitDefaults(), name: presetName, color: COLORS[state.habits.length % COLORS.length] };
  $("#habitDialogTitle").textContent = h ? t("ed.edit") : t("ed.new");
  $("#editOnlyActions").hidden = !h;
  $("#fName").value = draft.name || "";
  $("#fEmoji").value = draft.emoji;
  $("#fTarget").value = draft.target;
  $("#fUnit").value = draft.unit;
  $("#fNote").value = draft.note;
  $("#fStart").value = draft.createdAt;
  $("#fEnd").value = draft.endAt || "";
  syncDateFields();
  fillGroupSelect(draft.groupId);
  renderEditorBits();
  $("#habitDialog").showModal();
  if (!h) setTimeout(() => $("#fName").focus(), 50);
}
function fillGroupSelect(selected) {
  const sel = $("#fGroup");
  sel.innerHTML = "";
  const opt = (v, t) => { const o = el("option", "", t); o.value = v; return o; };
  sel.append(opt("", t("group.none")));
  state.groups.forEach((g) => sel.append(opt(g.id, g.name)));
  sel.append(opt("__new", t("ed.newGroupOption")));
  sel.value = selected || "";
}
function renderEditorBits() {
  $("#emojiPreview").textContent = draft.emoji || "＋";
  const grid = $("#emojiGrid");
  grid.innerHTML = "";
  for (const e of EMOJIS) {
    const b = el("button", e === draft.emoji ? "on" : "", e);
    b.type = "button";
    b.onclick = () => { draft.emoji = draft.emoji === e ? "" : e; $("#fEmoji").value = draft.emoji; renderEditorBits(); };
    grid.append(b);
  }
  const sw = $("#colorSwatches");
  sw.innerHTML = "";
  for (const c of COLORS) {
    const b = el("button", c === draft.color ? "on" : "");
    b.type = "button";
    b.style.setProperty("--s", shownColor(c));
    b.setAttribute("aria-label", t("ed.colorLabel", { c }));
    b.onclick = () => { draft.color = c; renderEditorBits(); };
    sw.append(b);
  }
  const chips = $("#dayChips");
  chips.innerHTML = "";
  for (let i = 0; i < 7; i++) {
    const d = (i + state.settings.weekStart) % 7;
    const on = !draft.days.length || draft.days.includes(d);
    const b = el("button", on ? "on" : "", wdName(d));
    b.type = "button";
    b.setAttribute("aria-pressed", on);
    b.onclick = () => {
      let days = draft.days.length ? [...draft.days] : [0, 1, 2, 3, 4, 5, 6];
      days = days.includes(d) ? days.filter((x) => x !== d) : [...days, d];
      if (!days.length) return toast(t("toast.pickDay"));
      draft.days = days.length === 7 ? [] : days.sort();
      renderEditorBits();
    };
    chips.append(b);
  }
}
$("#emojiPreview").onclick = () => $("#fEmoji").focus();
$("#fEmoji").addEventListener("input", (e) => { draft.emoji = e.target.value.trim(); renderEditorBits(); });
$$(".chip-shortcuts [data-days]").forEach((b) => (b.onclick = () => {
  draft.days = { all: [], weekdays: [1, 2, 3, 4, 5], weekend: [0, 6] }[b.dataset.days];
  renderEditorBits();
}));

// Datas de início e fim: o fim nunca pode ser antes do início, e um resumo
// explica quando o hábito vai aparecer no checklist.
function syncDateFields() {
  const start = $("#fStart").value || todayKey();
  const end = $("#fEnd");
  end.min = start;
  if (end.value && end.value < start) end.value = "";
  const today = todayKey();
  let hint;
  if (end.value) hint = t("period.hintRange", { start: fmtDate(start), end: fmtDate(end.value) });
  else if (start > today) hint = t("period.hintFrom", { start: fmtDate(start) });
  else if (start < today) hint = t("period.hintSince", { start: fmtDate(start) });
  else hint = t("period.hintToday");
  $("#dateHint").textContent = hint;
}
$("#fStart").addEventListener("input", syncDateFields);
$("#fEnd").addEventListener("input", syncDateFields);
$$(".chip-shortcuts [data-start]").forEach((b) => (b.onclick = () => {
  const today = todayKey();
  // "Semana que vem" = primeiro dia da próxima semana (segue o ajuste domingo/segunda).
  const value = {
    today,
    tomorrow: shiftKey(today, 1),
    nextWeek: shiftKey(weekStartOf(today), 7),
  }[b.dataset.start];
  // Mantém a mesma duração se já havia uma data de fim.
  const oldStart = $("#fStart").value, oldEnd = $("#fEnd").value;
  $("#fStart").value = value;
  if (oldStart && oldEnd) $("#fEnd").value = shiftKey(value, daysBetween(oldStart, oldEnd));
  syncDateFields();
}));
$$(".chip-shortcuts [data-end]").forEach((b) => (b.onclick = () => {
  const start = $("#fStart").value || todayKey();
  $("#fEnd").value = { none: "", week: shiftKey(start, 6), month: shiftKey(start, 29) }[b.dataset.end];
  syncDateFields();
}));
$("#fGroup").addEventListener("change", async (e) => {
  if (e.target.value !== "__new") return;
  const g = await newGroup();
  fillGroupSelect(g ? g.id : draft.groupId);
});
$$("#habitDialog [data-close]").forEach((b) => (b.onclick = () => $("#habitDialog").close()));
$$("#actionDialog [data-close]").forEach((b) => (b.onclick = () => $("#actionDialog").close()));

$("#habitForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("#fName").value.trim();
  if (!name) return $("#fName").focus();
  const g = $("#fGroup").value;
  const start = $("#fStart").value || draft.createdAt;
  const end = $("#fEnd").value || null;
  if (end && end < start) return toast(t("toast.endBeforeStart"));
  Object.assign(draft, {
    name,
    emoji: $("#fEmoji").value.trim(),
    groupId: g && g !== "__new" ? g : null,
    target: Math.max(1, Math.min(999, parseInt($("#fTarget").value, 10) || 1)),
    unit: $("#fUnit").value.trim(),
    note: $("#fNote").value.trim(),
    createdAt: start,
    endAt: end,
  });
  if (editing) Object.assign(editing, draft);
  else {
    state.habits.push({ ...draft, id: uid() });
    $("#quickInput").value = "";
  }
  save();
  $("#habitDialog").close();
  toast(editing ? t("toast.updated") : t("toast.created", { name }));
  render();
});
$("#archiveHabitBtn").onclick = () => {
  const h = editing;
  h.archived = true;
  save();
  $("#habitDialog").close();
  render();
  toast(t("toast.archived", { name: h.name }), t("common.undo"), () => { h.archived = false; save(); render(); });
};
$("#deleteHabitBtn").onclick = () => { $("#habitDialog").close(); deleteHabit(editing); };

function deleteHabit(h) {
  // Guarda tudo para permitir desfazer.
  const index = state.habits.indexOf(h);
  const removedLog = {};
  for (const [k, day] of Object.entries(state.log)) {
    if (h.id in day) { removedLog[k] = day[h.id]; delete day[h.id]; if (!Object.keys(day).length) delete state.log[k]; }
  }
  state.habits.splice(index, 1);
  save();
  render();
  toast(t("toast.deleted", { name: h.name }), t("common.undo"), () => {
    state.habits.splice(index, 0, h);
    for (const [k, v] of Object.entries(removedLog)) (state.log[k] ||= {})[h.id] = v;
    save();
    render();
  });
}

// ---------------------------------------------------------------------
// AJUSTES
// ---------------------------------------------------------------------
function renderSettings() {
  $$("#langSeg button").forEach((b) => b.classList.toggle("on", b.dataset.value === state.settings.lang));
  $$("#themeSeg button").forEach((b) => b.classList.toggle("on", b.dataset.value === state.settings.theme));
  $$("#weekSeg button").forEach((b) => b.classList.toggle("on", +b.dataset.value === state.settings.weekStart));
  $("#setHideDone").checked = state.settings.hideDone;
  renderLookPanel();
  const days = Object.keys(state.log).length;
  $("#storageInfo").textContent = t("set.storageInfo", { h: state.habits.length, d: days });
  $("#installPanel").hidden = !installEvent;
}
$$("#langSeg button").forEach((b) => (b.onclick = () => { state.settings.lang = b.dataset.value; save(); render(); }));
$$("#themeSeg button").forEach((b) => (b.onclick = () => { state.settings.theme = b.dataset.value; save(); render(); }));
$$("#weekSeg button").forEach((b) => (b.onclick = () => { state.settings.weekStart = +b.dataset.value; save(); render(); }));
$("#setHideDone").onchange = (e) => { state.settings.hideDone = e.target.checked; save(); };

// Painel "Visual"
function renderLookPanel() {
  const look = state.settings.look;
  $$("#styleTiles button").forEach((b) => {
    b.classList.toggle("on", b.dataset.value === look.style);
    b.setAttribute("aria-pressed", b.dataset.value === look.style);
  });
  $("#lookCustomized").hidden = !lookIsCustomized();
  $$("#lookPanel .segmented[data-key]").forEach((seg) =>
    seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", look[seg.dataset.key] === b.dataset.value)));

  const fontSel = $("#fontSelect");
  fontSel.innerHTML = "";
  for (const f of LOOK_OPTIONS.font) {
    const o = el("option", "", t("font." + f));
    o.value = f;
    fontSel.append(o);
  }
  fontSel.value = look.font;

  // Cores: "padrão do estilo", as 8 tintas e uma cor livre.
  const row = $("#accentRow");
  row.innerHTML = "";
  const auto = el("button", "accent-auto" + (!look.accent ? " on" : ""));
  auto.type = "button";
  auto.title = t("look.accentAuto");
  auto.setAttribute("aria-label", t("look.accentAuto"));
  auto.onclick = () => setLook("accent", null);
  row.append(auto);
  for (const c of COLORS) {
    const b = el("button", look.accent === c ? "on" : "");
    b.type = "button";
    b.style.setProperty("--s", c);
    b.setAttribute("aria-label", t("ed.colorLabel", { c }));
    b.onclick = () => setLook("accent", c);
    row.append(b);
  }
  const custom = el("label", "accent-custom" + (look.accent && !COLORS.includes(look.accent) ? " on" : ""));
  custom.title = t("look.accentCustom");
  const input = el("input");
  input.type = "color";
  input.value = look.accent || "#2b4c7e";
  input.setAttribute("aria-label", t("look.accentCustom"));
  input.onchange = () => setLook("accent", input.value);
  custom.style.setProperty("--s", look.accent && !COLORS.includes(look.accent) ? look.accent : "transparent");
  custom.append(input);
  row.append(custom);

  renderLookPreview();
}

// Prévia ao vivo: um hábito feito e um a fazer, desenhados como na aba Hoje.
function renderLookPreview() {
  const ul = $("#lookPreview");
  ul.innerHTML = "";
  [[true, "look.preview1", "#3f6b4f", "🧘"], [false, "look.preview2", "#2b4c7e", "📚"]].forEach(([done, key, color, emoji]) => {
    const li = el("li", "row" + (done ? " done" : ""));
    li.style.setProperty("--c", shownColor(color));
    const tick = el("span", "tick");
    tick.innerHTML = CHECK_SVG;
    tick.style.setProperty("--p", done ? 100 : 0);
    li.append(tick);
    const main = el("div", "row-main");
    const title = el("div", "row-title");
    title.append(el("span", "emoji", emoji), el("span", "name", t(key)));
    main.append(title);
    li.append(main);
    ul.append(li);
  });
}

$$("#styleTiles button").forEach((b) => (b.onclick = () => {
  state.settings.look = { ...LOOK_PRESETS[b.dataset.value] };
  save();
  applyLook();
  renderSettings();
}));
$("#lookReset").onclick = () => {
  state.settings.look = { ...LOOK_PRESETS[state.settings.look.style] };
  save();
  applyLook();
  renderSettings();
  toast(t("toast.lookReset"));
};
$$("#lookPanel .segmented[data-key]").forEach((seg) =>
  seg.querySelectorAll("button").forEach((b) => (b.onclick = () => setLook(seg.dataset.key, b.dataset.value))));
$("#fontSelect").onchange = (e) => setLook("font", e.target.value);

function download(name, content, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("#exportJson").onclick = () => {
  download(`checklist-backup-${todayKey()}.json`, JSON.stringify(state, null, 2), "application/json");
  toast(t("toast.backupExported"));
};
$("#exportCsv").onclick = () => {
  const hs = state.habits;
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [[t("csv.date"), ...hs.map((h) => h.name), t("csv.note")].map(esc).join(";")];
  const dates = [...new Set([...Object.keys(state.log), ...Object.keys(state.notes)])].sort();
  for (const k of dates) {
    const cells = hs.map((h) => {
      if (!scheduledOn(h, k)) return "";
      const v = rawVal(h, k);
      if (v === "s") return t("csv.skipped");
      if (h.target > 1) return `${countOf(h, k)}/${h.target}`;
      return isDone(h, k) ? t("csv.yes") : t("csv.no");
    });
    rows.push([k, ...cells, state.notes[k] || ""].map(esc).join(";"));
  }
  download(`checklist-${todayKey()}.csv`, "﻿" + rows.join("\n"), "text/csv;charset=utf-8");
  toast(t("toast.csvExported"));
};
$("#importInput").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  let data;
  try {
    const parsed = JSON.parse(await file.text());
    if (isV1(parsed)) data = migrateV1(parsed);
    else if (parsed && Array.isArray(parsed.habits)) data = normalize(parsed);
    else throw new Error();
  } catch {
    return toast(t("toast.invalidBackup"));
  }
  const ok = await ask({
    title: t("import.title"),
    text: t("import.text", { n: data.habits.length }),
    ok: t("import.ok"), danger: true,
  });
  if (!ok) return;
  state = data;
  save();
  render();
  toast(t("toast.imported"));
});
$("#resetAll").onclick = async () => {
  const ok = await ask({
    title: t("reset.title"),
    text: t("reset.text"),
    ok: t("reset.ok"), danger: true,
  });
  if (!ok) return;
  const settings = state.settings;
  state = defaultState();
  state.settings = settings;
  save();
  render();
  toast(t("toast.resetDone"));
};

// ---------------------------------------------------------------------
// Diálogo genérico (confirmar / pedir texto)
// ---------------------------------------------------------------------
function ask({ title, text = "", input = null, ok = "OK", danger = false }) {
  return new Promise((resolve) => {
    const dlg = $("#askDialog");
    $("#askTitle").textContent = title;
    $("#askText").textContent = text;
    $("#askText").hidden = !text;
    const inp = $("#askInput");
    inp.hidden = input === null;
    inp.value = input ?? "";
    const okBtn = $("#askOk");
    okBtn.textContent = ok;
    okBtn.className = "btn " + (danger ? "danger" : "primary");
    let result = null;
    const form = $("#askForm");
    form.onsubmit = (e) => {
      e.preventDefault();
      if (input !== null) {
        const v = inp.value.trim();
        if (!v) return inp.focus();
        result = v;
      } else result = true;
      dlg.close();
    };
    $("#askCancel").onclick = () => dlg.close();
    dlg.onclose = () => resolve(result);
    dlg.showModal();
    if (input !== null) setTimeout(() => { inp.focus(); inp.select(); }, 30);
  });
}

// ---------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------
let toastTimer;
function toast(msg, actionLabel, action) {
  const box = $("#toast");
  box.innerHTML = "";
  box.append(el("span", "", msg));
  if (actionLabel) {
    const b = el("button", "", actionLabel);
    b.onclick = () => { box.classList.remove("show"); action(); };
    box.append(b);
  }
  box.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("show"), actionLabel ? 5000 : 2500);
}

// ---------------------------------------------------------------------
// Confete (comemoração do estilo Clássico, ou escolhida nos ajustes)
// ---------------------------------------------------------------------
function confetti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cv = $("#confetti");
  const ctx = cv.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  cv.width = innerWidth * dpr;
  cv.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const palette = state.settings.look.style === "classic"
    ? ["#2f9e6b", "#3b7dd8", "#8a5cd6", "#d6587f", "#e07b39", "#c9a227", "#2a9fb0"]
    : COLORS;
  const parts = Array.from({ length: 140 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120,
    y: innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 12,
    vy: -Math.random() * 12 - 4,
    r: Math.random() * 6 + 4,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    c: palette[Math.floor(Math.random() * palette.length)],
  }));
  const t0 = performance.now();
  (function frame(now) {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      ctx.restore();
    }
    if (now - t0 < 2600) requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, innerWidth, innerHeight);
  })(t0);
}

// ---------------------------------------------------------------------
// PWA: instalar e funcionar offline
// ---------------------------------------------------------------------
let installEvent = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvent = e;
  if (currentView === "ajustes") renderSettings();
});
$("#installBtn").onclick = async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice;
  installEvent = null;
  renderSettings();
};
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

// ---------------------------------------------------------------------
// Virada do dia e sincronização entre abas
// ---------------------------------------------------------------------
let lastToday = todayKey();
function checkDayChange() {
  const now = todayKey();
  if (now === lastToday) return;
  if (viewDate === lastToday) viewDate = now;
  lastToday = now;
  wasPerfect = isPerfect(viewDate);
  render();
}
setInterval(checkDayChange, 60000);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flushNote();
  else checkDayChange();
});
window.addEventListener("storage", (e) => {
  if (e.key === STORAGE_KEY) { state = load(); render(); }
});

// ---------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------
wasPerfect = isPerfect(viewDate);
route();
if (loadProblem) toast(t("toast.loadProblem"));
