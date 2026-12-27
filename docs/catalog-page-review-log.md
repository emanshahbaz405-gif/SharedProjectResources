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
