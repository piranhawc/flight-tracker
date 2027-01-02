// Builds public/year-geo.json for year.html: land dots, coast and state lines,
// and airport positions/time zones. Rerun only if an airport is missing.
// Needs (in any scratch folder): world-atlas us-atlas topojson-client d3-geo
// tz-lookup csv-parse, plus airports.csv from ourairports.com/data.
//   NODE_PATH=<scratch>/node_modules node scripts/build-year-geo.js airports.csv
// Sources: Natural Earth and OurAirports, both public domain.
const fs = require("fs"), path = require("path");
const topo = require("topojson-client"), tz = require("tz-lookup");
const { parse } = require("csv-parse/sync");
(async () => {
  const d3 = require("d3-geo"); // ES module; needs Node 22.12+
  const r = (n, d = 2) => +n.toFixed(d);
  const w50 = require("world-atlas/land-50m.json"), w110 = require("world-atlas/land-110m.json");
  const us = require("us-atlas/states-10m.json");
  const near = (lon, lat) => lon > -172 && lon < -50 && lat > 5 && lat < 74;
  const land110 = topo.feature(w110, w110.objects.land), land50 = topo.feature(w50, w50.objects.land);
  const polys = f => f.features.flatMap(x => x.geometry.type === "Polygon" ? [x.geometry.coordinates] : x.geometry.coordinates);
  const fast = f => polys(f).map(c => ({ type: "Polygon", coordinates: c })).map(g => ({ g, b: d3.geoBounds(g) }));
  const hit = (set, lon, lat) => set.some(({ g, b }) =>
    lat >= b[0][1] && lat <= b[1][1] && (b[0][0] > b[1][0] || (lon >= b[0][0] && lon <= b[1][0])) && d3.geoContains(g, [lon, lat]));
  const A = fast(land110), B = fast(land50), dots = [];
  for (let lat = -58; lat < 82; ) {
    const fine = lat > 5 && lat < 74, step = fine ? 0.9 : 1.9, dl = step / Math.cos(lat * Math.PI / 180);
    for (let lon = -180; lon < 180; lon += dl) {
      const n = near(lon, lat);
      if (fine && !n && Math.round(lat / 0.9) % 2) continue;
      if (fine && !n) { lon += dl; }
      if (hit(n ? B : A, lon, lat)) dots.push(r(lon, 1), r(lat, 1));
    }
    lat += step;
  }
  const thin = (line, tol) => {          // Douglas-Peucker in degrees
    if (line.length < 3) return line;
    let m = 0, k = 0; const [a, b] = [line[0], line[line.length - 1]];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    for (let i = 1; i < line.length - 1; i++) {
      const p = line[i], d = L ? Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / L : Math.hypot(p[0] - a[0], p[1] - a[1]);
      if (d > m) { m = d; k = i; }
    }
    return m > tol ? thin(line.slice(0, k + 1), tol).slice(0, -1).concat(thin(line.slice(k), tol)) : [a, b];
  };
  const pack = l => l.flatMap(p => [r(p[0]), r(p[1])]);
  const ring = l => { const h = l.length >> 1; return thin(l.slice(0, h + 1), 0.08).slice(0, -1).concat(thin(l.slice(h), 0.08)); };
  const coast = polys(land50).map(p => p[0]).filter(l => l.length > 14 && l.some(p => near(p[0], p[1]))).map(ring).map(pack);
  const states = topo.mesh(us, us.objects.states, (a, b) => a !== b).coordinates.map(l => thin(l, 0.05)).map(pack);
  // West Palm Beach no longer carries PBI in OurAirports; the logbook still does.
  const airports = { PBI: [26.683, -80.096, "America/New_York", "West Palm Beach", "US"] };
  for (const a of parse(fs.readFileSync(process.argv[2]), { columns: true })) {
    if (!/^[A-Z]{3}$/.test(a.iata_code) || a.scheduled_service !== "yes") continue;
    const usish = ["US", "CA", "MX", "PR", "VI"].includes(a.iso_country), lat = +a.latitude_deg, lon = +a.longitude_deg;
    if (!(a.type === "large_airport" || (a.type === "medium_airport" && (usish || near(lon, lat))))) continue;
    airports[a.iata_code] = [r(lat, 3), r(lon, 3), tz(lat, lon), a.municipality, a.iso_country];
  }
  const out = path.join(__dirname, "../public/year-geo.json");
  fs.writeFileSync(out, JSON.stringify({ dots, coast, states, airports }));
  console.log("dots", dots.length / 2, "coast", coast.length, "states", states.length, "airports", Object.keys(airports).length, "KB", fs.statSync(out).size >> 10);
})();
