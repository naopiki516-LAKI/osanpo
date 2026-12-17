// ひみつのおさんぽ日記 アプリ本体
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d = new Date()) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const pd = (s) => { const [a, b, c] = String(s).split("-").map(Number); return new Date(a, b - 1, c); };
const WD = "日月火水木金土";
const jpDate = (s) => { const d = pd(s); return d.getMonth() + 1 + "月" + d.getDate() + "日（" + WD[d.getDay()] + "）"; };

const JOBS = ["町内パトロール隊長", "においの調査員", "春の花の見回り係", "新入生の見守り係", "こいのぼり監視員", "水たまり検査官", "セミの声の記録係", "日かげ探検家", "お月見スポット探し係", "落ち葉の品質検査員", "どんぐり鑑定士", "年末の大そうじ監督"];
const MODES = [["daily", "いつもの"], ["out", "おでかけ"], ["job", "おしごと"]];
const WEATHER = ["はれ", "くもり", "雨", "雪", "風つよい"];
const TEMP = ["さむい", "すずしい", "ちょうどいい", "あつい"];
const EVENTS = ["友だちの犬に会った", "いっぱい嗅いだ", "うんちした", "走った", "寄り道した", "おやつをもらった", "なでられた", "ほえた", "猫を見た", "水たまり", "落ちてるもの拾いかけた", "帰りたくなかった", "早く帰りたがった", "新しい道"];
const SLOTS = ["朝", "昼", "夕", "夜"];
const SL = (v) => ({ 朝: "朝", 昼: "お昼", 夕: "夕方", 夜: "夜" }[v] || "きょう");
const slotOf = (ts) => { const h = new Date(ts).getHours(); return h >= 4 && h < 10 ? "朝" : h >= 10 && h < 15 ? "昼" : h >= 15 && h < 18 ? "夕" : "夜"; };
const REASONS = ["雨だった", "飼い主がいそがしい", "体調がいまいち", "寒すぎ・暑すぎ", "その他"];
const FP = ["ぼく", "わたし", "おれ", "わし", "うち", "自分の名前"];
const CHAR = ["あまえんぼう", "くいしんぼう", "こわがり", "やんちゃ", "マイペース", "しっかり者", "ツンデレ", "ひとなつっこい", "のんびり", "おしゃべり"];
const MODE_TAG = { daily: ["いつもの", ""], out: ["おでかけ", "out"], job: ["おしごと", "job"], rest: ["おやすみ", "rest"] };

const CFG = window.OSANPO_CONFIG || {};
try { CFG.SUPABASE_URL = new URL(String(CFG.SUPABASE_URL).trim()).origin; } catch { /* checked in boot */ }
const sb = createClient(CFG.SUPABASE_URL, String(CFG.SUPABASE_KEY || "").trim());

const S = { user: null, profile: null, walks: [], shared: [], run: null, draft: null, mode: "daily", cal: null, gen: false, loaded: false };

function toast(t) { const e = $("toast"); e.textContent = t; e.classList.remove("hide"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.add("hide"), 2800); }
function chips(el, list, sel, multi, on) {
  el.innerHTML = list.map((v) => `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${multi ? sel.includes(v) : sel === v}">${esc(v)}</button>`).join("");
  el.onclick = (e) => { const b = e.target.closest(".chip"); if (b) on(b.dataset.v); };
}
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } },
};

/* ================= GPS ================= */
const R = 6371000, rad = (x) => (x * Math.PI) / 180;
function dist(a, b) { const dLa = rad(b[0] - a[0]), dLo = rad(b[1] - a[1]); const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
let watchId = null, wake = null, lastSave = 0;
function gpsStatus(t) { $("gpsLine").innerHTML = t; }
async function keepAwake() { try { if ("wakeLock" in navigator && document.visibilityState === "visible") { wake = await navigator.wakeLock.request("screen"); } } catch { /* not allowed */ } }
function startGps() {
  if (!("geolocation" in navigator)) { gpsStatus("この端末では位置情報が使えません"); return; }
  gpsStatus("位置情報をさがしています…");
  watchId = navigator.geolocation.watchPosition(onPos, onGpsErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  keepAwake();
}
function stopGps() { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; try { wake?.release(); } catch { /* */ } wake = null; }
function onPos(p) {
  if (!S.run) return;
  const { latitude, longitude, accuracy } = p.coords;
  if (accuracy > 40) { gpsStatus(`電波をさがしています（誤差 約${Math.round(accuracy)}m）`); return; }
  const pt = [Math.round(latitude * 1e5) / 1e5, Math.round(longitude * 1e5) / 1e5];
  const pts = S.run.pts, last = pts[pts.length - 1];
  if (!last) pts.push(pt);
  else { const d = dist(last, pt); if (d >= 8 && d < 300) { pts.push(pt); S.run.dist += d; } else if (d >= 300) pts.push(pt); }
  showRunDist();
  if (Date.now() - lastSave > 5000) { store.set("osanpo.run", S.run); lastSave = Date.now(); }
}
function onGpsErr(e) { gpsStatus(e.code === 1 ? "位置情報がオフです。距離は記録画面で入力してね" : "位置情報がとれません。電波のいい場所で待ってね"); }
function showRunDist() { if (S.run) gpsStatus(`歩いた距離 <b>${(S.run.dist / 1000).toFixed(2)}</b> km`); }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.run && !wake) keepAwake(); });

/* ================= 地図 ================= */
function drawMap(el, route) {
  if (!window.L || !route || route.length < 2) return null;
  el.innerHTML = "";
  const m = L.map(el, { zoomControl: false, attributionControl: true, dragging: true, scrollWheelZoom: false });
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
  const line = L.polyline(route, { color: "#567a52", weight: 5, opacity: 0.9 }).addTo(m);
  L.circleMarker(route[0], { radius: 6, color: "#fff", weight: 2, fillColor: "#b07a2c", fillOpacity: 1 }).addTo(m);
  L.circleMarker(route[route.length - 1], { radius: 6, color: "#fff", weight: 2, fillColor: "#d9506f", fillOpacity: 1 }).addTo(m);
  m.fitBounds(line.getBounds(), { padding: [20, 20] });
  setTimeout(() => m.invalidateSize(), 50);
  return m;
}

/* ================= 画面切り替え ================= */
const VIEWS = ["walk", "diary", "friends", "dog"];
function route() {
  let v = (location.hash || "").slice(1);
  if (!VIEWS.includes(v)) v = "walk";
  VIEWS.forEach((x) => $("v-" + x).classList.toggle("hide", x !== v));
  document.querySelectorAll("nav.tabs a").forEach((a) => (a.dataset.v === v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  if (v === "diary") renderDiary();
  if (v === "friends") loadShared();
  if (v === "dog") renderDog();
  scrollTo(0, 0);
}
addEventListener("hashchange", route);

/* ================= さんぽ ================= */
const curJob = () => JOBS[new Date().getMonth()];
function renderModes() {
  chips($("modes"), MODES.map((m) => m[1]), MODES.find((m) => m[0] === S.mode)[1], false, (v) => {
    S.mode = MODES.find((m) => m[1] === v)[0];
    if (S.run) { S.run.mode = S.mode; store.set("osanpo.run", S.run); }
    if (S.draft && S.draft.kind === "walk") { S.draft.mode = S.mode; S.draft.job = S.mode === "job" ? curJob() : ""; fillForm(); }
    renderWalk();
  });
}
const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? h + ":" + pad(m) + ":" + pad(s % 60) : pad(m) + ":" + pad(s % 60); };
function renderWalk() {
  renderModes();
  const jl = $("jobLine"); jl.classList.toggle("hide", S.mode !== "job"); jl.textContent = "今月のおしごと：" + curJob();
  const running = !!S.run, drafting = !!S.draft;
  $("heroBand").classList.toggle("walking", running);
  $("modes").classList.toggle("hide", drafting && S.draft.kind === "rest");
  $("timer").classList.toggle("hide", drafting);
  $("gpsLine").classList.toggle("hide", !running);
  $("cancelBtn").classList.toggle("hide", !running && !drafting);
  $("lateBtn").classList.toggle("hide", running || drafting);
  $("restBtn").classList.toggle("hide", running || drafting);
  const mb = $("mainBtn");
  if (running) { mb.textContent = "さんぽおわり"; mb.classList.remove("hide"); $("heroSub").textContent = "画面はつけたままにしておくと、ルートがきれいに残ります"; }
  else if (drafting) { mb.classList.add("hide"); $("heroSub").textContent = S.draft.kind === "rest" ? "きょうはおやすみの日" : "おかえりなさい！下で記録を仕上げよう"; }
  else { mb.textContent = "さんぽスタート"; mb.classList.remove("hide"); $("heroSub").textContent = S.profile?.name ? S.profile.name + "と出発しよう" : "まずは「うちの子」で名前を登録してね"; $("timer").textContent = "00:00"; }
  $("rec").classList.toggle("hide", !drafting);
  tick();
}
function tick() { if (S.run) $("timer").textContent = fmt(Date.now() - S.run.start); }
setInterval(tick, 1000);

function newDraft(kind, minutes, startTs, extra = {}) {
  const st = startTs || Date.now();
  const km = extra.km ?? Math.round(((minutes || 0) / 60) * 3.5 * 10) / 10;
  S.draft = { kind, mode: S.mode, date: ymd(new Date(st)), slot: slotOf(st), minutes: minutes || 0, km, kmTouched: extra.km != null, route: extra.route || [], place: "", weather: "", temp: "", events: [], reason: "", note: "", photos: [], share: true, title: "", body: "", job: S.mode === "job" ? curJob() : "" };
  saveDraft(); fillForm(); renderWalk();
  setTimeout(() => $("rec").scrollIntoView({ behavior: "smooth", block: "start" }), 60);
}
const saveDraft = () => store.set("osanpo.draft", S.draft ? { ...S.draft, photos: [] } : null);

$("mainBtn").onclick = () => {
  if (!S.run) { S.run = { start: Date.now(), mode: S.mode, pts: [], dist: 0 }; store.set("osanpo.run", S.run); startGps(); renderWalk(); return; }
  stopGps();
  const r = S.run, min = Math.max(1, Math.round((Date.now() - r.start) / 60000));
  S.mode = r.mode || S.mode; S.run = null; store.set("osanpo.run", null);
  const gps = r.pts.length > 1 && r.dist > 30;
  newDraft("walk", min, r.start, gps ? { km: Math.round(r.dist / 10) / 100, route: r.pts } : {});
};
$("lateBtn").onclick = () => newDraft("walk", 30);
$("restBtn").onclick = () => newDraft("rest", 0);
$("cancelBtn").onclick = (e) => {
  const b = e.currentTarget;
  if (b.dataset.c !== "1") { b.dataset.c = "1"; b.textContent = "本当にやめる？（もう一度押す）"; setTimeout(() => { b.dataset.c = ""; b.textContent = "記録をやめる"; }, 3000); return; }
  b.dataset.c = ""; b.textContent = "記録をやめる";
  stopGps(); S.run = null; store.set("osanpo.run", null); S.draft = null; saveDraft(); renderWalk();
};

let recMap = null;
function fillForm() {
  const d = S.draft; if (!d) return;
  const rest = d.kind === "rest";
  $("walkFields").classList.toggle("hide", rest); $("restFields").classList.toggle("hide", !rest);
  $("recTitle").textContent = rest ? "おさんぽ欠席届" : d.mode === "job" ? "きょうのおしごと（" + d.job + "）" : d.mode === "out" ? "きょうのおでかけ" : SL(d.slot) + "のおさんぽ";
  $("genBtn").textContent = rest ? "欠席届を書いてもらう" : d.mode === "job" ? "日報を書いてもらう" : "日記を書いてもらう";
  $("placeBox").classList.toggle("hide", d.mode !== "out");
  $("fDate").value = d.date; $("fDateR").value = d.date; $("fMin").value = d.minutes; $("fKm").value = d.km; $("fPlace").value = d.place; $("fNote").value = d.note; $("fShare").checked = d.share;
  $("kmHint").textContent = d.route?.length > 1 ? "GPSで測った距離です。必要なら書きかえてね。" : "時間から目安を入れています。歩数計アプリなどの数字があれば書きかえてね。";
  if (!d.slot) d.slot = "朝";
  chips($("cSlot"), SLOTS, d.slot, false, (v) => { d.slot = v; saveDraft(); fillForm(); });
  chips($("cWeather"), WEATHER, d.weather, false, (v) => { d.weather = d.weather === v ? "" : v; saveDraft(); fillForm(); });
  chips($("cTemp"), TEMP, d.temp, false, (v) => { d.temp = d.temp === v ? "" : v; saveDraft(); fillForm(); });
  chips($("cEvents"), EVENTS, d.events, true, (v) => { d.events = d.events.includes(v) ? d.events.filter((x) => x !== v) : [...d.events, v]; saveDraft(); fillForm(); });
  chips($("cReason"), REASONS, d.reason, false, (v) => { d.reason = d.reason === v ? "" : v; saveDraft(); fillForm(); });
  renderThumbs();
  const hasRoute = !rest && d.route?.length > 1;
  $("recMapBox").classList.toggle("hide", !hasRoute);
  if (hasRoute && !recMap) recMap = drawMap($("recMap"), d.route);
  if (!hasRoute && recMap) { recMap.remove(); recMap = null; }
  $("paper").classList.toggle("hide", !d.body && !S.gen);
  if (d.body) { $("pTitle").textContent = d.title; $("pBody").textContent = d.body; $("pSig").textContent = sig(); $("saveBtn").classList.remove("hide"); }
}
const sig = () => (S.profile?.name || "うちの子") + " より";
const bindIn = (id, k, num) => $(id).addEventListener("input", (e) => { if (!S.draft) return; S.draft[k] = num ? Number(e.target.value) || 0 : e.target.value; saveDraft(); });
bindIn("fDate", "date"); bindIn("fDateR", "date"); bindIn("fMin", "minutes", 1); bindIn("fKm", "km", 1); bindIn("fPlace", "place"); bindIn("fNote", "note");
$("fMin").addEventListener("change", () => { if (S.draft && !S.draft.kmTouched) { S.draft.km = Math.round((S.draft.minutes / 60) * 3.5 * 10) / 10; $("fKm").value = S.draft.km; } });
$("fKm").addEventListener("input", () => { if (S.draft) S.draft.kmTouched = true; });
$("fShare").onchange = (e) => { if (S.draft) { S.draft.share = e.target.checked; saveDraft(); } };

function shrink(file) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => { const m = 1280, s = Math.min(1, m / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.toBlob((b) => (b ? res(b) : rej(new Error("blob"))), "image/jpeg", 0.8); };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error("img")); };
    img.src = u;
  });
}
$("fPhoto").onchange = async (e) => {
  const fs = [...e.target.files]; e.target.value = ""; if (!S.draft) return;
  for (const f of fs) { if (S.draft.photos.length >= 3) { toast("写真は3枚までです"); break; } try { const b = await shrink(f); S.draft.photos.push({ blob: b, url: URL.createObjectURL(b) }); } catch { toast("この写真は読み込めませんでした"); } }
  renderThumbs();
};
function renderThumbs() {
  const d = S.draft, t = $("thumbs"); if (!d) { t.innerHTML = ""; return; }
  t.innerHTML = d.photos.map((p, i) => `<div><img src="${p.url}" alt="写真${i + 1}"><button type="button" data-i="${i}">はずす</button></div>`).join("");
  t.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; d.photos.splice(+b.dataset.i, 1); renderThumbs(); };
}

/* ================= AI日記 ================= */
function prompt(d) {
  const p = S.profile || {}, name = p.name || "うちの子";
  const fp = p.fp === "自分の名前" ? name : p.fp || "ぼく", owner = p.owner || "飼い主さん";
  const weird = Math.random() < 0.12;
  const L = (arr) => arr.filter(Boolean).map((x) => "- " + x).join("\n");
  const prof = L([`名前：${name}`, p.breed && `犬種：${p.breed}`, `一人称：${fp}`, `飼い主の呼び方：${owner}`, p.chars?.length && `性格：${p.chars.join("、")}`, p.like && `好きなもの：${p.like}`, p.hate && `苦手なもの：${p.hate}`, p.extra && `ふだんのこと（参考。きょう起きたことではない）：${p.extra}`]);
  let today, style, len;
  if (d.kind === "rest") {
    today = L([`日付：${jpDate(d.date)}`, `おやすみの理由：${d.reason || "とくに書いてない"}`, d.note && `${owner}のメモ：${d.note}`]);
    style = "近所の犬たちの「わんわん町内会」に回す、おさんぽの欠席届を書きます。宛名は「わんわん町内会 回覧板係さま」。理由を犬なりに解釈して（少し勘違いしてもよい）、明日への意気ごみで締める。かしこまった届け出の形式と、犬らしいゆるさのギャップでくすっと笑えるように。";
    len = "120〜180字";
  } else {
    const others = S.walks.filter((w) => w.kind === "walk" && w.date === d.date).map((w) => w.slot).filter(Boolean).map(SL);
    const ev = d.events.length ? d.events.map((e) => `${name}が${e}`).join("、") : "とくになし（だれにも会っていない、ふつうのおさんぽ）";
    today = L([`日付：${jpDate(d.date)}`, `時間帯：${SL(d.slot)}のおさんぽ`, others.length && `この日は${[...new Set(others)].join("・")}にもおさんぽ済み`, `おさんぽ時間：約${d.minutes}分`, `距離：約${d.km}km`, d.weather && `天気：${d.weather}`, d.temp && `体感：${d.temp}`, d.place && `行き先：${d.place}`, `きょうのできごと：${ev}`, d.note && `${owner}のメモ（いちばん大事な事実）：${d.note}`]);
    if (d.mode === "job") { style = `今月のおしごと「${d.job}」として、きょうのおさんぽを業務日報にまとめます。本文は【本日の業務】【成果】【反省点】【明日の目標】の見出しで。まじめな日報の形式で、中身は犬の目線のズレた成果報告にする。`; len = "250〜350字"; }
    else if (d.mode === "out") { style = `いつもと違う特別なおでかけの日記です。いつもの散歩と比べながら、行き先での気持ちを鮮やかに書く。`; len = "250〜350字"; }
    else { style = `きょうの${SL(d.slot)}のおさんぽの日記です。`; len = "180〜260字"; }
  }
  return `あなたは犬の「${name}」です。${owner}には内緒で、こっそり日記を書いています。

# ${name}のプロフィール（性格や口ぐせのもと。ここに書いてあることは、きょう起きたことではありません）
${prof}

# きょうの事実（日記に書いてよいできごとは、ここにあるものだけです）
${today}

# いちばん大事なルール
- 「きょうの事実」にない人・犬・猫・車・場所・できごとを登場させない。プロフィールの「ふだんのこと」も、きょうの事実に書いていなければ起きていない。
- できごとの主語は${name}。たとえば「${name}がほえた」は${name}がほえたのであって、ほえられたのではない。何にほえたかがわからないときは、相手を作らずに「なんだか気になって」くらいにする。
- だれにも会っていないなら、だれにも会っていない日として書く。
- 想像してよいのは、${name}が感じたこと（におい、風、地面の感じ、${owner}の様子、気持ち）だけ。

# 書き方
- ${style}
- 一人称は「${fp}」、飼い主のことは「${owner}」と呼ぶ。
- 性格（${p.chars?.length ? p.chars.join("、") : "プロフィール"}）が、できごとへの反応や考え方ににじむようにする。好きなもの・苦手なものは、事実に関係するときだけ使う。
- 時間や距離の数字は、犬らしい感じ方で自然にまぜる（説明くさくしない）。
- 犬が書いたように、ひらがな多めで短い文。人間の事情は少し勘違いしていてもよい。
- 「またあしたも〜ますように」のような決まり文句で終わらない。${name}らしいひとことで締める。
- 絵文字や顔文字、マークダウン記号（#や*）は使わない。長さは${len}。${weird ? "\n- きょうは少しだけヘンテコな日記にする（夢と現実がまざる、謎の持論を語る など）。ただし事実は変えない。" : ""}

# 出力形式
1行目に「タイトル：」に続けて15字以内のタイトル。2行目から本文。ほかには何も書かない。`;
}
function parse(t) {
  const lines = String(t || "").replace(/\r/g, "").replace(/\*\*/g, "").split("\n");
  let title = "", i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const m = (lines[i] || "").match(/^\s*タイトル\s*[:：]\s*(.*)$/);
  if (m) { title = m[1].trim(); i++; }
  return { title, body: lines.slice(i).join("\n").trim() };
}
const AI_ERR = { limit: "きょうはもうたくさん書いたみたい。また明日ね（1日の回数上限）", busy: "いまは混みあっています。1分ほど待ってからもう一度ためしてね", not_member: "このアカウントはまだメンバーに登録されていません", no_api_key: "AIのキーが設定されていません（管理者向け：GEMINI_API_KEY を確認）" };
async function generate() {
  const d = S.draft; if (!d || S.gen) return;
  if (d.kind === "rest" && !d.reason && !d.note) { toast("理由かメモを入れてね"); return; }
  S.gen = true;
  $("paper").classList.remove("hide"); $("pTitle").textContent = ""; $("pBody").textContent = "えんぴつをくわえて考え中…"; $("pSig").textContent = "";
  $("pActs").classList.add("hide"); $("genBtn").disabled = true;
  $("paper").scrollIntoView({ behavior: "smooth", block: "nearest" });
  try {
    const { data, error } = await sb.functions.invoke("diary", { body: { prompt: prompt(d) } });
    if (error) {
      let code = "";
      let detail = "";
      try { const j = await error.context?.json(); code = j?.error || ""; detail = j?.detail || ""; } catch { /* */ }
      if (detail) console.error("diary:", detail);
      throw new Error(code || "x");
    }
    const p = parse(data?.text);
    if (!p.body) throw new Error("empty");
    d.title = p.title || (d.kind === "rest" ? "おさんぽ欠席届" : SL(d.slot) + "のおさんぽ"); d.body = p.body; saveDraft();
    $("pTitle").textContent = d.title; $("pBody").textContent = d.body; $("pSig").textContent = sig();
  } catch (e) {
    $("pBody").textContent = AI_ERR[e.message] || "うまく書けなかったみたい。もう一度ためしてね。";
  } finally {
    S.gen = false; $("genBtn").disabled = false; $("pActs").classList.remove("hide"); $("saveBtn").classList.toggle("hide", !d.body);
  }
}
$("genBtn").onclick = generate; $("regenBtn").onclick = generate;

/* ================= 保存 ================= */
async function save(withDiary) {
  const d = S.draft; if (!d || !S.user) return;
  if (!withDiary) { d.title = d.kind === "rest" ? "おやすみ" : ""; d.body = ""; }
  const btns = [$("saveBtn"), $("saveNoAi")]; btns.forEach((b) => (b.disabled = true));
  const id = "w" + Date.now();
  try {
    const paths = [];
    for (let i = 0; i < d.photos.length; i++) {
      const path = `${S.user.id}/${id}_${i}.jpg`;
      const { error } = await sb.storage.from("photos").upload(path, d.photos[i].blob, { contentType: "image/jpeg", upsert: true });
      if (error) throw error;
      paths.push(path);
    }
    const rest = d.kind === "rest";
    const data = { kind: d.kind, mode: rest ? "rest" : d.mode, date: d.date, slot: rest ? "" : d.slot || "", minutes: rest ? 0 : +d.minutes || 0, km: rest ? 0 : +d.km || 0, route: rest ? [] : d.route || [], place: d.place, weather: d.weather, temp: d.temp, events: d.events, reason: d.reason, note: d.note, photos: paths, share: !!d.share, title: d.title, body: d.body, job: d.job, createdAt: Date.now() };
    const { error } = await sb.from("walks").insert({ id, data });
    if (error) throw error;
    S.walks.push({ id, ...data });
    S.draft = null; saveDraft(); if (recMap) { recMap.remove(); recMap = null; }
    renderWalk(); toast("日記帳に保存しました");
    syncShared();
  } catch (e) {
    console.error(e); toast("保存できませんでした。電波を確認してもう一度ためしてね");
  } finally { btns.forEach((b) => (b.disabled = false)); }
}
$("saveBtn").onclick = () => save(true); $("saveNoAi").onclick = () => save(false);

const SO = (v) => SLOTS.indexOf(v);
const cmp = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : SO(b.slot) - SO(a.slot) || (b.createdAt || 0) - (a.createdAt || 0));
async function syncShared() {
  if (!S.user || !S.profile?.name) return;
  const entries = S.walks.filter((w) => w.share && w.body).sort(cmp).slice(0, 30).map((w) => ({ date: w.date, slot: w.slot || "", mode: w.mode, title: w.title, body: w.body, km: w.km, minutes: w.minutes, kind: w.kind }));
  await sb.from("shared").upsert({ user_id: S.user.id, dog: S.profile.name, breed: S.profile.breed || "", entries, updated_at: new Date().toISOString() });
}

/* ================= 日記帳 ================= */
function renderDiary() {
  const now = new Date(); if (!S.cal) S.cal = { y: now.getFullYear(), m: now.getMonth() };
  const ym = S.cal.y + "-" + pad(S.cal.m + 1);
  const walks = S.walks.filter((w) => w.kind === "walk"), mon = walks.filter((w) => w.date.startsWith(ym));
  const km = mon.reduce((a, w) => a + (+w.km || 0), 0), min = mon.reduce((a, w) => a + (+w.minutes || 0), 0);
  const days = new Set(walks.map((w) => w.date)); let st = 0; const c = new Date(); if (!days.has(ymd(c))) c.setDate(c.getDate() - 1); while (days.has(ymd(c))) { st++; c.setDate(c.getDate() - 1); }
  $("stats").innerHTML = [[mon.length + "回", "今月のさんぽ"], [km.toFixed(1) + "km", "今月の距離"], [min >= 60 ? Math.floor(min / 60) + "時間" + (min % 60 ? (min % 60) + "分" : "") : min + "分", "今月の時間"], [st + "日", "れんぞく"]].map(([b, s]) => `<div class="stat"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join("");
  $("calTitle").textContent = S.cal.y + "年" + (S.cal.m + 1) + "月";
  const first = new Date(S.cal.y, S.cal.m, 1).getDay(), n = new Date(S.cal.y, S.cal.m + 1, 0).getDate(), today = ymd();
  const byDay = {}; S.walks.forEach((w) => (byDay[w.date] ??= []).push(w));
  let h = [...WD].map((x) => `<div class="dw">${x}</div>`).join("") + "<div></div>".repeat(first);
  for (let i = 1; i <= n; i++) {
    const ds = ym + "-" + pad(i), ws = byDay[ds] || [], wk = ws.filter((x) => x.kind === "walk").length, r = !wk && ws.length;
    h += `<button type="button" class="d${wk ? " w" : r ? " r" : ""}${ds === today ? " t" : ""}" data-d="${ds}" aria-label="${i}日${wk ? " さんぽ" + wk + "回" : r ? " おやすみ" : ""}">${i}${wk > 1 ? "<small>×" + wk + "</small>" : ""}</button>`;
  }
  $("cal").innerHTML = h;
  const list = S.walks.slice().sort(cmp);
  $("entries").innerHTML = list.length ? list.map(entryHtml).join("") : `<div class="empty">${S.loaded ? "まだ日記がありません。きょうのおさんぽから始めよう。" : "読み込み中…"}</div>`;
}
function entryHtml(w) {
  const t = MODE_TAG[w.mode] || MODE_TAG.daily;
  const info = w.kind === "rest" ? esc(w.reason || "") : `${esc(w.minutes)}分・${esc(w.km)}km${w.weather ? "・" + esc(w.weather) : ""}${w.place ? "・" + esc(w.place) : ""}`;
  const body = w.body || w.note || "";
  return `<article class="entry clamp" id="e-${esc(w.id)}" data-id="${esc(w.id)}"><div class="meta"><span>${esc(jpDate(w.date))}${w.slot ? " " + esc(w.slot) : ""}</span><span class="tag ${t[1]}">${t[0]}</span><span>${info}</span>${w.photos?.length ? "<span>写真" + w.photos.length + "枚</span>" : ""}${w.route?.length > 1 ? "<span>ルートあり</span>" : ""}</div>${w.title ? `<h3>${esc(w.title)}</h3>` : ""}${body ? `<div class="tx">${esc(body)}</div>` : ""}${w.events?.length ? `<p class="note">${esc(w.events.join("・"))}</p>` : ""}<div class="mapslot"></div><div class="ph"></div><div class="foot"><button class="link" data-a="open">ひらく</button><button class="link" data-a="card">画像カードにする</button><button class="link" data-a="del">削除</button></div></article>`;
}
const photoCache = {};
async function photoUrl(path) {
  if (photoCache[path]) return photoCache[path];
  const { data, error } = await sb.storage.from("photos").download(path);
  if (error || !data) return null;
  return (photoCache[path] = URL.createObjectURL(data));
}
$("entries").onclick = async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const art = b.closest(".entry"), id = art.dataset.id, w = S.walks.find((x) => x.id === id); if (!w) return;
  if (b.dataset.a === "card") { openCard(w); return; }
  if (b.dataset.a === "open") {
    const closed = art.classList.toggle("clamp"); b.textContent = closed ? "ひらく" : "とじる";
    if (!closed && !art.dataset.l) {
      art.dataset.l = 1;
      if (w.route?.length > 1) { const m = document.createElement("div"); m.className = "map"; art.querySelector(".mapslot").appendChild(m); drawMap(m, w.route); }
      const ph = art.querySelector(".ph");
      for (const p of w.photos || []) { const u = await photoUrl(p); if (u) { const im = new Image(); im.src = u; im.alt = "おさんぽの写真"; ph.appendChild(im); } }
    }
  } else if (b.dataset.a === "del") {
    if (b.dataset.c !== "1") { b.dataset.c = "1"; b.textContent = "本当に削除（元に戻せません）"; setTimeout(() => { if (b.isConnected) { b.dataset.c = ""; b.textContent = "削除"; } }, 3500); return; }
    try {
      if (w.photos?.length) await sb.storage.from("photos").remove(w.photos);
      const { error } = await sb.from("walks").delete().eq("id", id); if (error) throw error;
      S.walks = S.walks.filter((x) => x.id !== id); renderDiary(); syncShared(); toast("削除しました");
    } catch { toast("削除できませんでした"); }
  }
};
$("cal").onclick = (e) => { const b = e.target.closest(".d"); if (!b) return; const w = S.walks.filter((x) => x.date === b.dataset.d).sort(cmp)[0]; if (w) $("e-" + w.id)?.scrollIntoView({ behavior: "smooth", block: "center" }); };
$("calPrev").onclick = () => { S.cal.m--; if (S.cal.m < 0) { S.cal.m = 11; S.cal.y--; } renderDiary(); };
$("calNext").onclick = () => { S.cal.m++; if (S.cal.m > 11) { S.cal.m = 0; S.cal.y++; } renderDiary(); };

/* ================= 画像カード ================= */
const FONT = '"Zen Maru Gothic","Hiragino Maru Gothic ProN","Hiragino Sans",sans-serif';
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
function rr(x, X, Y, W, H, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); }
function wrap(x, text, maxW) {
  const out = [];
  for (const para of String(text || "").split("\n")) {
    if (!para.trim()) { if (out.length) out.push(""); continue; }
    let line = "";
    for (const ch of para) { const t = line + ch; if (x.measureText(t).width > maxW && line) { if ("、。」』）！？…ーっゃゅょ".includes(ch)) { out.push(t); line = ""; continue; } out.push(line); line = ch; } else line = t; }
    if (line) out.push(line);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}
function drawRoute(x, route, X, Y, W, H) {
  const la = route.map((p) => p[0]), lo = route.map((p) => p[1]);
  const mnLa = Math.min(...la), mxLa = Math.max(...la), mnLo = Math.min(...lo), mxLo = Math.max(...lo);
  const k = Math.cos(rad((mnLa + mxLa) / 2)), sw = (mxLo - mnLo) * k || 1e-6, sh = mxLa - mnLa || 1e-6;
  const s = Math.min((W - 40) / sw, (H - 40) / sh), ox = X + (W - sw * s) / 2, oy = Y + (H - sh * s) / 2;
  const P = (p) => [ox + (p[1] - mnLo) * k * s, oy + (mxLa - p[0]) * s];
  rr(x, X, Y, W, H, 26); x.fillStyle = "#f3ead8"; x.fill();
  x.beginPath(); route.forEach((p, i) => { const [a, b] = P(p); i ? x.lineTo(a, b) : x.moveTo(a, b); });
  x.strokeStyle = "#567a52"; x.lineWidth = 9; x.lineJoin = "round"; x.lineCap = "round"; x.stroke();
  [[route[0], "#b07a2c"], [route[route.length - 1], "#d9506f"]].forEach(([p, c]) => { const [a, b] = P(p); x.beginPath(); x.arc(a, b, 13, 0, 7); x.fillStyle = c; x.fill(); x.lineWidth = 5; x.strokeStyle = "#fff"; x.stroke(); });
}
async function makeCard(w) {
  try { await Promise.all(["900 60px", "500 38px", "700 30px"].map((f) => document.fonts.load(f + ' "Zen Maru Gothic"'))); } catch { /* */ }
  const W = 1080, P = 88, IW = W - P * 2, c = document.createElement("canvas"), x = c.getContext("2d");
  x.font = `900 58px ${FONT}`; const tl = wrap(x, w.title || "", IW);
  x.font = `500 37px ${FONT}`; const bl = wrap(x, w.body || w.note || "", IW);
  let photo = null; if (w.photos?.length) { try { const u = await photoUrl(w.photos[0]); if (u) photo = await loadImg(u); } catch { /* */ } }
  let dog = null; try { dog = await loadImg("dog.webp"); } catch { /* */ }
  const route = w.route?.length > 1 ? w.route : null;
  const topH = photo ? 620 : route ? 440 : dog ? 360 : 0;
  const need = P + 60 + (topH ? topH + 44 : 0) + tl.length * 72 + 28 + bl.length * 64 + 150 + P;
  const H = Math.max(need, 1350), off = Math.round((H - need) / 2);
  c.width = W; c.height = H;
  x.fillStyle = "#f8eedb"; x.fillRect(0, 0, W, H); rr(x, 36, 36, W - 72, H - 72, 44); x.fillStyle = "#fffdf8"; x.fill();
  let y = P + 34 + off;
  const t = MODE_TAG[w.mode] || MODE_TAG.daily;
  x.font = `700 30px ${FONT}`; x.fillStyle = "#9a5f14"; x.textAlign = "left"; x.fillText("ひみつのおさんぽ日記", P, y);
  x.textAlign = "right"; x.fillStyle = "#7a6656"; x.fillText(jpDate(w.date) + (w.slot ? " " + w.slot : "") + "　" + t[0], W - P, y); x.textAlign = "left";
  y += 34;
  if (photo) { x.save(); rr(x, P, y, IW, 620, 30); x.clip(); const s = Math.max(IW / photo.width, 620 / photo.height), pw = photo.width * s, ph = photo.height * s; x.drawImage(photo, P + (IW - pw) / 2, y + (620 - ph) / 2, pw, ph); x.restore(); y += 620 + 44; }
  else if (route) { drawRoute(x, route, P, y, IW, 440); if (dog) x.drawImage(dog, W - P - 170, y + 440 - 160, 170, 170); y += 440 + 44; }
  else if (dog) { x.drawImage(dog, (W - 360) / 2, y, 360, 360); y += 360 + 44; }
  x.fillStyle = "#2b1d12"; x.font = `900 58px ${FONT}`; for (const l of tl) { y += 60; x.fillText(l, P, y); y += 12; }
  y += 28; x.font = `500 37px ${FONT}`; x.fillStyle = "#3a2a1d"; for (const l of bl) { y += 44; x.fillText(l, P, y); y += 20; }
  y += 60;
  const info = w.kind === "rest" ? w.reason || "" : [`${w.minutes}分`, `${w.km}km`, w.weather, w.place].filter(Boolean).join("・");
  x.font = `700 30px ${FONT}`; x.fillStyle = "#7a6656"; x.fillText(info, P, y);
  const nm = (S.profile?.name || "うちの子") + " より"; x.font = `700 36px ${FONT}`; x.fillStyle = "#9a5f14"; x.textAlign = "right";
  if (photo && dog) { x.drawImage(dog, W - P - 150, H - P - 150, 150, 150); x.fillText(nm, W - P - 162, H - P - 40); } else x.fillText(nm, W - P, y);
  x.textAlign = "left";
  return c;
}
let cardBlob = null, cardName = "", cardUrl = "";
async function openCard(w) {
  $("cardModal").classList.remove("hide"); $("cardImg").removeAttribute("src"); $("cardNote").textContent = "カードを作っています…"; $("cardSave").disabled = true; cardBlob = null;
  try {
    const c = await makeCard(w);
    cardBlob = await new Promise((r) => c.toBlob(r, "image/png"));
    if (cardUrl) URL.revokeObjectURL(cardUrl); cardUrl = URL.createObjectURL(cardBlob); $("cardImg").src = cardUrl;
    cardName = "osanpo-" + w.date + (w.slot ? "-" + w.slot : "") + ".png";
    $("cardSave").disabled = false;
    $("cardNote").textContent = "保存した画像をLINEやSNSで送れます。うまく保存できないときは画像を長押ししてね。";
  } catch { $("cardNote").textContent = "カードを作れませんでした。もう一度ためしてね"; }
}
$("cardSave").textContent = "保存・送る";
$("cardSave").onclick = async () => {
  if (!cardBlob) return;
  const file = new File([cardBlob], cardName, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; } }
  const a = document.createElement("a"); a.href = cardUrl; a.download = cardName; document.body.appendChild(a); a.click(); a.remove();
};
$("cardClose").onclick = () => $("cardModal").classList.add("hide");
$("cardModal").onclick = (e) => { if (e.target.id === "cardModal") $("cardModal").classList.add("hide"); };
addEventListener("keydown", (e) => { if (e.key === "Escape") $("cardModal").classList.add("hide"); });

/* ================= みんなの日記 ================= */
async function loadShared() {
  $("feed").innerHTML = '<div class="empty">読み込み中…</div>';
  const { data, error } = await sb.from("shared").select("user_id,dog,breed,entries");
  if (error) { $("feed").innerHTML = '<div class="empty">読み込めませんでした</div>'; return; }
  S.shared = data || []; renderFeed();
}
function renderFeed() {
  const all = [];
  S.shared.forEach((f) => (Array.isArray(f.entries) ? f.entries : []).forEach((en) => all.push({ ...en, dog: f.dog, breed: f.breed, mine: f.user_id === S.user?.id })));
  all.sort((a, b) => (String(a.date) < String(b.date) ? 1 : String(a.date) > String(b.date) ? -1 : SO(b.slot) - SO(a.slot)));
  $("feed").innerHTML = all.length ? all.slice(0, 80).map((en) => { const t = MODE_TAG[en.mode] || MODE_TAG.daily; return `<article class="fe"><div class="meta note"><span class="dn">${esc(en.dog)}${en.breed ? "（" + esc(en.breed) + "）" : ""}${en.mine ? " ・うちの子" : ""}</span>　${esc(jpDate(en.date))}${en.slot ? " " + esc(en.slot) : ""}　<span class="tag ${t[1]}">${t[0]}</span></div><h3>${esc(en.title)}</h3><div class="tx">${esc(en.body)}</div></article>`; }).join("") : '<div class="empty">まだだれの日記もありません。</div>';
}

/* ================= うちの子 ================= */
let dogTmp = null;
function renderDog() {
  const p = S.profile || {}; dogTmp = { fp: p.fp || "ぼく", chars: [...(p.chars || [])] };
  $("dName").value = p.name || ""; $("dBreed").value = p.breed || ""; $("dOwner").value = p.owner || ""; $("dLike").value = p.like || ""; $("dHate").value = p.hate || ""; $("dExtra").value = p.extra || "";
  $("meMail").textContent = S.user?.email ? "ログイン中：" + S.user.email : "";
  drawDogChips();
}
function drawDogChips() {
  chips($("cFp"), FP, dogTmp.fp, false, (v) => { dogTmp.fp = v; drawDogChips(); });
  chips($("cChar"), CHAR, dogTmp.chars, true, (v) => { dogTmp.chars = dogTmp.chars.includes(v) ? dogTmp.chars.filter((x) => x !== v) : [...dogTmp.chars, v]; drawDogChips(); });
}
$("dSave").onclick = async () => {
  const name = $("dName").value.trim(); if (!name) { toast("名前を入れてね"); return; }
  const p = { name, breed: $("dBreed").value.trim(), owner: $("dOwner").value.trim(), like: $("dLike").value.trim(), hate: $("dHate").value.trim(), extra: $("dExtra").value.trim(), fp: dogTmp.fp, chars: dogTmp.chars };
  $("dSave").disabled = true;
  const { error } = await sb.from("profiles").upsert({ user_id: S.user.id, data: p, updated_at: new Date().toISOString() });
  $("dSave").disabled = false;
  if (error) { console.error(error); toast("保存できませんでした（" + (error.code || error.message || "") + "）"); return; }
  S.profile = p; updateWho(); toast("保存しました"); syncShared(); location.hash = "#walk"; renderWalk();
};
const updateWho = () => { $("who").textContent = S.profile?.name ? S.profile.name + "の日記" : ""; };
$("logoutBtn").onclick = async () => { await sb.auth.signOut(); location.reload(); };

/* ================= ログイン ================= */
const redirectTo = location.origin + location.pathname;
$("googleBtn").onclick = () => sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo, queryParams: { prompt: "select_account" } } });
$("loginOut").onclick = async () => { await sb.auth.signOut(); $("loginOut").classList.add("hide"); $("googleBtn").classList.remove("hide"); $("loginMsg").textContent = "おさんぽを記録すると、うちの子がこっそり日記を書いてくれます。"; };

function showLogin(msg, member) {
  $("login").classList.remove("hide");
  if (msg) $("loginMsg").textContent = msg;
  $("googleBtn").classList.toggle("hide", member === false);
  $("loginOut").classList.toggle("hide", member !== false);
}

async function loadAll() {
  const [p, w] = await Promise.all([sb.from("profiles").select("data").maybeSingle(), sb.from("walks").select("id,data")]);
  if (p.error || w.error) return false;
  S.profile = p.data?.data || null;
  S.walks = (w.data || []).map((r) => ({ id: r.id, ...r.data }));
  S.loaded = true;
  return true;
}

let booted = false;
async function boot() {
  if (booted) return; booted = true;
  if (!CFG.SUPABASE_URL || CFG.SUPABASE_URL.includes("xxxx")) { showLogin("config.js に Supabase の値がまだ入っていません。手順書のステップ6を見てね。", false); $("loginOut").classList.add("hide"); return; }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { showLogin(); return; }
  S.user = session.user;
  const { data: ok } = await sb.rpc("is_member");
  if (!ok) { showLogin(`${S.user.email} はまだメンバーに登録されていません。アプリの管理者にこのメールアドレスを伝えてね。`, false); return; }
  $("login").classList.add("hide");
  await loadAll(); updateWho();
  S.run = store.get("osanpo.run");
  const dr = store.get("osanpo.draft"); if (dr) { S.draft = { ...dr, photos: [] }; S.mode = dr.mode || S.mode; }
  if (S.run) { S.mode = S.run.mode || S.mode; startGps(); showRunDist(); }
  if (!S.profile && !location.hash) location.hash = "#dog";
  route(); renderWalk(); if (S.draft) fillForm();
}
sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_IN" && !S.user) { booted = false; setTimeout(boot, 0); } });
boot();
