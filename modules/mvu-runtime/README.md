# @labspace/mvu-runtime

Zero-dependency strict Model-View-Update (MVU) runtime (`useMvu` for React + headless `createMvuStore`) and standalone architectural isolation linter CLI (`mvu-check`), extracted from **LabSpace**.

## Usage

```bash
# Verify MVU purity & view isolation in CI
npx mvu-check --pure src/mvu --view src/pages
```
