#!/usr/bin/env python3
"""Fetch live data and write a compact status.json.

- Mini Tokyo 3D: per-train delays (/tid) and line status (/traininfo)  -> "delays", "info"
- Yahoo!路線情報 (関東エリア, data: レスキューナウ)                    -> "yahoo"
  The Yahoo part can never break the Mini Tokyo part: any failure just leaves "yahoo" empty/None.
"""
import json, re, sys, time, urllib.request, datetime, html

UA = {"User-Agent": "densha-kanban-tokyo (+https://github.com/Shinka543/densha-kanban-tokyo)"}
YUA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 densha-kanban-tokyo (+https://github.com/Shinka543/densha-kanban-tokyo)"}
JST = datetime.timezone(datetime.timedelta(hours=9))
RAW_PREV = "https://raw.githubusercontent.com/Shinka543/densha-kanban-tokyo/status/status.json"
YAHOO_AREA = "https://transit.yahoo.co.jp/diainfo/area/4"   # 関東
YAHOO_LINE = "https://transit.yahoo.co.jp/diainfo/%d/0"
YAHOO_MAX_DETAIL = 30      # 1回の実行で取りに行く詳細ページの上限
YAHOO_PAUSE = 0.6          # 詳細ページ間の待ち（秒）
YAHOO_KEEP_MIN = 60        # Yahoo の取得に失敗したとき、前回分を使い続ける上限（分）


def get(url):
    last = None
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                return json.load(r)
        except Exception as e:  # retry on 5xx / timeouts
            last = e
            time.sleep(5 * (i + 1))
    raise last


# ---------- Yahoo!路線情報 ----------
# Yahoo の路線ID -> 看板の railway ID（site/data/index.json の rws）。載っていない路線は無視する。
JE, JC = "JR-East.", "JR-Central."
YMAP = {
    # JR東日本
    21: [JE + "Yamanote"], 22: [JE + "KeihinTohokuNegishi"], 25: [JE + "ShonanShinjuku"], 27: [JE + "Tokaido"],
    29: [JE + "Yokosuka"], 31: [JE + "Yokohama"], 33: [JE + "Sagami"], 34: [JE + "Nambu"],
    36: [JE + "Tsurumi", JE + "TsurumiUmiShibauraBranch", JE + "TsurumiOkawaBranch"], 37: [JE + "NambuBranch"],
    38: [JE + "ChuoRapid"], 40: [JE + "ChuoSobuLocal"], 42: [JE + "Chuo"], 45: [JE + "Itsukaichi"],
    48: [JE + "Takasaki"], 50: [JE + "SaikyoKawagoe"], 52: [JE + "Hachiko", JE + "Kawagoe"], 54: [JE + "Hachiko"],
    55: [JE + "Nikko"], 56: [JE + "Karasuyama"], 57: [JE + "JobanRapid"], 58: [JE + "JobanLocal"],
    61: [JE + "SobuRapid"], 62: [JE + "Sobu"], 63: [JE + "Uchibo"], 65: [JE + "Sotobo"],
    67: [JE + "NaritaAbikoBranch"], 68: [JE + "Narita", JE + "NaritaAirportBranch"], 69: [JE + "Keiyo"],
    71: [JE + "Musashino", JE + "MusashinoKunitachiBranch", JE + "MusashinoOmiyaBranch", JE + "MusashinoNishiUrawaBranch", JE + "KeiyoKoyaBranch", JE + "KeiyoFutamataBranch"],
    74: [JE + "Togane"], 75: [JE + "Kururi"], 76: [JE + "Kashima"], 162: [JE + "Agatsuma"], 163: [JE + "Ito"],
    164: [JE + "Joetsu"], 165: [JE + "Shinetsu"], 166: [JE + "Suigun", JE + "SuigunBranch"], 167: [JE + "Mito"], 168: [JE + "Ryomo"],
    # 東武
    77: ["Tobu.TobuSkytree", "Tobu.TobuSkytreeBranch"], 78: ["Tobu.Kameido"], 79: ["Tobu.Daishi"], 80: ["Tobu.Nikko"],
    81: ["Tobu.TobuUrbanPark"], 82: ["Tobu.Tojo"], 83: ["Tobu.Ogose"], 169: ["Tobu.Utsunomiya"], 170: ["Tobu.Kinugawa"],
    171: ["Tobu.Koizumi", "Tobu.KoizumiBranch"], 172: ["Tobu.Sano"], 173: ["Tobu.Kiryu"], 639: ["Tobu.Isesaki"],
    # 西武
    84: ["Seibu.Ikebukuro", "Seibu.S-Fukutoshin", "Seibu.S-Yurakucho", "Seibu.SeibuChichibu", "Seibu.SeibuChichibuBranch"],
    86: ["Seibu.Shinjuku"], 87: ["Seibu.Seibuen"], 88: ["Seibu.Kokubunji"], 89: ["Seibu.Tamako"], 90: ["Seibu.SeibuYurakucho"],
    91: ["Seibu.Toshima"], 92: ["Seibu.Sayama"], 93: ["Seibu.Haijima"], 94: ["Seibu.Tamagawa"], 95: ["Seibu.Yamaguchi"],
    # 東急
    112: ["Tokyu.Toyoko"], 113: ["Tokyu.Meguro"], 114: ["Tokyu.DenEnToshi"], 115: ["Tokyu.Oimachi"], 116: ["Tokyu.TokyuTamagawa"],
    117: ["Tokyu.Ikegami"], 119: ["Tokyu.Setagaya"], 402: ["Tokyu.Kodomonokuni"], 641: ["Tokyu.TokyuShinYokohama"],
    # 東京メトロ
    132: ["TokyoMetro.Ginza"], 133: ["TokyoMetro.Marunouchi", "TokyoMetro.MarunouchiBranch"], 134: ["TokyoMetro.Hibiya"],
    135: ["TokyoMetro.Tozai"], 136: ["TokyoMetro.Chiyoda"], 137: ["TokyoMetro.Yurakucho"], 138: ["TokyoMetro.Hanzomon"],
    139: ["TokyoMetro.Namboku"], 540: ["TokyoMetro.Fukutoshin"],
    # 京成
    96: ["Keisei.Main"], 97: ["Keisei.HigashiNarita"], 98: ["Keisei.Oshiage"], 99: ["Keisei.Chiba", "Keisei.Chihara"],
    101: ["Keisei.Kanamachi"], 127: ["Keisei.Matsudo"], 622: ["Keisei.NaritaSkyAccess"],
    # 京王
    102: ["Keio.Keio"], 103: ["Keio.KeioNew"], 104: ["Keio.Sagamihara"], 105: ["Keio.Takao"], 106: ["Keio.Keibajo"],
    107: ["Keio.Dobutsuen"], 108: ["Keio.Inokashira"],
    # 都営
    128: ["Toei.Asakusa"], 129: ["Toei.Mita"], 130: ["Toei.Shinjuku"], 131: ["Toei.Oedo"], 190: ["Toei.Arakawa"], 541: ["Toei.NipporiToneri"],
    # 京急
    120: ["Keikyu.Main"], 121: ["Keikyu.Airport"], 122: ["Keikyu.Daishi"], 123: ["Keikyu.Zushi"], 124: ["Keikyu.Kurihama"],
    # 小田急
    109: ["Odakyu.Odawara"], 110: ["Odakyu.Enoshima"], 111: ["Odakyu.Tama"],
    # その他
    140: ["YokohamaMunicipal.Blue"], 539: ["YokohamaMunicipal.Green"], 175: ["KantoRailway.Joso"], 176: ["KantoRailway.Ryugasaki"],
    125: ["Sotetsu.Main", "Sotetsu.Izumino", "Sotetsu.SotetsuShinYokohama"], 141: ["Hokuso.Hokuso"], 142: ["ToyoRapid.ToyoRapid"],
    143: ["SaitamaRailway.SaitamaRailway"], 144: ["TWR.Rinkai"], 145: ["Ryutetsu.Nagareyama"], 146: ["Chichibu.Chichibu"],
    147: ["OdakyuHakone.HakoneTozan"], 148: ["Enoden.Enoden"], 149: ["Kominato.Kominato"], 150: ["Isumi.Isumi"],
    151: ["Fujikyu.Fujikyu"], 153: ["IzuHakone.Daiyuzan"], 154: ["TokyoMonorail.HanedaAirport"], 155: ["ShonanMonorail.ShonanMonorail"],
    156: ["TamaMonorail.TamaMonorail"], 157: ["ChibaMonorail.Line1", "ChibaMonorail.Line2"], 159: ["YokohamaSeaside.KanazawaSeaside"],
    160: ["Yurikamome.Yurikamome"], 161: ["SaitamaTransit.NewShuttle"], 177: ["Hitachinaka.Minato"], 179: ["Joshin.Joshin"],
    180: ["Jomo.Jomo"], 181: ["Choshi.Choshi"], 182: ["Izukyu.Izukyu"], 185: ["WataraseKeikoku.WataraseKeikoku"],
    186: ["KashimaRinkai.OaraiKashima"], 187: ["Moka.Moka"], 189: ["Yamaman.Yukarigaoka"], 401: ["Minatomirai.Minatomirai"],
    412: ["MIR.TsukubaExpress"], 562: ["Shibayama.Shibayama"], 642: ["UtsunomiyaLightRail.UtsunomiyaLightRail"],
}


def y_fetch(url):
    last = None
    for i in range(2):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=YUA), timeout=20) as r:
                return r.read().decode("utf-8", "replace")
        except Exception as e:
            last = e
            time.sleep(3)
    raise last


def y_strip(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip()


def y_time(s, now):
    """'12月14日 19時50分' -> ISO (JST). 年は現在から推定する。"""
    m = re.search(r"(\d+)月(\d+)日\s*(\d+)時(\d+)分", s or "")
    if not m:
        return ""
    mo, d, h, mi = map(int, m.groups())
    y = now.year if mo <= now.month else now.year - 1
    return "%04d-%02d-%02dT%02d:%02d:00+09:00" % (y, mo, d, h, mi)


RESUMED_RE = re.compile(r"再開(しました|しています|いたしました|いたしております|済み)|再開済み|(平常|通常)(どおり|通り)?(の)?運転(に戻|を再開)")
SUSPENDED_NOW_RE = re.compile(r"見合わせ(て(おり)?ます|中|となっています|ております|る見込み|を継続)|見合わせとなって")
SUSPENDED_PAST_RE = re.compile(r"見合わせて(い)?(ました|た)|見合わせていましたが")
PARTIAL_RE = re.compile(r"一部(の)?列車|一部(の)?電車|一部区間の列車")
SECTION_RE = re.compile(r"([^\s、。,，「」（）()]{1,14}?)駅?[〜～~]([^\s、。,，「」（）()]{1,14}?)駅?(?:間|の間|まで|の)")


def y_classify(status, text):
    """Yahoo の状況＋本文 -> (label, severe_candidate, partial).  label は看板の表示名にそろえる。"""
    all_ = status + " " + text
    suspended_now = bool(SUSPENDED_NOW_RE.search(text)) and not SUSPENDED_PAST_RE.search(text)
    if status == "運転再開" or (RESUMED_RE.search(text) and not suspended_now):
        return "運転再開", False, False
    partial = bool(PARTIAL_RE.search(text))
    # 「他線の見合わせの影響で遅れ」のような文は見合わせにしない（本文が"見合わせています"のときだけ、または状況欄が運転見合わせ）
    if status == "運転見合わせ" or suspended_now or (("見合わせ" in all_) and status != "列車遅延" and not re.search(r"遅れ|遅延", all_) and not SUSPENDED_PAST_RE.search(text)):
        return "運転見合わせ", True, partial
    if re.search(r"運休|運転を?取りやめ", all_) and not re.search(r"遅れ|遅延", all_):
        return "運休", True, partial
    if status == "列車遅延" or re.search(r"遅れ|遅延", all_):
        return "遅延", False, False
    return status or "運行情報", False, False


BAD_NAME_RE = re.compile(r"[0-9０-９:：]|始発|終電|頃|時|分")


def y_sections(text):
    out = []
    for a, b in SECTION_RE.findall(text):
        a, b = a.strip(), b.strip()
        if not a or not b or BAD_NAME_RE.search(a + b):   # 「始発〜06:40頃」のような時刻は区間ではない
            continue
        if a != b and not any(x["fromName"] == a and x["toName"] == b for x in out):
            out.append({"fromName": a, "toName": b})
    return out[:4]


def y_resume_time(text):
    m = re.search(r"(\d{1,2})[:：時](\d{2})分?頃?(?:に|から|ごろ)?[^。]{0,8}再開", text)
    return "%d:%02d" % (int(m.group(1)), int(m.group(2))) if m else ""


def fetch_yahoo(now):
    """Return the "yahoo" block, or raise. At most 1 + YAHOO_MAX_DETAIL requests."""
    area = y_fetch(YAHOO_AREA)
    rows = {}
    for lid, name, st in re.findall(r'<tr><td><a href="/diainfo/(\d+)/0">(.*?)</a></td><td>(.*?)</td><td>.*?</td></tr>', area, re.S):
        rows[int(lid)] = (y_strip(name), y_strip(st))
    if len(rows) < 50:
        raise RuntimeError("Yahoo area page parse failed (%d rows)" % len(rows))
    um = re.search(r'"updateTimeText":"([^"]+)"', area) or re.search(r'class="subText">([^<]*)<', area)
    updated = y_time(um.group(1), now) if um else ""
    items, skipped, detail_n = [], [], 0
    for lid in sorted(rows):
        name, st = rows[lid]
        if st == "平常運転":
            continue
        if lid not in YMAP:
            skipped.append(name)
            continue
        if detail_n >= YAHOO_MAX_DETAIL:
            break
        if detail_n:
            time.sleep(YAHOO_PAUSE)
        detail_n += 1
        text, posted, status = "", "", st
        try:
            h = y_fetch(YAHOO_LINE % lid)
            m = re.search(r'id="mdServiceStatus">.*?<dt>(.*?)</dt>\s*<dd[^>]*>(.*?)</dd>', h, re.S)
            if m:
                status = y_strip(m.group(1)) or st
                dd = m.group(2)
                sp = re.search(r"<span>[（(]([^<]*掲載)[）)]</span>", dd)
                posted = y_time(sp.group(1), now) if sp else ""
                text = y_strip(re.sub(r"<span>.*?</span>", "", dd))
        except Exception as e:
            print("yahoo detail %d failed: %s" % (lid, e), file=sys.stderr)
        if status == "平常運転":
            continue
        label, severe, partial = y_classify(status, text)
        secs = y_sections(text)
        it = {"yid": lid, "name": name, "railways": YMAP[lid], "status": status, "label": label, "text": text}
        if posted:
            it["postedAt"] = posted
        if secs:
            it["sections"] = secs
        if partial:
            it["partial"] = True
        rt = y_resume_time(text) if label == "運転再開" else ""
        if rt:
            it["resumeAt"] = rt
        items.append(it)
    return {"fetchedAt": now.isoformat(timespec="seconds"), "updatedAt": updated, "lines": len(rows), "items": items, "skipped": skipped}


def previous_yahoo(now):
    """Yahoo が取れなかったとき：前回公開分（status ブランチ）を YAHOO_KEEP_MIN 分以内なら引き継ぐ。"""
    try:
        with urllib.request.urlopen(urllib.request.Request(RAW_PREV, headers=UA), timeout=15) as r:
            prev = json.load(r)
        y = prev.get("yahoo")
        age = (now - datetime.datetime.fromisoformat(y["fetchedAt"])).total_seconds() / 60
        if y and y.get("items") is not None and 0 <= age <= YAHOO_KEEP_MIN:
            y["stale"] = True
            return y
    except Exception as e:
        print("no usable previous yahoo: %s" % e, file=sys.stderr)
    return None


def main(out):
    tid = get("https://mini-tokyo.appspot.com/tid")
    try:
        info = get("https://mini-tokyo.appspot.com/traininfo")
    except Exception:
        info = []
    delays = {x["id"]: x["delay"] for x in tid if x.get("id") and x.get("delay")}
    now = datetime.datetime.now(JST)
    data = {"fetchedAt": now.isoformat(timespec="seconds"), "trains": len(tid), "delays": delays, "info": info}
    # Yahoo は失敗しても Mini Tokyo 側に影響させない
    try:
        data["yahoo"] = fetch_yahoo(now)
    except Exception as e:
        print("yahoo failed: %s" % e, file=sys.stderr)
        try:
            data["yahoo"] = previous_yahoo(now)
        except Exception:
            data["yahoo"] = None
    with open(out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    y = data.get("yahoo") or {}
    print("trains", len(tid), "delayed", len(delays), "info", len(info), "yahoo_items", len(y.get("items", [])), "yahoo_stale", bool(y.get("stale")))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "status.json")
