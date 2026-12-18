"use strict";
(function () {
  var REPO = "Shinka543/densha-kanban-tokyo";
  var TID_URL = "https://mini-tokyo.appspot.com/tid";
  var INFO_URL = "https://mini-tokyo.appspot.com/traininfo";
  var FALLBACK_URL = "https://raw.githubusercontent.com/" + REPO + "/status/status.json";
  var LIVE_EVERY = 60000; // ブラウザから直接取りに行く間隔
  var YAHOO_MAX_AGE = 60 * 60000; // status.json の Yahoo!路線情報がこれより古いときは使わない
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

  var favLastSel = "";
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
    fillSelect($("st"), (l.rev ? l.stations.slice().reverse() : l.stations).map(function (x) { return { value: x.n, label: x.n }; }), s.n);
    saveSel(sel);
    var k = sel.op + "/" + sel.line + "/" + sel.st;
    if (favLastSel && k !== favLastSel) favNotice = "";
    favLastSel = k;
    if ($("favchips")) favRender();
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
  // Yahoo!路線情報（GitHub Actions が status.json に保存したもの）を、看板が使う運行情報の形にそろえる。
  // 1路線が複数の railway にまたがるときは railway ごとに1件ずつ作る。
  function yahooItems(y, now) {
    var out = [];
    if (!y || !y.items) return out;
    var at = Date.parse(y.fetchedAt) || 0;
    if (!at || now - at > YAHOO_MAX_AGE) return out;
    y.items.forEach(function (it) {
      var sev = it.label === "運転見合わせ" || it.label === "運休";
      (it.railways || []).forEach(function (rw) {
        out.push({
          operator: rw.split(".")[0], railway: rw, src: "yahoo", label: it.label, partial: !!it.partial,
          status: { ja: it.status || "" }, text: { ja: it.text || "" }, suspended: false, postedAt: it.postedAt || "", resumeAt: it.resumeAt || "",
          ranges: (it.sections || []).map(function (q) { return { fromName: q.fromName, toName: q.toName, kind: sev ? "suspended" : "delay" }; })
        });
      });
    });
    return out;
  }
  function normText(s) { return String(s || "").replace(/[\s　。、，,.]/g, ""); }
  // Mini Tokyo 3D と Yahoo!路線情報の運行情報を路線ごとにあわせる（どちらか一方にしかない情報も落とさない）。
  // 同じ路線に同じ内容（本文が同じ）があれば1件にまとめ、内容が違えば両方残す（原因が別のことがある）。
  function mergeInfo(mt, yh) {
    var out = (mt || []).slice();
    (yh || []).forEach(function (y) {
      var yt = normText(y.text && y.text.ja);
      var dup = out.some(function (m) {
        if (m.railway !== y.railway) return false;
        var mx = normText(m.text && m.text.ja);
        return !!(mx && yt && (mx === yt || mx.indexOf(yt) >= 0 || yt.indexOf(mx) >= 0));
      });
      if (!dup) out.push(y);
    });
    return out;
  }
  function withYahoo(v, fb) {
    var y = fb && fb.yahoo, now = Date.now(), yi = yahooItems(y, now);
    v.info = mergeInfo(v.info, yi);
    if (y && y.items && Date.parse(y.fetchedAt) && now - Date.parse(y.fetchedAt) <= YAHOO_MAX_AGE) {
      v.src += "＋Yahoo!路線情報 " + hm(Date.parse(y.fetchedAt));
    }
    return v;
  }
  // Mini Tokyo 3D はときどき 503 を返す（CORS ヘッダなし）ので、1回リトライしてから GitHub Actions 版に切り替える。
  // status.json（Mini Tokyo 3D の控え＋Yahoo!路線情報）は毎回読み、運行情報をあわせる。
  var liveFetching = false;
  function fetchLive() {
    if (liveFetching) return; // 前回の取得が終わるまでは重ねて取りに行かない（古い応答が新しい表示を上書きしないため）
    liveFetching = true;
    $("refresh").disabled = true;
    var infoP = retry(INFO_URL, 1).catch(function () { return null; });
    var fbP = fetchFallback().catch(function () { return null; });
    return retry(TID_URL, 1)
      .then(function (tid) {
        return Promise.all([infoP, fbP]).then(function (a) {
          var info = a[0], fb = a[1], v = { delays: compactTid(tid), at: Date.now(), err: "" };
          if (info) { v.info = info; v.src = "Mini Tokyo 3D（直接取得）"; }
          else if (fb) { v.info = fb.info || []; v.src = "Mini Tokyo 3D（直接取得）"; }
          else { v.info = []; v.src = "Mini Tokyo 3D（直接取得・運行情報なし）"; }
          return withYahoo(v, fb);
        });
      }, function () {
        return fbP.then(function (s) {
          if (!s) throw new Error("no data");
          return withYahoo({ delays: s.delays || {}, info: s.info || [], at: Date.parse(s.fetchedAt) || 0, src: "GitHub Actions 経由（5分ごと）", err: "" }, s);
        });
      })
      .then(function (v) { live = v; }, function () { live.err = "リアルタイムデータを一時的に取得できません"; })
      .then(function () { liveFetching = false; $("refresh").disabled = false; render(true); });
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
    // Yahoo!路線情報の件が複数の railway に展開されて同じ内容が並ぶのを1件にする
    var seenY = {};
    infos = infos.filter(function (x) {
      if (x.src !== "yahoo") return true;
      var k = infoLabel(x) + "|" + ((x.text && x.text.ja) || "");
      if (seenY[k]) return false;
      seenY[k] = 1;
      return true;
    });
    var severe = infos.filter(function (x) {
      // Yahoo!路線情報の件は、整理済みの表示名だけで判断する（運転再開・遅延・一部列車だけの運休は行に反映しない）
      if (x.src === "yahoo") return !x.partial && (x.label === "運転見合わせ" || x.label === "運休");
      var lb = infoLabel(x);
      return lb === "運転見合わせ" || lb === "運休" || x.suspended || /見合わせ|運休/.test((x.status && x.status.ja) || "") || (x.ranges || []).some(function (r) { return r.kind === "suspended"; });
    });
    var msg;
    if (infos.length) {
      msg = infos.map(function (x) { return l.name + " " + infoLabel(x) + (x.text && x.text.ja ? "：" + x.text.ja : ""); }).join("　　");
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
    // 公式の分類名（その他 など）を JR東日本アプリ風の表示名にそろえる
    function infoLabel(x) {
      if (x.label) return x.label; // Yahoo!路線情報の件（サーバー側で分類済み）
      var st = (x.status && x.status.ja) || "", tx = (x.text && x.text.ja) || "", all = st + " " + tx;
      if (x.suspended || /見合わせ/.test(all) || (x.ranges || []).some(function (q) { return q.kind === "suspended"; })) return "運転見合わせ";
      if (/運休/.test(tx) && !/遅れ|遅延/.test(tx)) return "運休";
      if (/遅れ|遅延/.test(all)) return "遅延";
      if (/再開/.test(all)) return "運転再開";
      return st || "運行情報";
    }
    // 路線上の駅の位置（index.json の stations の並び順）
    var stOrder = l.stations;
    function lastSeg(id) { var a = String(id || "").split("."); return a[a.length - 1]; }
    // 他路線も含めて、id（または id の末尾）に対応する駅を探す
    function findStationsAnywhere(id) {
      var seg = lastSeg(id), exact = [], bySeg = [];
      INDEX.operators.forEach(function (op) {
        op.lines.forEach(function (ln) {
          ln.stations.forEach(function (st) {
            var ids = st.ids || [];
            if (ids.indexOf(id) >= 0) exact.push(st);
            else if (ids.some(function (x) { return lastSeg(x) === seg; })) bySeg.push(st);
          });
        });
      });
      return exact.length ? exact : bySeg;
    }
    // 区間の端の駅の位置。otherId は同じ区間のもう一方の端
    function idxOfId(id, otherId) {
      var i, seg = lastSeg(id);
      for (i = 0; i < stOrder.length; i++) if ((stOrder[i].ids || []).indexOf(id) >= 0) return i;
      // 1) id の末尾で照合
      var hits = [];
      for (i = 0; i < stOrder.length; i++) if ((stOrder[i].ids || []).some(function (x) { return lastSeg(x) === seg; })) hits.push(i);
      if (hits.length === 1) return hits[0];
      // 2) 駅名で照合
      var found = findStationsAnywhere(id);
      for (var f = 0; f < found.length; f++) {
        var k = idxOfName(found[f].n);
        if (k >= 0) return k;
      }
      // 3) この路線の一覧にない駅（接続路線にだけある駅）なら、その方向の路線の端として扱う
      if (found.length && stOrder.length) {
        var o = otherId ? idxOfId(otherId) : -1; // もう一方の端（完全一致のみ）
        var n = stOrder.length - 1;
        if (o >= 0) {
          // もう一方の端から遠い側の端を、区間が延びる方向の端とみなす
          if (o === 0) return n;
          if (o === n) return 0;
          return (n - o) <= o ? n : 0;
        }
        return -1;
      }
      return -1;
    }
    function idxOfName(n) {
      n = shortName(n);
      for (var i = 0; i < stOrder.length; i++) if (stOrder[i].n === n || shortName(stOrder[i].n) === n) return i;
      return -1;
    }
    var curIdx = stOrder.indexOf(s);
    // 区間指定のある運行情報：その列車が運休区間とどう関わるか
    //   null=影響なし / {inside:true}=区間内（または端の駅から区間内へ） / {cut:端の駅名}=区間外から区間に入る / {unknown:true}=位置不明
    // 駅名での区間指定（Yahoo!路線情報）は、駅を特定できなければ「影響なし」にする（走っている列車に運休を付けない）
    function looseIdx(n, fromEnd) {
      n = String(n || "").replace(/駅$/, "");
      var i = idxOfName(n);
      for (var k = 1; i < 0 && k <= n.length - 2; k++) i = idxOfName(fromEnd ? n.slice(k) : n.slice(0, n.length - k));
      return i;
    }
    function rangeEffect(rg, r) {
      var byName = !!rg.fromName, U = byName ? null : { unknown: true };
      if (!byName && (!rg.from || !rg.to)) return U;
      var a = byName ? looseIdx(rg.fromName, true) : idxOfId(rg.from, rg.to), b = byName ? looseIdx(rg.toName, false) : idxOfId(rg.to, rg.from), c = curIdx, d = idxOfName(r.dest);
      if (a < 0 || b < 0 || c < 0) return U;
      var lo = Math.min(a, b), hi = Math.max(a, b);
      if (c > lo && c < hi) return { inside: true }; // 区間内
      if (d < 0 || d === c) return U; // 行先の位置が分からなければ安全側（駅名指定のときは影響なし）
      var dir = d > c ? 1 : -1;
      if ((c === lo && dir > 0) || (c === hi && dir < 0)) return { inside: true }; // 端の駅から区間内へ向かう
      if (dir > 0 && c < lo && d > lo) return { cut: stOrder[lo].n }; // 行先が手前の端より先＝区間に入る
      if (dir < 0 && c > hi && d < hi) return { cut: stOrder[hi].n };
      return null;
    }
    // 本文の時間帯（09:35頃〜15:25頃、始発〜06:40頃まで、20:10頃から など）
    function timeWindows(tx) {
      var w = [], m, T = "[〜～~\\-]", re;
      re = new RegExp("(\\d{1,2})[:：](\\d{2})頃?\\s*" + T + "\\s*(\\d{1,2})[:：](\\d{2})", "g");
      while ((m = re.exec(tx))) w.push([+m[1] * 60 + +m[2], +m[3] * 60 + +m[4]]);
      re = new RegExp("始発\\s*" + T + "\\s*(\\d{1,2})[:：](\\d{2})", "g");
      while ((m = re.exec(tx))) w.push([0, +m[1] * 60 + +m[2]]);
      re = new RegExp("(?:^|[、。,\\sと])" + T + "\\s*(\\d{1,2})[:：](\\d{2})頃?まで", "g");
      while ((m = re.exec(tx))) w.push([0, +m[1] * 60 + +m[2]]);
      re = /(\d{1,2})[:：](\d{2})頃?から/g;
      while ((m = re.exec(tx))) w.push([+m[1] * 60 + +m[2], 1440 * 2]);
      return w;
    }
    function inWindows(x, r) {
      var w = timeWindows((x.text && x.text.ja) || "");
      if (!w.length) return true;
      var t = r.m % 1440;
      return w.some(function (q) { return q[0] <= q[1] ? (t >= q[0] && t <= q[1]) : (t >= q[0] || t <= q[1]); });
    }
    // 行ごとの運行情報の影響：{label} または {cut: 駅名}
    function severeEffectFor(r) {
      for (var i = 0; i < severe.length; i++) {
        var x = severe[i];
        if (!inWindows(x, r)) continue;
        var lb = infoLabel(x), rgs = (x.ranges || []).filter(function (q) { return (q.from && q.to) || (q.fromName && q.toName); });
        if (!rgs.length) return { label: lb };
        var cut = null, hit = false;
        for (var j = 0; j < rgs.length; j++) {
          var e = rangeEffect(rgs[j], r);
          if (!e) continue;
          hit = true;
          if (e.inside || e.unknown) return { label: lb };
          if (!cut) cut = e.cut;
        }
        if (hit) return lb === "運転見合わせ" ? { cut: cut } : { label: lb };
      }
      return null;
    }
    function noteOf(r) {
      var dm = r.next && r.m - nowMin > 180 ? 0 : delayOf(r);
      if (dm >= 1) return "約" + dm + "分遅れ";
      if (severe.length && !(delays[r.t] !== undefined)) {
        var e = severeEffectFor(r);
        return e ? (e.cut ? e.cut + "まで" : e.label) : "";
      }
      return "";
    }
    // 区間外から運休区間に入る列車は、行先を区間の手前の駅までに置き換える
    function destOf(r) {
      if (severe.length) { var e = severeEffectFor(r); if (e && e.cut) return e.cut; }
      return r.dest;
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
        html += '<span class="l">' + esc(r.name || r.type) + '</span><span class="l dest">' + esc(destOf(r)) + "</span>" +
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

  // ---------- 駅名検索 ----------
  var SIDX = null;
  function norm(s) {
    s = String(s || "").normalize("NFKC").toLowerCase();
    s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
    // カタカナ → ひらがな
    s = s.replace(/[\u30a1-\u30f6]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0x60); });
    return s.replace(/[\s\-・'’.]/g, "");
  }
  function buildSearchIndex() {
    SIDX = [];
    INDEX.operators.forEach(function (o) {
      o.lines.forEach(function (l) {
        l.stations.forEach(function (s) {
          SIDX.push({ op: o.id, opName: o.name.replace(/（.*）/, ""), line: l.name, color: l.color, st: s.n, en: s.en || "", k: norm(s.n), ke: norm(s.en), ids: s.ids, ok: norm(o.name), oe: norm(o.id), lk: norm(l.name), le: norm(l.en) });
        });
      });
    });
  }
  function tokens(q) { return String(q || "").split(/[\s\u3000]+/).map(norm).filter(Boolean); }
  // 検索欄1：会社・路線・駅（空白区切りは AND）／ 検索欄2：駅名で絞り込み。両方入力した場合は AND。
  function searchStations(q1) {
    var t1 = tokens(q1);
    if (!t1.length) return [];
    if (!SIDX) buildSearchIndex();
    var key = t1[t1.length - 1], out = [];
    var majorOf = {}; INDEX.operators.forEach(function (o) { majorOf[o.id] = o.major ? 0 : 1; });
    SIDX.forEach(function (e) {
      var ok = t1.every(function (t) { return e.k.indexOf(t) >= 0 || e.ke.indexOf(t) >= 0 || e.ok.indexOf(t) >= 0 || e.oe.indexOf(t) >= 0 || e.lk.indexOf(t) >= 0 || e.le.indexOf(t) >= 0; });
      if (!ok) return;
      var score = (e.k === key || e.ke === key) ? 0 : (e.k.indexOf(key) === 0 || e.ke.indexOf(key) === 0) ? 1 : (e.k.indexOf(key) > 0 || e.ke.indexOf(key) > 0) ? 2 : 3;
      out.push({ e: e, score: score, major: majorOf[e.op] });
    });
    out.sort(function (a, b) { return a.score - b.score || a.major - b.major || a.e.st.length - b.e.st.length || (a.e.st < b.e.st ? -1 : a.e.st > b.e.st ? 1 : 0); });
    return out.map(function (x) { return x.e; });
  }
  function pickStation(e) {
    sel = { op: e.op, line: e.line, st: e.st };
    syncSelects(); // 既存の選択ロジック（保存も含む）
    render(true);
  }

  // ---------- 履歴 ----------
  var HKEY = "dkt-hist", HMAX = 6;
  function histLoad() {
    try { var v = JSON.parse(localStorage.getItem(HKEY) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function histFind(h) {
    if (!SIDX) buildSearchIndex();
    return SIDX.filter(function (e) { return e.op === h.op && e.line === h.line && e.st === h.st; })[0] || null;
  }
  function histAdd(e) {
    var list = histLoad().filter(function (h) { return !(h.op === e.op && h.line === e.line && h.st === e.st); });
    list.unshift({ op: e.op, line: e.line, st: e.st });
    try { localStorage.setItem(HKEY, JSON.stringify(list.slice(0, HMAX))); } catch (x) {}
    histBarRender(); if ($("histmenu") && !$("histmenu").hidden) histRender();
  }
  // ---------- ドロップダウン共通 ----------
  var MENUS = {};
  function closeMenus(except) {
    Object.keys(MENUS).forEach(function (k) {
      if (k === except) return;
      MENUS[k].menu.hidden = true; MENUS[k].btn.setAttribute("aria-expanded", "false");
    });
    if (except !== "near") stopNearWatch();
  }
  function regMenu(key, btn, menu, onOpen) {
    MENUS[key] = { btn: btn, menu: menu };
    btn.addEventListener("click", function (ev) {
      ev.stopPropagation();
      var open = menu.hidden;
      closeMenus(open ? key : null);
      menu.hidden = !open; btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) { var q = $("qlist"); if (q) q.hidden = true; onOpen(); }
    });
    menu.addEventListener("click", function (ev) { ev.stopPropagation(); });
  }
  // 候補1件：鉄道会社／路線／駅 を縦に3行
  function stItem(e, dist, onPick, on) {
    var li = document.createElement("li"); li.className = "cand" + (on ? " on" : ""); li.style.setProperty("--lc", e.color || "#888");
    var sw = document.createElement("span"); sw.className = "sw";
    var col = document.createElement("span"); col.className = "col";
    var op = document.createElement("span"), ln = document.createElement("span"), nm = document.createElement("span");
    op.className = "op"; op.textContent = e.opName;
    ln.className = "ln"; ln.textContent = e.line + (e.more ? "　ほか" + e.more + "路線" : "");
    nm.className = "nm"; nm.textContent = e.st;
    col.appendChild(op); col.appendChild(ln); col.appendChild(nm); li.appendChild(sw); li.appendChild(col);
    if (dist) { var d = document.createElement("span"); d.className = "dist"; d.textContent = dist; li.appendChild(d); }
    li.addEventListener("click", onPick);
    return li;
  }
  function noteLi(text, cls) {
    var li = document.createElement("li"); li.className = "note " + (cls || ""); li.textContent = text; return li;
  }
  function histItems() { return histLoad().map(histFind).filter(Boolean).slice(0, HMAX); }
  // 下の3つのプルダウン：最後の変更から10秒たったら、そのときの駅を入力履歴に入れる
  var SEL_HIST_WAIT = 10000, selHistTimer = null;
  function cancelSelHist() { if (selHistTimer) { clearTimeout(selHistTimer); selHistTimer = null; } }
  function scheduleSelHist() {
    cancelSelHist();
    selHistTimer = setTimeout(function () {
      selHistTimer = null;
      var e = histFind({ op: sel.op, line: sel.line, st: sel.st });
      if (e) histAdd(e);
    }, SEL_HIST_WAIT);
  }
  function histPick(e) { cancelSelHist(); pickStation(e); histAdd(e); closeMenus(); $("q").value = ""; }
  // 履歴バー（常時表示）。ドロップダウンと同じ localStorage データを使う
  function histBarRender() {
    var ul = $("histchips"); ul.innerHTML = "";
    var items = histItems();
    if (!items.length) { var m = document.createElement("li"); m.className = "empty-h"; m.textContent = "まだ履歴がありません"; ul.appendChild(m); return; }
    items.forEach(function (e) {
      var li = document.createElement("li"), b = document.createElement("button"), n = document.createElement("b"), s = document.createElement("span");
      var w = document.createElement("div"), x = document.createElement("button");
      w.className = "favchip" + ((e.op === sel.op && e.line === sel.line && e.st === sel.st) ? " on" : ""); w.style.setProperty("--lc", e.color || "#888");
      b.type = "button"; b.className = "favpick"; b.title = e.opName + " " + e.line + " " + e.st;
      n.textContent = e.st; s.textContent = e.line;
      b.appendChild(n); b.appendChild(s);
      b.addEventListener("click", function () { histPick(e); });
      x.type = "button"; x.className = "favdel"; x.textContent = "×"; x.setAttribute("aria-label", e.st + "を履歴から削除"); x.title = "削除";
      x.addEventListener("click", function (ev) {
        ev.stopPropagation();
        try { localStorage.setItem(HKEY, JSON.stringify(histLoad().filter(function (h) { return !(h.op === e.op && h.line === e.line && h.st === e.st); }))); } catch (err) {}
        histBarRender(); if ($("histmenu") && !$("histmenu").hidden) histRender();
      });
      w.appendChild(b); w.appendChild(x); li.appendChild(w);
      ul.appendChild(li);
    });
  }
  function histRender() {
    var ul = $("histmenu"), items = histItems();
    ul.innerHTML = "";
    if (!items.length) { ul.appendChild(noteLi("履歴はまだありません。駅を選ぶと、ここに最大8件まで残ります。")); return; }
    items.forEach(function (e) {
      ul.appendChild(stItem(e, "", function () { histPick(e); }, e.op === sel.op && e.line === sel.line && e.st === sel.st));
    });
  }


  // ---------- 常用駅（最大4件・登録順） ----------
  var FKEY = "dkt-fav", FMAX = 4, favNotice = "";
  function favLoad() {
    try { var v = JSON.parse(localStorage.getItem(FKEY) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function favSave(list) {
    try { localStorage.setItem(FKEY, JSON.stringify(list.slice(0, FMAX).map(function (f) { return { op: f.op, line: f.line, st: f.st }; }))); } catch (x) {}
  }
  function favItems() { return favLoad().map(histFind).filter(Boolean).slice(0, FMAX); }
  function sameStation(e) { return e.op === sel.op && e.line === sel.line && e.st === sel.st; }
  function favRender() {
    var ul = $("favchips"); if (!ul) return;
    ul.innerHTML = "";
    var items = favItems();
    if (!items.length) { var m = document.createElement("li"); m.className = "empty-h"; m.textContent = "よく使う駅を登録すると、ここに表示されます（最大4件）"; ul.appendChild(m); }
    items.forEach(function (e) {
      var li = document.createElement("li"), w = document.createElement("div");
      var b = document.createElement("button"), n = document.createElement("b"), s = document.createElement("span"), x = document.createElement("button");
      w.className = "favchip" + (sameStation(e) ? " on" : ""); w.style.setProperty("--lc", e.color || "#888");
      b.type = "button"; b.className = "favpick"; b.title = e.opName + " " + e.line + " " + e.st;
      n.textContent = e.st; s.textContent = e.line; b.appendChild(n); b.appendChild(s);
      b.addEventListener("click", function () { favNotice = ""; histPick(e); favRender(); }); // 履歴バーと同じ切り替え方
      x.type = "button"; x.className = "favdel"; x.textContent = "×"; x.setAttribute("aria-label", e.st + "を常用駅から削除"); x.title = "削除";
      x.addEventListener("click", function () {
        favNotice = "";
        favSave(favLoad().filter(function (f) { return !(f.op === e.op && f.line === e.line && f.st === e.st); }));
        favRender();
      });
      w.appendChild(b); w.appendChild(x); li.appendChild(w); ul.appendChild(li);
    });
    if (favNotice) { var t = document.createElement("li"); t.className = "fav-note"; t.setAttribute("role", "status"); t.textContent = favNotice; ul.appendChild(t); }
    favBtnUpdate();
  }
  function favBtnUpdate() {
    var btn = $("favadd"); if (!btn) return;
    var has = favItems().some(sameStation);
    btn.textContent = has ? "登録済み" : "よく使う登録";
    btn.disabled = has;
  }
  function favAddCurrent() {
    var e = histFind({ op: sel.op, line: sel.line, st: sel.st });
    if (!e) return;
    var items = favItems();
    favNotice = "";
    if (items.some(sameStation)) { favRender(); return; }
    if (items.length >= FMAX) { favNotice = "常用駅は最大4件です。×で削除してから登録してください。"; favRender(); return; }
    items.push({ op: e.op, line: e.line, st: e.st });
    favSave(items);
    favRender();
  }
  function setupFav() {
    if ($("favadd")) $("favadd").onclick = favAddCurrent;
    favRender();
  }

  // ---------- 附近の駅 ----------
  var COORDS = null, nearSeq = 0, NEAR_MAX = 1000; // 直線距離 1km 以内のみ
  var nearWatch = null, nearLast = null;
  function stopNearWatch() {
    if (nearWatch != null && navigator.geolocation) navigator.geolocation.clearWatch(nearWatch);
    nearWatch = null; nearLast = null; nearSeq++;
  }
  function loadCoords() {
    if (COORDS) return Promise.resolve(COORDS);
    return getJSON("data/coords.json").then(function (c) { COORDS = c; return c; });
  }
  function hav(lat1, lng1, lat2, lng2) {
    var R = 6371000, r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function fmtDist(m) { return m < 1000 ? "約" + (Math.round(m / 10) * 10 || 10) + "m" : "約" + (m / 1000).toFixed(1) + "km"; }
  function nearest(lat, lng) {
    if (!SIDX) buildSearchIndex();
    var best = {}; // 会社と駅名ごとにまとめる（同じ会社・同じ駅の複数路線は1件、同じ駅名でも会社が違えば別々）
    SIDX.forEach(function (e) {
      var d = Infinity;
      (e.ids || []).forEach(function (id) { var c = COORDS[id]; if (c) d = Math.min(d, hav(lat, lng, c[0], c[1])); });
      if (d === Infinity) return;
      var key = e.op + "\t" + e.st, b = best[key];
      if (!b) b = best[key] = { e: e, d: d, lines: {} };
      else if (d < b.d - 1) { b.d = d; b.e = e; }
      b.lines[e.op + "/" + e.line] = 1;
    });
    return Object.keys(best).map(function (k) { return best[k]; }).sort(function (a, b) { return a.d - b.d; }).filter(function (b) { return b.d <= NEAR_MAX; }); // 1km 以内の駅をすべて、近い順に
  }
  function renderNear(items, acc) {
    var ul = $("nearmenu"); ul.innerHTML = "";
    var accTxt = acc != null ? "現在地の精度：±" + Math.round(acc) + "m" : "";
    if (acc != null && acc > 300) ul.appendChild(noteLi(accTxt + "（精度が低いため、実際の最寄り駅と異なる場合があります）", "warn"));
    else if (accTxt) ul.appendChild(noteLi(accTxt));
    items.forEach(function (b) {
      var e = b.e, c = { op: e.op, opName: e.opName, line: e.line, color: e.color, st: e.st, more: Math.max(0, Object.keys(b.lines).length - 1) };
      ul.appendChild(stItem(c, fmtDist(b.d), function () { histPick(e); }));
    });
    if (!items.length) ul.appendChild(noteLi("1km以内に駅がありません"));
    ul.appendChild(noteLi("直線距離です（徒歩の道のりとは異なります）。"));
  }
  function openNear() {
    var ul = $("nearmenu"), my = ++nearSeq;
    ul.innerHTML = ""; ul.appendChild(noteLi("取得中…"));
    function fail(msg) { if (my !== nearSeq) return; ul.innerHTML = ""; ul.appendChild(noteLi(msg, "err")); }
    if (!navigator.geolocation) { fail("この端末・ブラウザでは位置情報を利用できません。"); return; }
    loadCoords().then(function () {
      if (my !== nearSeq) return;
      // メニューが開いている間は位置を追い続け、移動したら最寄り駅を更新する。
      // maximumAge: 0 でキャッシュ済みの古い位置は使わない。閉じたら closeMenus が clearWatch する。
      nearWatch = navigator.geolocation.watchPosition(function (pos) {
        if (my !== nearSeq) return;
        var lat = pos.coords.latitude, lng = pos.coords.longitude;
        if (nearLast && hav(lat, lng, nearLast[0], nearLast[1]) < 10) return; // 10m 未満の揺れでは描き直さない
        nearLast = [lat, lng];
        renderNear(nearest(lat, lng), pos.coords.accuracy);
      }, function (err) {
        if (nearLast) return; // 一度取れていれば、一時的な失敗では表示を消さない
        fail(err && err.code === 1 ? "位置情報の利用が許可されていません。ブラウザ／端末の設定で許可してください。" :
          err && err.code === 3 ? "位置情報の取得がタイムアウトしました。もう一度お試しください。" : "現在地を取得できませんでした。電波の良い場所でもう一度お試しください。");
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
    }, function () { fail("駅の位置データを読み込めませんでした。"); });
  }
  function setupMenus() {
    if ($("histbtn")) regMenu("hist", $("histbtn"), $("histmenu"), histRender);
    regMenu("near", $("nearbtn"), $("nearmenu"), openNear);
    document.addEventListener("click", function () { closeMenus(); });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") closeMenus(); });
  }
  function setupSearch() {
    var q = $("q"), ul = $("qlist"), cands = [], act = -1, composing = false, MAXC = 40;
    function close() { ul.hidden = true; act = -1; }
    function paint() {
      Array.prototype.forEach.call(ul.querySelectorAll(".cand"), function (li, i) { li.classList.toggle("on", i === act); });
      var li = ul.querySelectorAll(".cand")[act]; if (li && li.scrollIntoView) li.scrollIntoView({ block: "nearest" });
    }
    function choose(i) {
      var e = cands[i]; if (!e) return;
      cancelSelHist(); pickStation(e); histAdd(e); q.value = ""; close(); q.blur();
    }
    function show() {
      closeMenus();
      var all = searchStations(q.value);
      cands = all.slice(0, MAXC);
      ul.innerHTML = "";
      if (!q.value.trim()) { close(); return; }
      if (!cands.length) ul.appendChild(noteLi("一致する駅がありません"));
      cands.forEach(function (e, i) {
        var li = stItem(e, "", function () { choose(i); });
        li.setAttribute("role", "option");
        li.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
        ul.appendChild(li);
      });
      if (all.length > MAXC) ul.appendChild(noteLi("ほか " + (all.length - MAXC) + " 件。駅名や会社名を追加して絞り込んでください。"));
      act = cands.length ? 0 : -1; paint(); ul.hidden = false;
      // 駅名が完全一致し、候補がひとつだけならそのまま切り替える
      var t1 = tokens(q.value);
      if (!composing && all.length === 1 && t1.length === 1 && all[0].k === t1[0]) choose(0);
    }
    [q].forEach(function (inp) {
      inp.addEventListener("input", function () { if (!composing) show(); });
      inp.addEventListener("compositionstart", function () { composing = true; });
      inp.addEventListener("compositionend", function () { composing = false; show(); });
      inp.addEventListener("focus", function () { closeMenus(); if (inp.value.trim()) { inp.select(); show(); } });
      inp.addEventListener("keydown", function (ev) {
        if (composing || ev.isComposing) return;
        if (ev.key === "ArrowDown") { ev.preventDefault(); if (ul.hidden) show(); else { act = Math.min(cands.length - 1, act + 1); paint(); } }
        else if (ev.key === "ArrowUp") { ev.preventDefault(); act = Math.max(0, act - 1); paint(); }
        else if (ev.key === "Enter") { ev.preventDefault(); if (!ul.hidden && cands.length) choose(act < 0 ? 0 : act); }
        else if (ev.key === "Escape") { close(); }
      });
    });
    document.addEventListener("click", function (ev) { if (!$("search").contains(ev.target)) close(); });
    histBarRender();
  }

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
    $("op").onchange = function () { sel.op = this.value; sel.line = null; sel.st = null; syncSelects(); render(true); scheduleSelHist(); };
    $("line").onchange = function () {
      var prev = sel.st; sel.line = this.value; syncSelects();
      if (lineObj().stations.some(function (x) { return x.n === prev; })) { sel.st = prev; syncSelects(); }
      render(true); scheduleSelHist();
    };
    $("st").onchange = function () { sel.st = this.value; syncSelects(); render(true); scheduleSelHist(); };
    window.addEventListener("hashchange", function () { readHash(); syncSelects(); render(true); });
    Array.prototype.forEach.call(document.querySelectorAll("#mode button"), function (b) {
      b.onclick = function () {
        mode = b.getAttribute("data-v");
        Array.prototype.forEach.call(document.querySelectorAll("#mode button"), function (x) { x.classList.toggle("on", x === b); });
        render(true);
      };
    });
    $("refresh").onclick = function () { fetchLive(); };
    setupSearch();
    setupMenus();
    setupFav();
    getJSON("data/platforms.json").then(function (p) { PLAT = p || {}; lastHtml = ""; render(true); }).catch(function () {});
    render(true);
    fetchLive();
    setInterval(function () { render(false); }, 1000);
    setInterval(function () { if (!document.hidden) fetchLive(); }, LIVE_EVERY); // 背景では取りに行かない
    // タブを背景に置いた／画面ロックしたあと戻ってきたら、60秒周期を待たずにすぐ取り直す
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) { render(true); fetchLive(); }
    });
  }).catch(function () {
    $("boards").textContent = "データを読み込めませんでした。ページを再読み込みしてください。";
  });
})();
