"""In-memory stand-in for the subset of the supabase-py query builder the backend uses.

Supports: select (with ``analyses(count)`` embedding), eq, neq, gte, lte, is_, ilike, or_,
text_search, order (chained), limit, insert, upsert (on_conflict), execute. Tables are plain
lists of dicts on ``MockSupabaseClient.db``. Never touches the network.
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any

TABLES = ("mineral_sites", "mineral_localities", "analyses", "documents", "chat_messages")

_FAKE_PUBLIC_BASE = "https://mock.supabase.co/storage/v1/object/public"


class _MockBucket:
    def __init__(self, name: str, store: dict[str, bytes]):
        self._name = name
        self._store = store

    def upload(self, path: str, data: bytes, _options: dict | None = None):
        self._store[f"{self._name}/{path}"] = data
        return {"path": path}

    def get_public_url(self, path: str) -> str:
        return f"{_FAKE_PUBLIC_BASE}/{self._name}/{path}"


class _MockStorage:
    def __init__(self):
        self.files: dict[str, bytes] = {}

    def from_(self, name: str) -> _MockBucket:
        return _MockBucket(name, self.files)


class MockQuery:
    def __init__(self, db: dict[str, list[dict]], table: str, clock: list[int]):
        self._db = db
        self._table = table
        self._clock = clock
        self._select: str | None = None
        self._filters: list[tuple[str, str, Any]] = []
        self._or_groups: list[list[tuple[str, str, Any]]] = []
        self._text_query: str | None = None
        self._orders: list[tuple[str, bool]] = []
        self._limit: int | None = None
        self._insert_rows: list[dict] | None = None
        self._upsert_row: dict | None = None
        self._on_conflict: list[str] = []
        self._negate_next = False

    # -- builder -----------------------------------------------------------------
    def select(self, expr: str = "*"):
        self._select = expr
        return self

    def eq(self, col, val):
        self._filters.append(("eq", col, val))
        return self

    def neq(self, col, val):
        self._filters.append(("neq", col, val))
        return self

    def gte(self, col, val):
        self._filters.append(("gte", col, val))
        return self

    def lte(self, col, val):
        self._filters.append(("lte", col, val))
        return self

    @property
    def not_(self):
        self._negate_next = True
        return self

    def is_(self, col, val):
        self._filters.append(("is_not" if self._negate_next else "is", col, val))
        self._negate_next = False
        return self

    def ilike(self, col, pattern):
        self._filters.append(("ilike", col, pattern))
        return self

    def or_(self, expr: str):
        group = []
        for clause in expr.split(","):
            col, op, val = clause.split(".", 2)
            group.append((op, col, val))
        self._or_groups.append(group)
        return self

    def text_search(self, _col, query: str, _opts=None):
        self._text_query = query.lower()
        return self

    def order(self, col: str, desc: bool = False):
        self._orders.append((col, desc))
        return self

    def limit(self, n: int):
        self._limit = n
        return self

    def insert(self, rows):
        self._insert_rows = [dict(r) for r in (rows if isinstance(rows, list) else [rows])]
        return self

    def upsert(self, row: dict, on_conflict: str = ""):
        self._upsert_row = dict(row)
        self._on_conflict = [c.strip() for c in on_conflict.split(",") if c.strip()]
        return self

    # -- evaluation --------------------------------------------------------------
    @staticmethod
    def _ilike(value, pattern) -> bool:
        if value is None:
            return False
        regex = "^" + re.escape(str(pattern)).replace("\\*", ".*").replace("%", ".*") + "$"
        return re.match(regex, str(value), flags=re.IGNORECASE) is not None

    def _test(self, op: str, cur: Any, val: Any) -> bool:
        if op == "eq":
            return cur == val
        if op == "neq":
            return cur != val
        if op == "gte":
            return cur is not None and cur >= val
        if op == "lte":
            return cur is not None and cur <= val
        if op == "is":
            return (cur is None) if val in ("null", None) else (cur is not None)
        if op == "is_not":
            return not self._test("is", cur, val)
        if op == "ilike":
            return self._ilike(cur, val)
        raise ValueError(f"unsupported op {op}")

    def _matches(self, row: dict) -> bool:
        for op, col, val in self._filters:
            if not self._test(op, row.get(col), val):
                return False
        for group in self._or_groups:
            if not any(self._test(op, row.get(col), val) for op, col, val in group):
                return False
        if self._text_query is not None:
            haystack = f"{row.get('title', '')} {row.get('text', '')}".lower()
            tokens = [tok for tok in self._text_query.split() if tok]
            if not any(tok in haystack for tok in tokens):
                return False
        return True

    def _stamp(self, row: dict) -> None:
        self._clock[0] += 1
        row.setdefault("id", str(uuid.uuid4()))
        base = datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc) + timedelta(seconds=self._clock[0])
        row.setdefault("created_at", base.isoformat().replace("+00:00", "Z"))

    def execute(self):
        table = self._db[self._table]

        if self._insert_rows is not None:
            inserted = []
            for row in self._insert_rows:
                if self._table == "chat_messages":
                    row.setdefault("id", len(table) + 1)
                self._stamp(row)
                table.append(row)
                inserted.append(dict(row))
            return SimpleNamespace(data=inserted)

        if self._upsert_row is not None:
            row = dict(self._upsert_row)
            for idx, existing in enumerate(table):
                if self._on_conflict and all(existing.get(k) == row.get(k) for k in self._on_conflict):
                    merged = {**existing, **row}
                    table[idx] = merged
                    return SimpleNamespace(data=[dict(merged)])
            self._stamp(row)
            table.append(row)
            return SimpleNamespace(data=[dict(row)])

        rows = [dict(r) for r in table if self._matches(r)]
        for col, desc in reversed(self._orders):
            rows.sort(key=lambda r: (r.get(col) is None, r.get(col)), reverse=desc)

        if self._table == "mineral_sites" and self._select and "analyses(count)" in self._select:
            for site in rows:
                count = sum(1 for a in self._db["analyses"] if a.get("site_id") == site["id"])
                site["analyses"] = [{"count": count}]

        if self._limit is not None:
            rows = rows[: self._limit]
        return SimpleNamespace(data=rows)


class MockSupabaseClient:
    def __init__(
        self,
        *,
        sites: list[dict] | None = None,
        localities: list[dict] | None = None,
        analyses: list[dict] | None = None,
        documents: list[dict] | None = None,
        chat_messages: list[dict] | None = None,
    ):
        self.db: dict[str, list[dict]] = {
            "mineral_sites": [dict(s) for s in (sites or [])],
            "mineral_localities": [dict(s) for s in (localities or [])],
            "analyses": [dict(s) for s in (analyses or [])],
            "documents": [dict(s) for s in (documents or [])],
            "chat_messages": [dict(s) for s in (chat_messages or [])],
        }
        self.storage = _MockStorage()
        self._clock = [0]

    def table(self, name: str) -> MockQuery:
        if name not in self.db:
            raise KeyError(f"unknown table {name}")
        return MockQuery(self.db, name, self._clock)
