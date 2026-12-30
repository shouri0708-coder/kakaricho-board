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
const ST = {todo:"未着手", doing:"進行中", hold:"保留", done:"完了"};
const S = {key:"", myName:"", names:[], tasks:[], posts:[], replies:[], yearly:[], approvals:[], apprDoneOpen:false, replyOpen:null, editOpen:null, allPosts:false, editImp:false, drafts:{}, openDone:new Set(), editing:null, loaded:false, chain:Promise.resolve()};

function store(k, v){ try { if (v === undefined) return localStorage.getItem(k) || ""; localStorage.setItem(k, v); } catch(_){} return ""; }
function note(t){ $("#note").textContent = t || ""; }
function today(){ const d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
function ago(ms){
  if (!ms) return "";
  const m = Math.floor((Date.now()-ms)/60000);
  if (m < 1) return "たった今"; if (m < 60) return m+"分前";
  const hr = Math.floor(m/60); if (hr < 24) return hr+"時間前";
  const d = Math.floor(hr/24); if (d < 31) return d+"日前";
  const dt = new Date(ms); return (dt.getMonth()+1)+"/"+dt.getDate();
}
function stamp(ms){
  if (!ms) return "";
  const d = new Date(ms), w = "日月火水木金土"[d.getDay()];
  const y = d.getFullYear() === new Date().getFullYear() ? "" : d.getFullYear() + "/";
  return y + (d.getMonth()+1) + "/" + d.getDate() + "(" + w + ") " + d.getHours() + ":" + String(d.getMinutes()).padStart(2,"0");
}
function dueText(due){ const p = String(due).split("-"); return p.length===3 ? Number(p[1])+"/"+Number(p[2]) : ""; }
function newId(){ const a = new Uint8Array(8); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2,"0")).join(""); }
function pct(x){ return Math.max(0, Math.min(100, Math.round(Number(x) || 0))); }
function deviceId(){
  let d = store("kb-device");
  if (!/^[a-f0-9]{12}$/.test(d)){ d = newId().slice(0, 12); store("kb-device", d); if (store("kb-device") !== d) return ""; }
  return d;
}
const ALL = "全員";
function isMine(name){ return !!S.myName && (name === S.myName || name === ALL); }

/* 通信は1件ずつ順番に送る */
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
  const n = x => Number(x) || 0;
  S.names = Array.isArray(j.names) ? j.names.map(String) : [];
  // 進み具合が100%のものは、保存されている状態にかかわらず「完了」として扱う
  S.tasks = (j.tasks || []).map(t => ({...t, progress:n(t.progress), status: n(t.progress) >= 100 ? "done" : t.status, createdAt:n(t.createdAt), updatedAt:n(t.updatedAt)}));
  S.posts = (j.posts || []).map(p => ({...p, important: String(p.important) === "true", createdAt:n(p.createdAt)}));
  S.replies = (j.replies || []).map(r => ({...r, createdAt:n(r.createdAt)}));
  S.approvals = (j.approvals || []).map(a => { let m = {}; try { m = JSON.parse(a.approved || "{}") || {}; } catch(_){} return {...a, approved: m, createdAt: n(a.createdAt)}; });
  S.yearly = (j.yearly || []).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.due || ""));
  S.loaded = true;
  $("#gate").hidden = true; $("#main").hidden = false;
  fillNames(); renderAll();
}
function fail(e){
  if (e && e.code === "setup"){ note("合言葉がまだ設定されていません。スプレッドシートの「設定」シートに入力してください。"); return; }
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
    if (!quiet || t.startsWith("読み込み") || t.startsWith("通信")) note("");
  } catch(e){ fail(e); }
}
function fillNames(){
  const sel = $("#myName");
  const want = ["", ...S.names].join("|"), have = [...sel.options].map(o => o.value).join("|");
  if (want !== have) sel.replaceChildren(h("option", {value:""}, "選んでください"), ...S.names.map(n => h("option", {value:n}, n)));
  if (!S.names.includes(S.myName)) S.myName = "";
  sel.value = S.myName;
}

function renderSummary(){
  const box = $("#summary"); box.replaceChildren();
  const ids = [...new Set([...S.names, ...S.tasks.map(t => t.person)])].filter(Boolean);
  const t0 = today();
  for (const id of ids){
    const ts = S.tasks.filter(t => t.person === id);
    const c = k => ts.filter(t => t.status === k).length;
    const late = ts.filter(t => t.status !== "done" && t.due && t.due < t0).length;
    const last = Math.max(0, ...ts.map(t => t.updatedAt || 0));
    box.append(h("div", {class:"sum"+(late ? " late" : ""), role:"button", tabindex:"0", "aria-label": id+"さんの仕事へ移動",
        onclick: () => jumpTo(id), onkeydown: e => { if (e.key === "Enter" || e.key === " "){ e.preventDefault(); jumpTo(id); } }},
      h("b", null, id),
      h("div", {class:"counts"},
        h("span", null, "進行中 "+c("doing")), h("span", null, "未着手 "+c("todo")),
        h("span", null, "保留 "+c("hold")), h("span", null, "完了 "+c("done")),
        late ? h("span", {class:"c-crit"}, "期限超過 "+late) : null),
      h("span", {class:"small"}, last ? "最終更新 "+stamp(last) : "まだ仕事の登録がありません")));
  }
}
function jumpTo(name){
  const card = [...document.querySelectorAll(".person")].find(c => c.dataset.person === name);
  if (!card){ note(name+"さんの仕事はまだ登録されていません。"); return; }
  const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  card.scrollIntoView({behavior: calm ? "auto" : "smooth", block: "start"});
  card.classList.add("flash"); setTimeout(() => card.classList.remove("flash"), 1500);
}
function taskRow(t){
  const t0 = today(), late = t.status !== "done" && t.due && t.due < t0;
  const prog = Math.max(0, Math.min(100, Number(t.progress) || 0));
  const st = ST[t.status] ? t.status : "todo", own = isMine(t.person);
  const head = h("div", {class:"thead"},
    own
      ? h("select", {"aria-label":"状態を変更", value:st, onchange: e => quickStatus(t, e.target.value)},
          Object.keys(ST).map(k => h("option", {value:k}, ST[k])))
      : h("span", {class:"pill p-"+st}, ST[st]),
    h("span", {class:"title"}, t.title || "（無題）"),
    t.category ? h("span", {class:"cat"}, t.category) : null);
  const meta = h("div", {class:"meta"},
    h("div", {class:"bar", role:"img", "aria-label":"進み具合 "+prog+"%"}, h("i", {style:"width:"+prog+"%"})),
    h("span", null, prog+"%"),
    t.due ? h("span", {class: late ? "late" : ""}, (late ? "期限超過 " : "期限 ")+dueText(t.due)) : null,
    h("span", null, "更新 "+stamp(t.updatedAt)),
    own ? h("button", {class:"ghost", type:"button", onclick: () => startEdit(t)}, "編集") : null,
    own ? h("button", {class:"ghost", type:"button", onclick: e => askDelete(e.target, () => api("deleteTask", {id: t.id}).then(apply))}, "削除") : null);
  return h("li", {class:"task s-"+st+(late ? " over" : "")}, head, meta, t.memo ? h("div", {class:"memo"}, t.memo) : null);
}
function renderPeople(){
  const box = $("#people"); box.replaceChildren();
  const ids = [...new Set(S.tasks.map(t => t.person))].filter(Boolean);
  const rank = n => n === ALL ? -2 : n === S.myName ? -1 : (S.names.indexOf(n) < 0 ? 99 : S.names.indexOf(n));
  ids.sort((a,b) => rank(a) - rank(b));
  if (!ids.length){
    box.append(h("div", {class:"panel empty"}, "まだ仕事の登録がありません。上の「自分の仕事を追加する」から登録すると、ここに係長ごとに並びます。"));
    return;
  }
  const ord = {doing:0, todo:1, hold:2};
  for (const id of ids){
    const ts = S.tasks.filter(t => t.person === id);
    const open = ts.filter(t => t.status !== "done").sort((a,b) => (ord[a.status]??1)-(ord[b.status]??1) || String(a.due||"9").localeCompare(String(b.due||"9")));
    const done = ts.filter(t => t.status === "done").sort((a,b) => (b.updatedAt||0)-(a.updatedAt||0));
    box.append(h("div", {class:"panel person", "data-person": id, style:"margin-bottom:12px"},
      h("h3", null, h("span", null, id+(id===S.myName ? "（あなた）" : id===ALL ? "（持ち回り）" : "")), h("span", {class:"small"}, "進行中・未着手 "+open.length+"件")),
      open.length ? h("ul", {class:"tasks"}, open.map(taskRow)) : h("div", {class:"empty"}, "進行中の仕事はありません。"),
      done.length ? h("details", {open: S.openDone.has(id), ontoggle: e => { e.target.open ? S.openDone.add(id) : S.openDone.delete(id); }}, h("summary", {class:"small", style:"cursor:pointer;padding-top:6px"}, "完了した仕事 "+done.length+"件"), h("ul", {class:"tasks"}, done.map(taskRow))) : null));
  }
}
function renderPosts(){
  const box = $("#posts");
  // 追記を入力中なら、書きかけの内容とカーソル位置を保つ
  const act = document.activeElement, keep = act && act.classList && act.classList.contains("reply-text") ? {id: act.dataset.post, s: act.selectionStart, e: act.selectionEnd} : null;
  box.replaceChildren();
  if (!S.posts.length){ box.append(h("li", {class:"empty"}, "まだ書き込みはありません。")); return; }
  const list = [...S.posts].sort((a,b) => (b.important?1:0)-(a.important?1:0) || (b.createdAt||0)-(a.createdAt||0));
  const MAX = 5, more = Math.max(0, list.length - MAX);
  for (const p of (S.allPosts ? list : list.slice(0, MAX))){
    const reps = S.replies.filter(r => r.postId === p.id).sort((a,b) => (a.createdAt||0)-(b.createdAt||0));
    const open = S.replyOpen === p.id, editing = S.editOpen === p.id, ek = "edit:" + p.id;
    box.append(h("li", {class:"post"+(p.important ? " imp" : "")},
      h("div", {class:"meta"},
        h("b", null, p.authorName || "名前なし"),
        p.important ? h("span", {class:"imp-tag"}, "重要") : null,
        h("span", null, stamp(p.createdAt)),
        isMine(p.authorName) && !editing ? h("button", {class:"ghost", type:"button", onclick: () => { S.editOpen = p.id; S.editImp = !!p.important; S.drafts[ek] = p.text || ""; renderPosts(); const t = [...document.querySelectorAll(".reply-text")].find(x => x.dataset.post === ek); if (t) t.focus(); }}, "編集") : null,
        isMine(p.authorName) ? h("button", {class:"ghost", type:"button", onclick: e => askDelete(e.target, () => api("deletePost", {id: p.id}).then(apply))}, "削除") : null),
      editing
        ? h("form", {class:"reply-form", onsubmit: e => saveEdit(e, p)},
            h("textarea", {class:"reply-text", "data-post": ek, rows:"3", maxlength:"3000", required:true, "aria-label":"伝言の内容",
              value: S.drafts[ek] || "", oninput: e => { S.drafts[ek] = e.target.value; }}),
            h("div", {class:"row"},
              h("label", {style:"flex-direction:row;align-items:center;gap:6px;flex:1 1 auto;font-size:13px"},
                h("input", Object.assign({type:"checkbox", onchange: e => { S.editImp = e.target.checked; }}, S.editImp ? {checked:true} : {})), "重要として上に固定"),
              h("button", {type:"submit"}, "変更を保存"),
              h("button", {class:"ghost", type:"button", onclick: () => { S.editOpen = null; delete S.drafts[ek]; renderPosts(); }}, "やめる")))
        : h("p", null, p.text || ""),
      reps.length ? h("ul", {class:"replies"}, reps.map(r => h("li", {class:"reply"},
        h("div", {class:"meta"},
          h("b", null, r.authorName || "名前なし"), h("span", null, stamp(r.createdAt)),
          isMine(r.authorName) ? h("button", {class:"ghost", type:"button", onclick: e => askDelete(e.target, () => api("deleteReply", {id: r.id}).then(apply))}, "削除") : null),
        h("p", null, r.text || "")))) : null,
      open
        ? h("form", {class:"reply-form", onsubmit: e => sendReply(e, p.id)},
            h("textarea", {class:"reply-text", "data-post": p.id, rows:"2", maxlength:"3000", placeholder:"追加の情報や返事を書く", required:true, "aria-label":"追記の内容",
              value: S.drafts[p.id] || "", oninput: e => { S.drafts[p.id] = e.target.value; }}),
            h("div", {class:"row"},
              h("button", {type:"submit"}, "追記する"),
              h("button", {class:"ghost", type:"button", onclick: () => { S.replyOpen = null; renderPosts(); }}, "やめる")))
        : h("button", {class:"ghost reply-open", type:"button", onclick: () => { if (needName()) return; S.replyOpen = p.id; renderPosts(); const t = document.querySelector(".reply-text"); if (t) t.focus(); }}, "追記する")));
  }
  if (more) box.append(h("li", {class:"more"},
    h("button", {class:"ghost", type:"button", "aria-expanded": S.allPosts ? "true" : "false", onclick: () => { S.allPosts = !S.allPosts; renderPosts(); }},
      S.allPosts ? "以前の伝言をたたむ" : "以前の伝言 " + more + "件を表示")));
  if (keep){
    const t = [...document.querySelectorAll(".reply-text")].find(x => x.dataset.post === keep.id);
    if (t){ t.focus(); try { t.setSelectionRange(keep.s, keep.e); } catch(_){} }
  }
}
async function saveEdit(e, p){
  e.preventDefault();
  const ek = "edit:" + p.id, text = (S.drafts[ek] || "").trim(); if (!text) return;
  const btn = e.target.querySelector('button[type="submit"]'); btn.disabled = true;
  try {
    const j = await api("addPost", {post: {id: p.id, authorName: p.authorName, text, important: S.editImp, createdAt: p.createdAt}});
    delete S.drafts[ek]; S.editOpen = null; apply(j); note("");
  } catch(err){ btn.disabled = false; fail(err); }
}
async function sendReply(e, postId){
  e.preventDefault();
  const text = (S.drafts[postId] || "").trim(); if (!text || needName()) return;
  const btn = e.target.querySelector("button"); btn.disabled = true;
  try {
    const j = await api("addReply", {reply: {id: newId(), postId, authorName: S.myName, text, createdAt: Date.now()}});
    delete S.drafts[postId]; S.replyOpen = null; apply(j); note("");
  } catch(err){ btn.disabled = false; fail(err); }
}
/* 年度予定のうち、今日が期限のものと期限超過（未完了）を係長ボードの上に知らせる */
function renderYearNotice(){
  const t = today(), box = $("#ynotice"), badge = $("#ybadge");
  const due = S.yearly.filter(x => !x.doneBy && x.due <= t);
  const now = due.filter(x => x.due === t), late = due.filter(x => x.due < t).sort((a,b) => a.due.localeCompare(b.due));
  badge.hidden = !due.length; badge.textContent = due.length ? String(due.length) : "";
  if (due.length) badge.setAttribute("aria-label", "対応が必要な年度予定 " + due.length + "件");
  box.hidden = !due.length; box.className = now.length ? "" : "late";
  if (!due.length){ box.replaceChildren(); return; }
  const head = [now.length ? "今日が期限の予定が " + now.length + "件" : "", late.length ? "期限超過が " + late.length + "件" : ""].filter(Boolean).join("、");
  const row = (x, isLate) => h("li", {class: isLate ? "late" : ""},
    h("b", null, x.title || "（無題）"),
    h("span", null, "担当：" + (x.assignee || "未定") + (isLate ? "　期限 " + dueText(x.due) : "")),
    h("span", {class:"yp"}, isLate ? "期限超過" : "今日まで"));
  box.replaceChildren(
    h("h2", null, "年度予定：" + head + "あります"),
    h("ul", null, now.map(x => row(x, false)), late.map(x => row(x, true))),
    h("div", {class:"foot"}, h("span", null, "年度予定で完了にすると、この通知から消えます。"), h("a", {href:"nenkan.html"}, "年度予定を開いて完了にする →")));
}
/* 承認依頼：依頼した人以外の全員が承認すると「全員承認済み」になる */
function apprState(a){
  const need = S.names.filter(nm => nm !== a.authorName), ok = need.filter(nm => a.approved[nm]);
  return {need, ok, done: need.length > 0 && ok.length === need.length, waitMe: !!S.myName && need.includes(S.myName) && !a.approved[S.myName]};
}
function apprCard(a){
  const st = apprState(a), open = S.replyOpen === a.id;
  const coms = S.replies.filter(r => r.postId === a.id).sort((x,y) => (x.createdAt||0)-(y.createdAt||0));
  return h("li", {class:"appr" + (st.done ? " done" : st.waitMe ? " mine" : "")},
    h("div", {class:"ah"}, h("b", null, a.title || "（無題）"),
      h("span", {class:"cnt" + (st.done ? " all" : "")}, st.done ? "全員承認済み" : "承認 " + st.ok.length + " / " + st.need.length)),
    h("div", {class:"meta"}, h("span", null, "依頼：" + (a.authorName || "名前なし") + "　" + stamp(a.createdAt))),
    a.text ? h("p", null, a.text) : null,
    h("div", {class:"chips"}, st.need.map(nm => a.approved[nm]
      ? h("span", {class:"chip ok"}, "✓ " + nm + "　" + stamp(Number(a.approved[nm])))
      : h("span", {class:"chip"}, nm + "　未承認"))),
    h("div", {class:"row"},
      st.need.includes(S.myName)
        ? (a.approved[S.myName]
            ? h("button", {class:"ghost", type:"button", onclick: () => setApprove(a, false)}, "承認を取り消す")
            : h("button", {type:"button", onclick: () => setApprove(a, true)}, "承認する"))
        : (!S.myName ? h("button", {type:"button", onclick: () => needName()}, "承認する") : null),
      !open ? h("button", {class:"ghost", type:"button", onclick: () => { if (needName()) return; S.replyOpen = a.id; renderApprovals(); const t = [...document.querySelectorAll(".reply-text")].find(x => x.dataset.post === a.id); if (t) t.focus(); }}, "コメントする") : null,
      isMine(a.authorName) ? h("button", {class:"ghost", type:"button", onclick: e => askDelete(e.target, () => delApproval(a))}, "削除") : null),
    coms.length ? h("ul", {class:"replies"}, coms.map(r => h("li", {class:"reply"},
      h("div", {class:"meta"},
        h("b", null, r.authorName || "名前なし"), h("span", null, stamp(r.createdAt)),
        isMine(r.authorName) ? h("button", {class:"ghost", type:"button", onclick: e => askDelete(e.target, () => api("deleteReply", {id: r.id}).then(apply))}, "削除") : null),
      h("p", null, r.text || "")))) : null,
    open ? h("form", {class:"reply-form", onsubmit: e => sendReply(e, a.id)},
      h("textarea", {class:"reply-text", "data-post": a.id, rows:"2", maxlength:"3000", placeholder:"この依頼へのコメントを書く", required:true, "aria-label":"コメントの内容",
        value: S.drafts[a.id] || "", oninput: e => { S.drafts[a.id] = e.target.value; }}),
      h("div", {class:"row"},
        h("button", {type:"submit"}, "コメントする"),
        h("button", {class:"ghost", type:"button", onclick: () => { S.replyOpen = null; renderApprovals(); }}, "やめる"))) : null);
}
/* 依頼を削除するときは、付いているコメントも一緒に消す */
async function delApproval(a){
  for (const r of S.replies.filter(r => r.postId === a.id)) await api("deleteReply", {id: r.id});
  apply(await api("deleteApproval", {id: a.id}));
}
function setApprove(a, on){
  if (needName()) return;
  api("approve", {id: a.id, on}).then(apply).then(() => note("")).catch(fail);
}
function renderApprovals(){
  const box = $("#apprs"), all = S.approvals.map(a => ({a, st: apprState(a)}));
  const open = all.filter(x => !x.st.done).sort((x,y) => (y.st.waitMe?1:0)-(x.st.waitMe?1:0) || (y.a.createdAt||0)-(x.a.createdAt||0));
  const done = all.filter(x => x.st.done).sort((x,y) => (y.a.createdAt||0)-(x.a.createdAt||0));
  const act = document.activeElement, keep = act && act.classList && act.classList.contains("reply-text") && box.contains(act) ? {id: act.dataset.post, s: act.selectionStart, e: act.selectionEnd} : null;
  const wait = open.filter(x => x.st.waitMe).length, w = $("#apprWait");
  w.hidden = !wait; w.textContent = wait ? "あなたの承認待ち " + wait + "件" : "";
  box.replaceChildren();
  if (!open.length) box.append(h("li", {class:"empty"}, done.length ? "承認待ちの依頼はありません。" : "承認依頼はまだありません。"));
  for (const x of open) box.append(apprCard(x.a));
  if (done.length) box.append(h("li", null, h("details", {open: S.apprDoneOpen, ontoggle: e => { S.apprDoneOpen = e.target.open; }},
    h("summary", null, "全員の承認が済んだ依頼 " + done.length + "件"), h("ul", {class:"apprs"}, done.map(x => apprCard(x.a))))));
  if (keep){
    const t = [...box.querySelectorAll(".reply-text")].find(x => x.dataset.post === keep.id);
    if (t){ t.focus(); try { t.setSelectionRange(keep.s, keep.e); } catch(_){} }
  }
}
function renderAll(){ const y = window.scrollY; renderYearNotice(); renderApprovals(); renderSummary(); renderPeople(); renderPosts(); window.scrollTo(0, y); }

/* 削除は2回押しで確定 */
function askDelete(btn, run){
  if (btn.dataset.sure){ btn.disabled = true; run().catch(fail); return; }
  btn.dataset.sure = "1"; btn.textContent = "本当に削除";
  setTimeout(() => { if (btn.isConnected){ delete btn.dataset.sure; btn.textContent = "削除"; } }, 4000);
}
function clean(t){ return {id:t.id, person:t.person, title:t.title, category:t.category, status:t.status, progress:t.progress, due:t.due, memo:t.memo, createdAt:t.createdAt, updatedAt:t.updatedAt}; }
function quickStatus(t, st){
  const task = clean({...t, status: st, updatedAt: Date.now(), progress: st === "done" ? 100 : Math.min(t.progress, 99)});
  api("saveTask", {task}).then(apply).catch(fail);
}
function startEdit(t){
  S.editing = t.id;
  $("#tTitle").value = t.title || ""; $("#tCat").value = t.category || "その他";
  $("#tStatus").value = ST[t.status] ? t.status : "todo";
  $("#tProg").value = String(pct(t.progress));
  $("#tDue").value = t.due || ""; $("#tMemo").value = t.memo || ""; $("#tWho").value = t.person === ALL ? "all" : "";
  $("#tSave").textContent = "変更を保存"; $("#tCancel").hidden = false;
  $("#taskSummary").textContent = "仕事を編集中";
  $("#taskPanel").open = true; $("#taskPanel").scrollIntoView({block:"nearest"}); $("#tTitle").focus();
}
function resetTaskForm(){
  S.editing = null; $("#taskForm").reset();
  $("#tSave").textContent = "追加する"; $("#tCancel").hidden = true;
  $("#taskSummary").textContent = "自分の仕事を追加する";
}
function needName(){ if (S.myName) return false; note("先に右上で「あなたの名前」を選んでください。"); $("#myName").focus(); return true; }
$("#tCancel").addEventListener("click", resetTaskForm);
$("#tStatus").addEventListener("change", e => { if (e.target.value === "done") $("#tProg").value = "100"; });
/* 進み具合を100%にしたら、状態を自動で「完了」にする */
$("#tProg").addEventListener("input", e => { if (pct(e.target.value) === 100 && e.target.value !== "") $("#tStatus").value = "done"; });
$("#taskForm").addEventListener("submit", async e => {
  e.preventDefault();
  const title = $("#tTitle").value.trim(); if (!title || needName()) return;
  const old = S.editing ? S.tasks.find(t => t.id === S.editing) : null;
  const task = {id: old ? old.id : newId(), person: $("#tWho").value === "all" ? ALL : (old && old.person !== ALL ? old.person : S.myName), title,
    category: $("#tCat").value, status: pct($("#tProg").value) === 100 ? "done" : $("#tStatus").value, progress: pct($("#tProg").value),
    due: $("#tDue").value || "", memo: $("#tMemo").value.trim(),
    createdAt: old ? old.createdAt : Date.now(), updatedAt: Date.now()};
  $("#tSave").disabled = true;
  try { apply(await api("saveTask", {task})); resetTaskForm(); note(""); } catch(err){ fail(err); }
  $("#tSave").disabled = false;
});
$("#apprForm").addEventListener("submit", async e => {
  e.preventDefault();
  const title = $("#aTitle").value.trim(); if (!title || needName()) return;
  const btn = e.target.querySelector("button"); btn.disabled = true;
  try {
    apply(await api("addApproval", {item: {id: newId(), authorName: S.myName, title, text: $("#aText").value.trim(), createdAt: Date.now()}}));
    e.target.reset(); $("#apprPanel").open = false; note("");
  } catch(err){ fail(err); }
  btn.disabled = false;
});
$("#postForm").addEventListener("submit", async e => {
  e.preventDefault();
  const text = $("#pText").value.trim(); if (!text || needName()) return;
  const btn = e.target.querySelector("button"); btn.disabled = true;
  try {
    apply(await api("addPost", {post: {id: newId(), authorName: S.myName, text, important: $("#pImp").checked, createdAt: Date.now()}}));
    e.target.reset(); note("");
  } catch(err){ fail(err); }
  btn.disabled = false;
});
$("#myName").addEventListener("change", e => {
  S.myName = S.names.includes(e.target.value) ? e.target.value : "";
  store("kb-name", S.myName); if (S.myName) note(""); renderAll();
});
$("#gateForm").addEventListener("submit", e => {
  e.preventDefault();
  S.key = $("#gKey").value; store("kb-key", S.key); note("読み込み中です…"); refresh();
});

if (!API){
  note("保存先がまだ設定されていません。設定が終わるとここに表示されます。");
} else {
  S.myName = store("kb-name"); S.key = store("kb-key");
  if (S.key) refresh(); else showGate("");
  setInterval(() => { if (S.loaded && S.key && !document.hidden) refresh(true); }, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && S.loaded && S.key) refresh(true); });
}
