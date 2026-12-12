# places-gr.json: cached Grand Rapids places feed

A static JSON file at `/places-gr.json` with Grand Rapids metro dinner, drinks and parking places, taken live from
OpenStreetMap through the Overpass API. It lets the GR Happenings Android app (Plan my night) read one cached file
instead of calling flaky public Overpass mirrors. $0, no API keys, no new dependencies.

Place data (c) OpenStreetMap contributors, ODbL 1.0: https://www.openstreetmap.org/copyright

## Refresh (weekly)

    node scripts/refresh-places-gr.mjs          # writes places-gr.json at the repo root
    node scripts/test-places-gr.js              # validates it

The script tries overpass.private.coffee, then overpass.kumi.systems, then overpass-api.de (2 attempts each, 120 s timeout,
honest User-Agent `GRHappenings/1.0 (+https://grhappenings.com)`). It refuses to overwrite the file if a category
comes back thin (bad Overpass answer). Every value is copied from an OSM tag; nothing is invented.

## Shape

Top level: `schemaVersion` (1), `generatedAt` (UTC), `attribution`, `attributionUrl`, `source` (Overpass URL used),
`bbox` [south, west, north, east] = [42.85, -85.82, 43.08, -85.48], `counts` {total, dinner, drinks, parking}, `places`.

Each place: `id` ("node/123", "way/456", "relation/789"), `name`, `lat`, `lon` (6 decimals),
`kind` ("DINNER" | "DRINKS" | "PARKING"), `amenity`, `openingHours` (raw OSM string or null), `phone`, `website`,
`cuisine` (dinner only), `address` (built from addr:* tags, or null). Sorted by kind, name, id.

Kind mapping: DINNER = amenity restaurant, cafe, fast_food, food_court. DRINKS = amenity bar, pub, biergarten, nightclub
plus craft brewery, winery, distillery, cidery (amenity field then holds the craft value). PARKING = amenity=parking,
excluding access private, no, customers, employees, permit, residents, delivery; unnamed lots are kept only when
multi-storey/underground or an operator is tagged (name then reads "<operator> Parking lot/ramp", the same fallback the
Android parser uses). Dinner and drinks places without a name are skipped.
