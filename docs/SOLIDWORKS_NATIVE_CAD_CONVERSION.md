# Native SolidWorks CAD conversion path

## Purpose

The Telegram archive reader can retrieve and unpack the original CAD files. OCCT measures neutral CAD formats (STEP/IGES), but it does not decode native SolidWorks SLDPRT/SLDASM documents. The native conversion stage therefore uses SolidWorks' own COM automation and exports STEP before OCCT measurement.

## Workflow

1. Run **Telegram archive reader** for the target message. Its artifact is retained for seven days.
2. Run **SolidWorks native CAD export** with the successful archive-reader run ID and message ID.
3. The second workflow downloads that exact artifact, copies the original files without renaming them, and invokes `scripts/solidworks_batch_export.ps1`.
4. SolidWorks opens each SLDPRT/SLDASM silently and exports a matching STEP file. A JSON report records every export, warning, and failure.
5. `scripts/cad_geometry_inventory.py` measures each STEP/IGES model with OCCT and reports bounding dimensions, volume, surface area, solid/face/edge counts, and source units (not normalized).

## Required runner (important)

The SolidWorks workflow is deliberately restricted to a repository self-hosted runner with all four labels:

- `self-hosted`
- `windows`
- `x64`
- `solidworks`

That runner must have:
- Windows x64;
- a working, activated SolidWorks installation and license;
- SolidWorks COM automation enabled for the runner account;
- Python 3.12 and network access to GitHub Actions.

A standard GitHub-hosted Windows runner is **not** sufficient: it does not include SolidWorks or a SolidWorks license. The workflow will remain queued until a matching self-hosted runner is online. No license, runner, cloud CAD service, or credential is created by this repository change.

## Data integrity and safety

- Original SLDPRT/SLDASM files are preserved; STEP files are additional outputs.
- Source paths are retained under the export directory to avoid collisions between repeated filenames.
- Existing STEP outputs are not overwritten on rerun.
- A failed or partial conversion is reported per file; it is not counted as measured geometry.
- Assembly exports may fail if referenced components are absent. The report preserves those failures rather than inventing assembly structure.
- STEP units are not normalized by the inventory script. Unit metadata must be verified before comparing measurements to millimetre design inputs.
- A successful STEP export and a bounding-box measurement do not establish that a component belongs to the escalator chain mechanism or validate roller/flank contact.

## Current message 34 archive

The inspected archive currently contains 118 SLDPRT files and no SLDASM, SLDDRW, STEP, or IGES files. Its top-level folder is named `sızdırmazlık elemanları set1` (sealing elements set 1), so it appears to be a seal-component library rather than an escalator-chain/sprocket assembly. That folder label is a source clue, not geometric proof. Do not use these parts as chain or sprocket geometry unless the exported geometry and authoritative source documents establish the connection.

## Running

Open the repository's Actions tab, select **SolidWorks native CAD export**, and run it with:
- source run ID: the successful Telegram archive-reader run;
- message ID: the target Telegram message.

If the job is queued, check that the required self-hosted Windows SolidWorks runner is online. Do not switch to a generic cloud runner or claim geometry analysis completed without the STEP artifact and OCCT report.
