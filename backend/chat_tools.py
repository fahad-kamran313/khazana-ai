"""Tool definitions and executor for the AI geologist agent.

Each tool is a plain function over Supabase or the analysis service. The executor keeps
the side products a chat turn needs: deduplicated source citations, analyses (with
overlays) to render, map actions for the UI, and a trace of what ran.
"""

from __future__ import annotations

import re
from typing import Any, Callable

from analysis_service import (
    ANALYSIS_SELECT_COLUMNS,
    LOCALITY_SELECT_COLUMNS,
    format_analysis_row,
    format_locality_row,
    is_within_pakistan,
    run_point_analysis,
    run_site_analysis,
)
from earth_engine import ANALYSIS_COMPUTERS

ALLOWED_PROVINCES = [
    "Balochistan",
    "Punjab",
    "Sindh",
    "Khyber Pakhtunkhwa",
    "Gilgit-Baltistan",
    "Azad Kashmir",
]

ALLOWED_COMMODITY_GROUPS = ["metal", "industrial", "energy", "gemstone"]

ALLOWED_COMMODITIES = [
    "copper_gold", "iron", "chromite", "lead_zinc", "rare_earth", "antimony", "tungsten",
    "tin", "uranium", "sulphur", "salt", "gypsum", "limestone", "barite", "phosphate",
    "magnesite", "granite", "marble", "coal", "emerald", "ruby", "aquamarine", "peridot",
    "other",
]

ALLOWED_ANALYSIS_TYPES = ["iron_oxide", "clay_alteration", "terrain", "ndvi", "regional_anomaly"]
ALLOWED_RADII = (5, 10, 25)

SITE_SELECT_COLUMNS = (
    "id,name,commodity,commodity_group,deposit_type,status,"
    "province,district,lat,lon,location_precision,tier,verified,"
    "data_origin,summary,source_name,source_url,analyses(count)"
)

MAX_DOCUMENT_SNIPPET_CHARS = 700
MAX_SEARCH_SITES_LIMIT = 15

_SITE_ID_PATTERN = re.compile(r"^[A-Za-z]{2}\d{3}$")

CHAT_TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "name": "search_sites",
        "description": (
            "Find mineral sites. Use this FIRST whenever the user names a site, place, "
            "district or mineral (for example 'Reko Diq', 'Chagai', 'chromite in Balochistan') "
            "to resolve it to a site_id such as 'PK001'. Supports a free-text query plus "
            "optional filters. Returns id, name, province, commodity, coordinates and "
            "analyses_available for each match."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Free text matched against site name, district and id.",
                },
                "commodity": {"type": "string", "enum": ALLOWED_COMMODITIES},
                "commodity_group": {"type": "string", "enum": ALLOWED_COMMODITY_GROUPS},
                "province": {"type": "string", "enum": ALLOWED_PROVINCES},
                "tier": {"type": "integer", "minimum": 1, "maximum": 3},
                "bbox": {
                    "type": "string",
                    "description": "Bounding box 'west,south,east,north' in decimal degrees.",
                },
                "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": MAX_SEARCH_SITES_LIMIT,
                    "default": 10,
                },
            },
            "required": [],
        },
    },
    {
        "name": "get_site",
        "description": (
            "Fetch the full stored record for one mineral site by site_id (format 'PK001'): "
            "commodity, deposit type, province, district, coordinates, verification status, "
            "geological summary, source citation and whether satellite analyses exist."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "site_id": {"type": "string", "description": "Site id, e.g. 'PK001'."}
            },
            "required": ["site_id"],
        },
    },
    {
        "name": "list_localities",
        "description": (
            "List the individual localities (mines, showings, sub-areas) recorded for a site, "
            "with their coordinates and sources. Use this for sites whose own coordinates "
            "are missing (for example Muslim Bagh PK005) before running an analysis."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "site_id": {"type": "string", "description": "Site id, e.g. 'PK005'."}
            },
            "required": ["site_id"],
        },
    },
    {
        "name": "get_site_analyses",
        "description": (
            "Return the satellite analyses already computed and cached for a site (numbers, "
            "type, radius, explanation) without triggering new computation. Use this to "
            "answer questions about existing results quickly."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "site_id": {"type": "string", "description": "Site id, e.g. 'PK001'."},
                "analysis_type": {"type": "string", "enum": ALLOWED_ANALYSIS_TYPES},
            },
            "required": ["site_id"],
        },
    },
    {
        "name": "search_documents",
        "description": (
            "Full-text search over stored public-domain geological report passages. Returns "
            "excerpts with title, page, source_name and source_url. Cite these sources."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Keywords, e.g. 'Saindak porphyry'."},
                "site_id": {
                    "type": "string",
                    "description": "Optional site id to restrict the search to one site.",
                },
            },
            "required": ["query"],
        },
    },
    {
        "name": "run_analysis",
        "description": (
            "Run (or fetch from cache) a Google Earth Engine satellite screening analysis. "
            "Target either a site (site_id, optionally locality_id) or an arbitrary "
            "coordinate inside Pakistan (lat and lon). Types: iron_oxide (B4/B2 ferric "
            "staining), clay_alteration (B11/B12 hydroxyl/clay), terrain (SRTM elevation and "
            "slope), ndvi (vegetation cover), regional_anomaly (combined alteration z-score). "
            "Default radius 10 km; 10 km results are usually cached and instant, 5 and 25 km "
            "compute live and take longer. The map focuses on the target automatically."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "site_id": {"type": "string", "description": "Site id, e.g. 'PK001'."},
                "locality_id": {
                    "type": "string",
                    "description": "Optional locality id from list_localities, e.g. 'MB001'.",
                },
                "lat": {"type": "number", "description": "Latitude for a point analysis."},
                "lon": {"type": "number", "description": "Longitude for a point analysis."},
                "analysis_type": {"type": "string", "enum": ALLOWED_ANALYSIS_TYPES},
                "radius_km": {"type": "integer", "enum": list(ALLOWED_RADII), "default": 10},
            },
            "required": ["analysis_type"],
        },
    },
    {
        "name": "compare_sites",
        "description": (
            "Compare 2 to 4 sites side by side using their stored geology records and cached "
            "10 km satellite metrics. Resolve names to ids with search_sites first."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "site_ids": {
                    "type": "array",
                    "items": {"type": "string"},
                    "minItems": 2,
                    "maxItems": 4,
                    "description": "2 to 4 site ids, e.g. ['PK001', 'PK002'].",
                },
                "analysis_type": {"type": "string", "enum": ALLOWED_ANALYSIS_TYPES},
            },
            "required": ["site_ids"],
        },
    },
    {
        "name": "control_map",
        "description": (
            "Drive the map UI: focus_site zooms to a site (optionally showing an overlay), "
            "focus_point zooms to a coordinate, filter_sites applies province/commodity "
            "filters, show_layers draws one or more satellite layers on every site at once "
            "(an empty list hides them all), reset_view returns to the full Pakistan view."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["focus_site", "focus_point", "filter_sites", "show_layers", "reset_view"],
                },
                "site_id": {"type": "string", "description": "Required for focus_site."},
                "analysis_type": {"type": "string", "enum": ALLOWED_ANALYSIS_TYPES},
                "layers": {
                    "type": "array",
                    "items": {"type": "string", "enum": ALLOWED_ANALYSIS_TYPES},
                    "description": "Required for show_layers. Drawn in order, last one on top.",
                },
                "lat": {"type": "number", "description": "Required for focus_point."},
                "lon": {"type": "number", "description": "Required for focus_point."},
                "province": {"type": "string", "enum": ALLOWED_PROVINCES},
                "commodity_group": {"type": "string", "enum": ALLOWED_COMMODITY_GROUPS},
                "commodity": {"type": "string", "enum": ALLOWED_COMMODITIES},
            },
            "required": ["action"],
        },
    },
]


def _normalize_site_row(raw_row: dict[str, Any]) -> dict[str, Any]:
    site = dict(raw_row)
    analyses_meta = site.pop("analyses", None)
    if isinstance(analyses_meta, list) and analyses_meta and isinstance(analyses_meta[0], dict):
        site["analyses_available"] = int(analyses_meta[0].get("count", 0)) > 0
    elif "analyses_available" not in site:
        site["analyses_available"] = False
    return site


def _parse_bbox(raw: Any) -> tuple[float, float, float, float] | None:
    try:
        west, south, east, north = map(float, str(raw).split(","))
    except ValueError:
        return None
    if not (-180 <= west <= east <= 180 and -90 <= south <= north <= 90):
        return None
    return west, south, east, north


def _sanitize_query(text: str) -> str:
    """Strip characters that would break a PostgREST ``or`` filter string."""
    return re.sub(r"[,()*%\\]", " ", text).strip()


def _as_float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


class ChatToolExecutor:
    """Executes agent tools and collects citations, analyses, map actions and a trace."""

    def __init__(
        self,
        supabase_client: Any,
        *,
        overlay_bucket: str | None = None,
        compute_map: dict[str, Callable[..., dict]] | None = None,
        max_tool_calls: int = 8,
    ):
        self._supabase = supabase_client
        self._overlay_bucket = overlay_bucket
        self._compute_map = compute_map or ANALYSIS_COMPUTERS
        self._max_tool_calls = max_tool_calls
        self.tool_call_count = 0

        self._sources_seen: set[tuple[str, str | None]] = set()
        self.sources: list[dict[str, str | None]] = []
        self._analysis_ids_seen: set[str] = set()
        self.analyses: list[dict[str, Any]] = []
        self.map_actions: list[dict[str, Any]] = []
        self.tool_trace: list[dict[str, str]] = []

    # ---- collectors -----------------------------------------------------------------

    def record_map_action(self, action: dict[str, Any]) -> None:
        # A point view would deselect the site, so ignore one that only repeats its analysed spot.
        if action["type"] == "focus_point" and any(
            a.get("site_id") and abs(a["lat"] - action["lat"]) < 0.01 and abs(a["lon"] - action["lon"]) < 0.01
            for a in self.analyses
        ):
            return
        if action not in self.map_actions:
            self.map_actions.append(action)

    def record_trace(self, tool: str, status: str, summary: str) -> None:
        self.tool_trace.append({"tool": tool, "status": status, "summary": summary})

    def record_source(self, source_name: str | None, source_url: str | None) -> None:
        if not source_name:
            return
        cleaned_name = str(source_name).strip()
        if not cleaned_name:
            return
        cleaned_url = str(source_url).strip() if source_url else None
        key = (cleaned_name, cleaned_url or None)
        if key not in self._sources_seen:
            self._sources_seen.add(key)
            self.sources.append({"source_name": cleaned_name, "source_url": cleaned_url or None})

    def record_analysis(self, analysis: dict[str, Any]) -> None:
        analysis_id = str(analysis.get("analysis_id") or "")
        if analysis_id and analysis_id not in self._analysis_ids_seen:
            self._analysis_ids_seen.add(analysis_id)
            self.analyses.append(analysis)

    # ---- lookups --------------------------------------------------------------------

    def fetch_site_record(self, site_id: str) -> dict[str, Any] | None:
        result = (
            self._supabase.table("mineral_sites")
            .select(SITE_SELECT_COLUMNS)
            .eq("id", site_id)
            .limit(1)
            .execute()
        )
        if not result.data:
            return None
        site = _normalize_site_row(result.data[0])
        self.record_source(site.get("source_name"), site.get("source_url"))
        return site

    def resolve_site_id(self, raw: Any) -> str:
        """Accept 'pk001' / 'PK001' and normalise to the stored upper-case id."""
        value = str(raw or "").strip()
        if _SITE_ID_PATTERN.match(value):
            return value.upper()
        return value

    # ---- dispatch -------------------------------------------------------------------

    def execute(self, name: str, arguments: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        """Run a tool with budget enforcement. Returns ``(payload, is_error)``."""
        if self.tool_call_count >= self._max_tool_calls:
            payload = {
                "error": f"Tool call limit ({self._max_tool_calls}) reached for this turn. "
                "Answer with the information gathered so far.",
                "code": "TOOL_LIMIT_REACHED",
            }
            self.record_trace(name, "error", payload["error"])
            return payload, True

        self.tool_call_count += 1
        args = arguments if isinstance(arguments, dict) else {}
        handlers = {
            "get_site": self._tool_get_site,
            "search_sites": self._tool_search_sites,
            "list_localities": self._tool_list_localities,
            "get_site_analyses": self._tool_get_site_analyses,
            "search_documents": self._tool_search_documents,
            "run_analysis": self._tool_run_analysis,
            "compare_sites": self._tool_compare_sites,
            "control_map": self._tool_control_map,
        }

        try:
            handler = handlers.get(name)
            if handler is None:
                payload, is_err = ({"error": f"Unknown tool: {name}", "code": "INVALID_INPUT"}, True)
            else:
                payload, is_err = handler(args)
            summary = str(payload.get("error")) if is_err else self._summarize(name, args, payload)
            self.record_trace(name, "error" if is_err else "ok", summary)
            return payload, is_err
        except Exception as exc:  # noqa: BLE001 - tool failures are reported to the model
            self.record_trace(name, "error", type(exc).__name__)
            return (
                {"error": f"Tool '{name}' failed: {type(exc).__name__}", "code": "INTERNAL_ERROR"},
                True,
            )

    @staticmethod
    def _summarize(name: str, args: dict[str, Any], payload: dict[str, Any]) -> str:
        if name == "get_site":
            return f"Loaded {payload.get('name') or args.get('site_id')}"
        if name == "search_sites":
            return f"Found {payload.get('count', 0)} matching sites"
        if name == "list_localities":
            return f"{payload.get('count', 0)} localities for {args.get('site_id')}"
        if name == "get_site_analyses":
            return f"{payload.get('count', 0)} cached analyses for {args.get('site_id')}"
        if name == "search_documents":
            return f"Found {payload.get('count', 0)} report passages"
        if name == "run_analysis":
            target = payload.get("site_id") or f"{payload.get('lat')}, {payload.get('lon')}"
            state = "cached" if payload.get("cached") else "computed"
            return f"{payload.get('analysis_type')} at {target} ({payload.get('radius_km')} km, {state})"
        if name == "compare_sites":
            return f"Compared {len(payload.get('sites', []))} sites"
        if name == "control_map":
            return f"Map action: {args.get('action')}"
        return "Completed"

    # ---- tools ----------------------------------------------------------------------

    def _tool_get_site(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        site_id = self.resolve_site_id(args.get("site_id"))
        if not site_id:
            return ({"error": "site_id is required", "code": "INVALID_INPUT"}, True)
        site = self.fetch_site_record(site_id)
        if site is None:
            return (
                {
                    "error": f"Site '{site_id}' not found. Use search_sites with a query to find the id.",
                    "code": "SITE_NOT_FOUND",
                },
                True,
            )
        return (site, False)

    def _tool_search_sites(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        query = self._supabase.table("mineral_sites").select(SITE_SELECT_COLUMNS).order("id")

        text = _sanitize_query(str(args.get("query") or ""))
        if text:
            if _SITE_ID_PATTERN.match(text):
                query = query.eq("id", text.upper())
            else:
                pattern = f"*{text}*"
                query = query.or_(
                    f"name.ilike.{pattern},district.ilike.{pattern},id.ilike.{pattern}"
                )

        province = args.get("province")
        if province is not None:
            if province not in ALLOWED_PROVINCES:
                return ({"error": f"Invalid province: {province}", "code": "INVALID_INPUT"}, True)
            query = query.eq("province", province)

        commodity_group = args.get("commodity_group")
        if commodity_group is not None:
            if commodity_group not in ALLOWED_COMMODITY_GROUPS:
                return (
                    {"error": f"Invalid commodity_group: {commodity_group}", "code": "INVALID_INPUT"},
                    True,
                )
            query = query.eq("commodity_group", commodity_group)

        commodity = args.get("commodity")
        if commodity is not None:
            if commodity not in ALLOWED_COMMODITIES:
                return ({"error": f"Invalid commodity: {commodity}", "code": "INVALID_INPUT"}, True)
            query = query.eq("commodity", commodity)

        tier = args.get("tier")
        if tier is not None:
            if tier not in (1, 2, 3):
                return ({"error": "tier must be 1, 2, or 3", "code": "INVALID_INPUT"}, True)
            query = query.eq("tier", tier)

        bbox = args.get("bbox")
        if bbox is not None:
            parsed = _parse_bbox(bbox)
            if parsed is None:
                return (
                    {
                        "error": "bbox must contain west,south,east,north in valid coordinate order",
                        "code": "INVALID_INPUT",
                    },
                    True,
                )
            west, south, east, north = parsed
            query = query.gte("lon", west).lte("lon", east).gte("lat", south).lte("lat", north)

        try:
            limit = max(1, min(MAX_SEARCH_SITES_LIMIT, int(args.get("limit", 10))))
        except (TypeError, ValueError):
            limit = 10

        result = query.limit(limit).execute()
        sites = [_normalize_site_row(row) for row in (result.data or [])]
        for site in sites:
            self.record_source(site.get("source_name"), site.get("source_url"))
        return ({"count": len(sites), "sites": sites}, False)

    def _tool_list_localities(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        site_id = self.resolve_site_id(args.get("site_id"))
        if not site_id:
            return ({"error": "site_id is required", "code": "INVALID_INPUT"}, True)
        if self.fetch_site_record(site_id) is None:
            return ({"error": "Site not found", "code": "SITE_NOT_FOUND"}, True)
        result = (
            self._supabase.table("mineral_localities")
            .select(LOCALITY_SELECT_COLUMNS)
            .eq("site_id", site_id)
            .order("id")
            .execute()
        )
        localities = [format_locality_row(row) for row in (result.data or [])]
        for loc in localities:
            self.record_source(loc.get("source_name"), loc.get("source_url"))
        return ({"site_id": site_id, "count": len(localities), "localities": localities}, False)

    def _tool_get_site_analyses(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        site_id = self.resolve_site_id(args.get("site_id"))
        if not site_id:
            return ({"error": "site_id is required", "code": "INVALID_INPUT"}, True)
        if self.fetch_site_record(site_id) is None:
            return ({"error": "Site not found", "code": "SITE_NOT_FOUND"}, True)
        query = (
            self._supabase.table("analyses")
            .select(ANALYSIS_SELECT_COLUMNS)
            .eq("site_id", site_id)
        )
        analysis_type = args.get("analysis_type")
        if analysis_type is not None:
            if analysis_type not in ALLOWED_ANALYSIS_TYPES:
                return ({"error": f"Invalid analysis_type: {analysis_type}", "code": "INVALID_INPUT"}, True)
            query = query.eq("analysis_type", analysis_type)
        rows = query.order("created_at", desc=True).execute().data or []
        formatted = [format_analysis_row(row, cached=True) for row in rows]
        for item in formatted:
            self.record_analysis(item)
        compact = [
            {
                "analysis_id": a["analysis_id"],
                "analysis_type": a["analysis_type"],
                "radius_km": a["radius_km"],
                "locality_id": a.get("locality_id"),
                "numbers": a["numbers"],
                "explanation": a["explanation"],
                "overlay_available": a["overlay"] is not None,
            }
            for a in formatted
        ]
        return ({"site_id": site_id, "count": len(compact), "analyses": compact}, False)

    def _tool_search_documents(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        query_text = str(args.get("query") or "").strip()
        if not query_text:
            return ({"error": "query is required", "code": "INVALID_INPUT"}, True)

        query = (
            self._supabase.table("documents")
            .select("id,title,file_name,page,site_id,source_name,source_url,text")
            .text_search("search_vector", query_text, {"type": "plain", "config": "english"})
        )
        site_id = self.resolve_site_id(args.get("site_id"))
        if site_id:
            query = query.eq("site_id", site_id)

        result = query.order("id").limit(5).execute()
        passages = []
        for row in result.data or []:
            self.record_source(row.get("source_name"), row.get("source_url"))
            text = str(row.get("text") or "")
            if len(text) > MAX_DOCUMENT_SNIPPET_CHARS:
                text = text[:MAX_DOCUMENT_SNIPPET_CHARS].rstrip() + "..."
            passages.append(
                {
                    "id": row.get("id"),
                    "title": row.get("title"),
                    "file_name": row.get("file_name"),
                    "page": row.get("page"),
                    "site_id": row.get("site_id"),
                    "source_name": row.get("source_name"),
                    "source_url": row.get("source_url"),
                    "text": text,
                }
            )
        return ({"count": len(passages), "passages": passages}, False)

    def _tool_run_analysis(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        analysis_type = str(args.get("analysis_type") or "").strip()
        if analysis_type not in ALLOWED_ANALYSIS_TYPES:
            return ({"error": f"Invalid analysis_type: {analysis_type}", "code": "INVALID_INPUT"}, True)
        radius_km = args.get("radius_km", 10)
        try:
            radius_km = int(radius_km)
        except (TypeError, ValueError):
            radius_km = 10
        if radius_km not in ALLOWED_RADII:
            return ({"error": "radius_km must be 5, 10, or 25", "code": "INVALID_INPUT"}, True)

        site_id = self.resolve_site_id(args.get("site_id"))
        locality_id = str(args.get("locality_id") or "").strip() or None
        lat = _as_float(args.get("lat"))
        lon = _as_float(args.get("lon"))
        compute_fn = self._compute_map.get(analysis_type)

        if site_id:
            status_code, body = run_site_analysis(
                self._supabase,
                site_id=site_id,
                analysis_type=analysis_type,
                radius_km=radius_km,
                locality_id=locality_id,
                compute_fn=compute_fn,
                overlay_bucket=self._overlay_bucket,
            )
        elif lat is not None and lon is not None:
            if not is_within_pakistan(lat, lon):
                return (
                    {"error": "Coordinates must be inside Pakistan (lat 23..38, lon 60..78)", "code": "INVALID_INPUT"},
                    True,
                )
            status_code, body = run_point_analysis(
                self._supabase,
                lat=lat,
                lon=lon,
                analysis_type=analysis_type,
                radius_km=radius_km,
                compute_fn=compute_fn,
                overlay_bucket=self._overlay_bucket,
            )
        else:
            return (
                {"error": "Provide site_id (optionally locality_id) or both lat and lon", "code": "INVALID_INPUT"},
                True,
            )

        if status_code != 200:
            return (body, True)

        self.record_analysis(body)
        if body.get("site_id"):
            self.record_map_action(
                {"type": "focus_site", "site_id": body["site_id"], "analysis_type": body["analysis_type"]}
            )
        else:
            self.record_map_action(
                {"type": "focus_point", "lat": body["lat"], "lon": body["lon"], "analysis_type": body["analysis_type"]}
            )
        return (
            {
                "analysis_id": body["analysis_id"],
                "site_id": body.get("site_id"),
                "locality_id": body.get("locality_id"),
                "lat": body["lat"],
                "lon": body["lon"],
                "analysis_type": body["analysis_type"],
                "radius_km": body["radius_km"],
                "numbers": body["numbers"],
                "overlay_available": body["overlay"] is not None,
                "explanation": body["explanation"],
                "cached": body["cached"],
            },
            False,
        )

    def _tool_compare_sites(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        raw_ids = args.get("site_ids")
        if not isinstance(raw_ids, list) or len(raw_ids) < 2:
            return ({"error": "Provide 2 to 4 site_ids to compare", "code": "INVALID_INPUT"}, True)
        site_ids = [self.resolve_site_id(sid) for sid in raw_ids[:4] if str(sid).strip()]
        if len(site_ids) < 2:
            return ({"error": "Provide at least 2 valid site_ids", "code": "INVALID_INPUT"}, True)

        filter_type = args.get("analysis_type")
        if filter_type is not None and filter_type not in ALLOWED_ANALYSIS_TYPES:
            return ({"error": f"Invalid analysis_type: {filter_type}", "code": "INVALID_INPUT"}, True)

        compared: list[dict[str, Any]] = []
        for sid in site_ids:
            site = self.fetch_site_record(sid)
            if site is None:
                compared.append({"site_id": sid, "found": False})
                continue
            q = (
                self._supabase.table("analyses")
                .select("analysis_type,radius_km,numbers,locality_id")
                .eq("site_id", sid)
                .eq("radius_km", 10)
            )
            if filter_type:
                q = q.eq("analysis_type", filter_type)
            rows = q.execute().data or []
            metrics = {row["analysis_type"]: row["numbers"] for row in rows if row.get("analysis_type")}
            compared.append(
                {
                    "site_id": site["id"],
                    "name": site["name"],
                    "province": site["province"],
                    "district": site.get("district"),
                    "commodity": site["commodity"],
                    "deposit_type": site.get("deposit_type"),
                    "verified": site.get("verified"),
                    "location_precision": site.get("location_precision"),
                    "analyses_10km": metrics,
                }
            )
        return ({"sites": compared}, False)

    def _tool_control_map(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        action = str(args.get("action") or "").strip()
        if action not in ("focus_site", "focus_point", "filter_sites", "show_layers", "reset_view"):
            return ({"error": f"Invalid map action: {action}", "code": "INVALID_INPUT"}, True)

        analysis_type = args.get("analysis_type")
        if analysis_type is not None and analysis_type not in ALLOWED_ANALYSIS_TYPES:
            return ({"error": f"Invalid analysis_type: {analysis_type}", "code": "INVALID_INPUT"}, True)

        if action == "reset_view":
            self.record_map_action({"type": "reset_view"})
            return ({"applied": True, "action": "reset_view"}, False)

        if action == "show_layers":
            raw_layers = args.get("layers")
            if not isinstance(raw_layers, list):
                return ({"error": "layers must be a list for show_layers", "code": "INVALID_INPUT"}, True)
            layers = list(dict.fromkeys(str(layer) for layer in raw_layers))
            invalid = [layer for layer in layers if layer not in ALLOWED_ANALYSIS_TYPES]
            if invalid:
                return ({"error": f"Invalid layers: {', '.join(invalid)}", "code": "INVALID_INPUT"}, True)
            self.record_map_action({"type": "show_layers", "layers": layers})
            return ({"applied": True, "action": "show_layers", "layers": layers}, False)

        if action == "focus_site":
            site_id = self.resolve_site_id(args.get("site_id"))
            if not site_id:
                return ({"error": "site_id is required for focus_site", "code": "INVALID_INPUT"}, True)
            site = self.fetch_site_record(site_id)
            if site is None:
                return ({"error": "Site not found", "code": "SITE_NOT_FOUND"}, True)
            map_act: dict[str, Any] = {"type": "focus_site", "site_id": site["id"]}
            if analysis_type:
                map_act["analysis_type"] = analysis_type
            self.record_map_action(map_act)
            return (
                {"applied": True, "action": "focus_site", "site_id": site["id"], "name": site["name"], "analysis_type": analysis_type},
                False,
            )

        if action == "focus_point":
            lat = _as_float(args.get("lat"))
            lon = _as_float(args.get("lon"))
            if lat is None or lon is None or not is_within_pakistan(lat, lon):
                return ({"error": "focus_point needs lat and lon inside Pakistan", "code": "INVALID_INPUT"}, True)
            map_act = {"type": "focus_point", "lat": round(lat, 4), "lon": round(lon, 4)}
            if analysis_type:
                map_act["analysis_type"] = analysis_type
            self.record_map_action(map_act)
            return ({"applied": True, "action": "focus_point", **map_act}, False)

        province = args.get("province")
        commodity_group = args.get("commodity_group")
        commodity = args.get("commodity")
        if province is not None and province not in ALLOWED_PROVINCES:
            return ({"error": f"Invalid province: {province}", "code": "INVALID_INPUT"}, True)
        if commodity_group is not None and commodity_group not in ALLOWED_COMMODITY_GROUPS:
            return ({"error": f"Invalid commodity_group: {commodity_group}", "code": "INVALID_INPUT"}, True)
        if commodity is not None and commodity not in ALLOWED_COMMODITIES:
            return ({"error": f"Invalid commodity: {commodity}", "code": "INVALID_INPUT"}, True)

        map_act = {"type": "filter_sites"}
        if province:
            map_act["province"] = province
        if commodity_group:
            map_act["commodity_group"] = commodity_group
        if commodity:
            map_act["commodity"] = commodity
        self.record_map_action(map_act)
        return ({"applied": True, "action": "filter_sites", **map_act}, False)
