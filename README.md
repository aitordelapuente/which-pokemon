# Which Pokémon

Versión 1.0 (se muestra en la cabecera, en `web/index.html`)

Juego arcade de adivinar Pokémon por su silueta: https://play.mcbridge.pro/whichpokemon

Se elige una generación, de la 1 a la 9, o todas. En cada ronda hay cuatro nombres en orden aleatorio: el correcto, otro Pokémon real y dos inventados. Al responder se ve la ficha del Pokémon. Se empieza con 3 vidas y, al perderlas, se firma con hasta 3 letras o se deja vacío.

## Carpetas

| Ruta | Qué es |
| --- | --- |
| `web/` | El juego, sin compilar: `index.html`, `style.css`, `names.js` (inventa los nombres), `music.js` (música de fondo original; volumen y ritmo en `MUSIC`) y `game.js` |
| `web/data/` | Datos e imágenes que usa el juego, generados por el scraping |
| `pokemon.sqlite` | La base de datos completa en SQLite (ver abajo) |
| `scraper/scrape.py` | Descarga todo de pokemondb.net |
| `api/whichpokemon.js` | Servicio de puntuaciones, sobre Postgres (Neon) |
| `api/whichpokemon-partidas.js` | Registro de todas las partidas, en la misma base de datos |
| `api/_visita.js` | Deduce ubicación, navegador y dispositivo de cada partida |
| `deploy.py` | Publica en Vercel |

## Probarlo en local

```
python -m http.server -d web
```

En local las puntuaciones se guardan en el navegador.

## Base de datos

- `pokemon`, `evolution`, `move`: los 1.025 de la Pokédex nacional. `pokemon.gen` es la generación, y es lo que usa el juego.
- `form`: megaevoluciones, formas regionales y demás variantes, con sus tipos, tamaño y estadísticas. Están guardadas, pero no salen en el juego.
- `pokedex`: las 25 clasificaciones del menú lateral de pokemondb.net/pokedex, con su grupo y su orden.
- `pokedex_entry`: qué Pokémon hay en cada una, con su número en ella, su apartado (generación, isla, expansión...) y su forma.

Por ejemplo, los Pokémon de Rojo, Azul y Amarillo:

```sql
SELECT e.number, p.name FROM pokedex_entry e JOIN pokemon p ON p.id = e.pokemon_id
WHERE e.pokedex_id = 'game/red-blue-yellow' ORDER BY e.position;
```

## Regenerar los datos

```
pip install requests beautifulsoup4 lxml pillow
python scraper/scrape.py
```

Tarda unos 40 minutos porque el `robots.txt` de pokemondb.net pide 2 segundos entre páginas. Lo descargado queda en `cache/`, así que se puede cortar y relanzar.

## Puntuaciones

- `GET /api/whichpokemon` devuelve las 10 mejores.
- `POST /api/whichpokemon` guarda `id` (UUID de la partida), `aciertos`, `nombre` y `generacion` (0 son todas). El `timestamp` lo pone el servidor.

Con `"prueba": true` el registro no aparece en la tabla del juego; se ve en `GET /api/whichpokemon?prueba=1`.

## Registro de partidas

Cada partida se anota al empezar y con cada respuesta, se guarde o no la puntuación.

- `whichpokemon_games`: inicio, generación y versión. Su `id` es el mismo que en `whichpokemon_scores` si se guardó la puntuación.
- `whichpokemon_answers`: ronda, Pokémon, nombre elegido y resultado (`acierto`, `otro` si eligió el otro real, o `inventado`).
- `whichpokemon_partidas` y `whichpokemon_dificultad`: vistas con los totales por partida y por Pokémon.
- `whichpokemon_visitas`: desde dónde y con qué se juega cada partida. La vista `whichpokemon_jugadores` lo une con el resultado.

### Datos de los jugadores

- Ubicación aproximada (país, región, ciudad y zona horaria) según las cabeceras de Vercel. No se guardan ni la IP ni las coordenadas.
- Navegador y su versión, sistema, tipo de dispositivo, idioma y tamaño de pantalla.
- Origen: el dominio desde el que llega, y `utm_source`, `utm_medium` y `utm_campaign` si van en la dirección.

No se usan cookies ni ningún identificador, y no se sabe si un jugador vuelve. El navegador solo recuerda el sonido y la generación elegida. El aviso está en "Qué se guarda", en la portada, junto a los enlaces a los avisos comunes del sitio (`/privacidad` y `/aviso-legal`). Los datos se borran a los 25 meses y no salen en el resumen público. Se consultan en Neon:

```sql
SELECT pais, ciudad, dispositivo, count(*) AS partidas
FROM whichpokemon_jugadores WHERE NOT prueba GROUP BY 1, 2, 3 ORDER BY partidas DESC;
```

`GET /api/whichpokemon-partidas` devuelve un resumen. Para probar sin ensuciar los datos, abre el juego con `?prueba`; el resumen de esas partidas está en `?prueba=1`.

## Publicar

play.mcbridge.pro es el proyecto `play` de Vercel. `deploy.py` parte de lo que hay publicado y solo cambia lo de este juego. Necesita `VERCEL_TOKEN=...` en `.env.local`, que no se sube a git.

```
python deploy.py --dry-run
python deploy.py
```

Los datos y las imágenes proceden de [pokemondb.net](https://pokemondb.net/pokedex/). Pokémon es una marca de Nintendo, Creatures y GAME FREAK; este proyecto no es oficial.
