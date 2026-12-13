"use strict";
(function () {
  var REPO = "Shinka543/densha-kanban-tokyo";
  var TID_URL = "https://mini-tokyo.appspot.com/tid";
  var INFO_URL = "https://mini-tokyo.appspot.com/traininfo";
  var FALLBACK_URL = "https://raw.githubusercontent.com/" + REPO + "/status/status.json";
  var LIVE_EVERY = 60000; // ブラウザから直接取りに行く間隔
  var ROWS = 4;
  var JST = 9 * 3600000;
  var DOW = ["日", "月", "火", "水", "木", "金", "土"];
  var HOLIDAYS = {
    "2026-01-01": "元日", "2026-01-12": "成人の日", "2026-02-11": "建国記念の日", "2026-02-23": "天皇誕生日",
    "2026-03-20": "春分の日", "2026-04-29": "昭和の日", "2026-05-03": "憲法記念日", "2026-05-04": "みどりの日",
    "2026-05-05": "こどもの日", "2026-05-06": "休日（振替）", "2026-07-20": "海の日", "2026-08-11": "山の日",
    "2026-09-21": "敬老の日", "2026-09-22": "国民の休日", "2026-09-23": "秋分の日", "2026-10-12": "スポーツの日",
    "2026-11-03": "文化の日", "2026-11-23": "勤労感謝の日",
    "2027-01-01": "元日", "2027-01-11": "成人の日", "2027-02-11": "建国記念の日", "2027-02-23": "天皇誕生日",
    "2027-03-21": "春分の日", "2027-03-22": "休日（振替）", "2027-04-29": "昭和の日", "2027-05-03": "憲法記念日",
    "2027-05-04": "みどりの日", "2027-05-05": "こどもの日", "2027-07-19": "海の日", "2027-08-11": "山の日",
    "2027-09-20": "敬老の日", "2027-09-23": "秋分の日", "2027-10-11": "スポーツの日", "2027-11-03": "文化の日",
    "2027-11-23": "勤労感謝の日"
  };
  var DIR_ORDER = ["Inbound", "Outbound", "OuterLoop", "InnerLoop", "Northbound", "Southbound", "Eastbound", "Westbound"];

  var $ = function (id) { return document.getElementById(id); };
  var INDEX = null, cache = {}, mode = "auto", PLAT = {};
  var sel = { op: null, line: null, st: null };
  var live = { delays: {}, info: [], at: 0, src: "", err: "" };
  var lastSig = "", lastHtml = "", lastFoot = "";

  function p2(n) { return (n < 10 ? "0" : "") + n; }
  function dateKey(ms) { var d = new Date(ms + JST); return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()); }
  function hm(ms) { var d = new Date(ms + JST); return p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes()); }
  // 運行日の種別（Mini Tokyo 3D と同じ：日曜・祝日・12/30〜1/3 は休日）
  function calOf(noonMs) {
    var d = new Date(noonMs + JST), dow = d.getUTCDay(), m = d.getUTCMonth(), day = d.getUTCDate();
    if (dow === 0 || HOLIDAYS[dateKey(noonMs)] || (m === 11 && day >= 30) || (m === 0 && day <= 3)) return "Holiday";
    if (dow === 6) return "Saturday";
    return "Weekday";
  }
  function calKeys(c) {
    if (c === "Weekday") return ["Weekday"];
    if (c === "Saturday") return ["SaturdayHoliday", "Saturday"];
    return ["SaturdayHoliday", "Holiday"];
  }

  function getJSON(url, opt) {
    return fetch(url, opt || {}).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }

  // ---------- selection ----------
  function opObj() { return INDEX.operators.filter(function (o) { return o.id === sel.op; })[0] || INDEX.operators[0]; }
  function lineObj() { var o = opObj(); return o.lines.filter(function (l) { return l.name === sel.line; })[0] || o.lines[0]; }
  function stObj() { var l = lineObj(); return l.stations.filter(function (s) { return s.n === sel.st; })[0] || l.stations[0]; }

  function fillSelect(el, items, value) {
    el.innerHTML = "";
    items.forEach(function (it) {
      if (it.group) {
        var g = document.createElement("optgroup"); g.label = it.group;
        it.items.forEach(function (x) { g.appendChild(opt(x)); });
        el.appendChild(g);
      } else el.appendChild(opt(it));
    });
    el.value = value;
    function opt(x) { var o = document.createElement("option"); o.value = x.value; o.textContent = x.label; return o; }
  }

  function syncSelects() {
    var majors = INDEX.operators.filter(function (o) { return o.major; }), others = INDEX.operators.filter(function (o) { return !o.major; });
    var o = opObj(); sel.op = o.id;
    fillSelect($("op"), [
      { group: "首都圏の主要会社", items: majors.map(function (x) { return { value: x.id, label: x.name }; }) },
      { group: "その他", items: others.map(function (x) { return { value: x.id, label: x.name }; }) }
    ], o.id);
    var l = lineObj(); sel.line = l.name;
    fillSelect($("line"), o.lines.map(function (x) { return { value: x.name, label: x.name }; }), l.name);
    var s = stObj(); sel.st = s.n;
    fillSelect($("st"), l.stations.map(function (x) { return { value: x.n, label: x.n }; }), s.n);
    saveSel(sel);
  }

  function saveSel(v) {
    var s = JSON.stringify(v);
    try { localStorage.setItem("dkt-sel", s); } catch (e) {}
    try { document.cookie = "dkt_sel=" + encodeURIComponent(s) + ";max-age=31536000;path=/;SameSite=Lax"; } catch (e) {}
  }

  function loadSavedSel() {
    try {
      var raw = localStorage.getItem("dkt-sel");
      if (raw) { var p = JSON.parse(raw); if (p && p.op) return p; }
    } catch (e) {}
    try {
      var m = document.cookie.match(/(?:^|;\s*)dkt_sel=([^;]+)/);
      if (m) { var c = JSON.parse(decodeURIComponent(m[1])); if (c && c.op) return c; }
    } catch (e) {}
    return null;
  }

  function readHash() {
    var h = location.hash.replace(/^#/, "");
    if (!h) return false;
    var p = h.split("/").map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } });
    sel.op = p[0] || null; sel.line = p[1] || null; sel.st = p[2] || null;
    return true;
  }

  function loadStation() {
    var s = stObj();
    return Promise.all(s.ids.map(function (id) {
      if (cache[id]) return cache[id];
      cache[id] = getJSON("data/st/" + id + ".json").catch(function (e) { delete cache[id]; throw e; });
      return cache[id];
    }));
  }

  // ---------- live data ----------
  function compactTid(list) {
    var m = {};
    (list || []).forEach(function (x) { if (x && x.id && x.delay) m[x.id] = x.delay; });
    return m;
  }
  function retry(url, n) {
    return getJSON(url).catch(function (e) {
      if (n <= 0) throw e;
      return new Promise(function (r) { setTimeout(r, 1500); }).then(function () { return retry(url, n - 1); });
    });
  }
  function fetchFallback() {
    return getJSON(FALLBACK_URL + "?t=" + Math.floor(Date.now() / 60000));
  }
  // Mini Tokyo 3D はときどき 503 を返す（CORS ヘッダなし）ので、1回リトライしてから GitHub Actions 版に切り替える
  function fetchLive() {
    $("refresh").disabled = true;
    var infoP = retry(INFO_URL, 1).catch(function () { return null; });
    return retry(TID_URL, 1)
      .then(function (tid) {
        return infoP.then(function (info) {
          if (info) return { delays: compactTid(tid), info: info, at: Date.now(), src: "Mini Tokyo 3D（直接取得）", err: "" };
          return fetchFallback().then(function (s) { return { delays: compactTid(tid), info: s.info || [], at: Date.now(), src: "Mini Tokyo 3D（直接取得）", err: "" }; },
            function () { return { delays: compactTid(tid), info: [], at: Date.now(), src: "Mini Tokyo 3D（直接取得・運行情報なし）", err: "" }; });
        });
      }, function () {
        return fetchFallback().then(function (s) {
          return { delays: s.delays || {}, info: s.info || [], at: Date.parse(s.fetchedAt) || 0, src: "GitHub Actions 経由（5分ごと）", err: "" };
        });
      })
      .then(function (v) { live = v; }, function () { live.err = "リアルタイムデータを一時的に取得できません"; })
      .then(function () { $("refresh").disabled = false; render(true); });
  }

  // ---------- board ----------
  function render(force) {
    if (!INDEX) return;
    var now = Date.now();
    var local = now + JST;
    var d = new Date(local);
    $("clock").textContent = d.getUTCFullYear() + "年" + (d.getUTCMonth() + 1) + "月" + d.getUTCDate() + "日（" + DOW[d.getUTCDay()] + "） " +
      p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes()) + ":" + p2(d.getUTCSeconds()) + " JST";
    var sig = sel.op + sel.line + sel.st + mode + Math.floor(now / 15000) + live.at + live.err;
    if (!force && sig === lastSig) return;
    lastSig = sig;
    var o = opObj(), l = lineObj(), s = stObj();
    $("stname").textContent = s.n + "（" + o.name.replace(/（.*）/, "") + " " + l.name + "）";
    loadStation().then(function (files) { draw(files, o, l, s, now); }).catch(function () {
      $("boards").innerHTML = '<div class="board"><div class="led"><div class="empty">時刻表データを読み込めませんでした</div></div></div>';
    });
  }

  function draw(files, o, l, s, now) {
    var local = now + JST;
    var dayStart = Math.floor((local - 3 * 3600000) / 86400000) * 86400000; // 運行日 0:00（3時切替）
    var nowMin = (local - dayStart) / 60000;
    var noon = dayStart + 12 * 3600000 - JST;
    var cToday = mode === "auto" ? calOf(noon) : (mode === "wd" ? "Weekday" : "Holiday");
    var cTom = mode === "auto" ? calOf(noon + 86400000) : cToday;
    var holiday = HOLIDAYS[dateKey(noon)];
    var delaysOld = live.at && now - live.at > 20 * 60000;
    var delays = delaysOld ? {} : live.delays;

    // rows grouped by direction
    var groups = {}, order = [];
    function add(file, cal, offset, tag) {
      var S = file.s;
      calKeys(cal).forEach(function (k) {
        (file.c[k] || []).forEach(function (r) {
          var dir = S[r[5]];
          if (!groups[dir]) { groups[dir] = { rows: [], dest: {} }; order.push(dir); }
          var row = { m: r[0] + offset, type: S[r[1]], name: S[r[2]], dest: shortName(S[r[3]]), en: S[r[4]], t: S[r[6]], pt: S[r[7]], next: tag };
          groups[dir].rows.push(row);
          if (!tag) groups[dir].dest[row.dest] = (groups[dir].dest[row.dest] || 0) + 1;
          if (!tag) groups[dir].en = groups[dir].en || {};
          if (!tag && row.en) groups[dir].en[row.dest] = row.en;
        });
      });
    }
    files.forEach(function (f) { add(f, cToday, 0, false); add(f, cTom, 1440, true); });
    order.sort(function (a, b) {
      var ia = DIR_ORDER.indexOf(a), ib = DIR_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });

    // line status
    var rws = l.rws;
    var infos = (live.info || []).filter(function (x) { return rws.indexOf(x.railway) >= 0; });
    var severe = infos.filter(function (x) { return x.suspended || /見合わせ|運休/.test((x.status && x.status.ja) || "") || (x.ranges || []).some(function (r) { return r.kind === "suspended"; }); });
    var msg;
    if (infos.length) {
      msg = infos.map(function (x) { return l.name + " " + ((x.status && x.status.ja) || "運行情報") + (x.text && x.text.ja ? "：" + x.text.ja : ""); }).join("　　");
    } else if (live.at && !live.err) {
      msg = l.name + "　現在、遅れなどの運行情報はありません";
    } else {
      msg = "電車は時刻表の予定時刻で表示しています";
    }

    // 方面名は「・」の区切りでだけ折り返す（駅名の途中で切らない）
    function dirHtml(h) {
      var a = String(h).split("・");
      return a.map(function (p, i) { return '<span class="dir-part">' + esc(p) + (i < a.length - 1 ? "・" : "") + "</span>"; }).join("");
    }
    function delayOf(r) {
      var v = delays[r.t];
      if (v === undefined && r.pt) v = delays[r.pt];
      return v ? Math.floor(v / 60000) : 0;
    }
    function noteOf(r) {
      var dm = r.next && r.m - nowMin > 180 ? 0 : delayOf(r);
      if (dm >= 1) return "約" + dm + "分遅れ";
      if (severe.length && !(delays[r.t] !== undefined)) return (severe[0].status && severe[0].status.ja) || "運転見合わせ";
      return "";
    }

    var html = "";
    var code = l.code || l.name.charAt(0);
    order.forEach(function (dir) {
      var g = groups[dir];
      var rows = g.rows.filter(function (r) { return r.m + delayOf(r) >= Math.floor(nowMin); })
        .sort(function (a, b) { return a.m - b.m; }).slice(0, ROWS);
      // header: 主な行先
      var ds = Object.keys(g.dest).sort(function (a, b) { return g.dest[b] - g.dest[a]; });
      var total = ds.reduce(function (a, k) { return a + g.dest[k]; }, 0);
      var head, en = "";
      if (!ds.length) { head = (INDEX.dirs[dir] || dir); }
      else if (/方面$/.test(ds[0])) { head = ds[0]; }
      else {
        var top = ds.filter(function (k, i) { return i === 0 || g.dest[k] >= total * 0.15; }).slice(0, 3);
        if (top.length === 3 && top.join("").length > 9) top = top.slice(0, 2);
        if (top.length === 2 && top.join("").length > 11) top = top.slice(0, 1);
        head = top.length === 1 ? top[0] + "ゆき" : top.join("・") + "方面";
        var ens = top.map(function (k) { return (g.en || {})[k]; });
        if (ens.every(Boolean)) en = "for " + (ens.length === 1 ? ens[0] : ens.slice(0, -1).join(", ") + " & " + ens[ens.length - 1]);
      }
      var pl = ((PLAT[sel.op + "/" + sel.line + "/" + sel.st] || {})[dir]) || "";
      var dirJa = INDEX.dirs[dir] || "";
      if (/方面$/.test(dirJa)) dirJa = "";
      var notes = rows.map(noteOf);
      // 公式の運行情報がなくても、列車ごとの遅れがあればテロップにも出す
      var bmsg = msg;
      if (!infos.length && live.at && !live.err) {
        var r0 = rows[0], d0 = r0 && !(r0.next && r0.m - nowMin > 180) ? delayOf(r0) : 0;
        if (d0 >= 1) bmsg = l.name + "　先発の" + r0.dest + "ゆきは約" + d0 + "分遅れています";
      }
      // 遅れ欄は遅れの有無にかかわらず常に固定幅で表示する
      var cols = "minmax(max-content,.55fr) minmax(max-content,1.35fr) minmax(max-content,.9fr) minmax(max-content,1.15fr)";
      html += '<div class="board"><div class="bhead" style="--lc:' + esc(l.color) + '">' +
        ((dirJa || en) ? '<div class="en">' + (dirJa ? "<b>" + esc(dirJa) + "</b>" : "") + (en ? '<span class="en-for">' + esc(en) + "</span>" : "") + "</div>" : "") +
        '<span class="lcode" title="路線記号">' + esc(code) + '</span>' +
        '<div class="dest">' + dirHtml(head) + '</div>' +
        (pl ? '<div class="plate' + (pl.length > 3 ? " plate-sm" : "") + '" title="のりば">' + esc(pl) + "</div>" : "") + "</div>" +
        '<div class="led"><div class="grid" style="grid-template-columns:' + cols + '">' +
        '<span class="lbl">種別</span><span class="lbl">行先</span><span class="lbl tcol">時分</span><span class="lbl">お知らせ</span>';
      rows.forEach(function (r, i) {
        var m = r.m % 1440, hh = Math.floor(m / 60), mm = m % 60;
        html += '<span class="l">' + esc(r.name || r.type) + '</span><span class="l dest">' + esc(r.dest) + "</span>" +
          '<span class="l tcol">' + (r.next ? "翌" : "") + hh + ":" + p2(mm) + "</span>" + '<span class="l sm dcol">' + esc(notes[i]) + "</span>";
      });
      html += "</div>";
      if (!rows.length) html += '<div class="empty">本日の運転は終了しました</div>';
      var scroll = bmsg.length > 18;
      html += '<div class="msg' + (scroll ? " sc" : "") + '"><span class="' + (scroll ? "scroll" : "") + '" style="animation-duration:' + Math.max(12, Math.round(bmsg.length * 0.7)) + 's">' + esc(bmsg) + "</span></div></div></div>";
    });
    if (!order.length) html = '<div class="board"><div class="led"><div class="empty">この駅の時刻表データがありません</div></div></div>';
    if (html !== lastHtml) { $("boards").innerHTML = html; lastHtml = html; }

    var calText = { Weekday: "平日ダイヤ", Saturday: "土休日ダイヤ（土曜）", Holiday: "土休日ダイヤ" }[cToday];
    var lateNight = new Date(local).getUTCHours() < 3;
    var foot = [calText + (mode === "auto" && holiday ? "（" + holiday + "）" : "") + (mode !== "auto" ? "（手動切替）" : "") +
      (mode === "auto" && lateNight ? "（前日ダイヤの深夜列車）" : "") + " ・ 発車時刻は時刻表の予定時刻"];
    if (live.at) foot.push("遅延データ " + hm(live.at) + "（" + live.src + "）" + (delaysOld ? " ・ 古いため列車ごとの遅れは表示していません" : ""));
    if (live.err) foot.push(live.err + "（時刻表の予定時刻だけで表示）");
    var fh = foot.map(function (t) { return "<span>" + esc(t) + "</span>"; }).join("");
    if (fh !== lastFoot) { $("foot").innerHTML = fh; lastFoot = fh; }
  }

  // 長い駅名は発車標と同じように短縮
  function shortName(n) {
    return String(n || "").replace(/羽田空港第[１1]・第[２2]ターミナル/g, "羽田空港").replace(/羽田空港第[２2]ターミナル/g, "羽田空港第２")
      .replace(/[〈(（][^〉)）]*[〉)）]/g, "");
  }
  function lcInk(c) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(c || ""));
    if (!m) return "#fff";
    var n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? "#111" : "#fff";
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  // ---------- init ----------
  getJSON("data/index.json").then(function (idx) {
    INDEX = idx;
    var saved = loadSavedSel();
    if (saved) {
      sel = saved;
      if (location.hash) { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {} }
    } else if (!readHash()) {
      sel = { op: "Seibu", line: "新宿線", st: "下井草" };
    }
    syncSelects();
    $("dataver").textContent = "時刻表データ：Mini Tokyo 3D " + (idx.upstream ? "（commit " + idx.upstream.slice(0, 7) + "）" : "") + " ・ 作成 " + idx.built;
    $("op").onchange = function () { sel.op = this.value; sel.line = null; sel.st = null; syncSelects(); render(true); };
    $("line").onchange = function () {
      var prev = sel.st; sel.line = this.value; syncSelects();
      if (lineObj().stations.some(function (x) { return x.n === prev; })) { sel.st = prev; syncSelects(); }
      render(true);
    };
    $("st").onchange = function () { sel.st = this.value; syncSelects(); render(true); };
    window.addEventListener("hashchange", function () { readHash(); syncSelects(); render(true); });
    Array.prototype.forEach.call(document.querySelectorAll("#mode button"), function (b) {
      b.onclick = function () {
        mode = b.getAttribute("data-v");
        Array.prototype.forEach.call(document.querySelectorAll("#mode button"), function (x) { x.classList.toggle("on", x === b); });
        render(true);
      };
    });
    $("refresh").onclick = function () { fetchLive(); };
    getJSON("data/platforms.json").then(function (p) { PLAT = p || {}; lastHtml = ""; render(true); }).catch(function () {});
    render(true);
    fetchLive();
    setInterval(function () { render(false); }, 1000);
    setInterval(fetchLive, LIVE_EVERY);
  }).catch(function () {
    $("boards").textContent = "データを読み込めませんでした。ページを再読み込みしてください。";
  });
})();
