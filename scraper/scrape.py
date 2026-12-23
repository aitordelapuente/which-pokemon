"""Crea la base de datos de Pokémon a partir de pokemondb.net.

Uso:  pip install requests beautifulsoup4 lxml pillow
      python scraper/scrape.py            # todos
      python scraper/scrape.py --limit 30 # prueba rápida

Todo lo descargado queda en cache/, así que se puede cortar y relanzar.
Genera pokemon.sqlite, web/data/pokemon.json y web/data/sheet-N.webp.
"""
import argparse, io, json, re, sqlite3, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.robotparser import RobotFileParser

import requests
from bs4 import BeautifulSoup
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
CACHE, OUT = ROOT / "cache", ROOT / "web" / "data"
SITE, IMG = "https://pokemondb.net", "https://img.pokemondb.net"
CELL, COLS = 320, 5  # hojas de 5x5 imágenes
GEN_END = [151, 251, 386, 493, 649, 721, 809, 905, 1025]

http = requests.Session()
http.headers["User-Agent"] = "which-pokemon-scraper/1.0"
robots = RobotFileParser()


def get(url, name, delay):
    """Descarga con caché, pausa y reintentos. Devuelve None si no existe."""
    f = CACHE / name
    if f.exists():
        return f.read_bytes() or None
    if url.startswith(SITE) and not robots.can_fetch(http.headers["User-Agent"], url):
        raise SystemExit(f"robots.txt no permite {url}")
    for n in range(5):
        time.sleep(delay * (1 + 4 * n))
        try:
            r = http.get(url, timeout=30)
        except requests.RequestException as e:
            print("reintento", url, e)
            continue
        if r.status_code in (404, 410):
            f.write_bytes(b"")
            return None
        if r.ok:
            tmp = f.with_suffix(".tmp-" + name)
            tmp.write_bytes(r.content)
            tmp.replace(f)  # nunca deja un archivo a medias
            return r.content
        print("reintento", url, r.status_code)
    raise SystemExit(f"No se pudo descargar {url}")


def text(el):
    return re.sub(r"\s+", " ", el.get_text(" ", strip=True)) if el else ""


def index(html):
    """Una entrada por número: la primera fila es la forma base."""
    out = {}
    for tr in BeautifulSoup(html, "lxml").select("table#pokedex tbody tr"):
        td = tr.find_all("td")
        num, link = int(re.search(r"\d+", text(td[0]))[0]), td[1].select_one("a.ent-name")
        if num not in out:
            out[num] = dict(id=num, name=text(link), slug=link["href"].rsplit("/", 1)[1],
                            types=[text(a).lower() for a in td[2].select("a.type-icon")],
                            stats=[int(text(c)) for c in td[4:10]])
    return [out[k] for k in sorted(out)]


def evolution(soup):
    """Lista de pasos [de, a, condición]."""
    edges = {}

    def walk(box, parent):
        cond = ""
        for el in box.find_all(True, recursive=False):
            cls = el.get("class", [])
            if "infocard-arrow" in cls:
                cond = re.sub(r"\s+([,)])", r"\1", text(el.find("small")).strip("() "))
            elif "infocard-evo-split" in cls:
                for branch in el.find_all(class_="infocard-list-evo", recursive=False):
                    walk(branch, parent)
            elif "infocard" in cls:
                m = re.search(r"#(\d+)", text(el))
                if not m:
                    continue
                num = int(m[1])
                if parent and parent != num:
                    edges.setdefault((parent, num), cond)
                parent, cond = num, ""

    for box in soup.select("div.infocard-list-evo"):
        if not box.find_parent(class_="infocard-list-evo"):
            walk(box, None)
    return [[a, b, c] for (a, b), c in edges.items()]


def moves(soup):
    """Los 4 ataques más fuertes que aprende por nivel."""
    h = soup.find(["h2", "h3"], string=re.compile("learnt by level up", re.I))
    table = h and h.find_next("table", class_="data-table")
    found = {}
    for tr in table.select("tbody tr") if table else []:
        td = tr.find_all("td")
        img = td[3].find("img")
        power, level = text(td[4]), text(td[0])  # a veces "—" o "?"
        found[text(td[1])] = [text(td[1]), text(td[2]).lower(),
                              (img.get("title") or img.get("alt") or "").lower() if img else "",
                              int(power) if power.isdigit() else 0, int(level) if level.isdigit() else 0]
    return sorted(found.values(), key=lambda m: (-m[3], -m[4]))[:4]


def detail(html, p):
    soup = BeautifulSoup(html, "lxml")
    info = {text(tr.th): tr.td for tr in soup.select_one("table.vitals-table").select("tr") if tr.th and tr.td}
    num = lambda k: float((re.search(r"[\d.]+", text(info.get(k))) or [0])[0])
    p.update(gen=next(i for i, end in enumerate(GEN_END, 1) if p["id"] <= end),
             height=num("Height"), weight=num("Weight"),
             abilities=list(dict.fromkeys(text(a) for a in info["Abilities"].select("a"))) if "Abilities" in info else [],
             evo=evolution(soup), moves=moves(soup))
    art = soup.select_one('a[href*="/artwork/"]')
    p["art"] = art["href"] if art else f"{IMG}/artwork/large/{p['slug']}.jpg"


def sprite(p, delay):
    return get(f"{IMG}/sprites/home/normal/{p['slug']}.png", f"{p['id']}-home", delay)


def picture(p, delay):
    """Imagen con fondo transparente, centrada en una celda."""
    raw = sprite(p, delay)
    im = Image.open(io.BytesIO(raw)).convert("RGBA") if raw else None
    if im is None or im.getchannel("A").getextrema()[0] > 0:
        raw = get(p["art"], f"{p['id']}-art", delay)
        rgb = Image.open(io.BytesIO(raw)).convert("RGB")
        # El arte oficial viene sobre blanco: se borra el blanco conectado al borde.
        big = Image.new("RGB", (rgb.width + 2, rgb.height + 2), "white")
        big.paste(rgb, (1, 1))
        key = (255, 0, 254)
        ImageDraw.floodfill(big, (0, 0), key, thresh=24)
        im = big.convert("RGBA")
        im.putdata([(0, 0, 0, 0) if q[:3] == key else q for q in im.getdata()])
    im = im.crop(im.getchannel("A").point(lambda a: 255 * (a > 8)).getbbox())
    k = (CELL - 12) / max(im.size)
    im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    cell = Image.new("RGBA", (CELL, CELL))
    cell.paste(im, ((CELL - im.width) // 2, (CELL - im.height) // 2))
    return cell


def save(mons):
    db = sqlite3.connect(ROOT / "pokemon.sqlite")
    db.executescript("""
      DROP TABLE IF EXISTS pokemon; DROP TABLE IF EXISTS evolution; DROP TABLE IF EXISTS move;
      CREATE TABLE pokemon(id INTEGER PRIMARY KEY, name TEXT, slug TEXT, gen INT, type1 TEXT, type2 TEXT,
        height_m REAL, weight_kg REAL, abilities TEXT, hp INT, attack INT, defense INT, sp_atk INT, sp_def INT, speed INT);
      CREATE TABLE evolution(from_id INT, to_id INT, condition TEXT, PRIMARY KEY(from_id, to_id));
      CREATE TABLE move(pokemon_id INT, name TEXT, type TEXT, category TEXT, power INT, level INT);""")
    for p in mons:
        db.execute(f"INSERT INTO pokemon VALUES({','.join('?' * 15)})",
                   (p["id"], p["name"], p["slug"], p["gen"], p["types"][0], (p["types"] + [None])[1],
                    p["height"], p["weight"], ", ".join(p["abilities"]), *p["stats"]))
        db.executemany("INSERT OR IGNORE INTO evolution VALUES(?,?,?)", p["evo"])
        db.executemany("INSERT INTO move VALUES(?,?,?,?,?,?)", [(p["id"], *m) for m in p["moves"]])
    db.commit()
    rows = [json.dumps({k: v for k, v in p.items() if k not in ("slug", "art")},
                       ensure_ascii=False, separators=(",", ":")) for p in mons]
    (OUT / "pokemon.json").write_text("[\n" + ",\n".join(rows) + "\n]\n", encoding="utf-8")


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--limit", type=int)
    a.add_argument("--delay", type=float, default=2, help="segundos entre fichas (robots.txt pide 2)")
    a = a.parse_args()
    CACHE.mkdir(exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    r = http.get(SITE + "/robots.txt", timeout=30)
    r.raise_for_status()
    robots.parse(r.text.splitlines())
    if (d := robots.crawl_delay(http.headers["User-Agent"])):
        a.delay = max(a.delay, float(d))
    mons = index(get(SITE + "/pokedex/all", "index.html", a.delay))[:a.limit]
    # Las imágenes están en otro servidor: se bajan a la vez que las fichas.
    with ThreadPoolExecutor(2) as pool:
        imgs = pool.map(lambda p: sprite(p, 1), mons)
        pages = []
        for i, p in enumerate(mons, 1):
            pages.append(get(f"{SITE}/pokedex/{p['slug']}", f"{p['id']}.html", a.delay))
            if i % 100 == 0:
                print(f"fichas {i}/{len(mons)}", flush=True)
        list(imgs)
    sheet, per = None, COLS * COLS
    for i, p in enumerate(mons):
        detail(pages[i], p)
        if i % per == 0:
            sheet = Image.new("RGBA", (CELL * COLS, CELL * COLS))
        sheet.paste(picture(p, 1), (i % COLS * CELL, i % per // COLS * CELL))
        if i % per == per - 1 or i == len(mons) - 1:
            sheet.save(OUT / f"sheet-{i // per}.webp", quality=80, method=4)
            print(f"{i + 1}/{len(mons)}", flush=True)
    save(mons)
    print("Listo:", len(mons), "Pokémon")


if __name__ == "__main__":
    main()
