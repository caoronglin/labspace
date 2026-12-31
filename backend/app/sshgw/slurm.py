"""Read-only Slurm snapshots over an already authenticated personal SSH session.

No browser-supplied command, host, username, path or job action is accepted.
Only fixed read commands use this channel. No polling loop or remote mutation.
Official interfaces: https://slurm.schedmd.com/squeue.html and
https://slurm.schedmd.com/sacct.html.
"""
from __future__ import annotations
import asyncio
from datetime import datetime, timedelta, UTC
import re
import shlex
import time
from typing import Any

CACHE_TTL=60
MAX_OUTPUT=512*1024
MAX_ROWS=500
USER=re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$")
JOB=re.compile(r"^[A-Za-z0-9_+\-\[\],%:.]{1,128}$")
PRINTABLE=re.compile(r"[\x00-\x1f\x7f]")
QUEUE_COMMAND="env LC_ALL=C squeue --local --me --noheader --format="+shlex.quote("%i|%u|%T|%M|%l|%D|%C|%P|%j")
ACCOUNT_FORMAT="JobIDRaw,User,State,Elapsed,Timelimit,AllocNodes,AllocCPUS,Partition,ExitCode,AllocTRES,JobName"

class OutputLimit(Exception):
    pass

async def collect(stream:Any, cap:int)->str:
    parts=[];total=0
    while True:
        s=await stream.read(4096)
        if not s:break
        total+=len(s.encode("utf-8","replace"))
        if total>cap:raise OutputLimit()
        parts.append(s)
    return "".join(parts)

async def command(connection:Any,cmd:str)->tuple[str,str]:
    proc=None
    tasks=[]
    try:
        async with asyncio.timeout(9):
            proc=await connection.create_process(cmd,encoding="utf-8",errors="replace")
            tasks=[asyncio.create_task(collect(proc.stdout,MAX_OUTPUT)),asyncio.create_task(collect(proc.stderr,4096))]
            stdout,_=await asyncio.gather(*tasks)
            result=await proc.wait(check=False)
            if result.exit_status==127:return "unsupported",""
            if result.exit_status!=0:return "unavailable",""
            return "ok",stdout
    except (TimeoutError,OutputLimit) as exc:
        return ("truncated" if isinstance(exc,OutputLimit) else "timeout"),""
    except Exception:
        # Remote error strings may contain confidential paths; only show controlled status.
        return "unavailable",""
    finally:
        for task in tasks:
            if not task.done():task.cancel()
        if tasks:await asyncio.gather(*tasks,return_exceptions=True)
        if proc is not None:
            proc.close()

def clean(value:str,max_len=220):
    return PRINTABLE.sub(" ",value).strip()[:max_len]

def parse(text:str,username:str,accounting=False):
    result=[];filtered=0;seen=set();bad_rows=0
    fixed=10 if accounting else 8
    for line in text.splitlines():
        if not line.strip():continue
        row=line.split("|",fixed)
        if len(row)!=fixed+1:bad_rows+=1;continue
        job,user,*rest=map(str.strip,row)
        if user!=username:
            filtered+=1;continue
        if not JOB.fullmatch(job):bad_rows+=1;continue
        if job in seen:continue
        seen.add(job)
        if accounting:
            state,elapsed,limit,nodes,cpus,partition,exit_code,tres,name=rest
        else:
            state,elapsed,limit,nodes,cpus,partition,name=rest;exit_code=tres=""
        if len(result)>=MAX_ROWS:return result,True,filtered,bad_rows
        result.append({"id":job,"state":clean(state,60),"elapsed":clean(elapsed,60),"timeLimit":clean(limit,60),
            "nodes":int(nodes) if nodes.isdigit() and len(nodes)<9 else None,
            "cpus":int(cpus) if cpus.isdigit() and len(cpus)<9 else None,"partition":clean(partition,80),
            "exitCode":clean(exit_code,40),"allocatedResources":clean(tres,300),"name":clean(name,220)})
    return result,False,filtered,bad_rows

async def snapshot(session:Any,execute=command):
    async with session.slurm_lock:
        now=time.monotonic()
        if session.slurm_cache is not None and now-session.slurm_cached_at<CACHE_TTL:
            return {**session.slurm_cache,"cached":True,"nextRefreshSeconds":max(0,int(CACHE_TTL-(now-session.slurm_cached_at)))}
        stamp=datetime.now(UTC)
        identity,raw=await execute(session.connection,"id -un")
        username=raw.strip()
        data={"checkedAt":stamp.isoformat(),"cached":False,"nextRefreshSeconds":CACHE_TTL,
              "queueStatus":"unavailable","accountingStatus":"not_checked","jobs":[],"history":[],
              "queueTruncated":False,"historyTruncated":False,"partial":False}
        if identity!="ok" or not USER.fullmatch(username):
            data["message"]="无法核验远端当前账号，未查询调度器。"
        else:
            data["account"]=username
            status,raw=await execute(session.connection,QUEUE_COMMAND)
            data["queueStatus"]=status
            if status=="ok":
                jobs,limited,filtered,bad=parse(raw,username)
                data.update(jobs=jobs,queueTruncated=limited,partial=bool(filtered or bad or limited))
                # Accounting is optional. Restrict it explicitly to the verified
                # username even if the remote login has wider scheduler rights.
                start=(stamp.date()-timedelta(days=7)).isoformat()
                acct="env LC_ALL=C sacct --local --allocations --noheader --parsable2 --starttime="+start+" --user="+shlex.quote(username)+" --format="+shlex.quote(ACCOUNT_FORMAT)
                ac_status,ac_raw=await execute(session.connection,acct)
                data["accountingStatus"]=ac_status;data["historyStartDate"]=start
                if ac_status=="ok":
                    history,limited,filtered,bad=parse(ac_raw,username,accounting=True)
                    data.update(history=history,historyTruncated=limited,partial=data["partial"] or bool(filtered or bad or limited))
                data["message"]="只读作业快照。资源字段表示申请或分配，不是实时利用率或账户配额。"
            elif status=="unsupported":
                data["message"]="此 SSH 会话没有可用的 Slurm squeue 命令，尚未查询作业。"
            else:
                data["message"]="调度器没有返回可用结果；请核对集群连接、命令与权限。"
        session.slurm_cache=data
        session.slurm_cached_at=time.monotonic()
        return data
