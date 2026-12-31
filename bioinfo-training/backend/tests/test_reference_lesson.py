from pathlib import Path
import runpy

import yaml
from app.grading import _validate_fai

ROOT = Path(__file__).resolve().parents[1]


def test_canonical_fixture_offset_crosses_sequence_line(tmp_path):
    write = runpy.run_path(str(ROOT / "scripts/make_demo_data.py"))["write_demo_reference"]
    fasta = tmp_path / "fixture.fa"
    seq = "ACGT" * 31
    write(str(fasta), seq)
    index = Path(str(fasta) + ".fai")
    name, length, offset, bases, width = index.read_text().strip().split("\t")
    assert (name, int(length), int(bases), int(width)) == ("maize_chr1", len(seq), 60, 61)
    data = fasta.read_bytes()
    for pos in (0, 59, 60, len(seq)-1):
        row, col = divmod(pos, int(bases))
        assert chr(data[int(offset)+row*int(width)+col]) == seq[pos]
    assert all(c.passed for c in _validate_fai("fixture", index))


def test_lesson_steps_create_the_files_students_must_submit(tmp_path):
    lesson = yaml.safe_load((ROOT / "seed/labs/samtools-indexing-demo.yaml").read_text())
    commands = "\n".join(step["command"] for step in lesson["steps"])
    assert "samtools stats" not in commands
    for name in lesson["submission"]["required_files"]:
        assert "results/" + name in commands
    index = tmp_path / "invalid.fai"
    index.write_text("example\t120000\t0\t60\t61\n")
    assert not all(c.passed for c in _validate_fai("fixture", index))


def test_all_seed_labs_have_valid_formative_checks():
    validate = runpy.run_path(str(ROOT / "scripts/seed_content.py"))["validate"]
    for path in sorted((ROOT/"seed/labs").glob("*.yaml")):
        doc=yaml.safe_load(path.read_text())
        validate(doc, "labs", path)
        assert any(s.get("self_check") for s in doc["steps"]), path.name
