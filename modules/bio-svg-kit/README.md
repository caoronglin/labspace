# @labspace/bio-svg-kit

Zero-raster, Light/Dark theme-adaptive SVG bioinformatics visualization suite extracted from **LabSpace** (built for React 19 + Ant Design v6 `theme.useToken()`).

## Included Components

- `CircosSyntenySvg` — Interactive circular genome synteny ribbons with chromosome arcs and SVG export
- `GeneStructureTrackSvg` — Multi-track UTR / CDS / Domain / Motif gene structure viewer
- `VirtualGelSvg` — Simulated agarose gel electrophoresis with DNA ladder calibration
- `SangerTraceSvg` — 4-channel (A/C/G/T) fluorescence chromatogram with reference alignment & mismatch highlighting
- `VectorMapEditorCard` — Dual Circular/Linear GJSON plasmid viewer with range selection & AI design apply callback (`onRunAIDesign`, `onApplyFeature`, `onAskCopilot`)
- `FastqStreamPreviewCard` — Cursor-paginated FASTQ(.gz) read viewer & per-base Phred Q20/Q30 chart
