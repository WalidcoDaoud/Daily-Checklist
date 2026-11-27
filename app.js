// Checklist Diário — dados salvos no localStorage do navegador.
// Estrutura: { habits: [{ id, name }], log: { "AAAA-MM-DD": [ids concluídos] } }

const STORAGE_KEY = "checklist-diario-v1";

const $ = (s) => document.querySelector(s);
const list = $("#list");
const tpl = $("#itemTpl");

let state = load();
let viewDate = todayKey();
let editing = false;

// ---------- datas ----------
function toKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function fromKey(k) {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function todayKey() { return toKey(new Date()); }
function shiftKey(k, days) {
  const d = fromKey(k);
  d.setDate(d.getDate() + days);
  return toKey(d);
}

// ---------- persistência ----------
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data.habits) && data.log) return data;
    }
  } catch {}
  return { habits: [], log: {} };
}
function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
}
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ---------- lógica ----------
function isDone(id, key) {
  return (state.log[key] || []).includes(id);
}
function toggle(id, key) {
  const day = new Set(state.log[key] || []);
  day.has(id) ? day.delete(id) : day.add(id);
  if (day.size) state.log[key] = [...day];
  else delete state.log[key];
  save();
}
// Dias seguidos até a data vista (se ainda não marcou nela, conta a partir do dia anterior).
function streak(id, key) {
  let k = isDone(id, key) ? key : shiftKey(key, -1);
  let n = 0;
  while (isDone(id, k)) { n++; k = shiftKey(k, -1); }
  return n;
}

// ---------- render ----------
function render() {
  const isToday = viewDate === todayKey();
  const d = fromKey(viewDate);
  const diff = Math.round((fromKey(todayKey()) - d) / 86400000);
  $("#dateTitle").textContent = isToday ? "Hoje" : diff === 1 ? "Ontem" : diff === -1 ? "Amanhã" : d.toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
  const sub = d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  $("#dateSub").textContent = sub.charAt(0).toUpperCase() + sub.slice(1);
  $("#nextDay").disabled = isToday;

  list.innerHTML = "";
  list.classList.toggle("editing", editing);
  $("#toggleEdit").textContent = editing ? "Concluir" : "Editar";

  state.habits.forEach((h, i) => {
    const li = tpl.content.firstElementChild.cloneNode(true);
    li.dataset.id = h.id;
    const done = isDone(h.id, viewDate);
    li.classList.toggle("done", done);
    li.querySelector(".name").textContent = h.name;
    const cb = li.querySelector("input");
    cb.checked = done;
    cb.addEventListener("change", () => { toggle(h.id, viewDate); render(); });

    const s = streak(h.id, viewDate);
    li.querySelector(".streak").textContent = s >= 2 ? `🔥 ${s}` : "";

    li.querySelector(".up").disabled = i === 0;
    li.querySelector(".down").disabled = i === state.habits.length - 1;
    li.querySelector(".up").addEventListener("click", () => move(i, i - 1));
    li.querySelector(".down").addEventListener("click", () => move(i, i + 1));
    li.querySelector(".rename").addEventListener("click", () => rename(h));
    li.querySelector(".del").addEventListener("click", () => remove(h));
    li.querySelector(".handle").addEventListener("pointerdown", (e) => startDrag(e, li));

    list.appendChild(li);
  });

  const total = state.habits.length;
  const doneCount = state.habits.filter((h) => isDone(h.id, viewDate)).length;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;
  $("#progressText").textContent = `${doneCount} de ${total} concluídos`;
  $("#progressPct").textContent = `${pct}%`;
  $("#barFill").style.width = pct + "%";
  $("#empty").style.display = total ? "none" : "block";
}

// ---------- ações ----------
function move(from, to) {
  if (to < 0 || to >= state.habits.length) return;
  const [h] = state.habits.splice(from, 1);
  state.habits.splice(to, 0, h);
  save(); render();
}
function rename(h) {
  const name = prompt("Novo nome do hábito:", h.name);
  if (name && name.trim()) { h.name = name.trim(); save(); render(); }
}
function remove(h) {
  if (!confirm(`Excluir "${h.name}"? O histórico dele também será apagado.`)) return;
  state.habits = state.habits.filter((x) => x.id !== h.id);
  for (const k of Object.keys(state.log)) {
    state.log[k] = state.log[k].filter((id) => id !== h.id);
    if (!state.log[k].length) delete state.log[k];
  }
  save(); render();
}

// ---------- arrastar para reordenar (mouse e toque) ----------
function startDrag(e, li) {
  e.preventDefault();
  li.classList.add("dragging");
  // Distância entre o ponteiro e o centro do item no momento em que começou o arraste.
  const r0 = li.getBoundingClientRect();
  const grabOffset = e.clientY - (r0.top + r0.height / 2);
  let naturalTop = r0.top; // posição do item sem o translate

  const onMove = (ev) => {
    const center = ev.clientY - grabOffset;
    // Encontra o primeiro irmão cujo meio está abaixo do centro do item arrastado.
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
    const order = [...list.children].map((x) => x.dataset.id);
    state.habits.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    save(); render();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}

// ---------- eventos ----------
$("#addForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("#addInput");
  const name = input.value.trim();
  if (!name) return;
  state.habits.push({ id: uid(), name });
  input.value = "";
  save(); render();
});
$("#toggleEdit").addEventListener("click", () => { editing = !editing; render(); });
$("#prevDay").addEventListener("click", () => { viewDate = shiftKey(viewDate, -1); render(); });
$("#nextDay").addEventListener("click", () => {
  if (viewDate !== todayKey()) { viewDate = shiftKey(viewDate, 1); render(); }
});

$("#exportBtn").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `checklist-backup-${todayKey()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$("#importInput").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.habits) || typeof data.log !== "object") throw new Error();
    if (!confirm("Substituir seus dados atuais pelo backup?")) return;
    state = data; save(); render();
  } catch {
    alert("Arquivo de backup inválido.");
  }
  e.target.value = "";
});

// Se a página ficar aberta e virar o dia, atualiza para o novo "hoje".
let lastToday = todayKey();
setInterval(() => {
  const t = todayKey();
  if (t !== lastToday) {
    if (viewDate === lastToday) viewDate = t;
    lastToday = t;
    render();
  }
}, 60000);

render();
