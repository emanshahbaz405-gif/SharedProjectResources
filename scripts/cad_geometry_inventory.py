#!/usr/bin/env python3
"""Inventory extracted CAD resources and measure neutral STEP/IGES geometry with OCCT.

Native SolidWorks files are recorded but deliberately not guessed or parsed: they
must be exported by a compatible SolidWorks installation to STEP/Parasolid first.
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path("work/extracted")
REPORT = Path("work/cad-geometry-report.json")
CAD_EXTENSIONS = {".sldprt", ".sldasm", ".slddrw", ".step", ".stp", ".iges", ".igs", ".stl", ".dxf"}


def digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def count_subshapes(shape, kind, explorer_type):
    explorer = explorer_type(shape, kind)
    count = 0
    while explorer.More():
        count += 1
        explorer.Next()
    return count


def call_static(owner, names, *args):
    for name in names:
        fn = getattr(owner, name, None)
        if fn is not None:
            return fn(*args)
    raise RuntimeError("OCCT API method unavailable: " + "/".join(names))


def inspect_neutral(path: Path, ext: str) -> dict:
    try:
        from OCP.Bnd import Bnd_Box
        from OCP.BRepBndLib import BRepBndLib
        from OCP.BRepGProp import BRepGProp
        from OCP.GProp import GProp_GProps
        from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_SOLID
        from OCP.TopExp import TopExp_Explorer
        from OCP.IFSelect import IFSelect_RetDone
        if ext in {".step", ".stp"}:
            from OCP.STEPControl import STEPControl_Reader
            reader = STEPControl_Reader()
        else:
            from OCP.IGESControl import IGESControl_Reader
            reader = IGESControl_Reader()
        status = reader.ReadFile(str(path))
        if status != IFSelect_RetDone:
            raise RuntimeError("OCCT could not read neutral CAD file")
        transferred = reader.TransferRoots()
        if transferred <= 0:
            raise RuntimeError("OCCT transferred no roots")
        shape = reader.OneShape()
        if shape.IsNull():
            raise RuntimeError("OCCT returned a null shape")

        bounds = Bnd_Box()
        call_static(BRepBndLib, ("Add_s", "Add"), shape, bounds)
        # Bnd_Box.Get() is exposed by some OCP builds with an unbound
        # Bnd_Box::Limits return type and raises a pybind conversion TypeError.
        # CornerMin/CornerMax expose gp_Pnt values consistently.
        minimum = bounds.CornerMin()
        maximum = bounds.CornerMax()
        xmin, ymin, zmin = minimum.X(), minimum.Y(), minimum.Z()
        xmax, ymax, zmax = maximum.X(), maximum.Y(), maximum.Z()
        volume_props = GProp_GProps()
        call_static(BRepGProp, ("VolumeProperties_s", "VolumeProperties"), shape, volume_props)
        surface_props = GProp_GProps()
        call_static(BRepGProp, ("SurfaceProperties_s", "SurfaceProperties"), shape, surface_props)
        return {
            "geometry_status": "measured",
            "format": ext.lstrip(".").upper(),
            "units": "source_file_units_not_normalized",
            "bounds": {
                "xmin": xmin, "ymin": ymin, "zmin": zmin,
                "xmax": xmax, "ymax": ymax, "zmax": zmax,
                "size_x": xmax - xmin, "size_y": ymax - ymin, "size_z": zmax - zmin,
            },
            "volume": volume_props.Mass(),
            "surface_area": surface_props.Mass(),
            "solids": count_subshapes(shape, TopAbs_SOLID, TopExp_Explorer),
            "faces": count_subshapes(shape, TopAbs_FACE, TopExp_Explorer),
            "edges": count_subshapes(shape, TopAbs_EDGE, TopExp_Explorer),
            "transferred_roots": transferred,
        }
    except Exception as exc:
        return {"geometry_status": "failed", "error": f"{type(exc).__name__}: {exc}"[:500]}


def main() -> int:
    if not ROOT.exists():
        print(f"CAD extraction directory missing: {ROOT}", file=sys.stderr)
        return 2
    try:
        import OCP  # noqa: F401
        occt_available = True
        occt_version = getattr(OCP, "__version__", "installed")
    except Exception as exc:
        occt_available = False
        occt_version = None
        occt_error = f"{type(exc).__name__}: {exc}"

    items = []
    for path in sorted(p for p in ROOT.rglob("*") if p.is_file() and p.suffix.lower() in CAD_EXTENSIONS):
        ext = path.suffix.lower()
        item = {
            "path": str(path),
            "filename": path.name,
            "extension": ext,
            "bytes": path.stat().st_size,
            "sha256": digest(path),
            "geometry_status": "not_applicable",
        }
        if ext in {".step", ".stp", ".iges", ".igs"}:
            item.update(inspect_neutral(path, ext) if occt_available else {
                "geometry_status": "engine_unavailable",
                "error": occt_error,
            })
        elif ext == ".sldprt":
            item.update({
                "geometry_status": "native_format_not_decoded",
                "next_required_action": "Export this part from SolidWorks to STEP AP242 or Parasolid; do not infer geometry from filename or file size.",
            })
        elif ext == ".sldasm":
            item.update({
                "geometry_status": "native_assembly_not_decoded",
                "next_required_action": "Export assembly and referenced components to STEP AP242 with component structure preserved.",
            })
        elif ext == ".slddrw":
            item.update({"geometry_status": "drawing_not_decoded"})
        elif ext == ".stl":
            item.update({"geometry_status": "mesh_requires_mesh_analysis"})
        elif ext == ".dxf":
            item.update({"geometry_status": "2d_drawing_requires_dxf_parser"})
        items.append(item)

    summary = {
        "schema_version": 1,
        "engine": {"name": "Open CASCADE Technology (OCCT)", "available": occt_available, "version": occt_version},
        "files_scanned": len(items),
        "counts_by_extension": {},
        "counts_by_geometry_status": {},
        "items": items,
    }
    if not occt_available:
        summary["engine"]["error"] = occt_error
    for item in items:
        ext, status = item["extension"], item["geometry_status"]
        summary["counts_by_extension"][ext] = summary["counts_by_extension"].get(ext, 0) + 1
        summary["counts_by_geometry_status"][status] = summary["counts_by_geometry_status"].get(status, 0) + 1
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: summary[k] for k in ("engine", "files_scanned", "counts_by_extension", "counts_by_geometry_status")}, ensure_ascii=False))
    # Do not let a green workflow conceal failed STEP/IGES geometry inspection.
    geometry_failures = summary["counts_by_geometry_status"].get("failed", 0)
    if not occt_available or geometry_failures:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
