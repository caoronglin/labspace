"""Record fixed stdout/exit state from real local executions. --check verifies reproducibility."""
import argparse
import importlib.util
import json
from pathlib import Path
import subprocess
import sys

root=Path(__file__).resolve().parents[1]/'frontend/src/data'
script=root/'lecture_demo.py'
spec=importlib.util.spec_from_file_location('lecture_demo',script)
demo=importlib.util.module_from_spec(spec);spec.loader.exec_module(demo)
out={}
for topic,(title,boundary) in demo.TOPICS.items():
    stages=[]
    for variant in ('baseline','compare'):
        command=['python3','lecture_demo.py','--topic',topic,'--variant',variant]
        p=subprocess.run([sys.executable,str(script),*command[2:]],cwd=root,capture_output=True,text=True,check=True,timeout=4)
        stages.append({'command':' '.join(command),'stdout':p.stdout,'stderr':p.stderr,'exit':p.returncode})
    out[topic]={'title':title,'boundary':boundary,'stages':stages}
recording=json.dumps(out,ensure_ascii=False,indent=2)+'\n'
metadata=json.dumps({key:{k:value[k] for k in ('title','boundary')} for key,value in out.items()},ensure_ascii=False,indent=2)+'\n'
p=argparse.ArgumentParser();p.add_argument('--check',action='store_true')
if p.parse_args().check:
    assert (root/'lectureRecordings.json').read_text()==recording,'demo recording differs from actual execution'
    assert (root/'lectureDemoMeta.json').read_text()==metadata,'demo metadata differs from actual execution'
else:
    (root/'lectureRecordings.json').write_text(recording)
    (root/'lectureDemoMeta.json').write_text(metadata)
