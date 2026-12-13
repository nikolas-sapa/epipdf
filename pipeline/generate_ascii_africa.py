"""Generate a braille ASCII-art Africa from web/data/africa.geojson.
Data-derived, reproducible — output pasted into the colophon."""
import json

def rings_of(geom):
    t = geom["type"]
    if t == "Polygon": return geom["coordinates"]
    if t == "MultiPolygon": return [r for poly in geom["coordinates"] for r in poly]
    return []

def point_in_ring(x, y, ring):
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside

def point_in_poly(x, y, rings):
    if not rings: return False
    if not point_in_ring(x, y, rings[0]): return False
    for hole in rings[1:]:
        if point_in_ring(x, y, hole): return False
    return True

g = json.load(open("web/data/africa.geojson"))
feats = g["features"] if g.get("type") == "FeatureCollection" else [{"geometry": g}]
polys = []
minx, miny, maxx, maxy = 999, 999, -999, -999
for f in feats:
    for ring in rings_of(f["geometry"]):
        pass
    geom = f["geometry"]
    rr = []
    if geom["type"] == "Polygon": rr = geom["coordinates"]
    elif geom["type"] == "MultiPolygon":
        for poly in geom["coordinates"]: polys.append(poly)
        continue
    polys.append(rr)
for poly in polys:
    for pt in poly[0]:
        minx, miny = min(minx, pt[0]), min(miny, pt[1])
        maxx, maxy = max(maxx, pt[0]), max(maxy, pt[1])

# braille: 2 dots wide, 4 dots tall per char
COLS, ROWS = 46, 22   # character grid
W, H = COLS * 2, ROWS * 4  # dot grid
pad = (maxx - minx) * 0.02
minx, maxx = minx - pad, maxx + pad
miny, maxy = miny - pad, maxy + pad

def hit(dx, dy):
    x = minx + (dx + 0.5) / W * (maxx - minx)
    y = maxy - (dy + 0.5) / H * (maxy - miny)  # flip vertically (lat up)
    for poly in polys:
        if point_in_poly(x, y, poly): return True
    return False

# braille dot bit order: (col,row) -> bit index: left col rows 0-2 = bits 0-2, row3=bit6; right col rows 0-2 = bits 3-5, row3=bit7
BITMAP = {(0,0):0,(0,1):1,(0,2):2,(0,3):6,(1,0):3,(1,1):4,(1,2):5,(1,3):7}
lines = []
for cy in range(ROWS):
    line = ""
    for cx in range(COLS):
        bits = 0
        for (dcx, dcy), bit in BITMAP.items():
            if hit(cx*2+dcx, cy*4+dcy): bits |= (1 << bit)
        line += chr(0x2800 + bits) if bits else " "
    lines.append(line.rstrip())
print("\n".join(lines))
