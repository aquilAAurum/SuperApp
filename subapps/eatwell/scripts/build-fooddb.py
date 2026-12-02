#!/usr/bin/env python3
"""Builds data/fooddb.json from USDA SR28 (National Nutrient Database for Standard Reference,
Release 28; public domain) as compiled by the deprecated eatwell-app (aquilAAurum/EatWell,
eatwell-app/public/usda-sr28.json, made by its scripts/build-usda.mjs from `fda-nutrient-database`).

Input is treated as untrusted data: every field is type-checked, names and labels are stripped of
control characters and capped, numbers bounded. Run with `python3 -I`:

  git -C ../EatWell show origin/main:eatwell-app/public/usda-sr28.json > /tmp/sr28.json
  python3 -I scripts/build-fooddb.py /tmp/sr28.json data/fooddb.json

Input row: [id, name, group, kcal, protein, carbs, fat, fiber, sugar, sodium_mg, ...micros, portions]
Output row: [name, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, [[label, grams], ...]]
(all per 100 g). Portions that are plain weights (3 oz, 1 lb, 100 g) are dropped: the app always
offers g and oz.
"""
import json, re, sys

src, dst = sys.argv[1], sys.argv[2]
rows = json.load(open(src, encoding="utf-8"))
CTRL = re.compile(r"[\x00-\x1f\x7f]")
WEIGHT_ONLY = re.compile(r"^\s*[\d.]+\s*(oz|lb|lbs|g|kg)\s*$", re.I)
FRAC = {".25": "¼", ".33": "⅓", ".5": "½", ".67": "⅔", ".75": "¾", "0.25": "¼", "0.5": "½", "0.75": "¾"}


def num(v, hi):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or v < 0 or v > hi:
        return 0
    return round(float(v), 1)


def label(s):
    s = CTRL.sub("", s).replace("(1 NLEA serving)", "").replace(" ,", ",")
    s = re.sub(r"\s+", " ", s).strip(" ,")
    m = re.match(r"^(0?\.\d+)\s", s)
    if m and m.group(1) in FRAC:
        s = FRAC[m.group(1)] + s[len(m.group(1)):]
    return s[:60]


out, seen = [], set()
for r in rows:
    if not isinstance(r, list) or len(r) < 11 or not isinstance(r[1], str):
        continue
    name = CTRL.sub("", r[1]).strip()[:120]
    if not name or name.lower() in seen:
        continue
    seen.add(name.lower())
    portions = []
    for p in r[-1] if isinstance(r[-1], list) else []:
        if not (isinstance(p, list) and len(p) == 2 and isinstance(p[0], str)):
            continue
        g = num(p[1], 5000)
        lab = label(p[0])
        if g > 0 and lab and not WEIGHT_ONLY.match(lab) and len(portions) < 3:
            portions.append([lab, g])
    out.append([name, round(num(r[3], 1000)), num(r[4], 100), num(r[5], 100), num(r[6], 100), num(r[7], 100), num(r[8], 100), round(num(r[9], 50000)), portions])

out.sort(key=lambda x: x[0].lower())
json.dump({"source": "USDA National Nutrient Database for Standard Reference, Release 28 (public domain)", "rows": out},
          open(dst, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(len(out), "foods,", sum(1 for x in out if x[8]), "with household portions")
