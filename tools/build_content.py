"""Build data/content.json from the human-readable sources in tools/src/.

Frequency: Zipf values come from the `wordfreq` package (Robyn Speer et al.; data CC BY-SA 4.0,
includes SUBTLEX and other corpora). Run:  pip install wordfreq && python3 tools/build_content.py
"""
import json
import re
from pathlib import Path

from wordfreq import zipf_frequency

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "tools" / "src"


def rows(name):
    for line in (SRC / name).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            yield [c.strip() for c in line.split("|")]


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:40]


def level_for(z):
    if z >= 5.0:
        return "A2"
    if z >= 4.3:
        return "B1"
    if z >= 3.6:
        return "B2"
    return "C1"


items, seen = [], set()

for r in rows("words.txt"):
    en, pos, ipa, fr, ex, exfr = r[:6]
    note = r[6] if len(r) > 6 else ""
    iid = "w-" + slug(en)
    if iid in seen:
        continue
    seen.add(iid)
    z = round(zipf_frequency(en, "en"), 2)
    items.append(dict(id=iid, type="word", track="gen", domain="General English", en=en, pos=pos, ipa=ipa,
                      fr=fr, ex=ex, exFr=exfr, note=note, zipf=z, level=level_for(z),
                      src="Sélection Fieldwork ; fréquence wordfreq (Zipf)", status="brouillon"))

for r in rows("chunks.txt"):
    track, func, en, fr, use = r[:5]
    iid = "c-" + slug(en)
    if iid in seen:
        continue
    seen.add(iid)
    items.append(dict(id=iid, type="chunk", track=track, domain=("Expressions pro · " if track == "pro" else "Expressions · ") + func,
                      en=en, fr=fr, ex=en, exFr=fr, note=use, pos="expression",
                      zipf=0, level="B1" if track == "pro" else "A2", src="Sélection Fieldwork", status="brouillon"))

for r in rows("terms.txt"):
    track, domain, en, ipa, fr, defn, ex = r[:7]
    note = r[7] if len(r) > 7 else ""
    iid = ("f-" if track == "fraud" else "p-") + slug(en)
    if iid in seen:
        continue
    seen.add(iid)
    items.append(dict(id=iid, type="term", track=track, domain=domain, en=en, ipa=ipa, fr=fr, def_=defn,
                      ex=ex, exFr="", note=note, pos="term", zipf=round(zipf_frequency(en, "en"), 2),
                      level="B2", src="Sélection Fieldwork", status="brouillon"))

for r in rows("verbs.txt"):
    base, past, pp, fr, ex, exfr = r[:6]
    note = r[6] if len(r) > 6 else ""
    iid = "v-" + slug(base)
    if iid in seen:
        continue
    seen.add(iid)
    z = round(zipf_frequency(base, "en"), 2)
    items.append(dict(id=iid, type="verb", track="gen", domain="Verbes irréguliers", en=base, past=past, pp=pp,
                      pos="verbe irrégulier", fr=fr, ex=ex, exFr=exfr, note=note, zipf=z, level=level_for(z),
                      src="Sélection Fieldwork ; fréquence wordfreq (Zipf)", status="brouillon"))

for it in items:
    if "def_" in it:
        it["def"] = it.pop("def_")

out = {"version": 1, "items": items}
(ROOT / "data" / "content.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
by = {}
for it in items:
    by[it["track"] + "/" + it["type"]] = by.get(it["track"] + "/" + it["type"], 0) + 1
print(len(items), by)
