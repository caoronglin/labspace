#!/usr/bin/env python3
"""生成教学用演示测序数据（真实可运行的 FASTQ/FASTA/GFF）。

说明：这些是**合成**的小规模数据，用于让学生在真实软件（fastp/FastQC/MultiQC/
samtools/bedtools）上跑通完整流程，不用于任何科学研究结论。

输出：
  shared/raw/maize-rnaseq-demo/sample_R1.fastq.gz / sample_R2.fastq.gz
  shared/raw/maize-rnaseq-demo/sample_unpaired.fastq.gz
  shared/raw/bsa-demo/bsa_R1.fastq.gz / bsa_R2.fastq.gz
  shared/reference/maize-b73-v5/maize_chr1.fa (+ .fai)
  shared/annotation/maize-b73-v5/maize_chr1.gff3
"""
from __future__ import annotations

import gzip
import os
import random

ROOT = "/srv/labdata/bioinfo-training/shared"
SEED = 20261101


def write_fastq_gz(path: str, reads: list[tuple[str, str, str]], gzipped: bool = True) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    mode = "wt"
    opener = gzip.open if gzipped else open
    with opener(path, mode, encoding="utf-8") as fh:
        for name, seq, qual in reads:
            fh.write(f"@{name}\n{seq}\n+\n{qual}\n")


def random_seq(rng: random.Random, length: int) -> str:
    return "".join(rng.choice("ACGT") for _ in range(length))


def make_pair(rng: random.Random, count: int, prefix: str, read_len: int = 150,
              mean_q: float = 32.0, sd: float = 6.0) -> tuple[list, list]:
    r1: list[tuple[str, str, str]] = []
    r2: list[tuple[str, str, str]] = []
    for i in range(count):
        seq = random_seq(rng, read_len)
        # 反向互补
        comp = {"A": "T", "C": "G", "G": "C", "T": "A"}
        rev = "".join(comp[c] for c in reversed(seq))
        q1 = "".join(chr(33 + max(2, min(41, int(rng.gauss(mean_q, sd))))) for _ in range(read_len))
        q2 = "".join(chr(33 + max(2, min(41, int(rng.gauss(mean_q - 2, sd))))) for _ in range(read_len))
        r1.append((f"{prefix}:{i + 1}/1", seq, q1))
        r2.append((f"{prefix}:{i + 1}/2", rev, q2))
    return r1, r2


def write_demo_reference(fasta_path: str, sequence: str) -> None:
    # FAI offsets and line widths are measured in bytes, including the newline.
    header = b">maize_chr1 synthetic teaching fixture; not a B73 reference chromosome\n"
    width = min(60, len(sequence))
    if not width:
        raise ValueError("教学参考序列不能为空")
    with open(fasta_path, "wb") as fh:
        fh.write(header)
        offset = fh.tell()
        for i in range(0, len(sequence), width):
            fh.write(sequence[i:i + width].encode("ascii") + b"\n")
    with open(fasta_path + ".fai", "w", encoding="ascii", newline="\n") as fh:
        fh.write(f"maize_chr1\t{len(sequence)}\t{offset}\t{width}\t{width + 1}\n")


def main() -> None:
    rng = random.Random(SEED)

    # ---------------------------------------------------------- RNA-seq 演示
    raw = os.path.join(ROOT, "raw", "maize-rnaseq-demo")
    r1, r2 = make_pair(rng, 24000, "MAIZE_RNASEQ_DEMO")
    write_fastq_gz(os.path.join(raw, "sample_R1.fastq.gz"), r1)
    write_fastq_gz(os.path.join(raw, "sample_R2.fastq.gz"), r2)
    write_fastq_gz(os.path.join(raw, "sample_unpaired.fastq.gz"), r1[:6000])

    # ---------------------------------------------------------- BSA 演示
    bsa = os.path.join(ROOT, "raw", "bsa-demo")
    b1, b2 = make_pair(rng, 12000, "MAIZE_BSA_DEMO", mean_q=28.0, sd=7.0)
    write_fastq_gz(os.path.join(bsa, "bsa_R1.fastq.gz"), b1)
    write_fastq_gz(os.path.join(bsa, "bsa_R2.fastq.gz"), b2)

    # ---------------------------------------------------------- 参考基因组
    ref_dir = os.path.join(ROOT, "reference", "maize-b73-v5")
    os.makedirs(ref_dir, exist_ok=True)
    chr_len = 120000
    chr_seq = random_seq(rng, chr_len)
    fasta_path = os.path.join(ref_dir, "maize_chr1.fa")
    write_demo_reference(fasta_path, chr_seq)

    # ---------------------------------------------------------- 注释
    ann_dir = os.path.join(ROOT, "annotation", "maize-b73-v5")
    os.makedirs(ann_dir, exist_ok=True)
    with open(os.path.join(ann_dir, "maize_chr1.gff3"), "w", encoding="utf-8") as fh:
        fh.write("##gff-version 3\n")
        for i in range(1, 400):
            start = i * 300
            end = start + 180
            fh.write(
                f"maize_chr1\tDemoGene\tgene\t{start}\t{end}\t.\t+\t.\tID=gene{i:04d};Name=DemoGene{i:04d}\n"
            )
            fh.write(
                f"maize_chr1\tDemoGene\tmRNA\t{start}\t{end}\t.\t+\t.\tID=mrna{i:04d};Parent=gene{i:04d}\n"
            )
            fh.write(
                f"maize_chr1\tDemoGene\texon\t{start}\t{end}\t.\t+\t.\tID=exon{i:04d};Parent=mrna{i:04d}\n"
            )

    print("演示数据已生成：")
    for base in (raw, bsa, ref_dir, ann_dir):
        for dirpath, _, files in os.walk(base):
            for f in sorted(files):
                p = os.path.join(dirpath, f)
                print(f"  {p}  ({os.path.getsize(p)} bytes)")


if __name__ == "__main__":
    main()
