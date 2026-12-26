# COBRA drive viewer

A web page that shows the 3D point cloud of one drive through The Greens and Barsha Heights, Dubai, on 12 November 2026.
The cloud is computed from the pictures of six cameras on a car and placed with a phone's GPS. **This is a draft.**

Open it: https://matzefit.github.io/tc_cobra/
On your own computer: `python -m http.server 8000` in this folder, then http://localhost:8000/. It needs a server; opening the file directly does not work.

## What it shows

- 69 million points in photo colours, or coloured by height above the road
- the driven route (white), and in orange where the car drove but no points stand yet
- "Drive along": a ride over the route
- a click on a point: height above the road, position, when the car passed and how fast

## What is missing or not right yet

- 195 of the drive's 214 pieces are in it. The others failed the check twice and are left out.
- Surfaces that the car's own pictures contradict are taken out. Some false shapes remain at the large junctions.
- Every piece stands where the GPS puts it, up to a few metres off. On the southern road some pieces lie side by side, shifted against each other.
- Moving cars, people and some leftover sky are still in the cloud.
- The road is drawn flat: real slopes are missing.
- Colours are evened out by eye between the cameras.
- Building heights and positions have not been checked.
- Surface temperature, material and mean radiant temperature are not in it yet.

## Files

- `index.html`, `app.js`, `style.css`: the page, no build step. three.js 0.169 comes from jsDelivr.
- `data/index.json`: tiles, route, street map.
- `data/coarse.bin.gz`: every tile at 0.45 m, loaded first (30 MB). `data/mid/` (0.2 m) and `data/full/` (every point) load near the camera.
  A block holds 10 bytes per point; `decode()` in `app.js` reads it.

The page holds up to 14 million points of the finer levels, 3 million on a phone; `?budget=8e6` in the address changes that.

## Licences

The point cloud was made with [LoopMap](https://github.com/facebookresearch/loopmap), whose licence allows noncommercial research use only; that holds for its results too.
Streets, buildings and water: © OpenStreetMap contributors, ODbL.
