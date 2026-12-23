# Which Pokémon

Juego arcade de adivinar Pokémon por su silueta: https://play.mcbridge.pro/whichpokemon

En cada ronda hay cuatro nombres en orden aleatorio: el correcto, otro Pokémon real y dos inventados. Al responder se ve la ficha del Pokémon. Se empieza con 3 vidas y, al perderlas, se firma con hasta 3 letras o se deja vacío.

## Carpetas

| Ruta | Qué es |
| --- | --- |
| `web/` | El juego, sin compilar: `index.html`, `style.css`, `names.js` (inventa los nombres), `music.js` (música de fondo original; volumen y ritmo en `MUSIC`) y `game.js` |
| `web/data/` | Datos e imágenes que usa el juego, generados por el scraping |
| `pokemon.sqlite` | La misma base de datos en SQLite: tablas `pokemon`, `evolution` y `move` |
| `scraper/scrape.py` | Descarga todo de pokemondb.net |
| `api/whichpokemon.js` | Servicio de puntuaciones, sobre Postgres (Neon) |
| `deploy.py` | Publica en Vercel |

## Probarlo en local

```
python -m http.server -d web
```

En local las puntuaciones se guardan en el navegador.

## Regenerar los datos

```
pip install requests beautifulsoup4 lxml pillow
python scraper/scrape.py
```

Tarda unos 40 minutos porque el `robots.txt` de pokemondb.net pide 2 segundos entre páginas. Lo descargado queda en `cache/`, así que se puede cortar y relanzar.

## Puntuaciones

- `GET /api/whichpokemon` devuelve las 10 mejores.
- `POST /api/whichpokemon` guarda `id` (UUID de la partida), `aciertos` y `nombre`. El `timestamp` lo pone el servidor.

Con `"prueba": true` el registro no aparece en la tabla del juego; se ve en `GET /api/whichpokemon?prueba=1`.

## Publicar

play.mcbridge.pro es el proyecto `play` de Vercel. `deploy.py` parte de lo que hay publicado y solo cambia lo de este juego. Necesita `VERCEL_TOKEN=...` en `.env.local`, que no se sube a git.

```
python deploy.py --dry-run
python deploy.py
```

Los datos y las imágenes proceden de [pokemondb.net](https://pokemondb.net/pokedex/). Pokémon es una marca de Nintendo, Creatures y GAME FREAK; este proyecto no es oficial.
