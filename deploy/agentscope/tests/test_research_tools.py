"""Tool identity is carried by the signed channel, never by model arguments."""
import asyncio
from pathlib import Path
import sys
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from lab_identity import CHANNEL_HEADER, CHANNEL_TOKEN, ASSERTION_HEADER, mint_user_assertion
from lab_portal import PortalClient
from lab_mcp_server import lab_research_search, lab_research_record

def test_research_tools_are_scoped_read_only(monkeypatch):
    calls=[]
    async def fake(self,method,url,**kw):
        calls.append((method,url,kw['user_id'],kw.get('params')))
        if kw['user_id']=='outsider':
            return {'error':'Forbidden'}
        return {'data':{'hits':[{'title':'Owned data'}],'title':'Record','payload':{'summary':'visible'},'private_extra':'omit'}}
    monkeypatch.setattr(PortalClient,'_request',fake)
    def context(user):
        return SimpleNamespace(headers={CHANNEL_HEADER:CHANNEL_TOKEN,ASSERTION_HEADER:mint_user_assertion(user)})
    async def run():
        await lab_research_search(q='test',limit=12,ctx=None)
        await lab_research_record(project_id='fixture',object_id='abc',kind='object',ctx=SimpleNamespace(headers={}))
        await lab_research_record(project_id='../other',object_id='abc',kind='object',ctx=context('owner'))
        assert not calls
        result=await lab_research_search(q=' test ',limit=12,ctx=context('owner'))
        assert 'Owned data' in str(result)
        result=await lab_research_record(project_id='fixture',object_id='abc',kind='eln',ctx=context('member'))
        assert 'Record' in str(result) and 'private_extra' not in str(result)
        result=await lab_research_record(project_id='fixture',object_id='abc',kind='object',ctx=context('outsider'))
        assert result['error']=='Forbidden'
        assert [c[0] for c in calls]==['GET','GET','GET']
        assert [c[2] for c in calls]==['owner','member','outsider']
        assert calls[0][1].endswith('/api/research-hub/search') and calls[0][3]=={'q':'test','limit':12}
        assert calls[1][1].endswith('/projects/fixture/eln/abc')
    asyncio.run(run())
