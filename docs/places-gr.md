# places-gr.json: cached places feed (Grand Rapids metro + 10 out-of-town cities)

A static JSON file at `/places-gr.json` with dinner, drinks and parking places, taken live from OpenStreetMap through
the Overpass API: the Grand Rapids metro box plus local coverage rings around the 10 out-of-town venue cities. It lets the
GR Happenings Android and iOS apps (Plan my night) read one cached file instead of calling flaky public Overpass mirrors.
$0, no API keys, no new dependencies. **Apps only: the grhappenings.com website pages never load this file or show any places UI.**

Place data (c) OpenStreetMap contributors, ODbL 1.0: https://www.openstreetmap.org/copyright

## Refresh (weekly)

    node scripts/refresh-places-gr.mjs          # writes places-gr.json at the repo root (curated overlay merged in)
    node scripts/refresh-places-gr.mjs --merge-only   # no network: re-merge the overlay into the existing places-gr.json
    node scripts/refresh-places-gr.mjs --rings-only   # keep the places already in the file verbatim, fetch only the out-of-town rings
    node scripts/test-places-gr.js              # validates it

The script tries overpass.private.coffee, overpass.kumi.systems, overpass-api.de, then overpass.openstreetmap.fr (2 attempts each,
120 s timeout, honest User-Agent `GRHappenings/1.0 (+https://grhappenings.com)`; the mirror that last answered is tried first,
a mirror's HTML error page counts as a failure, and requests are paced 3 s apart). It does one query for the Grand Rapids box and one
per out-of-town city. It refuses to overwrite the file if a Grand Rapids category or any city's dinner/parking comes back thin
(bad Overpass answer). Every value is copied from an OSM tag; nothing is invented. Places are de-duplicated by OSM id.

## Coverage (out-of-town rings)

`COVERAGE` in the script (copied into the feed as top-level `coverage`, right after `bbox`) lists 10 cities, each with 1-4 circular rings
`{ name, lat, lon, radiusM }` (2.5-5 km; centers taken from the OSM venue ways / town centers) that cover the venue and the nearest town:
Wayland / Gun Lake Casino Resort (+ Gun Lake east shore), Holland, Mt. Pleasant / Soaring Eagle, New Buffalo / Four Winds, Lowell, Saugatuck / Douglas,
Battle Creek / FireKeepers (+ Marshall, + Springfield), Allendale / GVSU, Fennville / Crane Orchards, Zeeland. A place belongs to a city when it lies
inside any of its rings; a place inside two rings is stored once. Ring places use the same fields and kind mapping as Grand Rapids.
One difference: small-town OSM lots are almost always bare `amenity=parking` with no name or operator, which the Grand Rapids rule skips,
so for rings the nearest 30 unnamed lots per city are kept (named "Public parking" or "Parking lot", never street-side/private ones).
Some towns have few or no bars in OSM (Wayland, Lowell, Fennville: 0 drinks places today); that is OSM coverage, not a bug, and nothing is invented.
Top-level `bbox` is the envelope of the Grand Rapids query box, every coverage ring and every place (rounded outward to 3 decimals), so it spans the whole West/Central MI coverage and every place lies inside it. The script's `BBOX` constant stays the Grand Rapids Overpass query box only. `coverage` is an optional key: clients that ignore unknown keys are unaffected.

## Duplicate cleanup

OSM sometimes lists one business twice (a node plus the way/node for the same shop). Every run drops same-name twins of the same kind (dinner/drinks only; parking lots legitimately share names) within 30 m. The record a curated overlay points at wins, else the one with more filled fields, else the lower id; null fields on the kept record are filled from the dropped twin (same OSM tags, nothing invented). If both twins are in an overlay, both are kept and a warning is printed. 2026-12-12: 5 pairs removed (El Rancho, KCM, That Early Bird, Jimmy John's Holland, Taco Bell Wyoming), none of them curated. Deterministic and idempotent (`--merge-only` twice gives the same bytes).

## Shape

Top level: `schemaVersion` (1), `generatedAt` (UTC), `attribution`, `attributionUrl`, `source` (Overpass URL used),
`bbox` [south, west, north, east] = [41.754, -86.781, 43.64, -84.669] (whole West/Central MI coverage; Grand Rapids query box is [42.85, -85.82, 43.08, -85.48]), `coverage` (out-of-town rings, above), `counts` {total, dinner, drinks, parking}, `places`.

Each place: `id` ("node/123", "way/456", "relation/789"), `name`, `lat`, `lon` (6 decimals),
`kind` ("DINNER" | "DRINKS" | "PARKING"), `amenity`, `openingHours` (raw OSM string or null), `phone`, `website`,
`cuisine` (dinner only), `address` (built from addr:* tags, or null). Sorted by kind, name, id.

Kind mapping: DINNER = amenity restaurant, cafe, fast_food, food_court. DRINKS = amenity bar, pub, biergarten, nightclub
plus craft brewery, winery, distillery, cidery (amenity field then holds the craft value). PARKING = amenity=parking,
excluding access private, no, customers, employees, permit, residents, delivery; unnamed lots are kept only when
multi-storey/underground or an operator is tagged (name then reads "<operator> Parking lot/ramp", the same fallback the
Android parser uses). Dinner and drinks places without a name are skipped.

## Curated overlay (summary, knownFor)

`data/places-gr-curated-overlay.json` holds hand-verified details for some dinner and drinks places (54 Grand Rapids entries: 40 DINNER, 14 DRINKS; the out-of-town overlay below adds 31 more):
`{ "schemaVersion": 1, "generatedAt", "sourceFeed", "entries": [ { id, name, summary, knownFor, curatedSource, curatedAt } ] }`.
Entries are matched to `places-gr.json` by exact OSM `id`; `name` is a human check only.

Four **optional** fields are added to a matched place, after `address`, in this order (a place has all four or none):
`summary` (one sentence), `knownFor` (array of `{ item, note }`), `curatedSource` (URL the facts came from), `curatedAt` (YYYY-MM-DD).
Places without an overlay entry keep exactly the 11 original fields. `schemaVersion` stays 1: clients that ignore unknown keys
(Android `ignoreUnknownKeys = true`, iOS) are unaffected.

How refreshes keep them: every run of `refresh-places-gr.mjs` (live Overpass or `--merge-only`) reads the overlay and calls
`mergeCurated()`, so curated fields are re-applied on top of fresh OSM data and always win. The overlay file is read-only to the
script. The script logs `Curated overlays: N/85 (… on OSM places, … added)` and prints a `WARN` for any overlay id missing from the OSM set (for
example an element renamed or deleted in OSM): that entry is skipped and listed, never invented. To change curated text, edit the overlay
file and re-run `--merge-only`. The tests check the overlay SHA, the 54/40/14 split, and that the feed matches it exactly.

## Out-of-town curated overlay (85 curated places in total)

`data/out-of-town-curated-places.json` (committed verbatim from Pepper, SHA1 1d43ddc99bd7bb0610a3204fbd6dbfbe4fcaf73e) holds 31 verified spots across the 10
cities, same fields as the Grand Rapids overlay plus `city`, `nearVenue` and optional `mergeNote` (ignored, never copied to the feed). Together with the
54 Grand Rapids entries that makes **85** places with `summary` + `knownFor` + `curatedSource` + `curatedAt`. How the merge works (`mergeAllCurated()`, applied on every run,
live or `--merge-only`, deterministic and idempotent):

- 20 entries have an OSM id: curated fields are merged onto that OSM place (OSM name/address/hours stay as OSM has them; spelling differences only warn).
- 11 entries have a `curated/<city>/<slug>` id. Two of them are really existing OSM places (Main Street Pub, Allendale; Territorial Brewing Company, Springfield) and are
  attached to the OSM record through `CURATED_ALIASES` in the script instead of being added twice. The other 9 are added as new places with the standard 11 place fields
  (`openingHours`, `phone`, `cuisine` null) plus the four curated fields; `kind` must be DINNER or DRINKS and `amenity` must be valid for it, so apps parse them like any other place.
- Every earlier `curated/...` place is dropped before merging, so removing an entry from the overlay removes the place on the next run.
- The two overlays must not share an id (the script throws).

## Out-of-town counts (2026-12-12 refresh)

1796 places = 923 Grand Rapids box + 873 out-of-town (ring places plus 9 curated additions). Per city (a place inside two rings counts for both):
wayland-gun-lake 49, holland 219, mt-pleasant-soaring-eagle 165, new-buffalo-four-winds 50, lowell 40, saugatuck 83, battle-creek-firekeepers 118,
allendale-gvsu 64, fennville-crane-orchards 33, zeeland 52. Tests pin these numbers, the 923 Grand Rapids places, and all 85 curated entries.

## app-config.json

`/app-config.json` is not part of this repo: no file, script, Worker route, `_headers` or `_redirects` rule has ever mentioned it (checked
the tree and git history). On the live site it returns the HTML single-page fallback (HTTP 200, text/html), so it is unused, not a broken JSON feed.
