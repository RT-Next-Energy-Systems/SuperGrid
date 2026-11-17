"""Parse a .kicad_sym (stdin) with kiutils and print JSON (stdout) for SuperGrid (PRJ-12, ADR 0038)."""
import json
import sys

from kiutils.symbol import SymbolLib
from kiutils.utils.sexpr import parse_sexp


def main() -> None:
    lib = SymbolLib.from_sexpr(parse_sexp(sys.stdin.read()))
    header = f'(kicad_symbol_lib\n  (version {lib.version})\n  (generator "{lib.generator}")'
    symbols = [
        {
            "name": s.entryName,
            "parent": s.extends,
            "properties": {p.key: p.value for p in s.properties},
            "raw": s.to_sexpr(indent=2).strip(),
        }
        for s in lib.symbols
    ]
    json.dump({"header": header, "symbols": symbols}, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
