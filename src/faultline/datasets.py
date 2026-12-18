"""Datasets and experiments: turn traces into test cases, run new versions, compare scores.

A *dataset* is a named list of items (``input``, optional ``expected`` output, metadata),
added by hand, imported from JSONL, or copied from a recorded trace. An *experiment* runs a
task over every item, scores each output with evaluators (see ``faultline.evaluators``),
and stores per-item results so two experiments can be compared item by item.

Functions here take a DB-API connection and use SQL that works on SQLite and PostgreSQL.
Use them through ``SQLiteStore`` / ``PostgreSQLStore`` or ``faultline.run_experiment``.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

from faultline.tenant import current_workspace_id
from faultline.types import (
    JsonObject,
    JsonValue,
    dumps_json,
    loads_json,
    new_id,
    redact_text,
    safe_json,
    utc_now,
)

UNSET = object()
_MISSING = UNSET


def create_dataset(
    conn: Any,
    name: str,
    description: str | None = None,
    metadata: JsonObject | None = None,
    exist_ok: bool = False,
) -> JsonObject:
    ws = current_workspace_id()
    name = (name or "").strip()
    if not name:
        raise ValueError("dataset name is required")
    if "/" in name:
        raise ValueError("dataset names cannot contain '/'")
    existing = _dataset_row(conn, name)
    if existing is not None:
        if not exist_ok:
            raise ValueError(f"dataset already exists: {name}")
        return _dataset_to_json(conn, existing)
    now = utc_now()
    dataset_id = new_id("ds")
    conn.execute(
        """
        insert into datasets (workspace_id, dataset_id, name, description, created_at, updated_at, metadata_json)
        values (?, ?, ?, ?, ?, ?, ?)
        """,
        (ws, dataset_id, name, description, now, now, dumps_json(metadata or {})),
    )
    return _dataset_to_json(conn, _dataset_row(conn, dataset_id))


def list_datasets(conn: Any) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        "select * from datasets where workspace_id = ? order by updated_at desc",
        (ws,),
    ).fetchall()
    return [_dataset_to_json(conn, row) for row in rows]


def get_dataset(
    conn: Any, ref: str, include_items: bool = True, limit: int | None = 5000, offset: int = 0
) -> JsonObject | None:
    """A dataset with a page of its items (``limit=None`` returns all of them; ``item_count`` is the total)."""
    row = _dataset_row(conn, ref)
    if row is None:
        return None
    data = _dataset_to_json(conn, row)
    if include_items:
        items_json: list[JsonValue] = []
        items_json.extend(list_dataset_items(conn, str(row["dataset_id"]), limit, offset))
        data["items"] = items_json
    return data


def delete_dataset(conn: Any, ref: str) -> bool:
    ws = current_workspace_id()
    row = _dataset_row(conn, ref)
    if row is None:
        return False
    dataset_id = row["dataset_id"]
    conn.execute(
        "delete from experiment_results where workspace_id = ? and experiment_id in (select experiment_id from "
        "experiments where workspace_id = ? and dataset_id = ?)",
        (ws, ws, dataset_id),
    )
    conn.execute("delete from experiments where workspace_id = ? and dataset_id = ?", (ws, dataset_id))
    conn.execute("delete from dataset_items where workspace_id = ? and dataset_id = ?", (ws, dataset_id))
    conn.execute("delete from datasets where workspace_id = ? and dataset_id = ?", (ws, dataset_id))
    return True


def list_dataset_items(conn: Any, dataset_id: str, limit: int | None = 5000, offset: int = 0) -> list[JsonObject]:
    ws = current_workspace_id()
    query = "select * from dataset_items where workspace_id = ? and dataset_id = ? order by created_at asc, item_id asc"
    offset = max(int(offset), 0)
    if limit is None:
        rows = conn.execute(query, (ws, dataset_id)).fetchall()[offset:]
    else:
        rows = conn.execute(f"{query} limit ? offset ?", (ws, dataset_id, max(int(limit), 1), offset)).fetchall()
    return [_item_to_json(row) for row in rows]


def add_dataset_items(conn: Any, ref: str, items: list[JsonObject]) -> list[JsonObject]:
    ws = current_workspace_id()
    row = _dataset_row(conn, ref)
    if row is None:
        raise KeyError(f"dataset not found: {ref}")
    dataset_id = str(row["dataset_id"])
    now = utc_now()
    created: list[JsonObject] = []
    for item in items:
        if not isinstance(item, dict) or "input" not in item:
            raise ValueError("each dataset item needs an 'input'")
        item_id = str(item.get("item_id") or item.get("id") or new_id("item"))
        owner = conn.execute(
            "select dataset_id from dataset_items where workspace_id = ? and item_id = ?",
            (ws, item_id),
        ).fetchone()
        if owner is not None and owner["dataset_id"] != dataset_id:
            item_id = new_id("item")
        values = (
            dataset_id,
            dumps_json(item.get("input")),
            dumps_json(item.get("expected")) if item.get("expected") is not None else None,
            dumps_json(item.get("metadata") if isinstance(item.get("metadata"), dict) else {}),
            _str(item.get("source_trace_id")),
            _str(item.get("source_span_id")),
        )
        conn.execute(
            """
            insert into dataset_items
            (workspace_id, item_id, dataset_id, input_json, expected_json, metadata_json, source_trace_id,
                source_span_id, created_at)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?)
            on conflict(workspace_id, item_id) do update set
              input_json = excluded.input_json,
              expected_json = excluded.expected_json,
              metadata_json = excluded.metadata_json,
              source_trace_id = excluded.source_trace_id,
              source_span_id = excluded.source_span_id
            """,
            (ws, item_id, *values, now),
        )
        created.append({"item_id": item_id, "dataset_id": dataset_id})
    conn.execute(
        "update datasets set updated_at = ? where workspace_id = ? and dataset_id = ?",
        (now, ws, dataset_id),
    )
    return created


def add_trace_to_dataset(
    conn: Any,
    ref: str,
    trace_id: str,
    span_id: str | None = None,
    expected: object = UNSET,
    metadata: JsonObject | None = None,
) -> JsonObject:
    """Copy a trace's (or one span's) input into a dataset item."""
    ws = current_workspace_id()
    if span_id:
        source = conn.execute(
            "select input_json, output_json, name, event_type from spans where workspace_id = ? and trace_id = ? and "
            "span_id = ?",
            (ws, trace_id, span_id),
        ).fetchone()
        label = (source["name"] or source["event_type"]) if source is not None else None
    else:
        source = conn.execute(
            "select input_json, output_json, workflow_name from workflow_runs where workspace_id = ? and trace_id = ?",
            (ws, trace_id),
        ).fetchone()
        label = source["workflow_name"] if source is not None else None
    if source is None:
        raise KeyError(f"trace not found: {trace_id}" if not span_id else f"span not found: {span_id}")
    input_value = loads_json(source["input_json"])
    if input_value is None:
        raise ValueError("the trace has no recorded input (content capture may be disabled)")
    expected_value = loads_json(source["output_json"]) if expected is UNSET else safe_json(expected)
    item_metadata: JsonObject = {"source": "trace", "trace_name": _str(label), **(metadata or {})}
    item_payload: JsonObject = {
        "input": input_value,
        "expected": expected_value,
        "metadata": item_metadata,
        "source_trace_id": trace_id,
        "source_span_id": span_id,
    }
    created = add_dataset_items(conn, ref, [item_payload])
    return {**created[0], "input": input_value, "expected": expected_value}


def delete_dataset_item(conn: Any, ref: str, item_id: str) -> bool:
    ws = current_workspace_id()
    row = _dataset_row(conn, ref)
    if row is None:
        return False
    cursor = conn.execute(
        "delete from dataset_items where workspace_id = ? and dataset_id = ? and item_id = ?",
        (ws, row["dataset_id"], item_id),
    )
    return (cursor.rowcount or 0) > 0


def inline_item_id(input_value: JsonValue) -> str:
    """A stable id for items passed as plain dicts, so experiments over the same inputs compare."""
    digest = hashlib.sha1(json.dumps(input_value, sort_keys=True, default=str).encode("utf-8")).hexdigest()
    return f"item_{digest[:16]}"


# -- experiments ---------------------------------------------------------------


def save_experiment(conn: Any, payload: JsonObject) -> JsonObject:
    """Create or update an experiment and upsert any results it carries."""
    ws = current_workspace_id()
    experiment_id = str(payload.get("experiment_id") or new_id("exp"))
    name = _str(payload.get("name")) or experiment_id
    dataset_id = _str(payload.get("dataset_id"))
    dataset_name = _str(payload.get("dataset_name"))
    dataset_ref = _str(payload.get("dataset"))
    if dataset_ref and not dataset_id:
        row = _dataset_row(conn, dataset_ref)
        if row is not None:
            dataset_id, dataset_name = str(row["dataset_id"]), str(row["name"])
        else:
            dataset_name = dataset_name or dataset_ref
    now = utc_now()
    existing = conn.execute(
        "select started_at from experiments where workspace_id = ? and experiment_id = ?",
        (ws, experiment_id),
    ).fetchone()
    started_at = str(payload.get("started_at") or (existing["started_at"] if existing is not None else now))
    status = str(payload.get("status") or "running")
    raw_results = payload.get("results")
    if isinstance(raw_results, list):
        for result in raw_results:
            if isinstance(result, dict):
                _upsert_result(conn, experiment_id, result)
    summary = _summarize_results(_result_rows(conn, experiment_id))
    conn.execute(
        """
        insert into experiments
        (workspace_id, experiment_id, dataset_id, dataset_name, name, description, status, started_at, ended_at,
         evaluators_json, summary_json, metadata_json)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(workspace_id, experiment_id) do update set
          dataset_id = coalesce(excluded.dataset_id, experiments.dataset_id),
          dataset_name = coalesce(excluded.dataset_name, experiments.dataset_name),
          name = excluded.name,
          description = coalesce(excluded.description, experiments.description),
          status = excluded.status,
          ended_at = coalesce(excluded.ended_at, experiments.ended_at),
          evaluators_json = excluded.evaluators_json,
          summary_json = excluded.summary_json,
          metadata_json = excluded.metadata_json
        """,
        (
            ws,
            experiment_id,
            dataset_id,
            dataset_name,
            name,
            _str(payload.get("description")),
            status,
            started_at,
            _str(payload.get("ended_at")),
            dumps_json(payload.get("evaluators") or []),
            dumps_json(summary),
            dumps_json(payload.get("metadata") if isinstance(payload.get("metadata"), dict) else {}),
        ),
    )
    return {"experiment_id": experiment_id, "status": status, "summary": summary}


def list_experiments(conn: Any, dataset: str | None = None, limit: int = 100) -> list[JsonObject]:
    ws = current_workspace_id()
    params: list[Any] = [ws]
    clause = "where e.workspace_id = ?"
    if dataset:
        row = _dataset_row(conn, dataset)
        clause = "where e.workspace_id = ? and (e.dataset_id = ? or e.dataset_name = ?)"
        params.extend([row["dataset_id"] if row is not None else dataset, dataset])
    rows = conn.execute(
        f"""
        select e.*,
          (select coalesce(sum(c.estimated_cost), 0) from cost_records c
             where c.workspace_id = e.workspace_id and c.trace_id in (select r.trace_id
                 from experiment_results r where r.workspace_id = e.workspace_id and r.experiment_id =
                     e.experiment_id)) as total_cost,
          (select coalesce(sum(c.total_tokens), 0) from cost_records c
             where c.workspace_id = e.workspace_id and c.trace_id in (select r.trace_id
                 from experiment_results r where r.workspace_id = e.workspace_id and r.experiment_id =
                     e.experiment_id)) as total_tokens
        from experiments e
        {clause}
        order by e.started_at desc
        limit ?
        """,
        (*params, max(min(int(limit), 1000), 1)),
    ).fetchall()
    return [_experiment_to_json(row) for row in rows]


def get_experiment(conn: Any, experiment_id: str) -> JsonObject | None:
    ws = current_workspace_id()
    row = conn.execute(
        """
        select e.*,
          (select coalesce(sum(c.estimated_cost), 0) from cost_records c
             where c.workspace_id = e.workspace_id and c.trace_id in (select r.trace_id
                 from experiment_results r where r.workspace_id = e.workspace_id and r.experiment_id =
                     e.experiment_id)) as total_cost,
          (select coalesce(sum(c.total_tokens), 0) from cost_records c
             where c.workspace_id = e.workspace_id and c.trace_id in (select r.trace_id
                 from experiment_results r where r.workspace_id = e.workspace_id and r.experiment_id =
                     e.experiment_id)) as total_tokens
        from experiments e where e.workspace_id = ? and e.experiment_id = ?
        """,
        (ws, experiment_id),
    ).fetchone()
    if row is None:
        return None
    data = _experiment_to_json(row)
    costs = {
        str(item["trace_id"]): item
        for item in conn.execute(
            """
            select trace_id, coalesce(sum(estimated_cost), 0) as cost, coalesce(sum(total_tokens), 0) as tokens
            from cost_records
            where workspace_id = ? and trace_id in (select trace_id from experiment_results
                where workspace_id = ? and experiment_id = ?)
            group by trace_id
            """,
            (ws, ws, experiment_id),
        ).fetchall()
    }
    results: list[JsonValue] = []
    for result in _result_rows(conn, experiment_id):
        cost = costs.get(str(result["trace_id"]))
        result["estimated_cost"] = float(cost["cost"]) if cost is not None else 0.0
        result["total_tokens"] = int(cost["tokens"]) if cost is not None else 0
        results.append(result)
    data["results"] = results
    return data


def delete_experiment(conn: Any, experiment_id: str) -> bool:
    ws = current_workspace_id()
    conn.execute(
        "delete from experiment_results where workspace_id = ? and experiment_id = ?",
        (ws, experiment_id),
    )
    cursor = conn.execute("delete from experiments where workspace_id = ? and experiment_id = ?", (ws, experiment_id))
    return (cursor.rowcount or 0) > 0


def compare_experiments(conn: Any, base_id: str, candidate_id: str) -> JsonObject | None:
    """Item-by-item comparison. An item regresses when it newly errors, newly fails an
    evaluator, or its mean score drops; it improves in the opposite cases."""
    base = get_experiment(conn, base_id)
    candidate = get_experiment(conn, candidate_id)
    if base is None or candidate is None:
        return None
    raw_base_results = base.get("results")
    raw_cand_results = candidate.get("results")
    base_items: dict[str, JsonObject] = {
        str(item["item_id"]): item
        for item in (raw_base_results if isinstance(raw_base_results, list) else [])
        if isinstance(item, dict) and "item_id" in item
    }
    candidate_items: dict[str, JsonObject] = {
        str(item["item_id"]): item
        for item in (raw_cand_results if isinstance(raw_cand_results, list) else [])
        if isinstance(item, dict) and "item_id" in item
    }
    rows: list[JsonObject] = []
    counts: dict[str, int] = {
        "improved": 0,
        "regressed": 0,
        "unchanged": 0,
        "added": 0,
        "removed": 0,
    }
    for item_id in list(dict.fromkeys([*base_items, *candidate_items])):
        left, right = base_items.get(item_id), candidate_items.get(item_id)
        if left is None:
            change = "added"
        elif right is None:
            change = "removed"
        else:
            change = _item_change(left, right)
        counts[change] += 1
        source: JsonObject = right if right is not None else (left if left is not None else {})
        rows.append(
            {
                "item_id": item_id,
                "input": source.get("input"),
                "expected": source.get("expected"),
                "change": change,
                "base": _compact_result(left),
                "candidate": _compact_result(right),
            }
        )
    order = {"regressed": 0, "improved": 1, "added": 2, "removed": 3, "unchanged": 4}
    rows.sort(key=lambda row: order[str(row["change"])])
    base_summary = _as_dict(base.get("summary"))
    candidate_summary = _as_dict(candidate.get("summary"))
    base_scores = _as_dict(base_summary.get("scores"))
    candidate_scores = _as_dict(candidate_summary.get("scores"))
    deltas: JsonObject = {}
    for name in dict.fromkeys([*base_scores, *candidate_scores]):
        left_mean = _num(_as_dict(base_scores.get(name)).get("mean"))
        right_mean = _num(_as_dict(candidate_scores.get(name)).get("mean"))
        deltas[name] = {
            "base": left_mean,
            "candidate": right_mean,
            "delta": (right_mean - left_mean) if left_mean is not None and right_mean is not None else None,
        }
    counts_json: JsonObject = {key: value for key, value in counts.items()}
    items_json: list[JsonValue] = []
    items_json.extend(rows)
    return {
        "base": {key: value for key, value in base.items() if key != "results"},
        "candidate": {key: value for key, value in candidate.items() if key != "results"},
        "score_deltas": deltas,
        "cost_delta": (_num(candidate.get("total_cost")) or 0.0) - (_num(base.get("total_cost")) or 0.0),
        "latency_delta_ms": _delta(base_summary.get("avg_latency_ms"), candidate_summary.get("avg_latency_ms")),
        "counts": counts_json,
        "items": items_json,
    }


# -- helpers ---------------------------------------------------------------------


def _dataset_row(conn: Any, ref: str) -> Any:
    ws = current_workspace_id()
    return conn.execute(
        "select * from datasets where workspace_id = ? and (dataset_id = ? or name = ?)",
        (ws, ref, ref),
    ).fetchone()


def _dataset_to_json(conn: Any, row: Any) -> JsonObject:
    ws = current_workspace_id()
    counts = conn.execute(
        """
        select
          (select count(*) from dataset_items where workspace_id = ? and dataset_id = ?) as item_count,
          (select count(*) from experiments where workspace_id = ? and dataset_id = ?) as experiment_count,
          (select max(started_at) from experiments where workspace_id = ? and dataset_id = ?) as last_experiment_at
        """,
        (ws, row["dataset_id"], ws, row["dataset_id"], ws, row["dataset_id"]),
    ).fetchone()
    return {
        "dataset_id": row["dataset_id"],
        "name": row["name"],
        "description": row["description"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "metadata": loads_json(row["metadata_json"]) or {},
        "item_count": int(counts["item_count"] or 0),
        "experiment_count": int(counts["experiment_count"] or 0),
        "last_experiment_at": counts["last_experiment_at"],
    }


def _item_to_json(row: Any) -> JsonObject:
    return {
        "item_id": row["item_id"],
        "dataset_id": row["dataset_id"],
        "input": loads_json(row["input_json"]),
        "expected": loads_json(row["expected_json"]),
        "metadata": loads_json(row["metadata_json"]) or {},
        "source_trace_id": row["source_trace_id"],
        "source_span_id": row["source_span_id"],
        "created_at": row["created_at"],
    }


def _upsert_result(conn: Any, experiment_id: str, result: JsonObject) -> None:
    ws = current_workspace_id()
    item_id = str(result.get("item_id") or inline_item_id(result.get("input")))
    result_id = str(result.get("result_id") or f"{experiment_id}:{item_id}")
    raw_scores = result.get("scores")
    scores = [
        score
        for score in (raw_scores if isinstance(raw_scores, list) else [])
        if isinstance(score, dict) and score.get("name")
    ]
    conn.execute(
        """
        insert into experiment_results
        (workspace_id, result_id, experiment_id, item_id, trace_id, status, input_json, expected_json,
            output_json, error_message,
         duration_ms, scores_json, created_at)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(workspace_id, result_id) do update set
          trace_id = excluded.trace_id,
          status = excluded.status,
          input_json = excluded.input_json,
          expected_json = excluded.expected_json,
          output_json = excluded.output_json,
          error_message = excluded.error_message,
          duration_ms = excluded.duration_ms,
          scores_json = excluded.scores_json
        """,
        (
            ws,
            result_id,
            experiment_id,
            item_id,
            _str(result.get("trace_id")),
            "failed" if result.get("error") or result.get("status") == "failed" else "completed",
            dumps_json(result.get("input")),
            dumps_json(result.get("expected")) if result.get("expected") is not None else None,
            dumps_json(result.get("output")),
            redact_text(_str(result.get("error"))),
            _num(result.get("duration_ms")),
            dumps_json(scores),
            str(result.get("created_at") or utc_now()),
        ),
    )


def _result_rows(conn: Any, experiment_id: str) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        "select * from experiment_results where workspace_id = ? and experiment_id = ? order by created_at asc, item_id"
        " asc",
        (ws, experiment_id),
    ).fetchall()
    return [
        {
            "result_id": row["result_id"],
            "item_id": row["item_id"],
            "trace_id": row["trace_id"],
            "status": row["status"],
            "input": loads_json(row["input_json"]),
            "expected": loads_json(row["expected_json"]),
            "output": loads_json(row["output_json"]),
            "error": row["error_message"],
            "duration_ms": row["duration_ms"],
            "scores": loads_json(row["scores_json"]) or [],
            "created_at": row["created_at"],
        }
        for row in rows
    ]


def _summarize_results(results: list[JsonObject]) -> JsonObject:
    values_by_name: dict[str, list[float]] = {}
    passed_by_name: dict[str, list[bool]] = {}
    for result in results:
        raw_scores = result.get("scores")
        if not isinstance(raw_scores, list):
            continue
        for score in raw_scores:
            if not isinstance(score, dict) or "name" not in score:
                continue
            name = str(score["name"])
            values_bucket = values_by_name.setdefault(name, [])
            passed_bucket = passed_by_name.setdefault(name, [])
            score_val = _num(score.get("score"))
            if score_val is not None:
                values_bucket.append(score_val)
            if score.get("passed") is not None:
                passed_bucket.append(bool(score.get("passed")))
    scores: JsonObject = {}
    for name, values in values_by_name.items():
        passes = passed_by_name.get(name, [])
        scores[name] = {
            "mean": sum(values) / len(values) if values else None,
            "min": min(values) if values else None,
            "max": max(values) if values else None,
            "count": len(values),
            "pass_rate": sum(1 for passed in passes if passed) / len(passes) if passes else None,
        }
    durations = [dur for result in results if (dur := _num(result.get("duration_ms"))) is not None]
    errors = sum(1 for result in results if result.get("status") == "failed")
    return {
        "items": len(results),
        "errors": errors,
        "error_rate": errors / len(results) if results else 0.0,
        "avg_latency_ms": sum(durations) / len(durations) if durations else None,
        "scores": scores,
    }


def _experiment_to_json(row: Any) -> JsonObject:
    return {
        "experiment_id": row["experiment_id"],
        "dataset_id": row["dataset_id"],
        "dataset_name": row["dataset_name"],
        "name": row["name"],
        "description": row["description"],
        "status": row["status"],
        "started_at": row["started_at"],
        "ended_at": row["ended_at"],
        "evaluators": loads_json(row["evaluators_json"]) or [],
        "summary": loads_json(row["summary_json"]) or {},
        "metadata": loads_json(row["metadata_json"]) or {},
        "total_cost": float(row["total_cost"] or 0),
        "total_tokens": int(row["total_tokens"] or 0),
    }


def _item_change(left: JsonObject, right: JsonObject) -> str:
    if left.get("status") != right.get("status"):
        return "regressed" if right.get("status") == "failed" else "improved"
    raw_left = left.get("scores")
    raw_right = right.get("scores")
    left_scores: dict[str, JsonObject] = {
        str(score["name"]): score
        for score in (raw_left if isinstance(raw_left, list) else [])
        if isinstance(score, dict) and "name" in score
    }
    right_scores: dict[str, JsonObject] = {
        str(score["name"]): score
        for score in (raw_right if isinstance(raw_right, list) else [])
        if isinstance(score, dict) and "name" in score
    }
    shared = [name for name in left_scores if name in right_scores]
    worse = better = False
    for name in shared:
        before, after = left_scores[name], right_scores[name]
        before_passed = before.get("passed")
        after_passed = after.get("passed")
        if before_passed is not None and after_passed is not None and before_passed != after_passed:
            worse, better = worse or not bool(after_passed), better or bool(after_passed)
        elif (before_score := _num(before.get("score"))) is not None and (
            after_score := _num(after.get("score"))
        ) is not None:
            delta = after_score - before_score
            worse, better = worse or delta < -1e-9, better or delta > 1e-9
    if worse:
        return "regressed"
    return "improved" if better else "unchanged"


def _compact_result(result: JsonObject | None) -> JsonObject | None:
    if result is None:
        return None
    return {
        "status": result.get("status"),
        "output": result.get("output"),
        "error": result.get("error"),
        "trace_id": result.get("trace_id"),
        "duration_ms": result.get("duration_ms"),
        "estimated_cost": result.get("estimated_cost"),
        "scores": result.get("scores"),
    }


def _as_dict(value: object) -> JsonObject:
    return value if isinstance(value, dict) else {}


def _delta(left: object, right: object) -> float | None:
    left_num = _num(left)
    right_num = _num(right)
    if left_num is None or right_num is None:
        return None
    return right_num - left_num


def _str(value: object) -> str | None:
    if value is None:
        return None
    text = str(value)
    return text if text else None


def _num(value: object) -> float | None:
    if value is None or isinstance(value, bool) or not isinstance(value, int | float | str):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None
