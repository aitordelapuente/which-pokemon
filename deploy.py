"""Publica el juego en https://play.mcbridge.pro/whichpokemon.

Ese sitio es el proyecto "play" de Vercel y no tiene repositorio propio, así que
este programa parte de lo que hay publicado, cambia solo lo de Which Pokémon y
conserva el resto. El token va en .env.local (VERCEL_TOKEN=...), fuera de git.

Uso:  python deploy.py --dry-run   # enseña los cambios sin publicar
      python deploy.py
"""
import base64, hashlib, os, re, sys, time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
API, PROJECT, TEAM = "https://api.vercel.com", "play", "o-bridge"
CARD = """    <li><a href="/whichpokemon">
      <img src="/img/whichpokemon.png" width="960" height="540" alt="Silueta de un Pokémon sobre rayos azules">
      <div class="info"><h2>Which Pokemon</h2><p>Adivina el Pokémon por su silueta antes de perder tus tres vidas.</p><span class="go">Jugar</span></div>
    </a></li>
"""


def token():
    env = ROOT / ".env.local"
    m = env.exists() and re.search(r"^VERCEL_TOKEN=[\"']?([^\"'\s]+)", env.read_text(), re.M)
    return os.environ.get("VERCEL_TOKEN") or (m and m[1]) or sys.exit("Falta VERCEL_TOKEN en .env.local")


http = requests.Session()
http.headers["Authorization"] = "Bearer " + token()


def call(method, path, **kw):
    r = http.request(method, API + path, params={"slug": TEAM}, timeout=120, **kw)
    if not r.ok:
        sys.exit(f"{method} {path}: {r.status_code} {r.text[:400]}")
    return r.json()


def current(dep):
    """Archivos fuente publicados ahora: {ruta: sha}."""
    out = {}

    def walk(nodes, pre=""):
        for n in nodes:
            if n["type"] == "directory":
                walk(n["children"], pre + n["name"] + "/")
            elif n["type"] == "file":
                out[pre + n["name"]] = n["uid"]

    walk(next(n["children"] for n in call("GET", f"/v6/deployments/{dep}/files") if n["name"] == "src"))
    return out


def main():
    live = call("GET", f"/v9/projects/{PROJECT}")["targets"]["production"]["id"]
    old = current(live)

    def read(path):
        return base64.b64decode(call("GET", f"/v8/deployments/{live}/files/{old[path]}")["data"])

    mine = {f"public/whichpokemon/{p.relative_to(ROOT / 'web').as_posix()}": p.read_bytes()
            for p in (ROOT / "web").rglob("*") if p.is_file()}
    mine |= {f"api/{p.name}": p.read_bytes() for p in (ROOT / "api").glob("*.js")}
    mine["public/img/whichpokemon.png"] = (ROOT / "portada.png").read_bytes()
    home = read("public/index.html").decode()
    if 'href="/whichpokemon"' not in home:
        if home.count("  </ul>") != 1:
            sys.exit("La portada ha cambiado: no encuentro dónde añadir la tarjeta")
        home = home.replace("  </ul>", CARD + "  </ul>")
    mine["public/index.html"] = home.encode()

    # Todo se vuelve a subir, también lo ajeno, para no depender de lo que Vercel conserve.
    files = {p: read(p) for p in old if p not in mine and not p.startswith("public/whichpokemon/")} | mine
    for p in sorted(files):
        sha = hashlib.sha1(files[p]).hexdigest()
        print("igual  " if old.get(p) == sha else "cambia " if p in old else "nuevo  ", p, len(files[p]))
    for p in sorted(set(old) - set(files)):
        print("quita  ", p)
    if "--dry-run" in sys.argv:
        return
    listed = []
    for p, b in files.items():
        sha = hashlib.sha1(b).hexdigest()
        call("POST", "/v2/files", data=b, headers={"x-vercel-digest": sha, "Content-Type": "application/octet-stream"})
        listed.append({"file": p, "sha": sha, "size": len(b)})
    if call("GET", f"/v9/projects/{PROJECT}")["targets"]["production"]["id"] != live:
        sys.exit("Alguien ha publicado mientras tanto. Vuelve a ejecutarlo.")
    dep = call("POST", "/v13/deployments", json={"name": PROJECT, "project": PROJECT, "target": "production", "files": listed})
    print("Publicando", dep["id"], "(anterior:", live + ")")
    while (state := call("GET", f"/v13/deployments/{dep['id']}")["readyState"]) not in ("READY", "ERROR", "CANCELED"):
        time.sleep(4)
    print(state)
    sys.exit(state != "READY")


if __name__ == "__main__":
    main()
