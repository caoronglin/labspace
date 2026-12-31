"""Real SQL and versioned migration exercise using CI's disposable PostgreSQL only."""
import os
from datetime import date, timedelta
from uuid import uuid4

import httpx
import psycopg2
import pytest
from psycopg2.pool import ThreadedConnectionPool

from app import db, dailypapers, migrate

DSN = os.environ.get("LABSPACE_DAILY_FIXTURE_DSN")
pytestmark = pytest.mark.skipif(not DSN, reason="requires the dedicated disposable CI database")


@pytest.mark.asyncio
async def test_verified_feed_real_sql(monkeypatch):
    conn=psycopg2.connect(DSN)
    try:
        with conn.cursor() as cur:
            cur.execute("CREATE EXTENSION IF NOT EXISTS vector")
        conn.commit()
        migrate.apply(conn)
    finally:
        conn.close()
    pool=ThreadedConnectionPool(1,4,dsn=DSN)
    monkeypatch.setattr(db,"get_pool",lambda:pool)
    day=date(2026,11,10)
    owner=f"synthetic-{uuid4()}"
    rows=[{"title":"Fresh paper","doi":"10.1000/fresh","publication_year":2026,"publication_date":"2026-11-09"},
          {"title":"Old paper","doi":"10.1000/old","publication_year":2009,"publication_date":"2009-11-09"}]
    def upstream(request):
        if request.url.host=="api.openalex.org":
            return httpx.Response(200,json={"results":rows})
        return httpx.Response(200,json={"message":{"items":[]}} if request.url.host=="api.crossref.org" else {"data":[]})
    try:
        # An old relevance-only row remains physically present but cannot be displayed.
        db.execute("INSERT INTO labspace.daily_papers(day,owner,topic,doi,title,year) VALUES (%s,%s,%s,%s,%s,%s)",(day,owner,"RNA-seq","10.1000/old","Old paper",2009))
        async with httpx.AsyncClient(transport=httpx.MockTransport(upstream)) as client:
            a=await dailypapers.build_daily(owner,"RNA-seq",day,5,client=client)
            assert a["status"]=="ok" and a["count"]==1
            await dailypapers.build_daily(owner,"gene expression",day,5,client=client)
            items=await dailypapers.list_daily(owner,day)
            assert items["total"]==1 and items["papers"][0]["publishedDate"]=="2026-11-09"
            assert (await dailypapers.list_daily(owner+"-another",day))["total"]==0
            tomorrow=await dailypapers.build_daily(owner,"RNA-seq",day+timedelta(days=1),5,client=client)
            assert tomorrow["status"]=="empty" and tomorrow["count"]==0
        assert db.query("SELECT count(*) AS n FROM labspace.daily_papers WHERE owner=%s AND publication_date IS NULL",(owner,))[0]["n"]==1
    finally:
        pool.closeall()
