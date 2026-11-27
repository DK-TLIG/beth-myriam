# Source material (not committed — see /.gitignore)

| Path | What | Sensitive? |
|---|---|---|
| `export.xml` | WordPress export (all content) | **Yes** – donor records, Stripe keys |
| `uploads/` | Media only (year folders + `revslider/`), copied from the archive | No |
| `mirror/` | `wget --mirror` of a local, offline copy of the site | No |

## Full WP Engine backup

Not kept here (it held wp-config, database dumps and donor CSVs). The original
zip is `~/Downloads/site-archive-bethmyriam-live-*.zip`. The mirror was made
from an offline copy of it, run in podman with no internet access.
