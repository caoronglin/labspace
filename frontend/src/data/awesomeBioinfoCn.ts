// 自动提取自 https://github.com/feifei9606/Awesome-Bioinformatics-CN (CC0)
// 所有条目与链接均来自原仓库 README.md，供 LabSpace 生信导航页离线检索与快速跳转

export interface BioNavExtraLink {
  label: string;
  url: string;
}

export interface BioNavItem {
  name: string;
  url: string;
  description: string;
  subCategory: string;
  recommended: boolean;
  extraLinks: BioNavExtraLink[];
}

export interface BioNavCategory {
  id: string;
  title: string;
  items: BioNavItem[];
}

export const AWESOME_BIOINFO_SOURCE = 'https://github.com/feifei9606/Awesome-Bioinformatics-CN';

export const AWESOME_BIOINFO_CATEGORIES: BioNavCategory[] = [
  {
    "id": "cat-1",
    "title": "软件包套件",
    "items": [
      {
        "name": "Bioperl",
        "url": "https://github.com/bioperl/bioperl-live",
        "description": "开源Perl生物信息学工具的用户与开发者社区（BioPerl 1.x核心代码库），覆盖生物信息学、基因组学与生命科学",
        "subCategory": "",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2002",
            "url": "https://doi.org/10.1101/gr.361602"
          },
          {
            "label": "web",
            "url": "https://bioperl.org"
          }
        ]
      },
      {
        "name": "Bioconductor",
        "url": "https://github.com/Bioconductor",
        "description": "基于R语言的用于分析高通量数据的工具平台，截至3.12版本已收录1900多个软件包",
        "subCategory": "",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2004",
            "url": "https://link.springer.com/article/10.1186/gb-2004-5-10-r80"
          },
          {
            "label": "web",
            "url": "https://www.bioconductor.org"
          }
        ]
      },
      {
        "name": "Biopython",
        "url": "https://github.com/biopython/biopython",
        "description": "基于Python的生物计算免费工具，包含使用技巧、软件包与详细文档。属于 的一部分，同时也包含NCBI eutils的API来访问NCBI数据库",
        "subCategory": "",
        "recommended": false,
        "extraLinks": [
          {
            "label": "Open Bioinformatics Foundation",
            "url": "http://open-bio.org/"
          },
          {
            "label": "paper-2009",
            "url": "https://pubmed.ncbi.nlm.nih.gov/19304878"
          },
          {
            "label": "web",
            "url": "https://biopython.org"
          }
        ]
      },
      {
        "name": "Bioconda",
        "url": "https://github.com/bioconda",
        "description": "中专门针对生物信息学软件的一个channel，包括3000+的生物信息学软件包",
        "subCategory": "",
        "recommended": false,
        "extraLinks": [
          {
            "label": "conda包管理器",
            "url": "http://conda.pydata.org/docs/intro.html"
          },
          {
            "label": "paper-2018",
            "url": "https://pubmed.ncbi.nlm.nih.gov/29967506"
          },
          {
            "label": "web",
            "url": "https://bioconda.github.io"
          }
        ]
      },
      {
        "name": "BioJulia",
        "url": "https://github.com/BioJulia",
        "description": "基于Julia的生物信息学和计算生物学框架",
        "subCategory": "",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://biojulia.net"
          }
        ]
      },
      {
        "name": "Rust-Bio",
        "url": "https://github.com/rust-bio/rust-bio",
        "description": "基于Rust的生物信息学常见数据结构和算法",
        "subCategory": "",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "http://bioinformatics.oxfordjournals.org/content/early/2015/10/06/bioinformatics.btv573.short?rss=1"
          }
        ]
      },
      {
        "name": "SeqAn",
        "url": "https://github.com/seqan/seqan3",
        "description": "基于C++的序列分析库",
        "subCategory": "",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "(Poly)merase",
        "url": "https://github.com/TimothyStiles/poly",
        "description": "合成生物学GO库和命令行工具",
        "subCategory": "",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Biocaml",
        "url": "https://github.com/biocaml/biocaml",
        "description": "基于OCaml的高性能生物信息库",
        "subCategory": "",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Biojava",
        "url": "https://github.com/biojava/biojava",
        "description": "处理生物数据的Java框架",
        "subCategory": "",
        "recommended": false,
        "extraLinks": []
      }
    ]
  },
  {
    "id": "cat-2",
    "title": "数据下载",
    "items": [
      {
        "name": "GGD",
        "url": "https://github.com/gogetdata/ggd-cli",
        "description": "Go Get Data; 命令行下载基因组数据",
        "subCategory": "",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://gogetdata.github.io"
          }
        ]
      },
      {
        "name": "SRA-Explorer",
        "url": "https://github.com/ewels/sra-explorer",
        "description": "快速获得SRA下载链接和其它信息",
        "subCategory": "",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://sra-explorer.info"
          }
        ]
      }
    ]
  },
  {
    "id": "cat-3",
    "title": "数据压缩",
    "items": [
      {
        "name": "Genozip",
        "url": "https://github.com/divonlan/genozip",
        "description": "常见基因组文件格式(BAM, CRAM, FASTQ, VCF等)压缩",
        "subCategory": "",
        "recommended": true,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://genozip.readthedocs.io/"
          },
          {
            "label": "paper-2021",
            "url": "http://dx.doi.org/10.1093/bioinformatics/btab102"
          }
        ]
      },
      {
        "name": "gtz",
        "url": "https://github.com/Genetalks/gtz",
        "description": "人和未来开发的高性能高压缩效率的工具",
        "subCategory": "",
        "recommended": true,
        "extraLinks": []
      }
    ]
  },
  {
    "id": "cat-4",
    "title": "数据处理",
    "items": [
      {
        "name": "Bioinformatics One Liners",
        "url": "https://github.com/stephenturner/oneliners",
        "description": "只一行命令进行生物数据处理",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "BioNode",
        "url": "https://github.com/bionode/bionode",
        "description": "模块化和通用的生物信息学工具，Bionode为生物信息学分析工作流提供了可移植的UNIX命令行工具和JavaScript API",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "http://bionode.io"
          }
        ]
      },
      {
        "name": "bioSyntax",
        "url": "https://github.com/bioSyntax/bioSyntax",
        "description": "vim/less/gedit/sublime中生物数据格式(SAM, VCF, GTF, FASTA, PDB等)语法高亮",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2018",
            "url": "https://pubmed.ncbi.nlm.nih.gov/30134911"
          },
          {
            "label": "web",
            "url": "http://www.bioSyntax.org"
          }
        ]
      },
      {
        "name": "CSVKit",
        "url": "https://github.com/wireservice/csvkit",
        "description": "操作CSV/TAB分割文件的工具",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://csvkit.readthedocs.io/en/latest"
          }
        ]
      },
      {
        "name": "csvtk",
        "url": "https://github.com/shenwei356/csvtk",
        "description": "另一个跨平台，高效实用的CSV/TSV工具箱",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://bioinf.shenwei.me/csvtk"
          }
        ]
      },
      {
        "name": "datamash",
        "url": "https://git.savannah.gnu.org/gitweb/?p=datamash.git",
        "description": "数据转换和统计",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "http://www.gnu.org/software/datamash"
          }
        ]
      },
      {
        "name": "easy_qsub",
        "url": "https://github.com/shenwei356/easy_qsub",
        "description": "使用脚本模板快速提交PBS任务，支持多个输入文件",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "grabix",
        "url": "https://github.com/arq5x/grabix",
        "description": "随机访问BGZF文件的轻量工具。",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "grepq",
        "url": "https://github.com/Rbfinch/grepq",
        "description": "通过一条或多条正则表达式匹配reads，实现FASTQ快速过滤",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "gsort",
        "url": "https://github.com/brentp/gsort",
        "description": "按照指定顺序排序基因文件",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "tabix",
        "url": "https://github.com/samtools/tabix",
        "description": "表格数据建立索引",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2011",
            "url": "https://pubmed.ncbi.nlm.nih.gov/21208982"
          }
        ]
      },
      {
        "name": "wormtable",
        "url": "https://github.com/wormtable/wormtable",
        "description": "大型数据集单写多读",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "zindex",
        "url": "https://github.com/mattgodbolt/zindex",
        "description": "压缩文本文件创建索引",
        "subCategory": "命令行工具",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "jq",
        "url": "https://github.com/stedolan/jq",
        "description": "命令行处理JSON文件",
        "subCategory": "命令行工具",
        "recommended": true,
        "extraLinks": []
      },
      {
        "name": "tmux",
        "url": "https://github.com/tmux/tmux",
        "description": "终端多路复用器，可以在一个屏幕上创建，访问，控制多个终端。同时可以断开连接并继续在后台运行",
        "subCategory": "命令行工具",
        "recommended": true,
        "extraLinks": []
      }
    ]
  },
  {
    "id": "cat-5",
    "title": "二代测序",
    "items": [
      {
        "name": "BigDataScript",
        "url": "https://github.com/pcingola/BigDataScript",
        "description": "跨系统脚本语言，用于在算力不同的计算机系统中处理大数据流程",
        "subCategory": "流程管理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2014",
            "url": "https://pubmed.ncbi.nlm.nih.gov/25189778"
          },
          {
            "label": "web",
            "url": "https://pcingola.github.io/BigDataScript"
          }
        ]
      },
      {
        "name": "Bpipe",
        "url": "https://github.com/ssadedin/bpipe",
        "description": "一种定义流程不同阶段及串联起来的轻量语言",
        "subCategory": "流程管理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "http://docs.bpipe.org"
          }
        ]
      },
      {
        "name": "Common Workflow Language",
        "url": "https://github.com/common-workflow-language/common-workflow-language",
        "description": "用于描述分析工作流程和工具的规范，从工作站到集群，云和高性能计算（HPC）环境的各种软件和硬件环境中都具有可移植性和可伸缩性",
        "subCategory": "流程管理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "http://www.commonwl.org"
          }
        ]
      },
      {
        "name": "Cromwell",
        "url": "https://github.com/broadinstitute/cromwell",
        "description": "面向科学工作流程的工作流程管理系统",
        "subCategory": "流程管理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://cromwell.readthedocs.io"
          }
        ]
      },
      {
        "name": "Galaxy",
        "url": "https://github.com/galaxyproject",
        "description": "一个流行的开源，基于Web的平台，用于数据密集型生物医学研究。 从数据分析到工作流管理再到可视化工具一站式解决",
        "subCategory": "流程管理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2018",
            "url": "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6030816"
          },
          {
            "label": "web",
            "url": "https://galaxyproject.org"
          }
        ]
      },
      {
        "name": "Nextflow",
        "url": "https://github.com/nextflow-io/nextflow",
        "description": "基于UNIX管道概念建模的流畅DSL，简化了以可移植方式编写并行和可扩展管道的过程。",
        "subCategory": "流程管理",
        "recommended": true,
        "extraLinks": [
          {
            "label": "paper-2018",
            "url": "https://pubmed.ncbi.nlm.nih.gov/29412134"
          },
          {
            "label": "web",
            "url": "http://nextflow.io"
          }
        ]
      },
      {
        "name": "redun",
        "url": "https://github.com/insitro/redun",
        "description": "基于Python的流程管理工具",
        "subCategory": "流程管理",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Ruffus",
        "url": "https://github.com/cgat-developers/ruffus",
        "description": "广泛用于科学和生物信息的计算流程Python库",
        "subCategory": "流程管理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2010",
            "url": "https://pubmed.ncbi.nlm.nih.gov/20847218"
          },
          {
            "label": "web",
            "url": "http://www.ruffus.org.uk"
          }
        ]
      },
      {
        "name": "SciPipe",
        "url": "https://github.com/scipipe/scipipe",
        "description": "嵌入Go语言的流程库，专注于支持复杂流程结构、编译为单个可执行文件，并为每个输出提供强大的文件命名和完善的审计报告",
        "subCategory": "流程管理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2019",
            "url": "https://pubmed.ncbi.nlm.nih.gov/31029061/"
          },
          {
            "label": "web",
            "url": "https://scipipe.org/"
          }
        ]
      },
      {
        "name": "SeqWare",
        "url": "https://github.com/SeqWare/seqware",
        "description": "基于Hadoop Oozie的工作流系统用于云环境中的基因组数据分析",
        "subCategory": "流程管理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2010",
            "url": "https://pubmed.ncbi.nlm.nih.gov/21210981"
          },
          {
            "label": "web",
            "url": "https://seqware.github.io"
          }
        ]
      },
      {
        "name": "Snakemake",
        "url": "https://github.com/snakemake/snakemake",
        "description": "Python中的工作流管理系统，旨在通过提供快速舒适的执行环境来降低创建工作流的复杂性",
        "subCategory": "流程管理",
        "recommended": true,
        "extraLinks": [
          {
            "label": "paper-2018",
            "url": "https://pubmed.ncbi.nlm.nih.gov/29788404"
          },
          {
            "label": "web",
            "url": "https://snakemake.readthedocs.io"
          }
        ]
      },
      {
        "name": "Workflow Descriptor Language",
        "url": "https://github.com/broadinstitute/wdl",
        "description": "Broad开发的流程标准(已archived)",
        "subCategory": "流程管理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://software.broadinstitute.org/wdl"
          }
        ]
      },
      {
        "name": "Awesome-Pipeline",
        "url": "https://github.com/pditommaso/awesome-pipeline",
        "description": "流程资源列表",
        "subCategory": "生信流程",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Bactopia",
        "url": "https://github.com/bactopia/bactopia/",
        "description": "基于Nextflow的细菌基因组分析流程",
        "subCategory": "生信流程",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://bactopia.github.io/"
          }
        ]
      },
      {
        "name": "bcbio-nextgen",
        "url": "https://github.com/chapmanb/bcbio-nextgen",
        "description": "已验证可扩展的，社区开发的变异检测，注释，预测，RNA-seq和小RNA分析流程",
        "subCategory": "生信流程",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://bcbio-nextgen.readthedocs.io"
          }
        ]
      },
      {
        "name": "R-Peridot",
        "url": "https://github.com/pentalpha/r-peridot",
        "description": "带图形界面的可定制差异表达（DGE）分析流程",
        "subCategory": "生信流程",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "snakepipes",
        "url": "https://github.com/maxplanck-ie/snakepipes",
        "description": "基于snakemake的流程，包括ChIP-seq，mRNA-seq，noncoding-RNA-seq，ATAC-seq，scRNA-seq，Hi-C，Whole Genome Bisulfite Seq/WGBS",
        "subCategory": "生信流程",
        "recommended": true,
        "extraLinks": [
          {
            "label": "paper-2019",
            "url": "https://academic.oup.com/bioinformatics/article/35/22/4757/5499080"
          }
        ]
      },
      {
        "name": "nf-core",
        "url": "https://github.com/nf-core",
        "description": "基于Nextflow的社群维护的精选分析流程",
        "subCategory": "生信流程",
        "recommended": true,
        "extraLinks": []
      },
      {
        "name": "ngs-preprocess",
        "url": "https://github.com/fmalmeida/ngs-preprocess",
        "description": "基于Nextflow的预处理短/长读长reads流程",
        "subCategory": "生信流程",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://ngs-preprocess.readthedocs.io/en/latest/?badge=latest"
          }
        ]
      },
      {
        "name": "seqmagick",
        "url": "https://github.com/fhcrc/seqmagick",
        "description": "方便使用Biopython进行文件格式转化",
        "subCategory": "格式转化",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "http://seqmagick.readthedocs.io"
          }
        ]
      },
      {
        "name": "bioconvert",
        "url": "https://github.com/bioconvert/bioconvert",
        "description": "目前支持45种格式，95种转换",
        "subCategory": "格式转化",
        "recommended": true,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://bioconvert.readthedocs.io/en/master/"
          }
        ]
      },
      {
        "name": "AfterQC",
        "url": "https://github.com/OpenGene/AfterQC",
        "description": "对FASTQ数据自动过滤、trimming、去错与质控",
        "subCategory": "序列处理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2017",
            "url": "https://pubmed.ncbi.nlm.nih.gov/28361673"
          }
        ]
      },
      {
        "name": "fastp",
        "url": "https://github.com/OpenGene/fastp",
        "description": "AfterQC作者使用C++重新实现",
        "subCategory": "序列处理",
        "recommended": true,
        "extraLinks": [
          {
            "label": "paper-2018",
            "url": "https://academic.oup.com/bioinformatics/article/34/17/i884/5093234"
          }
        ]
      },
      {
        "name": "FastQC",
        "url": "https://github.com/s-andrews/FastQC",
        "description": "高通量测序数据FASTQ质控工具",
        "subCategory": "序列处理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "http://www.bioinformatics.babraham.ac.uk/projects/fastqc"
          }
        ]
      },
      {
        "name": "Fastqp",
        "url": "https://github.com/mdshw5/fastqp",
        "description": "基于Python的FASTQ和SAM质控工具",
        "subCategory": "序列处理",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Fastx Toolkit",
        "url": "https://github.com/agordon/fastx_toolkit",
        "description": "FASTQ/FASTA短序列处理工具：去接头，trimming，碱基质量过滤，masking",
        "subCategory": "序列处理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "http://hannonlab.cshl.edu/fastx_toolkit"
          }
        ]
      },
      {
        "name": "fqtk",
        "url": "https://github.com/fulcrumgenomics/fqtk",
        "description": "基于Rust的多线程FASTQ工具包，核心是fqtk demux按reads固定位置的barcode做样本拆分，支持双index、UMI（M）与单细胞barcode（C），另提供shard分片与subsample抽样子命令",
        "subCategory": "序列处理",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "MultiQC",
        "url": "https://github.com/ewels/MultiQC",
        "description": "汇总多个样本的生物信息分析结果到一张报告",
        "subCategory": "序列处理",
        "recommended": true,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "https://pubmed.ncbi.nlm.nih.gov/27312411"
          },
          {
            "label": "web",
            "url": "http://multiqc.info"
          }
        ]
      },
      {
        "name": "SeqFu",
        "url": "https://github.com/telatin/seqfu2",
        "description": "基于Nim的处理FASTA/FASTQ工具集",
        "subCategory": "序列处理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2021",
            "url": "https://www.mdpi.com/2306-5354/8/5/59"
          },
          {
            "label": "web",
            "url": "https://telatin.github.io/seqfu2/"
          }
        ]
      },
      {
        "name": "SeqKit",
        "url": "https://github.com/shenwei356/seqkit",
        "description": "基于Go的跨平台、超快处理FASTA/FASTQ文件的工具包",
        "subCategory": "序列处理",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "https://pubmed.ncbi.nlm.nih.gov/27706213"
          },
          {
            "label": "web",
            "url": "https://bioinf.shenwei.me/seqkit"
          }
        ]
      },
      {
        "name": "Seqtk",
        "url": "https://github.com/lh3/seqtk",
        "description": "处理FASTA/FASTQ格式中序列的工具箱",
        "subCategory": "序列处理",
        "recommended": true,
        "extraLinks": []
      },
      {
        "name": "smof",
        "url": "https://github.com/incertae-sedis/smof",
        "description": "UNIX-风格的FASTA操作工具",
        "subCategory": "序列处理",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Hail",
        "url": "https://github.com/hail-is/hail",
        "description": "可扩展的基因组分析工具",
        "subCategory": "数据分析",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "GLNexus",
        "url": "https://github.com/dnanexus-rnd/GLnexus",
        "description": "群体测序项目中可扩展gVCF合并以及联合变异检测",
        "subCategory": "数据分析",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2018",
            "url": "https://www.biorxiv.org/content/10.1101/343970v1.abstract"
          }
        ]
      },
      {
        "name": "Bowtie 2",
        "url": "https://github.com/BenLangmead/bowtie2",
        "description": "一种超快速且节约内存的工具，将测序序列与参考序列进行比对。",
        "subCategory": "序列比对 / 双序列比对",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2012",
            "url": "https://pubmed.ncbi.nlm.nih.gov/22388286"
          },
          {
            "label": "web",
            "url": "http://bowtie-bio.sourceforge.net/bowtie2"
          }
        ]
      },
      {
        "name": "BWA",
        "url": "https://github.com/lh3/bwa",
        "description": "DNA序列间两两比对的Burrow-Wheeler Aligner",
        "subCategory": "序列比对 / 双序列比对",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "bwa-mem2",
        "url": "https://github.com/bwa-mem2/bwa-mem2",
        "description": "BWA-MEM的下一代实现：比对结果与bwa一致，靠SIMD与多核架构优化快约1.3-3.1倍（视数据与机器）；索引经2bit.64压缩后人类基因组磁盘与内存占用各约10GB，但需用bwa-mem2 index单独建索引，建索引峰值内存约28N GB（N为参考基因组大小）",
        "subCategory": "序列比对 / 双序列比对",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2019",
            "url": "https://doi.org/10.1109/IPDPS.2019.00041"
          }
        ]
      },
      {
        "name": "BWA-FastAlign",
        "url": "https://github.com/zzhofict/BWA-FastAlign",
        "description": "BWA-MEM的替代品：速度快2-3倍，成本低2-5倍，在标准CPU上输出结果100%一致",
        "subCategory": "序列比对 / 双序列比对",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2026",
            "url": "https://dl.acm.org/doi/10.1145/3774934.3786421"
          }
        ]
      },
      {
        "name": "minibwa",
        "url": "https://github.com/lh3/minibwa",
        "description": "bwa-mem的继任者，用于短读长比对。用BWT建索引+变长种子（同bwa-mem），chaining与SIMD核苷酸比对复用minimap2算法；精度相当的前提下速度是bwa-mem的3倍以上、bwa-mem2的2倍",
        "subCategory": "序列比对 / 双序列比对",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "strobealign",
        "url": "https://github.com/ksahlin/strobealign",
        "description": "使用strobemer动态种子长度的短读长比对工具，最佳适用读长100–500 bp，通常比同类比对器更快且准确度相当或更优，人基因组建索引4核不到1分钟",
        "subCategory": "序列比对 / 双序列比对",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2022",
            "url": "https://doi.org/10.1186/s13059-022-02831-7"
          },
          {
            "label": "paper-2026",
            "url": "https://doi.org/10.1186/s13059-026-04017-x"
          }
        ]
      },
      {
        "name": "WFA",
        "url": "https://github.com/smarco/WFA",
        "description": "wavefront比对算法(WFA)利用序列的相似性加速比对",
        "subCategory": "序列比对 / 双序列比对",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2020",
            "url": "https://academic.oup.com/bioinformatics/advance-article/doi/10.1093/bioinformatics/btaa777/5904262"
          }
        ]
      },
      {
        "name": "Parasail",
        "url": "https://github.com/jeffdaily/parasail",
        "description": "用于全局，半全局和局部序列比对的SIMD C库",
        "subCategory": "序列比对 / 双序列比对",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "https://bmcbioinformatics.biomedcentral.com/articles/10.1186/s12859-016-0930-z"
          }
        ]
      },
      {
        "name": "MUMmer",
        "url": "https://github.com/mummer4/mummer",
        "description": "全基因组比对",
        "subCategory": "序列比对 / 双序列比对",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-1999",
            "url": "http://mummer.sourceforge.net/MUMmer.pdf"
          },
          {
            "label": "paper-2002",
            "url": "http://mummer.sourceforge.net/MUMmer2.pdf"
          },
          {
            "label": "paper-2004",
            "url": "http://mummer.sourceforge.net/MUMmer3.pdf"
          }
        ]
      },
      {
        "name": "DIAMOND",
        "url": "https://github.com/bbuchfink/diamond",
        "description": "超快速蛋白质比对工具，用于类似blastp和blastx的搜索",
        "subCategory": "序列比对 / 双序列比对",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2021",
            "url": "https://www.nature.com/articles/s41592-021-01101-x"
          }
        ]
      },
      {
        "name": "POA",
        "url": "https://github.com/ljdursi/poapy",
        "description": "偏序比对用于多序列比对以及同源序列保守序列",
        "subCategory": "序列比对 / 多序列比对",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2002",
            "url": "https://academic.oup.com/bioinformatics/article/18/3/452/236691"
          }
        ]
      },
      {
        "name": "MMseqs2",
        "url": "https://github.com/soedinglab/MMseqs2",
        "description": "用于蛋白质和核酸序列数据集超快、敏感搜索和聚类工具",
        "subCategory": "序列比对 / 聚类",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2017",
            "url": "https://www.nature.com/articles/nbt.3988"
          },
          {
            "label": "paper-2018",
            "url": "https://www.nature.com/articles/s41467-018-04964-5"
          }
        ]
      },
      {
        "name": "Cufflinks",
        "url": "https://github.com/cole-trapnell-lab/cufflinks",
        "description": "Cufflinks组装转录本、估计表达丰度，并对RNA-Seq样本做差异表达与调控分析",
        "subCategory": "表达定量",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2010",
            "url": "https://www.nature.com/articles/nbt.1621"
          }
        ]
      },
      {
        "name": "RSEM",
        "url": "https://github.com/deweylab/RSEM",
        "description": "RNA-Seq数据基因层次和转录本层次表达定量",
        "subCategory": "表达定量",
        "recommended": true,
        "extraLinks": [
          {
            "label": "paper-2011",
            "url": "https://bmcbioinformatics.biomedcentral.com/articles/10.1186/1471-2105-12-323"
          },
          {
            "label": "web",
            "url": "http://deweylab.github.io/RSEM/"
          }
        ]
      },
      {
        "name": "GSEApy",
        "url": "https://github.com/zqfang/GSEApy",
        "description": "使用Python进行基因集富集分析（GSEA）",
        "subCategory": "富集分析",
        "recommended": true,
        "extraLinks": []
      },
      {
        "name": "clusterProfiler",
        "url": "https://github.com/YuLab-SMU/clusterProfiler",
        "description": "Y叔的富集分析R包",
        "subCategory": "富集分析",
        "recommended": true,
        "extraLinks": []
      },
      {
        "name": "freebayes",
        "url": "https://github.com/ekg/freebayes",
        "description": "基于贝叶斯单倍型多态性发现及基因分型",
        "subCategory": "变异检测",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "http://arxiv.org/abs/1207.3907"
          }
        ]
      },
      {
        "name": "GATK",
        "url": "https://github.com/broadgsa/gatk",
        "description": "高通量数据变异检测的金标准",
        "subCategory": "变异检测",
        "recommended": true,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://software.broadinstitute.org/gatk"
          }
        ]
      },
      {
        "name": "deepvariant",
        "url": "https://github.com/google/deepvariant",
        "description": "深度学习变异检测",
        "subCategory": "变异检测",
        "recommended": true,
        "extraLinks": [
          {
            "label": "Nature Biotechnology-2018",
            "url": "https://doi.org/10.1038/nbt.4235"
          }
        ]
      },
      {
        "name": "Octopus",
        "url": "https://github.com/luntergroup/octopus",
        "description": "基于多态性贝叶斯分型模型的变异检测",
        "subCategory": "变异检测",
        "recommended": false,
        "extraLinks": [
          {
            "label": "Nature Biotechnology-2021",
            "url": "https://www.nature.com/articles/s41587-021-00861-3"
          }
        ]
      },
      {
        "name": "Delly",
        "url": "https://github.com/dellytools/delly",
        "description": "整合paired-end和split-read分析的结构变异识别",
        "subCategory": "变异检测 / 结构变异检测",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2012",
            "url": "https://pubmed.ncbi.nlm.nih.gov/22962449"
          }
        ]
      },
      {
        "name": "lumpy",
        "url": "https://github.com/arq5x/lumpy-sv",
        "description": "基于概率框架检测结构变异",
        "subCategory": "变异检测 / 结构变异检测",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2014",
            "url": "https://link.springer.com/article/10.1186/gb-2014-15-6-r84"
          }
        ]
      },
      {
        "name": "manta",
        "url": "https://github.com/Illumina/manta",
        "description": "从双端比对数据中检测结构变异和Indel",
        "subCategory": "变异检测 / 结构变异检测",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2015",
            "url": "https://pubmed.ncbi.nlm.nih.gov/26647377"
          }
        ]
      },
      {
        "name": "gridss",
        "url": "https://github.com/PapenfussLab/gridss",
        "description": "基因组重排检测工具集",
        "subCategory": "变异检测 / 结构变异检测",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2017",
            "url": "https://pubmed.ncbi.nlm.nih.gov/29097403"
          }
        ]
      },
      {
        "name": "GATK-SV",
        "url": "https://github.com/broadinstitute/gatk-sv",
        "description": "Broad面向Illumina短读长WGS的结构变异检测流程，用WDL/Cromwell编排（官方支持Terra云端），整合深度与读长等多类证据并输出队列级VCF",
        "subCategory": "变异检测 / 结构变异检测",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2020",
            "url": "https://doi.org/10.1038/s41586-020-2287-8"
          },
          {
            "label": "web",
            "url": "https://broadinstitute.github.io/gatk-sv/"
          }
        ]
      },
      {
        "name": "smoove",
        "url": "https://github.com/brentp/smoove",
        "description": "结构变异检测，基因分型",
        "subCategory": "变异检测 / 结构变异检测",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "cnvkit",
        "url": "https://github.com/etal/cnvkit",
        "description": "靶向DNA测序拷贝数变异检测",
        "subCategory": "变异检测 / 结构变异检测",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "https://journals.plos.org/ploscompbiol/article?id=10.1371/journal.pcbi.1004873"
          }
        ]
      },
      {
        "name": "samtools",
        "url": "https://github.com/samtools/samtools",
        "description": "操作高通量测序数据的工具箱",
        "subCategory": "BAM文件工具",
        "recommended": true,
        "extraLinks": [
          {
            "label": "paper-2009",
            "url": "https://pubmed.ncbi.nlm.nih.gov/19505943"
          },
          {
            "label": "web",
            "url": "http://htslib.org"
          }
        ]
      },
      {
        "name": "bamtools",
        "url": "https://github.com/pezmaster31/bamtools",
        "description": "处理BAM文件工具集",
        "subCategory": "BAM文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2011",
            "url": "https://academic.oup.com/bioinformatics/article/27/12/1691/255399"
          }
        ]
      },
      {
        "name": "bam toolbox",
        "url": "https://github.com/AndersenLab/bam-toolbox",
        "description": "计算线粒体DNA与核DNA的覆盖度比值，可作为线粒体含量的近似指标",
        "subCategory": "BAM文件工具",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "mergesam",
        "url": "https://github.com/DarwinAwardWinner/mergesam",
        "description": "自动SAM/BAM文件转换",
        "subCategory": "BAM文件工具",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "mosdepth",
        "url": "https://github.com/brentp/mosdepth",
        "description": "WGS，WES，panel快速BAM/CRAM测序深度计算",
        "subCategory": "BAM文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2017",
            "url": "https://pubmed.ncbi.nlm.nih.gov/29096012/"
          }
        ]
      },
      {
        "name": "SAMstat",
        "url": "https://github.com/TimoLassmann/samstat",
        "description": "SAM/BAM文件统计",
        "subCategory": "BAM文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2010",
            "url": "https://academic.oup.com/bioinformatics/article/27/1/130/201972"
          },
          {
            "label": "web",
            "url": "http://samstat.sourceforge.net"
          }
        ]
      },
      {
        "name": "Somalier",
        "url": "https://github.com/brentp/somalier",
        "description": "BAMs/CRAMs/VCFs/GVCFs快速样本交换及相关性检查",
        "subCategory": "BAM文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2020",
            "url": "https://pubmed.ncbi.nlm.nih.gov/32664994"
          }
        ]
      },
      {
        "name": "Telseq",
        "url": "https://github.com/zd1/telseq",
        "description": "从全基因组测序数据中估计端粒长度",
        "subCategory": "BAM文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2014",
            "url": "https://academic.oup.com/nar/article/42/9/e75/1249448"
          }
        ]
      },
      {
        "name": "sambamba",
        "url": "https://github.com/biod/sambamba",
        "description": "D语言编写的SAM/BAM处理工具，markdup等操作较samtools快",
        "subCategory": "BAM文件工具",
        "recommended": true,
        "extraLinks": [
          {
            "label": "Bioinformatics-2015",
            "url": "https://academic.oup.com/bioinformatics/article/31/12/2032/214758"
          }
        ]
      },
      {
        "name": "streammd",
        "url": "https://github.com/delocalizer/streammd",
        "description": "基于Bloom filter的单遍概率性重复标记工具，直接消费qname分组的SAM输入流（如bwa mem的输出），重复读段置SAM FLAG 0x400；默认比Picard MarkDuplicates快约5倍，4 GiB内存可处理约10亿模板",
        "subCategory": "BAM文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2023",
            "url": "https://doi.org/10.1093/bioinformatics/btad181"
          }
        ]
      },
      {
        "name": "bcftools",
        "url": "https://github.com/samtools/bcftools",
        "description": "VCF文件操作与变异检测工具",
        "subCategory": "VCF文件工具",
        "recommended": true,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "https://pubmed.ncbi.nlm.nih.gov/26826718"
          },
          {
            "label": "paper-2017",
            "url": "https://pubmed.ncbi.nlm.nih.gov/28205675"
          },
          {
            "label": "web",
            "url": "http://samtools.github.io/bcftools"
          }
        ]
      },
      {
        "name": "vcfanno",
        "url": "https://github.com/brentp/vcfanno",
        "description": "使用VCFs/BEDs/tabixed文件注释VCF",
        "subCategory": "VCF文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "https://pubmed.ncbi.nlm.nih.gov/27250555"
          }
        ]
      },
      {
        "name": "vcflib",
        "url": "https://github.com/vcflib/vcflib",
        "description": "解析和操作VCF文件的C++库",
        "subCategory": "VCF文件工具",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "vcftools",
        "url": "https://github.com/vcftools/vcftools",
        "description": "VCF操作和统计（比如连锁不平衡，等位基因频率，Fst）",
        "subCategory": "VCF文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2011",
            "url": "https://pubmed.ncbi.nlm.nih.gov/21653522"
          }
        ]
      },
      {
        "name": "AGAT",
        "url": "https://github.com/NBISweden/AGAT",
        "description": "处理GTF/GFF格式基因注释文件工具集",
        "subCategory": "GFF/BED文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://agat.readthedocs.io/en/latest/?badge=latest"
          }
        ]
      },
      {
        "name": "gffutils",
        "url": "https://github.com/daler/gffutils",
        "description": "GFF和GTF文件操作工具及相互转换",
        "subCategory": "GFF/BED文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "http://daler.github.io/gffutils"
          }
        ]
      },
      {
        "name": "BEDOPS",
        "url": "https://github.com/bedops/bedops",
        "description": "快速，高度可扩展且方便并行处理的基因组分析工具",
        "subCategory": "GFF/BED文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2012",
            "url": "https://academic.oup.com/bioinformatics/article/28/14/1919/218826"
          }
        ]
      },
      {
        "name": "Bedtools2",
        "url": "https://github.com/arq5x/bedtools2",
        "description": "基因组分析的“瑞士军刀”",
        "subCategory": "GFF/BED文件工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2010",
            "url": "https://pubmed.ncbi.nlm.nih.gov/20110278"
          },
          {
            "label": "paper-2014",
            "url": "https://pubmed.ncbi.nlm.nih.gov/25199790"
          },
          {
            "label": "web",
            "url": "https://bedtools.readthedocs.io"
          }
        ]
      },
      {
        "name": "Bam Surgeon",
        "url": "https://github.com/adamewing/bamsurgeon",
        "description": "在已有.bam文件中添加变异，用于变异检测工具测试",
        "subCategory": "变异模拟",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://popmodels.cancercontrol.cancer.gov/gsr/packages/bamsurgeon"
          }
        ]
      },
      {
        "name": "wgsim",
        "url": "https://github.com/lh3/wgsim",
        "description": "随samtools一起分发的测序数据模拟器",
        "subCategory": "变异模拟",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://popmodels.cancercontrol.cancer.gov/gsr/packages/wgsim"
          }
        ]
      },
      {
        "name": "NGSNGS",
        "url": "https://github.com/RAHenriksen/NGSNGS",
        "description": "多线程二代测序数据模拟器，可模拟现代DNA与古DNA、单端/双端数据，支持从FASTA/FASTQ/bam输入建库，输出可直接给下游比对流程",
        "subCategory": "变异模拟",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2023",
            "url": "https://doi.org/10.1093/bioinformatics/btad041"
          }
        ]
      },
      {
        "name": "SIFT",
        "url": "https://github.com/teamdfir/sift",
        "description": "预测氨基酸替换是否影响蛋白质功能",
        "subCategory": "变异注释",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2003",
            "url": "https://pubmed.ncbi.nlm.nih.gov/12824425"
          },
          {
            "label": "web",
            "url": "http://sift.jcvi.org"
          }
        ]
      },
      {
        "name": "SnpEff",
        "url": "https://github.com/pcingola/SnpEff",
        "description": "遗传变异注释及效果预测工具箱",
        "subCategory": "变异注释",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2012",
            "url": "https://www.tandfonline.com/doi/full/10.4161/fly.19695"
          },
          {
            "label": "web",
            "url": "https://pcingola.github.io/SnpEff"
          }
        ]
      },
      {
        "name": "SpliceAI",
        "url": "https://github.com/Illumina/SpliceAI",
        "description": "预测遗传变异对剪切的影响",
        "subCategory": "变异注释",
        "recommended": false,
        "extraLinks": [
          {
            "label": "Cell-2020",
            "url": "https://linkinghub.elsevier.com/retrieve/pii/S0092867418316295"
          }
        ]
      },
      {
        "name": "Ensembl VEP",
        "url": "https://anaconda.org/bioconda/ensembl-vep",
        "description": "预测变异(SNP、插入、缺失、CNV或结构变异)对基因、转录本、蛋白序列以及调控区域的影响",
        "subCategory": "变异注释",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "https://doi.org/10.1186/s13059-016-0974-4"
          },
          {
            "label": "web",
            "url": "http://www.ensembl.org/info/docs/tools/vep/index.html"
          }
        ]
      },
      {
        "name": "vep-rs",
        "url": "https://github.com/natera-open-source/vep-rs",
        "description": "用Rust从零重写的Ensembl VEP，沿用VEP的输入/参数、后果术语与输出格式，可“drop-in”替换；缓存需用--json_cache指向vep-cache-builder（或转换Perl VEP缓存）生成的目录，注释速度比Perl实现快约2个数量级，单染色体峰值内存不超过2.4 GB",
        "subCategory": "变异注释",
        "recommended": true,
        "extraLinks": [
          {
            "label": "paper-2026",
            "url": "https://doi.org/10.64898/2026.09.22.753614"
          }
        ]
      },
      {
        "name": "fastVEP",
        "url": "https://github.com/Huang-lab/fastVEP",
        "description": "Rust编写的高性能变异效应预测器，对标Ensembl VEP与Illumina Nirvana；零外部依赖、单二进制分发、内存占用极低，单线程注释人类WGS比VEP v115.1快约23倍，但在结构变异上一致性远不如VEP",
        "subCategory": "变异注释",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2026",
            "url": "https://www.biorxiv.org/content/10.64898/2026.04.14.718452v1"
          },
          {
            "label": "web",
            "url": "https://fastvep.org"
          }
        ]
      },
      {
        "name": "ANNOVAR",
        "url": "https://annovar.openbioinformatics.org/en/latest/",
        "description": "遗传变异注释工具，可预测变异对基因、转录本和调控元件的影响，支持自定义数据库整合",
        "subCategory": "变异注释",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2010",
            "url": "https://doi.org/10.1093/nar/gkq603"
          },
          {
            "label": "web",
            "url": "https://annovar.openbioinformatics.org/en/latest/"
          }
        ]
      },
      {
        "name": "cruzdb",
        "url": "https://github.com/brentp/cruzdb",
        "description": "Python访问UCSC数据库",
        "subCategory": "Python包 / 数据",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2013",
            "url": "https://academic.oup.com/bioinformatics/article/29/23/3003/248468"
          }
        ]
      },
      {
        "name": "pyensembl",
        "url": "https://github.com/openvax/pyensembl",
        "description": "Python访问Ensembl数据库",
        "subCategory": "Python包 / 数据",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://pyensembl.readthedocs.io/en/latest/pyensembl.html"
          }
        ]
      },
      {
        "name": "bioservices",
        "url": "https://github.com/cokelaer/bioservices",
        "description": "Python访问生物Web服务，如KEGG, BLAST",
        "subCategory": "Python包 / 数据",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2013",
            "url": "https://academic.oup.com/bioinformatics/article/29/24/3241/194040"
          },
          {
            "label": "web",
            "url": "http://bioservices.readthedocs.io"
          }
        ]
      },
      {
        "name": "cyvcf",
        "url": "https://github.com/arq5x/cyvcf",
        "description": "的Cython加速版本",
        "subCategory": "Python包 / 工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "pyVCF",
            "url": "https://github.com/jamescasbon/PyVCF"
          }
        ]
      },
      {
        "name": "cyvcf2",
        "url": "https://github.com/brentp/cyvcf2",
        "description": "Cython + HTSlib == 快速解析VCF，比pyVCF还快",
        "subCategory": "Python包 / 工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2017",
            "url": "https://pubmed.ncbi.nlm.nih.gov/28165109"
          },
          {
            "label": "web",
            "url": "https://brentp.github.io/cyvcf2"
          }
        ]
      },
      {
        "name": "polars-bio",
        "url": "https://github.com/biodatageeks/polars-bio",
        "description": "在Polars DataFrame上实现极速基因组区间操作和基因组文件格式读写的Python库",
        "subCategory": "Python包 / 工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2025",
            "url": "https://doi.org/10.1093/bioinformatics/btaf640"
          },
          {
            "label": "web",
            "url": "https://biodatageeks.org/polars-bio/"
          }
        ]
      },
      {
        "name": "pyBedTools",
        "url": "https://github.com/daler/pybedtools",
        "description": "Python封装的bedtools.",
        "subCategory": "Python包 / 工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2011",
            "url": "https://pubmed.ncbi.nlm.nih.gov/21949271"
          },
          {
            "label": "web",
            "url": "http://daler.github.io/pybedtools"
          }
        ]
      },
      {
        "name": "pyfaidx",
        "url": "https://github.com/mdshw5/pyfaidx",
        "description": "Python访问fasta文件",
        "subCategory": "Python包 / 工具",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "pysam",
        "url": "https://github.com/pysam-developers/pysam",
        "description": "Python封装的.",
        "subCategory": "Python包 / 工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "samtools",
            "url": "https://github.com/samtools/samtools"
          },
          {
            "label": "web",
            "url": "https://pysam.readthedocs.io/en/latest/api.html"
          }
        ]
      },
      {
        "name": "pyVCF",
        "url": "https://github.com/jamescasbon/PyVCF",
        "description": "Python解析VCF文件",
        "subCategory": "Python包 / 工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "http://pyvcf.readthedocs.org/en/latest/index.html"
          }
        ]
      },
      {
        "name": "Scanpy",
        "url": "https://github.com/scverse/scanpy",
        "description": "用于分析单细胞基因表达数据的可扩展工具包，涵盖预处理、可视化、聚类和轨迹推断",
        "subCategory": "Python包 / 工具",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2018",
            "url": "https://doi.org/10.1186/s13059-017-1382-0"
          },
          {
            "label": "web",
            "url": "https://scanpy.readthedocs.io"
          }
        ]
      },
      {
        "name": "SPAdes",
        "url": "https://github.com/ablab/spades",
        "description": "SPAdes (St. Petersburg genome assembler) 原核生物基因组组装/分析工具集",
        "subCategory": "基因组组装",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "SKESA",
        "url": "https://github.com/ncbi/SKESA",
        "description": "SKESA，微生物基因组序列从头组装。使用保守的启发式方法，在基因组中的重复区域创建断点。这会生成高质量的序列，而不会显著影响连续性。",
        "subCategory": "基因组组装",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Minimap2",
        "url": "https://github.com/lh3/minimap2",
        "description": "用于基因组序列和剪接核苷酸序列的双序列比对工具，可进行组装到组装的比对，支持gzip压缩的FASTQ、FASTA格式，也能寻找长读长之间的重叠",
        "subCategory": "基因组组装",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "D-GENIES",
        "url": "https://dgenies.toulouse.inra.fr/",
        "description": "Dot plot large Genomes in an Interactive, Efficient and Simple way，用于大型基因组比对的在线工具，可交互式改进dot plot可视化。也可作为minimap2的扩展，上传PAF(Pairwise mApping Format)或MAF(Multiple Alignment File)比对结果到D-GENIES",
        "subCategory": "基因组组装",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "canu",
        "url": "https://github.com/marbl/canu",
        "description": "单分子序列组装工具，大小基因组均适用",
        "subCategory": "长读长测序 / 组装",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "flye",
        "url": "https://github.com/fenderglass/Flye",
        "description": "使用repeat graph进行单分子测序从头组装",
        "subCategory": "长读长测序 / 组装",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "hifiasm",
        "url": "https://github.com/chhylp123/hifiasm",
        "description": "面向PacBio HiFi读长的单倍型解析从头组装工具",
        "subCategory": "长读长测序 / 组装",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "wtdbg2",
        "url": "https://github.com/ruanjue/wtdbg2",
        "description": "基于模糊Bruijn graph方法的长读长组装",
        "subCategory": "长读长测序 / 组装",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Prokka",
        "url": "https://github.com/tseemann/prokka",
        "description": "快速进行原核基因组注释，Prokka是微生物基因组注释最常用的工具之一。",
        "subCategory": "注释",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Bakta",
        "url": "https://github.com/oschwengers/bakta",
        "description": "Bakta是一个对细菌基因组和质粒进行快速标准化注释的工具，以JSON与生物信息学标准文件格式输出富含dbxref的注释并标注sORF，便于下游自动化分析。",
        "subCategory": "注释",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Bacannot",
        "url": "https://github.com/fmalmeida/bacannot",
        "description": "基于Nextflow的细菌基因组注释的流程",
        "subCategory": "注释",
        "recommended": false,
        "extraLinks": [
          {
            "label": "web",
            "url": "https://bacannot.readthedocs.io/en/latest/?badge=latest"
          }
        ]
      }
    ]
  },
  {
    "id": "cat-6",
    "title": "可视化",
    "items": [
      {
        "name": "Squiggle",
        "url": "https://github.com/Lab41/squiggle",
        "description": "DNA序列可视化",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2018",
            "url": "https://pubmed.ncbi.nlm.nih.gov/30247632"
          },
          {
            "label": "web",
            "url": "https://squiggle.readthedocs.io/en/latest/"
          }
        ]
      },
      {
        "name": "biodalliance",
        "url": "https://github.com/dasmoth/dalliance",
        "description": "轻量级基因组浏览器，支持多种经典的基因组文件格式，比如bigWig，BAM，VCF等",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2011",
            "url": "https://pubmed.ncbi.nlm.nih.gov/21252075"
          },
          {
            "label": "web",
            "url": "http://www.biodalliance.org"
          }
        ]
      },
      {
        "name": "BioJS",
        "url": "https://github.com/biojs/biojs",
        "description": "收录生物学数据可视化的JS组件库",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2014",
            "url": "https://pubmed.ncbi.nlm.nih.gov/25075290/"
          },
          {
            "label": "web",
            "url": "http://biojs.net/"
          }
        ]
      },
      {
        "name": "Circleator",
        "url": "https://github.com/jonathancrabtree/Circleator",
        "description": "使用BioPerl和SVG环形可视化基因组相关数据",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2014",
            "url": "https://pubmed.ncbi.nlm.nih.gov/25075113"
          }
        ]
      },
      {
        "name": "DNAism",
        "url": "https://github.com/drio/dnaism",
        "description": "基于D3的DNA数据可视化JS库",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "https://bmcbioinformatics.biomedcentral.com/articles/10.1186/s12859-016-0891-2"
          },
          {
            "label": "web",
            "url": "http://drio.github.io/dnaism/"
          }
        ]
      },
      {
        "name": "IGV js",
        "url": "https://github.com/igvteam/igv",
        "description": "基于Java的基因组浏览器，同时提供JS版本。支持多种数据格式",
        "subCategory": "基因组浏览器/基因图",
        "recommended": true,
        "extraLinks": [
          {
            "label": "paper-2019",
            "url": "https://pubmed.ncbi.nlm.nih.gov/31099383"
          },
          {
            "label": "web",
            "url": "https://software.broadinstitute.org/software/igv"
          }
        ]
      },
      {
        "name": "Island Plot",
        "url": "https://github.com/lairdm/islandplot",
        "description": "基于D3的基因组浏览器",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2015",
            "url": "https://pubmed.ncbi.nlm.nih.gov/25916842/"
          }
        ]
      },
      {
        "name": "JBrowse",
        "url": "https://github.com/GMOD/jbrowse",
        "description": "通过插件和track个性化高度定制的基因组浏览器",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "https://pubmed.ncbi.nlm.nih.gov/27072794"
          },
          {
            "label": "web",
            "url": "http://jbrowse.org/"
          }
        ]
      },
      {
        "name": "PHAT",
        "url": "https://github.com/chgibb/PHAT",
        "description": "病原-宿主可视化分析工具",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2018",
            "url": "https://pubmed.ncbi.nlm.nih.gov/30561651"
          },
          {
            "label": "web",
            "url": "https://chgibb.github.io/PHATDocs"
          }
        ]
      },
      {
        "name": "pileup.js",
        "url": "https://github.com/hammerlab/pileup.js",
        "description": "可交互，高度定制的基于web的基因组浏览器JS库",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "https://pubmed.ncbi.nlm.nih.gov/27153605"
          }
        ]
      },
      {
        "name": "scribl",
        "url": "https://github.com/chmille4/Scribl",
        "description": "HTML5 canvas 基因组图形库",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2012",
            "url": "https://pubmed.ncbi.nlm.nih.gov/23172864"
          },
          {
            "label": "web",
            "url": "http://chmille4.github.io/Scribl"
          }
        ]
      },
      {
        "name": "pyGenomeTracks",
        "url": "https://github.com/deeptools/pyGenomeTracks",
        "description": "Python绘制基因组浏览器track",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "WashU Epigenome Browser",
        "url": "https://github.com/epgg/eg",
        "description": "表观基因组浏览器",
        "subCategory": "基因组浏览器/基因图",
        "recommended": false,
        "extraLinks": [
          {
            "label": "Nucleic Acids Research 2019",
            "url": "https://academic.oup.com/nar/article/47/W1/W158/5511467"
          },
          {
            "label": "web",
            "url": "https://epigenomegateway.wustl.edu/"
          }
        ]
      },
      {
        "name": "Circos",
        "url": "https://github.com/vigsterkr/circos",
        "description": "基因组数据环形可视化Perl包",
        "subCategory": "Circos相关",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2009",
            "url": "https://pubmed.ncbi.nlm.nih.gov/19541911"
          },
          {
            "label": "web",
            "url": "http://circos.ca"
          }
        ]
      },
      {
        "name": "circlize",
        "url": "https://github.com/jokergoo/circlize",
        "description": "Circos R包",
        "subCategory": "Circos相关",
        "recommended": true,
        "extraLinks": [
          {
            "label": "paper-2014",
            "url": "https://www.ncbi.nlm.nih.gov/pubmed/24930139"
          }
        ]
      },
      {
        "name": "rCircos",
        "url": "https://bitbucket.org/henryhzhang/rcircos/src/master/",
        "description": "环形作图的R包",
        "subCategory": "Circos相关",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2013",
            "url": "https://pubmed.ncbi.nlm.nih.gov/23937229"
          }
        ]
      },
      {
        "name": "fujiplot",
        "url": "https://github.com/mkanai/fujiplot",
        "description": "GWAS结果Circos展示",
        "subCategory": "Circos相关",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2018",
            "url": "https://www.nature.com/articles/s41588-018-0047-6"
          }
        ]
      },
      {
        "name": "circosJS",
        "url": "https://github.com/nicgirault/circosJS",
        "description": "基于d3的Circos JS库",
        "subCategory": "Circos相关",
        "recommended": true,
        "extraLinks": []
      },
      {
        "name": "ideogram",
        "url": "https://github.com/eweitz/ideogram",
        "description": "染色体可视化的JS库",
        "subCategory": "染色体可视化",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "karyoploteR",
        "url": "https://github.com/bernatgel/karyoploteR",
        "description": "可视化染色体/track的R包",
        "subCategory": "染色体可视化",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "UpSetR",
        "url": "https://github.com/hms-dbmi/UpSetR",
        "description": "另一种展示集合交并集的方式",
        "subCategory": "Venn图",
        "recommended": true,
        "extraLinks": [
          {
            "label": "Bioinformatics-2017",
            "url": "https://academic.oup.com/bioinformatics/article/33/18/2938/3884387"
          }
        ]
      }
    ]
  },
  {
    "id": "cat-7",
    "title": "数据库访问",
    "items": [
      {
        "name": "Entrez Direct: E-utilities on the UNIX command line",
        "url": "http://www.ncbi.nlm.nih.gov/books/NBK179288/",
        "description": "UNIX命令行工具访问NCBI数据库",
        "subCategory": "",
        "recommended": false,
        "extraLinks": []
      }
    ]
  },
  {
    "id": "cat-8",
    "title": "资源",
    "items": [
      {
        "name": "什么是生物信息学家(英文)",
        "url": "http://blog.fejes.ca/?p=2418",
        "description": "什么是生物信息学家(英文)",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "生物信息学课程指南：定义核心竞争力(英文)",
        "url": "http://www.ploscompbiol.org/article/info:doi%2F10.1371%2Fjournal.pcbi.1003496",
        "description": "生物信息学课程指南：定义核心竞争力(英文)",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "读生物信息学/计算生物学博士/博士后的N个理由(英文)",
        "url": "http://caseybergman.wordpress.com/2012/07/31/top-n-reasons-to-do-a-ph-d-or-post-doc-in-bioinformaticscomputational-biology/",
        "description": "读生物信息学/计算生物学博士/博士后的N个理由(英文)",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "生物信息学家聚会交流的10步指南(英文)",
        "url": "https://genomebiology.biomedcentral.com/articles/10.1186/gb-2013-14-1-104",
        "description": "当领域外的人问“你在做什么？”时，用来一步步介绍本专业概念的指南。",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "生物信息学简史 (2039年)(英文)",
        "url": "https://www.youtube.com/watch?v=uwsjwMO-TEA",
        "description": "C. Titus Brown从2039年的视角回望生物信息学发展史，演讲笔记见。",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": [
          {
            "label": "这里",
            "url": "http://ivory.idyll.org/blog/2014-bosc-keynote.html"
          }
        ]
      },
      {
        "name": "再见生物信息学(英文)",
        "url": "https://madhadron.com/science/farewell_to_bioinformatics.html",
        "description": "对生物信息学的批判观点",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "著名生物信息学系列采访",
        "url": "http://www.acgt.me/blog/2014/3/25/101-questions-a-new-series-of-interviews-with-notable-bioinformaticians",
        "description": "著名生物信息学家采访，对当今生物信息学研究现状的看法及职业规划有帮助",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "开源的生物信息学社会大学",
        "url": "https://github.com/ossu/bioinformatics",
        "description": "生物信息学免费课程",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Rosalind",
        "url": "http://rosalind.info/",
        "description": "Rosalind是一个通过解决问题学习生物信息学的平台",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "生物信息学101计划课件资源",
        "url": "https://bis.zju.edu.cn/bioinfo101/ppt_resources/",
        "description": "教育部生物科学\"101计划\"《生物信息学（含生物统计学）》核心课程（浙江大学陈铭、上海交通大学吕晖牵头，33所高校参与）的配套课件，共13章，覆盖生物统计学基础、深度学习与人工智能、生物信息资源、序列比对、基因组学与宏基因组学、转录组学、转录调控与表观遗传、蛋白质与代谢组学、表型组学、系统生物学、生物信息学应用与编程，提供师资培训版PPT下载，中文，适合系统入门与教师备课",
        "subCategory": "成为一个生物信息学家",
        "recommended": true,
        "extraLinks": []
      },
      {
        "name": "生物信息学算法(英文)",
        "url": "https://www.bioinformaticsalgorithms.org/read-the-book",
        "description": "Phillip Compeau和Pavel Pevzner编写的教材，前五章可免费在线阅读",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "写给孤独生物信息学家的指南(英文)",
        "url": "http://www.opiniomics.org/a-guide-for-the-lonely-bioinformatician/",
        "description": "本指南针对生物信息学家的职业发展。",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "生物信息学简史",
        "url": "https://doi.org/10.1093/bib/bby063",
        "description": "生物信息学简史",
        "subCategory": "成为一个生物信息学家",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Awesome-alternative-splicing",
        "url": "https://github.com/HussainAther/awesome-alternative-splicing",
        "description": "可变剪接软件、数据库与工具的资源库",
        "subCategory": "其它Awesome Bioinformatics",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Awesome AI-based Protein Design",
        "url": "https://github.com/opendilab/awesome-AI-based-protein-design",
        "description": "AI蛋白质设计相关的研究论文集",
        "subCategory": "其它Awesome Bioinformatics",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "下一代测序技术 - Elaine Mardis (2014)",
        "url": "https://youtu.be/6Is3W7JkFp8",
        "description": "1:34:35] - 二代和三代测序技术的综述，以及在癌症研究中的应用",
        "subCategory": "测序",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Annotated bibliography of \\*Seq assays",
        "url": "https://liorpachter.wordpress.com/seq/",
        "description": "约100篇论文列表，涉及从转录到可转座因子发现的各种测序技术",
        "subCategory": "测序",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "For all you seq... (PDF)",
        "url": "http://www.illumina.com/content/dam/illumina-marketing/documents/applications/ngs-library-prep/ForAllYouSeqMethods.pdf",
        "description": "(3456x5471) - Illumina提供的测序原理示意图，涵盖蛋白质相互作用，RNA转录，RNA-protein相互作用，低丰度RNA检测，RNA修饰，RNA结构，DNA重排，低丰度DNA检测，表观遗传学，DNA-蛋白质互作。",
        "subCategory": "测序",
        "recommended": true,
        "extraLinks": []
      },
      {
        "name": "RNA-seq的综述文章 (Biostars)",
        "url": "https://www.biostars.org/p/52152/",
        "description": "包括RNA-seq和分析方法的开创性文章",
        "subCategory": "RNA-Seq",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Informatics for RNA-seq: A web resource for analysis on the cloud",
        "url": "https://github.com/griffithlab/rnaseq_tutorial",
        "description": "使用亚马逊云服务分析RNA-seq的教育资源，包括数据准备、预处理、差异表达、转录本（isoform）发现、数据可视化与解释",
        "subCategory": "RNA-Seq",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "RNA-seqlopedia",
        "url": "http://rnaseq.uoregon.edu/",
        "description": "RNA-seqlopedia提供RNA-seq综述，以及成功进行RNA-seq实验必要选择",
        "subCategory": "RNA-Seq",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "A survey of best practices for RNA-seq data analysis",
        "url": "http://genomebiology.biomedcentral.com/articles/10.1186/s13059-016-0881-8",
        "description": "RNA-seq计算分析路线图，包括挑战/障碍和注意事项，以及如何整合RNA-seq数据和其它数据类型",
        "subCategory": "RNA-Seq",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Stories from the Supplement",
        "url": "https://www.youtube.com/watch?v=5NiFibnbE8o",
        "description": "46:39] - Lior Pachter分享著名RNA-seq分析软件CuffDiff和Cufflinks背后的故事及方法学",
        "subCategory": "RNA-Seq",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "RNA-seq生物信息学工具",
        "url": "https://en.wikipedia.org/wiki/List_of_RNA-Seq_bioinformatics_tools",
        "description": "RNA-seq分析工具Wiki列表，包括质控、比对、可变剪接分析与可视化",
        "subCategory": "RNA-Seq",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "RNA-seq Analysis",
        "url": "https://github.com/crazyhottommy/RNA-seq-analysis",
        "description": "关于RNA-seq分析各步骤及注意事项的笔记",
        "subCategory": "RNA-Seq",
        "recommended": false,
        "extraLinks": [
          {
            "label": "@crazyhottommy",
            "url": "https://github.com/crazyhottommy"
          }
        ]
      },
      {
        "name": "ChIP-seq analysis notes from Tommy Tang",
        "url": "https://github.com/crazyhottommy/ChIP-seq-analysis",
        "description": "ChIP-seq数据分析资源，包括文章，方法，软件和分析步骤",
        "subCategory": "ChIP-Seq",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Current Topics in Genome Analysis 2016",
        "url": "https://www.genome.gov/12514288/current-topics-in-genome-analysis-2016-course-syllabus-handouts-and-videos/",
        "description": "NIH举办了精彩的十四讲系列讲座，内容涵盖从序列分析到测序技术的基因组学。",
        "subCategory": "YouTube频道和播放列表",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "GenomeTV",
        "url": "https://www.youtube.com/user/GenomeTV",
        "description": "GenomeTV是NHGRI收录演讲、纪录片、会议的官方视频资源，包括基因组研究、问题与临床应用",
        "subCategory": "YouTube频道和播放列表",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Leading Strand",
        "url": "https://www.youtube.com/user/LeadingStrand",
        "description": "冷泉港(CSHL)会议主题演讲",
        "subCategory": "YouTube频道和播放列表",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Genomics, Big Data and Medicine Seminar Series",
        "url": "https://www.youtube.com/playlist?list=PLqLDR0CTP9_pboZCk6gR9Zn4kW7h9XWJI",
        "description": "关于基因组学，大数据，医药的系列研讨会",
        "subCategory": "YouTube频道和播放列表",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Rafael Irizarry's Channel",
        "url": "https://www.youtube.com/user/RafalabChannel/videos",
        "description": "Rafael Irizarry关于基因组统计学的学术报告",
        "subCategory": "YouTube频道和播放列表",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "NIH VideoCasting and Podcasting",
        "url": "https://www.youtube.com/user/nihvcast",
        "description": "NIH直播，不仅是基因组学和生物信息学，还包括其它特定领域使用生物信息学和基因组学的精彩演讲",
        "subCategory": "YouTube频道和播放列表",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "生物信息学算法课程视频(英文)",
        "url": "https://www.bioinformaticsalgorithms.org/lecture-videos",
        "description": "配套Phillip Compeau和Pavel Pevzner《Bioinformatics Algorithms》教材的免费课程视频",
        "subCategory": "YouTube频道和播放列表",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "ACGT",
        "url": "http://www.acgt.me/",
        "description": "Keith Bradnam的博客，主要关于生物学，基因组学以及生物信息学的看法",
        "subCategory": "博客",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Opiniomics",
        "url": "http://www.opiniomics.org/",
        "description": "Mick Watson的博客，主要关于生物信息学，基因组学和生物学",
        "subCategory": "博客",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Bits of DNA",
        "url": "https://liorpachter.wordpress.com/",
        "description": "Lior Pachter的博客，主要关于计算生物学的综述和评论",
        "subCategory": "博客",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "it is NOT junk",
        "url": "http://www.michaeleisen.org/blog/",
        "description": "Michael Eisen的博客，主要关于基因组学，DNA，进化",
        "subCategory": "博客",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "#!/perl/bioinfo",
        "url": "https://bioinfoperl.blogspot.com",
        "description": "EEAD-CSIC计算与结构生物学组用西班牙语和英语撰写的博客，内容涉及植物基因组学、计算与结构生物学的方法和代码",
        "subCategory": "博客",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Leek group基因组文献推荐阅读",
        "url": "https://github.com/jtleek/genomicspapers/",
        "description": "专家校正的基因组文献帮助快速入门基因组学，RNA-seq，基因组统计学，软件开发",
        "subCategory": "其它",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "在线计算生物学课程",
        "url": "https://doi.org/10.1371/journal.pcbi.1003662",
        "description": "本文介绍了数百个免费视频课程，对那些希望扩展其生物信息学和计算生物学知识的人们来说是必不可少的。这些课程分为11个学科领域，并附有评论和职业建议。",
        "subCategory": "其它",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Perl是如何拯救人类基因组计划(英文)",
        "url": "http://www.foo.be/docs/tpj/issues/vol1_2/tpj0102-0001.html",
        "description": "Lincoln D. Stein的一则轶闻，关于人类基因组计划中Perl语言的重要性",
        "subCategory": "其它",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Nature Biotechnology/PLos Computational Biology科普文章(英文)",
        "url": "https://liacs.leidenuniv.nl/~hoogeboomhj/mcb/nature_primer.html",
        "description": "Nature Biotechnology和PLos Computational Biology上关于计算生物学和生物信息学各种方法的入门的科普文章链接",
        "subCategory": "其它",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "PeerJ生物信息软件工具集",
        "url": "https://peerj.com/collections/45-bioinformatics-software/",
        "description": "Keith Crandall和Claus White整理的PeerJ上有趣、创新及吸引人的生物信息学工具",
        "subCategory": "其它",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "bio.tools",
        "url": "https://bio.tools",
        "description": "ELIXIR维护的生物信息学软件与数据库注册库，按EDAM本体标注功能、数据类型与操作，提供标准化元数据与API检索，目前收录约3.4万个工具/数据库",
        "subCategory": "其它",
        "recommended": false,
        "extraLinks": [
          {
            "label": "paper-2016",
            "url": "https://doi.org/10.1093/nar/gkv1116"
          }
        ]
      },
      {
        "name": "Biological Modeling",
        "url": "https://biologicalmodeling.org/",
        "description": "生物系统建模的免费在线课程，涵盖图灵斑图、转录因子网络基序、细菌趋化性、冠状病毒刺突蛋白以及白细胞图像分类",
        "subCategory": "其它",
        "recommended": false,
        "extraLinks": []
      }
    ]
  },
  {
    "id": "cat-9",
    "title": "在线社区",
    "items": [
      {
        "name": "Bioinformatics (on Discord)",
        "url": "https://discord.com/invite/3uxbPns",
        "description": "生物信息学Discord服务器",
        "subCategory": "",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "r-bioinformatics",
        "url": "https://www.reddit.com/r/bioinformatics/comments/7ndwm1/rbioinformatics_slack_channel_and_an_open_call/",
        "description": "r/bioinformatics官方Slack",
        "subCategory": "",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "BioinformaticsGRX",
        "url": "https://bioinformaticsgrx.es/",
        "description": "位于西班牙格拉纳达的生物信息学家社区",
        "subCategory": "",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "Comunidad de Desarrolladores de Software en Bioinformática",
        "url": "https://comunidadbioinfo.github.io/",
        "description": "以拉丁美洲为中心的生物信息学家社区",
        "subCategory": "",
        "recommended": false,
        "extraLinks": []
      },
      {
        "name": "COMBINE",
        "url": "https://combine.org.au/",
        "description": "澳大利亚生物信息学学生团体",
        "subCategory": "",
        "recommended": false,
        "extraLinks": []
      }
    ]
  }
];
