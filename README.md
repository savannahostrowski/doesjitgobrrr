# 🏎️ does JIT go brrr?

An archive of CPython JIT vs. interpreter benchmarks.

View live at [doesjitgobrrr.com](https://doesjitgobrrr.com) or [isthejitfasteryet.com](https://isthejitfasteryet.com).


## Architecture

The dashboard is served by FastAPI Cloud, but the app is operationally static:

- FastAPI serves the built Solid/Vite frontend from `api/static`.
- Benchmark data is unpacked into `frontend/public/data` at build time.
- The frontend reads `/data/*.json` static assets directly. There is no runtime
  database query path.

The raw benchmark results live in [`pyperf_bench/results`](https://github.com/savannahostrowski/pyperf_bench/tree/main/results)
and the other sources listed in `api/sources.yaml`.

## Development

### Prerequisites
- Node.js 20+ (for frontend development)
- Python 3.13+ with uv (for data generation and FastAPI Cloud deploys)

### Local Frontend Development

From the repository root, unpack the snapshot and run the frontend:

```bash
tar -xzf snapshots/dashboard-data.tar.gz -C frontend/public
cd frontend
npm ci
npm run dev
```

The archive landing page is at `/` and can be previewed without generating
data. The benchmark dashboard at `/benchmarks` uses the local `/data` files.

## Build a snapshot

Run this from `api/` with checkouts of the benchmark repositories at the
GitHub revisions you want to archive. The example uses sibling checkouts.
You can seed the build with an existing dashboard cache to reuse past
calculations. Each `--local-source` reads one configured checkout. Other
sources keep their cached runs. Running without `--local-source` reads all
configured sources from GitHub.

```bash
snapshot_dir=$(mktemp -d)
if [ -f .static-data-cache.json ]; then
  cp .static-data-cache.json "$snapshot_dir/cache.json"
fi
uv run python generate_static_data.py \
  --local-source savannahostrowski/pyperf_bench=../../pyperf_bench \
  --local-source diegorusso/pyperf-bench=../../pyperf-bench \
  --archive --cache "$snapshot_dir/cache.json" --out "$snapshot_dir/data"
tar -czf "$snapshot_dir/dashboard-data.tar.gz" -C "$snapshot_dir" data
```

The archive uses the latest benchmark date as the endpoint for the 7- and
30-day summaries. Check the date in `data/manifest.json`, the machines in the
final date's run file, and that each configured source has the intended
coverage. Annotations come from `api/perf_events.yaml` at snapshot creation.

For the cutover, stop `nightly.yml` in `pyperf_bench` after the selected run
has committed its results. Let the dashboard's existing refresh and deploy
runs finish before switching to the snapshot-backed deployment. Pause the
`_pin_commit.yml` schedule once downstream users of `commit.txt` are ready.

## Deployment

Deployment is handled by `.github/workflows/fastapicloud-deploy.yml`:

1. Unpack the reviewed `snapshots/dashboard-data.tar.gz` into `frontend/public`.
2. Build the Solid/Vite frontend.
3. Copy `frontend/dist` to `api/static`.
4. Deploy the FastAPI app to FastAPI Cloud.

## License

MIT
