"""The check that a PBIP project's saved data has the same measures and roles as its text files, the DAX of those files, times without a loss, and what a file may unpack to.
Run: .venv/Scripts/python tests/saved_data_test.py"""
import io
import sqlite3
import struct
import sys
import tempfile
import tracemalloc
import zipfile
import zlib
from pathlib import Path
from types import SimpleNamespace as Obj

import pandas as pd

sys.path.insert(0, str(Path(__file__).parents[1] / "extractor"))
from extract import Refused, check_saved_data, extract, unpack_report, whole_times

ROLE = "role '{}'\n\tmodelPermission: read\n\n\ttablePermission {} = {}\n\n\tannotation PBI_Id = 1a2b\n"
OWN = "[Email] = USERPRINCIPALNAME()"


def checked(measures, filters, files):
    db = sqlite3.connect(":memory:")
    db.executescript("create table Measure(Name); create table Role(ID, Name); create table [Table](ID, Name);"
                     "create table TablePermission(RoleID, TableID, FilterExpression)")
    db.executemany("insert into Measure values (?)", [(m,) for m in measures])
    for i, (role, table, text) in enumerate(filters):
        db.execute("insert into Role values (?, ?)", (i, role))
        db.execute("insert into [Table] values (?, ?)", (i, table))
        db.execute("insert into TablePermission values (?, ?, ?)", (i, i, text))

    def query(sql):  # like pbixray: no rows means no columns
        found = db.execute(sql)
        rows = found.fetchall()
        return pd.DataFrame(rows, columns=[c[0] for c in found.description]) if rows else pd.DataFrame()

    with tempfile.TemporaryDirectory() as folder:
        for name, text in files.items():
            f = Path(folder, "definition", name)
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(text, encoding="utf-8")
        return check_saved_data(Obj(_metadata=Obj(_meta=Obj(_db=Obj(query=query)))), Path(folder))


def refused(*given):
    try:
        checked(*given)
    except Refused:
        return True
    return False


# Every minute of a day, as the saved data holds it: a fraction of a day. The far date comes in seconds.
days = pd.DataFrame({"at": pd.to_datetime(pd.Series([46334 + m / 1440 for m in range(1440)] + [None]), unit="D", origin="1899-12-30")})
assert (days["at"].dropna().dt.second != 0).any(), "the reader gives exact times now, and whole_times can go"
days["far"] = pd.Series([pd.Timestamp("8525-01-01")] * 1441).astype("datetime64[s]")
days = whole_times(days)
assert days["at"][:1440].tolist() == [pd.Timestamp("2026-11-08") + pd.Timedelta(minutes=m) for m in range(1440)] and pd.isna(days["at"][1440]), "whole minutes"
assert (days["far"] == pd.Timestamp("8525-01-01")).all(), "a date outside of the range of nanoseconds"

sales = {"tables/Sales.tmdl": "table Sales\n\n\tmeasure 'Total sales' = 1\n"}
long = {"tables/Sales.tmdl": "table Sales\n\n\tmeasure 'Total sales' =\n\t\t\tVAR a = 1\n\n\t\t\tRETURN a + 1\n\t\tformatString: 0\n\n\tmeasure Fenced = ```\n\t\t\t2\n\t\t\t```\n\n\tcolumn Id\n"}
one = [("Own rows", "Sales person", OWN)]
file = lambda role="Own rows", table="'Sales person'", text=OWN: {"roles/a.tmdl": ROLE.format(role, table, text)}

assert not refused([], [], {}), "no measures and no roles"
assert not refused(["Total sales"], [], sales), "measures without roles"
assert checked(["Total sales", "Fenced"], [], long) == {"Total sales": "VAR a = 1\n\nRETURN a + 1", "Fenced": "2"}, "the DAX of the text files, which may be newer"
assert not refused([], one, file()), "same role"
assert not refused([], one, file(text="\n\t\t\t[Email]\n\t\t\t\t= USERPRINCIPALNAME()")), "same filter over several lines"
assert refused(["Old"], [], sales), "other measures"
assert refused([], [], file()), "a role that the saved data lacks"
assert refused([], [], {"roles/a.tmdl": file()["roles/a.tmdl"].replace("role", "Role", 1).replace("tablePermission", "TablePermission")}), "the same, written in another case"
assert refused([], [], {"model.tmdl": "model Model\n\n" + file()["roles/a.tmdl"]}), "the same, in another file"
assert refused([], one, {}), "a role that the files lack"
assert refused([], one, file(role="Other")), "renamed role"
assert refused([], one, file(table="Sales")), "filter on another table"
assert refused([], one, file(text='[Email] = "x"')), "changed filter"

# A .pbix is a zip: the data as it is, the rest packed.
STORED, PACKED, BZIP2 = zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED, zipfile.ZIP_BZIP2
PAGE = "Report/definition/report.json"


def packed(*parts):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as z:
        for name, data, how in parts:
            z.writestr(name, data, how)
    return buffer.getvalue()


def unpacked(data, work=unpack_report, name="Report.pbix"):
    """What is in the folder after a step, or why it was refused."""
    with tempfile.TemporaryDirectory() as folder:
        source, out = Path(folder, name), Path(folder, "out")
        source.parent.mkdir(parents=True, exist_ok=True)
        source.write_bytes(data)
        try:
            work(source, out)
        except Refused as e:
            return str(e)
        return {f.relative_to(out).as_posix(): f.read_bytes() for f in out.rglob("*") if f.is_file()}


model, big = ("DataModel", b"rows", STORED), bytes(60 * 2**20)
assert unpacked(packed((PAGE, b"{}", PACKED), model)) == {"report/definition/report.json": b"{}", "DataModel": b"rows"}, "as Desktop packs it"
assert "packed in a way" in unpacked(packed((PAGE, b"{}", BZIP2), model)), "another way of packing, which Python cannot unpack in pieces"
assert "packed in a way" in unpacked(packed((PAGE, b"{}", PACKED), ("DataModel", b"rows", PACKED))), "the data is never packed twice"
assert "unsafe path" in unpacked(packed((PAGE, b"{}", PACKED), ("Report/definition/" + "a/" * 20 + "b", b"", PACKED), model)), "folders in folders without end"
# A part of 60 MB that says it has 100 bytes: only these may be unpacked.
forged = bytearray(packed((PAGE, big, PACKED), model))
for at, size in ((0, 22), (forged.index(b"PK\x01\x02"), 24)):  # where the size stands, in the part itself and in the list of parts
    struct.pack_into("<I", forged, at + size, 100)
    struct.pack_into("<I", forged, at + size - 8, zlib.crc32(big[:100]))
tracemalloc.start()
assert len(unpacked(bytes(forged))["report/definition/report.json"]) == 100
assert tracemalloc.get_traced_memory()[1] < 5 * 2**20, "unpacked in pieces"
tracemalloc.stop()
# The reader of the data would open a zip by itself, without any limit.
inner = packed(("DataModel", b"rows", STORED), ("DataMashup", b"", PACKED))
assert "no data that can be read" in unpacked(packed((PAGE, b"{}", PACKED), ("DataModel", inner, STORED)), extract)
print("ok")
