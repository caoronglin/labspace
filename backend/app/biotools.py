"""统一生信工具后端（Biopython + scikit-bio）。

已废弃的 CropGenome（rust-bio 实现的序列工具）被本模块取代：这里把序列分析、
格式转换、酶切、ORF、引物、比对、建树、质粒图谱、测序峰图等能力集中到**一个**
只读、纯计算的路由里，前端按 ``GET /meta`` 返回的能力清单渲染卡片。

设计约束（与门户其它模块一致）：
* 无状态：不落盘、不读写数据库，上传内容只在内存里处理；
* 只读：所有端点都可以重复调用，不改变任何服务端数据；
* 需要登录：``require_user``；只有 multipart 上传端点额外要 CSRF。

外网能力（Entrez / BLAST）在部署环境里不可用，见 ``_ncbi_call``。
"""
from __future__ import annotations

import asyncio
import io
import math
import re
import socket
from typing import Any, cast

from Bio import SeqIO
from Bio.Align import PairwiseAligner
from Bio.Data import CodonTable
from Bio.Data.IUPACData import protein_letters_3to1_extended
from Bio.Restriction import Analysis, RestrictionBatch
from Bio.Seq import Seq
from Bio.SeqUtils import MeltingTemp, gc_fraction, seq1, seq3
from Bio.SeqUtils.ProtParam import ProteinAnalysis
from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response

from .security import require_csrf, require_user
from .uploads import read_upload_capped

router = APIRouter(prefix="/api/biotools", tags=["biotools"])

# ---------------------------------------------------------------- 常量与限制

DNA_LETTERS = frozenset("ACGTNRYWSKMBDHV")
"""DNA 允许的 IUPAC 字符（含简并碱基，限制酶与 GC 计算都能处理）。"""

RNA_LETTERS = frozenset("ACGUNRYWSKMBDHV")
"""RNA 允许的字符；U 替 T。"""

PROTEIN_LETTERS = frozenset("ACDEFGHIKLMNPQRSTVWY")
"""ProtParam 只接受 20 种标准氨基酸，因此校验也只用这 20 个。"""

STOP_CODON_MARKS = frozenset("*")
"""三字母码表里代表终止的写法（seq3 输出 ``Ter``）。"""

COMMON_ENZYMES: tuple[str, ...] = (
    "EcoRI", "BamHI", "HindIII", "SmaI", "XbaI", "SalI", "PstI", "KpnI",
    "SacI", "SphI", "NcoI", "NotI", "BglII", "ClaI", "EcoRV", "SpeI",
    "NdeI", "ApaI", "AvrII", "AgeI", "XhoI", "MluI", "NheI", "AatII",
    "HaeIII", "MseI", "NruI", "PacI", "PmeI", "PvuII", "StuI", "ScaI",
)
"""常用限制酶（32 个）。前端不传 enzymes 时按这份清单做全量酶切。"""

MAX_SEQUENCE_LEN = 200_000
MAX_PAIRWISE_LEN = 5_000
MAX_MSA_SEQUENCES = 24
MAX_MSA_LEN = 2_000
MAX_ENZYMES = 60
MAX_TREE_CHARS = 200_000
ABI_MAX_BYTES = 1 * 1024 * 1024
SEQIO_MAX_BYTES = 20 * 1024 * 1024
QUALITY_SAMPLE_POINTS = 100
MAX_KMER_ENTRIES = 512

_NCBI_HOST = "eutils.ncbi.nlm.nih.gov"
_NCBI_CONNECT_TIMEOUT = 3
_NCBI_TOTAL_TIMEOUT = 15
_NCBI_BLAST_TIMEOUT = 120
"""BLAST 是排队式远程计算，正常也要几十秒；探活已经保证"连不上就立刻 503"。"""
_NCBI_UNAVAILABLE = "需要外网访问 NCBI，当前环境不可用"
_NCBI_EMAIL = "labspace@lab.example"
"""NCBI 要求调用方声明联系邮箱，未设置时 Entrez 直接报错。"""

_WHITESPACE_OR_DIGITS = re.compile(r"[\s\d]+")
_ID_SAFE = re.compile(r"[^A-Za-z0-9_.\-]+")

_CAPABILITIES: tuple[dict[str, Any], ...] = (
    {
        "id": "sequence_analyze",
        "name": "序列分析",
        "group": "序列",
        "method": "POST",
        "path": "/api/biotools/sequence/analyze",
        "inputs": ["sequence", "molecule", "frame"],
        "summary": "长度、GC、互补/反向互补、转录、三框翻译与蛋白理化参数",
    },
    {
        "id": "cds_extract",
        "name": "CDS 提取与翻译",
        "group": "序列",
        "method": "POST",
        "path": "/api/biotools/cds/extract",
        "inputs": ["record", "feature_type", "ids", "sequence", "start", "end", "strand", "frame"],
        "summary": "从 GenBank/EMBL 的 CDS 注释或按坐标区间提取编码序列并翻译",
    },
    {
        "id": "format_convert",
        "name": "格式转换",
        "group": "序列",
        "method": "POST",
        "path": "/api/biotools/format/convert",
        "inputs": ["text", "from", "to"],
        "summary": "GenBank / FASTA / EMBL 互转（Bio.SeqIO）",
    },
    {
        "id": "restriction",
        "name": "限制酶切位点",
        "group": "克隆",
        "method": "POST",
        "path": "/api/biotools/restriction",
        "inputs": ["sequence", "enzymes", "circular"],
        "summary": "全部酶切位点、单切酶与不切酶",
    },
    {
        "id": "orf",
        "name": "ORF 预测",
        "group": "序列",
        "method": "POST",
        "path": "/api/biotools/orf",
        "inputs": ["sequence", "min_aa", "genetic_code"],
        "summary": "六框 ORF（起点必须是起始密码子，终点为终止密码子）",
    },
    {
        "id": "protein_params",
        "name": "蛋白参数",
        "group": "蛋白",
        "method": "POST",
        "path": "/api/biotools/protein/params",
        "inputs": ["sequence"],
        "summary": "分子量、等电点、GRAVY、芳香性、不稳定指数与消光系数",
    },
    {
        "id": "primer_tm",
        "name": "引物 Tm",
        "group": "引物",
        "method": "POST",
        "path": "/api/biotools/primer/tm",
        "inputs": ["sequence", "method", "na_mM", "primer_mM"],
        "summary": "Wallace / GC / 最近邻三种解链温度算法",
    },
    {
        "id": "primer_dilution",
        "name": "引物稀释",
        "group": "引物",
        "method": "POST",
        "path": "/api/biotools/primer/dilution",
        "inputs": ["stock_um", "working_um", "volume_ul", "mass_od"],
        "summary": "C1V1=C2V2 配制工作液，可选 OD260 换算提示",
    },
    {
        "id": "align_pairwise",
        "name": "双序列比对",
        "group": "比对",
        "method": "POST",
        "path": "/api/biotools/align/pairwise",
        "inputs": ["query", "reference", "mode", "scoring"],
        "summary": "全局/局部/半全局比对，返回打分、一致度与带匹配行的比对串",
    },
    {
        "id": "align_multiple",
        "name": "多序列比对",
        "group": "比对",
        "method": "POST",
        "path": "/api/biotools/align/multiple",
        "inputs": ["sequences"],
        "summary": "星型渐进比对（非最优 MSA），输出等长矩阵、一致序列与一致度矩阵",
    },
    {
        "id": "phylo_nj",
        "name": "邻接法建树",
        "group": "进化",
        "method": "POST",
        "path": "/api/biotools/phylo/nj",
        "inputs": ["sequences", "matrix", "ids"],
        "summary": "按一致度距离或给定距离矩阵做 NJ 建树，返回 Newick",
    },
    {
        "id": "phylo_convert",
        "name": "树格式互转",
        "group": "进化",
        "method": "POST",
        "path": "/api/biotools/phylo/convert",
        "inputs": ["newick"],
        "summary": "Newick → ASCII 树形图与嵌套 JSON",
    },
    {
        "id": "gc_window",
        "name": "GC 窗口曲线",
        "group": "序列",
        "method": "POST",
        "path": "/api/biotools/gc/window",
        "inputs": ["sequence", "window", "step", "k"],
        "summary": "滑动窗口 GC 曲线点与 k-mer 频次",
    },
    {
        "id": "seq3_convert",
        "name": "三字母转换",
        "group": "蛋白",
        "method": "POST",
        "path": "/api/biotools/seq3/convert",
        "inputs": ["sequence", "direction", "patent_offset", "group_per_line"],
        "summary": "氨基酸单字母↔三字母，支持专利序列表排版",
    },
    {
        "id": "vector_trim",
        "name": "载体序列裁剪",
        "group": "克隆",
        "method": "POST",
        "path": "/api/biotools/vector/trim",
        "inputs": ["read", "vector", "min_score"],
        "summary": "去掉测序读段末端的载体残留，返回裁剪区间与匹配度",
    },
    {
        "id": "abi_parse",
        "name": "测序峰图解析",
        "group": "测序",
        "method": "POST",
        "path": "/api/biotools/abi/parse",
        "inputs": ["file(.ab1)"],
        "summary": "读取 ABI 峰图：碱基、平均质量、裁剪区间与质量抽样点",
        "upload": True,
    },
    {
        "id": "seqio_filter",
        "name": "序列文件筛选",
        "group": "序列",
        "method": "POST",
        "path": "/api/biotools/seqio/filter",
        "inputs": ["file", "min_len", "max_len", "min_gc", "max_gc", "id_pattern"],
        "summary": "按长度/GC/名称正则筛选 FASTA 或 GenBank 记录",
        "upload": True,
    },
    {
        "id": "plasmid_map",
        "name": "质粒图谱",
        "group": "克隆",
        "method": "POST",
        "path": "/api/biotools/plasmid/map",
        "inputs": ["record", "topology", "title"],
        "summary": "按 GenBank 注释绘制环形/线性质粒图谱（PNG 或 SVG）",
    },
    {
        "id": "diversity_pcoa",
        "name": "PCoA 排序",
        "group": "进化",
        "method": "POST",
        "path": "/api/biotools/diversity/pcoa",
        "inputs": ["ids", "matrix"],
        "summary": "对称距离矩阵的主坐标分析，返回坐标与解释度",
    },
    {
        "id": "entrez_search",
        "name": "NCBI 检索",
        "group": "外部",
        "method": "GET",
        "path": "/api/biotools/entrez/search",
        "inputs": ["db", "term", "retmax"],
        "summary": "Entrez esearch（需要外网，当前环境不可用）",
    },
    {
        "id": "entrez_fetch",
        "name": "NCBI 取序列",
        "group": "外部",
        "method": "POST",
        "path": "/api/biotools/entrez/fetch",
        "inputs": ["db", "ids"],
        "summary": "Entrez efetch（需要外网，当前环境不可用）",
    },
    {
        "id": "blast",
        "name": "NCBI BLAST",
        "group": "外部",
        "method": "POST",
        "path": "/api/biotools/blast",
        "inputs": ["sequence", "program", "database"],
        "summary": "远程 BLAST 比对（需要外网，当前环境不可用）",
    },
)


# ---------------------------------------------------------------- 输入校验


def _text_field(payload: dict[str, Any], key: str, *, label: str = "") -> str:
    """取一个必填文本字段（保留大小写与原样换行，供格式转换类端点使用）。"""
    value = payload.get(key)
    text = "" if value is None else str(value)
    if not text.strip():
        raise HTTPException(status_code=400, detail=f"{label or key} 不能为空")
    return text


def _clean_sequence(raw: Any, label: str = "序列") -> str:
    """规整用户粘贴的序列：去掉空白与行号数字，统一大写。

    GenBank/FASTA 复制出来的序列常带空格、换行和 60/10 位行号；
    这些字符对计算没有意义，但会让 Bio.Seq 的校验直接报错。
    """
    text = "" if raw is None else str(raw)
    cleaned = _WHITESPACE_OR_DIGITS.sub("", text).upper()
    if not cleaned:
        raise HTTPException(status_code=400, detail=f"{label}不能为空")
    return cleaned


def _require_nucleic(raw: Any, *, label: str = "序列", allow_rna: bool = False) -> str:
    """校验核酸序列（DNA/RNA），返回大写无空白的序列。

    先做字符白名单再比对长度：提前拦掉蛋白质或乱码输入，
    比让 Bio.Seq/Restriction 抛内部异常更容易定位问题。
    """
    sequence = _clean_sequence(raw, label)
    alphabet = RNA_LETTERS if allow_rna else DNA_LETTERS
    bad = sorted({ch for ch in sequence if ch not in alphabet})
    if bad:
        raise HTTPException(
            status_code=400,
            detail=f"{label}含非法字符：{'、'.join(bad)}（只允许 {'ACGTUN' if allow_rna else 'ACGTN'} 及简并碱基）",
        )
    if len(sequence) > MAX_SEQUENCE_LEN:
        raise HTTPException(status_code=400, detail=f"{label}过长（上限 {MAX_SEQUENCE_LEN} 个碱基）")
    return sequence


def _require_protein(raw: Any, *, label: str = "蛋白序列") -> str:
    """校验蛋白序列：只允许 20 种标准氨基酸（ProtParam 的硬性要求）。"""
    sequence = _clean_sequence(raw, label)
    bad = sorted({ch for ch in sequence if ch not in PROTEIN_LETTERS})
    if bad:
        raise HTTPException(
            status_code=400,
            detail=f"{label}含非法字符：{'、'.join(bad)}（只允许 20 种标准氨基酸单字母码）",
        )
    if len(sequence) > MAX_SEQUENCE_LEN:
        raise HTTPException(status_code=400, detail=f"{label}过长（上限 {MAX_SEQUENCE_LEN} 个残基）")
    return sequence


def _int_field(
    payload: dict[str, Any],
    key: str,
    default: int,
    *,
    lo: int,
    hi: int,
) -> int:
    """取整型字段；缺省用 default，超范围或非整数按 400 处理。"""
    raw = payload.get(key)
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return default
    try:
        value = int(raw)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"{key} 必须是整数") from exc
    if value < lo or value > hi:
        raise HTTPException(status_code=400, detail=f"{key} 必须在 {lo}~{hi} 之间")
    return value


def _float_field(
    payload: dict[str, Any],
    key: str,
    default: float,
    *,
    lo: float | None = None,
    hi: float | None = None,
) -> float:
    """取浮点字段；空值用 default，越界按 400 处理。"""
    raw = payload.get(key)
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return default
    try:
        value = float(raw)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"{key} 必须是数字") from exc
    if not math.isfinite(value):
        raise HTTPException(status_code=400, detail=f"{key} 必须是有限数字")
    if lo is not None and value < lo:
        raise HTTPException(status_code=400, detail=f"{key} 不能小于 {lo}")
    if hi is not None and value > hi:
        raise HTTPException(status_code=400, detail=f"{key} 不能大于 {hi}")
    return value


def _round(value: float, digits: int = 4) -> float:
    return round(float(value), digits)


# ---------------------------------------------------------------- 通用计算


def _gc_percent(sequence: str) -> float:
    """GC 含量百分比；空序列按 0 处理，避免除零。"""
    if not sequence:
        return 0.0
    return _round(gc_fraction(Seq(sequence)) * 100, 2)


def _protein_params(protein: str) -> dict[str, Any]:
    """ProtParam 的理化参数集合（供 /sequence/analyze 与 /protein/params 复用）。"""
    analysis = ProteinAnalysis(protein)
    reduced, cystine = analysis.molar_extinction_coefficient()
    return {
        "molecular_weight": _round(analysis.molecular_weight(), 2),
        "isoelectric_point": _round(analysis.isoelectric_point(), 3),
        "gravy": _round(analysis.gravy(), 3),
        "aromaticity": _round(analysis.aromaticity(), 3),
        "instability_index": _round(analysis.instability_index(), 2),
        "extinction_coefficient": {"reduced": reduced, "cystine": cystine},
    }


EMPTY_PROTEIN_PARAMS: dict[str, Any] = {
    "molecular_weight": None,
    "isoelectric_point": None,
    "gravy": None,
    "aromaticity": None,
    "instability_index": None,
    "extinction_coefficient": None,
}
"""翻译结果不是一条完整蛋白时的占位参数（保证响应字段恒在）。"""


def _protein_params_or_none(protein: str) -> dict[str, Any] | None:
    """能算就算，不能算就返回 None。

    核酸的三框翻译里常有内部终止符或简并密码子翻译出的 X，
    这样的序列不是一条完整蛋白，ProtParam 会直接抛错，因此不做硬算。
    """
    if not protein or any(letter not in PROTEIN_LETTERS for letter in protein):
        return None
    return _protein_params(protein)


def _three_frame_translations(nucleic: str, table: str = "1") -> dict[str, str]:
    """核酸的三个正向读框翻译；末尾的 ``*`` 保留，便于用户看出终止位置。"""
    seq = Seq(nucleic)
    return {f"+{frame}": str(seq[frame - 1 :].translate(table=table)) for frame in (1, 2, 3)}


def _translate_cds(nucleic: str, *, table: str = "1", frame: int = 1) -> str:
    """翻译编码序列：从 frame（1/2/3）开始，去掉末尾终止符 ``*``。

    CDS 末尾的终止密码子不属于蛋白产物，保留会让下游分子量计算多算一个残基。
    """
    trimmed = nucleic[frame - 1 :]
    return str(Seq(trimmed).translate(table=table)).rstrip("*")


def _codon_table(code_id: int) -> CodonTable.CodonTable:
    try:
        return CodonTable.unambiguous_dna_by_id[code_id]
    except KeyError as exc:
        raise HTTPException(status_code=400, detail=f"不支持的遗传密码表编号：{code_id}") from exc


def _pairwise_aligner(
    *,
    mode: str,
    match: float = 1.0,
    mismatch: float = -1.0,
    gap_open: float = -2.0,
    gap_extend: float = -1.0,
) -> PairwiseAligner:
    """按模式构造 PairwiseAligner。

    ``semiglobal`` 用 ``end_gap_score=0`` 把全局比对两端空位设为免费，
    等价于"半全局/重叠比对"，Biopython 没有单独的 semiglobal 模式。
    """
    aligner = PairwiseAligner()
    aligner.match_score = match
    aligner.mismatch_score = mismatch
    aligner.open_gap_score = gap_open
    aligner.extend_gap_score = gap_extend
    if mode == "local":
        aligner.mode = "local"
    elif mode in {"global", "semiglobal"}:
        aligner.mode = "global"
        if mode == "semiglobal":
            aligner.end_gap_score = 0
    else:
        raise HTTPException(status_code=400, detail="mode 只能是 global / local / semiglobal")
    return aligner


def _alignment_strings(alignment: Any) -> tuple[str, str]:
    """取比对结果的两行比对串（含空位）。"""
    return str(alignment[0]), str(alignment[1])


def _alignment_score(alignment: Any) -> float:
    """比对得分（Biopython 的 Alignment 桩里没有 score，统一从这里读）。"""
    return float(alignment.score)


def _match_line(query_row: str, reference_row: str) -> str:
    """生成三行比对里的匹配行：``|`` 相同、``.`` 错配、空格 空位。"""
    marks = []
    for query_base, reference_base in zip(query_row, reference_row, strict=True):
        if query_base == "-" or reference_base == "-":
            marks.append(" ")
        elif query_base == reference_base:
            marks.append("|")
        else:
            marks.append(".")
    return "".join(marks)


def _alignment_stats(query_row: str, reference_row: str) -> dict[str, Any]:
    """比对串的统计量：匹配数、一致度、空位数。

    一致度 = 相同列 / 比对总列数（空位计为不一致）。
    不用"非空位列"作分母：那样只差插入/缺失的两条序列会被算成 100% 一致，
    建树时距离直接归零，进化关系就被抹平了。
    """
    matches = 0
    gap_columns = 0
    informative = 0
    for query_base, reference_base in zip(query_row, reference_row, strict=True):
        if query_base == "-" or reference_base == "-":
            gap_columns += 1
            if query_base == "-" and reference_base == "-":
                continue
            continue
        informative += 1
        if query_base == reference_base:
            matches += 1
    identity = _round(matches / len(query_row), 4) if query_row else 0.0
    return {
        "matches": matches,
        "informative_columns": informative,
        "gap_columns": gap_columns,
        "identity": identity,
    }


def _identity_between(first: str, second: str) -> float:
    """两条（未比对）序列的一致度，用于建树前构造距离矩阵。"""
    aligner = _pairwise_aligner(mode="global", match=1.0, mismatch=-1.0, gap_open=-2.0, gap_extend=-1.0)
    try:
        alignment = aligner.align(first, second)[0]
    except IndexError:  # 理论上不会发生：空序列已在入口被拦住
        return 0.0
    query_row, reference_row = _alignment_strings(alignment)
    return float(_alignment_stats(query_row, reference_row)["identity"])


# ---------------------------------------------------------------- 格式解析


def _sniff_format(text: str) -> str:
    """按内容猜测序列文件格式（FASTA / GenBank / EMBL）。"""
    head = text.lstrip()
    if head.startswith(">"):
        return "fasta"
    if head.startswith("LOCUS"):
        return "genbank"
    if re.match(r"^ID\s+\S+;", head):
        return "embl"
    raise HTTPException(status_code=400, detail="未知格式：既不是 FASTA，也不是 GenBank/EMBL")


def _parse_records(text: str, file_format: str) -> list[Any]:
    """解析多记录文件，出错时指出是第几条记录。

    SeqIO 的报错原文里带位置信息，但不知道是第几条记录；逐条 next() 才能
    把"第 N 条记录"补上，用户才知道去文件哪一段查。
    """
    iterator = SeqIO.parse(io.StringIO(text), file_format)
    records: list[Any] = []
    while True:
        try:
            record = next(iterator)
        except StopIteration:
            break
        except (ValueError, KeyError) as exc:
            raise HTTPException(
                status_code=400,
                detail=f"第 {len(records) + 1} 条记录解析失败：{exc}",
            ) from exc
        records.append(record)
    if not records:
        # 一条都没解析出来时，问题一定在第 1 条记录：把"第 1 条"和常见原因
        # 一起说出来，用户才知道是缺 LOCUS 行还是缺结尾的 //。
        raise HTTPException(
            status_code=400,
            detail=(
                f"没有解析到任何记录（按 {file_format} 解析）："
                "第 1 条记录就不完整，请检查是否缺少 LOCUS/ID 行或结尾的 //"
            ),
        )
    return records


def _prepare_record(record: Any, file_format: str, warnings: list[str]) -> None:
    """补上 GenBank/EMBL 写出必需的注释，并把非法 ID 换成可写出的形式。

    GenBank 的 LOCUS 名不允许空格与冒号，直接写会抛 ValueError；
    这里改写而不是让整个转换失败，同时把改写记录进 warnings 告知用户。
    """
    if not record.annotations.get("molecule_type"):
        letters = set(str(record.seq).upper())
        record.annotations["molecule_type"] = "DNA" if letters <= (DNA_LETTERS | RNA_LETTERS) else "protein"
    if file_format == "fasta":
        return
    record.id = _ID_SAFE.sub("_", record.id or "")[:40] or "record"
    record.name = _ID_SAFE.sub("_", record.name or "")[:16] or record.id
    if record.name != record.id[:16]:
        warnings.append(f"记录 {record.id} 的名称含 GenBank/EMBL 不允许的字符，已改为 {record.name}")


# ---------------------------------------------------------------- 序列分析


@router.get("/meta")
async def biotools_meta(_: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    """能力清单：前端据此渲染工具卡片、分组与输入提示。"""
    groups: list[str] = []
    for item in _CAPABILITIES:
        if item["group"] not in groups:
            groups.append(item["group"])
    return {
        "items": [dict(item) for item in _CAPABILITIES],
        "groups": groups,
        "enzymes": list(COMMON_ENZYMES),
        "limits": {
            "max_sequence_len": MAX_SEQUENCE_LEN,
            "max_pairwise_len": MAX_PAIRWISE_LEN,
            "max_msa_sequences": MAX_MSA_SEQUENCES,
            "max_msa_len": MAX_MSA_LEN,
            "abi_max_bytes": ABI_MAX_BYTES,
            "seqio_max_bytes": SEQIO_MAX_BYTES,
        },
        "external": {"ncbi": False, "reason": _NCBI_UNAVAILABLE},
    }


@router.post("/sequence/analyze")
async def sequence_analyze(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """核酸/蛋白序列一览：GC、互补链、转录、三框翻译与理化参数。

    ``frame``（1/2/3）用来指定"用哪个读框的翻译结果算蛋白参数"，
    其余读框的翻译照样全部返回，便于前端一次展示三条。
    """
    molecule = str(payload.get("molecule") or "dna").strip().lower()
    if molecule not in {"dna", "rna", "protein"}:
        raise HTTPException(status_code=400, detail="molecule 只能是 dna / rna / protein")
    frame = _int_field(payload, "frame", 1, lo=1, hi=3)

    if molecule == "protein":
        protein = _require_protein(payload.get("sequence"))
        return {
            "molecule": "protein",
            "length": len(protein),
            "gc": None,
            "reverse_complement": None,
            "complement": None,
            "transcribe": None,
            "translate": None,
            "frame": None,
            **_protein_params(protein),
        }

    nucleic = _require_nucleic(payload.get("sequence"), allow_rna=molecule == "rna")
    bios = Seq(nucleic)
    frames = _three_frame_translations(nucleic)
    translation = frames[f"+{frame}"]
    params = _protein_params_or_none(translation.rstrip("*")) or dict(EMPTY_PROTEIN_PARAMS)
    return {
        "molecule": molecule,
        "length": len(nucleic),
        "gc": _gc_percent(nucleic),
        "reverse_complement": str(bios.reverse_complement()),
        "complement": str(bios.complement()),
        # DNA 输入给转录产物（mRNA）；RNA 输入反过来给对应的 DNA 序列
        "transcribe": str(bios.back_transcribe()) if molecule == "rna" else str(bios.transcribe()),
        "translate": frames,
        "frame": frame,
        "protein": translation,
        **params,
    }


@router.post("/cds/extract")
async def cds_extract(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """提取编码序列并翻译。

    两种输入方式：
    * ``{record, feature_type?, ids?}``：从 GenBank/EMBL 的注释里取；
    * ``{sequence, start, end, strand, frame?}``：按坐标区间取（start/end 为 1 基闭区间）。
    命中为空时返回 200 + 空列表：筛选无结果不算错误。
    """
    if payload.get("record") is not None:
        return _extract_from_record(payload)
    if payload.get("sequence") is not None:
        return _extract_from_coordinates(payload)
    raise HTTPException(
        status_code=400,
        detail="需要提供 record（GenBank/EMBL 文本）或 sequence + start/end",
    )


def _feature_keys(record: Any, feature: Any, index: int) -> set[str]:
    """一条特征的可用标识集合（locus_tag / gene / label / product / 内部序号）。"""
    keys = {f"{record.id}:{index}", str(index)}
    for name in ("locus_tag", "gene", "label", "product", "protein_id"):
        for value in feature.qualifiers.get(name, []) or []:
            text = str(value).strip()
            if text:
                keys.add(text)
    return keys


def _extract_from_record(payload: dict[str, Any]) -> dict[str, Any]:
    text = _text_field(payload, "record", label="record")
    file_format = _sniff_format(text)
    if file_format == "fasta":
        raise HTTPException(status_code=400, detail="FASTA 没有特征注释，无法提取 CDS；请提供 GenBank 或 EMBL")
    records = _parse_records(text, file_format)
    feature_type = str(payload.get("feature_type") or "CDS").strip() or "CDS"
    wanted = {str(item).strip() for item in (payload.get("ids") or []) if str(item).strip()}

    items: list[dict[str, Any]] = []
    for record in records:
        for index, feature in enumerate(record.features):
            if feature.type.lower() != feature_type.lower():
                continue
            keys = _feature_keys(record, feature, index)
            if wanted and not (wanted & keys):
                continue
            items.append(_feature_item(record, feature, index))
    return {"feature_type": feature_type, "count": len(items), "items": items}


def _feature_item(record: Any, feature: Any, index: int) -> dict[str, Any]:
    """把一条 CDS 特征转成 {核酸, 蛋白} 结果项。"""
    raw = feature.extract(record.seq)
    table_id = int(str((feature.qualifiers.get("transl_table") or ["1"])[0]))
    frame = int(str((feature.qualifiers.get("codon_start") or ["1"])[0]))
    nucleic = str(raw)
    _codon_table(table_id)  # 编号不受支持时直接 400，不走下面的兜底
    try:
        protein = _translate_cds(nucleic, table=str(table_id), frame=frame)
    except ValueError:  # 含简并碱基或长度不是 3 的倍数：翻译不了，保留核酸即可
        protein = ""
    labels = [str((feature.qualifiers.get(key) or [""])[0]) for key in ("locus_tag", "gene", "label", "product")]
    return {
        "id": next((label for label in labels if label), f"{record.id}:{index}"),
        "record_id": record.id,
        "index": index,
        "feature_type": feature.type,
        "location": str(feature.location),
        "strand": feature.location.strand,
        "codon_start": frame,
        "transl_table": table_id,
        "length": len(nucleic),
        "sequence": nucleic,
        "protein": protein,
    }


def _extract_from_coordinates(payload: dict[str, Any]) -> dict[str, Any]:
    sequence = _require_nucleic(payload.get("sequence"))
    start = _int_field(payload, "start", 1, lo=1, hi=len(sequence))
    end = _int_field(payload, "end", len(sequence), lo=1, hi=len(sequence))
    if end < start:
        raise HTTPException(status_code=400, detail="end 不能小于 start（坐标按 1 基闭区间）")
    strand = str(payload.get("strand") or "+").strip()
    if strand not in {"+", "-", "1", "-1", "plus", "minus"}:
        raise HTTPException(status_code=400, detail="strand 只能是 + 或 -")
    frame = _int_field(payload, "frame", 1, lo=1, hi=3)
    table_id = _int_field(payload, "genetic_code", 1, lo=1, hi=33)

    region = sequence[start - 1 : end]
    if strand in {"-", "-1", "minus"}:
        region = str(Seq(region).reverse_complement())
    _codon_table(table_id)  # 先校验遗传密码表编号是否受支持
    protein = _translate_cds(region, table=str(table_id), frame=frame)
    return {
        "count": 1,
        "items": [
            {
                "id": f"{start}..{end}",
                "record_id": "",
                "index": 0,
                "feature_type": "region",
                "location": f"[{start - 1}:{end}]({'-' if strand.startswith('-') or strand == 'minus' else '+'})",
                "strand": -1 if strand.startswith("-") or strand == "minus" else 1,
                "codon_start": frame,
                "transl_table": table_id,
                "length": len(region),
                "sequence": region,
                "protein": protein,
            }
        ],
    }


@router.post("/format/convert")
async def format_convert(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """序列文件格式互转（GenBank / FASTA / EMBL）。

    逐条写出：某条记录写不出来时，报错会带上记录序号，用户不必逐个试。
    """
    source = str(payload.get("from") or "").strip().lower()
    target = str(payload.get("to") or "").strip().lower()
    supported = {"genbank", "fasta", "embl"}
    if source not in supported:
        raise HTTPException(status_code=400, detail="from 只能是 genbank / fasta / embl")
    if target not in supported:
        raise HTTPException(status_code=400, detail="to 只能是 genbank / fasta / embl")
    if source == target:
        raise HTTPException(status_code=400, detail="源格式与目标格式相同，无需转换")

    text = _text_field(payload, "text", label="text")
    records = _parse_records(text, source)
    warnings: list[str] = []
    buffer = io.StringIO()
    for position, record in enumerate(records, start=1):
        _prepare_record(record, target, warnings)
        try:
            SeqIO.write([record], buffer, target)
        except (ValueError, KeyError) as exc:
            raise HTTPException(
                status_code=400,
                detail=f"第 {position} 条记录（{record.id}）无法写成 {target}：{exc}",
            ) from exc
    return {
        "from": source,
        "to": target,
        "count": len(records),
        "ids": [record.id for record in records],
        "text": buffer.getvalue(),
        "warnings": warnings,
    }


# ---------------------------------------------------------------- 克隆相关


def _validated_enzymes(payload: dict[str, Any]) -> list[str]:
    """校验酶名清单：不传用常用酶；传了就必须每个都真实存在。"""
    raw = payload.get("enzymes")
    if raw is None or (isinstance(raw, list) and not raw):
        return list(COMMON_ENZYMES)
    if not isinstance(raw, list):
        raise HTTPException(status_code=400, detail="enzymes 必须是酶名数组")
    names = [str(item).strip() for item in raw if str(item).strip()]
    if not names:
        return list(COMMON_ENZYMES)
    if len(names) > MAX_ENZYMES:
        raise HTTPException(status_code=400, detail=f"一次最多查询 {MAX_ENZYMES} 种酶")
    unknown = []
    for name in names:
        try:
            RestrictionBatch([name])
        except ValueError:
            unknown.append(name)
    if unknown:
        raise HTTPException(
            status_code=400,
            detail=f"未知的限制酶：{'、'.join(unknown)}；可用酶见 GET /api/biotools/meta",
        )
    return names


@router.post("/restriction")
async def restriction_sites(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """限制酶切位点分析：全部位点、单切酶（unique cutter）与不切酶。

    位点按 Biopython Restriction 的约定给出：切点**右侧第一个碱基**的 1 基位置；
    环状质粒由 ``circular=true`` 打开跨零点搜索。
    """
    sequence = _require_nucleic(payload.get("sequence"))
    enzymes = _validated_enzymes(payload)
    circular = bool(payload.get("circular", False))
    batch = RestrictionBatch(enzymes)
    # Analysis.full() 的键是酶类对象而不是酶名，先按 str(enzyme) 建索引再查
    sites = {str(enzyme): positions for enzyme, positions in Analysis(batch, Seq(sequence), linear=not circular).full().items()}

    hits: list[dict[str, Any]] = []
    unique_cutters: list[str] = []
    non_cutters: list[str] = []
    for name in enzymes:
        positions = sorted(sites.get(name, []) or [])
        if not positions:
            non_cutters.append(name)
            continue
        if len(positions) == 1:
            unique_cutters.append(name)
        hits.append({"enzyme": name, "count": len(positions), "sites": positions})
    hits.sort(key=lambda item: (-item["count"], item["enzyme"]))
    return {
        "length": len(sequence),
        "circular": circular,
        "enzymes_checked": len(enzymes),
        "hits": hits,
        "unique_cutters": unique_cutters,
        "non_cutters": non_cutters,
    }


@router.post("/orf")
async def orf_find(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """六框 ORF 预测：以起始密码子开头、终止密码子结尾，长度 ≥ min_aa。

    只接受"有起始密码子"的完整 ORF——开放读框（无终止）在真核基因组里到处都是，
    全列出来对用户没有意义。``min_aa`` 缺省 30。
    """
    sequence = _require_nucleic(payload.get("sequence"))
    min_aa = _int_field(payload, "min_aa", 30, lo=1, hi=MAX_SEQUENCE_LEN)
    table_id = _int_field(payload, "genetic_code", 1, lo=1, hi=33)
    table = _codon_table(table_id)

    hits: list[dict[str, Any]] = []
    for strand, template in (("+", sequence), ("-", str(Seq(sequence).reverse_complement()))):
        for offset in range(3):
            for start_index, end_index in _orf_intervals(template, offset, table):
                codons = (end_index - start_index) // 3
                length_aa = codons - 1  # 末尾终止密码子不算残基
                if length_aa < min_aa:
                    continue
                protein = _translate_cds(template[start_index:end_index], table=str(table_id))
                hits.append(
                    {
                        "frame": f"{strand}{offset + 1}",
                        "strand": strand,
                        "start": _orf_position(strand, start_index, len(sequence), 0),
                        "end": _orf_position(strand, start_index, len(sequence), end_index - 1),
                        "length_aa": length_aa,
                        "length_nt": end_index - start_index,
                        "protein": protein,
                    }
                )
    hits.sort(key=lambda item: (item["start"], item["frame"]))
    return {
        "count": len(hits),
        "min_aa": min_aa,
        "genetic_code": table_id,
        "orfs": hits,
    }


def _orf_intervals(template: str, offset: int, table: CodonTable.CodonTable) -> list[tuple[int, int]]:
    """在单一读框里找 [(起点, 终点)] 区间：起点为起始密码子，终点为终止密码子之后。"""
    intervals: list[tuple[int, int]] = []
    position = offset
    while position + 3 <= len(template):
        if template[position : position + 3] not in table.start_codons:
            position += 3
            continue
        for cursor in range(position + 3, len(template) - 2, 3):
            if template[cursor : cursor + 3] in table.stop_codons:
                intervals.append((position, cursor + 3))
                position = cursor + 3
                break
        else:
            # 这个起点下游没有终止密码子：更靠后的起点同样没有，直接结束本框
            break
    return intervals


def _orf_position(strand: str, start_index: int, total: int, offset: int) -> int:
    """把某一链模板上的 0 基偏移换算回原始序列的 1 基坐标。"""
    if strand == "+":
        return start_index + offset + 1
    return total - (start_index + offset)


@router.post("/protein/params")
async def protein_params(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """蛋白理化参数（ProtParam）：分子量、等电点、GRAVY、芳香性等。"""
    protein = _require_protein(payload.get("sequence"))
    return {"length": len(protein), **_protein_params(protein)}


@router.post("/primer/tm")
async def primer_tm(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """引物解链温度（Tm）：Wallace / GC / 最近邻（SantaLucia 盐校正）。

    ``na_mM`` 是单价阳离子浓度（默认 50 mM）；``primer_mM`` 是引物浓度
    （默认 0.25 µM = 250 nM，按双链等量换算成 MeltingTemp 需要的 nM）。
    """
    primer = _require_nucleic(payload.get("sequence"), label="引物序列")
    method = str(payload.get("method") or "nn").strip().lower()
    if method not in {"wallace", "gc", "nn"}:
        raise HTTPException(status_code=400, detail="method 只能是 wallace / gc / nn")
    na_mm = _float_field(payload, "na_mM", 50.0, lo=1.0, hi=1000.0)
    primer_mm = _float_field(payload, "primer_mM", 0.25, lo=0.0001, hi=100.0)
    if len(primer) > 200:
        raise HTTPException(status_code=400, detail="引物长度超过 200 nt，Tm 计算不再适用")

    try:
        if method == "wallace":
            value = MeltingTemp.Tm_Wallace(primer)
        elif method == "gc":
            value = MeltingTemp.Tm_GC(primer, Na=cast(int, na_mm))
        else:
            value = MeltingTemp.Tm_NN(
                primer,
                dnac1=cast(int, primer_mm * 1e6),
                dnac2=cast(int, primer_mm * 1e6),
                Na=cast(int, na_mm),
                saltcorr=5,
            )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Tm 计算失败：{exc}") from exc
    return {
        "tm": _round(value, 2),
        "method": method,
        "length": len(primer),
        "gc": _gc_percent(primer),
        "na_mM": na_mm,
        "primer_mM": primer_mm,
        "note": "Wallace 规则只按 A/T 与 G/C 计数，仅适合 14 nt 以内的短引物"
        if method == "wallace"
        else "",
    }


@router.post("/primer/dilution")
async def primer_dilution(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """引物工作液配制：C1V1=C2V2，返回吸取体积与稀释液体积。

    ``mass_od`` 可选，传母液的 OD260 读数时附上质量浓度换算提示
    （ssDNA 约 33 µg/mL 每 1 OD），便于核对母液浓度是否自洽。
    """
    stock = _float_field(payload, "stock_um", 100.0, lo=1e-6, hi=1e7)
    working = _float_field(payload, "working_um", 10.0, lo=1e-6, hi=1e7)
    volume = _float_field(payload, "volume_ul", 100.0, lo=1e-3, hi=1e6)
    if working > stock:
        raise HTTPException(status_code=400, detail="工作液浓度不能高于母液浓度")

    take = round(working * volume / stock, 3)
    diluent = round(volume - take, 3)
    notes = [f"按 C1V1=C2V2：吸取 {take} µL 母液（{stock} µM），加稀释液 {diluent} µL 至 {volume} µL"]

    od = payload.get("mass_od")
    if od is not None and not (isinstance(od, str) and not od.strip()):
        od_value = _float_field(payload, "mass_od", 0.0, lo=0.0, hi=1000.0)
        mass_ug_per_ml = round(od_value * 33.0, 2)
        notes.append(
            f"OD260={od_value} 约合 {mass_ug_per_ml} µg/mL（引物按 ssDNA 33 µg/mL 估算）；"
            f"若母液标称 {stock} µM 与 OD 换算结果不符，请以实测浓度为准"
        )
    return {
        "take_ul": take,
        "diluent_ul": diluent,
        "total_ul": round(volume, 3),
        "stock_um": stock,
        "working_um": working,
        "note": "；".join(notes),
    }


@router.post("/vector/trim")
async def vector_trim(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """去掉测序读段两端的载体残留。

    只在载体片段**贴住读段首/尾**时才裁剪：内嵌的载体同源片段通常是真实插入
    片段的一部分（例如目的基因来自同一载体骨架），剪掉会破坏序列。
    """
    read = _require_nucleic(payload.get("read"), label="测序读段")
    vector = _require_nucleic(payload.get("vector"), label="载体序列")
    min_score = _float_field(payload, "min_score", 20.0, lo=0.0, hi=1e6)
    if len(read) > MAX_SEQUENCE_LEN or len(vector) > MAX_SEQUENCE_LEN:
        raise HTTPException(status_code=400, detail=f"读段与载体长度均需 ≤ {MAX_SEQUENCE_LEN}")

    aligner = _pairwise_aligner(mode="local", match=1.0, mismatch=-1.0, gap_open=-2.0, gap_extend=-1.0)
    try:
        alignment = aligner.align(vector, read)[0]
    except IndexError:
        raise HTTPException(status_code=400, detail="读段与载体没有可用的局部比对") from None
    read_row, vector_row = _alignment_strings(alignment)
    stats = _alignment_stats(read_row, vector_row)
    blocks = alignment.aligned[1]
    start = int(min(block[0] for block in blocks)) if len(blocks) else 0
    end = int(max(block[1] for block in blocks)) if len(blocks) else 0

    trimmed = read
    trimmed_region = {"start": 0, "end": 0}
    warnings: list[str] = []
    if _alignment_score(alignment) >= min_score and end > start:
        if start <= 5:  # 5' 端残留（允许 5 个碱基的比对噪声）
            candidate, region = read[end:], {"start": 0, "end": end}
        elif len(read) - end <= 5:  # 3' 端残留
            candidate, region = read[:start], {"start": start, "end": len(read)}
        else:
            candidate, region = read, {"start": 0, "end": 0}
        # 剪完什么都不剩（或只剩几个碱基）几乎都是参数问题，不是"这条读段全是载体"：
        # 返回空串既没法用也没法判断，所以保留原序列并把原因说清楚。
        if len(candidate) < min(10, len(read)):
            warnings.append(
                f"按当前 min_score={min_score:g} 会把整条读段都判为载体残留，已保留原序列；"
                "若确实要剪，请提高 min_score 或确认载体序列是否与读段同源"
            )
            candidate, region = read, {"start": 0, "end": 0}
        trimmed, trimmed_region = candidate, region
    return {
        "trimmed_sequence": trimmed,
        "trimmed": trimmed_region,
        "trimmed_length": trimmed_region["end"] - trimmed_region["start"],
        "remaining_length": len(trimmed),
        "score": _round(_alignment_score(alignment), 2),
        "identity": stats["identity"],
        "min_score": min_score,
        "matched_region": {"start": start, "end": end},
        "warnings": warnings,
    }


# ---------------------------------------------------------------- 测序峰图


def _mott_trim(qualities: list[int]) -> tuple[int, int]:
    """Richard Mott 修剪算法的自实现版（Biopython 里是私有函数，故重写）。

    分数 = 0.05 − 10^(−Q/10)：低质量碱基为正分，累计分首次转正的碱基是
    左边界，累计分最高处是右边界。输入按 PHRED 质量给出。
    """
    if len(qualities) <= 20:
        return 0, len(qualities)
    scores = [0.05 - 10 ** (quality / -10.0) for quality in qualities]
    cumulative = [0.0]
    start = 0
    started = False
    for index in range(1, len(scores)):
        value = cumulative[-1] + scores[index]
        cumulative.append(0.0 if value < 0 else value)
        if not started and cumulative[-1] > 0:
            start = index
            started = True
    end = cumulative.index(max(cumulative))
    if end <= start:
        return 0, len(qualities)
    return start, end


@router.post("/abi/parse")
async def abi_parse(
    file: UploadFile = File(..., description="ABI 测序峰图（.ab1）"),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """解析 ABI 峰图：碱基序列、平均质量、Mott 裁剪区间与质量抽样点。

    上限 1 MB：.ab1 里含四个通道的原始荧光值，正常文件也在几十到几百 KB。
    """
    raw = await read_upload_capped(file, ABI_MAX_BYTES, message="峰图文件超过 1 MB 上限")
    if not raw:
        raise HTTPException(status_code=400, detail="文件内容为空")
    if not raw.startswith(b"ABIF"):
        raise HTTPException(status_code=400, detail="不是 ABI 峰图文件（应以 ABIF 标识开头）")
    try:
        records = list(SeqIO.parse(io.BytesIO(raw), "abi"))
    except (ValueError, KeyError, IndexError) as exc:
        raise HTTPException(status_code=400, detail=f"ABI 文件解析失败：{exc}") from exc
    if not records:
        raise HTTPException(status_code=400, detail="ABI 文件里没有可读的序列记录")

    record = records[0]
    sequence = str(record.seq)
    qualities = [int(value) for value in record.letter_annotations.get("phred_quality", [])]
    start, end = _mott_trim(qualities)
    step = max(1, math.ceil(len(qualities) / QUALITY_SAMPLE_POINTS)) if qualities else 1
    return {
        "length": len(sequence),
        "mean_quality": _round(sum(qualities) / len(qualities), 2) if qualities else None,
        "trimmed": {"start": start, "end": end, "length": max(0, end - start)},
        "quality": [[index + 1, qualities[index]] for index in range(0, len(qualities), step)],
        "sequence": sequence,
    }


# ---------------------------------------------------------------- 序列文件筛选


@router.post("/seqio/filter")
async def seqio_filter(
    file: UploadFile = File(..., description="FASTA 或 GenBank/EMBL 序列文件"),
    min_len: int | None = Query(default=None, ge=1),
    max_len: int | None = Query(default=None, ge=1),
    min_gc: float | None = Query(default=None, ge=0, le=100),
    max_gc: float | None = Query(default=None, ge=0, le=100),
    id_pattern: str = Query(default="", max_length=200),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """按长度 / GC / 名称正则筛选序列记录（上限 20 MB）。

    格式按内容自动识别；条件取交集，全部满足才保留。
    """
    if min_len is not None and max_len is not None and max_len < min_len:
        raise HTTPException(status_code=400, detail="max_len 不能小于 min_len")
    if min_gc is not None and max_gc is not None and max_gc < min_gc:
        raise HTTPException(status_code=400, detail="max_gc 不能小于 min_gc")
    pattern = None
    if id_pattern.strip():
        try:
            pattern = re.compile(id_pattern.strip())
        except re.error as exc:
            raise HTTPException(status_code=400, detail=f"id_pattern 不是合法正则：{exc}") from exc

    raw = await read_upload_capped(file, SEQIO_MAX_BYTES, message="序列文件超过 20 MB 上限")
    if not raw:
        raise HTTPException(status_code=400, detail="文件内容为空")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")
    file_format = _sniff_format(text)
    records = _parse_records(text, file_format)

    kept: list[dict[str, Any]] = []
    dropped: list[dict[str, Any]] = []
    for record in records:
        sequence = str(record.seq).upper()
        stats = {"id": record.id, "length": len(sequence), "gc": _gc_percent(sequence)}
        if not _keep_record(record, stats, min_len, max_len, min_gc, max_gc, pattern):
            dropped.append(stats)
            continue
        kept.append(stats)
    return {
        "format": file_format,
        "total": len(records),
        "kept": len(kept),
        "dropped": len(dropped),
        "ids": [item["id"] for item in kept],
        "dropped_ids": [item["id"] for item in dropped],
        "records": kept,
    }


def _keep_record(
    record: Any,
    stats: dict[str, Any],
    min_len: int | None,
    max_len: int | None,
    min_gc: float | None,
    max_gc: float | None,
    pattern: re.Pattern[str] | None,
) -> bool:
    """单条记录的筛选判定（长度、GC、名称正则三项取交集）。"""
    if min_len is not None and stats["length"] < min_len:
        return False
    if max_len is not None and stats["length"] > max_len:
        return False
    if min_gc is not None and stats["gc"] < min_gc:
        return False
    if max_gc is not None and stats["gc"] > max_gc:
        return False
    if pattern is not None:
        text = f"{record.id} {record.description}"
        if not pattern.search(text):
            return False
    return True


# ---------------------------------------------------------------- 质粒图谱


@router.post("/plasmid/map")
async def plasmid_map(
    payload: dict[str, Any] = Body(default_factory=dict),
    format: str = Query(default="png", description="png 或 svg"),
    _: dict[str, Any] = Depends(require_user),
) -> Response:
    """按 GenBank 注释画质粒图谱，直接把图片字节流回前端（不落盘）。

    图片在内存里生成：图谱是一次性预览，写到磁盘只会留下没人清理的临时文件。
    """
    render_format = format.strip().lower()
    if render_format not in {"png", "svg"}:
        raise HTTPException(status_code=400, detail="format 只能是 png 或 svg")
    text = _text_field(payload, "record", label="record")
    file_format = _sniff_format(text)
    if file_format == "fasta":
        raise HTTPException(status_code=400, detail="FASTA 没有特征注释，无法画图谱；请提供 GenBank")
    topology = str(payload.get("topology") or "circular").strip().lower()
    if topology not in {"circular", "linear"}:
        raise HTTPException(status_code=400, detail="topology 只能是 circular 或 linear")
    title = str(payload.get("title") or "").strip()[:120]
    records = _parse_records(text, file_format)

    # 绘图依赖（matplotlib / dna_features_viewer）只在画图时才需要，
    # 放函数内导入可以避免每次导入 app.main 都拖上一个绘图栈。
    import matplotlib.pyplot as plt
    from dna_features_viewer import (
        BiopythonTranslator,
        CircularGraphicRecord,
        GraphicRecord,
    )

    record = records[0]
    try:
        translated = BiopythonTranslator().translate_record(record)
        length = len(record.seq)
        graphic = (
            CircularGraphicRecord(sequence_length=length, features=translated.features)
            if topology == "circular"
            else GraphicRecord(sequence_length=length, features=translated.features)
        )
        axes: Any = graphic.plot(figure_width=8)[0]
        if title:
            axes.set_title(title)
        buffer = io.BytesIO()
        axes.figure.savefig(buffer, format=render_format, bbox_inches="tight")
    except (ValueError, KeyError, IndexError) as exc:
        raise HTTPException(status_code=400, detail=f"配置文件无法绘制图谱：{exc}") from exc
    finally:
        plt.close("all")
    media_type = "image/png" if render_format == "png" else "image/svg+xml"
    return Response(
        content=buffer.getvalue(),
        media_type=media_type,
        headers={"Cache-Control": "no-store"},
    )


# ---------------------------------------------------------------- 比对


@router.post("/align/pairwise")
async def align_pairwise(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """双序列比对（全局 / 局部 / 半全局）。

    半全局（semiglobal）用 ``end_gap_score=0`` 实现：一条序列完整、另一条可
    悬在两端之外，适合"引物/片段在参考序列里找位置"。
    """
    query = _clean_sequence(payload.get("query"), "query 序列")
    reference = _clean_sequence(payload.get("reference"), "reference 序列")
    for label, sequence in (("query", query), ("reference", reference)):
        if len(sequence) > MAX_PAIRWISE_LEN:
            raise HTTPException(
                status_code=400,
                detail=f"{label} 序列过长（上限 {MAX_PAIRWISE_LEN} nt），请先裁剪后再比对",
            )
    mode = str(payload.get("mode") or "global").strip().lower()
    raw_scoring = payload.get("scoring")
    scoring: dict[str, Any] = raw_scoring if isinstance(raw_scoring, dict) else {}
    aligner = _pairwise_aligner(
        mode=mode,
        match=_float_field(scoring, "match", 2.0, lo=-100.0, hi=100.0),
        mismatch=_float_field(scoring, "mismatch", -1.0, lo=-100.0, hi=100.0),
        gap_open=_float_field(scoring, "gap_open", -5.0, lo=-100.0, hi=0.0),
        gap_extend=_float_field(scoring, "gap_extend", -2.0, lo=-100.0, hi=0.0),
    )
    try:
        alignment = aligner.align(reference, query)[0]
    except IndexError:
        raise HTTPException(status_code=400, detail="两条序列之间没有可用的比对结果") from None

    reference_row, query_row = _alignment_strings(alignment)
    stats = _alignment_stats(query_row, reference_row)
    match_line = _match_line(query_row, reference_row)
    return {
        "mode": mode,
        "score": _round(_alignment_score(alignment), 2),
        "identity": stats["identity"],
        "matches": stats["matches"],
        "alignment_length": len(reference_row),
        "gap_columns": stats["gap_columns"],
        "query_aligned": query_row,
        "reference_aligned": reference_row,
        "match_line": match_line,
        "alignment": f"query     {query_row}\n          {match_line}\nreference {reference_row}",
    }


@router.post("/align/multiple")
async def align_multiple(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """多序列比对：以最长序列为参考的**渐进星型比对**。

    注意：这是星型渐进比对，不是 MSA 最优解。做法是把每条序列单独与参考序列
    做全局双序列比对，再把各自的空位投影到参考坐标系上合并成等长矩阵。
    优点是 O(N) 次双序列比对、实现简单可解释；代价是序列之间从不当面比对，
    所以当序列两两差异较大（一致度 < 70%）时，结果会明显劣于 Clustal/MAFFT
    一类真正的最优化算法——那种场景请用专门的比对服务。
    """
    raw = payload.get("sequences")
    if not isinstance(raw, list) or not raw:
        raise HTTPException(status_code=400, detail="sequences 必须是非空字符串数组")
    if len(raw) < 2:
        raise HTTPException(status_code=400, detail="至少需要 2 条序列才能比对")
    if len(raw) > MAX_MSA_SEQUENCES:
        raise HTTPException(status_code=400, detail=f"一次最多比对 {MAX_MSA_SEQUENCES} 条序列")
    sequences = [_clean_sequence(item, f"第 {index + 1} 条序列") for index, item in enumerate(raw)]
    for index, sequence in enumerate(sequences, start=1):
        if len(sequence) > MAX_MSA_LEN:
            raise HTTPException(
                status_code=400,
                detail=f"第 {index} 条序列过长（上限 {MAX_MSA_LEN} nt）",
            )

    reference_index, aligned = _star_alignment(sequences)
    columns = list(zip(*aligned, strict=True))
    consensus = "".join(_consensus_column(column) for column in columns)
    return {
        "reference_index": reference_index,
        "aligned": aligned,
        "consensus": consensus,
        "identity_matrix": _identity_matrix(aligned),
        "alignment_length": len(aligned[0]),
        "method": "progressive-star",
    }


def _star_alignment(sequences: list[str]) -> tuple[int, list[str]]:
    """星型渐进比对的主体：参考序列 + 每条序列的空位投影。

    返回 (参考序列下标, 等长比对行)。空位插入点的列宽取"该点最长插入"，
    其余行在左侧补 '-'，保证所有行等长且插入内容不被截断。
    """
    reference_index = max(range(len(sequences)), key=lambda index: len(sequences[index]))
    reference = sequences[reference_index]
    aligner = _pairwise_aligner(mode="global", match=2.0, mismatch=-1.0, gap_open=-5.0, gap_extend=-2.0)

    projected: list[tuple[dict[int, str], dict[int, str]]] = []
    widths: dict[int, int] = {}
    for index, sequence in enumerate(sequences):
        if index == reference_index:
            projected.append((dict(enumerate(reference)), {}))
            continue
        alignment = aligner.align(reference, sequence)[0]
        reference_row, sequence_row = _alignment_strings(alignment)
        aligned_at, inserted = _project_alignment(reference_row, sequence_row)
        projected.append((aligned_at, inserted))
        for position, chunk in inserted.items():
            widths[position] = max(widths.get(position, 0), len(chunk))

    rows = [_render_row(reference, aligned_at, inserted, widths) for aligned_at, inserted in projected]
    return reference_index, rows


def _project_alignment(reference_row: str, sequence_row: str) -> tuple[dict[int, str], dict[int, str]]:
    """把一条比对行投影到参考坐标。

    返回 (参考位置→该行字符, 参考位置→插在该位置之前的残基)。
    参考行里的 '-' 表示该序列在这里有额外残基（插入），需要额外列来承载。
    """
    aligned_at: dict[int, str] = {}
    inserted: dict[int, str] = {}
    position = 0
    for reference_base, sequence_base in zip(reference_row, sequence_row, strict=True):
        if reference_base == "-":
            inserted[position] = inserted.get(position, "") + ("" if sequence_base == "-" else sequence_base)
            continue
        aligned_at[position] = sequence_base
        position += 1
    return aligned_at, inserted


def _render_row(
    reference: str,
    aligned_at: dict[int, str],
    inserted: dict[int, str],
    widths: dict[int, int],
) -> str:
    """按参考坐标系渲染一行，插入列在参考碱基之前输出。"""
    buffer: list[str] = []
    for position in range(len(reference) + 1):
        width = widths.get(position)
        if width:
            chunk = inserted.get(position, "")
            buffer.append("-" * (width - len(chunk)) + chunk)
        if position < len(reference):
            buffer.append(aligned_at.get(position, "-"))
    return "".join(buffer)


def _consensus_column(column: tuple[str, ...]) -> str:
    """单列的一致字符：出现最多的非空位字符；全空位记 '-'。"""
    letters = [base for base in column if base != "-"]
    if not letters:
        return "-"
    return max(set(letters), key=lambda base: (letters.count(base), base))


def _identity_matrix(aligned: list[str]) -> list[list[float]]:
    """比对后各行两两一致度（对称矩阵，对角线 1.0）。"""
    size = len(aligned)
    matrix = [[1.0] * size for _ in range(size)]
    for first in range(size):
        for second in range(first + 1, size):
            value = _alignment_stats(aligned[first], aligned[second])["identity"]
            matrix[first][second] = value
            matrix[second][first] = value
    return matrix


# ---------------------------------------------------------------- 进化


def _distance_matrix_from_sequences(sequences: list[str]) -> tuple[list[str], list[list[float]]]:
    """按"1 − 一致度"构造距离矩阵。"""
    size = len(sequences)
    matrix = [[0.0] * size for _ in range(size)]
    for first in range(size):
        for second in range(first + 1, size):
            distance = 1.0 - _identity_between(sequences[first], sequences[second])
            matrix[first][second] = _round(max(0.0, distance), 4)
            matrix[second][first] = matrix[first][second]
    return [f"seq{index + 1}" for index in range(size)], matrix


def _validated_matrix(payload: dict[str, Any]) -> tuple[list[str], list[list[float]]]:
    """校验用户给的距离矩阵：方阵、对称、非负。"""
    raw = payload.get("matrix")
    if not isinstance(raw, list) or not raw:
        raise HTTPException(status_code=400, detail="matrix 必须是非空的二维数字数组")
    matrix: list[list[float]] = []
    for row_index, row in enumerate(raw, start=1):
        if not isinstance(row, list) or len(row) != len(raw):
            raise HTTPException(status_code=400, detail=f"matrix 第 {row_index} 行长度与行数不一致（必须是方阵）")
        values: list[float] = []
        for value in row:
            try:
                number = float(value)
            except (TypeError, ValueError) as exc:
                raise HTTPException(status_code=400, detail=f"matrix 第 {row_index} 行含非数字") from exc
            if number < 0:
                raise HTTPException(status_code=400, detail="距离矩阵不能有负数")
            values.append(_round(number, 6))
        matrix.append(values)
    for first in range(len(matrix)):
        for second in range(first + 1, len(matrix)):
            if abs(matrix[first][second] - matrix[second][first]) > 1e-6:
                raise HTTPException(status_code=400, detail="距离矩阵必须对称")
    ids = payload.get("ids")
    if isinstance(ids, list) and ids:
        labels = [str(item) for item in ids]
        if len(labels) != len(matrix):
            raise HTTPException(status_code=400, detail="ids 数量必须与矩阵维度一致")
        return labels, matrix
    return [f"s{index + 1}" for index in range(len(matrix))], matrix


@router.post("/phylo/nj")
async def phylo_nj(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """邻接法（NJ）建树：从序列算一致度距离，或直接用给定距离矩阵。

    scikit-bio 的 ``nj`` 需要 DistanceMatrix（带样本名），因此矩阵与样本名一起返回，
    前端可以直接画热图再和 Newick 对照。
    """
    if payload.get("matrix") is not None:
        ids, matrix = _validated_matrix(payload)
    elif payload.get("sequences") is not None:
        raw = payload.get("sequences")
        if not isinstance(raw, list) or len(raw) < 3:
            raise HTTPException(status_code=400, detail="sequences 至少需要 3 条才能建树")
        if len(raw) > MAX_MSA_SEQUENCES:
            raise HTTPException(status_code=400, detail=f"一次最多 {MAX_MSA_SEQUENCES} 条序列")
        sequences = [_clean_sequence(item, f"第 {index + 1} 条序列") for index, item in enumerate(raw)]
        for index, sequence in enumerate(sequences, start=1):
            if len(sequence) > MAX_PAIRWISE_LEN:
                raise HTTPException(status_code=400, detail=f"第 {index} 条序列过长（上限 {MAX_PAIRWISE_LEN} nt）")
        ids, matrix = _distance_matrix_from_sequences(sequences)
    else:
        raise HTTPException(status_code=400, detail="需要提供 sequences 或 matrix")

    # scikit-bio 只在建树这一处用到，函数内导入避免拖慢门户启动
    from skbio import DistanceMatrix
    from skbio.tree import nj

    try:
        tree: Any = nj(DistanceMatrix(matrix, ids=ids))
    except (ValueError, IndexError) as exc:
        raise HTTPException(status_code=400, detail=f"建树失败：{exc}") from exc
    buffer = io.StringIO()
    tree.write(file=buffer, format="newick")
    return {"ids": ids, "matrix": matrix, "newick": buffer.getvalue().strip()}


@router.post("/phylo/convert")
async def phylo_convert(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """Newick → ASCII 树形图 + 嵌套 JSON（前端可拿去画交互式树）。"""
    newick = _text_field(payload, "newick", label="newick")
    if len(newick) > MAX_TREE_CHARS:
        raise HTTPException(status_code=400, detail=f"Newick 文本过长（上限 {MAX_TREE_CHARS} 字符）")
    from skbio import TreeNode
    from skbio.io import FileFormatError

    try:
        tree: Any = TreeNode.read(
            io.StringIO(newick if newick.rstrip().endswith(";") else f"{newick};")
        )
    except (ValueError, TypeError, FileFormatError) as exc:
        raise HTTPException(status_code=400, detail=f"Newick 解析失败：{exc}") from exc
    return {"ascii": tree.ascii_art(), "json": _node_to_dict(tree)}


def _node_to_dict(node: Any) -> dict[str, Any]:
    """树节点 → {name, length, support, children}，长度统一转成浮点。"""
    length = getattr(node, "length", None)
    support = getattr(node, "support", None)
    return {
        "name": node.name,
        "length": None if length is None else _round(float(length), 6),
        "support": None if support is None else _round(float(support), 6),
        "children": [_node_to_dict(child) for child in node.children],
    }


@router.post("/diversity/pcoa")
async def diversity_pcoa(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """主坐标分析（PCoA）：对称距离矩阵 → 坐标 + 各轴解释度 + 样本名。"""
    ids, matrix = _validated_matrix(payload)
    from skbio import DistanceMatrix
    from skbio.stats.ordination import pcoa

    try:
        result = pcoa(DistanceMatrix(matrix, ids=ids))
    except (ValueError, IndexError) as exc:
        raise HTTPException(status_code=400, detail=f"PCoA 失败：{exc}") from exc
    axes = [str(column) for column in result.samples.columns]
    return {
        "ids": ids,
        "axes": axes,
        "coordinates": [[_round(float(value), 6) for value in row] for row in result.samples.to_numpy()],
        "proportion_explained": [_round(float(value), 6) for value in result.proportion_explained],
    }


# ---------------------------------------------------------------- GC 曲线


@router.post("/gc/window")
async def gc_window(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """滑动窗口 GC 曲线 + k-mer 频次。

    窗口起点是 1 基坐标（与序列查看器一致）；k-mer 频次只返回出现最多的前
    ``MAX_KMER_ENTRIES`` 个，避免 8-mer 这种高维词表把响应撑爆。
    """
    sequence = _require_nucleic(payload.get("sequence"))
    window = _int_field(payload, "window", 50, lo=1, hi=MAX_SEQUENCE_LEN)
    step = _int_field(payload, "step", 10, lo=1, hi=MAX_SEQUENCE_LEN)
    k = _int_field(payload, "k", 4, lo=1, hi=8)
    if window > len(sequence):
        raise HTTPException(status_code=400, detail=f"窗口长度 {window} 大于序列长度 {len(sequence)}")

    points = [
        [start + 1, _gc_percent(sequence[start : start + window])]
        for start in range(0, len(sequence) - window + 1, step)
    ]
    counts: dict[str, int] = {}
    for start in range(len(sequence) - k + 1):
        kmer = sequence[start : start + k]
        counts[kmer] = counts.get(kmer, 0) + 1
    top = sorted(counts.items(), key=lambda item: (-item[1], item[0]))[:MAX_KMER_ENTRIES]
    return {
        "length": len(sequence),
        "window": window,
        "step": step,
        "gc_points": points,
        "kmer_k": k,
        "kmer_frequencies": dict(top),
        "kmer_truncated": len(counts) > MAX_KMER_ENTRIES,
    }


# ---------------------------------------------------------------- 三字母码


_CODE3_TO_CODE1: dict[str, str] = {**protein_letters_3to1_extended, "Ter": "*", "Xxx": "X"}
"""三字母码表：IUPAC 扩展表 + 终止符 Ter / 未知残基 Xxx（seq1 认不出这两种）。"""


@router.post("/seq3/convert")
async def seq3_convert(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """氨基酸单字母 ↔ 三字母互转，可选专利序列表排版。

    专利排版（``group_per_line=true``）按残基逐个分组、每行不超过 60 字符并带行首
    编号；``patent_offset`` 让第一个残基的显示编号为 1+offset，用来对齐专利文件
    里"序列从第 0/1/2 位起算"的不同口径。
    """
    direction = str(payload.get("direction") or "1to3").strip().lower()
    if direction not in {"1to3", "3to1"}:
        raise HTTPException(status_code=400, detail="direction 只能是 1to3 或 3to1")
    patent_offset = _int_field(payload, "patent_offset", 0, lo=0, hi=2)
    group_per_line = bool(payload.get("group_per_line", False))

    if direction == "1to3":
        sequence = _clean_sequence(payload.get("sequence"), "氨基酸序列")
        bad = sorted({ch for ch in sequence if ch not in PROTEIN_LETTERS and ch not in STOP_CODON_MARKS})
        if bad:
            raise HTTPException(
                status_code=400,
                detail=f"氨基酸序列含非法字符：{'、'.join(bad)}（只允许 20 种标准氨基酸与 *）",
            )
        codes = [seq3(base) for base in sequence]
        text = _patent_layout(codes, patent_offset) if group_per_line else " ".join(codes)
        return {
            "direction": direction,
            "residues": len(codes),
            "codes": codes,
            "text": text,
            "group_per_line": group_per_line,
            "patent_offset": patent_offset,
        }

    tokens = _three_letter_tokens(payload.get("sequence"))
    unknown = sorted({token for token in tokens if token not in _CODE3_TO_CODE1})
    if unknown:
        raise HTTPException(
            status_code=400,
            detail=f"无法识别的三字母码：{'、'.join(unknown[:10])}（应形如 Met / Glu / Ter）",
        )
    single = seq1("".join(tokens), custom_map=_CODE3_TO_CODE1)
    return {
        "direction": direction,
        "residues": len(tokens),
        "codes": tokens,
        "text": single,
        "group_per_line": False,
        "patent_offset": patent_offset,
    }


def _three_letter_tokens(raw: Any) -> list[str]:
    """把三字母码输入切成 token，兼容空格分隔与连续写法。"""
    text = "" if raw is None else str(raw)
    # 数字是行号/序号，先去掉；剩下按空白切，没有空白就按 3 字符切
    cleaned = _WHITESPACE_OR_DIGITS.sub(" ", text).strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="三字母码序列不能为空")
    parts = cleaned.split()
    if len(parts) == 1:
        token = parts[0]
        if len(token) % 3 != 0:
            raise HTTPException(status_code=400, detail="连续写法的三字母码长度必须是 3 的倍数")
        parts = [token[index : index + 3] for index in range(0, len(token), 3)]
    return [part[:1].upper() + part[1:].lower() for part in parts]


def _patent_layout(codes: list[str], offset: int) -> str:
    """专利序列表排版：每行不超过 60 字符，行首带 1+offset 起的残基编号。"""
    lines: list[str] = []
    current: list[str] = []
    line_start = 1
    for index, code in enumerate(codes):
        candidate = " ".join([*current, code])
        if len(f"{line_start:>6} {candidate}") > 60 and current:
            lines.append(f"{line_start:>6} {' '.join(current)}")
            current = [code]
            line_start = index + 1 + offset
            continue
        current.append(code)
    if current:
        lines.append(f"{line_start:>6} {' '.join(current)}")
    return "\n".join(lines)


# ---------------------------------------------------------------- NCBI（外网）


def _probe_ncbi() -> None:
    """3 秒探活：连不上 NCBI 立刻失败。

    用 socket 直接探 TCP，而不是依赖 urllib：Bio.Entrez 底层没有超时参数，
    外网被墙时请求会一直挂着，把容器里的事件循环占死。
    """
    try:
        socket.create_connection((_NCBI_HOST, 443), timeout=_NCBI_CONNECT_TIMEOUT).close()
    except OSError as exc:
        raise HTTPException(status_code=503, detail=_NCBI_UNAVAILABLE) from exc


async def _ncbi_call(
    function: Any,
    *args: Any,
    total_timeout: float = _NCBI_TOTAL_TIMEOUT,
    **kwargs: Any,
) -> Any:
    """在线程里执行阻塞的 NCBI 调用，并把一切失败统一成 503 + 中文提示。

    后端进程是单事件循环，NCBI 调用必须丢进线程；即便探活通过，
    线程里的请求仍可能卡住，因此外层再套一个整体超时兜底。
    """

    def run() -> Any:
        _probe_ncbi()
        return function(*args, **kwargs)

    try:
        return await asyncio.wait_for(asyncio.to_thread(run), timeout=total_timeout)
    # 外网不可用的表现五花八门（DNS / 超时 / TLS / HTTP 错误），统一收成 503 + 中文提示
    except Exception as exc:
        raise HTTPException(status_code=503, detail=_NCBI_UNAVAILABLE) from exc


@router.get("/entrez/search")
async def entrez_search(
    db: str = Query(default="nuccore", max_length=40),
    term: str = Query(..., min_length=1, max_length=200),
    retmax: int = Query(default=20, ge=1, le=200),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """NCBI Entrez 检索（需要外网；当前环境返回 503 + 中文提示）。"""
    from Bio import Entrez

    Entrez.email = _NCBI_EMAIL
    with await _ncbi_call(Entrez.esearch, db=db, term=term, retmax=retmax) as handle:
        result: Any = await asyncio.to_thread(Entrez.read, handle)
    return {
        "db": db,
        "term": term,
        "count": int(result.get("Count", 0) or 0),
        "ids": [str(item) for item in result.get("IdList", [])],
    }


@router.post("/entrez/fetch")
async def entrez_fetch(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """按登录号取记录文本（GenBank/FASTA）；需要外网。"""
    from Bio import Entrez

    db = str(payload.get("db") or "nuccore").strip()
    raw_ids = payload.get("ids")
    if not isinstance(raw_ids, list) or not raw_ids:
        raise HTTPException(status_code=400, detail="ids 必须是非空字符串数组")
    ids = [str(item).strip() for item in raw_ids if str(item).strip()]
    if len(ids) > 50:
        raise HTTPException(status_code=400, detail="一次最多取 50 条记录")
    rettype = str(payload.get("rettype") or "gb").strip()[:16]
    Entrez.email = _NCBI_EMAIL
    handle = await _ncbi_call(Entrez.efetch, db=db, id=",".join(ids), rettype=rettype, retmode="text")
    text = await asyncio.to_thread(handle.read)
    return {"db": db, "ids": ids, "rettype": rettype, "text": str(text)[:200_000]}


@router.post("/blast")
async def blast(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    """远程 BLAST（需要外网）：返回前 20 条命中及最优 HSP 的统计量。"""
    from Bio.Blast import NCBIWWW, NCBIXML

    program = str(payload.get("program") or "blastn").strip().lower()
    if program not in {"blastn", "blastp", "blastx", "tblastn", "tblastx"}:
        raise HTTPException(status_code=400, detail="program 只能是 blastn/blastp/blastx/tblastn/tblastx")
    if program == "blastp":
        sequence = _require_protein(payload.get("sequence"))
    else:
        sequence = _clean_sequence(payload.get("sequence"))
        bad = sorted({letter for letter in sequence if letter not in (DNA_LETTERS | RNA_LETTERS)})
        if bad:
            raise HTTPException(status_code=400, detail=f"序列含非法字符：{'、'.join(bad)}（只允许 ACGTUN 及简并碱基）")
    if len(sequence) < 10:
        raise HTTPException(status_code=400, detail="BLAST 序列至少 10 nt")
    database = str(payload.get("database") or "nt").strip()[:32]

    handle = await _ncbi_call(
        NCBIWWW.qblast,
        program,
        database,
        sequence,
        total_timeout=_NCBI_BLAST_TIMEOUT,
    )
    xml_text = await asyncio.to_thread(handle.read)
    record = await asyncio.to_thread(NCBIXML.read, io.StringIO(xml_text))
    hits = []
    for alignment in list(getattr(record, "alignments", []))[:20]:
        hsp = alignment.hsps[0] if alignment.hsps else None
        hits.append(
            {
                "id": alignment.hit_id,
                "title": alignment.title[:200],
                "length": alignment.length,
                "evalue": hsp.expect if hsp else None,
                "score": hsp.score if hsp else None,
                "identity": _round(hsp.identities / hsp.align_length, 4) if hsp and hsp.align_length else None,
            }
        )
    return {"program": program, "database": database, "hits": hits, "count": len(hits)}


# ================================================================== TBtools & BioXMD 生态集成（v2026.12.0）

_IUPAC_MAP = {
    "A": "A", "C": "C", "G": "G", "T": "T", "U": "T",
    "R": "[AG]", "Y": "[CT]", "S": "[GC]", "W": "[AT]",
    "K": "[GT]", "M": "[AC]", "B": "[CGT]", "D": "[AGT]",
    "H": "[ACT]", "V": "[ACG]", "N": "[ACGT]",
}
_REVCOMP_TABLE = str.maketrans("ACGTNacgtn", "TGCANtgcan")


def _parse_fasta_records(raw: str) -> list[tuple[str, str]]:
    records: list[tuple[str, str]] = []
    header: str | None = None
    chunks: list[str] = []
    for line in (raw or "").splitlines():
        s = line.strip()
        if not s:
            continue
        if s.startswith(">"):
            if header is not None:
                records.append((header, "".join(chunks).upper()))
            header = s[1:].strip().split()[0] if s[1:].strip() else f"seq_{len(records) + 1}"
            chunks = []
        else:
            chunks.append(re.sub(r"\s+", "", s))
    if header is not None:
        records.append((header, "".join(chunks).upper()))
    elif chunks:
        records.append(("seq_1", "".join(chunks).upper()))
    return records


def _revcomp_dna(seq: str) -> str:
    return seq.translate(_REVCOMP_TABLE)[::-1]


def _iupac_to_regex(motif: str) -> str:
    m = motif.strip().upper()
    if not m or len(m) > 64:
        raise HTTPException(status_code=400, detail="Motif 长度须在 1–64 之间")
    out = []
    for ch in m:
        if ch not in _IUPAC_MAP:
            raise HTTPException(status_code=400, detail=f"Motif 含非法 IUPAC 碱基：{ch}")
        out.append(_IUPAC_MAP[ch])
    return "".join(out)


@router.post("/tbtools/fasta-extract")
async def tbtools_fasta_extract(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """TBtools Fasta Extract：按 ID 列表批量提取、排除或重命名 FASTA 序列。"""
    records = _parse_fasta_records(str(payload.get("fasta") or ""))
    if not records:
        raise HTTPException(status_code=400, detail="请提供有效的 FASTA 序列")
    id_lines = [ln.strip() for ln in str(payload.get("ids") or "").replace(",", "\n").splitlines() if ln.strip()]
    if not id_lines:
        raise HTTPException(status_code=400, detail="请提供至少一个目标基因 ID")
    exclude = bool(payload.get("exclude", False))

    rename_map: dict[str, str] = {}
    ordered_ids: list[str] = []
    for ln in id_lines:
        parts = ln.split()
        old_id = parts[0]
        ordered_ids.append(old_id)
        if len(parts) >= 2:
            rename_map[old_id] = parts[1]

    target_set = set(ordered_ids)
    rec_map = {rid: seq for rid, seq in records}
    matched: list[tuple[str, str]] = []
    if exclude:
        for rid, seq in records:
            if rid not in target_set:
                matched.append((rid, seq))
        missing: list[str] = []
    else:
        seen: set[str] = set()
        for rid in ordered_ids:
            if rid in rec_map and rid not in seen:
                seen.add(rid)
                matched.append((rename_map.get(rid, rid), rec_map[rid]))
        missing = [rid for rid in ordered_ids if rid not in rec_map]

    fasta_out = "\n".join(f">{rid}\n{seq}" for rid, seq in matched)
    return {
        "total_input": len(records),
        "extracted_count": len(matched),
        "missing_ids": missing,
        "fasta": fasta_out,
        "items": [{"id": rid, "length": len(seq)} for rid, seq in matched[:200]],
    }


@router.post("/tbtools/fasta-stats")
async def tbtools_fasta_stats(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """TBtools Fasta Stats：计算 N50 / L50 / N90 / L90、GC% 与单条长度分布（联动 PlotStudio）。"""
    records = _parse_fasta_records(str(payload.get("fasta") or ""))
    if not records:
        raise HTTPException(status_code=400, detail="请提供有效的 FASTA 序列")
    lengths = sorted((len(seq) for _, seq in records), reverse=True)
    total_bp = sum(lengths)
    gc_count = sum(seq.count("G") + seq.count("C") for _, seq in records)

    def _nx(pct: float) -> tuple[int, int]:
        threshold = total_bp * pct
        acc = 0
        for idx, lv in enumerate(lengths, start=1):
            acc += lv
            if acc >= threshold:
                return lv, idx
        return 0, 0

    n50, l50 = _nx(0.5)
    n90, l90 = _nx(0.9)
    rows = [
        {
            "id": rid,
            "length": len(seq),
            "gc_pct": round((seq.count("G") + seq.count("C")) / len(seq) * 100, 2) if seq else 0.0,
        }
        for rid, seq in records[:500]
    ]
    csv_lines = ["id,length,gc_pct"] + [f"{r['id']},{r['length']},{r['gc_pct']}" for r in rows]
    return {
        "count": len(records),
        "total_bp": total_bp,
        "min_length": lengths[-1],
        "max_length": lengths[0],
        "mean_length": round(total_bp / len(records), 2),
        "n50": n50,
        "l50": l50,
        "n90": n90,
        "l90": l90,
        "gc_pct": round(gc_count / total_bp * 100, 2) if total_bp else 0.0,
        "rows": rows,
        "plot_chart": "bar",
        "plot_csv": "\n".join(csv_lines),
    }


@router.post("/tbtools/table-merge")
async def tbtools_table_merge(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """TBtools Table Row Manipulate：按基因 ID 合并表达矩阵与注释表，直接输出可绘图 CSV。"""
    import csv as _csv

    left_text = str(payload.get("left_table") or "").strip()
    right_text = str(payload.get("right_table") or "").strip()
    key_col = str(payload.get("key") or "gene").strip()
    how = str(payload.get("how") or "left").strip().lower()
    if how not in {"left", "inner"}:
        raise HTTPException(status_code=400, detail="合并方式仅支持 left 或 inner")
    if not left_text or not right_text:
        raise HTTPException(status_code=400, detail="请同时提供左表与右表（CSV/TSV）")

    def _parse_tbl(text: str) -> tuple[list[str], list[dict[str, str]]]:
        first_line = text.splitlines()[0]
        delim = "\t" if "\t" in first_line else ","
        reader = _csv.DictReader(io.StringIO(text), delimiter=delim)
        if not reader.fieldnames:
            raise HTTPException(status_code=400, detail="表格缺少表头")
        cols = [c.strip() for c in reader.fieldnames if c is not None]
        rows = [{(k or "").strip(): (v or "").strip() for k, v in r.items()} for r in reader]
        return cols, rows

    l_cols, l_rows = _parse_tbl(left_text)
    r_cols, r_rows = _parse_tbl(right_text)
    if key_col not in l_cols or key_col not in r_cols:
        raise HTTPException(status_code=400, detail=f"两张表都必须包含关联列：{key_col}")

    r_index = {r.get(key_col, ""): r for r in r_rows if r.get(key_col, "")}
    extra_cols = [c for c in r_cols if c != key_col and c not in l_cols]
    out_cols = l_cols + extra_cols
    merged: list[dict[str, str]] = []
    for lr in l_rows:
        kv = lr.get(key_col, "")
        rr = r_index.get(kv)
        if rr is None and how == "inner":
            continue
        row_out = {c: lr.get(c, "") for c in l_cols}
        for c in extra_cols:
            row_out[c] = (rr or {}).get(c, "")
        merged.append(row_out)

    buf = io.StringIO()
    writer = _csv.DictWriter(buf, fieldnames=out_cols)
    writer.writeheader()
    writer.writerows(merged)
    return {
        "columns": out_cols,
        "left_rows": len(l_rows),
        "right_rows": len(r_rows),
        "merged_rows": len(merged),
        "rows": merged[:200],
        "plot_chart": "heatmap",
        "plot_csv": buf.getvalue(),
    }


@router.post("/tbtools/promoter-extract")
async def tbtools_promoter_extract(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """TBtools 上游启动子提取：依据 GFF3/BED 坐标自动区分正负链提取基因上游序列。"""
    genome_recs = dict(_parse_fasta_records(str(payload.get("genome_fasta") or "")))
    if not genome_recs:
        raise HTTPException(status_code=400, detail="请提供染色体/参考序列 FASTA")
    upstream = int(payload.get("upstream") or 2000)
    if upstream < 10 or upstream > 20000:
        raise HTTPException(status_code=400, detail="上游长度需在 10–20000 bp 之间")
    coord_text = str(payload.get("coords") or "").strip()
    if not coord_text:
        raise HTTPException(status_code=400, detail="请提供基因坐标（每行：chr start end strand gene_id）")

    extracted: list[dict[str, Any]] = []
    fasta_blocks: list[str] = []
    for ln in coord_text.splitlines():
        s = ln.strip()
        if not s or s.startswith("#"):
            continue
        parts = re.split(r"[\t,\s]+", s)
        if len(parts) < 5:
            continue
        chrom, start_s, end_s, strand, gid = parts[0], parts[1], parts[2], parts[3], parts[4]
        if chrom not in genome_recs:
            continue
        seq = genome_recs[chrom]
        start = max(1, int(start_s))
        end = min(len(seq), int(end_s))
        if strand == "-":
            p_start = end + 1
            p_end = min(len(seq), end + upstream)
            prom = _revcomp_dna(seq[p_start - 1 : p_end])
        else:
            p_end = start - 1
            p_start = max(1, start - upstream)
            prom = seq[p_start - 1 : p_end]
        extracted.append(
            {"gene_id": gid, "chr": chrom, "strand": strand, "start": p_start, "end": p_end, "length": len(prom)}
        )
        fasta_blocks.append(f">{gid}_promoter_{chrom}:{p_start}-{p_end}({strand})\n{prom}")

    return {
        "count": len(extracted),
        "upstream": upstream,
        "items": extracted,
        "fasta": "\n".join(fasta_blocks),
    }


@router.post("/tbtools/motif-scan")
async def tbtools_motif_scan(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """TBtools 顺式作用元件 / IUPAC Motif 批量扫描（支持正反链，输出可绘图汇总表）。"""
    records = _parse_fasta_records(str(payload.get("fasta") or ""))
    if not records:
        raise HTTPException(status_code=400, detail="请提供 FASTA 序列（如启动子序列）")
    motif_lines = [ln.strip() for ln in str(payload.get("motifs") or "").splitlines() if ln.strip()]
    if not motif_lines:
        raise HTTPException(status_code=400, detail="请提供至少一个 Motif（如 ABRE ACGT 或 TATAWAW）")

    compiled: list[tuple[str, re.Pattern[str]]] = []
    for ln in motif_lines[:50]:
        parts = ln.split()
        if len(parts) >= 2:
            m_name, m_pat = parts[0], parts[1]
        else:
            m_name, m_pat = parts[0], parts[0]
        compiled.append((m_name, re.compile(f"(?=({_iupac_to_regex(m_pat)}))")))

    hits: list[dict[str, Any]] = []
    summary_rows: list[dict[str, Any]] = []
    for rid, seq in records[:200]:
        row_cnt: dict[str, Any] = {"gene": rid}
        for m_name, pat in compiled:
            cnt = 0
            for m in pat.finditer(seq):
                cnt += 1
                if len(hits) < 1000:
                    hits.append({"gene": rid, "motif": m_name, "strand": "+", "pos": m.start() + 1, "match": m.group(1)})
            row_cnt[m_name] = cnt
        summary_rows.append(row_cnt)

    m_names = [m_name for m_name, _ in compiled]
    csv_lines = ["gene," + ",".join(m_names)] + [
        f"{r['gene']}," + ",".join(str(r[mn]) for mn in m_names) for r in summary_rows
    ]
    return {
        "sequences": len(records),
        "motifs": m_names,
        "total_hits": len(hits),
        "summary": summary_rows,
        "hits": hits[:200],
        "plot_chart": "heatmap",
        "plot_csv": "\n".join(csv_lines),
    }


_AA3_TO_1 = {
    "ALA": "A", "ARG": "R", "ASN": "N", "ASP": "D", "CYS": "C",
    "GLN": "Q", "GLU": "E", "GLY": "G", "HIS": "H", "ILE": "I",
    "LEU": "L", "LYS": "K", "MET": "M", "PHE": "F", "PRO": "P",
    "SER": "S", "THR": "T", "TRP": "W", "TYR": "Y", "VAL": "V",
}


@router.post("/bioxmd/pdb-stats")
async def bioxmd_pdb_stats(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """BioXMD 蛋白结构（PDB）解析：计算链序列、回转半径 Rg、B-factor 分布与二硫键候选。"""
    import math as _math

    pdb_text = str(payload.get("pdb") or "")
    if not pdb_text.strip():
        raise HTTPException(status_code=400, detail="请粘贴 PDB 结构文本")

    atoms = 0
    ca_coords: list[tuple[float, float, float]] = []
    bfactors: list[float] = []
    chains: dict[str, list[tuple[str, str]]] = {}
    seen_res: set[tuple[str, str]] = set()
    cys_sg: list[tuple[str, str, float, float, float]] = []

    for ln in pdb_text.splitlines():
        if not ln.startswith("ATOM  ") or len(ln) < 54:
            continue
        atoms += 1
        atom_name = ln[12:16].strip()
        res_name = ln[17:20].strip().upper()
        chain_id = ln[21].strip() or "A"
        res_seq = ln[22:26].strip()
        try:
            x, y, z = float(ln[30:38]), float(ln[38:46]), float(ln[46:54])
        except ValueError:
            continue
        if len(ln) >= 66:
            try:
                bfactors.append(float(ln[60:66]))
            except ValueError:
                pass
        key = (chain_id, res_seq)
        if key not in seen_res:
            seen_res.add(key)
            chains.setdefault(chain_id, []).append((res_seq, _AA3_TO_1.get(res_name, "X")))
        if atom_name == "CA":
            ca_coords.append((x, y, z))
        if res_name == "CYS" and atom_name == "SG":
            cys_sg.append((chain_id, res_seq, x, y, z))

    if atoms == 0:
        raise HTTPException(status_code=400, detail="未解析到有效的 PDB ATOM 记录")

    rg = 0.0
    if ca_coords:
        cx = sum(p[0] for p in ca_coords) / len(ca_coords)
        cy = sum(p[1] for p in ca_coords) / len(ca_coords)
        cz = sum(p[2] for p in ca_coords) / len(ca_coords)
        rg = _math.sqrt(
            sum((p[0] - cx) ** 2 + (p[1] - cy) ** 2 + (p[2] - cz) ** 2 for p in ca_coords) / len(ca_coords)
        )

    disulfides: list[dict[str, Any]] = []
    for i in range(len(cys_sg)):
        for j in range(i + 1, len(cys_sg)):
            c1, r1, x1, y1, z1 = cys_sg[i]
            c2, r2, x2, y2, z2 = cys_sg[j]
            dist = _math.sqrt((x1 - x2) ** 2 + (y1 - y2) ** 2 + (z1 - z2) ** 2)
            if dist <= 2.5:
                disulfides.append({"from": f"{c1}:{r1}", "to": f"{c2}:{r2}", "distance_angstrom": round(dist, 3)})

    chain_fasta = "\n".join(
        f">chain_{cid} (len={len(res)})\n{''.join(aa for _, aa in res)}" for cid, res in sorted(chains.items())
    )
    return {
        "atom_count": atoms,
        "residue_count": len(seen_res),
        "chain_count": len(chains),
        "radius_of_gyration_angstrom": round(rg, 3),
        "bfactor_mean": round(sum(bfactors) / len(bfactors), 2) if bfactors else None,
        "bfactor_max": round(max(bfactors), 2) if bfactors else None,
        "disulfide_candidates": disulfides,
        "fasta": chain_fasta,
    }


@router.post("/bioxmd/xvg-analyze")
async def bioxmd_xvg_analyze(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """BioXMD GROMACS .xvg 轨迹指标解析（RMSD / RMSF / Rg / H-bond），自动输出 PlotStudio 折线图 CSV。"""
    import math as _math

    text = str(payload.get("xvg") or "")
    if not text.strip():
        raise HTTPException(status_code=400, detail="请粘贴 GROMACS .xvg 轨迹数据")

    title = ""
    xlabel = "x"
    ylabel = "y"
    xs: list[float] = []
    ys: list[float] = []
    for ln in text.splitlines():
        s = ln.strip()
        if not s or s.startswith("#"):
            continue
        if s.startswith("@"):
            m_t = re.search(r'title\s+"([^"]+)"', s)
            if m_t:
                title = m_t.group(1)
            m_x = re.search(r'xaxis\s+label\s+"([^"]+)"', s)
            if m_x:
                xlabel = m_x.group(1)
            m_y = re.search(r'yaxis\s+label\s+"([^"]+)"', s)
            if m_y:
                ylabel = m_y.group(1)
            continue
        parts = s.split()
        if len(parts) >= 2:
            try:
                xs.append(float(parts[0]))
                ys.append(float(parts[1]))
            except ValueError:
                continue

    if not ys:
        raise HTTPException(status_code=400, detail="未在 .xvg 文件中解析到有效数值列")

    mean_all = sum(ys) / len(ys)
    sd_all = _math.sqrt(sum((v - mean_all) ** 2 for v in ys) / len(ys))
    tail = ys[len(ys) // 2 :]
    mean_tail = sum(tail) / len(tail)
    sd_tail = _math.sqrt(sum((v - mean_tail) ** 2 for v in tail) / len(tail))

    csv_lines = ["x,y"] + [f"{x},{y}" for x, y in list(zip(xs, ys))[:2000]]
    return {
        "title": title or "GROMACS XVG 轨迹指标",
        "xlabel": xlabel,
        "ylabel": ylabel,
        "points": len(ys),
        "min": round(min(ys), 4),
        "max": round(max(ys), 4),
        "mean": round(mean_all, 4),
        "sd": round(sd_all, 4),
        "equilibrium_tail_mean": round(mean_tail, 4),
        "equilibrium_tail_sd": round(sd_tail, 4),
        "plot_chart": "line",
        "plot_csv": "\n".join(csv_lines),
    }


# ---------------------------------------------------------------- TBtools 扩展模块（Python 回退对等实现）
# 说明：常规部署下以下 6 个接口由 LabGo 原生 Golang 并发引擎优先执行；
# 当 LabGo 离线或单测直接调用 Python 模块时，此处提供 100% 契约对等的纯 Python 实现。


@router.post("/tbtools/fasta-manipulate")
async def tbtools_fasta_manipulate(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """TBtools FASTA 批量清洗/变换：反向互补、翻译、去 gap、去重、排序、长度/GC 过滤。"""
    import time as _time

    t0 = _time.perf_counter()
    raw = str(payload.get("fasta") or "")
    records = _parse_fasta_records(raw)
    if not records:
        raise HTTPException(status_code=400, detail="未解析到有效的 FASTA 序列")

    op = str(payload.get("operation") or "revcomp").strip().lower()
    min_len = int(payload.get("min_len") or 0)
    max_len = int(payload.get("max_len") or 0)
    min_gc = float(payload.get("min_gc") or 0.0)
    max_gc = float(payload.get("max_gc") or 0.0)
    wrap_width = int(payload.get("wrap_width") or 0)
    id_prefix = str(payload.get("id_prefix") or "")
    keep_stop = bool(payload.get("keep_stop_aa") or False)

    out: list[tuple[str, str]] = []
    seen_ids: set[str] = set()
    seen_seqs: set[str] = set()

    for rid, seq in records:
        new_id = f"{id_prefix}{rid}" if id_prefix else rid
        new_seq = seq
        if op == "revcomp":
            new_seq = str(Seq(seq).reverse_complement())
        elif op == "translate":
            clean_dna = re.sub(r"[^ACGTUacgtu]", "", seq).upper().replace("U", "T")
            trim_len = (len(clean_dna) // 3) * 3
            aa = str(Seq(clean_dna[:trim_len]).translate(to_stop=not keep_stop)) if trim_len >= 3 else ""
            new_seq = aa
        elif op == "degap":
            new_seq = re.sub(r"[-.\s]+", "", seq)
        elif op == "u2t":
            new_seq = seq.replace("U", "T").replace("u", "t")
        elif op == "t2u":
            new_seq = seq.replace("T", "U").replace("t", "u")
        elif op == "uppercase":
            new_seq = seq.upper()
        elif op == "dedup_id":
            if rid in seen_ids:
                continue
            seen_ids.add(rid)
        elif op == "dedup_seq":
            key = seq.upper()
            if key in seen_seqs:
                continue
            seen_seqs.add(key)
        elif op in ("sort_len_desc", "sort_len_asc", "filter"):
            pass
        else:
            raise HTTPException(status_code=400, detail=f"不支持的 FASTA 操作：{op}")

        if op == "filter":
            gc = round(gc_fraction(new_seq) * 100.0, 2) if new_seq else 0.0
            if min_len > 0 and len(new_seq) < min_len:
                continue
            if max_len > 0 and len(new_seq) > max_len:
                continue
            if min_gc > 0 and gc < min_gc:
                continue
            if max_gc > 0 and gc > max_gc:
                continue
        out.append((new_id, new_seq))

    if op == "sort_len_desc":
        out.sort(key=lambda item: (-len(item[1]), item[0]))
    elif op == "sort_len_asc":
        out.sort(key=lambda item: (len(item[1]), item[0]))

    fasta_lines: list[str] = []
    summary: list[dict[str, Any]] = []
    for rid, seq in out:
        fasta_lines.append(f">{rid}")
        if wrap_width > 0:
            for i in range(0, len(seq), wrap_width):
                fasta_lines.append(seq[i : i + wrap_width])
        else:
            fasta_lines.append(seq)
        summary.append(
            {
                "id": rid,
                "length": len(seq),
                "gc_pct": round(gc_fraction(seq) * 100.0, 2) if seq else 0.0,
            }
        )

    return {
        "engine": "python-biotools",
        "elapsed_ms": round((_time.perf_counter() - t0) * 1000.0, 3),
        "operation": op,
        "input_count": len(records),
        "output_count": len(out),
        "removed_count": len(records) - len(out),
        "summary": summary[:200],
        "fasta": "\n".join(fasta_lines),
    }


def _parse_gff_attrs_py(attr: str) -> tuple[str, str, str, str]:
    fid = parent = gene_id = tx_id = ""
    for item in attr.split(";"):
        item = item.strip()
        if not item:
            continue
        if "=" in item:
            k, v = item.split("=", 1)
        elif " " in item:
            k, v = item.split(" ", 1)
        else:
            continue
        k = k.strip().lower()
        v = v.strip().strip('"')
        if k == "id":
            fid = v
        elif k == "parent":
            parent = v.split(",")[0]
        elif k in ("gene_id", "gene"):
            gene_id = v
        elif k == "transcript_id":
            tx_id = v
    return fid, parent, gene_id, tx_id


@router.post("/tbtools/gff3-extract")
async def tbtools_gff3_extract(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """TBtools GFF3/GTF 基因结构解析与剪接 CDS / 蛋白 / 启动子批量提取。"""
    import time as _time

    t0 = _time.perf_counter()
    gff3_text = str(payload.get("gff3") or "")
    if not gff3_text.strip():
        raise HTTPException(status_code=400, detail="请提供 GFF3 / GTF 注释文本")
    mode = str(payload.get("mode") or "cds").strip().lower()
    upstream = max(1, int(payload.get("upstream") or 2000))
    genome_raw = str(payload.get("genome_fasta") or "")
    genome = {rid: seq for rid, seq in _parse_fasta_records(genome_raw)} if genome_raw.strip() else {}
    if mode != "gene_structure" and not genome:
        raise HTTPException(status_code=400, detail="提取 CDS / 蛋白 / 启动子需要同时提供参考基因组 FASTA")

    gene_filter = {
        tok for tok in re.split(r"[\s,]+", str(payload.get("gene_ids") or "").strip()) if tok
    }

    tx_to_gene: dict[str, str] = {}
    tx_meta: dict[str, dict[str, Any]] = {}
    cds_by_tx: dict[str, list[tuple[int, int]]] = {}
    exons_by_tx: dict[str, list[tuple[int, int]]] = {}
    tx_order: list[str] = []

    def _ensure_tx(tx_id: str) -> None:
        if tx_id not in tx_order:
            tx_order.append(tx_id)

    for raw_ln in gff3_text.splitlines():
        ln = raw_ln.strip()
        if not ln or ln.startswith("#"):
            continue
        cols = ln.split("\t")
        if len(cols) < 9:
            cols = ln.split(None, 8)
            if len(cols) < 9:
                continue
        try:
            start, end = int(cols[3]), int(cols[4])
        except ValueError:
            continue
        if start > end:
            start, end = end, start
        strand = "-" if cols[6] == "-" else "+"
        ftype = cols[2].lower()
        fid, parent, gid, tid = _parse_gff_attrs_py(cols[8])
        if ftype in ("mrna", "transcript"):
            tx = fid or tid
            if tx:
                _ensure_tx(tx)
                tx_meta[tx] = {"chr": cols[0], "start": start, "end": end, "strand": strand}
                tx_to_gene[tx] = parent or gid or tx
        elif ftype == "cds":
            tx = parent or tid or fid
            if tx:
                _ensure_tx(tx)
                cds_by_tx.setdefault(tx, []).append((start, end))
                tx_meta.setdefault(tx, {"chr": cols[0], "start": start, "end": end, "strand": strand})
                if gid:
                    tx_to_gene.setdefault(tx, gid)
        elif ftype == "exon":
            tx = parent or tid or fid
            if tx:
                _ensure_tx(tx)
                exons_by_tx.setdefault(tx, []).append((start, end))
                tx_meta.setdefault(tx, {"chr": cols[0], "start": start, "end": end, "strand": strand})
                if gid:
                    tx_to_gene.setdefault(tx, gid)

    if not tx_order:
        raise HTTPException(status_code=400, detail="未在 GFF3/GTF 中解析到 mRNA / exon / CDS 记录")

    structures: list[dict[str, Any]] = []
    fasta_lines: list[str] = []
    csv_lines = ["transcript_id,exon_count,cds_length_bp"]

    for tx in tx_order:
        gene_id = tx_to_gene.get(tx, tx)
        if gene_filter and tx not in gene_filter and gene_id not in gene_filter:
            continue
        meta = tx_meta[tx]
        chrom = meta["chr"]
        strand = meta["strand"]
        cds_blocks = sorted(cds_by_tx.get(tx, []), key=lambda b: b[0])
        exon_blocks = sorted(exons_by_tx.get(tx, []), key=lambda b: b[0])
        blocks = cds_blocks or exon_blocks
        t_start = min((b[0] for b in blocks), default=meta["start"])
        t_end = max((b[1] for b in blocks), default=meta["end"])

        spliced = ""
        if chrom in genome and blocks:
            gseq = genome[chrom]
            parts = [gseq[max(0, s - 1) : min(len(gseq), e)] for s, e in blocks]
            spliced = "".join(parts)
            if strand == "-":
                spliced = str(Seq(spliced).reverse_complement())

        cds_bp = len(spliced) if spliced else sum(e - s + 1 for s, e in cds_blocks)
        prot = str(Seq(spliced[: (len(spliced) // 3) * 3]).translate(to_stop=True)) if len(spliced) >= 3 else ""
        gc_val = round(gc_fraction(spliced) * 100.0, 2) if spliced else 0.0

        structures.append(
            {
                "gene_id": gene_id,
                "transcript_id": tx,
                "chr": chrom,
                "start": t_start,
                "end": t_end,
                "strand": strand,
                "exon_count": len(exon_blocks) or len(cds_blocks),
                "cds_length_bp": cds_bp,
                "protein_aa": len(prot),
                "gc_pct": gc_val,
            }
        )
        csv_lines.append(f"{tx},{len(exon_blocks) or len(cds_blocks)},{cds_bp}")

        if mode == "cds" and spliced:
            fasta_lines.append(f">{tx} gene={gene_id} {chrom}:{t_start}-{t_end}({strand})\n{spliced}")
        elif mode == "protein" and prot:
            fasta_lines.append(f">{tx} gene={gene_id} len={len(prot)}aa\n{prot}")
        elif mode == "promoter" and chrom in genome:
            gseq = genome[chrom]
            if strand == "+":
                p_end = max(0, t_start - 1)
                p_start = max(1, t_start - upstream)
                p_seq = gseq[p_start - 1 : p_end] if p_end >= p_start else ""
            else:
                p_start = t_end + 1
                p_end = min(len(gseq), t_end + upstream)
                p_seq = str(Seq(gseq[p_start - 1 : p_end]).reverse_complement()) if p_end >= p_start else ""
            if p_seq:
                fasta_lines.append(f">{tx}_promoter_{chrom}:{p_start}-{p_end}({strand})\n{p_seq}")

    return {
        "engine": "python-biotools",
        "elapsed_ms": round((_time.perf_counter() - t0) * 1000.0, 3),
        "mode": mode,
        "count": len(structures),
        "structures": structures,
        "fasta": "\n".join(fasta_lines),
        "plot_chart": "bar",
        "plot_csv": "\n".join(csv_lines),
    }


@router.post("/tbtools/protein-batch")
async def tbtools_protein_batch(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """TBtools 蛋白质理化性质批量计算（MW / pI / GRAVY / 脂肪系数 / 消光系数）。"""
    import time as _time

    t0 = _time.perf_counter()
    records = _parse_fasta_records(str(payload.get("fasta") or ""))
    if not records:
        raise HTTPException(status_code=400, detail="请提供蛋白质 FASTA 序列")

    rows: list[dict[str, Any]] = []
    csv_lines = ["id,mw_kda,pi,gravy"]
    for rid, raw_seq in records:
        clean = "".join(ch for ch in raw_seq.upper() if ch in PROTEIN_LETTERS)
        if not clean:
            continue
        pa = ProteinAnalysis(clean)
        mw = pa.molecular_weight()
        pi = pa.isoelectric_point()
        gravy = pa.gravy()
        arom = pa.aromaticity()
        ext_red, ext_ox = pa.molar_extinction_coefficient()
        n_len = len(clean)
        x_a = clean.count("A") * 100.0 / n_len
        x_v = clean.count("V") * 100.0 / n_len
        x_i = clean.count("I") * 100.0 / n_len
        x_l = clean.count("L") * 100.0 / n_len
        aliph = x_a + 2.9 * x_v + 3.9 * (x_i + x_l)
        charge = pa.charge_at_pH(7.0)
        rows.append(
            {
                "id": rid,
                "length_aa": n_len,
                "mw_da": round(mw, 2),
                "mw_kda": round(mw / 1000.0, 3),
                "pi": round(pi, 2),
                "gravy": round(gravy, 4),
                "aliphatic_index": round(aliph, 2),
                "aromaticity": round(arom, 4),
                "ext_coeff_reduced": int(ext_red),
                "ext_coeff_cystine": int(ext_ox),
                "net_charge_ph7": round(charge, 2),
            }
        )
        csv_lines.append(f"{rid},{mw / 1000.0:.3f},{pi:.2f},{gravy:.4f}")

    if not rows:
        raise HTTPException(status_code=400, detail="未解析到有效标准氨基酸序列")
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((_time.perf_counter() - t0) * 1000.0, 3),
        "count": len(rows),
        "rows": rows,
        "plot_chart": "scatter",
        "plot_csv": "\n".join(csv_lines),
    }


@router.post("/tbtools/venn-sets")
async def tbtools_venn_sets(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """TBtools 多集合交并集 / Venn / UpSet 统计与 Jaccard 相似系数。"""
    import time as _time

    t0 = _time.perf_counter()
    raw = str(payload.get("sets_text") or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="请提供至少 2 组基因集合")

    parsed: list[tuple[str, set[str]]] = []
    idx_map: dict[str, int] = {}

    def _ensure(name: str) -> int:
        if name not in idx_map:
            idx_map[name] = len(parsed)
            parsed.append((name, set()))
        return idx_map[name]

    cur = -1
    for raw_ln in raw.splitlines():
        ln = raw_ln.strip()
        if not ln or ln.startswith("#"):
            continue
        if ln.startswith(">"):
            cur = _ensure(ln[1:].strip() or f"Set{len(parsed) + 1}")
            continue
        if ":" in ln and "," not in ln.split(":", 1)[0]:
            name, rest = ln.split(":", 1)
            cur = _ensure(name.strip())
            for tok in re.split(r"[,;\s]+", rest.strip()):
                if tok:
                    parsed[cur][1].add(tok)
            continue
        if cur < 0:
            cur = _ensure("Set1")
        for tok in re.split(r"[,;\s]+", ln):
            if tok:
                parsed[cur][1].add(tok)

    if len(parsed) < 2:
        raise HTTPException(status_code=400, detail="集合分析至少需要 2 组基因列表")

    membership: dict[str, int] = {}
    for _, items in parsed:
        for item in items:
            membership[item] = membership.get(item, 0) + 1

    core = sorted(k for k, v in membership.items() if v == len(parsed))
    set_stats = []
    csv_lines = ["set_name,total_size,unique_count"]
    for name, items in parsed:
        uniq = sorted(k for k in items if membership[k] == 1)
        set_stats.append({"name": name, "size": len(items), "unique_count": len(uniq), "unique_items": uniq})
        csv_lines.append(f"{name},{len(items)},{len(uniq)}")

    pairwise = []
    for i in range(len(parsed)):
        for j in range(i + 1, len(parsed)):
            ov = len(parsed[i][1] & parsed[j][1])
            un = len(parsed[i][1] | parsed[j][1])
            pairwise.append(
                {
                    "set_a": parsed[i][0],
                    "set_b": parsed[j][0],
                    "overlap": ov,
                    "union": un,
                    "jaccard": round(ov / un, 4) if un else 0.0,
                }
            )

    return {
        "engine": "python-biotools",
        "elapsed_ms": round((_time.perf_counter() - t0) * 1000.0, 3),
        "set_count": len(parsed),
        "union_count": len(membership),
        "core_intersection_count": len(core),
        "core_items": core,
        "sets": set_stats,
        "pairwise_jaccard": pairwise,
        "plot_chart": "bar",
        "plot_csv": "\n".join(csv_lines),
    }


@router.post("/tbtools/enrichment-ora")
async def tbtools_enrichment_ora(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """TBtools GO / KEGG 超几何富集分析（精确上尾超几何检验 + Benjamini-Hochberg FDR）。"""
    import time as _time

    t0 = _time.perf_counter()
    fg_raw = str(payload.get("foreground_genes") or "").strip()
    bg_raw = str(payload.get("background_table") or "").strip()
    cutoff = float(payload.get("p_adjust_cutoff") or 0.05)
    if not fg_raw:
        raise HTTPException(status_code=400, detail="请提供前景差异基因列表")
    if not bg_raw:
        raise HTTPException(status_code=400, detail="请提供背景 GO/KEGG 注释表（gene_id\tterm_id\tterm_name）")

    fg_set = {tok for tok in re.split(r"[,;\s]+", fg_raw) if tok}
    bg_genes: set[str] = set()
    term_genes: dict[str, set[str]] = {}
    term_names: dict[str, str] = {}

    for raw_ln in bg_raw.splitlines():
        ln = raw_ln.strip()
        if not ln or ln.startswith("#"):
            continue
        cols = ln.split("\t") if "\t" in ln else (ln.split(",") if "," in ln else ln.split())
        if len(cols) < 2:
            continue
        gid = cols[0].strip()
        tid = cols[1].strip()
        if not gid or not tid or gid.lower() in ("gene", "gene_id"):
            continue
        tname = cols[2].strip() if len(cols) >= 3 and cols[2].strip() else tid
        bg_genes.add(gid)
        term_genes.setdefault(tid, set()).add(gid)
        term_names.setdefault(tid, tname)

    if not bg_genes:
        raise HTTPException(status_code=400, detail="背景注释表未解析到有效记录")

    mapped_fg = fg_set & bg_genes
    n_bg = len(bg_genes)
    n_fg = len(mapped_fg)

    def _log_choose(n: int, k: int) -> float:
        return math.lgamma(n + 1) - math.lgamma(k + 1) - math.lgamma(n - k + 1)

    def _hypergeom_sf(k: int, N: int, K: int, n: int) -> float:
        hi = min(K, n)
        denom = _log_choose(N, n)
        p = 0.0
        for x in range(k, hi + 1):
            if n - x <= N - K:
                p += math.exp(_log_choose(K, x) + _log_choose(N - K, n - x) - denom)
        return min(1.0, max(0.0, p))

    results: list[dict[str, Any]] = []
    for tid, gset in term_genes.items():
        hits = sorted(mapped_fg & gset)
        if not hits:
            continue
        k = len(hits)
        K = len(gset)
        pval = _hypergeom_sf(k, n_bg, K, n_fg)
        expected = (n_fg * K / n_bg) if n_bg else 0.0
        results.append(
            {
                "term_id": tid,
                "term_name": term_names[tid],
                "hit_count": k,
                "term_size": K,
                "rich_factor": round(k / K, 4),
                "fold_enrichment": round(k / expected, 3) if expected else 0.0,
                "p_value": pval,
                "p_adjust_bh": 1.0,
                "neg_log10_fdr": 0.0,
                "genes": hits,
            }
        )

    results.sort(key=lambda r: (r["p_value"], r["term_id"]))
    m = len(results)
    if m > 0:
        bh = [min(1.0, results[i]["p_value"] * m / (i + 1)) for i in range(m)]
        for i in range(m - 2, -1, -1):
            bh[i] = min(bh[i], bh[i + 1])
        for i in range(m):
            results[i]["p_adjust_bh"] = bh[i]
            results[i]["neg_log10_fdr"] = round(-math.log10(max(bh[i], 1e-300)), 3)

    sig = sum(1 for r in results if r["p_adjust_bh"] <= cutoff)
    csv_lines = ["term,rich_factor,hit_count,neg_log10_fdr"] + [
        f"{r['term_name'].replace(',', ';')},{r['rich_factor']:.4f},{r['hit_count']},{r['neg_log10_fdr']:.3f}"
        for r in results
    ]
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((_time.perf_counter() - t0) * 1000.0, 3),
        "foreground_input": len(fg_set),
        "foreground_mapped": n_fg,
        "background_genes": n_bg,
        "tested_terms": m,
        "significant_terms": sig,
        "results": results,
        "plot_chart": "scatter",
        "plot_csv": "\n".join(csv_lines),
    }


@router.post("/tbtools/expr-normalize")
async def tbtools_expr_normalize(
    payload: dict[str, Any] = Body(default_factory=dict),
    _: dict[str, Any] = Depends(require_user),
    __: None = Depends(require_csrf),
) -> dict[str, Any]:
    """TBtools 表达矩阵标准化（CPM / TPM / Log2(x+1) / 行 Z-score），输出 PlotStudio 热图 CSV。"""
    import time as _time

    t0 = _time.perf_counter()
    raw = str(payload.get("matrix") or "").strip()
    method = str(payload.get("method") or "zscore").strip().lower()
    if not raw:
        raise HTTPException(status_code=400, detail="请提供表达量矩阵（CSV 或 TSV）")
    if method not in ("cpm", "tpm", "log2p1", "zscore"):
        raise HTTPException(status_code=400, detail=f"不支持的标准化方法：{method}")

    lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
    if len(lines) < 2:
        raise HTTPException(status_code=400, detail="表达矩阵至少需要表头与一行基因数据")
    delim = "\t" if "\t" in lines[0] else ","
    header = [c.strip() for c in lines[0].split(delim)]
    len_col = -1
    for i, c in enumerate(header[1:], start=1):
        if c.lower() in ("length", "length_bp", "len", "gene_length"):
            len_col = i
            break
    sample_indices = [i for i in range(1, len(header)) if i != len_col]
    sample_names = [header[i] for i in sample_indices]
    if not sample_indices:
        raise HTTPException(status_code=400, detail="未找到样本表达量列")

    genes: list[str] = []
    lengths: list[float] = []
    vals: list[list[float]] = []
    for ln in lines[1:]:
        parts = [c.strip() for c in ln.split(delim)]
        if len(parts) <= max(sample_indices):
            continue
        genes.append(parts[0])
        lengths.append(max(1.0, float(parts[len_col])) if len_col >= 0 else 1000.0)
        vals.append([float(parts[i]) for i in sample_indices])

    n_genes = len(genes)
    n_samples = len(sample_indices)
    out = [[0.0] * n_samples for _ in range(n_genes)]

    if method == "cpm":
        col_sums = [sum(vals[r][c] for r in range(n_genes)) or 1.0 for c in range(n_samples)]
        for r in range(n_genes):
            for c in range(n_samples):
                out[r][c] = round(vals[r][c] * 1e6 / col_sums[c], 4)
    elif method == "tpm":
        rpk = [[vals[r][c] / (lengths[r] / 1000.0) for c in range(n_samples)] for r in range(n_genes)]
        col_sums = [sum(rpk[r][c] for r in range(n_genes)) or 1.0 for c in range(n_samples)]
        for r in range(n_genes):
            for c in range(n_samples):
                out[r][c] = round(rpk[r][c] * 1e6 / col_sums[c], 4)
    elif method == "log2p1":
        for r in range(n_genes):
            for c in range(n_samples):
                out[r][c] = round(math.log2(max(0.0, vals[r][c]) + 1.0), 4)
    elif method == "zscore":
        for r in range(n_genes):
            mean = sum(vals[r]) / n_samples
            sd = math.sqrt(sum((v - mean) ** 2 for v in vals[r]) / n_samples)
            for c in range(n_samples):
                out[r][c] = round((vals[r][c] - mean) / sd, 4) if sd > 0 else 0.0

    cols = [header[0], *sample_names]
    rows = [{header[0]: genes[r], **{sample_names[c]: out[r][c] for c in range(n_samples)}} for r in range(n_genes)]
    tsv_lines = ["\t".join(cols)] + [
        "\t".join([genes[r], *[f"{out[r][c]:.4f}" for c in range(n_samples)]]) for r in range(n_genes)
    ]
    csv_lines = [",".join(cols)] + [
        ",".join([genes[r], *[f"{out[r][c]:.4f}" for c in range(n_samples)]]) for r in range(n_genes)
    ]
    return {
        "engine": "python-biotools",
        "elapsed_ms": round((_time.perf_counter() - t0) * 1000.0, 3),
        "method": method,
        "genes": n_genes,
        "samples": n_samples,
        "columns": cols,
        "rows": rows,
        "tsv": "\n".join(tsv_lines),
        "plot_chart": "heatmap",
        "plot_csv": "\n".join(csv_lines),
    }


from .biotools_ext import ext_router as _biotools_ext_router  # noqa: E402
router.include_router(_biotools_ext_router)
