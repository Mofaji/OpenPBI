"""PBIX or PBIP -> report folder: report/ (PBIR), model.json (TMSL), data.duckdb, sources.json, extract-log.json.

Usage: python extract.py <file.pbix | file.pbip | folder with one *.Report> <output-folder>
       python extract.py --rows <cache.abf> <empty folder>   only the model and its rows, for a project from GitHub
The output folder appears only when every step passed.
"""
import json
import re
import shutil
import sys
import tempfile
import time
import zipfile
from pathlib import Path, PurePosixPath

import duckdb
from pbixray import PBIXRay

MAX_FILE, MAX_UNPACKED, MAX_ENTRIES, MAX_DEPTH, MAX_MODEL = 100 * 2**20, 2**30, 20_000, 20, 20 * 10**6

# Codes of the Tabular Object Model enums (Microsoft.AnalysisServices.Tabular documentation).
# A code that is not listed stops the import: a guess could give wrong numbers or expose rows.
DATA_TYPE = {2: "string", 6: "int64", 8: "double", 9: "dateTime", 10: "decimal", 11: "boolean"}
SQL_TYPE = {"string": "VARCHAR", "int64": "BIGINT", "double": "DOUBLE", "dateTime": "TIMESTAMP",
            "decimal": "DECIMAL(19,4)", "boolean": "BOOLEAN"}
CARDINALITY = {1: "one", 2: "many"}
CROSS_FILTER = {1: "oneDirection", 2: "bothDirections"}
SECURITY_FILTER = {1: "oneDirection", 2: "bothDirections", 3: "none"}
IMPORT_MODES = {0, 2}  # Import, Default
ROW_NUMBER, CALC_COLUMN, CALC_TABLE_PARTITION = 3, 2, 2  # row number, calculated column, calculated table
ROLE_READS = {2: "read", 3: "readRefresh"}
OBJECT_TABLE, OBJECT_COLUMN, OBJECT_MEASURE = 3, 4, 8


class Refused(Exception):
    """A file we do not accept; the message is for the user."""


def code(mapping, value, what):
    if value not in mapping:
        raise Refused(f"Unsupported {what} (code {value}).")
    return mapping[value]


def ident(name):
    return '"' + str(name).replace('"', '""') + '"'


def unpack_report(pbix, out):
    """The pages, pictures and custom visuals go to out/report. Returns the data, as a file of its own."""
    if pbix.stat().st_size > MAX_FILE:
        raise Refused(f"The file is larger than {MAX_FILE // 2**20} MB.")
    try:
        z = zipfile.ZipFile(pbix)
    except zipfile.BadZipFile:
        raise Refused("This is not a readable PBIX. Remove any sensitivity label or encryption, then upload again.")
    with z:
        infos = z.infolist()
        names = {i.filename for i in infos}
        if len(infos) > MAX_ENTRIES or sum(i.file_size for i in infos) > MAX_UNPACKED:
            raise Refused("The file unpacks to too much data.")
        if not any(n.startswith("Report/definition/") for n in names):
            raise Refused("This file uses the old report layout. Open it in Power BI Desktop, save it in the new "
                          "PBIR format, and upload it again.")
        if "DataModel" not in names:
            raise Refused("This file has no imported data. Refresh it in Desktop, save, and upload it again.")
        # A part can give a wrong size for itself, so each is unpacked in pieces and up to that size. Python does that only for these two ways of packing, and Desktop uses no other.
        if any(i.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) for i in infos) or z.getinfo("DataModel").compress_type != zipfile.ZIP_STORED:
            raise Refused("This file is packed in a way that Power BI Desktop does not use. Save it in Desktop, and upload it again.")

        def unpack(part, target):
            target.parent.mkdir(parents=True, exist_ok=True)
            with z.open(part) as source, open(target, "wb") as to:
                shutil.copyfileobj(source, to, 2**16)

        for i in infos:
            if i.is_dir() or not i.filename.startswith(("Report/definition/", "Report/StaticResources/", "Report/CustomVisuals/")):
                continue
            parts = PurePosixPath(i.filename).parts
            if len(parts) > MAX_DEPTH or any(p in ("..", ".") or "\\" in p or ":" in p for p in parts):
                raise Refused("The file contains an unsafe path.")
            unpack(i, out.joinpath("report", *parts[1:]))
        unpack("DataModel", out / "DataModel")
    return out / "DataModel"


def open_data(file):
    """The reader opens a zip by itself, without any limit for what is in it. Saved data is never one."""
    if zipfile.is_zipfile(file):
        raise Refused("This file has no data that can be read. Refresh it in Desktop, save, and upload it again.")
    return PBIXRay(str(file))


def find_project(source):
    """.pbip file or folder -> (report folder, model folder)"""
    root = source.parent if source.is_file() else source
    if source.is_file():
        artifacts = json.loads(source.read_text(encoding="utf-8-sig")).get("artifacts", [])
        reports = [root / a["report"]["path"] for a in artifacts if "report" in a]
    else:
        reports = sorted(root.glob("*.Report"))
    if len(reports) != 1:
        raise Refused("Choose a project with exactly one report.")
    link = reports[0] / "definition.pbir"
    if not link.is_file():
        raise Refused("The report folder has no definition.pbir file.")
    by_path = json.loads(link.read_text(encoding="utf-8-sig")).get("datasetReference", {}).get("byPath")
    if not by_path:
        raise Refused("This report uses a model in the Power BI service. Only a model in the same project is supported.")
    model = (reports[0] / by_path["path"]).resolve()
    if root.resolve() not in model.parents or not model.is_dir():
        raise Refused("The model of this report is not in the project folder.")
    return reports[0], model


def copy_project(report, model, out):
    abf = model / ".pbi" / "cache.abf"
    if not abf.is_file():
        raise Refused("The project has no saved data (.pbi/cache.abf). Open it in Desktop, refresh, save, and upload it again.")
    if not (report / "definition" / "pages").is_dir():
        raise Refused("This project uses the old report layout. Save it in the new PBIR format, and upload it again.")
    files = [f for part in ("definition", "StaticResources", "CustomVisuals") for f in (report / part).rglob("*") if f.is_file()]
    if abf.stat().st_size > MAX_FILE or len(files) > MAX_ENTRIES or sum(f.stat().st_size for f in files) > MAX_UNPACKED:
        raise Refused("The project is too large.")
    for f in files:
        target = out / "report" / f.relative_to(report)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f, target)
    return abf


# The settings of a relationship: the codes in the saved data, and what a text file means when it leaves the setting out.
LINK = {"isActive": ({0: "false", 1: "true"}, "true"), "crossFilteringBehavior": (CROSS_FILTER, "oneDirection"), "securityFilteringBehavior": (SECURITY_FILTER, "oneDirection"),
        "fromCardinality": (CARDINALITY, "many"), "toCardinality": (CARDINALITY, "one"), "joinOnDateBehavior": ({1: "dateAndTime", 2: "datePartOnly"}, "dateAndTime")}
OLD_DATA = "The saved data is older than the model. Open the project in Desktop, refresh it, save it, and upload it again."


def check_saved_data(model, folder):
    """The saved data also holds the measures, the roles and the relationships. Returns the DAX of the measures and of the functions in the text files,
    { name: DAX }: someone may have changed it since, for example with an editor or an agent, and Desktop shows that as well."""
    if (folder / "model.bim").exists():
        raise Refused("The model of this project is a model.bim file. Save the project in Desktop with the TMDL format, and upload it again.")
    unfenced = lambda text: text.strip().removeprefix("```").removesuffix("```").strip()
    measures = {}  # name -> its DAX. The lines of it stand deeper than those of its properties.
    for f in (folder / "definition" / "tables").glob("*.tmdl"):
        for quoted, plain, rest in re.findall(r"^\tmeasure (?:'((?:[^']|'')+)'|([^\s=]+))\s*=(.*(?:\n(?:\t\t\t.*|[ \t]*$))*)", f.read_text(encoding="utf-8-sig"), re.M):
            measures[quoted.replace("''", "'") or plain] = unfenced(re.sub(r"^\t\t\t", "", rest, flags=re.M))
    # Without rows the answer has no columns either, so take them by position.
    rows = lambda sql: list(model._metadata._meta._db.query(sql).itertuples(index=False, name=None))
    if measures.keys() != {name for name, in rows("select Name from Measure")}:
        raise Refused(OLD_DATA)
    # The roles come from the saved data as well, and with them the relationships that they filter through and the functions that they call.
    # Where the text files say something else, people could see too much. Only white space and comments do not count, outside of a text or a name.
    squeeze = lambda text: re.sub(r"""("(?:[^"]|"")*"?|'(?:[^']|'')*'?|\[(?:[^\]]|\]\])*\]?)|//.*|--.*|/\*[\s\S]*?(?:\*/|\Z)|\s""", lambda m: re.sub(r"\s*\n\s*", "\n", m[1] or ""), unfenced(text))
    name, plain = r"('(?:[^']|'')+'|[^\s=]+)", lambda name: name[1:-1].replace("''", "'") if name.startswith("'") else name
    roles, filters, links, functions = {}, set(), [], {}
    # They may stand in any file, and Power BI reads their words in any case.
    for f in (folder / "definition").rglob("*.tmdl"):
        for part in re.split(r"^(?=\S|\t[^\t\s])", f.read_text(encoding="utf-8-sig"), flags=re.M):
            if not part.startswith("\t"):
                m = re.match(rf"(role|relationship|function)[ \t]+{name}(?:[ \t]*=([\s\S]*))?", part, re.I)
                kind, settings = m and m[1].lower(), {}
                if kind == "role":
                    roles[role := plain(m[2])] = settings
                elif kind == "relationship":
                    links.append(settings)
                elif kind == "function":
                    functions[plain(m[2])] = unfenced(re.sub(r"^\t\t", "", m[3] or "", flags=re.M))
            elif m := re.match(r"\t(\w+)[ \t]*:(.*)", part):
                settings[m[1].lower()] = m[2].strip()
            elif kind == "role" and re.match(r"\ttablePermission[ \t]", part, re.I):
                part, *more = re.split(r"^\t\t(?=[^\t\s])", part, flags=re.M)
                if not all(re.match("annotation|extendedProperty", m, re.I) for m in more):
                    raise Refused("Object-level security is not supported yet.")
                if m := re.match(rf"\ttablePermission[ \t]+{name}[ \t]*=([\s\S]*)", part, re.I):
                    filters.add((role, plain(m[1]), squeeze(m[2])))
    end = lambda link, side: [plain(x).lower() for x in re.findall(r"'(?:[^']|'')+'|[^'.]+", link.get(side, ""))]
    same = [
        ({role: settings.get("modelpermission", "none").lower() for role, settings in roles.items()}, {role: ROLE_READS.get(may, "none").lower() for role, may in rows("select Name, ModelPermission from Role")}),
        (filters, {(r, t, squeeze(f)) for r, t, f in rows("select r.Name, t.Name, p.FilterExpression from TablePermission p join Role r on r.ID = p.RoleID join [Table] t on t.ID = p.TableID where p.FilterExpression <> ''")}),
        ({(*end(l, "fromcolumn"), *end(l, "tocolumn"), *(l.get(k.lower(), usual).lower() for k, (_, usual) in LINK.items())) for l in links},
         {(*(n.lower() for n in ends), *(codes.get(v, str(v)).lower() for v, (codes, _) in zip(values, LINK.values()))) for *ends, values in ((*r[:4], r[4:]) for r in rows(
             f"select f.Name, coalesce(nullif(a.ExplicitName, ''), a.InferredName), t.Name, coalesce(nullif(b.ExplicitName, ''), b.InferredName), {', '.join('r.' + k for k in LINK)} from Relationship r "
             "join [Table] f on f.ID = r.FromTableID and (f.SystemFlags & 1) = 0 join [Table] t on t.ID = r.ToTableID and (t.SystemFlags & 1) = 0 join [Column] a on a.ID = r.FromColumnID join [Column] b on b.ID = r.ToColumnID"))})]
    if roles:  # files from before user-defined functions have no such table
        same.append(({(n, squeeze(e)) for n, e in functions.items()}, {(n, squeeze(e)) for n, e in rows("select Name, Expression from [Function]")} if rows("select name from sqlite_master where name = 'Function'") else set()))
    if any(written != saved for written, saved in same):
        raise Refused(OLD_DATA)
    return measures, functions


def whole_times(df):
    """The saved data holds days with a fraction, and 05:20 comes out a few parts of a microsecond too early.
    Nothing may round that down to 05:19, so take the nearest millisecond, as Power BI does."""
    for name in df.select_dtypes("datetime"):
        df[name] = df[name].dt.round("ms")
    return df


def build(model, out, log, dax={}, functions=None):
    # pbixray's public tables leave out format strings and sort-by columns, so read its metadata
    # database directly. Private API: pbixray is pinned, and the tests fail if it moves.
    meta = model._metadata._meta._db.query

    def rows(sql):
        df = meta(sql)
        return df.astype(object).where(df.notna(), None).to_dict("records")

    tables = rows("select * from [Table] where (SystemFlags & 1) = 0")
    if not tables:
        raise Refused("No model tables could be read from this file.")
    if rows("select ID from [CalculationGroup]"):
        raise Refused("Calculation groups are not supported yet.")
    by_id = {t["ID"]: t for t in tables}
    columns = {c["ID"]: c for c in rows("select * from [Column]")}
    col_name = lambda c: c["ExplicitName"] or c["InferredName"]
    formats = {f["ObjectID"]: f["Expression"] for f in rows("select * from FormatStringDefinition")
               if f["ObjectType"] == OBJECT_MEASURE}
    extended = {}
    for p in rows("select * from ExtendedProperty"):
        if p["ObjectType"] == OBJECT_COLUMN:
            extended.setdefault(p["ObjectID"], []).append(
                {"name": p["Name"], "type": "json" if p["Type"] == 1 else "string", "value": p["Value"]})
    partitions = {}
    for p in rows("select * from [Partition]"):
        partitions.setdefault(p["TableID"], []).append(p)

    db = duckdb.connect(str(out / "data.duckdb"))
    tmsl = []
    # Where the data came from, for the data refresh. It holds server names and paths, so it stays apart from the model.
    sources = {"parameters": {e["Name"]: e["Expression"] for e in rows("select Name, Expression from Expression")}, "tables": {}}
    for number, t in enumerate(tables):
        print(f"@{number + 1} {len(tables)}", flush=True)  # the website shows this as progress
        parts = partitions.get(t["ID"], [])
        if any(p["Mode"] not in IMPORT_MODES for p in parts):
            raise Refused(f"Only Import mode is supported. Table: {t['Name']}.")
        cols = [c for c in columns.values() if c["TableID"] == t["ID"] and c["Type"] != ROW_NUMBER]
        df = whole_times(model.get_table(t["Name"]))
        missing = [col_name(c) for c in cols if col_name(c) not in df.columns]
        if missing:
            raise Refused(f"No stored values for {t['Name']}: {', '.join(missing)}.")
        out_cols, select = [], []
        for c in cols:
            explicit = c["ExplicitDataType"]
            kind = code(DATA_TYPE, c["InferredDataType"] if explicit in (1, 19) else explicit,
                        f"data type in {t['Name']}[{col_name(c)}]")
            select.append(f"CAST({ident(col_name(c))} AS {SQL_TYPE[kind]}) AS {ident(col_name(c))}")
            # Calculated columns become plain columns: Desktop stored their values at refresh.
            col = {"name": col_name(c), "dataType": kind, "sourceColumn": col_name(c),
                   "isHidden": bool(c["IsHidden"]), "isKey": bool(c["IsKey"]), "isNullable": bool(c["IsNullable"])}
            if c["FormatString"]:
                col["formatString"] = c["FormatString"]
            if c["SortByColumnID"]:
                col["sortByColumn"] = col_name(columns[c["SortByColumnID"]])
            if c["DataCategory"]:
                col["dataCategory"] = c["DataCategory"]
            if c["ID"] in extended:
                col["extendedProperties"] = extended[c["ID"]]
            out_cols.append(col)
        # A table that only holds measures has no columns, and then nothing to store.
        if select:
            db.register("src", df)
            db.execute(f"CREATE TABLE {ident(t['Name'])} AS SELECT {', '.join(select)} FROM src")
            db.unregister("src")
        stored = db.execute(f"SELECT count(*) FROM {ident(t['Name'])}").fetchall()[0][0] if select else len(df)
        if stored != len(df):
            raise RuntimeError(f"{t['Name']}: wrote {stored} of {len(df)} rows")
        log["rows"][t["Name"]] = stored
        entry = {"name": t["Name"], "isHidden": bool(t["IsHidden"]), "columns": out_cols}
        if t["DataCategory"]:
            entry["dataCategory"] = t["DataCategory"]
        # A field parameter keeps its expression: the engine lists its fields from it.
        if any("extendedProperties" in c for c in out_cols) and parts and parts[0]["Type"] == CALC_TABLE_PARTITION:
            entry["partitions"] = [{"name": parts[0]["Name"], "source": {
                "type": "calculated", "expression": parts[0]["QueryDefinition"]}}]
            # A column someone added to it is not in that expression, so it keeps its own.
            for c, col in zip(cols, out_cols):
                if c["Type"] == CALC_COLUMN:
                    del col["sourceColumn"]
                    col.update(type="calculated", expression=c["Expression"])
        sources["tables"][t["Name"]] = {
            "calculated": bool(parts) and parts[0]["Type"] == CALC_TABLE_PARTITION,
            "expression": "\n".join(p["QueryDefinition"] or "" for p in parts[:1]), "partitions": len(parts),
            "columns": [{"name": col_name(c), "source": c["SourceColumn"] or col_name(c),
                         **({"expression": c["Expression"]} if c["Type"] == CALC_COLUMN else {})} for c in cols]}
        entry["measures"] = []
        for m in rows(f"select * from Measure where TableID = {int(t['ID'])}"):
            item = {"name": m["Name"], "expression": dax.get(m["Name"], m["Expression"]), "isHidden": bool(m["IsHidden"])}
            if m["FormatString"]:
                item["formatString"] = m["FormatString"]
            if m.get("DataCategory"):
                item["dataCategory"] = m["DataCategory"]
            if m["ID"] in formats:
                item["formatStringDefinition"] = {"expression": formats[m["ID"]]}
            entry["measures"].append(item)
        levels = rows(f"select l.*, h.Name HName, h.IsHidden HHidden from Level l join Hierarchy h on h.ID = l.HierarchyID "
                      f"where h.TableID = {int(t['ID'])} order by h.ID, l.Ordinal")
        hierarchies = {}
        for l in levels:
            hierarchies.setdefault(l["HName"], {"name": l["HName"], "isHidden": bool(l["HHidden"]), "levels": []})[
                "levels"].append({"name": l["Name"], "ordinal": l["Ordinal"], "column": col_name(columns[l["ColumnID"]])})
        if hierarchies:
            entry["hierarchies"] = list(hierarchies.values())
        tmsl.append(entry)

    relationships, sources["dateJoins"] = [], []
    for r in rows("select * from Relationship"):
        if r["FromTableID"] not in by_id or r["ToTableID"] not in by_id:
            continue
        ends = [by_id[r["FromTableID"]]["Name"], col_name(columns[r["FromColumnID"]]),
                by_id[r["ToTableID"]]["Name"], col_name(columns[r["ToColumnID"]])]
        if r["JoinOnDateBehavior"] == 2:  # joins on the date part only, which the engine does not do
            sources["dateJoins"].append(ends[:2])
            n = db.execute(f"SELECT count(*) FROM {ident(ends[0])} WHERE {ident(ends[1])} <> "
                           f"date_trunc('day', {ident(ends[1])})").fetchall()[0][0]
            if n:
                raise Refused(f"{ends[0]}[{ends[1]}] has times and joins on the date only; not supported yet.")
        if all(columns[r[k]]["ExplicitDataType"] == 2 or columns[r[k]]["InferredDataType"] == 2 for k in ("FromColumnID", "ToColumnID")):
            # Power BI joins "ab" to "AB". The engine does not, so the many side takes the spelling of the other.
            a, b, t = ident(ends[1]), ident(ends[3]), ident(ends[0])
            db.execute(f"UPDATE {t} SET {a} = o.{b} FROM (SELECT DISTINCT {b} FROM {ident(ends[2])}) o "
                       f"WHERE lower({t}.{a}) = lower(o.{b}) AND {t}.{a} <> o.{b}")
        relationships.append({
            "name": r["Name"], "fromTable": ends[0], "fromColumn": ends[1], "toTable": ends[2], "toColumn": ends[3],
            "isActive": bool(r["IsActive"]),
            "fromCardinality": code(CARDINALITY, r["FromCardinality"], "relationship cardinality"),
            "toCardinality": code(CARDINALITY, r["ToCardinality"], "relationship cardinality"),
            "crossFilteringBehavior": code(CROSS_FILTER, r["CrossFilteringBehavior"], "cross-filter direction"),
            "securityFilteringBehavior": code(SECURITY_FILTER, r["SecurityFilteringBehavior"], "security filter direction")})
    db.close()

    if rows("select ID from TablePermission where MetadataPermission <> 0") or rows("select ID from ColumnPermission"):
        raise Refused("Object-level security is not supported yet.")
    roles = []
    for r in rows("select * from Role"):
        if r["ModelPermission"] not in ROLE_READS:
            raise Refused(f"The role {r['Name']} may not read the model, which is not supported.")
        roles.append({"name": r["Name"], "modelPermission": "read", "tablePermissions": [
            {"name": by_id[p["TableID"]]["Name"], "filterExpression": p["FilterExpression"]}
            for p in rows(f"select * from TablePermission where RoleID = {int(r['ID'])}") if p["FilterExpression"]]})

    # When Desktop last loaded rows (Type 4: from Power Query). 100 nanoseconds since 1601, in UTC.
    loaded = max((int(p["RefreshedTime"] or 0) for ps in partitions.values() for p in ps if p["Type"] == 4), default=0)
    if loaded:
        sources["refreshed"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(loaded / 1e7 - 11_644_473_600))

    culture = rows("select Culture from Model")[0]["Culture"]
    bim = {"model": {"culture": culture, "tables": tmsl, "relationships": relationships, "roles": roles}}
    if functions is None:  # files from before user-defined functions have no such table
        functions = {f["Name"]: f["Expression"] for f in (rows("select Name, Expression from [Function]") if rows("select name from sqlite_master where name = 'Function'") else [])}
    if functions:
        bim["model"]["functions"] = [{"name": name, "expression": expression} for name, expression in functions.items()]
    for name, value in (("model.json", bim), ("sources.json", sources)):
        text = json.dumps(value, ensure_ascii=False, indent=1)
        if len(text) > MAX_MODEL:  # the website reads these files itself
            raise Refused(f"The model is larger than {MAX_MODEL // 10**6} MB, without its rows.")
        (out / name).write_text(text, encoding="utf-8")
    log.update(measures=sum(len(t["measures"]) for t in tmsl), relationships=len(relationships),
               roles=[r["name"] for r in roles])


def extract(pbix, target):
    started = time.time()
    if target.exists():
        raise Refused(f"{target} already exists.")
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix=".import-", dir=target.parent))
    try:
        log = {"source": pbix.name, "rows": {}}
        project = None
        if pbix.is_dir() or pbix.suffix.lower() == ".pbip":
            report, project = find_project(pbix)
            data = copy_project(report, project, tmp)
        else:
            data = unpack_report(pbix, tmp)
        with open_data(data) as model:
            build(model, tmp, log, *(check_saved_data(model, project) if project else ()))
        (tmp / "DataModel").unlink(missing_ok=True)
        log["seconds"] = round(time.time() - started, 2)
        (tmp / "extract-log.json").write_text(json.dumps(log, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.rename(target)
        return log
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    try:
        if sys.argv[1] == "--rows":
            with open_data(sys.argv[2]) as saved:
                build(saved, Path(sys.argv[3]), {"rows": {}})
            sys.exit()
        print(json.dumps(extract(Path(sys.argv[1]), Path(sys.argv[2])), ensure_ascii=False, indent=1))
    except Refused as e:
        print(f"Refused: {e}", file=sys.stderr)
        sys.exit(2)
