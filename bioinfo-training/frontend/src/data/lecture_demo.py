#!/usr/bin/env python3
"""Tiny reproducible teaching examples; not production bioinformatics tools.
No packages, files, network or private inputs required. Python >=3.10.
"""
import argparse
import collections
import itertools
import math
import re
import statistics

TOPICS = {
    'fasta': ('FASTA 结构', '序列记录的标识、长度和 GC 组成。不能从标头推断完整功能。'),
    'alignment': ('全局与局部比对', '同一对序列，NW 与 SW 允许的端部不同。线性空位罚分只是简化模型。'),
    'blast': ('词种子与扩展', '严格词匹配的数量随词长改变；这里只计算双侧精确种子，不是 BLAST 搜索或 E-value。'),
    'profile': ('多序列比对的列统计', '改变比对成员会改变每列频率；不是完整的 Profile HMM 模型。'),
    'hmm': ('简化 Profile 模型打分', '按对齐列估计发射概率的对数优势，包含伪计数但不建模插入/删除转移，不能替代 HMMER。'),
    'tree': ('距离计算', 'JC69 的等频和等速率假设很强；单一距离不代表一棵可靠的系统树。'),
    'assembly': ('组装连续性', 'N50 只反映长度分布，不说明组装正确性、完整性或污染。'),
    'ld': ('连锁不平衡', 'r² 衡量等位状态相关，不证明因果变异；这里只给出已定相的单倍型。'),
    'tpm': ('表达量归一化', 'TPM 先按基因长度校正、再按总和缩放；不可直接用于原始计数差异检验。'),
    'fastq': ('FASTQ 质量', 'Phred 由错误概率定义；不能凭几条 reads 判断整个文库。'),
    'fai': ('FASTA 随机访问', 'FAI 坐标是字节偏移，换行宽度与版本必须对应。坐标从 1 开始。'),
    'design': ('生物学重复与批次', '平衡设计使组别与批次可区分；组别完全与批次混杂时无法单独估计组效应。本例不拟合线性模型。'),
    'splice': ('CIGAR 与剪接', 'N 消耗参考坐标但不消耗 read，表示跳过参考区间；CIGAR 本身不是基因表达定量。'),
    'de': ('重复与效应量', '示例只计算组内均值与 log2 倍数；不执行 DESeq2，不输出伪显著性。'),
    'ora': ('过度代表分析', '固定背景基因集合和命中数计算超几何右尾；多通路需校正，背景选择影响结果。'),
    'sc_data': ('稀疏表达矩阵', '细胞是行、基因是列，同时要保持细胞/基因元数据对应。'),
    'sc_qc': ('单细胞质量过滤', '检测基因数和线粒体比例阈值依样本而定，过严会丢弃真实亚群。'),
    'sc_cluster': ('距离与分组', '欧氏距离与特征尺度有关；此例仅演示两点距离，不是 Leiden 或 UMAP。'),
    'sc_velocity': ('剪接状态与变化', '未剪接－剪接差值仅作直觉演示，不是 RNA velocity 动力学估计或方向证据。'),
    'sc_de': ('以供体为独立重复', '按供体合计，避免把单个细胞当独立生物重复；这里只演示聚合，不做差异检验。'),
    'sc_grn': ('共表达相关', 'Pearson 相关不是因果、调控方向或 GRN 推断，不能替代扰动验证。'),
    'sc_atac': ('区间与开放峰', '半开 [start,end) 区间交叠；片段覆盖不等于基因调控活性。'),
    'sc_spatial': ('空间邻域', '固定坐标的最近邻；尺度、组织边界和测量分辨率会影响解释。'),
    'sc_cite': ('RNA 与蛋白模态', '同一细胞关联两种计数；RNA 与 ADT 不能直接按数值大小横向比较。'),
    'sc_tcr': ('克隆型统计', '按简化的克隆型标识统计频数；真实识别依赖链、CDR3、V/J 与明确规则。'),
}

def alignment(a,b,local):
    mat=[[0]*(len(b)+1) for _ in range(len(a)+1)]
    if not local:
        for i in range(1,len(a)+1):mat[i][0]=-i*2
        for j in range(1,len(b)+1):mat[0][j]=-j*2
    for i,x in enumerate(a,1):
        for j,y in enumerate(b,1):
            best=max(mat[i-1][j-1]+(2 if x==y else -1),mat[i-1][j]-2,mat[i][j-1]-2)
            mat[i][j]=max(0,best) if local else best
    return max(map(max,mat)) if local else mat[-1][-1]

def demo(topic,variant):
    alt=variant=='compare'
    if topic=='fasta':
        records={'ref1':'ACGTGGTT','ref2':'AAAACTAA'}
        for key,seq in records.items():
            if not alt and key!='ref1':continue
            print(f'>{key}\n{seq}\nlength={len(seq)} GC={100*(seq.count("G")+seq.count("C"))/len(seq):.1f}%')
    elif topic=='alignment':
        a,b='TTACGTAA','ACGT'
        print(f'A={a} B={b}\nmatch=2 mismatch=-1 gap=-2\nmode={"local SW" if alt else "global NW"}\nscore={alignment(a,b,alt)}')
    elif topic=='blast':
        a,b='ACGTACGTT','GGACGTACGTA';k=4 if alt else 3
        hits=[(i+1,j+1,a[i:i+k]) for i in range(len(a)-k+1) for j in range(len(b)-k+1) if a[i:i+k]==b[j:j+k]]
        print(f'query={a} database={b}\nword_size={k}\nexact seed hits={len(hits)}\nquery_pos db_pos word')
        for i,j,w in hits:print(i,j,w)
    elif topic=='profile':
        seqs=['ACGT','ACGT','ATGT']+(['ATGT','ACGT'] if alt else [])
        print('alignment members:',len(seqs),'\nposition A C G T')
        for i,col in enumerate(zip(*seqs),1):print(i,*[round(col.count(base)/len(col),3) for base in 'ACGT'])
    elif topic=='hmm':
        seqs=['ACGT','ACGT','ATGT'];query='TTGA' if alt else 'ACGT';score=0
        print('alignment=',seqs,'query=',query,'\nposition base emission log2_odds')
        for i,(base,col) in enumerate(zip(query,zip(*seqs)),1):
            p=(col.count(base)+1)/(len(col)+4);odds=math.log2(p/.25);score+=odds
            print(i,base,f'{p:.3f}',f'{odds:.3f}')
        print(f'total emission log2 odds={score:.3f}')
    elif topic=='tree':
        a,b='AACCGGTT', 'ATCCAGTA' if alt else 'AACCGGTA'
        p=sum(x!=y for x,y in zip(a,b))/len(a)
        print(f'{a}\n{b}\np-distance={p:.3f}\nJC69={-0.75*math.log(1-4*p/3):.4f}')
    elif topic=='assembly':
        lengths=[8,7,5,4,3] if alt else [14,8,5]
        total=sum(lengths);cum=0
        for i,x in enumerate(sorted(lengths,reverse=True),1):
            cum+=x
            if 2*cum>=total:break
        print(f'contigs={lengths}\ntotal={total}\nN50={x} L50={i}')
    elif topic=='ld':
        hap=[(0,0),(0,0),(1,1),(1,1),(0,1),(1,0)] if alt else [(0,0)]*3+[(1,1)]*3
        p=sum(x for x,y in hap)/len(hap);q=sum(y for x,y in hap)/len(hap);d=sum(x*y for x,y in hap)/len(hap)-p*q
        print(f'haplotypes={hap}\nD={d:.4f}\nr^2={d*d/(p*(1-p)*q*(1-q)):.4f}')
    elif topic=='tpm':
        counts=[100,200,100] if alt else [100,100,100];lengths=[1,2,4];rpk=[c/l for c,l in zip(counts,lengths)]
        print('gene count length_kb TPM')
        for i,(c,l,r) in enumerate(zip(counts,lengths,rpk),1):print(i,c,l,f'{1e6*r/sum(rpk):.2f}')
    elif topic=='fastq':
        qual='IIII!5' if alt else 'IIIIII';q=[ord(c)-33 for c in qual]
        print(f'@read1\nACGTAC\n+\n{qual}\nQ={q}\nQ30={100*sum(v>=30 for v in q)/len(q):.2f}%')
        print(f'mean predicted error={sum(10**(-v/10) for v in q)/len(q):.5f}')
    elif topic=='fai':
        raw=b'>chr1\nACGT\nGGTT\nAAAA\n';offset=6;line_bases=4;line_bytes=5
        start,end=(4,9) if alt else (1,4)
        out=bytes(raw[offset+(p//line_bases)*line_bytes+(p%line_bases)] for p in range(start-1,end))
        print('chr1\t12\t6\t4\t5')
        print(f'1-based chr1:{start}-{end}\nsequence={out.decode()}')
    elif topic=='design':
        rows=[('A','batch1'),('A','batch2'),('A','batch1'),('B','batch2'),('B','batch1'),('B','batch2')]
        if alt:rows=[('A','batch1')]*3+[('B','batch2')]*3
        counts=collections.Counter(rows)
        print('group batch1 batch2')
        for g in ('A','B'):print(g,counts[(g,'batch1')],counts[(g,'batch2')])
        crossed=all(counts[(g,b)]>0 for g in ('A','B') for b in ('batch1','batch2'))
        print('design:', 'crossed groups/batches' if crossed else 'group and batch fully confounded')
    elif topic=='splice':
        cigar='50M2000N50M' if alt else '5S95M'
        ops=[(int(n),op) for n,op in re.findall(r'(\d+)([MIDNSHP=X])',cigar)]
        print(f'CIGAR={cigar}\nread bases={sum(n for n,o in ops if o in "MIS=X")}\nreference span={sum(n for n,o in ops if o in "MDN=X")}\nskipped={sum(n for n,o in ops if o=="N")}')
    elif topic=='de':
        a=[10,12,11];b=[18,20,22] if alt else [10,12,14];m,n=map(statistics.mean,[a,b])
        print(f'A={a} B={b}\nmean A={m:.2f} B={n:.2f}\nlog2(B/A)={math.log2(n/m):.3f}\nNo p-value: descriptive example')
    elif topic=='ora':
        N,K,n,k=(100,20,10,6) if alt else (100,20,10,3)
        p=sum(math.comb(K,i)*math.comb(N-K,n-i) for i in range(k,min(K,n)+1))/math.comb(N,n)
        print(f'background={N} pathway={K} selected={n} overlap={k}\nP(X >= {k})={p:.6f}')
    elif topic=='sc_data':
        matrix=[[2,0,3],[0,0,1],[4,1,0]]
        if alt:matrix.append([0,0,0])
        print(f'cells={len(matrix)} genes={len(matrix[0])}')
        for i,row in enumerate(matrix):print(f'cell{i+1}',row,'total=',sum(row))
        flat=list(itertools.chain.from_iterable(matrix));print(f'sparsity={flat.count(0)/len(flat):.3f}')
    elif topic=='sc_qc':
        matrix=[[20,10,1],[2,1,8],[10,20,1]];limit=.4 if alt else .8
        print('mitochondrial_fraction_limit=',limit,'\ncell total detected mt_fraction decision')
        for i,r in enumerate(matrix,1):
            mt=r[2]/sum(r);print(i,sum(r),sum(x>0 for x in r),f'{mt:.3f}','keep' if mt<=limit else 'exclude')
    elif topic=='sc_cluster':
        a,b=[1,10],[2,20]
        scale=[1,.1] if alt else [1,1]
        print(f'a={a} b={b} scale={scale}\nEuclidean distance={math.sqrt(sum(((x-y)*s)**2 for x,y,s in zip(a,b,scale))):.4f}')
    elif topic=='sc_velocity':
        s,u=([2,5,8],[4,7,6]) if alt else ([2,5,8],[1,4,6])
        print('cell spliced unspliced U-S')
        for i,(x,y) in enumerate(zip(s,u),1):print(i,x,y,y-x)
        print('No inferred velocity or trajectory')
    elif topic=='sc_de':
        cells=[('donor1',2),('donor1',5),('donor2',8),('donor2',7)]
        if alt:cells.extend([('donor1',2),('donor1',3)])
        counts=collections.Counter(); totals=collections.Counter()
        for d,x in cells:counts[d]+=1;totals[d]+=x
        print(f'cells={len(cells)}, independent donors={len(counts)}\ndonor cells summed_count')
        for d,c in counts.items():print(d,c,totals[d])
    elif topic=='sc_grn':
        a=[1,2,4,7];b=[7,4,2,1] if alt else [2,3,6,10]
        print(f'geneA={a}\ngeneB={b}\nPearson r={statistics.correlation(a,b):.4f}\nCorrelation is not causation')
    elif topic=='sc_atac':
        start,end=(105,115) if alt else (100,110);fragments=[(96,102),(101,109),(109,114),(115,120)]
        overlaps=[p for p in fragments if p[0]<end and p[1]>start]
        print(f'peak=[{start},{end})\nfragments={fragments}\noverlap={len(overlaps)}\n{overlaps}')
    elif topic=='sc_spatial':
        coords=[(0,0),(1,1),(3,0),(0,4)];sx,sy=(4,1) if alt else (1,1)
        dist=[(math.hypot(x*sx,y*sy),i) for i,(x,y) in enumerate(coords[1:],1)]
        print(f'coords={coords} scale={sx,sy}\nnearest(cell0)={min(dist)[1]} distance={min(dist)[0]:.3f}')
    elif topic=='sc_cite':
        rna={'cell1':3,'cell2':0,'cell3':5};adt={'cell3':9,'cell1':8,'cell2':2}
        if alt:del adt['cell2']
        print('cell RNA ADT')
        for c in sorted(rna):print(c,rna[c],adt.get(c,'missing'))
    elif topic=='sc_tcr':
        clones=['A','A','B','C']+(['A','A','A'] if alt else [])
        print('clone count frequency')
        for c,n in sorted(collections.Counter(clones).items()):print(c,n,f'{n/len(clones):.3f}')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--topic',choices=TOPICS,required=True)
    parser.add_argument('--variant',choices=('baseline','compare'),default='baseline')
    args=parser.parse_args()
    demo(args.topic,args.variant)
