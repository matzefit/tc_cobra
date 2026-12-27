# COBRA drive viewer

A web page that shows the 3D point cloud and the heat of one drive through The Greens and Barsha Heights, Dubai, on 12 November 2026.
Everything is computed from six colour cameras and six thermal cameras on a car, placed with a phone's GPS. **This is a draft.**

Open it: https://matzefit.github.io/tc_cobra/
On your own computer: `python -m http.server 8000` in this folder, then http://localhost:8000/. It needs a server; opening the file directly does not work.

## What it shows

- 31 million points in photo colours, or coloured by height above the road, surface temperature or material
- mean radiant temperature for a standing person, 1.1 m above the ground, one value per square metre along the route
- the driven route (white), and in orange where the car drove but no points stand yet
- "Drive along": a ride over the route
- a click on a point: its temperature and material, height above the road, position, when the car passed and how fast

## How the values were made

- **Surface temperature:** from the thermal cameras, read as for a surface that reflects no heat. Not compared with measurements on the ground yet.
- **Material:** read from the pictures by SAM 3, without a check by hand.
- **Mean radiant temperature:** computed from the surface temperatures around each place and a clear sky at the time the car passed. It is not a measurement.

## What is missing or not right yet

- 183 of the drive's 214 pieces are in it. The others failed the check or stand alone, too short to build.
- What the car's own pictures contradict is taken out, and so are buildings that stand away from every building of OpenStreetMap. Some false shapes remain at the large junctions.
- Every piece stands where the GPS puts it, up to a few metres off.
- The road is drawn flat over each stretch: real slopes are missing.
- Positions have not been checked.
- **Shade from tall or distant buildings** in the mean radiant temperature comes from OpenStreetMap footprints, with heights read from the car's own pictures
  (else from the map's floors). A long building wall the map lacks gets a block of its own. Buildings that no picture shows and the map gives no floors
  for are left out, so some shaded places still show too warm. These blocks are not in the point cloud.
- The same road read on two passes a few minutes apart can differ by several degrees; the largest median difference between two passes is 7 °C.

## Files

- `index.html`, `app.js`, `style.css`: the page, no build step. three.js 0.169 comes from jsDelivr.
- `data/index.json`: tiles, route, street map, value ranges and materials.
- `data/coarse.bin.gz`: every tile at 0.55 m, loaded first. `data/mid/` (0.28 m) and `data/full/` (every point) load near the camera.
  A block holds 12 bytes per point; `decode()` in `app.js` reads it.
- `data/mrt.bin.gz`: the mean radiant temperatures, loaded when chosen.

The page holds up to 14 million points of the finer levels, 3 million on a phone; `?budget=8e6` in the address changes that.

## Licences

The point cloud was made with [LoopMap](https://github.com/facebookresearch/loopmap), whose licence allows noncommercial research use only; that holds for its results too.
Streets, buildings and water: © OpenStreetMap contributors, ODbL.
