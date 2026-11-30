import json
from datetime import date, datetime
from pathlib import Path
from typing import Any, cast

import pytest

from generate_static_data import (
    StaticDataLoader,
    compute_benchmark_statistics,
    load_perf_events,
    parse_pyperf_geomean,
    write_static_data,
)


class FakeResponse:
    def __init__(self, data: dict[str, Any]):
        self._data = data

    def raise_for_status(self):
        pass

    def json(self):
        return self._data


class FakeTreeClient:
    def __init__(self, entries: list[dict[str, str]]):
        self._entries = entries

    async def get(self, url: str, headers: dict[str, str]):
        if url.endswith("/git/trees/main"):
            return FakeResponse(
                {"tree": [{"path": "results", "type": "tree", "sha": "results"}]}
            )
        if url.endswith("/git/trees/results"):
            return FakeResponse({"tree": self._entries, "truncated": False})
        raise AssertionError(f"Unexpected URL: {url}")


async def test_fetch_pairs_keeps_multiple_commits_from_same_day(monkeypatch):
    directories = [
        "bm-20260710-3.16.0a0-1b41c7b-TAILCALL",
        "bm-20260710-3.16.0a0-1b41c7b-JIT,TAILCALL",
        "bm-20260710-3.16.0a0-c22e9c9-TAILCALL",
        "bm-20260710-3.16.0a0-c22e9c9-JIT,TAILCALL",
    ]
    loader = StaticDataLoader(Path("sources.yaml"), [])
    loader._source_repo = "owner/repo"
    loader._url = "https://api.github.com/repos/owner/repo"
    loader._client = cast(
        Any,
        FakeTreeClient(
            [{"path": directory, "type": "tree"} for directory in directories]
        ),
    )

    async def python_fork(_directory: str):
        return "python"

    monkeypatch.setattr(loader, "_get_fork_from_directory", python_fork)

    assert await loader._fetch_all_benchmark_pairs() == [
        (directories[0], directories[1]),
        (directories[2], directories[3]),
    ]


async def test_local_source_ingests_raw_files_and_preserves_other_cached_sources(
    tmp_path, monkeypatch
):
    sources = tmp_path / "sources.yaml"
    sources.write_text("sources:\n  - repo: owner/local\n  - repo: owner/other\n")
    results = tmp_path / "results"
    interpreter_dir = "bm-20260710-3.16.0a0-1b41c7b"
    jit_dir = f"{interpreter_dir}-JIT"
    for directory in (interpreter_dir, jit_dir, f"{interpreter_dir}-PYTHON_UOPS"):
        run_dir = results / directory
        run_dir.mkdir(parents=True)
        (
            run_dir / "bm-20260710-blueberry-aarch64-python-1b41c7b-3.16.0a0.json"
        ).write_text('{"benchmarks": []}')

    cached_run = {
        "_source": "owner/other",
        "date": "2026-07-09T00:00:00",
        "directory_name": "cached-directory",
        "machine": "sulaco",
    }
    loader = StaticDataLoader(
        sources, [cached_run], local_results={"owner/local": results}
    )

    async def compare(*_):
        return {}

    monkeypatch.setattr(loader, "_compute_geometric_mean_per_machine", compare)
    monkeypatch.setattr(loader, "_compute_hpt_comparison", compare)
    runs = await loader.run()

    assert sorted(run["directory_name"] for run in runs) == [
        interpreter_dir,
        jit_dir,
        "cached-directory",
    ]
    assert cached_run in runs
    assert {run["machine"] for run in runs} == {"blueberry", "sulaco"}


def test_refresh_since_invalidates_cached_directories(tmp_path):
    loader = StaticDataLoader(
        tmp_path / "sources.yaml",
        [
            {
                "_source": "owner/repo",
                "directory_name": "bm-20260708-3.16.0a0-abc1234-JIT",
                "is_jit": True,
                "speedup": 1.05,
            },
            {
                "_source": "owner/repo",
                "directory_name": "bm-20260709-3.16.0a0-def5678-JIT",
                "is_jit": True,
                "speedup": 1.06,
            },
        ],
        refresh_since=date(2026, 7, 9),
    )
    loader._source_repo = "owner/repo"

    assert loader._processed_dirs() == {"bm-20260708-3.16.0a0-abc1234-JIT"}


def test_compute_benchmark_statistics_flattens_values():
    result = compute_benchmark_statistics(
        {
            "runs": [
                {"values": [1.0, 2.0]},
                {"values": [3.0]},
            ]
        }
    )

    assert result["mean"] == 2.0
    assert result["median"] == 2.0
    assert result["min_value"] == 1.0
    assert result["max_value"] == 3.0


def test_parse_pyperf_geomean_uses_last_overall_value():
    output = """
Geometric mean: 1.01x faster
Geometric mean: 1.05x slower
"""

    assert parse_pyperf_geomean(output) == 1 / 1.05


def test_load_perf_events_sorts_and_drops_invalid_dates(tmp_path):
    events_path = tmp_path / "perf_events.yaml"
    events_path.write_text(
        """
events:
  - date: 2026-01-01
    title: Older
    link: https://example.com/old
  - date: "2026-13-01"
    title: Bad month
  - date: 2026-05-08
    title: Newest
"""
    )

    events = load_perf_events(events_path)

    assert [event["title"] for event in events] == ["Newest", "Older"]
    assert events[0]["link"] is None


@pytest.mark.parametrize("archive", [False, True])
def test_write_static_data_outputs_frontend_contract(tmp_path, archive):
    sources_path = tmp_path / "sources.yaml"
    sources_path.write_text(
        """
sources:
  - repo: owner/repo
    owner: Savannah
    owner_email: savannah@example.com
    machines:
      blueberry:
        description: Test box
        os: Linux
        arch: x86_64
        color: "#123456"
"""
    )
    events_path = tmp_path / "perf_events.yaml"
    events_path.write_text("events: []\n")
    out_dir = tmp_path / "data"
    run_date = datetime(2026, 1, 1) if archive else datetime.now()

    runs = [
        {
            "_source": "owner/repo",
            "date": run_date.isoformat(),
            "commit": "abc123",
            "python_version": "3.15.0",
            "is_jit": False,
            "machine": "blueberry",
            "directory_name": "bm-interpreter",
            "has_tailcall": False,
            "created_at": "2026-01-01T00:00:00",
            "benchmarks": {
                "pidigits": {
                    "mean": 1.0,
                    "median": 1.0,
                    "stddev": 0.0,
                    "min_value": 1.0,
                    "max_value": 1.0,
                }
            },
        },
        {
            "_source": "owner/repo",
            "date": run_date.isoformat(),
            "commit": "abc123",
            "python_version": "3.15.0",
            "is_jit": True,
            "machine": "blueberry",
            "directory_name": "bm-jit",
            "has_tailcall": False,
            "created_at": "2026-01-01T00:00:00",
            "benchmarks": {},
            "speedup": 1.07,
            "hpt": {
                "reliability": 99.0,
                "percentile_90": 1.01,
                "percentile_95": 1.02,
                "percentile_99": 1.03,
            },
        },
    ]

    write_static_data(
        runs,
        sources_path,
        events_path,
        out_dir,
        "2026-01-01T00:00:00Z",
        archive=archive,
    )

    manifest = json.loads((out_dir / "manifest.json").read_text())
    machines = json.loads((out_dir / "machines.json").read_text())
    short_summary = json.loads((out_dir / "summary-7.json").read_text())
    summary = json.loads((out_dir / "summary-30.json").read_text())
    all_summary = json.loads((out_dir / "summary-all.json").read_text())
    date_file = out_dir / "runs" / f"{runs[0]['date'].split('T')[0]}.json"
    detail = json.loads(date_file.read_text())

    assert manifest["dates"] == [runs[0]["date"].split("T")[0]]
    assert machines["machines"]["blueberry"]["repo"] == "owner/repo"
    assert short_summary["machines"]["blueberry"][1]["speedup"] == 1.07
    assert summary["machines"]["blueberry"][1]["speedup"] == 1.07
    assert all_summary["days"] == "all"
    assert all_summary["machines"]["blueberry"][1]["speedup"] == 1.07
    assert "_source" not in detail["machines"]["blueberry"][0]
