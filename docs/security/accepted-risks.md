# Accepted security risks

Each exception to the dependency scans (`pip-audit` in GitHub Actions and in Jenkins) is listed here, with its reason
and the condition for removing it. An exception is never added for a flaw that the code can reach.

| Advisory | Package | Since | Why it is accepted | Remove when |
|---|---|---|---|---|
| [GHSA-rr9w-vmjp-9cg9](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9) (CVE-2026-137940) | Pillow 13.0.0 | 22 Dec 2026 | Integer division or modulo in `ImageMath` can crash the process. Every Pillow version is affected and no fix exists yet. TerraMind never calls `ImageMath`: it only turns map tiles into PNG images (`to_png_bytes` in `data_engineering/geospatial/raster.py`). | Pillow publishes a fixed version: upgrade, then delete the `--ignore-vuln` option and this row. |
