# Elevator engineering reference library

**Status:** source files recovered, indexed, and engineering facts transcribed where the source is legible.  
**Source channel:** `SiteResourcesilianalif`  
**Archive run:** `52057655503` (artifact contains the four original PDFs).  
**Policy:** source values are kept separate from user-supplied values and from unverified interpretations. No inferred dimensions are promoted to manufacturing data.

## Source inventory and indexing

| Telegram message | Original file | Pages | SHA-256 | Search index |
|---:|---|---:|---|---:|
| 83 | `YaranBook1.pdf` | 111 | `80ea274f525cd5e0c58544b48ec545abcb97a75fd5185a987ca8559167aad8af` | 113 chunks; OCR, 73,761 chars |
| 85 | `selecom book 3201and hydra plusp1.pdf` | 50 | `dfea3b3137a075e6f2b3c5fee317ace3b2aed1a00988f6d9ed263f45520897f7` | 51 chunks; OCR, 26,949 chars |
| 86 | `10-HOME-LIFT-COMPONENTS (3).pdf` | 29 | `dd2bc04f2cbfb6fd97f90aea19a72e6b82654c16bff9ddf565df159d86d2a958` | 32 chunks; text extraction, 18,160 chars |
| 87 | `Dongbo-Chain-DBC-General-Catalogue (1).pdf` | 138 | `918825a1d7a8b4d4ffd68feeb1421938c34dd5a79d91119dfe8b014be1e4039a` | 196 chunks; OCR, 223,811 chars |

The archive manifest records all four PDFs as downloaded and indexed. The document API grants the indexed Telegram archive entries to both `ilianalift` and `tesltec`. Combined searchable corpus: **392 chunks**. The original PDFs remain in the Telegram source channel; this repository stores the normalized engineering notes and provenance, not duplicate binaries.

## 1. Yaran — door installation guide and product catalogue

Source: message 83, printed pages 9–17 and 21–26 of the installation guide; brochure/product pages 2–13 (PDF pages 98–109).

### Door envelope dimensions transcribed from drawings

**Evidence classification:** every numeric dimension in the tables below was read from an explicit printed dimension label/leader on the referenced manufacturer drawing (`explicit_catalog_dimension_callout`). No value in these tables was estimated by measuring pixels. The cm-to-mm conversion is arithmetic only. The structured JSON stores this classification per record.

All values below are millimetres. The source drawings label many dimensions in centimetres; values were converted by ×10. “Overall door length” and “clear opening” are different dimensions and must not be interchanged. “Leaf width” is the dimension shown for one moving leaf. Depth is the dimension marked at the sill/door package in the drawing; it is not a verified shaft-wall clearance.

#### Car door — telescopic

| Leaves / clear opening | Overall length | Leaf width | Package depth | Panel height | Overall height | Semi-auto mass | Full-auto mass | Source |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| 2 / 700 | 1090 | 370 | 130 | 2000 | 2520 | 56 kg | 55.5 kg | PDF p.18 |
| 2 / 800 | 1240 | 420 | 130 | 2000 | 2520 | 61 kg | 63 kg | PDF p.18 |
| 2 / 900 | 1390 | 470 | 130 | 2000 | 2520 | 63 kg | 68 kg | PDF p.19 |
| 3 / 700 | 960 | 245 | 180 | 2000 | 2520 | 59 kg | 60 kg | PDF p.19 |
| 3 / 800 | 1090 | 282 | 180 | 2000 | 2520 | 64 kg | 65 kg | PDF p.20 |
| 3 / 900 | 1240 | 320 | 180 | 2000 | 2520 | 70 kg | 71 kg | PDF p.20 |

#### Landing door — telescopic

| Leaves / clear opening | Overall length | Leaf width | Package depth | Panel height | Overall height | Mass | Source |
|---|---:|---:|---:|---:|---:|---:|---|
| 2 / 700 | 1180 | 370 | 130 | 2000 | 2350 | 69 kg | PDF p.21 |
| 2 / 800 | 1330 | 420 | 130 | 2000 | 2350 | 77.5 kg | PDF p.21 |
| 2 / 900 | 1480 | 470 | 130 | 2000 | 2350 | 85.5 kg | PDF p.22 |
| 3 / 700 | 1090 | 245 | 180 | 2000 | 2350 | 77 kg | PDF p.22 |
| 3 / 800 | 1220 | 282 | 180 | 2000 | 2350 | 83 kg | PDF p.23 |
| 3 / 900 | 1360 | 320 | 180 | 2000 | 2350 | 89.5 kg | PDF p.23 |

#### Central-opening doors

| Door location | Clear opening | Overall length | Leaf width | Package depth | Panel height | Mass | Source |
|---|---:|---:|---:|---:|---:|---:|---|
| Car, 2-leaf central | 700 | 1460 | 370 | 90 | 2000 | 57 kg | PDF p.24 |
| Car, 2-leaf central | 800 | 1660 | 420 | 90 | 2000 | 63 kg | PDF p.24 |
| Car, 2-leaf central | 900 | 1860 | 470 | 90 | 2000 | 68.5 kg | PDF p.25 |
| Landing, 2-leaf central | 700 | 1460 | 370 | 90 | 2000 | 65.5 kg | PDF p.25 |
| Landing, 2-leaf central | 800 | 1660 | 420 | 90 | 2000 | 73 kg | PDF p.26 |
| Landing, 2-leaf central | 900 | 1860 | 470 | 90 | 2000 | 79.5 kg | PDF p.26 |

**Modeling caution:** the source gives envelope/leaf widths and masses, not complete component cross-sections. It does not by itself define hanger geometry, upper rail profile, lower guide, shoe, operator bracket, belt routing, fastener positions, clearances, or a full fabrication drawing. Do not generate manufacturing-ready solids from these envelope values alone.

### Yaran spare-parts/product pages

PDF pages 100–108 contain technical product tables and illustrated spare-parts lists for automatic telescopic doors, central doors, cabin doors, and landing doors. The illustrated part families include door operators/motors, encoders, controllers/displays, switches/contacts, rollers, belts, hangers/brackets, guides/shoes, rails/threshold parts, and locking hardware. These pages are visually catalogued in the source but the small printed table cells are not yet fully transcribed into exact part-number/dimension records. Keep them searchable in the OCR index; do not infer SKU or dimensions from the thumbnail illustrations.

## 2. YAPSELECO / “Selecom” manual — car and landing door sizes

Source: message 85. The PDF filename says “selecom”, while the manual pages themselves identify **YAPSELECO**. Preserve both identifiers in search metadata; do not silently relabel the manufacturer.

### Car door table (printed page 22)

| Nominal opening (mm) | Overall length (mm) | Depth (mm) | Panel height (mm) | Panel width (mm) | Door height field | Hand |
|---:|---:|---:|---:|---:|---|---|
| 700 | 1105 | 100 | 2010 | 370 | 2640 − 210 | R/L |
| 800 | 1255 | 100 | 2010 | 420 | 2640 − 210 | R/L |
| 900 | 1405 | 100 | 2010 | 470 | 2640 − 210 | R/L |
| 1000 | 1555 | 100 | 2010 | 520 | 2640 − 210 | R/L |

The manual footnote says the door-drive box size is “−210 mm”; retain this as a source expression rather than simplifying it to a new absolute dimension.

### Landing door table (printed page 25)

| Nominal opening (mm) | Overall length (mm) | Depth (mm) | Panel height (mm) | Panel width (mm) | Door height (mm) | Hand |
|---:|---:|---:|---:|---:|---:|---|
| 700 | 1180 + 20 | 150 | 2010 | 370 | 2300 | R/L |
| 800 | 1330 + 20 | 150 | 2010 | 420 | 2300 | R/L |
| 900 | 1480 + 20 | 150 | 2010 | 470 | 2300 | R/L |
| 1000 | 1630 + 20 | 150 | 2010 | 520 | 2300 | R/L |

The footnote explicitly says to consider the telescopic door panel 20 mm more while the panels are in the open position. Keep the “+20” term and its condition in the parametric data; do not bake it into all closed-state dimensions.

Other readable manual sections cover full-door installation, panel alignment, hanger mounting, shoes, sill components, lock pulley adjustment, belt tension, maintenance, drive controller setup, and encoder/motor connections. The instructions are service guidance, not a substitute for electrical safety procedures or the manufacturer's latest revision.

## 3. Home-lift hydraulic components — MINI jack and MHY power units

Source: message 86, drawing series HL 10.01 onward, revision 08 dated 03-23 for the MINI jack table.

### MINI jack — ram/cylinder table

| Ram type | Ram d (mm) | Wall e (mm) | Ram area A (mm²) | A1 (mm²) | i (mm) | J × 10⁴ (mm⁴) | Prx (kg/mm) | Cylinder D (mm) | ecyl (mm) | bc (mm) | d2 (mm) | d3 (mm) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 60×5 | 60 | 5 | 2827 | 864 | 19.5 | 32.94 | 0.0068 | 90 | 5 | 108 | 100 | — |
| 70×5 | 70 | 5 | 3848 | 1021 | 23 | 54.24 | 0.0079 | 90 | 5 | 108 | 100 | — |
| 80×5 | 80 | 5 | 5027 | 955 | 26.6 | 83.22 | 0.0092 | 100 | 5 | 113 | 110 | — |
| 80×7.5 | 80 | 7.5 | 5027 | 1708 | 25.8 | 113.44 | 0.013 | 100 | 5 | 113 | 110 | 110 |
| 80×12 | 80 | 12 | 5027 | 2564 | 24.4 | 152.79 | 0.020 | 100 | 5 | 113 | 110 | 110 |

The source drawing also lists common mounting dimensions e1=24, u1=6, h1=22, s1=6.5 mm. Other jack/cylinder dimensions vary by type: A=300 mm, B=130/140/160 mm, C=250 mm, E=80/90/110 mm, F=22 mm. The printed weight expressions are type-dependent: 17.5×S+20, 18.5×S+20, 20×S+22, 25×S+23, and 30×S+24; oil-volume fields Vc/Vr are respectively 2.8/2.2, 3.8/1.2, 5/1.3, 5/1.3, and 5/1.3 L/m as printed. Confirm the original drawing's column mapping before using these formula fields in a released calculation.

- Maximum static pressure: **5 MPa (50 bar)**.
- Damping stroke: **35 mm**.
- Overall dimension annotation: **stroke + 235 mm**.
- The table is a manufacturer envelope/reference; it does not specify every port/thread detail for every jack variant.

### MHY power units

| Power unit | Tank volume shown | Max tank volume | Pump flow, KV/EV10 | Pump flow, H2S | Motor power |
|---|---:|---:|---:|---:|---:|
| MHY4 | 4 L | 38 L + working oil <42 L | 8–35 L/min | 8–30 L/min | 1.1–3 kW |
| MHY2 | 8 L | 19 L + working oil <27 L | 8–23 L/min | 8–23 L/min | 1.1–3 kW |
| MHY3 | 9 L | 40 L + working oil <49 L | 8–23 L/min | 8–23 L/min | 0.75–2.2 kW |

The drawings list hose connection alternatives M30×2 male, BSP 1/2-inch male, and BSP 3/4-inch male. Do not assume all three ports are simultaneously present on every valve/unit; select from the specific drawing variant.

### Rupture valve

- Type: 3/4-inch, model **691900G06**.
- Nominal oil flow: 8–23 L/min.
- Maximum static pressure: 50 bar.
- The manual describes adjustment to operate at a speed 0.3 m/s above nominal lift speed and requires empty-car verification before full-load testing. Adjustment and recalibration are for trained/authorized personnel only.

## 4. Dongbo Chain — escalator step chain

Source: message 87, *Dongbo Chain General Catalogue*, printed pages 106–107 (PDF pages around 107–108).

The escalator table gives the following source values:

| Chain | Type | Pitch P (mm) | Roller diameter R (mm) | Inner width W (mm) | Breaking load (kgf) |
|---|---|---:|---:|---:|---:|
| DBC C-8T | C | 68.4 | 32 | 21 | 8,300 |
| DBC C-10T | C | 68.4 | 32 | 21 | 10,000 |
| DBC C-13T | C | 68.4 | 32 | 21 | 13,000 |
| DBC C-16S | C | — | — | 30 | 16,000 |

The same catalogue lists other escalator-chain families: H, N, and A (axle type), with distinct pitches and dimensions. Do not mix their data with Type-C. For example, the table lists H-family pitch values 67.73/67.6/66.6 mm depending on chain designation and N-family pitch 81.28 mm.

**Important boundary:** the Dongbo catalogue's C-13T row does not specify link count, pin diameter, or sprocket tooth count in this table. Those values must not be invented from the C-13T name. The user's separate design note says 19 links and pin diameter 14.29 mm; store those as project-supplied/awaiting cross-check, not as Dongbo-confirmed catalogue facts. The catalogue's 13,000 kgf is a breaking-load figure, not a working-load rating.

## Engineering library follow-up / unresolved extraction

1. Yaran PDF pages 98–108 contain dense scanned product tables and spare-parts plates. Their OCR chunks are searchable, but exact part numbers and every table cell still need high-resolution page-level transcription before being used as CAD dimensions.
2. The hydraulic MINI jack table's secondary formula/weight/oil columns should be checked against the drawing image before implementing equations.
3. No complete manufacturer sprocket drawing for DBC C-13T was present in the four PDFs.
4. No verified STEP/DXF component geometry was found in these four PDF documents.

## Machine-readable companion

See `data/elevator-reference.json` for the structured dimensions and source page references. The JSON deliberately preserves unknowns as `null` and includes provenance/status fields.


## Evidence provenance update (2026-12-27)

The dimensional records in the machine-readable library now carry explicit evidence classes. Values read from printed dimension leaders are tagged `explicit_catalog_dimension_callout`; values read from printed tables are tagged `explicit_catalog_table_value`. No value measured from image pixels has been promoted into manufacturer-authoritative dimensions. The Yaran technical tables on PDF pages 100–102 remain pending cell-by-cell transcription, and spare-part plates on pages 107–108 are not treated as dimensioned part drawings.

The full page-coverage log, source-page mapping, reviewed drawing findings and outstanding items are in [Catalog page-by-page review log](catalog-page-review-log.md).

**Source-page correction:** the Dongbo escalator-chain table is PDF page 105, printed page 107. The C-13T row gives pitch 68.4 mm, roller diameter 32 mm, inner width 21 mm and breaking load 13,000 kgf; it does not give link count, pin diameter or C-13T sprocket geometry. The 19-link and 14.29 mm pin values remain project-supplied and unverified.
