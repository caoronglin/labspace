export const BIO_TASKS=[
 {id:'sequence',label:'序列处理与质控',hint:'FASTA 清洗、提取、统计',tools:['tbtools_fasta_stats','tbtools_fasta_extract','tbtools_fasta_manipulate','sequence_analyze','orf','gc_window','seq3_convert','format_convert','seqio_filter']},
 {id:'annotation',label:'基因注释与启动子',hint:'GFF/GTF、CDS、Motif',tools:['tbtools_gff3_extract','tbtools_promoter_extract','tbtools_motif_scan','tbtools_gene_structure','cds_extract']},
 {id:'cloning',label:'分子克隆与引物',hint:'酶切、质粒、克隆模拟',tools:['restriction','vector_trim','plasmid_map','primer_tm','primer_dilution','cloning_parse_gjson','cloning_snapgene_upload','cloning_simulate','cloning_virtual_gel','cloning_ai_design']},
 {id:'sequencing',label:'测序与峰图',hint:'FASTQ 质控、Sanger 比对',tools:['abi_parse','ngs_fastq_stream','ngs_fastq_upload','sanger_align_trace','sanger_ab1_upload']},
 {id:'expression',label:'表达与功能富集',hint:'矩阵、富集、集合统计',tools:['tbtools_table_merge','tbtools_venn_sets','tbtools_enrichment_ora','tbtools_expr_normalize','diversity_pcoa']},
 {id:'evolution',label:'比对与比较基因组',hint:'共线性、进化树、Ka/Ks',tools:['align_pairwise','align_multiple','phylo_nj','phylo_convert','tbtools_mcscanx','tbtools_kaks','tbtools_phylo_tree']},
 {id:'protein',label:'蛋白与分子结构',hint:'理化性质、PDB、分子动力学',tools:['tbtools_protein_batch','protein_params','bioxmd_pdb_stats','bioxmd_xvg_analyze']},
 {id:'database',label:'序列数据库检索',hint:'NCBI、BLAST',tools:['entrez_search','entrez_fetch','blast']},
] as const;
const category=new Map<string,(typeof BIO_TASKS)[number]>(BIO_TASKS.flatMap(g=>g.tools.map(id=>[id,g] as const)));
export const bioTaskOf=(id:string)=>category.get(id);
export const BIO_COMMON=['tbtools_fasta_stats','tbtools_gff3_extract','primer_tm','align_pairwise','ngs_fastq_upload','cloning_virtual_gel'];
export const BIO_TOOL_TEXT:Record<string,string>={
 tbtools_fasta_stats:'统计序列数量、总碱基数、N50/L50、N90/L90 和 GC 含量，用于检查组装质量。',
 tbtools_fasta_extract:'按基因 ID 提取、排除或重命名 FASTA 序列，并报告未找到的 ID。',
 tbtools_fasta_manipulate:'批量反向互补、翻译、去空位、去重、排序及按长度或 GC 筛选。',
 tbtools_gff3_extract:'从基因组注释提取基因结构、CDS 或对应序列。',
 tbtools_motif_scan:'在启动子序列正链及可选负链查找指定顺式作用元件。',
 tbtools_protein_batch:'批量计算蛋白分子量、等电点、亲疏水性等理化指标。',
 tbtools_table_merge:'按指定列关联两份表达或注释表，输出合并表。',
 tbtools_enrichment_ora:'对基因集合进行 GO/KEGG 超几何富集分析，提供 BH-FDR 校正。',
 bioxmd_pdb_stats:'从 PDB 蛋白结构计算回转半径、B-factor、二硫键候选与各链序列。',
 bioxmd_xvg_analyze:'读取 GROMACS 轨迹数值，计算均值和标准差并绘制趋势。',
 tbtools_mcscanx:'读取共线性结果，显示染色体间的对应关系并导出环形图。',
 tbtools_kaks:'计算同源编码序列的 Ka、Ks 和比值，辅助判断选择压力。',
 tbtools_phylo_tree:'基于序列进化距离构建 NJ 或 UPGMA 进化树。',
 cloning_parse_gjson:'导入或编辑环形/线性质粒、功能元件及注释。',
 cloning_snapgene_upload:'将 SnapGene、GenBank 或 FASTA 文件导入质粒图谱。',
 cloning_simulate:'模拟限制性酶切、PCR、Gibson 或 Golden Gate 组装，查看预期产物。',
 cloning_virtual_gel:'根据 DNA 片段长度和凝胶浓度模拟泳道条带（非真实胶图定量）。',
 cloning_ai_design:'对选定序列区域执行辅助引物、sgRNA 或 ORF 设计。',
 ngs_fastq_stream:'粘贴 FASTQ，分页检查 reads 与 Q20/Q30 质量指标。',
 ngs_fastq_upload:'上传 FASTQ 或 gzip 压缩文件，分段检查 reads 和质量。',
 sanger_align_trace:'比较 Sanger 序列和参考序列并定位错配位点。',
 sanger_ab1_upload:'读取真实 AB1 四通道峰图与 Phred 质量，支持参考序列比对。',
};
