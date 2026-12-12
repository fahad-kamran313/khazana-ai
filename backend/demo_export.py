import argparse
import json
import logging
from pathlib import Path
from typing import Any, Callable

import httpx

from analysis_service import (
    ANALYSIS_SELECT_COLUMNS,
    LOCALITY_SELECT_COLUMNS,
    format_analysis_row,
    format_locality_row,
)
from chat_tools import SITE_SELECT_COLUMNS

logger = logging.getLogger(__name__)

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
DEFAULT_OUTPUT_DIR = Path(__file__).resolve().parent.parent / "frontend" / "public" / "demo-data"


def _download_png(url: str) -> bytes | None:
    """Download PNG bytes from a public Storage URL; return None on error or invalid PNG."""
    try:
        response = httpx.get(url, timeout=30.0)
        response.raise_for_status()
        if not response.content.startswith(PNG_SIGNATURE):
            logger.warning("Downloaded overlay from %s is not a valid PNG", url)
            return None
        return response.content
    except Exception as exc:
        logger.warning("Failed to download overlay %s: %s", url, type(exc).__name__)
        return None


def _safe_file_token(value: str) -> str:
    return "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in value)


def export_offline_demo_bundle(
    supabase_client: Any,
    output_dir: Path,
    *,
    radius_km: int = 10,
    downloader: Callable[[str], bytes | None] = _download_png,
) -> dict[str, int]:
    """Export sites.json, analyses.json (keyed by site_id -> analysis_type), overlay PNGs
    and localities.json.

    Output matches frontend/src/api/offlineManifest.ts so the offline dashboard works
    without network access, using relative overlay paths only.
    """
    output_dir = Path(output_dir)
    overlays_dir = output_dir / "overlays"
    output_dir.mkdir(parents=True, exist_ok=True)
    overlays_dir.mkdir(parents=True, exist_ok=True)

    sites_res = (
        supabase_client.table("mineral_sites")
        .select(SITE_SELECT_COLUMNS)
        .order("id")
        .execute()
    )
    raw_sites = sites_res.data or []

    analyses_res = (
        supabase_client.table("analyses")
        .select(ANALYSIS_SELECT_COLUMNS)
        .eq("radius_km", radius_km)
        .order("created_at", desc=True)
        .execute()
    )
    raw_analyses = [row for row in (analyses_res.data or []) if row.get("site_id")]

    try:
        localities_res = (
            supabase_client.table("mineral_localities")
            .select(LOCALITY_SELECT_COLUMNS)
            .order("id")
            .execute()
        )
        raw_localities = localities_res.data or []
    except Exception as exc:  # noqa: BLE001 - table may not exist on older projects
        logger.warning("Could not read mineral_localities: %s", type(exc).__name__)
        raw_localities = []

    keyed_analyses: dict[str, dict[str, dict[str, Any]]] = {}
    png_count = 0

    for row in raw_analyses:
        site_id = row.get("site_id")
        analysis_type = row.get("analysis_type")
        if not site_id or not analysis_type:
            continue

        site_bucket = keyed_analyses.setdefault(site_id, {})
        # Keep the newest analysis per (site_id, analysis_type)
        if analysis_type in site_bucket:
            continue

        formatted = format_analysis_row(row, cached=True)
        overlay = formatted.get("overlay")
        if overlay and overlay.get("image_url"):
            png_bytes = downloader(overlay["image_url"])
            if png_bytes is not None:
                filename = f"{_safe_file_token(site_id)}_{_safe_file_token(analysis_type)}.png"
                (overlays_dir / filename).write_bytes(png_bytes)
                formatted["overlay"] = {
                    "image_url": f"overlays/{filename}",
                    "bounds": overlay["bounds"],
                    "legend": overlay["legend"],
                }
                png_count += 1
            else:
                formatted["overlay"] = None

        site_bucket[analysis_type] = formatted

    exported_sites: list[dict[str, Any]] = []
    for raw_site in raw_sites:
        site = dict(raw_site)
        site.pop("analyses", None)
        site["analyses_available"] = bool(keyed_analyses.get(site["id"]))
        exported_sites.append(site)

    (output_dir / "sites.json").write_text(
        json.dumps(exported_sites, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    (output_dir / "analyses.json").write_text(
        json.dumps(keyed_analyses, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    localities_by_site: dict[str, list[dict[str, Any]]] = {}
    for row in raw_localities:
        formatted_loc = format_locality_row(row)
        localities_by_site.setdefault(formatted_loc["site_id"], []).append(formatted_loc)
    (output_dir / "localities.json").write_text(
        json.dumps(localities_by_site, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    total_analyses = sum(len(by_type) for by_type in keyed_analyses.values())
    return {
        "sites": len(exported_sites),
        "analyses": total_analyses,
        "overlays": png_count,
        "localities": sum(len(v) for v in localities_by_site.values()),
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Export Khazana AI offline demo bundle (sites.json, analyses.json, overlay PNGs)."
    )
    parser.add_argument(
        "--out",
        default=str(DEFAULT_OUTPUT_DIR),
        help="Target output folder (default: frontend/public/demo-data, which Vite serves at /demo-data).",
    )
    parser.add_argument(
        "--radius",
        type=int,
        choices=[5, 10, 25],
        default=10,
        help="Analysis radius_km to export (default: 10).",
    )
    args = parser.parse_args()

    from database import supabase

    summary = export_offline_demo_bundle(
        supabase,
        Path(args.out),
        radius_km=args.radius,
    )
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logger.info(
        "Exported %s sites, %s analyses, %s localities and %s overlay PNGs to %s",
        summary["sites"], summary["analyses"], summary["localities"], summary["overlays"],
        Path(args.out).resolve(),
    )


if __name__ == "__main__":
    main()
