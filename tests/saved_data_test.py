"""The check that a PBIP project's saved data has the same measures and roles as its text files, the DAX of those files, and times without a loss.
Run: .venv/Scripts/python tests/saved_data_test.py"""
import sqlite3
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace as Obj

import pandas as pd

sys.path.insert(0, str(Path(__file__).parents[1] / "extractor"))
from extract import Refused, check_saved_data, whole_times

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
print("ok")
