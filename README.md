<h1 align="center"><img src="media/banner.jpg" alt="OpenPBI: Power BI reports on your own server" width="100%"></h1>

<p align="center">
  <b>Your own place for Power BI reports, instead of the Power BI web service.</b><br>
  Make reports in Power BI Desktop as usual. Publish them on your own server.<br>
  People sign in and use them in the browser, without a Power BI licence.
</p>

<p align="center">
  <a href="https://github.com/Mofaji/OpenPBI/actions/workflows/test.yml"><img src="https://github.com/Mofaji/OpenPBI/actions/workflows/test.yml/badge.svg?branch=main" alt="Tests"></a>
  <a href="https://github.com/Mofaji/OpenPBI/releases/latest"><img src="https://img.shields.io/github/v/release/Mofaji/OpenPBI?color=0d4a3a" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-AGPL--3.0--or--later-0d4a3a" alt="Licence: AGPL-3.0 or later"></a>
  <a href="#install-with-docker-compose"><img src="https://img.shields.io/badge/runs%20with-Docker%20Compose-0d4a3a" alt="Runs with Docker Compose"></a>
</p>

<p align="center">
  <a href="#install-with-docker-compose"><b>Install</b></a> ·
  <a href="#openpbi-compared-with-microsofts-products"><b>Compare</b></a> ·
  <a href="#check-your-numbers"><b>Check your numbers</b></a> ·
  <a href="#refresh-data-on-a-schedule"><b>Scheduled refresh</b></a> ·
  <a href="#publish-from-github-cicd-for-pbip"><b>GitHub and CI/CD</b></a> ·
  <a href="#row-level-security"><b>Row-level security</b></a> ·
  <a href="#what-it-does-not-do"><b>Limits</b></a>
</p>

<p align="center">
  <a href="https://mofaji.github.io/OpenPBI/"><img src="media/film.gif" alt="Short preview of the film, without sound: a report is published, filtered, limited to each person's rows, refreshed and updated from GitHub" width="800"></a><br>
  <a href="https://mofaji.github.io/OpenPBI/"><b>▶ Play the film with sound</b></a> (1 minute, with captions)
</p>

> [!NOTE]
> This is version 0.2, for trying out. It calculates with an engine of its own, not Microsoft's. [Compare your measures](#check-your-numbers) with Power BI Desktop before people rely on them.

## What you get

| Part | What it does |
|:--|:--|
| **Reports** | Power BI's native visuals, with slicers, cross-filtering, drillthrough, bookmarks and tooltips |
| **Custom visuals** | Those stored in the report file, each in a closed frame without access to the website or the network |
| **People** | Accounts by invitation, workspaces, folders, sharing by email address, and a log of who got access |
| **Row-level security** | The roles of your report, so everyone sees only their own rows |
| **Scheduled refresh** | From PostgreSQL, SQL Server, MySQL, or CSV, Excel and Parquet files, every hour or every day |
| **GitHub** | Push a PBIP project or new data, and the report updates itself |
| **Your look** | Your own logo, name and colour, light and dark |
| **Your server** | Reports, data and accounts stay with you. There is no cloud service behind it |

<table>
  <tr>
    <td width="50%"><img src="media/report.jpg" alt="A sales report with cards, charts, a map and a table"></td>
    <td width="50%"><img src="media/workspace.jpg" alt="A workspace with six reports, each shown as a stamp with a small picture"></td>
  </tr>
  <tr>
    <td align="center"><b>A report</b></td>
    <td align="center"><b>A workspace</b></td>
  </tr>
</table>

All pictures show reports with invented data.

## OpenPBI compared with Microsoft's products

The Power BI service is Microsoft's website, app.powerbi.com. Power BI Report Server is Microsoft's software for your own server, and the closest to OpenPBI. All three show reports made in Power BI Desktop.

| | Power BI service | Power BI Report Server | OpenPBI |
|:--|:--|:--|:--|
| **Where it runs** | Microsoft's cloud | Your own server, with Windows and a SQL Server database [[6]](#sources) | Your own computer or server |
| **Who may view** | Needs Pro or Premium Per User, unless the content is on Premium or Fabric capacity (F64 or larger) [[1]](#sources) | Anyone you give access. Viewing needs no Pro licence, publishing does [[7]](#sources) | Anyone you share with. No licence per person |
| **Price** | Pro $14.00, Premium Per User $24.00, per user and month, paid yearly [[2]](#sources) | Part of SQL Server 2025 core licences, SQL Server Enterprise with Software Assurance, or reserved Fabric capacity (F64 or larger) [[7]](#sources) | Free software. You pay for your own server |
| **Calculates with** | Microsoft's engine | Microsoft's engine | Another engine. [Check your numbers](#check-your-numbers) |
| **Source code** | Closed | Closed | Open, AGPL-3.0 or later |
| **Making reports** | Power BI Desktop, or in the browser | A version of Power BI Desktop made for it [[7]](#sources) | Power BI Desktop only |
| **Scheduled refresh** | Up to 8 times a day with Pro, up to 48 with Premium or Fabric capacity [[3]](#sources) | Yes, for imported data [[8]](#sources) | Every hour, or every day at a time you choose |
| **Data in your own network** | Through a data gateway [[3]](#sources) | Directly, it runs there | Directly, if the server can reach it |
| **Data sources** | Many, with Power Query | Many, with Power Query | PostgreSQL, SQL Server, MySQL, CSV, Excel, Parquet, with SQL queries |
| **DirectQuery, live connection** | Yes | Yes [[6]](#sources) [[9]](#sources) | No, the data is always imported |
| **Publishing from Git** | Needs Fabric or Premium capacity, or Premium Per User [[4]](#sources) | Not in Microsoft's list of features [[9]](#sources) | Included, from GitHub |
| **Row-level security** | Yes, members by email address or security group [[5]](#sources) | Yes, members are set on the server [[10]](#sources) | Yes, members by email address |
| **Largest report** | 1 GB model with Pro [[1]](#sources) | 2 GB model with scheduled refresh [[8]](#sources) | 100 MB file |
| **Sign-in** | Microsoft Entra ID | Windows accounts, unless you set up another way [[11]](#sources) | Own accounts, email address and password. No single sign-on yet |
| **Phone** | Apps for iOS and Android | Apps for iOS and Android [[9]](#sources) | The browser |
| **Export and email subscriptions** | Yes | Data to CSV and Excel. No email subscriptions for Power BI reports [[9]](#sources) | No |
| **Copilot, Q&A, dashboards, paginated reports, apps** | Yes, some need capacity | Paginated reports. No dashboards, Q&A or apps [[9]](#sources) | No |
| **Who keeps it running** | Microsoft, with support | You | You: updates, backups and https |

**OpenPBI fits** when many people only read reports, when data has to stay on your own server, or when your data comes from the sources above.

**Power BI Report Server fits** when you already have a licence that includes it, or need Microsoft's own calculations, DirectQuery, Power Query or large models on your own server.

**Stay with the Power BI service** when you need Copilot, dashboards, email subscriptions, sign-in with Microsoft, or no server of your own.

<a name="sources"></a>
<sub>Facts about the Power BI service are from Microsoft's pages on 29 December 2026: [1] <a href="https://learn.microsoft.com/en-us/power-bi/fundamentals/service-features-license-type">features by licence</a>, [2] <a href="https://www.microsoft.com/en-us/power-platform/products/power-bi/pricing">prices</a>, [3] <a href="https://learn.microsoft.com/en-us/power-bi/connect-data/refresh-data">data refresh</a>, [4] <a href="https://learn.microsoft.com/en-us/fabric/cicd/git-integration/git-get-started">Git integration</a>, [5] <a href="https://learn.microsoft.com/en-us/fabric/security/service-admin-row-level-security">row-level security</a>. Those about Power BI Report Server are from 31 December 2026: [6] <a href="https://learn.microsoft.com/en-us/power-bi/report-server/system-requirements">requirements</a>, [7] <a href="https://learn.microsoft.com/en-us/power-bi/report-server/get-started">licences and Desktop version</a>, [8] <a href="https://learn.microsoft.com/en-us/power-bi/report-server/scheduled-refresh">scheduled refresh</a>, [9] <a href="https://learn.microsoft.com/en-us/power-bi/report-server/compare-report-server-service">comparison with the service</a>, [10] <a href="https://learn.microsoft.com/en-us/power-bi/report-server/row-level-security-report-server">row-level security</a>, [11] <a href="https://learn.microsoft.com/en-us/sql/reporting-services/security/authentication-with-the-report-server">sign-in</a>. Microsoft can change them.</sub>

## Install with Docker Compose

**You need** Git, Docker with Compose, and about 4 GB of free disk space. On Windows and macOS, start Docker Desktop first.

### 1. Start it

```bash
git clone https://github.com/Mofaji/OpenPBI.git openpbi
cd openpbi
docker compose build
docker compose run --rm app npm run admin:create
docker compose up -d
```

The fourth command asks for the email address and password of the first administrator.

### 2. Sign in

Open http://127.0.0.1:3000. This address works on the same computer only. That is on purpose, because the connection is not encrypted.

### 3. Add a report

Open a workspace and select **Import**. Choose a `.pbix` file or the folder of a PBIP project. No report at hand? This adds one with invented data to the workspace General:

```bash
docker compose run --rm app npm run demo
```

The report must be in Microsoft's newer format, PBIR. If OpenPBI says that a file uses the old report layout, open it in Power BI Desktop, change something small, save it, and import it again. Desktop from September 2026 or later then [writes the new format by itself](https://learn.microsoft.com/en-us/power-bi/developer/projects/projects-report#convert-existing-report-to-pbir). In an older Desktop, first switch on the PBIR format under **File, Options and settings, Options, Preview features**.

### 4. Open it to your team, with https

You need a computer or small server that stays on, a name for it such as `reports.example.com` that leads to it, and ports 80 and 443 free. Nginx adds https and is included.

1. Put a certificate in `certs/openpbi.crt` and its key in `certs/openpbi.key`. To try it out, make one yourself, in Git Bash or a Linux or macOS terminal. Browsers will warn about it:

   ```bash
   mkdir -p certs
   MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=reports.example.com" \
     -addext "subjectAltName=DNS:reports.example.com" \
     -keyout certs/openpbi.key -out certs/openpbi.crt
   ```

2. Copy `.env.example` to `.env` and set the address people will type:

   ```ini
   PUBLIC_URL=https://reports.example.com
   ```

3. Start both parts:

   ```bash
   docker compose --profile nginx up -d
   ```

Sign-in now works at the `PUBLIC_URL` address only.

### 5. Finish in the browser

| Step | Where | What to do |
|:-:|:--|:--|
| 1 | **Settings, Sign-up and email** | Connect an [email service](#sign-up-and-email) if you want one. Only people you invite can make an account, unless you change that here |
| 2 | **Workspaces** | Make one and import your reports |
| 3 | **Settings, Data refresh** | [Connect your database or files](#refresh-data-on-a-schedule) and choose a schedule |
| 4 | **Settings, GitHub** | [Connect a repository](#publish-from-github-cicd-for-pbip) if your reports are PBIP projects |
| 5 | **Settings, Row-level security** | [Put people in roles](#row-level-security) if a report has them |
| 6 | **Share** | Share the workspace or report with the email addresses of your colleagues |
| 7 | **Settings, Logo and name**, and **Theme** | Make it look like your company |
| 8 | **Settings, Hosting** | See what is still to do, and plan a daily [backup](#backup-and-restore) |

### What Compose runs

| Part | What it is | Open to |
|:--|:--|:--|
| `app` | The website, with its accounts, reports and refreshes | This computer, port 3000 |
| `nginx` | Adds https. Starts only with `--profile nginx` | Everyone who can reach the server, ports 80 and 443 |
| `data` | The Docker volume with accounts, reports and settings | The `app` part |

### Settings in `.env`

| Name | Default | What it is |
|:--|:--|:--|
| `PUBLIC_URL` | `http://127.0.0.1:3000` | The address people type. Sign-in works at this address only |
| `OPENPBI_PORT` | `3000` | The port on this computer. Change `PUBLIC_URL` with it |
| `TZ` | `UTC` | The clock for daily refreshes, such as `Europe/Berlin` or `Asia/Kolkata` |
| `FILES_DIR` | `./files` | A folder with data files. OpenPBI can read it, not write. In Settings, enter it as `/files` |

After a change, run `docker compose up -d` again, with `--profile nginx` if you use Nginx.

### Commands you will need

| Task | Command |
|:--|:--|
| Is it running? | `docker compose ps` |
| See messages and errors | `docker compose logs -f app` |
| Stop | `docker compose stop` |
| Start again | `docker compose up -d` |
| New administrator password | `docker compose run --rm app npm run admin:create`, then `docker compose restart app` |
| Update | See [Update](#update) |

> [!WARNING]
> `docker compose down -v` deletes the volume with all accounts and reports.

## Check your numbers

OpenPBI does not have Microsoft's engine. [dax-sql](https://github.com/djouallah/dax-sql) turns the formulas of your report into SQL, and [DuckDB](https://duckdb.org) calculates them. The author of dax-sql [compares it with Power BI](https://djouallah.github.io/dax-sql/#conformance), but your measures are not in that comparison. So check those that people rely on:

1. Open your report in Power BI Desktop and select **Modeling, New table**. Name your measures, and columns that your visuals use:

   ```dax
   Check = SUMMARIZECOLUMNS('Date'[Year], Product[Category], "Revenue", [Revenue], "Margin %", [Margin %])
   ```

   Make another table for each other set of columns. Desktop calculates them.

2. Save the file under a new name, such as `Sales check.pbix`. The values are in it now. Import it.
3. Compare. The last part of its address in the browser is `sales-check`:

   ```bash
   docker compose run --rm app npm run check:measures -- sales-check
   ```

You see how many measures have the same value everywhere, and every measure that differs, with an example. The command also runs each measure of the report once and shows those that OpenPBI cannot calculate. Remove the report afterwards.

These are the differences you are most likely to meet:

- `CONCATENATEX` without an order gives the parts in alphabetical order. Give it an order, and both are the same.
- A date that becomes a text without a format, as in `"Since " & [Start]`, always looks American, such as `1/31/2026`. Desktop uses the format of the computer. Use `FORMAT`.
- A number divided by zero inside a text, as in `FORMAT([a] / [b], "0%")`, stops the visual. Use `DIVIDE`.
- `SUMX(TOPN(3, …), [Revenue])` in a visual with a slicer can be smaller than in Desktop. OpenPBI adds the best three of each row.
- `XIRR`, `PV`, `FV` and `RATE` can differ from the eighth digit on.

Found another one? Open an issue with the formula, please.

## Refresh data on a schedule

OpenPBI loads new rows itself, straight from your database or files. No data gateway and no Power BI Desktop are needed.

<p align="center"><img src="media/refresh.jpg" alt="Settings of a report: refresh every day at 06:00, and one query for each table" width="820"></p>

### Set it up

1. Import the report.
2. Open **Settings, Data refresh** and select **Add connection**. **Test and save** saves it only if it works.
3. Choose the report. Give each table a connection and one SQL query with the finished columns. For simple Power Query steps, OpenPBI already suggests the query.
4. Choose a schedule: by hand, every hour, or every day at a time.
5. Select **Save and refresh now**.

### Connections

| Source | Also works with | In Docker, enter | Example query |
|:--|:--|:--|:--|
| **PostgreSQL** | Supabase, Neon, Amazon RDS | Server name, port 5432 | `SELECT * FROM sales` |
| **SQL Server** | Azure SQL | Server name, port 1433 | `SELECT * FROM dbo.sales` |
| **MySQL** | MariaDB | Server name, port 3306 | `SELECT * FROM sales` |
| **CSV** | | `/files` | `SELECT * FROM read_csv('sales.csv')` |
| **Excel** | | `/files` | `SELECT * FROM read_xlsx('sales.xlsx', sheet = 'Sales', header = true)` |
| **Parquet** | | `/files` | `SELECT * FROM read_parquet('sales.parquet')` |

- A database on the same computer has the server name `host.docker.internal`.
- Files go into the folder `files/`, or the one you set as `FILES_DIR`. A folder on the web works too, as an address that starts with `https://`.
- Use a database account that can only read. OpenPBI keeps its password encrypted.
- The SQL Server connection is encrypted, but OpenPBI cannot check yet that it talks to the right server. Over the internet, use a VPN.
- The connector for SQL Server is [open-source code of other people](https://github.com/hugr-lab/mssql-extension), which the makers of DuckDB [do not check](https://duckdb.org/community_extensions/faq). Your server downloads it the first time you use it. The other connectors come from the makers of DuckDB.

### Good to know

- People see new rows only when every table is loaded and all calculated columns are done. If something fails, they keep the old rows.
- For a report that you imported as a file, OpenPBI first calculates the calculated columns and tables itself and compares them with the values that Power BI Desktop saved. If one differs, it does not refresh. Measures are not part of this, and a report that only came from GitHub has no saved values to compare with. So [check your numbers](#check-your-numbers).
- The website has to be running. It makes up for a missed time when it starts again.
- Refreshes run one after another, each for at most 30 minutes. Every refresh loads all rows. Incremental refresh is not used.
- With an email service, you get an email when a scheduled refresh starts to fail.
- DirectQuery is not supported. For fresh numbers, refresh every hour, or by button.

## Publish from GitHub, CI/CD for PBIP

Keep your reports as PBIP projects in a GitHub repository. A push updates the report on your server. OpenPBI asks GitHub for news every 5 minutes, so you need no webhook, no open port and no build script.

```mermaid
flowchart LR
  A["Power BI Desktop<br>save as PBIP"] -->|git push| B["GitHub<br>review and merge"]
  D["Database"] -->|GitHub Action| B
  B -->|every 5 minutes| C{"OpenPBI<br>checks the commit"}
  C -->|fine| E["New version online"]
  C -->|cannot be read| F["Old version stays"]
  C -->|changes who sees what| G["Waits for an<br>administrator"]
```

### Set it up

1. In Power BI Desktop, choose **File, Save as**, and the type **Power BI project (.pbip)**.
2. Push the folder to a GitHub repository. One repository can hold several projects:

   ```text
   sales-reports/
   ├── Sales overview.pbip
   ├── Sales overview.Report/
   ├── Sales overview.SemanticModel/
   └── data/
       └── sales.csv
   ```

3. In OpenPBI, open **Settings, GitHub**, and select **Connect a repository**:

   | Field | What to enter |
   |:--|:--|
   | Repository | `owner/name` |
   | Branch | The branch to publish, or empty for the main one |
   | Token | Only for a private repository: a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for this one repository, with **Contents: Read-only** |
   | Workspace | Where the reports go. A report with the same name there gets the new versions |

4. Select **Publish** beside each project.

<p align="center"><img src="media/github.jpg" alt="Settings, GitHub: a connected repository with three projects, two of them published" width="820"></p>

### What a push does

| You push | OpenPBI does |
|:--|:--|
| A new design, measure or page | Publishes a new version |
| New CSV, Excel or Parquet files | Refreshes every report that reads them |
| Something that cannot be read | Keeps the old version and shows why |
| A change to roles, or to formulas they could depend on | Waits until an administrator selects **Approve and publish** |
| Changed rows in a table that decides who sees what, such as a list of email addresses | Keeps the old rows of this table until an administrator approves the new ones. The other tables go on |
| A new query for a saved connection | Waits for an administrator too |
| A revert of the last commit | Goes back to the design before |

A role often reaches your data through other tables, such as `Access`, `Region` and `Customer`. Changed rows in all of them wait. If one of them gets new rows often, load it from a database or your own folder: only rows from GitHub wait.

### Where the rows come from

A PBIP project normally has no data in Git. OpenPBI takes the rows of each table from the first of these that fits:

1. The query you saved for it. Select **Rows** beside the project to see or change it
2. The saved data of Power BI Desktop, `.pbi/cache.abf`, if you commit it. Desktop's own `.gitignore` leaves it out
3. A CSV, Excel or Parquet file in the repository that has the name used in Power Query
4. A connection under **Settings, Data refresh** to the same server and database
5. Values typed into the model
6. The rows of the version before

Numbers 3 and 4 work for tables with simple Power Query steps. For others, write the query yourself under **Rows**.

So the design can come from GitHub while the rows come from your database on a [schedule](#refresh-data-on-a-schedule).

### Refresh data with a GitHub Action

If OpenPBI cannot reach your data, let GitHub fetch it. This workflow runs your own script every morning and commits the new file. OpenPBI then refreshes the report. Save it as `.github/workflows/data.yml` in the repository of your reports:

```yaml
name: New data
on:
  schedule:
    - cron: "0 5 * * *" # every day at 05:00 UTC
  workflow_dispatch: # adds a button to run it by hand
permissions:
  contents: write
jobs:
  data:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: python scripts/get_sales.py # your script. It writes data/sales.csv
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
      - run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add data
          git diff --cached --quiet || git commit -m "New data"
          git push
```

> [!IMPORTANT]
> Protect the branch: whoever can push to it can change the report. Everyone who can read the repository can also read the data files in it, whatever roles the report has.

## Row-level security

Roles decide which rows a person sees. You make them in Power BI Desktop, and OpenPBI applies them on the server to every visual.

<table>
  <tr>
    <td width="36%"><img src="media/roles.jpg" alt="Choosing people: Ana has the role Europe, Ben the role By email, and Chidi has no role and sees nothing"></td>
    <td width="64%"><img src="media/view-as.jpg" alt="View as: the report as Ben sees it, with Africa and Asia only"></td>
  </tr>
  <tr>
    <td align="center"><b>Who is in which role</b></td>
    <td align="center"><b>View as: what Ben sees</b></td>
  </tr>
</table>

### Set it up

1. In Power BI Desktop, open **Modeling, Manage roles**, and make a role. Two common filters:

   | Kind | Table | Filter |
   |:--|:--|:--|
   | One role for each region | `Store` | `[Region] = "Europe"` |
   | One role for everyone, by email address | `Access` | `[Email] = USERPRINCIPALNAME()` |

   For the second one, `Access` is your own table with an email address and what that person may see. It needs a relationship that filters your data.

2. Import the report, or push it to GitHub.
3. **Share** the report with people as viewers.
4. In **Settings, Row-level security**, choose the report and put people in roles.
5. Open the report and check each role with **View as**. Compare it with **View as** in Power BI Desktop.

### Who sees what

| Person | Sees |
|:--|:--|
| Viewer in one role | The rows of that role |
| Viewer in several roles | The rows of all these roles together |
| Viewer in no role | Nothing, until you choose a role |
| Editor or administrator | All rows |

**Settings, Log** shows who shared what with whom, who got which role, and who approved a change from GitHub. Entries are kept for a year.

`USERPRINCIPALNAME()` and `USERNAME()` give the email address the person signed in with. A new version is refused when a role that people are in is missing from it. Object-level security, which hides whole tables or columns, is not supported.

## Sign-up and email

1. You share a workspace or report with the email address of a person. Only such addresses can make an account.
2. The person opens your address, chooses Create an account, and enters a name, email address and password.
3. OpenPBI makes an 8-digit code, which works for 10 minutes. It proves that the address is theirs.
4. The person enters the code and is signed in. They see only what is shared with them.

A forgotten password works the same way, with a new code. Under Settings, Sign-up and email, you can also let anyone make an account. They see nothing until you share something with them. In version 0.1.0 that was the default. After an update, an installation that never chose takes only invited people.

**How the code reaches the person is your choice.**

*Without an email service.* This is how a new installation starts. The code appears for administrators under Settings, Sign-up and email, and you pass it on by phone or chat. Give it only to someone you know owns the address. This is enough for a small team.

*With an email service.* Choose one under Settings, Sign-up and email, and select **Test and save**. OpenPBI sends you a test email and saves the settings only if the service accepted it. From then on, codes and notices about shared reports go out by email.

| Service | Good for | What you need |
|:--|:--|:--|
| Gmail | Starting out, no domain of your own | 2-Step Verification, then an [app password](https://myaccount.google.com/apppasswords). Your normal password does not work. About 500 emails a day |
| Brevo | A free service, 300 emails a day | A confirmed sender, and the login and SMTP key from [SMTP and API](https://app.brevo.com/settings/keys/smtp) |
| Resend | Sending from your own domain | The domain confirmed under [Domains](https://resend.com/domains), and an [API key](https://resend.com/api-keys) |
| Microsoft 365 | Companies that already allow it | A mailbox with SMTP AUTH switched on. Microsoft switches it off by default from the end of December 2026 |
| Another email server | Your company or web host | Server name, port, user name and password. Port 587 or 465 |

The page shows the steps for each service. The limits were checked in December 2026.

**Supabase is not needed.** Accounts are stored on your server. Supabase's built-in email sends only to members of your own Supabase project, so it would need one of the services above as well.

If no code arrives, look in the spam folder, and check that something is shared with exactly this address. Then select Test and save again: the page shows what the email server answered. If you are the only administrator, email does not work and you forgot your password, set a new password with the command under [Commands you will need](#commands-you-will-need).

## Update

Make a backup first.

```bash
git pull
docker compose up -d --build
```

With Nginx, the second command is `docker compose --profile nginx up -d --build`.

## Backup and restore

Accounts, reports and settings are in one Docker volume. Run these in Git Bash or a Linux or macOS terminal, not in PowerShell:

```bash
docker compose stop app
docker compose run --rm -T app tar cz data > openpbi-backup.tgz
docker compose start app
```

To restore on a new computer, build first, then:

```bash
docker compose run --rm -T app tar xz < openpbi-backup.tgz
docker compose up -d
```

The backup holds all report data and the key for saved passwords. Keep it as safe as the reports, and on another computer. Copy your `.env` file and the `certs` folder too.

## Without Docker

You need Node 22.13 or newer and Python 3.11.

```bash
npm ci
python -m venv .venv
.venv/bin/pip install -r extractor/requirements.txt    # Windows: .venv\Scripts\pip
npm run admin:create
npm run build
npm start
```

| Command | What it does |
|:--|:--|
| `npm run demo` | Adds a report with invented data |
| `npm run import -- "path/to/report.pbix"` | Publishes a file without the browser |
| `npm run check:measures -- sales-check` | [Compares the measures](#check-your-numbers) of a report with the values that Desktop saved |
| `npm test` | Runs the tests |
| `npm run backup` | Copies accounts, reports and settings to a new folder in `OpenPBI-backups` in your home folder, also while the website runs. For another place: `npm run backup -- /path/to/folder` |

To restore, stop the website, remove the old `data` folder, and copy what is in the backup into the OpenPBI folder. Old backups stay until you delete them.

## What it does not do

- Edit reports. That stays in Power BI Desktop
- Run Power Query. Data refresh uses its own SQL queries
- DirectQuery, live connections, composite models, paginated reports, Copilot, Python and R visuals
- Models with calculation groups, when they come from GitHub
- Custom visuals that load something from another website, such as map tiles, and visuals from AppSource whose file is not in the report
- Reports in the old layout from before PBIR, until Desktop has [saved them again](#3-add-a-report)
- Files over 100 MB
- Sign-in with Microsoft, email subscriptions, and export for viewers
- Object-level security
- Show every row of a large table. A chart draws up to 3,500 rows, a table or a slicer 1,000, and a matrix 10,000 cells. When there are more, a line of text says so
- Make very complex measures quick. They run apart from the website, so other reports stay fast, but a visual that needs more than 60 seconds shows a message instead. Plan 4 GB of memory for reports like that

Known gaps in the drawing: maps have no street background, forecasts use an own calculation and can differ from Desktop by some percent, anomalies are left out, text that Microsoft's analysis writes in a smart narrative is replaced by a note, and bookmarks do not change filters.

Not tried yet: a private GitHub repository on github.com (the tests use a stand-in for it), and custom visuals in Firefox and Safari.

## Security

Compare a report that uses row-level security with "View as" in Power BI Desktop before you share it. See [SECURITY.md](SECURITY.md) for how to report a problem.

## How it works

The website is made with Next.js. A small Python program reads the PBIX file. The rows go into a [DuckDB](https://duckdb.org) file, and [dax-sql](https://www.npmjs.com/package/dax-sql), with a few corrections of ours, turns the DAX of the report into SQL. All of that runs on the server, and the browser gets only the answers for the visuals on the page. Accounts and settings are in SQLite. [THREAT-MODEL.md](THREAT-MODEL.md) describes what is protected from whom.

## Help and contributing

Found a problem, or does a visual look different from Desktop? Open an issue. For security problems, see [SECURITY.md](SECURITY.md). For changes to the code, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Copyright © 2026 Faizaan Fareed

OpenPBI is free software under the [GNU Affero General Public License](LICENSE), version 3 or later. In short: you may use it, also in a company, change it and pass it on. If you change it and let other people use it, also over a network, you have to offer them your changed source code under the same licence. The licence text decides, not this summary.

If your company needs other terms, ask for a commercial licence: contact@faizaan.me.

Parts by others are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

OpenPBI is an independent project. It is not made, approved or supported by Microsoft. Power BI is a trademark of the Microsoft group of companies.
