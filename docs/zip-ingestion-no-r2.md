# No-card Telegram ZIP processing

## Decision
Keep the existing shared Telegram Bridge, shared Document API, KV and D1. Do not enable R2 or create another database, Worker, or project-specific ingestion service.

## Processing path
The GitHub Actions runner obtains a short-lived GitHub OIDC identity, asks the existing Bridge for the selected public-channel files, safely extracts ZIP archives, and sends extracted text to the Bridge. The Bridge validates the GitHub identity and forwards each entry through its existing service binding to the shared Document API. The API stores document metadata, extracted page text, searchable chunks, project grants, and ingestion events in the existing D1 database.

Supported text-indexed formats include PDF text, TXT, Markdown, CSV, JSON, XML, YAML, HTML, STEP/STP, IGES/IGS, and ASCII DXF. PDF text is extracted with pypdf. Large STEP/IGES files are indexed using a bounded text excerpt plus their filename, size, and hash; full CAD geometry is not converted or stored in D1. Binary CAD files such as SLDPRT and DWG receive searchable metadata records, not geometry extraction. Scanned PDFs with no selectable text are marked `ocr_pending`; OCR is not yet implemented.

## Security and project isolation
- The workflow does not require repository secrets. It uses GitHub's short-lived OIDC token, restricted to this repository, the `main` branch, and this workflow file.
- The Telegram bot token and Document API secret remain only in the existing Cloudflare Bridge. They are never exposed to the GitHub runner or printed in logs.
- The API grants indexed resources to the existing `ilianalift` and `tesltec` project IDs. Each project continues to query only documents granted to it.
- ZIP extraction rejects path traversal, symlinks, excessive nesting, too many entries, excessive expanded size, and suspicious compression ratios.
- Original Telegram files remain in the public shared Telegram resource channel. The GitHub artifact is temporary (one day); D1 stores extracted text and metadata, not permanent binary copies.

## Telegram download limitation
The actual runs downloaded and indexed the smaller resources, including the 20,439,449-byte ZIPs at message IDs 24 and 34. The 30.7 MB PDF at message 27 and the 104 MB ZIP at message 35 exceed the hosted Telegram Bot API 20 MB download limit; neither is included in the indexed archive set. The SHA256SUMS manifest at message 28 is included in the next pass. The two oversized source files still need to be split into smaller Telegram uploads or fetched through a separately operated local Bot API server. The workflow reports the limit explicitly rather than silently skipping either file.

## Run and verification
The workflow supports manual execution from GitHub Actions and a push trigger when the workflow file is updated on `main`. Its manifest records each download, extracted file, hash, and D1 indexing result. A successful CI syntax/build check is not proof of successful indexing; confirm the workflow result and query the project document/search API or D1 before declaring ingestion complete.
