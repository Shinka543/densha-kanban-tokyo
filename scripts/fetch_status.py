#!/usr/bin/env python3
"""Fetch Mini Tokyo 3D live train delays + line status and write a compact status.json."""
import json, sys, time, urllib.request, datetime

UA = {"User-Agent": "densha-kanban-tokyo (+https://github.com/Shinka543/densha-kanban-tokyo)"}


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


def main(out):
    tid = get("https://mini-tokyo.appspot.com/tid")
    try:
        info = get("https://mini-tokyo.appspot.com/traininfo")
    except Exception:
        info = []
    delays = {x["id"]: x["delay"] for x in tid if x.get("id") and x.get("delay")}
    now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9)))
    data = {"fetchedAt": now.isoformat(timespec="seconds"), "trains": len(tid), "delays": delays, "info": info}
    with open(out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print("trains", len(tid), "delayed", len(delays), "info", len(info))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "status.json")
