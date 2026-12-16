# travel-recap

![A 2026 travel recap](assets/recap-2026.gif)

A year of travel as one Instagram story (1080×1920, under 60 s). Planes, trains, cars, buses and boats move across
the map while counters of countries, kilometres and days run and a row of flags fills up. The camera holds at
each stop for the days spent there. One CSV drives it; Remotion draws each frame with MapLibre on Protomaps tiles.

The CSV format, an example, the map key setup and the commands are in [SKILL.md](SKILL.md). Point your agent at it or
follow it by hand.

```sh
npm ci
cp .env.example .env    # then paste your Protomaps key, see SKILL.md
npm run render:test     # out/example.mp4
npm run render          # out/my-year.mp4 from data/my-year.csv
```

Needs macOS and Node.js 22 (22.12 or newer) or 24. Remotion has its own license: https://www.remotion.dev/license.
