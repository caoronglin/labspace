import os
os.environ.setdefault("SSH_GATEWAY_DB_DSN","postgresql://test:test@127.0.0.1/test")
os.environ.setdefault("SSH_GATEWAY_SECRET_KEY","MDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDA=")
from types import SimpleNamespace
import asyncio
import hmac
import pytest
import asyncssh
from app.sshgw import slurm

class SchedulerFixture(asyncssh.SSHServer):
    def begin_auth(self,username):return True
    def password_auth_supported(self):return True
    def validate_password(self,username,password):return username=="tester" and hmac.compare_digest(password,"local-fixture-only")

@pytest.mark.asyncio
async def test_actual_isolated_ssh_commands_and_ownership():
    calls=[]
    async def dispatch(process):
        cmd=process.command;calls.append(cmd)
        if cmd=="id -un":process.stdout.write("tester\n")
        elif cmd==slurm.QUEUE_COMMAND:
            process.stdout.write("42|tester|RUNNING|1:20|1:00:00|1|4|standard|fixture|name\n43|someone_else|PENDING|0|1:00|1|1|private|other user's private title\n")
        elif cmd.startswith("env LC_ALL=C sacct "):
            assert "--user=tester" in cmd and "--local" in cmd
            process.stdout.write("41|tester|COMPLETED|00:02:00|1:00|1|4|standard|0:0|cpu=4,gres/gpu=1|completed\n")
        else:
            process.exit(127);return
        process.exit(0)
    listener=await asyncssh.create_server(SchedulerFixture,"127.0.0.1",0,server_host_keys=[asyncssh.generate_private_key("ssh-ed25519")],process_factory=dispatch)
    port=listener.sockets[0].getsockname()[1]
    try:
        # Only the disposable loopback fixture bypasses host key persistence; the
        # existing Manager validates real host keys before creating a session.
        async with asyncssh.connect("127.0.0.1",port=port,username="tester",password="local-fixture-only",known_hosts=None) as conn:
            session=SimpleNamespace(connection=conn,slurm_lock=asyncio.Lock(),slurm_cache=None,slurm_cached_at=0.)
            result=await slurm.snapshot(session)
            assert result["queueStatus"]=="ok" and result["accountingStatus"]=="ok",result
            assert result["partial"] and [j["id"] for j in result["jobs"]]==["42"]
            assert result["jobs"][0]["name"]=="fixture|name"
            assert result["history"][0]["allocatedResources"]=="cpu=4,gres/gpu=1"
            second=await slurm.snapshot(session)
            assert second["cached"] and len(calls)==3
    finally:listener.close();await listener.wait_closed()

@pytest.mark.asyncio
async def test_missing_scheduler_and_unverified_account():
    session=SimpleNamespace(connection=None,slurm_lock=asyncio.Lock(),slurm_cache=None,slurm_cached_at=0.)
    calls=[]
    async def absent(_,cmd):
        calls.append(cmd)
        return ("ok","tester\n") if cmd=="id -un" else ("unsupported","")
    out=await slurm.snapshot(session,absent)
    assert out["queueStatus"]=="unsupported" and out["accountingStatus"]=="not_checked" and len(calls)==2
    session.slurm_cache=None
    async def bad(_,cmd):
        calls.append(cmd)
        return "ok","untrusted;value"
    out=await slurm.snapshot(session,bad)
    assert out["queueStatus"]=="unavailable" and "account" not in out and calls[-1]=="id -un" and len(calls)==3
    jobs,truncated,other,bad_rows=slurm.parse("\n".join(f"{i}|tester|PENDING|0|10|1|2|p|fixture" for i in range(600)),"tester")
    assert len(jobs)==500 and truncated
