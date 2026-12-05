"""工作区文件的内联预览（代码 / 文本）。

与门户的 preview_inline 同思路但独立实现：生信平台有自己的文件根与权限模型，
不复用门户代码。判定原则：

* 源码类扩展名 → ``kind="code"``，附语言标识（前端据此渲染等宽 + 行号）；
* 纯文本类 → ``kind="text"``；
* 二进制 → ``kind="binary"``，只回大小与提示，不回传内容（避免把二进制塞进 JSON）。

只读预览，不改文件；路径走 safe_join 做越界防护，大小有上限（超限直接拒绝，
不回一半）。
"""
from __future__ import annotations

from pathlib import Path

#: 扩展名 → 语言标识（前端据此选择等宽字体与注释风格）。
CODE_LANG: dict[str, str] = {
    ".py": "python", ".ipynb": "json", ".ts": "typescript", ".tsx": "tsx",
    ".js": "javascript", ".jsx": "jsx", ".mjs": "javascript", ".cjs": "javascript",
    ".go": "go", ".rs": "rust", ".java": "java", ".c": "c", ".h": "c",
    ".cpp": "cpp", ".hpp": "cpp", ".cs": "csharp", ".rb": "ruby", ".php": "php",
    ".sh": "bash", ".bash": "bash", ".zsh": "bash", ".ps1": "powershell",
    ".sql": "sql", ".css": "css", ".scss": "scss", ".html": "html", ".vue": "vue",
    ".toml": "toml", ".ini": "ini", ".cfg": "ini", ".conf": "nginx",
    ".mk": "makefile", ".lua": "lua", ".r": "r", ".pl": "perl", ".kt": "kotlin",
    ".swift": "swift", ".scala": "scala", ".yaml": "yaml", ".yml": "yaml",
}

#: 无扩展名但按文件名识别的（Dockerfile / Makefile 等）。
CODE_NAMES: dict[str, str] = {
    "dockerfile": "dockerfile", "makefile": "makefile", "cmakelists.txt": "cmake",
    "requirements.txt": "text", "pyproject.toml": "toml",
}

#: 纯文本类扩展名（按文本预览，不带语法高亮）。
TEXT_EXTS: set[str] = {
    ".txt", ".md", ".log", ".json", ".yaml", ".yml", ".csv", ".tsv", ".fai",
    ".fa", ".fasta", ".fna", ".fas", ".ffn", ".frn", ".faa", ".gff", ".gff3",
    ".gtf", ".bed", ".vcf", ".sam", ".fastq", ".fq", ".bib", ".tex", ".rst",
}

#: 预览返回的最大字符数（超出截断并标注）。
MAX_PREVIEW_CHARS = 60_000
#: 允许读取的最大字节数（超过直接拒绝，不做半截读取）。
MAX_PREVIEW_BYTES = 8 * 1024 * 1024


class PreviewResult:
    """一次预览的结果（序列化为 JSON 返回）。"""

    __slots__ = ("kind", "language", "name", "size", "text", "truncated")

    def __init__(
        self,
        kind: str,
        language: str = "",
        text: str = "",
        truncated: bool = False,
        size: int = 0,
        name: str = "",
    ) -> None:
        self.kind = kind
        self.language = language
        self.text = text
        self.truncated = truncated
        self.size = size
        self.name = name

    def as_dict(self) -> dict:
        return {
            "kind": self.kind,
            "language": self.language,
            "text": self.text,
            "truncated": self.truncated,
            "size": self.size,
            "name": self.name,
        }


def preview_file(path: Path) -> PreviewResult:
    """按扩展名/文件名判定预览形态，返回可直接 JSON 化的结果。"""
    name = path.name
    lower = name.lower()
    size = path.stat().st_size if path.is_file() else 0
    if size > MAX_PREVIEW_BYTES:
        return PreviewResult(kind="too-large", size=size, name=name)

    ext = path.suffix.lower()
    language = CODE_LANG.get(ext) or CODE_NAMES.get(lower)
    is_text = language is not None or ext in TEXT_EXTS

    if not is_text:
        # 二进制：只回大小，不回内容。
        return PreviewResult(kind="binary", size=size, name=name)

    raw = path.read_bytes()
    # 扩展名可能骗人（例如把二进制改名成 .py）；NUL 字节是可靠的二进制信号。
    # 只检查前 8KB，避免为了判定类型扫描整个文件。
    if b"\x00" in raw[:8192]:
        return PreviewResult(kind="binary", size=size, name=name)
    text = raw.decode("utf-8", errors="replace")
    truncated = len(text) > MAX_PREVIEW_CHARS
    if truncated:
        text = text[:MAX_PREVIEW_CHARS]
    if language is None:
        language = "text"
    return PreviewResult(
        kind="code" if language != "text" or ext not in TEXT_EXTS else "text",
        language=language,
        text=text,
        truncated=truncated,
        size=size,
        name=name,
    )
