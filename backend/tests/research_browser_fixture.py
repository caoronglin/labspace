"""Browser-only disposable fixture. Not imported by the application.
Run with a local isolated DB whose database name includes _fixture.
Never use production auth, file paths or external services.
"""
import os
from uuid import uuid4
import psycopg2
from psycopg2.extensions import parse_dsn
from psycopg2.pool import ThreadedConnectionPool
from fastapi import FastAPI, Header, HTTPException
from app import accounts, db, migrate, labops, workbench, lab_management, datatable, features
from app.research_hub.router import router
from app.security import require_user

dsn=os.environ["LABSPACE_RESEARCH_BROWSER_DSN"]
config=parse_dsn(dsn)
assert config.get("dbname","").endswith("_fixture"), "disposable fixture required"
host=config.get("host","")
assert host in {"127.0.0.1","localhost"} or host.startswith("/tmp/labspace-pg-"), "local fixture required"
prefix="browser-"+uuid4().hex
actors={role:prefix+role for role in ["owner","editor","reviewer","viewer","outsider","manager","teacher"]}
people=[{"id":uid,"name":role,"displayName":role+" fixture"} for role,uid in actors.items()]
conn=psycopg2.connect(dsn)
with conn.cursor() as c:c.execute("CREATE EXTENSION IF NOT EXISTS vector")
conn.commit();migrate.apply(conn);conn.close()
pool=ThreadedConnectionPool(1,12,dsn=dsn)
db.get_pool=lambda:pool
db.execute("UPDATE labspace.platform_features SET enabled=true WHERE name=%s",(features.KEY,))
accounts.directory=lambda:people
# The shared seed table is reused across disposable fixture suites; grant only this synthetic actor.
from app.datatable import extras as seed_extras, store as seed_store
seed_template=seed_extras.ensure_seed_template({"sub":actors["owner"]})
seed_store.add_member(seed_template["workspaceId"],actors["owner"],"editor")
app=FastAPI()
app.include_router(router);app.include_router(labops.router);app.include_router(workbench.router);app.include_router(lab_management.router);app.include_router(datatable.router);app.include_router(features.router)
def identity(x_fixture_actor:str=Header(default="")):
    if x_fixture_actor not in actors:raise HTTPException(401,"fixture identity required")
    return {"sub":actors[x_fixture_actor],"roles":["lab-admin"] if x_fixture_actor=="manager" else ["lab-teacher"] if x_fixture_actor=="teacher" else []}
app.dependency_overrides[require_user]=identity
@app.get("/fixture/people")
def fixture_people():
    return {"actors":actors,"people":people}
