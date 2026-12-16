---
name: travel-recap
description: Use when making an animated travel-year recap video (Instagram story) from a CSV of trips, or checking such a CSV.
---

# Travel recap

Renders one Instagram story (1080×1920, under 60 s) that replays a year of travel on a map from one CSV file. Use it
when someone asks to make their travel recap or to check their recap CSV. Run every command from this folder,
`travel-recap/`. It needs macOS and Node.js 22 (22.12 or newer) or 24.

To make a recap: collect the trips (dates, places, how they moved), write `data/my-year.csv` in the format below, set
up the map key once, then render. The person checks the stops, modes and titles in the video before posting it.

## The CSV

One row per leg (one move from one stop to the next), in date order. The header row must match
`data/example.csv` exactly.

| column | meaning |
|---|---|
| `trip` | on-screen title: the trip's stops in route order, without home and pure connection airports, joined with ` · ` |
| `trip_dates` | on-screen dates, e.g. `10 – 20 Apr` |
| `date` | the leg's date, `YYYY-MM-DD` |
| `from`, `from_lon`, `from_lat` | start stop: name, longitude, latitude |
| `to`, `to_lon`, `to_lat` | end stop |
| `to_country` | the end stop's country as two capital letters (ISO 3166-1 alpha-2, `IT`) |
| `mode` | `plane`, `train`, `car`, `bus` or `boat` |
| `label_side` | `left` or `right` (empty means `right`): which side of the dot the `to` label tries first |

Rules:

- Home is the `from` of the first row, at its city centre even when the trip flies from there. Every trip starts
  and ends at home. A trip that runs past 31 December still ends with its leg home, even if that leg is dated in
  January. A trip that started last year belongs to last year's recap, so leave it out. The title year comes from the
  first row.
- A stop has one name and one coordinate for the whole year: its airport if the person flew there, otherwise the city
  centre. A leg starts where the previous leg of the same trip ended.
- All rows of one trip share the same `trip` and `trip_dates`. A typo in `trip` splits the trip in two, and the parser
  then says the second part does not start at home.
- No comma inside a cell: the parser splits on commas and has no quoting. Write `Washington DC`, not
  `Washington, D.C.`.
- Days count from a trip's first leg to its last, both days included.
- In Excel, save as "CSV UTF-8": plain CSV breaks `·` and `–` in titles.

A broken row stops the render before the first frame, with its row number and the reason, for example
`row 4: mode "trian" is not one of plane, train, car, bus, boat`.

## Example

The header and the first two rows of `data/example.csv`, a flight out and a train between two towns:

```csv
trip,trip_dates,date,from,from_lon,from_lat,to,to_lon,to_lat,to_country,mode,label_side
Milan · Como · Verona · Innsbruck,10 – 20 Apr,2026-04-10,Lisbon,-9.1393,38.7223,Milan,8.7281,45.6306,IT,plane,
Milan · Como · Verona · Innsbruck,10 – 20 Apr,2026-04-10,Milan,8.7281,45.6306,Como,9.0852,45.8081,IT,train,left
```

The whole file has two trips from Lisbon: eleven days in Italy and Austria, and a weekend in Porto by train. Milan is the
airport (MXP), because the trip flew there; the other stops are city centres.

## Coordinates

- Airports: `longitude_deg` and `latitude_deg` from OurAirports `airports.csv` (https://ourairports.com/data/).
- Towns: the city centre from any map. Longitude comes first in the CSV; a swapped pair puts the stop in the wrong
  place or fails the range check.

## Privacy

Use city centres and airports only, never a home, hotel or friend's address. The video shows every stop and the
dates of every trip, and a posted story or reel is public.

## Map key

The base map comes from the Protomaps API, free for non-commercial use. Once per person:

1. Sign up through https://protomaps.com/api and create an API key in your account.
2. Add `http://localhost:8765` to the key's allowed origins.
3. Copy `.env.example` to `.env` and paste the key after `REMOTION_PROTOMAPS_KEY=`.

Without the key the render stops with `set REMOTION_PROTOMAPS_KEY in .env`. A video with no land and no country
names means the key is wrong or does not allow `http://localhost:8765`.

## Commands

```sh
npm ci                   # once
npm test                 # parser, schedule, frame state, camera
npm run render:test      # out/example.mp4 from data/example.csv, about 15 s
npm run render           # out/my-year.mp4 from data/my-year.csv
```

Another CSV in `data/`:

```sh
npx remotion render src/index.ts Recap out/recap.mp4 --gl=angle --concurrency=1 --port=8765 --props='{"csv":"trips.csv"}'
```

## Gotchas

- The video is capped at 1785 frames (59.5 s): Instagram splits or cuts a story longer than 60 s. Legs and stays share
  that time, so a year with many short hops fails with "merge short hops in the CSV". Merge them, for example a day of
  bus rides around one town into one leg.
- Render only on port 8765 (the scripts pass `--port=8765`): the map key allows that origin only.
- Check a contact sheet before posting:
  `ffmpeg -i out/my-year.mp4 -vf "fps=1/2,scale=270:-1,tile=6x5" -frames:v 1 out/sheet.png` (ffmpeg from
  `brew install ffmpeg`; the one inside Remotion lacks these filters).
- Flights across the 180° meridian (Tokyo to Los Angeles) are not supported: the arc breaks and the camera frames the
  wrong side of the world.
- Tested on macOS only. Chrome on Windows draws the flags as letters (`ES`), and Linux needs an emoji font.
