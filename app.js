// WoW Tube: everything runs in the browser. Likes, watch later and history live in localStorage.
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const view = $("#view");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const store = {
  get(k, d) { try { const v = localStorage.getItem("wt." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem("wt." + k, JSON.stringify(v)); },
};

let VIDEOS = [], BY = new Map(), META = null, CATS = new Map();
const detailCache = new Map();

const TYPE = { guide: "Guide", explainer: "Explainer", documentary: "Documentary", movie: "Movie", machinima: "Machinima", cinematic: "Cinematic", music: "Music", comedy: "Comedy", talk: "Talk", news: "News", highlights: "Highlights", "kill-video": "Kill video", vod: "Stream VOD", other: "Other" };
const STANCE = { strong_rec: "Strongly recommends", rec: "Recommends", reference: "Cites", joke: "Joke", critical: "Critical", other: "Links" };
const ERA = { classic: "Classic", tbc: "TBC", wotlk: "Wrath", cata: "Cata", mop: "MoP", wod: "WoD", legion: "Legion", bfa: "BfA", shadowlands: "Shadowlands", dragonflight: "Dragonflight", "war-within": "War Within", midnight: "Midnight", forever: "Forever", any: "Any era" };

// ---------- helpers
const fmtDur = (s) => { if (!s) return ""; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`; };
const fmtNum = (n) => n == null ? "" : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + "K" : String(n);
const year = (d) => d ? String(d).slice(0, 4) : "";
const useFrames = () => store.get("frames", true);
const thumb = (id) => useFrames() ? `https://i.ytimg.com/vi/${id}/hq2.jpg` : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
function seeded(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0) / 4294967296; }
function shuffle(a, rnd) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const daySeed = () => { const d = new Date(); return d.getFullYear() * 1000 + d.getMonth() * 40 + d.getDate() + store.get("seedBump", 0); };

const liked = () => store.get("liked", []);
const later = () => store.get("later", []);
const history = () => store.get("history", []);
const toggleList = (k, id) => { let a = store.get(k, []); a = a.includes(id) ? a.filter((x) => x !== id) : [id, ...a]; store.set(k, a); return a.includes(id); };

function credLine(v) {
  const n = v.rp || v.pp;
  const span = v.first && v.last && year(v.first) !== year(v.last) ? `${year(v.first)}–${year(v.last)}` : year(v.last);
  return `<span class="cred">${n} player${n === 1 ? "" : "s"}</span><span class="dot">${esc(span)}</span>`;
}

function card(v, reason) {
  if (!v) return "";
  const r = reason || v.w || v.s;
  return `<a class="card" href="#/v/${v.id}">
    <div class="thumb"><img loading="lazy" src="${thumb(v.id)}" alt="" onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${v.id}/hqdefault.jpg'">
      ${v.dur ? `<span class="dur">${fmtDur(v.dur)}</span>` : ""}
      ${v.gem ? `<span class="badge">Gem</span>` : ""}
      <div class="why">${esc(r)}</div></div>
    <h3>${esc(v.t)}</h3>
    <div class="meta">${esc(v.ch)}<span class="dot">${fmtNum(v.views)} views</span></div>
    <div class="meta">${credLine(v)}<span class="dot">${esc(TYPE[v.ty] || "")}</span></div>
  </a>`;
}

function shelf(title, list, { note = "", more = "", reason } = {}) {
  if (!list.length) return "";
  return `<section class="shelf"><div class="shelf-head"><h2>${esc(title)}</h2>${note ? `<span class="note">${esc(note)}</span>` : ""}${more ? `<a class="more" href="${more}">See all</a>` : ""}</div>
    <div class="row">${list.map((v) => card(v, reason && reason(v))).join("")}</div></section>`;
}

const grid = (list) => list.length ? `<div class="grid">${list.map((v) => card(v)).join("")}</div>` : `<p class="empty">Nothing here yet.</p>`;

// ---------- personal taste: categories and topics of liked and watched videos
function taste() {
  const w = new Map();
  const add = (id, k) => { const v = BY.get(id); if (!v) return; for (const c of v.cat) w.set("c:" + c, (w.get("c:" + c) || 0) + k); for (const t of v.tp) w.set("t:" + t, (w.get("t:" + t) || 0) + k * 0.5); };
  liked().forEach((id) => add(id, 3));
  history().slice(0, 30).forEach((h) => add(h.id, 1));
  store.get("disliked", []).forEach((id) => add(id, -2));
  return w;
}
const tasteScore = (v, w) => v.cat.reduce((s, c) => s + (w.get("c:" + c) || 0), 0) + v.tp.reduce((s, t) => s + (w.get("t:" + t) || 0), 0);

// ---------- pages
function home() {
  document.title = "WoW Tube";
  const rnd = seeded(daySeed());
  const seen = new Set(history().map((h) => h.id));
  const used = new Set();
  const take = (list, n) => { const out = []; for (const v of list) { if (out.length >= n) break; if (used.has(v.id)) continue; used.add(v.id); out.push(v); } return out; };
  const fresh = (l) => l.filter((v) => !seen.has(v.id));

  let html = `<h1>The videos WoW players keep sending each other</h1>
    <p class="sub">${fmtNum(META.videos)} videos that people on the official Blizzard forums recommended again and again, ${esc(META.first_year)}–${esc(META.last_year)}, with what they said about each. Hover a video to see why it's here.</p>`;

  const w = taste();
  const likes = liked();
  if (likes.length) {
    const pool = new Map();
    likes.slice(0, 12).forEach((id) => (BY.get(id)?.rel || []).forEach((r, i) => pool.set(r, (pool.get(r) || 0) + 12 - i)));
    const rel = [...pool.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => BY.get(id)).filter((v) => v && !likes.includes(v.id));
    html += shelf("Forum people who liked what you liked also recommend", take(fresh(rel), 10));
    const forYou = fresh(VIDEOS).map((v) => [v, tasteScore(v, w) + v.sc * 0.4 + rnd()]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
    html += shelf("More like your likes", take(forYou, 10));
  }
  html += shelf("Forum classics", take(shuffle(fresh(VIDEOS).slice(0, 60), rnd), 10), { note: "recommended year after year", more: "#/browse?sort=best" });
  html += shelf("Hidden gems", take(shuffle(fresh(VIDEOS.filter((v) => v.gem)), rnd), 10), { note: "loved on the forums, few views on YouTube", more: "#/browse?gems=1" });
  const recent = fresh(VIDEOS).filter((v) => v.last).sort((a, b) => b.last.localeCompare(a.last));
  html += shelf("Recently recommended", take(recent, 10), { more: "#/browse?sort=recent", reason: (v) => `Last recommended ${v.last}. ${v.w}` });
  const fc = fresh(VIDEOS).filter((v) => v.era.includes("forever") || v.era.includes("classic"));
  html += shelf("Classic and Forever", take(fc, 10), { more: "#/browse?era=classic" });
  const longs = fresh(VIDEOS).filter((v) => v.dur >= 2400);
  html += shelf("Longs", take(shuffle(longs.slice(0, 40), rnd), 10), { note: "40 minutes and up", more: "#/longs" });
  // two topics you have not explored yet
  const explored = new Set([...w.keys()].filter((k) => k.startsWith("c:")).map((k) => k.slice(2)));
  const topics = shuffle([...CATS.values()].filter((c) => c.count >= 4 && !explored.has(c.id)), rnd).slice(0, 3);
  for (const c of topics) html += shelf(c.name, take(VIDEOS.filter((v) => v.cat.includes(c.id)), 10), { note: "a topic you haven't explored", more: `#/c/${c.id}` });
  html += `<p class="meta" style="text-align:center"><button class="btn" id="reshuffle">Shuffle</button></p>`;
  view.innerHTML = html;
  $("#reshuffle").onclick = () => { store.set("seedBump", store.get("seedBump", 0) + 1); home(); window.scrollTo(0, 0); };
}

function filterList(p) {
  let l = VIDEOS;
  if (p.cat) l = l.filter((v) => v.cat.includes(p.cat));
  if (p.ty) l = l.filter((v) => v.ty === p.ty);
  if (p.era) l = l.filter((v) => v.era.includes(p.era) || (p.era === "classic" && v.era.includes("forever")));
  if (p.gems) l = l.filter((v) => v.gem);
  if (p.lv) l = l.filter((v) => v.lv === p.lv);
  if (p.dur === "short") l = l.filter((v) => v.dur && v.dur < 600);
  if (p.dur === "mid") l = l.filter((v) => v.dur >= 600 && v.dur < 2400);
  if (p.dur === "long") l = l.filter((v) => v.dur >= 2400);
  if (p.shelf === "fresh") l = l.filter((v) => v.sh !== "dated");
  const s = p.sort || "best";
  if (s === "recent") l = l.slice().sort((a, b) => (b.last || "").localeCompare(a.last || ""));
  if (s === "new") l = l.slice().sort((a, b) => (b.up || "").localeCompare(a.up || ""));
  if (s === "views") l = l.slice().sort((a, b) => (b.views || 0) - (a.views || 0));
  if (s === "players") l = l.slice().sort((a, b) => b.rp - a.rp || b.sc - a.sc);
  return l;
}

function browse(p, title = "Browse") {
  const l = filterList(p);
  const sel = (name, opts) => `<select data-k="${name}">${opts.map(([v, t]) => `<option value="${v}" ${String(p[name] || "") === v ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  const catOpts = [["", "All topics"], ...[...CATS.values()].map((c) => [c.id, c.name])];
  const tyOpts = [["", "All kinds"], ...Object.entries(TYPE)];
  const eraOpts = [["", "Any era"], ...Object.entries(ERA).filter(([k]) => k !== "any")];
  document.title = title + " · WoW Tube";
  let n = 48;
  view.innerHTML = `<h1>${esc(title)}</h1><p class="sub">${l.length} videos</p>
    <div class="toolbar">
      ${sel("sort", [["best", "Best standing"], ["players", "Most players"], ["recent", "Recently recommended"], ["new", "Newest uploads"], ["views", "Most viewed"]])}
      ${sel("cat", catOpts)} ${sel("ty", tyOpts)} ${sel("era", eraOpts)}
      ${sel("dur", [["", "Any length"], ["short", "Under 10 min"], ["mid", "10–40 min"], ["long", "40 min +"]])}
      ${sel("lv", [["", "Any level"], ["beginner", "Beginner"], ["experienced", "Experienced"]])}
      ${sel("shelf", [["", "Any age"], ["fresh", "Hide dated"]])}
      <label class="chip ${p.gems ? "on" : ""}"><input type="checkbox" data-k="gems" ${p.gems ? "checked" : ""} hidden>Gems only</label>
    </div><div id="res"></div>`;
  const draw = () => { $("#res").innerHTML = grid(l.slice(0, n)) + (l.length > n ? `<button class="btn loadmore" id="more">Show more</button>` : ""); const m = $("#more"); if (m) m.onclick = () => { n += 48; draw(); }; };
  draw();
  view.querySelectorAll("[data-k]").forEach((el) => (el.onchange = () => {
    const q = { ...p };
    const k = el.dataset.k;
    q[k] = el.type === "checkbox" ? (el.checked ? "1" : "") : el.value;
    const qs = Object.entries(q).filter(([, v]) => v).map(([a, b]) => `${a}=${encodeURIComponent(b)}`).join("&");
    location.hash = `#/browse${qs ? "?" + qs : ""}`;
  }));
}

function categories() {
  document.title = "Topics · WoW Tube";
  view.innerHTML = `<h1>Topics</h1><p class="sub">Every video sits in one or two topics. Counts are videos.</p>
    <div class="chips"><a class="chip" href="#/browse?gems=1">Hidden gems</a><a class="chip" href="#/longs">Longs</a><a class="chip" href="#/browse?sort=recent">Recently recommended</a><a class="chip" href="#/browse?era=classic">Classic and Forever</a></div>
    <div class="areas">${META.taxonomy.areas.map((a) => `<div class="area"><h2>${esc(a.name)}</h2>${a.categories.map((c) => `<a href="#/c/${c.id}">${esc(c.name)} <span>${c.count}</span></a>`).join("")}</div>`).join("")}</div>`;
}

// search: weighted words over title, topics, summary, why; topic descriptions act as synonyms
function search(q) {
  document.title = `${q} · WoW Tube`;
  $("#q").value = q;
  const words = q.toLowerCase().split(/[^a-z0-9']+/).filter((w) => w.length > 1);
  const catHit = new Map();
  for (const c of CATS.values()) {
    const hay = (c.name + " " + c.desc).toLowerCase();
    const k = words.filter((w) => hay.includes(w)).length;
    if (k) catHit.set(c.id, k / words.length);
  }
  const scored = [];
  for (const v of VIDEOS) {
    const f = [[v.t + " " + v.ot, 4], [v.tp.join(" "), 3], [v.ch, 2], [v.s + " " + v.w + " " + v.q, 1]];
    let s = 0, hit = 0;
    for (const w of words) {
      let best = 0;
      for (const [text, wt] of f) { const t = text.toLowerCase(); if (t.includes(w)) best = Math.max(best, wt * (new RegExp(`\\b${w.replace(/[^a-z0-9]/g, "")}`).test(t) ? 1.3 : 1)); }
      if (best) hit++;
      s += best;
    }
    for (const c of v.cat) s += (catHit.get(c) || 0) * 2.5;
    if (!s) continue;
    if (words.length > 1 && hit < Math.ceil(words.length / 2) && s < 3) continue;
    scored.push([v, s * (1 + Math.log1p(v.sc) * 0.25)]);
  }
  scored.sort((a, b) => b[1] - a[1]);
  const l = scored.map((x) => x[0]);
  view.innerHTML = `<h1>“${esc(q)}”</h1><p class="sub">${l.length} videos</p>${grid(l.slice(0, 96))}`;
}

async function detail(id) {
  if (!detailCache.has(id)) detailCache.set(id, fetch(`data/v/${id}.json`).then((r) => r.ok ? r.json() : null).catch(() => null));
  return detailCache.get(id);
}

async function watch(id) {
  const v = BY.get(id);
  if (!v) { view.innerHTML = `<p class="empty">That video isn't on WoW Tube.</p>`; return; }
  document.title = v.t + " · WoW Tube";
  const h = history().filter((x) => x.id !== id);
  h.unshift({ id, at: Date.now() });
  store.set("history", h.slice(0, 300));
  const isLiked = liked().includes(id), isLater = later().includes(id);
  const rel = (v.rel || []).map((r) => BY.get(r)).filter(Boolean);
  // fill up "related" with videos sharing topics
  if (rel.length < 10) {
    const have = new Set([id, ...rel.map((x) => x.id)]);
    const more = VIDEOS.filter((o) => !have.has(o.id)).map((o) => [o, o.cat.filter((c) => v.cat.includes(c)).length * 2 + o.tp.filter((t) => v.tp.includes(t)).length * 3 + o.sc * 0.05]).filter((x) => x[1] > 2).sort((a, b) => b[1] - a[1]).slice(0, 12 - rel.length).map((x) => x[0]);
    rel.push(...more);
  }
  view.innerHTML = `<div class="watch"><div>
    <div class="player"><iframe src="https://www.youtube-nocookie.com/embed/${id}?rel=0${store.get("autoplay", false) ? "&autoplay=1" : ""}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="${esc(v.t)}"></iframe></div>
    <h1 class="vtitle">${esc(v.t)}</h1>
    <div class="meta">${esc(v.ch)}<span class="dot">${fmtNum(v.views)} views</span><span class="dot">uploaded ${esc(year(v.up))}</span>${v.dur ? `<span class="dot">${fmtDur(v.dur)}</span>` : ""}</div>
    <div class="actions">
      <button class="btn ${isLiked ? "on" : ""}" id="like">${isLiked ? "Liked" : "Like"}</button>
      <button class="btn ${isLater ? "on" : ""}" id="later">${isLater ? "In watch later" : "Watch later"}</button>
      <button class="btn" id="nope">Not for me</button>
      <a class="btn" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">Open on YouTube</a>
    </div>
    <div class="panel"><h2>What it is</h2><p>${esc(v.s)}</p>
      ${v.w ? `<p><strong>Why players send it:</strong> ${esc(v.w)}</p>` : ""}
      <div class="facts"><span>${esc(TYPE[v.ty] || v.ty)}</span><span>${esc({ beginner: "For beginners", any: "Any level", experienced: "For experienced players" }[v.lv] || "")}</span><span>${esc({ timeless: "Timeless", aging: "Aging a little", dated: "Dated: from an older patch" }[v.sh] || "")}</span>${v.era.filter((e) => e !== "any").map((e) => `<span>${esc(ERA[e] || e)}</span>`).join("")}</div>
      <div class="tags">${v.cat.map((c) => `<a class="tag" href="#/c/${c}">${esc(CATS.get(c)?.name || c)}</a>`).join("")}${v.tp.map((t) => `<a class="tag" href="#/search/${encodeURIComponent(t)}">${esc(t)}</a>`).join("")}</div>
    </div>
    <div class="panel" id="forum"><h2>What the forums said</h2><p class="meta">Loading…</p></div>
    <div class="panel" id="yt"><h2>What YouTube says</h2><p class="meta">Loading…</p></div>
  </div>
  <aside class="side"><div class="shelf-head"><h2>Forum people also recommend</h2></div>${rel.slice(0, 12).map((o) => card(o)).join("")}</aside></div>`;
  window.scrollTo(0, 0);
  $("#like").onclick = (e) => { const on = toggleList("liked", id); e.target.classList.toggle("on", on); e.target.textContent = on ? "Liked" : "Like"; };
  $("#later").onclick = (e) => { const on = toggleList("later", id); e.target.classList.toggle("on", on); e.target.textContent = on ? "In watch later" : "Watch later"; };
  $("#nope").onclick = (e) => { const d = store.get("disliked", []); if (!d.includes(id)) store.set("disliked", [id, ...d]); e.target.textContent = "Noted"; };

  const d = await detail(id);
  if (location.hash !== `#/v/${id}`) return;
  if (!d) { $("#forum").innerHTML = `<h2>What the forums said</h2><p class="meta">Couldn't load.</p>`; return; }
  const ms = d.mentions || [];
  $("#forum").innerHTML = `<h2>What the forums said · ${v.rp} recommending, ${v.rm} separate month${v.rm === 1 ? "" : "s"}</h2>` + ms.map((m) => `
    <div class="mention"><div class="who"><span class="stance st-${m.stance}">${esc(STANCE[m.stance] || m.stance)}</span><span>${esc(m.author || "someone")}</span><span>${esc(m.date)}</span><span>${esc(m.region)} · ${esc(m.board)}</span>${m.likes ? `<span>♥ ${m.likes}</span>` : ""}</div>
      ${m.quote ? `<blockquote>“${esc(m.quote)}”</blockquote>` : ""}
      <div class="ctx">in <a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.thread || "a thread")}</a>${!m.quote && m.text ? ` · ${esc(m.text.slice(0, 220))}` : ""}</div></div>`).join("");
  const cs = d.comments || [];
  $("#yt").innerHTML = `<h2>What YouTube says</h2>${d.yt_take ? `<p>${esc(d.yt_take)}</p>` : ""}` + (cs.length ? cs.map((c) => `<div class="comment">${esc(c.text)} <span class="likes">♥ ${fmtNum(c.likes)}</span></div>`).join("") : `<p class="meta">No comments fetched.</p>`) +
    (d.chapters?.length ? `<p class="meta" style="margin-top:10px">Chapters: ${d.chapters.map(esc).join(" · ")}</p>` : "");
}

function listPage(title, ids, emptyMsg) {
  document.title = title + " · WoW Tube";
  const l = ids.map((id) => BY.get(id)).filter(Boolean);
  view.innerHTML = `<h1>${esc(title)}</h1><p class="sub">${l.length} videos, kept in this browser only.</p>${l.length ? grid(l) : `<p class="empty">${emptyMsg}</p>`}`;
}

function settings() {
  document.title = "Settings · WoW Tube";
  view.innerHTML = `<div class="prose"><h1>Settings</h1>
    <p><label><input type="checkbox" id="frames" ${useFrames() ? "checked" : ""}> Show a frame from the middle of the video instead of the uploader's thumbnail</label></p>
    <p><label><input type="checkbox" id="auto" ${store.get("autoplay", false) ? "checked" : ""}> Autoplay when a video opens</label></p>
    <p><button class="btn" id="clear">Clear likes, watch later and history</button></p></div>`;
  $("#frames").onchange = (e) => store.set("frames", e.target.checked);
  $("#auto").onchange = (e) => store.set("autoplay", e.target.checked);
  $("#clear").onclick = () => { ["liked", "later", "history", "disliked"].forEach((k) => store.set(k, [])); $("#clear").textContent = "Cleared"; };
}

function about() {
  document.title = "About · WoW Tube";
  view.innerHTML = `<div class="prose"><h1>About WoW Tube</h1>
  <p>YouTube's recommendations are tuned for watch time. The official World of Warcraft forums are full of people answering "what should I watch?" with the guide, the lore video or the PvP movie that actually helped them. WoW Tube collects those answers.</p>
  <h2>How it was built</h2>
  <ol>
   <li><strong>Read the forums.</strong> Every post on the US and EU World of Warcraft forums (classes, Classic, Forever, gameplay, guides, lore, PvP, development and general discussion) that links YouTube, from ${esc(META.first_year)} to ${esc(META.last_year)}. ${fmtNum(META.posts)} posts.</li>
   <li><strong>Read YouTube.</strong> For every video more than one person linked: its details and its top comments.</li>
   <li><strong>Read each post with Claude.</strong> A link isn't always a recommendation. Claude read each post with its thread title and judged it: recommending the video, citing it, joking, or criticising it. It also picked out a short quote, then wrote a card for each video: what it is, why players send it, what YouTube viewers say, and whether it has aged.</li>
   <li><strong>Rank by lasting recommendations.</strong> A video's standing comes from how many separate months people recommended it in, so being pointed to year after year beats one busy thread. Videos that aren't about Warcraft are dropped.</li>
  </ol>
  <h2>Using it</h2>
  <p>Likes steer the home page. Likes, watch later and history stay in this browser. There are no accounts. Press <kbd>/</kbd> to search.</p>
  <p>Idea from Andrej Karpathy's HackerTube, which does this for Hacker News. Forum quotes link back to their threads; videos play from YouTube.</p>
  <p class="meta">Built ${esc(META.built)} · ${fmtNum(META.videos)} videos.</p></div>`;
}

// ---------- router
function parse() {
  const h = location.hash.slice(1) || "/";
  const [path, qs] = h.split("?");
  const p = Object.fromEntries(new URLSearchParams(qs || ""));
  return { parts: path.split("/").filter(Boolean).map(decodeURIComponent), p };
}

function route() {
  const { parts, p } = parse();
  document.querySelectorAll(".nav a").forEach((a) => a.classList.toggle("on", location.hash.startsWith(a.getAttribute("href"))));
  const [a, b] = parts;
  if (!a) home();
  else if (a === "v") watch(b);
  else if (a === "browse") browse(p);
  else if (a === "longs") browse({ ...p, dur: "long" }, "Longs");
  else if (a === "c") browse({ ...p, cat: b }, CATS.get(b)?.name || "Topic");
  else if (a === "categories") categories();
  else if (a === "search") search(b || "");
  else if (a === "liked") listPage("Liked", liked(), "Like a video and it shows up here, and steers your home page.");
  else if (a === "later") listPage("Watch later", later(), "Nothing saved yet.");
  else if (a === "history") listPage("History", history().map((h) => h.id), "Nothing watched yet.");
  else if (a === "settings") settings();
  else if (a === "about") about();
  else home();
  if (a !== "v") window.scrollTo(0, 0);
}

$("#searchForm").onsubmit = (e) => { e.preventDefault(); const q = $("#q").value.trim(); if (q) location.hash = `#/search/${encodeURIComponent(q)}`; $("#q").blur(); };
document.addEventListener("keydown", (e) => { if (e.key === "/" && document.activeElement.tagName !== "INPUT") { e.preventDefault(); $("#q").focus(); } });
window.addEventListener("hashchange", route);

Promise.all([fetch("data/videos.json").then((r) => r.json()), fetch("data/meta.json").then((r) => r.json())]).then(([v, m]) => {
  VIDEOS = v; META = m;
  BY = new Map(v.map((x) => [x.id, x]));
  for (const a of m.taxonomy.areas) for (const c of a.categories) CATS.set(c.id, c);
  route();
}).catch((e) => { view.innerHTML = `<p class="empty">Couldn't load the video list (${esc(e.message)}).</p>`; });
