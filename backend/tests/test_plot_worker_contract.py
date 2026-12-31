from pathlib import Path
import importlib.util
import pytest

def test_real_line_and_volcano_render_and_invalid_data(tmp_path):
    matplotlib=pytest.importorskip("matplotlib")
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    sns=pytest.importorskip("seaborn")
    pd=pytest.importorskip("pandas")
    spec=importlib.util.spec_from_file_location("plot_worker",Path(__file__).resolve().parents[2]/"ops"/"plot_worker.py")
    worker=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)
    params={"title":"Fixture scientific title","x":"time","y":"score","group":"group","width":4,"height":3}
    df=pd.DataFrame({"time":[1,2,3,1,2,3],"score":[2,4,6,1,3,5],"group":["A"]*3+["B"]*3})
    result=worker.chart_line(plt,sns,df,params,tmp_path)
    assert len(result)==3
    for ext in ("png","svg","pdf"):
        assert (tmp_path/f"line.{ext}").stat().st_size>100
    assert "Fixture scientific title" in (tmp_path/"line.svg").read_text()
    bad=df.copy();bad.loc[0,"score"]=None
    with pytest.raises(ValueError,match="缺失"):worker.chart_line(plt,sns,bad,params,tmp_path)
    df=pd.DataFrame({"gene":["a","b","c"],"log2fc":[-2,2,0],"padj":[.01,.02,.8]})
    assert len(worker.chart_volcano(plt,sns,df,{"x":"log2fc","y":"padj"},tmp_path))==3
    df.loc[0,"padj"]=1.2
    with pytest.raises(ValueError,match="P 值"):worker.chart_volcano(plt,sns,df,{"x":"log2fc","y":"padj"},tmp_path)
    plt.close("all")
