import argparse
import logging
from typing import Any, Callable

from analysis_service import run_site_analysis
from earth_engine import ANALYSIS_COMPUTERS

logger = logging.getLogger("khazana.pre_run")

DEFAULT_ANALYSIS_TYPES = [
    "terrain",
    "iron_oxide",
    "clay_alteration",
    "ndvi",
    "regional_anomaly",
]


def pre_run_analyses(
    supabase_client: Any,
    *,
    analysis_types: list[str] | None = None,
    radius_km: int = 10,
    site_ids: list[str] | None = None,
    include_localities: bool = False,
    dry_run: bool = False,
    overlay_bucket: str | None = None,
    compute_map: dict[str, Callable[..., dict]] | None = None,
) -> dict[str, int]:
    """Pre-run and cache Earth Engine analyses for all coordinate-bearing sites (and optional localities)."""
    types_to_run = analysis_types or list(DEFAULT_ANALYSIS_TYPES)
    computers = compute_map or ANALYSIS_COMPUTERS

    summary = {"computed": 0, "cached": 0, "skipped": 0, "failed": 0}

    sites_query = (
        supabase_client.table("mineral_sites")
        .select("id,name,lat,lon")
        .order("id")
    )
    sites = sites_query.execute().data or []
    if site_ids:
        allowed = set(site_ids)
        sites = [s for s in sites if s.get("id") in allowed]

    targets: list[dict[str, Any]] = []
    for site in sites:
        if site.get("lat") is None or site.get("lon") is None:
            logger.info(f"[SKIP] {site['id']} ({site.get('name', '')}) — missing coordinates")
            summary["skipped"] += len(types_to_run)
            continue
        targets.append(
            {
                "site_id": site["id"],
                "locality_id": None,
                "label": f"{site['id']} ({site.get('name', '')})",
            }
        )

    if include_localities:
        try:
            localities = (
                supabase_client.table("mineral_localities")
                .select("id,site_id,name,lat,lon")
                .order("id")
                .execute()
                .data
                or []
            )
            if site_ids:
                allowed = set(site_ids)
                localities = [loc for loc in localities if loc.get("site_id") in allowed]
            for loc in localities:
                if loc.get("lat") is None or loc.get("lon") is None:
                    logger.info(f"[SKIP] {loc['site_id']}/{loc['id']} ({loc.get('name', '')}) — missing coordinates"
                    )
                    summary["skipped"] += len(types_to_run)
                    continue
                targets.append(
                    {
                        "site_id": loc["site_id"],
                        "locality_id": loc["id"],
                        "label": f"{loc['site_id']}/{loc['id']} ({loc.get('name', '')})",
                    }
                )
        except Exception as exc:
            logger.warning("Could not read mineral_localities: %s", type(exc).__name__)

    for target in targets:
        for atype in types_to_run:
            if dry_run:
                logger.info(f"[DRY-RUN] {target['label']} -> {atype} ({radius_km} km)")
                summary["skipped"] += 1
                continue

            status_code, body = run_site_analysis(
                supabase_client,
                site_id=target["site_id"],
                locality_id=target["locality_id"],
                analysis_type=atype,
                radius_km=radius_km,
                compute_fn=computers.get(atype),
                overlay_bucket=overlay_bucket,
            )
            if status_code == 200:
                if body.get("cached"):
                    summary["cached"] += 1
                    tag = "CACHED"
                else:
                    summary["computed"] += 1
                    tag = "COMPUTED"
                overlay_state = "overlay=yes" if body.get("overlay") else "overlay=null"
                logger.info(f"[{tag}] {target['label']} -> {atype} ({radius_km} km, {overlay_state})")
            else:
                summary["failed"] += 1
                logger.error(
                    f"[FAIL {status_code}] {target['label']} -> {atype}: "
                    f"{body.get('code')} - {body.get('error')}"
                )

    return summary


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Pre-run and cache Khazana AI Earth Engine analyses for all coordinate-bearing sites."
    )
    parser.add_argument(
        "--radius",
        type=int,
        choices=[5, 10, 25],
        default=10,
        help="Analysis radius in km (default: 10).",
    )
    parser.add_argument(
        "--types",
        default=",".join(DEFAULT_ANALYSIS_TYPES),
        help="Comma-separated analysis types (default: all 5).",
    )
    parser.add_argument(
        "--site",
        action="append",
        dest="sites",
        help="Limit run to specific site_id(s). Can be passed multiple times.",
    )
    parser.add_argument(
        "--include-localities",
        action="store_true",
        help="Also pre-run coordinate-bearing rows from mineral_localities.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview targets without calling Earth Engine or writing to Supabase.",
    )
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    from config import get_setting
    from database import supabase

    analysis_types = [t.strip() for t in args.types.split(",") if t.strip()]
    overlay_bucket = get_setting("SUPABASE_OVERLAY_BUCKET")

    summary = pre_run_analyses(
        supabase,
        analysis_types=analysis_types,
        radius_km=args.radius,
        site_ids=args.sites,
        include_localities=args.include_localities,
        dry_run=args.dry_run,
        overlay_bucket=overlay_bucket,
    )
    logger.info(
        "Done: computed=%s, cached=%s, skipped=%s, failed=%s",
        summary["computed"], summary["cached"], summary["skipped"], summary["failed"],
    )


if __name__ == "__main__":
    main()
