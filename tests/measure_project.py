"""Writes a Power BI project with an invented shop and the measures below, to compare OpenPBI with Power BI Desktop.

    python tests/measure_project.py <new folder>

Open "Measures.pbip" from that folder in Desktop, refresh and save. The tables called "Check ..." are calculated by
Desktop and hold the value of every measure by year, by product and so on. Then import the project and compare:

    npm run import -- "<new folder>/Measures.pbip"
    npm run check:measures -- measures
"""
import json
import re
import sys
import uuid
from pathlib import Path

import numpy as np
import pandas as pd

# One measure per block: name = formula, and what it says. A formula may have more lines.
MEASURES = '''
Revenue = SUMX(Sales, Sales[Units] * Sales[Price] * (1 - Sales[Discount]))
/// Money from sales. A line without a discount has a blank there.

List Amount = SUMX(Sales, Sales[Units] * Sales[Price])
/// Money before discount, as a fixed decimal number.

Cost = SUM(Sales[Cost])
/// What the sold goods cost.

Profit = [Revenue] - [Cost]
/// Revenue less cost.

Margin % = DIVIDE([Profit], [Revenue])
/// Profit as a share of revenue.

Units Sold = SUM(Sales[Units])
/// Number of pieces.

Order Lines = COUNTROWS(Sales)
/// Number of lines.

Orders = DISTINCTCOUNT(Sales[Order ID])
/// Number of orders.

Customers = DISTINCTCOUNT(Sales[Customer Key])
/// Number of customers that bought something.

Average Order Value = DIVIDE([Revenue], [Orders])
/// Revenue of one order.

Average Discount = AVERAGE(Sales[Discount])
/// Lines without a discount do not count.

Lines Without Discount = COUNTBLANK(Sales[Discount])
/// Number of lines with a blank discount.

Highest Price = MAX(Sales[Price])
/// The largest price of a line.

Lowest Price = MIN(Sales[Price])
/// The smallest price of a line.

Median Units = MEDIAN(Sales[Units])
/// The line in the middle.

Price 90th Percentile = PERCENTILE.INC(Sales[Price], 0.9)
/// Nine of ten lines have a lower price.

Price Deviation = STDEV.P(Sales[Price])
/// How far prices are apart.

Price Against List % = DIVIDE([List Amount], SUMX(Sales, Sales[Units] * RELATED(Product[List Price]))) - 1
/// Sold price compared with the list price of the product.

Store Area = SUMX(SUMMARIZE(Sales, Store[Store Key], Store[Area]), Store[Area])
/// Square metres of the stores that sold something, each store once.

Online Revenue = CALCULATE([Revenue], Sales[Channel] = "Online")
/// Revenue of the web shop.

Online Share % = DIVIDE([Online Revenue], [Revenue])
/// Share of the web shop.

Large Lines = CALCULATE([Order Lines], FILTER(Sales, Sales[Units] * Sales[Price] > 500))
/// Lines over 500.

Returned Lines = CALCULATE(COUNTROWS(Sales), Sales[Returned] = TRUE())
/// Lines that were sent back.

Return Rate % = DIVIDE([Returned Lines], [Order Lines], 0)
/// Share of the lines that were sent back, and 0 without sales.

Kept Revenue = CALCULATE([Revenue], NOT Sales[Returned])
/// Revenue without the lines that were sent back.

Europe And Asia = CALCULATE([Revenue], Store[Region] IN { "Europe", "Asia" })
/// Revenue of two regions, whatever is chosen.

Europe And Asia Chosen = CALCULATE([Revenue], KEEPFILTERS(Store[Region] IN { "Europe", "Asia" }))
/// Revenue of two regions, as far as they are chosen.

Revenue Without Office = CALCULATE([Revenue], Product[Category] <> "Office")
/// All other categories, also sales of products that are not in the list.

Red Or Cheap = CALCULATE([Revenue], Product[Color] = "Red" || Product[List Price] < 10)
/// Red products and those under 10.

Share Of All % = DIVIDE([Revenue], CALCULATE([Revenue], ALL(Sales)))
/// Share of everything that was sold.

Share Of Products % = DIVIDE([Revenue], CALCULATE([Revenue], REMOVEFILTERS(Product)))
/// Share of all products.

Share Of Category % = DIVIDE([Revenue], CALCULATE([Revenue], ALLEXCEPT(Product, Product[Category])))
/// Share within the category.

Share Of Selection % = DIVIDE([Revenue], CALCULATE([Revenue], ALLSELECTED()))
/// Share of the total that is on the page.

Share Of Parent % =
	SWITCH(
	    TRUE(),
	    ISINSCOPE(Product[Product]), DIVIDE([Revenue], CALCULATE([Revenue], ALLSELECTED(Product[Product]))),
	    ISINSCOPE(Product[Subcategory]), DIVIDE([Revenue], CALCULATE([Revenue], ALLSELECTED(Product[Subcategory]))),
	    ISINSCOPE(Product[Category]), DIVIDE([Revenue], CALCULATE([Revenue], ALLSELECTED(Product[Category]))),
	    1
	)
/// Share of the level above.

Revenue Target = CALCULATE(SUM(Target[Target Amount]), TREATAS(VALUES(Product[Category]), Target[Category]))
/// Planned revenue. The targets have no relationship to the products.

Target Reached % = DIVIDE([Revenue], [Revenue Target])
/// Revenue as a share of the target.

Shipped Revenue = CALCULATE([Revenue], USERELATIONSHIP(Sales[Ship Date], 'Date'[Date]))
/// Revenue by the day of shipping.

Products Sold = CALCULATE(COUNTROWS(Product), CROSSFILTER(Sales[Product Key], Product[Product Key], BOTH))
/// Products with at least one sale.

Lines Without Product = CALCULATE(COUNTROWS(Sales), ISBLANK(Product[Product Key]))
/// Lines whose product is not in the list.

Campaign Revenue = CALCULATE([Revenue], 'Campaign Product')
/// Revenue of all products that are in a campaign.

Revenue Year To Date = TOTALYTD([Revenue], 'Date'[Date])
/// From 1 January.

Revenue Quarter To Date = TOTALQTD([Revenue], 'Date'[Date])
/// From the start of the quarter.

Revenue Month To Date = CALCULATE([Revenue], DATESMTD('Date'[Date]))
/// From the start of the month.

Revenue Fiscal Year To Date = CALCULATE([Revenue], DATESYTD('Date'[Date], "6-30"))
/// From 1 July.

Revenue Last Year = CALCULATE([Revenue], SAMEPERIODLASTYEAR('Date'[Date]))
/// The same days one year earlier.

Revenue Change = [Revenue] - [Revenue Last Year]
/// Compared with one year earlier.

Revenue Change % = DIVIDE([Revenue Change], [Revenue Last Year])
/// Growth compared with one year earlier.

Revenue Year To Date Last Year = CALCULATE([Revenue Year To Date], DATEADD('Date'[Date], -1, YEAR))
/// From 1 January of the year before.

Revenue Previous Month = CALCULATE([Revenue], PREVIOUSMONTH('Date'[Date]))
/// The whole month before the first day.

Revenue Next Month = CALCULATE([Revenue], NEXTMONTH('Date'[Date]))
/// The whole month after the last day.

Revenue Month Before = CALCULATE([Revenue], DATEADD('Date'[Date], -1, MONTH))
/// The same days one month earlier.

Revenue Quarter Before = CALCULATE([Revenue], PARALLELPERIOD('Date'[Date], -1, QUARTER))
/// The whole quarter before.

Revenue 3 Months = CALCULATE([Revenue], DATESINPERIOD('Date'[Date], MAX('Date'[Date]), -3, MONTH))
/// The three months up to the last day.

Revenue 12 Months = CALCULATE([Revenue], DATESINPERIOD('Date'[Date], MAX('Date'[Date]), -1, YEAR))
/// The year up to the last day.

Average Day In 28 Days = AVERAGEX(DATESINPERIOD('Date'[Date], MAX('Date'[Date]), -28, DAY), [Revenue])
/// Average of the days with sales in four weeks.

Revenue To Date = CALCULATE([Revenue], FILTER(ALL('Date'), 'Date'[Date] <= MAX('Date'[Date])))
/// Everything up to the last day.

Units Between Dates = CALCULATE([Units Sold], DATESBETWEEN('Date'[Date], DATE(2025, 3, 15), DATE(2025, 9, 14)))
/// Pieces of one campaign time.

Stock Last Count = CALCULATE(SUM(Stock[Quantity]), LASTNONBLANK('Date'[Date], CALCULATE(SUM(Stock[Quantity]))))
/// Stock on the last day that was counted.

Stock At Month End = CLOSINGBALANCEMONTH(SUM(Stock[Quantity]), 'Date'[Date])
/// Stock on the last day of the month.

Stock At Start Of Year = OPENINGBALANCEYEAR(SUM(Stock[Quantity]), 'Date'[Date])
/// Stock on the last day of the year before.

First Sale = MIN(Sales[Order Date])
/// Day of the first order.

Last Sale At = MAX(Sales[Sold At])
/// Day and time of the last order.

Days With Sales = COUNTROWS(SUMMARIZE(Sales, 'Date'[Date]))
/// Days with at least one order.

Average Delivery Days = AVERAGEX(FILTER(Sales, NOT ISBLANK(Sales[Ship Date])), DATEDIFF(Sales[Order Date], Sales[Ship Date], DAY))
/// Days from order to shipping.

Weekend Revenue = CALCULATE([Revenue], WEEKDAY('Date'[Date], 2) > 5)
/// Saturdays and Sundays.

Working Days = NETWORKDAYS(MIN('Date'[Date]), MAX('Date'[Date]))
/// Monday to Friday.

Revenue Per Working Day = DIVIDE([Revenue], [Working Days])
/// Revenue of one working day.

Days Since Last Sale = IF(NOT ISBLANK([First Sale]), DATEDIFF(MAX(Sales[Order Date]), MAX('Date'[Date]), DAY))
/// Days from the last order to the last day.

Best Month Revenue = MAXX(VALUES('Date'[Month Start]), [Revenue])
/// Revenue of the best month.

Average Month Revenue = AVERAGEX(VALUES('Date'[Month Start]), [Revenue])
/// Revenue of an average month.

Months Above Average =
	VAR _Average = [Average Month Revenue]
	RETURN COUNTROWS(FILTER(VALUES('Date'[Month Start]), [Revenue] > _Average))
/// Months with more revenue than the average.

Product Rank = IF(HASONEVALUE(Product[Product]) && NOT ISBLANK([Revenue]), RANKX(ALL(Product[Product]), [Revenue]))
/// Place of the product by revenue.

Category Rank By Margin = IF(ISINSCOPE(Product[Category]), RANKX(ALLSELECTED(Product[Category]), [Margin %], , ASC, DENSE))
/// Place of the category, the lowest margin first.

Top 3 Products Revenue = CALCULATE([Revenue], KEEPFILTERS(TOPN(3, ALL(Product[Product]), [Revenue])))
/// Revenue of the three best products.

Top 3 Products Share % = DIVIDE(SUMX(TOPN(3, VALUES(Product[Product]), [Revenue]), [Revenue]), [Revenue])
/// Share of the three best of the products on the page.

Best Product = MAXX(TOPN(1, VALUES(Product[Product]), [Revenue], DESC, Product[Product], ASC), Product[Product])
/// Name of the best product.

Top 3 Products = CONCATENATEX(TOPN(3, VALUES(Product[Product]), [Revenue], DESC, Product[Product], ASC), Product[Product], ", ", [Revenue], DESC, Product[Product], ASC)
/// Names of the three best products.

New Customers = COUNTROWS(FILTER(VALUES(Sales[Customer Key]), CALCULATE(MIN(Sales[Order Date]), REMOVEFILTERS('Date')) >= MIN('Date'[Date])))
/// Customers whose first order is in this time.

Returning Customers =
	VAR _First = MIN('Date'[Date])
	VAR _Before = CALCULATETABLE(VALUES(Sales[Customer Key]), FILTER(ALL('Date'), 'Date'[Date] < _First))
	RETURN COUNTROWS(INTERSECT(VALUES(Sales[Customer Key]), _Before))
/// Customers that bought something before.

Lost Customers =
	VAR _Before = CALCULATETABLE(VALUES(Sales[Customer Key]), DATESINPERIOD('Date'[Date], MIN('Date'[Date]) - 1, -90, DAY))
	RETURN COUNTROWS(EXCEPT(_Before, VALUES(Sales[Customer Key])))
/// Customers of the 90 days before that bought nothing now.

Customers Without Sales = COUNTROWS(EXCEPT(VALUES(Customer[Customer Key]), VALUES(Sales[Customer Key])))
/// Customers of the list that bought nothing.

Class A Products =
	VAR _All = [Revenue]
	VAR _Products = ADDCOLUMNS(VALUES(Product[Product]), "@Revenue", [Revenue])
	VAR _Better = ADDCOLUMNS(_Products, "@Better", VAR _Own = [@Revenue] RETURN SUMX(FILTER(_Products, [@Revenue] > _Own), [@Revenue]))
	RETURN COUNTROWS(FILTER(_Better, NOT ISBLANK([@Revenue]) && DIVIDE([@Better], _All) < 0.8))
/// Best products that make 80 % of the revenue.

Largest Order = MAXX(ADDCOLUMNS(SUMMARIZE(Sales, Sales[Order ID]), "@Amount", [Revenue]), [@Amount])
/// Revenue of the largest order.

Orders With Several Lines = COUNTROWS(FILTER(GROUPBY(Sales, Sales[Order ID], "@Lines", SUMX(CURRENTGROUP(), 1)), [@Lines] > 1))
/// Orders with two lines or more.

Revenue Month Before By Offset = CALCULATE([Revenue], OFFSET(-1, ALL('Date'[Month Start]), ORDERBY('Date'[Month Start])))
/// The month before, with a window function.

Revenue 3 Months By Window = CALCULATE([Revenue], WINDOW(-2, REL, 0, REL, ALL('Date'[Month Start]), ORDERBY('Date'[Month Start])))
/// Three months, with a window function.

First Month Revenue = CALCULATE([Revenue], INDEX(1, ALLSELECTED('Date'[Month Start]), ORDERBY('Date'[Month Start])))
/// The first month on the page.

Product Row Number = IF(ISINSCOPE(Product[Product]), ROWNUMBER(ALLSELECTED(Product[Product]), ORDERBY([Revenue], DESC, Product[Product], ASC)))
/// Number of the row when sorted by revenue.

Revenue In Thousands = ROUND(DIVIDE([Revenue], 1000), 1)
/// Rounded to one decimal.

Price Range = CEILING([Highest Price], 5) - FLOOR([Lowest Price], 5)
/// From the lowest to the highest price, in steps of 5.

Full Boxes = QUOTIENT([Units Sold], 12)
/// Boxes of 12 pieces.

Loose Units = MOD([Units Sold], 12)
/// Pieces that do not fill a box.

Monthly Growth = IF([Revenue Last Year] > 0, POWER(DIVIDE([Revenue], [Revenue Last Year]), 1 / 12) - 1)
/// Growth of one month that gives the growth of the year.

Revenue Per Return = IFERROR([Revenue] / [Returned Lines], 0)
/// Without a returned line the division fails.

Planned Revenue = [Revenue] * (1 + SELECTEDVALUE(Raise[Raise], 0.05))
/// Revenue with the chosen raise, or 5 % when none is chosen.

Yearly Return = XIRR(Flow, Flow[Amount], Flow[Day])
/// Yearly return of the payments for a store.

Class = SWITCH(TRUE(), ISBLANK([Margin %]), BLANK(), [Margin %] >= 0.4, "High", [Margin %] >= 0.36, "Middle", "Low")
/// Margin in words.

Colour = IF([Revenue Change] >= 0, "#12A594", "#D9534F")
/// Green when revenue grows, else red.

Period Title = "Sales " & IF(HASONEVALUE('Date'[Year]), "in " & SELECTEDVALUE('Date'[Year]), "of all years")
/// Title that follows the year.

Revenue Text = FORMAT([Revenue], "$#,0.00")
/// Revenue as a text with two decimals.

Change Text = FORMAT([Revenue Change %], "+0.0%;-0.0%;0.0%")
/// Growth as a text with its sign.

Short Revenue =
	SWITCH(
	    TRUE(),
	    [Revenue] >= 1000000, FORMAT([Revenue] / 1000000, "0.0") & "M",
	    [Revenue] >= 1000, FORMAT([Revenue] / 1000, "0.0") & "K",
	    FORMAT([Revenue], "0")
	)
/// Revenue as a short text.

Last Day Text = FORMAT(MAX('Date'[Date]), "dddd, mmmm d, yyyy")
/// The last day in words.

Average Time Of Day = FORMAT(AVERAGEX(Sales, MOD(Sales[Sold At], 1)), "hh:nn")
/// Average time of the orders.

Chosen Categories = IF(ISFILTERED(Product[Category]), CONCATENATEX(VALUES(Product[Category]), Product[Category], ", ", Product[Category]), "All categories")
/// Names of the chosen categories.

Stars =
	VAR _Full = MIN(5, ROUND([Margin %] * 10, 0))
	RETURN REPT(UNICHAR(9733), _Full) & REPT(UNICHAR(9734), 5 - _Full)
/// Margin as stars.

Product Code = UPPER(LEFT([Best Product], 3)) & "-" & FORMAT([Orders], "0000")
/// Code made of a name and a number.

Trend Points = CONCATENATEX(VALUES('Date'[Month Start]), MONTH('Date'[Month Start]) & "," & ROUND([Revenue] / 1000, 2), " ", 'Date'[Month Start])
/// Points of a small line drawn by a measure.

Revenue And Units = [Revenue] & " / " & [Units Sold]
/// Numbers in a text without a format.

Gift Lines = CALCULATE(COUNTROWS(Sales), CONTAINSSTRING(Sales[Note], "gift"))
/// Lines with a note about a gift.

Note Letters = SUMX(Sales, LEN(Sales[Note]))
/// Length of all notes. Some end with spaces.

Cost Against Target % = Share([Cost], [Revenue Target])
/// Uses the function Share of this model.
'''

# How the values are looked at: name of the table, what it groups by, and what is chosen in a slicer.
CHECKS = {
    "Check total": None,
    "Check year": (["Date[Year]"], []),
    "Check month": (["Date[Year]", "Date[Month Number]"], []),
    "Check day": (["Date[Date]"], ["TREATAS({ DATE(2026, 3, 1) }, 'Date'[Month Start])"]),
    "Check month of a year": (["Date[Month Number]"], ["TREATAS({ 2026 }, 'Date'[Year])"]),
    "Check quarter of two years": (["Date[Quarter]"], ["TREATAS({ 2025, 2026 }, 'Date'[Year])"]),
    "Check category": (["Product[Category]", "Product[Subcategory]"], []),
    "Check product": (["Product[Product]"], ["TREATAS({ 2026 }, 'Date'[Year])"]),
    "Check product of a category": (["Product[Product]"], ['TREATAS({ "Kitchen", "Garden" }, Product[Category])', 'TREATAS({ "Asia", "Europe" }, Store[Region])', "TREATAS({ 2026 }, 'Date'[Year])"]),
    "Check region": (["Store[Region]", "Date[Year]"], ['TREATAS({ "Online", "Phone" }, Sales[Channel])']),
    "Check campaign": (["Campaign[Campaign]"], []),
    "Check segment": (["Customer[Segment]", "Sales[Channel]"], ['TREATAS({ "Kitchen", "Garden" }, Product[Category])', "TREATAS({ 2025, 2026 }, 'Date'[Year])"]),
}


def rows():
    """The tables of the shop. The old generator of numpy gives the same numbers in every version."""
    r = np.random.RandomState(7)
    days = pd.date_range("2024-01-01", "2026-12-31")
    date = pd.DataFrame({"Date": days, "Year": days.year, "Quarter": [f"Q{q}" for q in days.quarter], "Month Number": days.month, "Month": days.strftime("%b"),
                         "Month Start": days.to_period("M").to_timestamp(), "Weekday Number": days.day_of_week + 1, "Weekday": days.strftime("%a")})

    goods = {"Office": {"Paper": ["Notebook", "Envelope", "Label"], "Writing": ["Pen", "Marker", "Pencil"]},
             "Furniture": {"Desks": ["Oak Desk", "Standing Desk", "Side Table"], "Chairs": ["Office Chair", "Stool", "Bench"]},
             "Kitchen": {"Cups": ["Mug", "Glass", "Teapot"], "Pans": ["Frying Pan", "Wok", "Saucepan"]},
             "Garden": {"Tools": ["Spade", "Rake", "Hose"], "Pots": ["Clay Pot", "Planter", "Bowl"]}}
    price = [4.5, 6.2, 3.1, 2.4, 3.9, 1.2, 420, 610, 95, 230, 48, 160, 9.5, 6.8, 32, 41, 55, 38, 27, 19.5, 34, 12, 64, 15]
    product = pd.DataFrame([(c, s, p) for c, group in goods.items() for s, names in group.items() for p in names], columns=["Category", "Subcategory", "Product"])
    product.insert(0, "Product Key", range(1, 25))
    product["List Price"] = price
    product["Color"] = [["Red", "Blue", "Green", None][i] for i in r.randint(0, 4, 24)]
    product["Active"] = r.random_sample(24) < 0.8

    n = 240
    customer = pd.DataFrame({"Customer Key": range(1, n + 1), "Customer": [f"Customer {i:03d}" for i in range(1, n + 1)],
                             "Segment": np.array(["Consumer", "Corporate", "Small Business"])[r.randint(0, 3, n)]})
    places = [("Europe", "Germany", "Berlin"), ("Europe", "France", "Lyon"), ("Europe", "Spain", "Madrid"), ("Asia", "India", "Pune"), ("Asia", "Japan", "Osaka"),
              ("Americas", "Brazil", "Recife"), ("Americas", "Canada", "Toronto"), ("Americas", "United States", "Denver"), ("Africa", "Kenya", "Nairobi"), ("Africa", "Egypt", "Cairo")]
    store = pd.DataFrame(places, columns=["Region", "Country", "City"])
    store.insert(0, "Store Key", range(1, 11))
    store["Area"] = r.randint(8, 60, 10) * 25

    # Orders of one to four lines. Later years sell more.
    orders = 3200
    day = np.sort((r.power(1.35, orders) * len(days)).astype(int))
    line = pd.DataFrame({"order": np.repeat(np.arange(orders), r.randint(1, 5, orders))})
    n = len(line)
    of = lambda per_order: np.asarray(per_order)[line["order"]]
    key = r.choice(np.arange(1, 25), n, p=np.r_[np.linspace(2, 1, 23), 0] / np.linspace(2, 1, 23).sum())  # nobody buys the last one
    listed, units = np.array(price)[key - 1], r.randint(1, 13, n)
    ordered = days[of(day)]
    sales = pd.DataFrame({
        "Order ID": [f"SO-{10001 + i}" for i in line["order"]], "Order Date": ordered,
        "Ship Date": (ordered + pd.to_timedelta(r.randint(1, 10, n), "D")).where(r.random_sample(n) > 0.04),  # some lines are not shipped yet
        "Product Key": np.where(r.random_sample(n) < 0.006, 99, key),  # 99 is not in the list of products
        "Store Key": of(r.randint(1, 11, orders)), "Customer Key": of(r.randint(1, 221, orders)),  # the last 20 customers buy nothing
        "Channel": of(np.array(["Online", "Store", "Phone", "online", "Store "])[r.choice(5, orders, p=[0.45, 0.33, 0.12, 0.06, 0.04])]),
        "Units": units, "Price": np.round(listed * r.uniform(0.9, 1.1, n), 2),
        "Discount": np.where(r.random_sample(n) < 0.55, np.nan, np.array([0, 0.05, 0.1, 0.15, 0.2])[r.randint(0, 5, n)]),
        "Cost": np.round(units * listed * r.uniform(0.45, 0.7, n), 2), "Returned": r.random_sample(n) < 0.05,
        "Sold At": ordered + pd.to_timedelta(of(r.randint(8 * 3600, 20 * 3600, orders)), "s"),
        "Note": np.array(["", "gift", "Gift ", "fragile", "gift wrap  "])[r.choice(5, n, p=[0.8, 0.08, 0.04, 0.05, 0.03])]})

    starts = pd.date_range("2024-01-01", "2026-12-01", freq="MS")
    target = pd.DataFrame([(m, c, int(1000 * base * (1 + i / 60) * r.uniform(0.8, 1.2))) for i, m in enumerate(starts) for c, base in (("Office", 2), ("Furniture", 60), ("Kitchen", 9), ("Garden", 7))],
                          columns=["Month Start", "Category", "Target Amount"])
    # Stock is counted on the last day of a month, but not always and not in the last month.
    stock = pd.DataFrame([(m + pd.offsets.MonthEnd(0), k, r.randint(0, 400)) for m in starts[:-1] for k in range(1, 25) if r.random_sample() > 0.1], columns=["Day", "Product Key", "Quantity"])
    campaign = pd.DataFrame({"Campaign Key": [1, 2, 3], "Campaign": ["Spring", "Back To School", "Winter"]})
    link = pd.DataFrame([(1, 19), (1, 20), (1, 22), (1, 13), (2, 1), (2, 4), (2, 5), (2, 10), (3, 13), (3, 15), (3, 16)], columns=["Campaign Key", "Product Key"])
    flow = pd.DataFrame({"Day": pd.to_datetime(["2024-01-15", "2024-09-01", "2025-06-30", "2026-03-31", "2026-12-15"]), "Amount": [-250000.0, 40000.0, 85000.0, 90000.0, 120000.0]})
    return {"Date": date, "Product": product, "Customer": customer, "Store": store, "Sales": sales, "Target": target, "Stock": stock, "Campaign": campaign, "Campaign Product": link, "Flow": flow}


TYPES = {"i": ("int64", "Int64.Type"), "f": ("double", "type number"), "b": ("boolean", "type logical"), "M": ("dateTime", "type date"), "O": ("string", "type text"), "T": ("string", "type text")}
SPECIAL = {"Sales[Price]": ("decimal", "Currency.Type"), "Sales[Sold At]": ("dateTime", "type datetime")}
JOINS = [("Sales[Order Date]", "Date[Date]", ""), ("Sales[Ship Date]", "Date[Date]", "\tisActive: false\n"), ("Sales[Product Key]", "Product[Product Key]", ""), ("Sales[Store Key]", "Store[Store Key]", ""),
         ("Sales[Customer Key]", "Customer[Customer Key]", ""), ("Target[Month Start]", "Date[Date]", ""), ("Stock[Day]", "Date[Date]", ""), ("Stock[Product Key]", "Product[Product Key]", ""),
         ("Campaign Product[Campaign Key]", "Campaign[Campaign Key]", ""), ("Campaign Product[Product Key]", "Product[Product Key]", "\tcrossFilteringBehavior: bothDirections\n")]
name = lambda s: s if re.fullmatch(r"\w+", s) else "'" + s.replace("'", "''") + "'"
tag = lambda *of: uuid.uuid5(uuid.NAMESPACE_URL, "openpbi measures " + " ".join(of))
split = lambda column: re.fullmatch(r"(.*)\[(.*)\]", column).groups()
FORMAT = {"%": "0.0%"}


def measures():
    """name -> (formula, what it says)"""
    found = {}
    for block in re.split(r"\n\n(?=\S)", MEASURES.strip()):
        head, _, about = block.rpartition("\n/// ")
        title, _, formula = head.partition(" =")
        found[title] = ("\n".join(line.removeprefix("\t") for line in formula.strip("\n ").splitlines()), about)
    return found


def check(groups):
    """The formula of a table that holds the value of every measure."""
    # The median of whole numbers is a whole number or not, and Desktop stores only a value of one kind in a table.
    values = [f'"{m}", [{m}]' if m != "Median Units" else f'"{m}", CONVERT([{m}], DOUBLE)' for m in measures()]
    if groups is None:
        return "ROW(\n    " + ",\n    ".join(values) + "\n)"
    return "SUMMARIZECOLUMNS(\n    " + ",\n    ".join([f"'{t}'[{c}]" for t, c in map(split, groups[0])] + groups[1] + values) + "\n)"


def write(folder):
    folder, tables = Path(folder).resolve(), rows()
    model, report = folder / "Measures.SemanticModel", folder / "Measures.Report"

    def put(path, text):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text if isinstance(text, str) else json.dumps(text, indent=2), encoding="utf-8", newline="\n")

    deep = lambda text, tabs: "".join("\t" * tabs + line + "\n" for line in text.splitlines())
    column = lambda table, c, lines, source: f"\tcolumn {name(c)}\n{lines}\t\tlineageTag: {tag(table, c)}\n\t\tsummarizeBy: none\n\t\tsourceColumn: {source}\n\n\t\tannotation SummarizationSetBy = User\n\n"
    calculated = lambda table, columns, dax: f"table {name(table)}\n\tlineageTag: {tag(table)}\n\n" + "".join(column(table, c, "", s) for c, s in columns) + f"\tpartition {name(table)} = calculated\n\t\tmode: import\n\t\tsource =\n{deep(dax, 4)}\n"

    for title, frame in tables.items():
        frame.to_csv(folder_for(folder / "data") / f"{title}.csv", index=False, date_format="%Y-%m-%dT%H:%M:%S" if title == "Sales" else "%Y-%m-%d", lineterminator="\n")
        kinds = {c: SPECIAL.get(f"{title}[{c}]") or TYPES[pd.Series(frame[c]).dtype.kind if frame[c].dtype.kind in TYPES else "O"] for c in frame}
        steps = ", ".join('{"%s", %s}' % (c, "type datetime" if kind == "dateTime" and title == "Sales" else m) for c, (kind, m) in kinds.items())
        days = "".join(', {"%s", type date}' % c for c, (kind, m) in kinds.items() if title == "Sales" and m == "type date")[2:]
        m = (f'let\n    Source = Csv.Document(File.Contents(DataFolder & "{title}.csv"), [Delimiter = ",", Encoding = 65001, QuoteStyle = QuoteStyle.Csv]),\n'
             f'    Headers = Table.PromoteHeaders(Source, [PromoteAllScalars = true]),\n    Typed = Table.TransformColumnTypes(Headers, {{{steps}}}, "en-US")'
             + (f",\n    Days = Table.TransformColumnTypes(Typed, {{{days}}})\nin\n    Days" if days else "\nin\n    Typed"))
        about = f"table {name(title)}\n\tlineageTag: {tag(title)}\n" + ("\tdataCategory: Time\n" if title == "Date" else "") + "\n"
        columns = "".join(column(title, c, f"\t\tdataType: {kind}\n" + ("\t\tisKey\n" if f"{title}[{c}]" == "Date[Date]" else "") + (f"\t\tformatString: {'General Date' if c == 'Sold At' else 'Short Date'}\n" if kind == "dateTime" else ""), c) for c, (kind, _) in kinds.items())
        put(model / f"definition/tables/{title}.tmdl", about + columns + f"\tpartition {name(title)} = m\n\t\tmode: import\n\t\tsource =\n{deep(m, 4)}\n")

    listed = "".join(f"\t/// {about}\n\tmeasure {name(m)} =" + (f"\n{deep(dax, 3)}" if "\n" in dax else f" {dax}\n") + (f"\t\tformatString: {FORMAT['%']}\n" if m.endswith("%") else "") + f"\t\tlineageTag: {tag(m)}\n\n" for m, (dax, about) in measures().items())
    put(model / "definition/tables/_Measures.tmdl", f"table _Measures\n\tlineageTag: {tag('_Measures')}\n\n{listed}" + column("_Measures", "Value", "\t\tdataType: int64\n\t\tisHidden\n", "Value")
        + "\tpartition _Measures = m\n\t\tmode: import\n\t\tsource = #table(type table [Value = Int64.Type], {{1}})\n\n")
    put(model / "definition/tables/Raise.tmdl", calculated("Raise", [("Raise", "[Value]")], "GENERATESERIES(0, 0.2, 0.05)"))
    for title, groups in CHECKS.items():
        keys = [(split(g)[1], g) for g in (groups or [[]])[0]]
        put(model / f"definition/tables/{title}.tmdl", calculated(title, keys + [(m, f"[{m}]") for m in measures()], check(groups)))
    names = [*tables, "_Measures", "Raise", *CHECKS]
    end = lambda c: ".".join(map(name, split(c)))
    put(model / "definition/relationships.tmdl", "".join(f"relationship {tag(a, b)}\n{more}\tfromColumn: {end(a)}\n\ttoColumn: {end(b)}\n\n" for a, b, more in JOINS))
    put(model / "definition/functions.tmdl", f"/// A part of a whole.\nfunction Share =\n\t\t(part, whole) => DIVIDE(part, whole)\n\tlineageTag: {tag('Share')}\n\n")
    put(model / "definition/expressions.tmdl", f'/// Folder with the CSV files.\nexpression DataFolder = "{folder / "data"}\\" meta [IsParameterQuery=true, Type="Text", IsParameterQueryRequired=true]\n\tlineageTag: {tag("DataFolder")}\n\n\tannotation PBI_ResultType = Text\n\n')
    put(model / "definition/database.tmdl", "database\n\tcompatibilityLevel: 1702\n\n")
    put(model / "definition/model.tmdl", "model Model\n\tculture: en-US\n\tdefaultPowerBIDataSourceVersion: powerBI_V3\n\tsourceQueryCulture: en-US\n\tdataAccessOptions\n\t\tlegacyRedirects\n\t\treturnErrorValuesAsNull\n\n"
        "annotation __PBI_TimeIntelligenceEnabled = 0\n\n" + "".join(f"ref table {name(t)}\n" for t in names) + "\n")
    schema = "https://developer.microsoft.com/json-schemas/fabric/"
    put(model / "definition.pbism", {"$schema": schema + "item/semanticModel/definitionProperties/1.0.0/schema.json", "version": "4.2", "settings": {}})

    # One page with one table, so that there is something to open.
    column_of = lambda t, kind, p: {"field": {kind: {"Expression": {"SourceRef": {"Entity": t}}, "Property": p}}, "queryRef": f"{t}.{p}", "nativeQueryRef": p}
    put(report / "definition.pbir", {"$schema": schema + "item/report/definitionProperties/2.0.0/schema.json", "version": "4.0", "datasetReference": {"byPath": {"path": "../Measures.SemanticModel"}}})
    put(report / "definition/version.json", {"$schema": schema + "item/report/definition/versionMetadata/1.0.0/schema.json", "version": "2.0.0"})
    put(report / "definition/report.json", {"$schema": schema + "item/report/definition/report/3.0.0/schema.json", "themeCollection": {}})
    put(report / "definition/pages/pages.json", {"$schema": schema + "item/report/definition/pagesMetadata/1.0.0/schema.json", "pageOrder": ["measures"], "activePageName": "measures"})
    put(report / "definition/pages/measures/page.json", {"$schema": schema + "item/report/definition/page/2.0.0/schema.json", "name": "measures", "displayName": "Measures", "displayOption": "FitToPage", "height": 720, "width": 1280})
    put(report / "definition/pages/measures/visuals/byYear/visual.json", {"$schema": schema + "item/report/definition/visualContainer/2.0.0/schema.json", "name": "byYear", "position": {"x": 20, "y": 20, "z": 0, "width": 1240, "height": 680, "tabOrder": 0},
        "visual": {"visualType": "tableEx", "query": {"queryState": {"Values": {"projections": [column_of("Date", "Column", "Year")] + [column_of("_Measures", "Measure", m) for m in ("Revenue", "Profit", "Margin %", "Orders", "Revenue Change %", "Best Product")]}}}, "drillFilterOtherVisuals": True}})
    put(folder / "Measures.pbip", {"$schema": schema + "pbip/pbipProperties/1.0.0/schema.json", "version": "1.0", "artifacts": [{"report": {"path": "Measures.Report"}}], "settings": {"enableAutoRecovery": True}})
    print(f"{folder / 'Measures.pbip'}: {len(measures())} measures, {len(tables['Sales'])} lines of sales")


def folder_for(path):
    path.mkdir(parents=True, exist_ok=True)
    return path


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    write(sys.argv[1])
