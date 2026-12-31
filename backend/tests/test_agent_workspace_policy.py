from pathlib import Path
import importlib.util

spec=importlib.util.spec_from_file_location("lab_tool_policy",Path(__file__).resolve().parents[2]/"deploy/agentscope/lab_tool_policy.py")
policy=importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)


def test_native_workspace_path_and_search_confinement(tmp_path):
    a=tmp_path/"account-a";a.mkdir()
    b=tmp_path/"account-b";b.mkdir()
    (a/"Memory").mkdir()
    (a/"escape").symlink_to(b,target_is_directory=True)
    assert policy.contained(str(a),str(a/"Memory/note.md"))
    assert not policy.contained(str(a),str(b/"private"))
    assert not policy.contained(str(a),str(a/"escape/private"))
    assert not policy.contained(str(a),"../account-b/private",str(a))
    assert not policy.contained(str(a),"private",None)
    assert policy.safe_search_pattern("**/*.md")
    assert not policy.safe_search_pattern("../*.md")
    assert not policy.safe_search_pattern("/etc/*")
