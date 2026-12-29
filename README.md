# OpenPBI

**Show Power BI reports on your own server.** Make them in Power BI Desktop as usual, upload the file or connect a GitHub repository, and people sign in and use them in the browser. They need no Power BI licence.

![A sales report in OpenPBI, with cards, charts, a map and a table](media/report.jpg)

> Version 0.1, for trying out. Compare your own reports with Power BI Desktop before people rely on them.

[Watch the film, one minute](media/openpbi.mp4) · [Start with Docker](#start-with-docker) · [What it does not do](#what-it-does-not-do) · [Security](SECURITY.md) · [Licence](#licence)

## What it does

- **Reports:** draws Power BI's native visuals, with slicers, cross-filtering, drillthrough, bookmarks and tooltips
- **Custom visuals:** runs those that are stored in the report file, each in a closed frame without access to the website or the network
- **People:** accounts, workspaces, folders and sharing by email address
- **Row-level security:** uses the roles in the report, so everyone sees only their own rows
- **Data refresh:** from PostgreSQL, SQL Server, MySQL, or CSV, Excel and Parquet files, by button or schedule
- **GitHub:** a new commit in a repository with PBIP projects updates the report
- **Your look:** your own logo, name and colour, light and dark

Your reports, their data and the accounts stay on your server. There is no cloud service behind it.

![A workspace with six reports, each shown as a stamp with a small picture](media/workspace.jpg)

The pictures show reports with invented data.

## Start with Docker

You need Git and Docker with Compose, and about 4 GB of free disk space.

```bash
git clone https://github.com/Mofaji/OpenPBI.git openpbi
cd openpbi
docker compose build
docker compose run --rm app npm run admin:create
docker compose up -d
```

The fourth command asks for the email address and password of the first administrator. Then open http://127.0.0.1:3000 and sign in.

No report at hand? This adds one with invented data to the workspace General:

```bash
docker compose run --rm app npm run demo
```

The address works on the same computer only. That is on purpose, because the connection is not encrypted.

## Set it up for a company

You need a computer or small server that stays on, a name for it such as `reports.example.com`, and ports 80 and 443 free. Nginx adds https and is included.

1. Put a certificate in `certs/openpbi.crt` and its key in `certs/openpbi.key`. To try it out, make one yourself, in Git Bash or a Linux or macOS terminal. Browsers will warn about it:

   ```bash
   mkdir -p certs
   MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=reports.example.com" \
     -addext "subjectAltName=DNS:reports.example.com" \
     -keyout certs/openpbi.key -out certs/openpbi.crt
   ```

2. Copy `.env.example` to `.env` and set the address people will type:

   ```
   PUBLIC_URL=https://reports.example.com
   ```

3. Start both:

   ```bash
   docker compose --profile nginx up -d
   ```

Sign-in works at the `PUBLIC_URL` address only. Ports 80 and 443 must be free.

Then, in the browser:

1. **Settings, Sign-up and email:** accept only invited people, and connect an email service if you want one.
2. **Workspaces:** make one, and select Import to upload a report or a whole PBIP folder.
3. **Settings, Row-level security:** put people in the roles of the report. Check a role with **View as**, above the report, and compare it with View as in Power BI Desktop.
4. **Share** the workspace or the report with the email addresses of your colleagues.
5. **Settings, Hosting** lists what is still to do.

## Everyday tasks

| Task | How |
|---|---|
| Publish a report | Open a workspace, Import |
| Publish from GitHub | Settings, GitHub. See [below](#publish-from-github) |
| Pass on a sign-up code, or send codes by email | Settings, Sign-up and email. See [below](#sign-up-and-email) |
| Refresh the data on a schedule | Settings, Data refresh |
| Your own logo, name and colour | Settings, Logo and name, and Settings, Theme |
| Refresh from a database on the same computer | Use `host.docker.internal` as the server name |
| Refresh from files | Put them in `files/`, or set `FILES_DIR` in `.env`. Enter the folder as `/files` |
| New administrator password | `docker compose run --rm app npm run admin:create`, then `docker compose restart app` |

## Publish from GitHub

1. In Power BI Desktop, save the report as a PBIP project and push it to a repository.
2. In OpenPBI, open Settings, GitHub, and enter the repository. A private one needs a fine-grained token that can only read that repository.

OpenPBI looks for a new commit every 5 minutes. Rows come from CSV, Excel or Parquet files in the repository, from a connection under Data refresh, or from the saved data of Desktop (`cache.abf`) when you commit it. A commit that cannot be read is not published, and the old version stays. A commit that could change who sees which rows waits for an administrator.

Protect the branch: whoever can push to it can change the report.

## Sign-up and email

1. A person opens your address, chooses Create an account, and enters a name, email address and password.
2. OpenPBI makes an 8-digit code, which works for 10 minutes. It proves that the address is theirs.
3. The person enters the code and is signed in. They see nothing until you share a workspace or report with their address. You can share before they have an account.

A forgotten password works the same way, with a new code.

**How the code reaches the person is your choice.**

*Without an email service.* This is how a new installation starts. The code appears for administrators under Settings, Sign-up and email, and you pass it on by phone or chat. Give it only to someone you know owns the address. This is enough for a small team.

*With an email service.* Choose one under Settings, Sign-up and email, and select **Test and save**. OpenPBI sends you a test email and saves the settings only if the service accepted it. From then on, codes and notices about shared reports go out by email.

| Service | Good for | What you need |
|---|---|---|
| Gmail | Starting out, no domain of your own | 2-Step Verification, then an [app password](https://myaccount.google.com/apppasswords). Your normal password does not work. About 500 emails a day |
| Brevo | A free service, 300 emails a day | A confirmed sender, and the login and SMTP key from [SMTP and API](https://app.brevo.com/settings/keys/smtp) |
| Resend | Sending from your own domain | The domain confirmed under [Domains](https://resend.com/domains), and an [API key](https://resend.com/api-keys) |
| Microsoft 365 | Companies that already allow it | A mailbox with SMTP AUTH switched on. Microsoft switches it off by default from the end of December 2026 |
| Another email server | Your company or web host | Server name, port, user name and password. Port 587 or 465 |

The page shows the steps for each service. The limits were checked in December 2026.

**Supabase is not needed.** Accounts are stored on your server. Supabase's built-in email sends only to members of your own Supabase project, so it would need one of the services above as well.

If no code arrives, look in the spam folder, then select Test and save again: the page shows what the email server answered. If you are the only administrator, email does not work and you forgot your password, set a new password with the command in the table above.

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

You need Node 22.12 or newer and Python 3.11.

```bash
npm ci
python -m venv .venv
.venv/bin/pip install -r extractor/requirements.txt    # Windows: .venv\Scripts\pip
npm run admin:create
npm run build
npm start
```

| Command | What it does |
|---|---|
| `npm run demo` | Adds a report with invented data |
| `npm run import -- "path/to/report.pbix"` | Publishes a file without the browser |
| `npm test` | Runs the tests |
| `npm run backup` | Copies accounts, reports and settings to a new folder in `OpenPBI-backups` in your home folder, also while the website runs. For another place: `npm run backup -- /path/to/folder` |

To restore, stop the website, remove the old `data` folder, and copy what is in the backup into the OpenPBI folder. Old backups stay until you delete them.

## What it does not do

- Edit reports. That stays in Power BI Desktop
- Run Power Query. Data refresh uses its own SQL queries
- DirectQuery, live connections, composite models, paginated reports, Copilot, Python and R visuals
- Models with calculation groups, when they come from GitHub
- Custom visuals that load something from another website, such as map tiles, and visuals from AppSource whose file is not in the report
- Files over 100 MB
- Make very complex measures quick. They run apart from the website, so other reports stay fast, but a visual that needs more than 60 seconds shows a message instead. Plan 4 GB of memory for reports like that

Known gaps in the drawing: maps have no street background, forecasts use an own calculation and can differ from Desktop by some percent, anomalies are left out, text that Microsoft's analysis writes in a smart narrative is replaced by a note, and bookmarks do not change filters.

## Security

Compare a report that uses row-level security with "View as" in Power BI Desktop before you share it. See [SECURITY.md](SECURITY.md) for how to report a problem.

Not tried yet: a private GitHub repository on github.com (the tests use a stand-in for it), and custom visuals in Firefox and Safari.

## How it works

The website is made with Next.js. A small Python program reads the PBIX file. The rows go into a [DuckDB](https://duckdb.org) file, and [dax-sql](https://www.npmjs.com/package/dax-sql) turns the DAX of the report into SQL. All of that runs on the server, and the browser gets only the answers for the visuals on the page. Accounts and settings are in SQLite. [THREAT-MODEL.md](THREAT-MODEL.md) describes what is protected from whom.

## Help and contributing

Found a problem, or does a visual look different from Desktop? Open an issue. For security problems, see [SECURITY.md](SECURITY.md). For changes to the code, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Copyright © 2026 Faizaan Fareed

OpenPBI is free software under the [GNU Affero General Public License](LICENSE), version 3 or later. In short: you may use it, also in a company, change it and pass it on. If you change it and let other people use it, also over a network, you have to offer them your changed source code under the same licence. The licence text decides, not this summary.

If your company needs other terms, ask for a commercial licence: contact@faizaan.me.

Parts by others are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

OpenPBI is an independent project. It is not made, approved or supported by Microsoft. Power BI is a trademark of the Microsoft group of companies.
