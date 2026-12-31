"""Index-Translate 集成：canonical 提示词、术语表与推理块剥离。"""
from __future__ import annotations

import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app import mt  # noqa: E402


def test_strip_think():
    assert mt.strip_think("<think>reasoning</think>译文") == "译文"
    assert mt.strip_think("译文") == "译文"


def test_parse_glossary_formats():
    assert mt.parse_glossary_terms("碳纤维:carbon fiber, 抗裂缝→crack resistance") == [
        "碳纤维→carbon fiber", "抗裂缝→crack resistance"
    ]
    assert mt.parse_glossary_terms('{"ZmFIE1": "ZmFIE1"}') == ["ZmFIE1→ZmFIE1"]
    assert mt.parse_glossary_terms("") == []


def test_build_prompt_plain_and_constrained():
    plain = mt.build_index_translate_prompt("Hello", "zh")
    assert "请将以下" in plain and "中文" in plain and "Hello" in plain
    assert "直接输出翻译结果" in plain

    constrained = mt.build_index_translate_prompt(
        '{"title": "用户协议"}', "en",
        instruction="严格保留合法 JSON 语法格式，仅翻译 value 文本",
        glossary="用户协议:Terms of Service",
    )
    assert "【硬性要求】专名/术语对照: 用户协议→Terms of Service" in constrained
    assert "【注意】严格保留合法 JSON" in constrained
    assert "只输出 JSON" in constrained


def test_lang_code_mapping():
    assert mt._lang_code("英文") == "en"
    assert mt._lang_code("ja") == "ja"
