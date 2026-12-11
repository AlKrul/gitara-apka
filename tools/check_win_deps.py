#!/usr/bin/env python3
"""Verify that a Windows PE executable does not depend on external C/C++ runtime DLLs."""

from __future__ import annotations

import pathlib
import struct
import sys

FORBIDDEN_PREFIXES = (
    "vcruntime",
    "msvcp",
    "msvcr",
    "concrt",
    "ucrtbase",
    "api-ms-win-crt",
    "vccorlib",
    "libstdc++",
    "libgcc",
    "libwinpthread",
)


def parse_pe_imports(data: bytes) -> list[str]:
    if len(data) < 0x40 or data[:2] != b"MZ":
        raise ValueError("Not a valid MZ/PE file")
    pe_off = struct.unpack_from("<I", data, 0x3C)[0]
    if data[pe_off : pe_off + 4] != b"PE\0\0":
        raise ValueError("Missing PE signature")

    num_sections = struct.unpack_from("<H", data, pe_off + 6)[0]
    opt_size = struct.unpack_from("<H", data, pe_off + 20)[0]
    opt_off = pe_off + 24
    magic = struct.unpack_from("<H", data, opt_off)[0]
    if magic == 0x20B:  # PE32+ (64-bit)
        data_dir_off = opt_off + 112
    elif magic == 0x10B:  # PE32 (32-bit)
        data_dir_off = opt_off + 96
    else:
        raise ValueError(f"Unknown PE optional header magic: {magic:#x}")

    import_rva = struct.unpack_from("<I", data, data_dir_off + 8)[0]
    if import_rva == 0:
        return []

    sec_off = opt_off + opt_size
    sections: list[tuple[int, int, int]] = []
    for i in range(num_sections):
        o = sec_off + i * 40
        vsz, vrva, rsz, rptr = struct.unpack_from("<IIII", data, o + 8)
        sections.append((vrva, max(vsz, rsz), rptr))

    def rva_to_offset(rva: int) -> int:
        for vrva, span, rptr in sections:
            if vrva <= rva < vrva + span:
                return rptr + (rva - vrva)
        raise ValueError(f"Unmapped RVA: {rva:#x}")

    dlls: list[str] = []
    pos = rva_to_offset(import_rva)
    while pos + 20 <= len(data):
        _ilt, _ts, _fc, name_rva, _iat = struct.unpack_from("<IIIII", data, pos)
        if name_rva == 0:
            break
        name_off = rva_to_offset(name_rva)
        end_off = data.index(b"\0", name_off)
        dlls.append(data[name_off:end_off].decode("ascii", errors="replace"))
        pos += 20
    return dlls


def main() -> int:
    if len(sys.argv) != 2:
        print(f"Usage: {sys.argv[0]} <path-to-exe>", file=sys.stderr)
        return 2
    exe_path = pathlib.Path(sys.argv[1])
    dlls = parse_pe_imports(exe_path.read_bytes())
    print(f"[check_win_deps] {exe_path.name} imports: {', '.join(dlls)}")
    bad = [d for d in dlls if d.lower().startswith(FORBIDDEN_PREFIXES)]
    if bad:
        print(
            f"[check_win_deps] ERROR: non-system runtime DLLs found: {', '.join(bad)}",
            file=sys.stderr,
        )
        return 1
    print("[check_win_deps] OK: standalone EXE uses only built-in Windows system DLLs.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
