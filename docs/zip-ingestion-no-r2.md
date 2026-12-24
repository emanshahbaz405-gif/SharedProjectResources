# No-card Telegram ZIP processing

## Decision
Keep the existing shared Telegram Bridge, shared Document API, KV and D1. Do not enable R2 or create another database, Worker, or project-specific ingestion service.

## Processing path
The GitHub Actions runner downloads Telegram channel files, safely extracts ZIP archives, and sends extracted text to the existing Bridge. The Bridge authenticates the request and forwards each entry through its existing service binding to the shared Document API. The API stores document metadata, extracted page text, searchable chunks, project grants, and ingestion events in the existing D1 database.

Supported text-indexed formats include PDF text, TXT, Markdown, CSV, JSON, XML, YAML, HTML, STEP/STP, IGES/IGS, and ASCII DXF. PDF text is extracted with pypdf. STEP and IGES files are indexed as text; their binary CAD geometry is not converted or stored in D1. Scanned PDFs with no selectable text are marked `ocr_pending`; OCR is not yet implemented.

## Security and project isolation
- The workflow uses the existing `TELEGRAM_BOT_TOKEN` and `BRIDGE_ADMIN_SECRET` GitHub Actions secrets. No new secrets, Telegram API ID/hash, phone registration, or payment card are required.
- The Bridge checks its existing admin secret and forwards to the Document API using its existing service binding and API secret.
- The API grants indexed resources to the existing `ilianalift` and `tesltec` project IDs. Each project continues to query only documents granted to it.
- ZIP extraction rejects path traversal, symlinks, excessive nesting, too many entries, excessive expanded size, and suspicious compression ratios.
- Original Telegram files remain in the public shared Telegram resource channel. The GitHub artifact is temporary (one day); D1 stores extracted text and metadata, not permanent binary copies.

## Telegram download limitation
The hosted Telegram Bot API download endpoint is limited to 20 MB per file. Files larger than that cannot be downloaded by this runner using the existing bot identity. In the current channel, the ZIPs at message IDs 24 and 34 (about 20.4 MB) and 35 (about 104 MB) exceed that limit and will be reported as failed, not silently indexed. Smaller resources can be processed. These oversized files need to be split into smaller Telegram uploads or fetched through a separately operated local Bot API server; this implementation does not claim to solve that limit.

## Run and verification
The workflow supports manual execution from GitHub Actions and a one-time push trigger when the workflow file is updated on `main`. Its manifest records each download, extracted file, hash, and D1 indexing result. A successful CI syntax/build check is not proof of successful Telegram download or indexing; confirm the workflow run and then query the project document/search API or D1 before declaring ingestion complete.
