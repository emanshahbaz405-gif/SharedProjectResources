# Catalog page-by-page review log

**Review date:** 2026-12-27  
**Source:** Telegram channel `SiteResourcesilianalif`, archive run `52057655503`.

## Evidence classes — mandatory for every dimension

| Class | Definition | Admission to manufacturer-authoritative dimensions |
|---|---|---|
| `explicit_catalog_table_value` | Legible number printed in a manufacturer table | Yes |
| `explicit_catalog_dimension_callout` | Legible number printed beside a dimension line/leader in a manufacturer drawing | Yes; label-read, not pixel-measured |
| `interpreted_from_drawing` | Geometric/symbolic interpretation without explicit numeric callout | No; provisional field only |
| `measured_from_image` | Approximate pixel/scale measurement from raster | No; separate field with calibration and uncertainty |
| `user_supplied_unverified` | User/project value not confirmed in source | No; keep separate |
| `unresolved` | Unreadable, missing or conflicting | No; never guess |

A dimension printed beside a dimension line is an explicit catalogue callout even if the PDF page is scanned. It is not a measurement from pixels. The shape or apparent scale of an illustration is not dimensional evidence.

## Page coverage

| File / Telegram message | Pages | OCR/text pass | Visual scan | Detailed dimension/drawing pages |
|---|---:|---|---|---|
| `YaranBook1.pdf` / #83 | 111 | Pagewise OCR on all 111 pages | All pages in contact-sheet review | PDF pp.18–26, 100–102, 107–108 |
| `selecom book 3201and hydra plusp1.pdf` / #85 | 50 | Text layer pagewise; image OCR/detail pass on key table pages | All pages in contact-sheet review | PDF pp.24–28; printed pp.22 and 25 |
| `10-HOME-LIFT-COMPONENTS (3).pdf` / #86 | 29 | Text layer pagewise | All pages in contact-sheet review | PDF pp.1–10 and 22–23 |
| `Dongbo-Chain-DBC-General-Catalogue (1).pdf` / #87 | 138 | Text layer pagewise | All pages in contact-sheet review | PDF p.105 (printed p.107) |

“Visual scan” means each page was included in a contact-sheet pass to identify text, tables, diagrams and drawing sheets. “Detailed inspection” means a page was separately rendered at higher resolution and checked for the listed dimensions. These are different levels of review.

## Verified source findings

### YaranBook1 — door envelope drawings

PDF pp.18–26 contain legible manufacturer dimension and mass labels. The existing envelope records in `data/elevator-reference.json` are classified as `explicit_catalog_dimension_callout`: values were read from printed dimension leaders, not measured from image pixels.

- p.18: car telescopic 2-leaf, clear openings 70 and 80 cm; overall lengths 109 and 124 cm; leaf widths 37 and 42 cm; package depth 13 cm; panel height 200 cm; overall height 252 cm. Both drawings show semi-automatic and automatic masses.
- p.19: car telescopic 2-leaf 90 cm and 3-leaf 70 cm variants.
- p.20: car telescopic 3-leaf 80 and 90 cm variants.
- pp.21–23: landing telescopic 2- and 3-leaf variants; overall height 235 cm and panel height 200 cm.
- pp.24–26: central-opening car and landing variants; package depth 9 cm and panel height 200 cm.

Centimetre values were converted to millimetres arithmetically; this is unit conversion, not image measurement. These are envelope values only. They do not define hanger, rail profile, lower guide, shoe, operator, belt routing, fasteners or complete fabrication geometry.

### YaranBook1 — further technical tables and parts plates

- pp.100–102 contain additional technical tables for telescopic, landing and central doors. Small Persian cells still require dedicated row/column transcription. No uncertain OCR values from these tables have been promoted into engineering dimensions.
- pp.107–108 are illustrated spare-part inventories. They identify component families, but do not provide reliable part numbers or dimensional callouts for pictured parts. Do not infer SKU or dimensions from illustrations.
- pp.103–106 contain explanatory/service and controller material; no dimensions have been imported by photographic scaling.

### YAPSELECO / “Selecom” door tables

The filename contains “selecom”; the manual branding identifies **YAPSELECO**. Keep both identifiers.

- PDF p.25 (printed p.22), car-door table: openings 700/800/900/1000 mm; lengths 1105/1255/1405/1555 mm; depth 100 mm; panel height 2010 mm; panel widths 370/420/470/520 mm; door-height field exactly `2640-210`; type R/L.
- PDF p.28 (printed p.25), landing-door table: openings 700/800/900/1000 mm; length expressions exactly `1180+20`, `1330+20`, `1480+20`, `1630+20`; depth 150 mm; panel height 2010 mm; panel widths 370/420/470/520 mm; door height 2300 mm; type R/L.
- The landing footnote says the telescopic panel is considered 20 mm more while the panels are in the open position. Keep the condition and expression; do not apply +20 to every closed-state dimension.
- Retain the car-door expression and drive-box footnote verbatim; do not simplify without manufacturer clarification.

### Hydronic Lift — MINI jack and power units

- PDF p.1, revision 08, date 03-23: MINI jack data are explicit printed table values. Weight and oil-volume expressions must remain attached to their exact table rows.
- PDF p.1 drawing callouts explicitly show `STROKE + 235`, maximum static pressure 5 MPa and damping stroke 35 mm.
- PDF pp.2–10 contain variant-specific MHY4, MHY2 and MHY3 power-unit drawings. Do not merge KV/EV10 and H2S variants. Example: p.2 MHY4 has a 4 L tank, max 38 L working-oil volume (total not exceeding 42 L), pump flow 8–35 L/min, motor power 1.1–3 kW, 600 × 300 mm base footprint, 640 mm overall vertical dimension and 345 mm tank height.
- M30×2 male, BSP 1/2-inch male and BSP 3/4-inch male are listed as connection alternatives on variant drawings; they are not all guaranteed on every unit.
- PDF p.22: rupture valve 3/4-inch, model 691900G06. Drawing callouts: body width 50 mm, body height 100 mm, port-centre spacing 35.5 mm and M30×2 thread. Printed flow 8–23 L/min and max static pressure 50 bar. These dimensions apply only to the illustrated valve.
- pp.23–24 are installation/troubleshooting guidance. Do not infer missing dimensions or port positions from photos.

### Dongbo Chain — escalator chain

- PDF p.105, printed p.107, contains the escalator-chain table. DBC C-13T explicitly lists pitch 68.4 mm, roller diameter 32 mm, inner width 21 mm and breaking load 13,000 kgf.
- 13,000 kgf is breaking load, not allowable working load.
- The row does not specify C-13T link count, pin diameter or matching sprocket tooth count.
- Project values 19 links and 14.29 mm pin diameter remain `user_supplied_unverified`, not Dongbo-confirmed.
- PDF pp.114–134 contain sprocket tables for other standard roller/conveyor chain families. This does not establish compatibility with escalator chain C-13T. No C-13T-specific sprocket drawing was identified.

## Outstanding items — remain out of authoritative dimension fields

1. Complete cell-by-cell transcription of Yaran pp.100–102, with exact row/column and page provenance.
2. Obtain an authoritative C-13T sprocket drawing or manufacturer confirmation before specifying tooth count, pitch circle or tooth profile.
3. Continue variant-by-variant extraction of Hydronic pp.2–10 if those envelopes are needed in CAD; do not infer hidden geometry.
4. Obtain manufacturer sections/STEP/DXF for door hangers, upper rails, lower guides, shoes and operators.

## Library admission rule

Only `explicit_catalog_table_value` and `explicit_catalog_dimension_callout` may enter manufacturer-authoritative dimension fields. All other classes remain separate provisional records with page, method, confidence/uncertainty and status. Never fill blanks by interpolation or assumption.


## Follow-up high-resolution page review — 2026-12-27

### Yaran PDF pages 100–102

The three pages have now been rendered at 300 dpi and visually inspected. They contain seven separate tables:

- PDF p.100: automatic telescopic car door tables for double-, three- and four-leaf configurations (nine size rows in each table).
- PDF p.101: automatic telescopic landing door tables for double-leaf (nine size rows) and three-leaf (eight size rows).
- PDF p.102: automatic central-opening car and landing door tables (six size rows each).

Column headings cover door size/opening, overall length, width, thickness, standard height, opening height and door weight. The raster table cells are now identified and page-mapped, but I am **not** publishing a row of numbers yet: the Persian digit glyphs in the compressed scan still require independent transcription and cross-check to avoid a one-digit or column-shift error. Every one of these seven tables remains `unresolved` in the dimensional library until that verification is complete. This is a deliberate hold, not an omission.

### Yaran PDF pages 107–108 — spare parts

Both pages have been checked at high resolution. They are picture inventories with Persian component labels and photos, not dimensioned part drawings. They do not show stable manufacturer SKU/part numbers or numeric dimension leaders. Component-family identification can be retained as a visual index, but no dimensions or part numbers are admitted to the authoritative library. To create CAD parts, a dimensioned manufacturer drawing or original STEP/DXF is still required.

### Hydronic PDF pages 2–10 — model/valve-specific power units

All nine sheets were rendered and checked separately. They are not one generic power unit: each sheet pairs a tank family with a specific valve type. The structured library now stores each combination as its own record, including its page, manual sheet number, flow and motor range, tank/oil limits, and explicit envelope callouts.

| PDF page | Unit / valve | Flow (L/min) | Motor (kW) | Tank (L) | Overall H (mm) | Base L × W (mm) |
|---:|---|---:|---:|---:|---:|---:|
| 2 | MHY4 / KV | 8–35 | 1.1–3 | 4 | 640 | 600 × 300 |
| 3 | MHY4 / EV10 3/4 in | 8–35 | 1.1–3 | 4 | 640 | 600 × 300 |
| 4 | MHY4 / H2S two-speed | 8–30 | 1.1–3 | 4 | 640 | 600 × 300 |
| 5 | MHY2 / KV | 8–23 | 1.1–3 | 8 | 575 | 500 × 260 |
| 6 | MHY2 / EV10 3/4 in | 8–23 | 1.1–3 | 8 | 575 | 500 × 260 |
| 7 | MHY2 / H2S two-speed | 8–23 | 1.1–3 | 8 | 575 | 500 × 260 |
| 8 | MHY3 / KV | 8–23 | 0.75–2.2 | 9 | 690 | 670 × 265 |
| 9 | MHY3 / EV10 3/4 in | 8–30 | 0.75–3 | 9 | 690 | 670 × 265 |
| 10 | MHY3 / H2S two-speed | 8–30 | 0.75–3 | 9 | 690 | 670 × 265 |

For MHY4, the side-view callouts also show 345 mm tank height; MHY2 shows 291 mm; MHY3 shows 490 mm internal/side-view height with 690 mm overall. These are explicit drawing callouts, not pixel measurements. The plan-view footprints and overall heights are likewise read from dimension labels. The oil-volume limits remain separate: MHY4 4 L tank + max 38 L working oil, total ≤42 L; MHY2 8 L + max 19 L, total ≤27 L; MHY3 9 L + max 40 L, total ≤49 L.

Connection callouts list M30×2 male, BSP 1/2-inch male and BSP 3/4-inch male as alternatives. The drawing does not mean all three are fitted to one selected unit. The selected interface must be confirmed against the exact valve/unit order code before CAD interface geometry is frozen.

### Dongbo sprocket section — C-13T

PDF pp.114–134 were checked against the section headings and extracted text. The catalogue contains sprocket tables for standard roller chain, double-pitch chain and standard conveyor chain. It does not identify a C-13T escalator step-chain sprocket drawing. Therefore, no standard sprocket table has been copied into the C-13T model. C-13T tooth count, pitch circle, tooth profile, root clearance and hub/bore remain unresolved pending a dedicated manufacturer drawing or written confirmation.

## Current hold points

- Yaran p.100–102: table structures mapped, but numeric cell transcription remains held for independent verification.
- Yaran p.107–108: image inventory only; no authoritative dimensions/SKUs.
- Dongbo C-13T: no dedicated sprocket drawing found in this catalogue.
- Hydronic: variant-specific power-unit records now separated and page-provenanced; confirm actual ordered valve and hose port before interface release.
