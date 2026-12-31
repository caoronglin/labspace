"""每日论文聚合：抓取 → 落库 → 按人按天读取。

边界
----
* 本模块只管「数据」，不注册路由；路由在 ``app/main.py`` 里挂载。
* 文献抓取使用独立的 ``literature_sources.search_recent`` 发布日期检索；
  普通文献搜索仍可按相关度排序。

三条硬规矩
----------
1. **不伪造数据**：所有源都失败时返回 ``source="none"``、``count=0``，
   并在 ``attempts`` 里写明每个源的失败原因；库里也不会留下半截条目。
2. **不重复抓取**：同一日期/人/主题保存抓取状态，成功或空结果可缓存；
   明确刷新时重新查源、补充新收录文献，按 DOI/标题去重。
3. **按人隔离**：所有读写都带 ``owner`` 条件，跨用户互不可见。

CLI
---
    python -m app.dailypapers --day 2026-11-10 --topic "植物抗旱" --owner alice

退出码：0 表示抓到数据，1 表示全源失败（便于以后挂 systemd timer 判成败）。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from typing import Any

import httpx

from . import db
from .literature_sources import Paper, search_recent

log = logging.getLogger("labspace.dailypapers")

DEFAULT_LIMIT = 20
MAX_LIMIT = 100
MAX_PAGE_SIZE = 100
SNIPPET_LEN = 300
WINDOW_DAYS = 7


def today_in_lab() -> date:
    return datetime.now(ZoneInfo("Asia/Shanghai")).date()


def _window(day: date) -> dict[str, str]:
    return {"windowStart": (day - timedelta(days=WINDOW_DAYS - 1)).isoformat(), "windowEnd": day.isoformat()}

_SELECT_SQL = (
    "SELECT doi, title, authors, venue, year, abstract, url, pdf_url, citations, source, score, publication_date, paper_key, topic"
    " FROM labspace.daily_papers"
)
_INSERT_SQL = (
    "INSERT INTO labspace.daily_papers"
    " (day, owner, topic, doi, title, authors, venue, year, abstract, url, pdf_url,"
    " citations, source, score, publication_date, paper_key)"
    " VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)"
    " ON CONFLICT DO NOTHING"
)
_FETCH_SQL = (
    "INSERT INTO labspace.daily_paper_fetches (day,owner,topic,status,requested_limit,attempts)"
    " VALUES (%s,%s,%s,%s,%s,%s) ON CONFLICT (day,owner,topic) DO UPDATE SET"
    " status=EXCLUDED.status, requested_limit=EXCLUDED.requested_limit,"
    " attempts=EXCLUDED.attempts, fetched_at=now()"
)


# --------------------------------------------------------------- 数据库访问



def _as_int(value: object, default: int = 0, lo: int | None = None, hi: int | None = None) -> int:
    """安全取整数：脏数据（None/文本/负数）一律回落到默认值并夹在区间内。

    这个文件里的 limit / 计数既可能来自请求参数，也可能来自数据库里被手工改过的行；
    裸 int() 会让一个手改的 URL 或一行脏数据把整个接口打成 500。
    """
    try:
        out = int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        out = default
    if lo is not None and out < lo:
        out = lo
    if hi is not None and out > hi:
        out = hi
    return out


async def _aq(sql: str, params: tuple = ()) -> list[dict[str, Any]]:
    """异步读库（线程池里跑同步 psycopg2）。"""
    return await asyncio.to_thread(db.query, sql, params)


async def _ax(sql: str, params: tuple = ()) -> None:
    """异步写库。"""
    await asyncio.to_thread(db.execute, sql, params)


# --------------------------------------------------------------- 数据转换


def _authors_out(raw: Any) -> list[str]:
    return [a for a in str(raw or "").split(", ") if a]


def _row_out(row: dict[str, Any]) -> dict[str, Any]:
    """库里的一行 → 对外条目（字段名与接口文档一致）。"""
    abstract = str(row.get("abstract") or "")
    return {
        "title": str(row.get("title") or ""),
        "doi": str(row.get("doi") or ""),
        "authors": _authors_out(row.get("authors")),
        "venue": str(row.get("venue") or ""),
        "year": row.get("year"),
        "abstract": abstract,
        "snippet": abstract[:SNIPPET_LEN],
        "url": str(row.get("url") or ""),
        "pdfUrl": str(row.get("pdf_url") or ""),
        "citations": row.get("citations"),
        "source": str(row.get("source") or ""),
        "score": row.get("score"),
        "publishedDate": str(row.get("publication_date") or ""),
        "topic": str(row.get("topic") or ""),
    }


def _paper_out(paper: Paper) -> dict[str, Any]:
    """刚抓到的 Paper → 对外条目（与 _row_out 同构）。"""
    return {
        "title": paper.title,
        "doi": paper.doi,
        "authors": list(paper.authors),
        "venue": paper.venue,
        "year": paper.year,
        "abstract": paper.abstract,
        "snippet": paper.abstract[:SNIPPET_LEN],
        "url": paper.landing_url,
        "pdfUrl": paper.pdf_url,
        "citations": paper.citations,
        "source": paper.source,
        "score": paper.score,
        "publishedDate": paper.publication_date.isoformat() if paper.publication_date else "",
    }


def _paper_row(owner: str, topic: str, day: date, paper: Paper) -> tuple:
    return (
        day,
        owner,
        topic,
        paper.doi or "",
        paper.title,
        ", ".join(paper.authors),
        paper.venue or "",
        paper.year,
        paper.abstract or "",
        paper.landing_url or "",
        paper.pdf_url or "",
        paper.citations,
        paper.source or "",
        paper.score,
        paper.publication_date,
        paper.key(),
    )


def _sources_label(papers: list[dict[str, Any]]) -> str:
    """一批条目的来源标签：单一来源直接给名字，混合来源给 "mixed"。"""
    found = sorted({p.get("source") or "" for p in papers if p.get("source")})
    if not found:
        return "none"
    if len(found) == 1:
        return found[0]
    return "mixed"


# --------------------------------------------------------------- 读写


async def _load_day(owner: str, day: date, topic: str) -> list[dict[str, Any]]:
    """读取某个 (day, owner, topic) 已落库的条目。"""
    return await _aq(
        _SELECT_SQL
        + " WHERE day=%s AND owner=%s AND topic=%s AND paper_key IS NOT NULL"
        + " AND publication_date BETWEEN day - 6 AND day"
        + " ORDER BY publication_date DESC, title, paper_key",
        (day, owner, topic),
    )


async def _count_day(owner: str, day: date, topic: str) -> int:
    sql = "SELECT count(DISTINCT paper_key) AS n FROM labspace.daily_papers WHERE day=%s AND owner=%s AND paper_key IS NOT NULL AND publication_date BETWEEN day - 6 AND day"
    params: tuple = (day, owner)
    if topic:
        sql += " AND topic=%s"
        params = (day, owner, topic)
    rows = await _aq(sql, params)
    return _as_int(rows[0].get("n")) if rows and rows[0].get("n") is not None else 0


async def _store_day(owner: str, day: date, topic: str, papers: list[Paper], status: str, limit: int, attempts: list[dict[str, str]]) -> None:
    """Publish the verified batch and its status together, leaving legacy rows intact."""
    batch: list[tuple[str, tuple]] = []
    for paper in papers:
        if not paper.title or not paper.publication_date:
            continue
        # If an old relevance-only row has the exact same identity, enrich only
        # after verifying the actual date; don't discard previously saved records.
        batch.append((
            "UPDATE labspace.daily_papers AS old SET publication_date=%s,paper_key=%s "
            "WHERE day=%s AND owner=%s AND topic=%s AND doi=%s AND title=%s AND paper_key IS NULL "
            "AND NOT EXISTS (SELECT 1 FROM labspace.daily_papers AS verified "
            "WHERE verified.day=old.day AND verified.owner=old.owner AND verified.topic=old.topic AND verified.paper_key=%s)",
            (paper.publication_date,paper.key(),day,owner,topic,paper.doi or "",paper.title,paper.key()),
        ))
        batch.append((_INSERT_SQL, _paper_row(owner, topic, day, paper)))
    batch.append((_FETCH_SQL,(day, owner, topic, status, limit, json.dumps(attempts, ensure_ascii=False))))
    await asyncio.to_thread(db.execute_many, batch)


async def _fetch_state(owner: str, day: date, topic: str) -> list[dict[str, Any]]:
    sql = "SELECT topic,status,requested_limit,attempts,fetched_at FROM labspace.daily_paper_fetches WHERE day=%s AND owner=%s"
    params: tuple = (day,owner)
    if topic:
        sql += " AND topic=%s"
        params += (topic,)
    return await _aq(sql+" ORDER BY topic",params)


def _attempts(rows: list[dict[str, Any]]) -> list[dict[str,str]]:
    out: list[dict[str,str]] = []
    for row in rows:
        try:
            attempts = json.loads(row.get("attempts") or "[]")
        except (TypeError,ValueError):
            continue
        out.extend(a for a in attempts if isinstance(a,dict) and "source" in a and "status" in a)
    return out


def _status(rows: list[dict[str,Any]], papers: list[dict[str,Any]]) -> str:
    states = {row.get("status") for row in rows}
    if "failed" in states:
        return "partial" if papers or states & {"ok","empty"} else "failed"
    return "ok" if papers else "empty" if states else "not_fetched"


# --------------------------------------------------------------- 服务函数


async def build_daily(
    owner: str,
    topic: str,
    day: date,
    limit: int = DEFAULT_LIMIT,
    *,
    client: httpx.AsyncClient | None = None,
    force: bool = False,
) -> dict[str, Any]:
    """抓取某天某主题的论文并落库。

    已有数据时直接读库返回（``cached=True``），不重复抓取。
    全源失败时返回 ``source="none"``、``count=0``，失败原因写在 ``attempts`` 里。

    ``client`` 只为测试（注入 MockTransport）保留；线上留空走默认客户端。
    """
    owner = (owner or "").strip()
    topic = (topic or "").strip()
    limit = _as_int(limit, DEFAULT_LIMIT, lo=1, hi=MAX_LIMIT)
    if not owner:
        raise ValueError("owner 不能为空")
    if not topic:
        return {
            "day": day.isoformat(),
            "topic": topic,
            "source": "none",
            "count": 0,
            "papers": [],
            "attempts": [{"source": "-", "status": "empty topic"}],
            "cached": False,
            "status":"not_fetched",
            **_window(day),
        }

    cached_rows = await _load_day(owner, day, topic)
    states = await _fetch_state(owner,day,topic)
    if not force and states and states[0].get("status") in {"ok","empty"} and _as_int(states[0].get("requested_limit")) >= limit:
        papers = [_row_out(row) for row in cached_rows]
        return {
            "day": day.isoformat(),
            "topic": topic,
            "source": _sources_label(papers),
            "count": len(papers),
            "papers": papers,
            "attempts": _attempts(states),
            "cached": True,
            "status":"ok" if papers else "empty",
            **_window(day),
        }

    start=day-timedelta(days=WINDOW_DAYS-1)
    result = await search_recent(topic, min(MAX_LIMIT,limit*3), start, day, client=client)
    verified=[p for p in result.papers if p.publication_date and start<=p.publication_date<=day]
    # Do not deliver the same DOI/title again on successive daily digests of a topic.
    seen_rows=await _aq(
        "SELECT DISTINCT paper_key FROM labspace.daily_papers WHERE owner=%s AND topic=%s AND day<%s AND day>=%s AND paper_key IS NOT NULL",
        (owner,topic,day,start),
    )
    seen={r.get("paper_key") for r in seen_rows}|{r.get("paper_key") for r in cached_rows}
    chosen=[]
    for paper in sorted(verified,key=lambda p:(p.publication_date or date.min,p.key()),reverse=True):
        if paper.key() not in seen and len(chosen)+len(cached_rows)<limit:
            chosen.append(paper)
            seen.add(paper.key())
    attempts=result.attempts or [{"source":"-","status":"error: no source response"}]
    healthy=any(a["status"]=="empty" or a["status"].startswith("ok:") for a in attempts)
    state="ok" if chosen or (cached_rows and healthy) else "empty" if healthy else "failed"
    await _store_day(owner,day,topic,chosen,state,limit,attempts)
    papers=[_row_out(row) for row in await _load_day(owner,day,topic)]
    return {
        "day": day.isoformat(),
        "topic": topic,
        "source": _sources_label(papers),
        "count": len(papers),
        "papers": papers,
        "attempts": attempts,
        "cached": False,
        "status": "partial" if state=="failed" and papers else state,
        **_window(day),
    }


async def list_daily(
    owner: str,
    day: date,
    topic: str = "",
    page: int = 1,
    page_size: int = DEFAULT_LIMIT,
) -> dict[str, Any]:
    """按人读取某天的论文；``topic`` 为空时返回当天全部主题。"""
    owner = (owner or "").strip()
    if not owner:
        raise ValueError("owner 不能为空")
    topic = (topic or "").strip()
    page = _as_int(page, 1, lo=1)
    page_size = _as_int(page_size, DEFAULT_LIMIT, lo=1, hi=MAX_PAGE_SIZE)
    offset = (page - 1) * page_size

    total = await _count_day(owner, day, topic)
    sql = _SELECT_SQL.replace("SELECT ", "SELECT DISTINCT ON (paper_key) ",1) + " WHERE day=%s AND owner=%s AND paper_key IS NOT NULL AND publication_date BETWEEN day - 6 AND day"
    params: tuple = (day, owner)
    if topic:
        sql += " AND topic=%s"
        params = (day, owner, topic)
    sql="SELECT * FROM ("+sql+" ORDER BY paper_key, publication_date DESC, topic, title) AS unique_papers ORDER BY publication_date DESC, title, paper_key LIMIT %s OFFSET %s"
    rows = await _aq(sql, (*params, page_size, offset))

    papers = [_row_out(row) for row in rows]
    states=await _fetch_state(owner,day,topic)
    return {
        "day": day.isoformat(),
        "topic": topic,
        "source": _sources_label(papers),
        "sources": sorted({p["source"] for p in papers if p["source"]}),
        "count": len(papers),
        "total": total,
        "page": page,
        "pageSize": page_size,
        "papers": papers,
        "status": _status(states,papers),
        "attempts": _attempts(states),
        **_window(day),
    }


# --------------------------------------------------------------- CLI


def _day_arg(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"--day 需要 YYYY-MM-DD 格式：{value}") from exc


def main(argv: list[str] | None = None) -> int:
    """CLI 入口：抓取并落库某一天的论文，打印 JSON 摘要。"""
    parser = argparse.ArgumentParser(
        prog="python -m app.dailypapers",
        description="抓取并落库某一天的论文（按人 + 主题）",
    )
    parser.add_argument("--day", type=_day_arg, default=today_in_lab(), help="YYYY-MM-DD，默认实验室今天")
    parser.add_argument("--topic", required=True, help="检索主题，例如 植物抗旱")
    parser.add_argument("--owner", required=True, help="账号（决定数据归属与可见范围）")
    parser.add_argument("--limit", type=int, default=DEFAULT_LIMIT, help=f"抓取条数，默认 {DEFAULT_LIMIT}")
    args = parser.parse_args(argv)

    result = asyncio.run(build_daily(args.owner, args.topic, args.day, args.limit))
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result.get("status") in {"ok","empty"} else 1


if __name__ == "__main__":
    raise SystemExit(main())


# ------------------------------------------------------------------ 自主订阅

async def list_subs(owner: str) -> list[dict[str, Any]]:
    """某人的每日论文订阅。"""
    rows = await _aq(
        "SELECT topic, limit_n, enabled, created_at, updated_at, last_run, "
        "last_count, last_error FROM labspace.daily_paper_subs "
        "WHERE owner=%s ORDER BY created_at",
        (owner,),
    )
    return [
        {
            "topic": str(r.get("topic") or ""),
            "limit": _as_int(r.get("limit_n"), 10, lo=1, hi=50),
            "enabled": bool(r.get("enabled")),
            "createdAt": str(r.get("created_at") or ""),
            "updatedAt": str(r.get("updated_at") or ""),
            "lastRun": str(r.get("last_run") or ""),
            "lastCount": _as_int(r.get("last_count")),
            "lastError": str(r.get("last_error") or ""),
        }
        for r in rows
    ]


async def upsert_sub(owner: str, topic: str, limit: int, enabled: bool) -> dict[str, Any]:
    """新增/修改一条订阅（同一 owner+topic 只有一条）。"""
    await _ax(
        "INSERT INTO labspace.daily_paper_subs (owner, topic, limit_n, enabled) "
        "VALUES (%s,%s,%s,%s) "
        "ON CONFLICT (owner, topic) DO UPDATE SET limit_n=EXCLUDED.limit_n, "
        "enabled=EXCLUDED.enabled, updated_at=now()",
        (owner, topic, limit, enabled),
    )
    return {"topic": topic, "limit": limit, "enabled": enabled}


async def delete_sub(owner: str, topic: str) -> None:
    await _ax(
        "DELETE FROM labspace.daily_paper_subs WHERE owner=%s AND topic=%s",
        (owner, topic),
    )


async def run_subs(owner: str | None = None) -> dict[str, Any]:
    """跑一遍订阅（每日维护调用；也可由用户点「立即抓取」触发）。

    owner 为空表示所有订阅者。逐条独立处理：一条失败不影响其它条，
    失败原因记在 last_error，界面上能直接看到是哪条出的问题。
    """
    where = "WHERE enabled" if owner is None else "WHERE enabled AND owner=%s"
    params: tuple = () if owner is None else (owner,)
    subs = await _aq(
        f"SELECT owner, topic, limit_n FROM labspace.daily_paper_subs {where}",  # noqa: S608
        params,
    )
    done = 0
    failed = 0
    today = today_in_lab()
    for sub in subs:
        sub_owner = str(sub.get("owner") or "")
        topic = str(sub.get("topic") or "")
        limit = _as_int(sub.get("limit_n"), 10, lo=1, hi=50)
        try:
            result = await build_daily(sub_owner, topic, today, limit, force=True)
            count = _as_int(result.get("count"))
            status=result.get("status")
            if status in {"failed","partial"}:
                raise RuntimeError("文献源不可用："+"；".join(f"{a['source']} {a['status']}" for a in result.get("attempts",[])))
            await _ax(
                "UPDATE labspace.daily_paper_subs SET last_run=now(), last_count=%s, "
                "last_error='' WHERE owner=%s AND topic=%s",
                (count, sub_owner, topic),
            )
            done += 1
        except Exception as exc:  # noqa: BLE001 - 单条失败不能中断整批
            failed += 1
            await _ax(
                "UPDATE labspace.daily_paper_subs SET last_run=now(), "
                "last_error=%s WHERE owner=%s AND topic=%s",
                (f"{type(exc).__name__}: {exc}"[:300], sub_owner, topic),
            )
    return {"ok": failed == 0, "total": len(subs), "done": done, "failed": failed}
