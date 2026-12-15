"use strict";
const API = (window.KB_API || "").trim();
const $ = s => document.querySelector(s);
function h(tag, attrs, ...kids){
  const e = document.createElement(tag); let val;
  for (const k in (attrs||{})){
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "value") val = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()){
    if (c == null || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  if (val !== undefined) e.value = val;
  return e;
}
const S = {key:"", myName:"", names:[], items:[], fy:0, openM:null, openDone:new Set(), editing:null, loaded:false, chain:Promise.resolve()};

function store(k, v){ try { if (v === undefined) return localStorage.getItem(k) || ""; localStorage.setItem(k, v); } catch(_){} return ""; }
function note(t){ $("#note").textContent = t || ""; }
function pad(n){ return String(n).padStart(2, "0"); }
function today(){ const d = new Date(); return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); }
function fyOf(ymd){ const y = Number(ymd.slice(0,4)), m = Number(ymd.slice(5,7)); return m >= 4 ? y : y - 1; }
function md(ymd){ return Number(ymd.slice(5,7))+"/"+Number(ymd.slice(8,10)); }
function stamp(ms){
  if (!ms) return "";
  const d = new Date(ms), w = "日月火水木金土"[d.getDay()];
  return (d.getMonth()+1)+"/"+d.getDate()+"("+w+") "+d.getHours()+":"+pad(d.getMinutes());
}
function daysBetween(a, b){ return Math.round((new Date(b+"T00:00:00") - new Date(a+"T00:00:00")) / 86400000); }
function newId(){ const a = new Uint8Array(8); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2,"0")).join(""); }
function deviceId(){
  let d = store("kb-device");
  if (!/^[a-f0-9]{12}$/.test(d)){ d = newId().slice(0, 12); store("kb-device", d); if (store("kb-device") !== d) return ""; }
  return d;
}
/* 状態：done 完了 / late 期限超過 / soon 今月 / plan 予定 */
function stateOf(it){
  if (it.doneBy) return "done";
  const t = today();
  if (it.due < t) return "late";
  if (it.due.slice(0,7) === t.slice(0,7)) return "soon";
  return "plan";
}
const ALL = "全員";
const LAB = {done:"完了", late:"期限超過", soon:"今月", plan:"予定"};

function api(action, payload){
  const run = async () => {
    const r = await fetch(API, {method:"POST", redirect:"follow", body: JSON.stringify({key: S.key, device: deviceId(), by: S.myName, action, ...(payload||{})})});
    const j = await r.json();
    if (!j || !j.ok){ const e = new Error((j && j.error) || "error"); e.code = j && j.error; e.left = j && j.left; throw e; }
    return j;
  };
  const p = S.chain.then(run, run); S.chain = p.catch(() => {}); return p;
}
function apply(j){
  S.names = Array.isArray(j.names) ? j.names.map(String) : [];
  S.hasYearly = Array.isArray(j.yearly);
  S.items = (j.yearly || []).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.due || "")).map(x => ({...x, doneAt: Number(x.doneAt) || 0, createdAt: Number(x.createdAt) || 0}));
  S.loaded = true;
  $("#gate").hidden = true; $("#main").hidden = false;
  fillNames(); renderAll();
  if (!S.hasYearly) note("保存先の準備がまだ終わっていません。少し待ってからページを開き直してください。");
}
function fail(e){
  if (e && e.code === "setup"){ note("合言葉がまだ設定されていません。"); return; }
  if (e && e.code === "locked"){ note("合言葉の間違いが続いたため、一時的にロックされています。15分ほど待ってから、ページを開き直してください。"); return; }
  if (e && e.code === "device_locked"){
    S.key = ""; store("kb-key", ""); S.loaded = false;
    $("#main").hidden = true; $("#gate").hidden = true;
    note("合言葉を5回続けて間違えたため、この端末からは開けなくなりました。管理者に端末番号「" + deviceId() + "」を伝えて、解除を依頼してください。");
    return;
  }
  if (e && e.code === "auth"){
    const left = Number(e.left);
    showGate(left > 0 ? "合言葉が違います。あと" + left + "回間違えると、この端末からは開けなくなります。" : "合言葉が違います。もう一度入力してください。");
    return;
  }
  note("通信できませんでした。少し待ってもう一度お試しください。");
}
function showGate(msg){
  S.key = ""; store("kb-key", ""); S.loaded = false;
  $("#main").hidden = true; $("#gate").hidden = false; note(msg || ""); $("#gKey").value = ""; $("#gKey").focus();
}
async function refresh(quiet){
  try {
    apply(await api("list"));
    const t = $("#note").textContent;
    if (S.hasYearly && (!quiet || t.startsWith("読み込み") || t.startsWith("通信"))) note("");
  } catch(e){ fail(e); }
}
function fillNames(){
  for (const [sel, first, extra] of [[$("#myName"), "選んでください", []], [$("#yWho"), "未定", [ALL]]]){
    const vals = [...extra, ...S.names];
    if ([...sel.options].map(o => o.value).join("|") !== ["", ...vals].join("|")){
      const keep = sel.value;
      sel.replaceChildren(h("option", {value:""}, first), ...vals.map(n => h("option", {value:n}, n === ALL ? "全員（持ち回り）" : n)));
      sel.value = vals.includes(keep) ? keep : "";
    }
  }
  if (!S.names.includes(S.myName)) S.myName = "";
  $("#myName").value = S.myName;
}
function needName(){ if (S.myName) return false; note("先に右上で「あなたの名前」を選んでください。"); $("#myName").focus(); return true; }
function clean(it){ return {id:it.id, title:it.title, due:it.due, assignee:it.assignee || "", doneBy:it.doneBy || "", doneAt:it.doneAt || "", note:it.note || "", createdAt:it.createdAt || ""}; }
function save(it){ return api("saveYearly", {item: clean(it)}).then(apply); }

function setDone(it, done){
  if (needName()) return;
  save({...it, doneBy: done ? S.myName : "", doneAt: done ? Date.now() : ""}).then(() => note("")).catch(fail);
}
function askDelete(btn, run){
  if (btn.dataset.sure){ btn.disabled = true; run().catch(fail); return; }
  btn.dataset.sure = "1"; btn.textContent = "本当に削除";
  setTimeout(() => { if (btn.isConnected){ delete btn.dataset.sure; btn.textContent = "削除"; } }, 4000);
}

/* 1件分の行。compact=true は「対応が必要なもの」用 */
function row(it, compact){
  const st = stateOf(it), t = today();
  let when = "期限 " + md(it.due);
  if (st === "late") when += "（" + daysBetween(it.due, t) + "日超過）";
  else if (st === "soon") { const d = daysBetween(t, it.due); when += d === 0 ? "（今日まで）" : "（あと" + d + "日）"; }
  const sub = [when, "担当：" + (it.assignee || "未定"), st === "done" ? "完了：" + it.doneBy + " " + stamp(it.doneAt) : ""].filter(Boolean).join("　");
  return h("li", {class:"item" + (st === "late" ? " late" : "")},
    h("div", {class:"t"}, h("b", null, it.title), h("span", null, sub), (!compact && it.note) ? h("span", {class:"memo"}, it.note) : null),
    h("span", {class:"pill p-" + st}, LAB[st]),
    st === "done"
      ? (!compact ? h("button", {class:"ghost", type:"button", onclick: () => setDone(it, false)}, "完了を取り消す") : null)
      : h("button", {type:"button", class:"do", onclick: () => setDone(it, true)}, "完了にする"),
    !compact ? h("button", {class:"ghost", type:"button", onclick: () => startEdit(it)}, "編集") : null,
    !compact ? h("button", {class:"ghost", type:"button", onclick: e => { if (needName()) return; askDelete(e.target, () => api("deleteYearly", {id: it.id}).then(apply)); }}, "削除") : null);
}
function months(){ const a = []; for (let i = 0; i < 12; i++){ const m = (3 + i) % 12 + 1, y = m >= 4 ? S.fy : S.fy + 1; a.push(y + "-" + pad(m)); } return a; }

function renderAll(){
  const y0 = window.scrollY, t = today(), tm = t.slice(0,7);
  $("#fyLabel").textContent = S.fy + "年度（" + S.fy + "年4月〜" + (S.fy + 1) + "年3月）";
  const inFy = S.items.filter(it => fyOf(it.due) === S.fy);
  const late = S.items.filter(it => stateOf(it) === "late"), soon = S.items.filter(it => stateOf(it) === "soon");
  const done = inFy.filter(it => it.doneBy), plan = inFy.filter(it => stateOf(it) === "plan");

  $("#tiles").replaceChildren(
    h("div", {class:"tile" + (late.length ? " c" : "")}, h("span", null, "期限超過"), h("b", null, late.length + "件")),
    h("div", {class:"tile w"}, h("span", null, "今月（" + Number(tm.slice(5)) + "月）が期限"), h("b", null, soon.length + "件")),
    h("div", {class:"tile o"}, h("span", null, "完了（" + S.fy + "年度）"), h("b", null, done.length + " / " + inFy.length + "件")),
    h("div", {class:"tile"}, h("span", null, "これからの予定"), h("b", null, plan.length + "件")));

  const need = [...late, ...soon].sort((a,b) => a.due.localeCompare(b.due));
  $("#need").replaceChildren(...(need.length ? need.map(it => row(it, true)) : [h("li", {class:"empty"}, S.items.length ? "いま対応が必要な予定はありません。" : "まだ予定の登録がありません。下の「予定を追加する」から登録してください。")]));

  if (!S.openM){ S.openM = new Set([tm]); const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1); S.openM.add(d.getFullYear() + "-" + pad(d.getMonth() + 1)); }
  const box = $("#months"); box.replaceChildren();
  for (const ym of months()){
    const its = inFy.filter(it => it.due.slice(0,7) === ym).sort((a,b) => a.due.localeCompare(b.due));
    const c = k => its.filter(it => stateOf(it) === k).length, n = its.length;
    const open = S.openM.has(ym) && n > 0;
    const bar = h("div", {class:"bar"}, ...["done","late","soon"].map(k => h("i", {class:"b-" + k, style:"width:" + (n ? c(k) / n * 100 : 0) + "%"})));
    const chips = h("div", {class:"chips"}, ...["done","soon","late","plan"].filter(k => c(k)).map(k => h("span", {class:"pill p-" + k}, LAB[k] + " " + c(k))));
    const head = h("button", {class:"mh", type:"button", "aria-expanded": open ? "true" : "false", disabled: n === 0,
        onclick: () => { S.openM.has(ym) ? S.openM.delete(ym) : S.openM.add(ym); renderAll(); }},
      h("span", {class:"chev"}, n === 0 ? "" : open ? "▼" : "▶"),
      h("span", {class:"mn"}, Number(ym.slice(5)) + "月", ym === tm ? h("em", null, "今月") : null),
      h("span", {class:"cnt"}, n + "件"), bar, chips);
    const card = h("div", {class:"month" + (open ? " open" : "") + (c("late") ? " hasLate" : "") + (n === 0 ? " none" : "")}, head);
    if (open){
      const todo = its.filter(it => !it.doneBy), fin = its.filter(it => it.doneBy);
      const body = h("div", {class:"body"});
      if (todo.length) body.append(h("ul", {class:"items"}, todo.map(it => row(it, false))));
      if (fin.length) body.append(h("details", {open: S.openDone.has(ym) || !todo.length, ontoggle: e => { e.target.open ? S.openDone.add(ym) : S.openDone.delete(ym); }},
        h("summary", null, "完了した予定 " + fin.length + "件"), h("ul", {class:"items"}, fin.map(it => row(it, false)))));
      card.append(body);
    }
    box.append(card);
  }

  const log = S.items.filter(it => it.doneBy && it.doneAt).sort((a,b) => b.doneAt - a.doneAt).slice(0, 10);
  $("#log").replaceChildren(...(log.length ? log.map(it => h("li", null, h("time", null, stamp(it.doneAt)), h("span", null, h("b", null, it.doneBy), " が「" + it.title + "」を完了")))
    : [h("li", {class:"empty"}, "まだ完了の記録はありません。")]));
  window.scrollTo(0, y0);
}

function startEdit(it){
  S.editing = it.id;
  $("#yTitle").value = it.title || ""; $("#yDue").value = it.due || ""; $("#yWho").value = (S.names.includes(it.assignee) || it.assignee === ALL) ? it.assignee : ""; $("#yNote").value = it.note || "";
  $("#ySave").textContent = "変更を保存"; $("#yCancel").hidden = false; $("#addSummary").textContent = "予定を編集中";
  $("#addPanel").open = true; $("#addPanel").scrollIntoView({block:"nearest"}); $("#yTitle").focus();
}
function resetForm(){
  S.editing = null; $("#addForm").reset();
  $("#ySave").textContent = "追加する"; $("#yCancel").hidden = true; $("#addSummary").textContent = "予定を追加する";
}
$("#yCancel").addEventListener("click", resetForm);
$("#addForm").addEventListener("submit", async e => {
  e.preventDefault();
  const title = $("#yTitle").value.trim(), due = $("#yDue").value;
  if (!title || !due || needName()) return;
  const old = S.editing ? S.items.find(x => x.id === S.editing) : null;
  const it = {...(old || {id: newId(), doneBy:"", doneAt:"", createdAt: Date.now()}), title, due, assignee: $("#yWho").value, note: $("#yNote").value.trim()};
  $("#ySave").disabled = true;
  try {
    await save(it);
    S.openM.add(due.slice(0,7)); if (fyOf(due) !== S.fy) S.fy = fyOf(due);
    resetForm(); renderAll(); note("");
  } catch(err){ fail(err); }
  $("#ySave").disabled = false;
});
$("#fyPrev").addEventListener("click", () => { S.fy--; renderAll(); });
$("#fyNext").addEventListener("click", () => { S.fy++; renderAll(); });
$("#myName").addEventListener("change", e => {
  S.myName = S.names.includes(e.target.value) ? e.target.value : "";
  store("kb-name", S.myName); if (S.myName) note("");
});
$("#gateForm").addEventListener("submit", e => {
  e.preventDefault();
  S.key = $("#gKey").value; store("kb-key", S.key); note("読み込み中です…"); refresh();
});

S.fy = fyOf(today());
if (!API){
  note("保存先がまだ設定されていません。");
} else {
  S.myName = store("kb-name"); S.key = store("kb-key");
  if (S.key) refresh(); else showGate("");
  setInterval(() => { if (S.loaded && S.key && !document.hidden) refresh(true); }, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && S.loaded && S.key) refresh(true); });
}
