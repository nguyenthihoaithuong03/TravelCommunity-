# Place address backfill

From `backend`, run:

```powershell
node --import tsx src/scripts/backfillPlaceAddresses.ts
```

Default: no external requests. Reads OSM address tags, existing reverse cache, and optional local administrative polygons. Writes address/province metadata only, and synchronizes Trip.destinationPlace for matching IDs and coordinates. Prints before/after counts (coordinate-only addresses count as missing).

Progress and a single-worker lease are stored in `placeaddressjobs`. Re-run the command after interruption; a partly processed batch may be replayed safely. SIGINT finishes the current record and saves progress. After new source data becomes available, use `--restart` to rescan unresolved records; this does not delete data.

Optional local source: collection `placeboundaries` (override `PLACE_BOUNDARY_COLLECTION`). Each document must contain verified `geometry` (GeoJSON Polygon/MultiPolygon), `name`, numeric `adminLevel` (4 province, 6 district, 8 ward), `countryCode: "vn"`, nonempty source URL in `source`, and BSON Date `checkedAt`. The job creates a 2dsphere index and uses point-in-polygon, never nearest-province/name guessing. Conflicting polygons at the same level are not selected. No boundaries are downloaded or invented by this command.

Optional `--network` requires `PLACE_BATCH_REVERSE_ALLOWED=true` and an explicitly authorized/self-hosted `NOMINATIM_REVERSE_URL` compatible with Nominatim JSON. Public nominatim.openstreetmap.org is rejected for bulk requests. Calls are sequential, at least 15 seconds apart, cached in MongoDB; a provider failure stops the job and leaves the batch resumable. Do not run multiple workers/machines against one provider. No paid service is registered automatically.

Missing fields stay missing when no trustworthy source is available. Existing street addresses take precedence; reverse responses supply administrative fields only. Review source dates before supplying a local boundary dataset.
