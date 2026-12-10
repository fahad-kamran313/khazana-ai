from typing import Any, Callable

from analysis_service import run_site_analysis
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
    "copper_gold",
    "iron",
    "chromite",
    "lead_zinc",
    "rare_earth",
    "antimony",
    "tungsten",
    "tin",
    "uranium",
    "sulphur",
    "salt",
    "gypsum",
    "limestone",
    "barite",
    "phosphate",
    "magnesite",
    "granite",
    "marble",
    "coal",
    "emerald",
    "ruby",
    "aquamarine",
    "peridot",
    "other",
]

ALLOWED_ANALYSIS_TYPES = [
    "iron_oxide",
    "clay_alteration",
    "terrain",
    "ndvi",
    "regional_anomaly",
]

SITE_SELECT_COLUMNS = (
    "id,name,commodity,commodity_group,deposit_type,status,"
    "province,district,lat,lon,location_precision,tier,verified,"
    "data_origin,summary,source_name,source_url,analyses(count)"
)

MAX_DOCUMENT_SNIPPET_CHARS = 700
MAX_SEARCH_SITES_LIMIT = 15

CHAT_TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "name": "get_site",
        "description": (
            "Fetch the full stored record for one mineral site by its slug id, "
            "including commodity, province, coordinates, verification status, summary, "
            "source citation, and whether satellite analyses are available."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "site_id": {
                    "type": "string",
                    "description": "Lowercase hyphenated site slug, e.g. 'reko-diq'.",
                }
            },
            "required": ["site_id"],
        },
    },
    {
        "name": "search_sites",
        "description": (
            "Search stored Pakistan mineral sites using optional filters for commodity, "
            "commodity_group, province, tier, or bounding box (west,south,east,north)."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "commodity": {"type": "string", "enum": ALLOWED_COMMODITIES},
                "commodity_group": {"type": "string", "enum": ALLOWED_COMMODITY_GROUPS},
                "province": {"type": "string", "enum": ALLOWED_PROVINCES},
                "tier": {"type": "integer", "minimum": 1, "maximum": 3},
                "bbox": {
                    "type": "string",
                    "description": "Bounding box as 'min_lon,min_lat,max_lon,max_lat'.",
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
        "name": "search_documents",
        "description": (
            "Run full-text search over stored public-domain geological report passages. "
            "Returns matching text excerpts with title, page, source_name, and source_url."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Search keywords, e.g. 'Reko Diq porphyry alteration'.",
                },
                "site_id": {
                    "type": "string",
                    "description": "Optional site slug to scope document search to one site.",
                },
            },
            "required": ["query"],
        },
    },
    {
        "name": "run_analysis",
        "description": (
            "Fetch a cached Google Earth Engine satellite analysis or compute a new one "
            "for a mineral site. Supported types: iron_oxide, clay_alteration, terrain, "
            "ndvi, regional_anomaly. Default radius_km is 10. Automatically focuses the map "
            "on the analyzed site and activates its overlay."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "site_id": {
                    "type": "string",
                    "description": "Lowercase or uppercase site ID, e.g. 'PK001'.",
                },
                "analysis_type": {"type": "string", "enum": ALLOWED_ANALYSIS_TYPES},
                "radius_km": {
                    "type": "integer",
                    "enum": [5, 10, 25],
                    "default": 10,
                },
            },
            "required": ["site_id", "analysis_type"],
        },
    },
    {
        "name": "compare_sites",
        "description": (
            "Compare 2 to 4 Pakistan mineral sites side by side using their stored geology "
            "records and cached 10 km satellite screening metrics."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "site_ids": {
                    "type": "array",
                    "items": {"type": "string"},
                    "minItems": 2,
                    "maxItems": 4,
                    "description": "List of 2 to 4 site IDs to compare, e.g. ['PK001', 'PK002'].",
                },
                "analysis_type": {
                    "type": "string",
                    "enum": ALLOWED_ANALYSIS_TYPES,
                    "description": "Optional specific analysis type to focus comparison on.",
                },
            },
            "required": ["site_ids"],
        },
    },
    {
        "name": "control_map",
        "description": (
            "Control the interactive Pakistan map UI in response to the user's request: "
            "focus/zoom onto a specific mineral site (optionally activating a satellite overlay), "
            "apply province/commodity filters, or reset the map to the full Pakistan view."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["focus_site", "filter_sites", "reset_view"],
                },
                "site_id": {
                    "type": "string",
                    "description": "Site ID to select and zoom to when action='focus_site', e.g. 'PK001'.",
                },
                "analysis_type": {
                    "type": "string",
                    "enum": ALLOWED_ANALYSIS_TYPES,
                    "description": "Optional satellite overlay to activate when action='focus_site'.",
                },
                "province": {
                    "type": "string",
                    "enum": ALLOWED_PROVINCES,
                    "description": "Optional province filter when action='filter_sites'.",
                },
                "commodity_group": {
                    "type": "string",
                    "enum": ALLOWED_COMMODITY_GROUPS,
                    "description": "Optional commodity group filter when action='filter_sites'.",
                },
                "commodity": {
                    "type": "string",
                    "enum": ALLOWED_COMMODITIES,
                    "description": "Optional commodity filter when action='filter_sites'.",
                },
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


class ChatToolExecutor:
    """Executes the four Phase-1 AI tools while collecting deduplicated citations and analyses."""

    def __init__(
        self,
        supabase_client: Any,
        *,
        overlay_bucket: str | None = None,
        compute_map: dict[str, Callable[..., dict]] | None = None,
        max_tool_calls: int = 6,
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

    def record_map_action(self, action: dict[str, Any]) -> None:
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
        if cleaned_url == "":
            cleaned_url = None
        key = (cleaned_name, cleaned_url)
        if key not in self._sources_seen:
            self._sources_seen.add(key)
            self.sources.append({"source_name": cleaned_name, "source_url": cleaned_url})

    def record_analysis(self, analysis: dict[str, Any]) -> None:
        analysis_id = str(analysis.get("analysis_id") or "")
        if analysis_id and analysis_id not in self._analysis_ids_seen:
            self._analysis_ids_seen.add(analysis_id)
            self.analyses.append(analysis)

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

    def execute(self, name: str, arguments: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        """Run a named tool with call-budget enforcement. Returns (payload, is_error)."""
        if self.tool_call_count >= self._max_tool_calls:
            return (
                {
                    "error": f"Tool call limit ({self._max_tool_calls}) reached for this turn.",
                    "code": "TOOL_LIMIT_REACHED",
                },
                True,
            )

        self.tool_call_count += 1
        args = arguments if isinstance(arguments, dict) else {}

        try:
            if name == "get_site":
                payload, is_err = self._tool_get_site(args)
            elif name == "search_sites":
                payload, is_err = self._tool_search_sites(args)
            elif name == "search_documents":
                payload, is_err = self._tool_search_documents(args)
            elif name == "run_analysis":
                payload, is_err = self._tool_run_analysis(args)
            elif name == "compare_sites":
                payload, is_err = self._tool_compare_sites(args)
            elif name == "control_map":
                payload, is_err = self._tool_control_map(args)
            else:
                payload, is_err = ({"error": f"Unknown tool: {name}", "code": "INVALID_INPUT"}, True)

            summary = (
                str(payload.get("error"))
                if is_err
                else self._summarize_trace(name, args, payload)
            )
            self.record_trace(name, "error" if is_err else "ok", summary)
            return payload, is_err
        except Exception as exc:
            self.record_trace(name, "error", type(exc).__name__)
            return (
                {"error": f"Tool '{name}' failed: {type(exc).__name__}", "code": "INTERNAL_ERROR"},
                True,
            )

    @staticmethod
    def _summarize_trace(name: str, args: dict[str, Any], payload: dict[str, Any]) -> str:
        if name == "get_site":
            return f"Loaded {payload.get('name') or args.get('site_id')}"
        if name == "search_sites":
            return f"Found {payload.get('count', 0)} matching sites"
        if name == "search_documents":
            return f"Found {payload.get('count', 0)} report passages"
        if name == "run_analysis":
            return f"{payload.get('analysis_type')} ({payload.get('site_id')}, {payload.get('radius_km')} km)"
        if name == "compare_sites":
            return f"Compared {len(payload.get('sites', []))} sites"
        if name == "control_map":
            return f"Map action: {args.get('action')}"
        return "Completed"

    def _tool_get_site(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        site_id = str(args.get("site_id") or "").strip()
        if not site_id:
            return ({"error": "site_id is required", "code": "INVALID_INPUT"}, True)
        site = self.fetch_site_record(site_id)
        if site is None:
            return ({"error": "Site not found", "code": "SITE_NOT_FOUND"}, True)
        return (site, False)

    def _tool_search_sites(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        query = self._supabase.table("mineral_sites").select(SITE_SELECT_COLUMNS).order("id")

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
            try:
                west, south, east, north = map(float, str(bbox).split(","))
                if not (-180 <= west <= east <= 180 and -90 <= south <= north <= 90):
                    raise ValueError
            except ValueError:
                return (
                    {
                        "error": "bbox must contain west,south,east,north in valid coordinate order",
                        "code": "INVALID_INPUT",
                    },
                    True,
                )
            query = query.gte("lon", west).lte("lon", east).gte("lat", south).lte("lat", north)

        raw_limit = args.get("limit", 10)
        try:
            limit = max(1, min(MAX_SEARCH_SITES_LIMIT, int(raw_limit)))
        except (TypeError, ValueError):
            limit = 10

        result = query.limit(limit).execute()
        sites = [_normalize_site_row(row) for row in (result.data or [])]
        for site in sites:
            self.record_source(site.get("source_name"), site.get("source_url"))

        return ({"count": len(sites), "sites": sites}, False)

    def _tool_search_documents(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        query_text = str(args.get("query") or "").strip()
        if not query_text:
            return ({"error": "query is required", "code": "INVALID_INPUT"}, True)

        query = (
            self._supabase.table("documents")
            .select("id,title,file_name,page,site_id,source_name,source_url,text")
            .text_search("search_vector", query_text, {"type": "plain", "config": "english"})
        )

        site_id = args.get("site_id")
        if site_id is not None and str(site_id).strip():
            query = query.eq("site_id", str(site_id).strip())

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
        site_id = str(args.get("site_id") or "").strip()
        analysis_type = str(args.get("analysis_type") or "").strip()
        radius_km = args.get("radius_km", 10)

        if not site_id:
            return ({"error": "site_id is required", "code": "INVALID_INPUT"}, True)
        if analysis_type not in ALLOWED_ANALYSIS_TYPES:
            return (
                {"error": f"Invalid analysis_type: {analysis_type}", "code": "INVALID_INPUT"},
                True,
            )
        if radius_km not in (5, 10, 25):
            return ({"error": "radius_km must be 5, 10, or 25", "code": "INVALID_INPUT"}, True)

        compute_fn = self._compute_map.get(analysis_type)
        status_code, body = run_site_analysis(
            self._supabase,
            site_id=site_id,
            analysis_type=analysis_type,
            radius_km=radius_km,
            compute_fn=compute_fn,
            overlay_bucket=self._overlay_bucket,
        )
        if status_code != 200:
            return (body, True)

        self.record_analysis(body)
        self.record_map_action(
            {
                "type": "focus_site",
                "site_id": body["site_id"],
                "analysis_type": body["analysis_type"],
            }
        )
        return (
            {
                "analysis_id": body["analysis_id"],
                "site_id": body["site_id"],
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

        site_ids = [str(sid).strip() for sid in raw_ids[:4] if str(sid).strip()]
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
                .select("analysis_type,radius_km,numbers")
                .eq("site_id", sid)
                .eq("radius_km", 10)
            )
            if filter_type:
                q = q.eq("analysis_type", filter_type)
            a_rows = q.execute().data or []
            metrics = {row["analysis_type"]: row["numbers"] for row in a_rows if row.get("analysis_type")}
            compared.append(
                {
                    "site_id": site["id"],
                    "name": site["name"],
                    "province": site["province"],
                    "district": site.get("district"),
                    "commodity": site["commodity"],
                    "deposit_type": site.get("deposit_type"),
                    "verified": site.get("verified"),
                    "analyses_10km": metrics,
                }
            )
        return ({"sites": compared}, False)

    def _tool_control_map(self, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        action = str(args.get("action") or "").strip()
        if action not in ("focus_site", "filter_sites", "reset_view"):
            return ({"error": f"Invalid map action: {action}", "code": "INVALID_INPUT"}, True)

        if action == "reset_view":
            self.record_map_action({"type": "reset_view"})
            return ({"applied": True, "action": "reset_view"}, False)

        if action == "focus_site":
            site_id = str(args.get("site_id") or "").strip()
            if not site_id:
                return ({"error": "site_id is required for focus_site", "code": "INVALID_INPUT"}, True)
            site = self.fetch_site_record(site_id)
            if site is None:
                return ({"error": "Site not found", "code": "SITE_NOT_FOUND"}, True)
            analysis_type = args.get("analysis_type")
            if analysis_type is not None and analysis_type not in ALLOWED_ANALYSIS_TYPES:
                return (
                    {"error": f"Invalid analysis_type: {analysis_type}", "code": "INVALID_INPUT"},
                    True,
                )
            map_act: dict[str, Any] = {"type": "focus_site", "site_id": site["id"]}
            if analysis_type:
                map_act["analysis_type"] = analysis_type
            self.record_map_action(map_act)
            return (
                {
                    "applied": True,
                    "action": "focus_site",
                    "site_id": site["id"],
                    "name": site["name"],
                    "analysis_type": analysis_type,
                },
                False,
            )

        # filter_sites
        province = args.get("province")
        commodity_group = args.get("commodity_group")
        commodity = args.get("commodity")
        if province is not None and province not in ALLOWED_PROVINCES:
            return ({"error": f"Invalid province: {province}", "code": "INVALID_INPUT"}, True)
        if commodity_group is not None and commodity_group not in ALLOWED_COMMODITY_GROUPS:
            return (
                {"error": f"Invalid commodity_group: {commodity_group}", "code": "INVALID_INPUT"},
                True,
            )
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
