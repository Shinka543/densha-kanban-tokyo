#!/usr/bin/env python3
"""Build per-station departure JSON from Mini Tokyo 3D's data directory.

Usage: python3 scripts/build_data.py <path-to-mini-tokyo-3d/data> [upstream-commit]
Writes site/data/index.json and site/data/st/<station-id>.json
"""
import json, math, os, sys, glob, shutil, collections, datetime

SRC = sys.argv[1]
COMMIT = sys.argv[2] if len(sys.argv) > 2 else ""
OUT = os.path.join(os.path.dirname(__file__), "..", "site", "data")

OPERATORS = [
    # (id, display name, major?)
    ("JR-East", "JR東日本", True), ("TokyoMetro", "東京メトロ", True), ("Toei", "都営（東京都交通局）", True),
    ("Seibu", "西武鉄道", True), ("Tobu", "東武鉄道", True), ("Keio", "京王電鉄", True), ("Odakyu", "小田急電鉄", True),
    ("Tokyu", "東急電鉄", True), ("Keikyu", "京急電鉄", True), ("Keisei", "京成電鉄", True), ("Sotetsu", "相模鉄道（相鉄）", True),
    ("TWR", "東京臨海高速鉄道（りんかい線）", True), ("Yurikamome", "ゆりかもめ", True), ("MIR", "つくばエクスプレス", True),
    ("YokohamaMunicipal", "横浜市営地下鉄", True), ("Minatomirai", "横浜高速鉄道（みなとみらい線）", True),
    ("TokyoMonorail", "東京モノレール", True), ("TamaMonorail", "多摩モノレール", True), ("SaitamaRailway", "埼玉高速鉄道", True),
    ("ToyoRapid", "東葉高速鉄道", True), ("Hokuso", "北総鉄道", True), ("Shibayama", "芝山鉄道", True),
    ("JR-Central", "JR東海", False), ("ChibaMonorail", "千葉都市モノレール", False), ("ShonanMonorail", "湘南モノレール", False),
    ("YokohamaSeaside", "横浜シーサイドライン", False), ("SaitamaTransit", "埼玉新都市交通（ニューシャトル）", False),
    ("Yamaman", "山万（ユーカリが丘線）", False), ("KantoRailway", "関東鉄道", False), ("Ryutetsu", "流鉄", False),
    ("Enoden", "江ノ島電鉄", False), ("OdakyuHakone", "小田急箱根（箱根登山鉄道）", False), ("IzuHakone", "伊豆箱根鉄道", False),
    ("Izukyu", "伊豆急行", False), ("Fujikyu", "富士山麓電気鉄道（富士急）", False), ("Chichibu", "秩父鉄道", False),
    ("Kominato", "小湊鐵道", False), ("Isumi", "いすみ鉄道", False), ("Choshi", "銚子電気鉄道", False),
    ("KashimaRinkai", "鹿島臨海鉄道", False), ("Hitachinaka", "ひたちなか海浜鉄道", False), ("Moka", "真岡鐵道", False),
    ("UtsunomiyaLightRail", "宇都宮ライトレール", False), ("Jomo", "上毛電気鉄道", False), ("Joshin", "上信電鉄", False),
    ("WataraseKeikoku", "わたらせ渓谷鐵道", False),
]
SKIP_RAILWAYS = {"JR-East.YamanoteFreight", "JR-East.TokaidoFreight", "JR-East.OsakiBranch"}
# Line symbols shown in the blue square (platform numbers are not in the open data)
CODES = {
    "JR-East.Yamanote": "JY", "JR-East.ChuoRapid": "JC", "JR-East.ChuoSobuLocal": "JB", "JR-East.KeihinTohokuNegishi": "JK",
    "JR-East.SaikyoKawagoe": "JA", "JR-East.ShonanShinjuku": "JS", "JR-East.Tokaido": "JT", "JR-East.Utsunomiya": "JU",
    "JR-East.Takasaki": "JU", "JR-East.Yokosuka": "JO", "JR-East.SobuRapid": "JO", "JR-East.Keiyo": "JE",
    "JR-East.KeiyoKoyaBranch": "JM", "JR-East.KeiyoFutamataBranch": "JM", "JR-East.Musashino": "JM",
    "JR-East.MusashinoKunitachiBranch": "JM", "JR-East.MusashinoOmiyaBranch": "JM", "JR-East.MusashinoNishiUrawaBranch": "JM",
    "JR-East.JobanRapid": "JJ", "JR-East.JobanLocal": "JL", "JR-East.Nambu": "JN", "JR-East.Yokohama": "JH",
    "JR-East.Ome": "JC", "JR-East.Itsukaichi": "JC", "JR-East.Tsurumi": "JI", "JR-East.SotetsuDirect": "JA",
    "TokyoMetro.Ginza": "G", "TokyoMetro.Marunouchi": "M", "TokyoMetro.MarunouchiBranch": "Mb", "TokyoMetro.Hibiya": "H",
    "TokyoMetro.Tozai": "T", "TokyoMetro.Chiyoda": "C", "TokyoMetro.Yurakucho": "Y", "TokyoMetro.Hanzomon": "Z",
    "TokyoMetro.Namboku": "N", "TokyoMetro.Fukutoshin": "F", "Toei.Asakusa": "A", "Toei.Mita": "I", "Toei.Shinjuku": "S",
    "Toei.Oedo": "E", "Toei.Arakawa": "SA", "Seibu.Ikebukuro": "SI", "Seibu.S-Fukutoshin": "SI", "Seibu.S-Yurakucho": "SI",
    "Seibu.SeibuChichibu": "SI", "Seibu.Toshima": "SI", "Seibu.Sayama": "SI", "Seibu.SeibuYurakucho": "SI",
    "Seibu.Shinjuku": "SS", "Seibu.Haijima": "SS", "Seibu.Kokubunji": "SK", "Seibu.Tamako": "ST", "Seibu.Seibuen": "SS",
    "Seibu.Tamagawa": "SW", "Seibu.Yamaguchi": "SY", "Tobu.TobuSkytree": "TS", "Tobu.TobuSkytreeBranch": "TS",
    "Tobu.Isesaki": "TI", "Tobu.Nikko": "TN", "Tobu.TobuUrbanPark": "TD", "Tobu.Tojo": "TJ", "Tobu.Ogose": "TJ",
    "Tobu.Kameido": "TS", "Tobu.Daishi": "TS", "Keio.Keio": "KO", "Keio.KeioNew": "KO", "Keio.Sagamihara": "KO",
    "Keio.Takao": "KO", "Keio.Keibajo": "KO", "Keio.Dobutsuen": "KO", "Keio.Inokashira": "IN", "Odakyu.Odawara": "OH",
    "Odakyu.Tama": "OT", "Odakyu.Enoshima": "OE", "Tokyu.Toyoko": "TY", "Tokyu.DenEnToshi": "DT", "Tokyu.Meguro": "MG",
    "Tokyu.TokyuShinYokohama": "SH", "Tokyu.Oimachi": "OM", "Tokyu.Ikegami": "IK", "Tokyu.TokyuTamagawa": "TM",
    "Tokyu.Kodomonokuni": "KD", "Tokyu.Setagaya": "SG", "Keikyu.Main": "KK", "Keikyu.Airport": "KK", "Keikyu.Daishi": "KK",
    "Keikyu.Zushi": "KK", "Keikyu.Kurihama": "KK", "Keisei.Main": "KS", "Keisei.Oshiage": "KS", "Keisei.Chiba": "KS",
    "Keisei.Chihara": "KS", "Keisei.NaritaSkyAccess": "KS", "Keisei.Kanamachi": "KS", "Keisei.HigashiNarita": "KS",
    "Keisei.Matsudo": "KS", "Sotetsu.Main": "SO", "Sotetsu.Izumino": "SO", "Sotetsu.SotetsuShinYokohama": "SO",
    "TWR.Rinkai": "R", "Yurikamome.Yurikamome": "U", "MIR.TsukubaExpress": "TX", "Minatomirai.Minatomirai": "MM",
    "TokyoMonorail.HanedaAirport": "MO", "TamaMonorail.TamaMonorail": "TT", "SaitamaRailway.SaitamaRailway": "SR",
    "ToyoRapid.ToyoRapid": "TR", "Hokuso.Hokuso": "HS", "YokohamaMunicipal.Blue": "B", "YokohamaMunicipal.Green": "G",
    "Toei.NipporiToneri": "NT", "YokohamaSeaside.KanazawaSeaside": "SL", "SaitamaTransit.NewShuttle": "NS",
    "Enoden.Enoden": "EN", "OdakyuHakone.HakoneTozan": "OH", "ChibaMonorail.Line1": "CM", "ChibaMonorail.Line2": "CM",
    "ShonanMonorail.ShonanMonorail": "SMR", "UtsunomiyaLightRail.UtsunomiyaLightRail": "LRT",
}
LOOP_HUBS = {
    "JR-East.Yamanote": ["品川", "渋谷", "新宿", "池袋", "上野", "東京"],
}
SHORT_TYPE = {"各駅停車": "各停"}


def load(name):
    with open(os.path.join(SRC, name), encoding="utf-8") as f:
        return json.load(f)


def tmin(s):
    h, m = int(s[:2]), int(s[3:5])
    v = h * 60 + m
    if h < 3:
        v += 1440
    return v


def main():
    railways = {r["id"]: r for r in load("railways.json")}
    stations = {s["id"]: s for s in load("stations.json")}
    types = {t["id"]: t for t in load("train-types.json")}
    dirs = {d["id"]: d for d in load("rail-directions.json")}

    def sname(sid):
        s = stations.get(sid)
        if s:
            return s["title"]["ja"]
        return sid.split(".")[-1]

    def sen(sid):
        s = stations.get(sid)
        return s["title"].get("en", "") if s else ""

    trains = []
    for f in sorted(glob.glob(os.path.join(SRC, "train-timetables", "*.json"))):
        with open(f, encoding="utf-8") as fh:
            trains.extend(json.load(fh))
    by_id = {x["id"]: x for x in trains}

    # departures[stationId][calendar] -> list
    deps = collections.defaultdict(lambda: collections.defaultdict(list))
    used_rw = set()
    for x in trains:
        rw = x["r"]
        if rw in SKIP_RAILWAYS or rw not in railways:
            continue
        cal = x["id"][len(x["t"]) + 1:].split(".")[0]
        tt = x["tt"]
        ttype = types.get(x["y"], {}).get("title", {}).get("ja", "")
        ttype = SHORT_TYPE.get(ttype, ttype)
        name = ""
        if x.get("nm"):
            name = x["nm"][0].get("ja", "").replace(" ", "")
        pt = ""
        if x.get("pt"):
            p = by_id.get(x["pt"][0])
            pt = p["t"] if p else ""
        ds = x.get("ds")
        if ds:
            dest = "・".join(sname(s) for s in ds)
            dest_en = " & ".join(sen(s) for s in ds if sen(s))
        else:
            dest = dest_en = None
        # full stop sequence (follow next-train links for loop lines)
        seq = [s["s"] for s in tt]
        if not ds:
            nx = x
            for _ in range(3):
                if not nx.get("nt"):
                    break
                nx = by_id.get(nx["nt"][0])
                if not nx:
                    break
                seq += [s["s"] for s in nx["tt"]]
        for i, s in enumerate(tt):
            if "d" not in s:
                continue
            if ds and s["s"] in ds and i == len(tt) - 1:
                continue
            d_ = dest
            e_ = dest_en
            if d_ is None:
                hubs = LOOP_HUBS.get(rw)
                here = sname(s["s"])
                ahead = []
                for sid in seq[i + 1:]:
                    n = sname(sid)
                    if n == here:
                        continue
                    if (hubs is None or n in hubs) and n not in ahead:
                        ahead.append(n)
                    if len(ahead) == 2:
                        break
                if not ahead and len(tt) > 1:
                    ahead = [sname(tt[-1]["s"])]
                d_ = "・".join(ahead) + "方面"
                e_ = ""
            deps[s["s"]][cal].append((tmin(s["d"]), ttype, name, d_, e_ or "", x["d"], x["t"], pt))
            used_rw.add(rw)

    shutil.rmtree(os.path.join(OUT, "st"), ignore_errors=True)
    os.makedirs(os.path.join(OUT, "st"), exist_ok=True)
    total = 0
    for sid, cals in deps.items():
        strs = []
        sidx = {}

        def S(v):
            if v not in sidx:
                sidx[v] = len(strs)
                strs.append(v)
            return sidx[v]

        out = {}
        for cal, rows in cals.items():
            seen = set()
            lst = []
            for r in sorted(rows):
                key = (r[0], r[6], r[5])
                if key in seen:
                    continue
                seen.add(key)
                lst.append([r[0], S(r[1]), S(r[2]), S(r[3]), S(r[4]), S(r[5]), S(r[6]), S(r[7])])
            out[cal] = lst
        data = {"s": strs, "c": out}
        path = os.path.join(OUT, "st", sid + ".json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        total += os.path.getsize(path)

    # index
    ops_out = []
    for oid, oname, major in OPERATORS:
        lines = collections.OrderedDict()
        for rid, r in railways.items():
            if rid.split(".")[0] != oid or rid in SKIP_RAILWAYS or rid not in used_rw:
                continue
            title = r["title"]["ja"]
            ln = lines.setdefault(title, {"name": title, "en": r["title"].get("en", ""), "color": r.get("color", "#888"),
                                          "code": CODES.get(rid, ""), "rws": [], "stations": collections.OrderedDict()})
            ln["rws"].append(rid)
            if not ln["code"] and CODES.get(rid):
                ln["code"] = CODES[rid]
            for sid in r["stations"]:
                if sid not in deps:
                    continue
                n = sname(sid)
                st = ln["stations"].setdefault(n, {"n": n, "en": sen(sid), "ids": []})
                if sid not in st["ids"]:
                    st["ids"].append(sid)
        if not lines:
            continue
        ls = []
        for ln in lines.values():
            ln["stations"] = list(ln["stations"].values())
            if ln["stations"]:
                ls.append(ln)
        ops_out.append({"id": oid, "name": oname, "major": major, "lines": ls})
    index = {
        "built": datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).strftime("%Y-%m-%d %H:%M JST"),
        "upstream": COMMIT,
        "dirs": {k: v["title"]["ja"] for k, v in dirs.items()},
        "dirsEn": {k: v["title"].get("en", "") for k, v in dirs.items()},
        "operators": ops_out,
    }
    # 駅セレクトの表示順：東京駅に近い端から並べる（環状線は除く）。データの並びは変えず rev フラグのみ付ける
    def _tkdist(sid):
        if sid not in stations or "coord" not in stations[sid]:
            return None
        lng, lat = stations[sid]["coord"][0], stations[sid]["coord"][1]
        return math.hypot((lat - 35.6812) * 111, (lng - 139.7671) * 111 * math.cos(math.radians(35.68)))
    for o in ops_out:
        for ln in o["lines"]:
            st = ln["stations"]
            if len(st) < 2 or st[0]["n"] == st[-1]["n"] or ln["name"] in ("山手線", "大江戸線", "池袋線"):
                continue
            da, db = _tkdist(st[0]["ids"][0]), _tkdist(st[-1]["ids"][0])
            if da is not None and db is not None and db < da:
                ln["rev"] = True
    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, separators=(",", ":"))
    # station coordinates (lat, lng) for the 「附近の駅」 feature
    coords = {}
    for o in ops_out:
        for ln in o["lines"]:
            for s in ln["stations"]:
                for sid in s["ids"]:
                    if sid in stations and "coord" in stations[sid]:
                        coords[sid] = [round(stations[sid]["coord"][1], 5), round(stations[sid]["coord"][0], 5)]
    with open(os.path.join(OUT, "coords.json"), "w", encoding="utf-8") as f:
        json.dump(coords, f, separators=(",", ":"), sort_keys=True)
    print("stations:", len(deps), "bytes:", total, "operators:", len(ops_out),
          "lines:", sum(len(o["lines"]) for o in ops_out))


if __name__ == "__main__":
    main()
