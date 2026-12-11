"""Extract named, geolocated travel POIs from a Geofabrik Vietnam OSM PBF.

Usage (from backend folder):
  py -m pip install osmium
  py extract_osm_places.py data/vietnam.osm.pbf data/osm-places.ndjson

Streams output to newline-delimited JSON without keeping extracted POIs in RAM.
Does NOT connect to MongoDB or call any paid services.
"""

import json
import math
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

try:
    import osmium
except ImportError:
    sys.exit("Thieu thu vien osmium. Chay: py -m pip install osmium")

KINDS = {
    ("tourism", "hotel"): "lodging",
    ("tourism", "hostel"): "lodging",
    ("tourism", "motel"): "lodging",
    ("tourism", "guest_house"): "lodging",
    ("tourism", "apartment"): "lodging",
    ("tourism", "attraction"): "sightseeing",
    ("tourism", "museum"): "sightseeing",
    ("tourism", "viewpoint"): "sightseeing",
    ("tourism", "zoo"): "sightseeing",
    ("tourism", "theme_park"): "sightseeing",
    ("amenity", "restaurant"): "food",
    ("amenity", "cafe"): "food",
    ("amenity", "fast_food"): "food",
    ("natural", "beach"): "sightseeing",
    ("natural", "cave_entrance"): "sightseeing",
    ("historic", "archaeological_site"): "sightseeing",
    ("historic", "castle"): "sightseeing",
    ("tourism", "gallery"): "sightseeing",
    ("natural", "peak"): "sightseeing",
    ("historic", "monument"): "sightseeing",
    ("historic", "memorial"): "sightseeing",
    ("leisure", "park"): "sightseeing",
}


class Extractor(osmium.SimpleHandler):
    def __init__(self, file):
        super().__init__()
        self.file = file
        self.counts = Counter()
        self.checked_at = datetime.now(timezone.utc).isoformat()

    def emit(self, obj, obj_type, lat, lon):
        if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
            return
        tags = obj.tags
        name = (tags.get("name:vi") or tags.get("name") or "").strip()
        if not name or len(name) > 150:
            return
        kind = next((v for (key, val), v in KINDS.items() if tags.get(key) == val), None)
        if not kind:
            return
        addr = tags.get("addr:full") or ", ".join(filter(None, (
            tags.get("addr:housenumber"), tags.get("addr:street"),
            tags.get("addr:suburb"), tags.get("addr:city"), tags.get("addr:province"),
        )))
        entry = {
            "id": f"osm-{obj_type}-{obj.id}",
            "name": name,
            "address": (addr or f"{lat:.6f}, {lon:.6f}")[:500],
            "latitude": round(lat, 7),
            "longitude": round(lon, 7),
            "kind": kind,
            "osmTags": {key: tags.get(key) for key in ("tourism", "historic", "natural", "leisure", "wikidata", "wikipedia") if tags.get(key)},
            "province": tags.get("addr:province") or tags.get("addr:state") or "",

            "source": "OpenStreetMap",
            "sourceUrl": f"https://www.openstreetmap.org/{obj_type}/{obj.id}",
            "checkedAt": self.checked_at,
        }
        self.file.write(json.dumps(entry, ensure_ascii=False) + "\n")
        self.counts[kind] += 1

    def node(self, n):
        if n.location.valid():
            self.emit(n, "node", n.location.lat, n.location.lon)

    def way(self, w):
        if not (w.tags.get("name:vi") or w.tags.get("name")) or not any(w.tags.get(key) == value for key, value in KINDS):
            return
        # OSM ways store references to nodes. With locations=True, node positions
        # are available; the mean of vertices is a useful approximate map point.
        points = [(n.location.lat, n.location.lon) for n in w.nodes if n.location.valid()]
        if points:
            self.emit(w, "way", sum(p[0] for p in points) / len(points),
                      sum(p[1] for p in points) / len(points))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("Cach dung: py extract_osm_places.py data/vietnam.osm.pbf data/osm-places.ndjson")
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    if not src.is_file():
        sys.exit(f"Khong tim thay file: {src}")
    dst.parent.mkdir(parents=True, exist_ok=True)
    with dst.open("w", encoding="utf-8") as out:
        processor = Extractor(out)
        processor.apply_file(str(src), locations=True)
        print("XUAT THANH CONG:", dict(processor.counts), "tong:", sum(processor.counts.values()))
        print("FILE:", dst.resolve())
