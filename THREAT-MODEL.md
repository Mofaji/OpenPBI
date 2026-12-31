# Threat model: OpenPBI
<!-- threat-model-format: 1 -->

Draft. Statements marked `(assumed)` are not stated anywhere in the repository.

## System

OpenPBI is a self-hosted website (Next.js on Node) that publishes Power BI reports to people who have no Power BI licence.
An uploaded PBIX or PBIP file, or a commit on GitHub, becomes a report definition, a model and a DuckDB file with rows. The server turns DAX into SQL and sends only the answers to the browser.
One company runs one installation for its own people and guests; it is not a service for several companies `(assumed)`.
The operator runs it with Docker Compose. Port 3000 is published on 127.0.0.1 only. Other people come in through the included Nginx with https, and the site can then be reached from the internet.
Everything is one operating system user and one data volume: accounts, rows, saved passwords and the key that encrypts them.
Not shipped to users as a service: `tests/`, `scripts/check-*.mjs`, `scripts/demo.mjs`.

## Principals

- P1 Visitor: anyone who can reach the address, without an account. Controls: sign-in, sign-up and code requests, and their headers. Trusted for: nothing.
- P2 Member: a confirmed account. By default only people whom something was shared with can make one. An administrator can let anyone do it. Controls: every request body to the API, their own name. Trusted for: nothing until something is shared with them.
- P3 Viewer: a member with the viewer role on a report or workspace. Controls: page and visual names, filter values, data points and the picture of a report. Trusted for: reading the report, limited to the rows of their row-level security roles.
- P4 Editor: a member with the editor role. Controls: uploaded files, report names, sharing, who is in which role. Trusted for: all rows of the reports they edit. Not trusted for: other workspaces, administration, or other people's sessions.
- P5 Pusher: anyone who can push to a connected GitHub branch. Needs no OpenPBI account. Controls: report design, DAX, Power Query text, data files. Trusted for: what the report shows. Not trusted for: who sees which rows, also not through the rows of a list of email addresses.
- P6 Data author: someone who can write rows in a source database or file. Controls: cell values that people see, and what the browsers of editors read while they make the small picture of a report. Trusted for: nothing else `(assumed)`.
- P7 Administrator: controls accounts, connections, queries, the email server, repositories and the sign-up rule. Trusted for: everything inside the website.
- P8 Operator: controls the server, the volume, the environment and the certificate. Trusted for: everything.

## Assets

- A1 Rows of reports: business data. A leak between people of one report is as serious as a leak to a stranger.
- A2 Accounts and sessions: whoever has one reads what is shared with that address.
- A3 Saved credentials: database passwords, the email password, GitHub tokens, and `SESSION_SECRET`, which decrypts them.
- A4 Connected databases and files: they hold more than the reports show.
- A5 Correctness: people decide on the numbers, so a wrong or changed number is damage.
- A6 Availability of the website for all reports.
- A7 The server and the network around it.

## Wanted

- W1 A person sees rows, totals or pictures outside their row-level security roles. Where: S3, S4, S6. Why: it is the main promise to report owners `(assumed)`.
- W2 A person opens, changes or lists a report or workspace that was not shared with them. Where: S2, S3, S5. Why: A1 `(assumed)`.
- W3 Someone takes over an account, or confirms an address that is not theirs. Where: S1. Why: access is tied to the email address `(assumed)`.
- W4 A script in a report, a picture, a data value or a logo runs in another person's browser with that person's rights, or sends out what it sees. The code of a custom visual runs on purpose, but only closed off (S8). Where: S4, S5, S7, S8. Why: an administrator opens reports made by others `(assumed)`.
- W5 A file or a commit runs code on the server, writes outside its folder, or reads files of the server. Where: S5, S6. Why: A3, A7 `(assumed)`.
- W6 A pusher or editor uses a saved connection for something an administrator did not set up. Where: S6. Why: A4 `(assumed)`.
- W7 One person without administrator rights stops the website for everybody. Where: S1, S3, S5, S6. Why: A6 `(assumed)`.

## Not wanted

- N1 The certificate of a SQL Server is not checked.
  Reason: the extension for this version of DuckDB cannot do it, and the form says so. Source: `SECURITY.md`.
- N2 Reading the data volume or a backup reveals reports, accounts and saved passwords.
  Reason: the operator is trusted and has to protect both. Source: `SECURITY.md`.
- N3 Attacks that need port 3000 to be reachable from other computers.
  Reason: the operator is told not to do this, and Docker Compose does not do it. Source: `SECURITY.md`, `docker-compose.yml`.

- N4 An editor or pusher makes their own report slow, or impossible to draw, in the browser of its readers.
  Reason: they could also delete the report, and pages are drawn in the browser only, so the website and other reports go on `(assumed)`.
- N5 Many open reports use much memory of the server.
  Reason: the operator chooses how many reports there are `(assumed)`.
- N6 A custom visual shows wrong numbers, imitates another part of the report, or makes the page of its readers slow.
  Reason: an editor can do the same with the design of the report. The frame keeps the visual inside its own rectangle, and links ask first `(assumed)`.

## Validation

- V1 A finding names the principal, the request, file or commit they send, and each step to the operation with file and line `(assumed)`.
- V2 A row-level security finding shows two people in the same report and a row that one of them must not get. `tests/rls.test.mjs` has the setup.
- V3 An access finding goes through `src/server/library.mjs` as a person without the right. `tests/access.test.mjs` has the setup.
- V4 A GitHub finding uses the pretend GitHub of `tests/github.test.mjs`. It needs no network.
- V5 `npm test` runs all tests. They use temporary folders and never the real data.
- V6 A denial of service counts when one person without administrator rights causes it and other people notice it `(assumed)`.

## Surfaces

### S1 Accounts
- paths: `src/server/auth.mjs`, `src/server/session.js`, `src/server/mail.mjs`, `src/app/api/auth/**`, `src/app/api/account/**`, `src/app/login/**`, `scripts/create-admin.mjs`
- reached by: P1, P2
- input: email address, password, name, 8-digit code, forwarded client address
- invariants:
  - I1 Only the listed paths of the sign-in library can be reached. Enforced: `src/server/auth.mjs` `OPEN_PATHS`.
  - I2 A session counts only for a confirmed address and an account that is not switched off, and is read from the database on each request. An account that was switched off stays so when its address signs up again. Enforced: `src/server/session.js` `session`; `src/server/auth.mjs` `hooks.before`.
  - I3 Under the rule "invited", which is the default, an account is made only for an address that something was shared with. An address without an invitation gets the same answer, so nobody learns who was invited. Enforced: `src/server/auth.mjs` `databaseHooks.user.create`; `src/server/store.mjs` `signUpRule`.
  - I4 A code confirms an account only together with the password typed at its sign-up. Enforced: `src/server/auth.mjs` `hooks.before`, `pending`.
  - I5 Failed sign-ins and code requests are limited for each address and each client, and one client gets a limited number of codes for all addresses together. A stranger's failed attempts do not close sign-in for a browser that signed in before. Enforced: `src/server/auth.mjs` `stop`, `note`, `deviceOf`, `rateLimit`; `src/server/limits.mjs`.
- sinks: session creation, password change, email sending

### S2 Library and administration
- paths: `src/server/library.mjs`, `src/server/store.mjs`, `src/app/api/library/**`, `src/app/api/admin/**`, `src/app/api/brand/**`, `src/app/settings/**`, `src/app/w/**`, `src/app/shared/**`
- reached by: P2, P3, P4, P7
- input: identifiers, names, email addresses, roles, settings, the logo
- invariants:
  - I6 Every request that changes something comes from our own origin and a signed-in person. Enforced: `src/server/session.js` `guarded`.
  - I7 Every library action checks the right of the person on the target before it works. Enforced: `src/server/library.mjs` `ACTIONS`, `act`.
  - I8 Administrator pages and routes refuse everybody else. Enforced: `src/server/session.js` `guarded`, `src/app/settings/[[...tab]]/page.jsx` `Settings`.
  - I9 SQL statements get values only as parameters. Enforced: `src/server/store.mjs` `run`, `one`, `all`.
  - I10 Saved passwords and tokens are encrypted and never sent to the browser. Enforced: `src/server/store.mjs` `seal`; `src/server/refresh.mjs` `listSources`; `src/server/github.mjs` `listRepos`.
  - I53 Who shared something, changed a role or an account, or approved a change from GitHub is written to a log. Only administrators see it, and no action of the website changes an entry. It ends after a year. Enforced: `src/server/store.mjs` `log`.
  - I38 A person who is not an administrator sends at most 50 emails a day. Enforced: `src/server/library.mjs` `share`.
- sinks: access rows, role membership, settings, email to a chosen address

### S3 Questions to a report
- paths: `src/app/api/reports/[id]/query/**`, `src/server/body.mjs`, `src/server/limits.mjs`, `src/server/query.mjs`, `src/engine/engine.mjs`, `src/engine/pool.mjs`, `scripts/engine.mjs`, `scripts/warm.mjs`
- reached by: P3, P4
- input: page and visual names, field numbers, chosen values, "view as" roles
- invariants:
  - I11 The browser never sends a table, column, measure or DAX; names are looked up in the saved definition. Enforced: `src/app/api/reports/[id]/query/route.js` `Body`, `resolve`.
  - I12 Who asks comes from the session and our database, never from the request. Only an editor may use "view as". Enforced: `src/server/library.mjs` `openFor`.
  - I13 A model with roles gives no answer without a role. Enforced: `src/engine/engine.mjs` `as`.
  - I14 An answer is shared only between people with the same roles, and with the same person when any formula asks who is looking. Enforced: `src/server/query.mjs` `ask`; `src/engine/engine.mjs` `personal`.
  - I15 Chosen values become typed DAX literals. Enforced: `src/server/query.mjs` `daxLiteral`, `text`.
  - I16 The report database is read-only and cannot read other files or the network. Enforced: `src/engine/engine.mjs` `openReport`.
  - I17 A calculation is stopped after its time limit, outside the website process. Enforced: `src/engine/pool.mjs` `give`.
  - I39 One person never gets all calculation processes, and questions nobody waits for are dropped. Enforced: `src/engine/pool.mjs` `next`, `run`; `src/server/query.mjs` `ask`.
  - I42 A role filter that finds several values where it needs one gives that person an error and no rows, as Power BI does, also when it finds them only later because it asks for the time. Enforced: `src/engine/engine.mjs` `sound`.
  - I55 The answers that are kept for a report take a limited amount of memory and disk. Enforced: `src/server/query.mjs` `trim`, `loadAnswers`.
  - I58 The website works in one thread and one memory, and one person gets a limited part of both. A question has at most 500 KB, an answer 100 MB, and everything one person has under way 200 MB. Other people get a turn between the pieces of this work, and the pages of one person that hold the design of a report are made one after the other. Enforced: `src/server/body.mjs` `questionOf`; `src/server/limits.mjs` `holding`, `pause`, `afterSent`; `src/app/r/[id]/page.jsx`; `src/server/query.mjs` `queryVisual`; `scripts/engine.mjs` `work`.
  - I59 Putting a question together takes little time, however large the model or the design of the report is. Enforced: `src/server/query.mjs` `lookup`, `between`, `pickOf`, `formatValue`; `src/server/definition.mjs` `loadDefinition`, which limits the fields, filters and rules of a visual.
- sinks: DuckDB, the answer cache in memory and in `answers-*.jsonl`, worker processes
- known limits:
  - Somebody with an account who sends very many small requests, or opens very many pages at once, makes the website slower for everybody. `nginx.conf` sets no limit for one address, because a whole office can have the same one.

### S4 Viewer in the browser
- paths: `src/visuals/**`, `src/app/r/**`, `src/app/api/reports/[id]/resources/**`, `src/app/api/reports/[id]/cover/**`, `next.config.mjs`
- reached by: P3 as the victim; the content comes from P4, P5 and P6
- input: report design, Vega specifications, links, pictures, cell values
- invariants:
  - I18 Text from a report or its rows reaches the page only as React text, never as HTML. Enforced: `src/visuals/**`, which uses no raw HTML.
  - I19 Vega runs through its interpreter and cannot load or link to anything. Enforced: `src/visuals/Deneb.jsx` `nothing`, `expressionInterpreter`.
  - I20 Links open only for http, https and mailto. Enforced: `src/visuals/Basic.jsx` `SAFE`; `src/app/r/[id]/Report.jsx` `follow`.
  - I21 Pictures of a report and the logo are sent with a sandbox and without content sniffing. Enforced: `src/app/api/reports/[id]/resources/[name]/route.js`; `src/app/api/brand/route.js`.
  - I22 The small picture of a report with roles is shown only to people who can edit it. Enforced: `src/server/library.mjs` `coverFor`.
  - I40 Only an editor's browser can store that picture. Enforced: `src/server/library.mjs` `mayDraw`.
  - I56 That picture holds only files of its own report, whatever address a text, a link or a cell names. Enforced: `src/app/r/[id]/cover.js` `ownFiles`.
  - I41 An address in the rows is loaded as a picture only when the model marks the field as pictures. Enforced: `src/visuals/style.js` `pictureIn`; `src/server/definition.mjs` `isPicture`. A field that the author chose as the source of an icon or image counts as marked.
  - I43 A colour that comes from the rows is only a colour, so it cannot make a browser call another server. Enforced: `src/server/definition.mjs` `plain`; `src/visuals/style.js` `COLOR`, `fill`.
- sinks: page content, links, picture addresses

### S5 Uploaded files
- paths: `src/app/api/reports/route.js`, `src/app/post.js`, `src/server/reports.mjs`, `src/server/definition.mjs`, `extractor/**`, `scripts/import.mjs`
- reached by: P4
- input: PBIX and PBIP files of up to 100 MB
- invariants:
  - I23 Only an editor of the workspace can publish into it. Enforced: `src/app/api/reports/route.js` `POST`; `src/server/library.mjs` `place`.
  - I24 A file name from an upload or an archive cannot leave its folder. Enforced: `src/app/api/reports/route.js` `saveProject`; `extractor/extract.py` `unpack_report`, `find_project`; `src/server/definition.mjs` `loadResources`.
  - I25 The file is read in a separate process with a time limit and without the secrets of the website. Its unpacked size, the number of its files and the depth of its folders are limited, also when the file states them wrongly, and one person has one upload at a time. Enforced: `src/server/reports.mjs` `importReport`; `src/engine/pool.mjs` `ownEnv`; `extractor/extract.py` `unpack_report`, `open_data`; `src/server/body.mjs` `filesOf`; `src/app/api/reports/route.js` `POST`.
  - I57 In one workspace a name stands for one report, only editors of the workspace give names, and the new versions of one report are made one after the other. Nobody keeps a role in a report that they lost, and no share or role stays when a report is gone. Enforced: `src/server/library.mjs` `publish`, `place`, `alone`, `inItsWorkspace`, `forget`; `src/server/store.mjs` `report_gone`; `src/server/reports.mjs` `importReport`.
  - I26 A setting of a role, a relationship or a partition that OpenPBI does not know stops the import, and so does a relationship or a role with a table or column that is not in the model. Enforced: `extractor/extract.py` `build`; `src/engine/tmdl.mjs` `convert`, `setting`, `byName`.
  - I44 The words and names of roles, filters and relationships are read in any case, as Power BI does, so none is passed over. In a project with saved data, both must say the same. Enforced: `src/engine/tmdl.mjs` `spelled`, `convert`; `extractor/extract.py` `check_saved_data`.
  - I45 The design of a report is read outside the website process, with a time limit, and a design or a model over 20 MB is refused, also a design that its theme makes larger than 30 MB. Enforced: `scripts/engine.mjs` `design`; `scripts/project.mjs`; `src/server/definition.mjs` `weigh`; `extractor/extract.py` `MAX_MODEL`.
  - I27 A new version without a role that people are in does not go live, and a refused version stays open in no process. Enforced: `src/server/reports.mjs` `makeLive`; `scripts/engine.mjs` `work`.
- sinks: file writes, the Python and native PBIX parsers, DuckDB

### S6 GitHub and data refresh
- paths: `src/server/github.mjs`, `src/server/refresh.mjs`, `src/engine/sources.mjs`, `src/engine/recalc.mjs`, `src/engine/tmdl.mjs`, `scripts/refresh.mjs`, `scripts/project.mjs`, `src/app/api/github/**`, `src/app/api/refresh/**`, `src/instrumentation.js`
- reached by: P5, P6, P4 (start a refresh), P7
- input: the archive of a commit, Power Query text, queries, connection settings, rows
- invariants:
  - I28 On the website, only an administrator adds a connection, a query, a schedule or a repository. Enforced: `src/server/refresh.mjs` `ACTIONS`; `src/app/api/github/route.js`.
  - I29 A commit that changes a role waits for an administrator. In a model with roles, so does a change of a relationship, a table, the type of a column, a calculated column, a measure they use, or the language of the model. Enforced: `src/server/refresh.mjs` `publishNext`, `measuresBehind`.
  - I37 A new query for a saved connection that comes from a commit waits for an administrator. Enforced: `src/server/refresh.mjs` `publishNext`.
  - I54 Rows from a commit wait for an administrator when they changed in a column that decides who sees which rows: one that the filter of a role reads, or one on its way to the other tables. Until then that table keeps the rows from before. When OpenPBI cannot tell which columns decide, all of them count. Enforced: `src/engine/recalc.mjs` `deciding`; `scripts/refresh.mjs`, part 3; `src/server/refresh.mjs` `waitingRows`, `approveRows`.
  - I46 Reading the names, the formulas and the Power Query text of a commit or an upload takes a limited amount of work, also when they are made to take for ever. Power Query is read outside the website process, with a time limit, and rows that are typed into it have at most 20 MB. Enforced: `src/engine/pool.mjs` `readSources`; `src/engine/sources.mjs` `explain`, `LONG`, `known`, `typed`; `src/server/github.mjs` `projects`; `src/server/refresh.mjs` `measuresBehind`.
  - I60 Slow answers are calculated in advance for one report after the other. Enforced: `src/server/refresh.mjs` `prepare`.
  - I30 Links and unsafe names in an archive are left out, sizes and depths are limited, and a download that breaks off ends. Enforced: `src/server/github.mjs` `unpack`, `safe`.
  - I31 A file query reads only its one folder, and the folder of OpenPBI is refused. Enforced: `scripts/refresh.mjs` `lockTo`; `src/server/refresh.mjs` `checkFolder`.
  - I32 A saved password goes only to the server and user it was entered for. Enforced: `src/server/refresh.mjs` `saveSource`; `src/app/api/admin/route.js` `smtp`.
  - I33 No process that the website starts gets its secrets, and passwords are removed from the messages of the loader. Enforced: `src/engine/pool.mjs` `ownEnv`; `scripts/refresh.mjs` `clean`.
- sinks: queries on connected databases, file reads, outgoing requests, new report versions
- known limits:
  - These processes run as the same operating system user as the website. Code that takes over one of them can read the files of the volume (N2), although it does not find the secrets in its environment.
  - The connector for SQL Server is code of other people. DuckDB's makers do not check it, and it is downloaded at the first use.
  - One refresh or commit is worked on at a time, for at most 30 minutes. A slow one holds up the others that long. Reports that are open are not affected.

### S7 Build and hosting
- paths: `Dockerfile`, `docker-compose.yml`, `nginx.conf`, `.github/workflows/**`, `.dockerignore`, `package.json`, `package-lock.json`
- reached by: P1 through the network, P8
- input: requests, the build folder, packages
- invariants:
  - I34 The app runs without root and without extra privileges, and its port is published on 127.0.0.1 only. Enforced: `Dockerfile` `USER`; `docker-compose.yml` `ports`, `cap_drop`.
  - I35 Nginx replaces the forwarded address that a visitor sends. Enforced: `nginx.conf` `X-Forwarded-For`.
  - I36 Accounts, rows, certificates, settings files and packed copies of the project are not copied into the image. Enforced: `.dockerignore`.
- sinks: published ports, image layers

### S8 Custom visuals
- paths: `public/visual.html`, `src/visuals/Custom.jsx`, `src/visuals/dataview.js`, `src/app/api/reports/[id]/visuals/**`, `next.config.mjs` (headers of `/visual.html`), `src/app/r/[id]/cover.js`
- reached by: P3 as the victim; the code comes from P4 and P5, and nobody checks it
- input: JavaScript and CSS of any kind, and every message that this code sends to the website
- invariants:
  - I47 The code runs only in a frame with an origin of its own. It reaches no cookie, no storage, no other report and nothing of the page around it, also when somebody opens the address of the frame directly. Enforced: `src/visuals/Custom.jsx` `sandbox`; `next.config.mjs` `sandbox allow-scripts`.
  - I48 Nothing that the code was given leaves the browser. Enforced: `next.config.mjs`, the policy of `/visual.html` and `Connection-Allowlist`; `public/visual.html`, which removes WebRTC and every way to make a `link` or a frame, also with HTML in pieces; `src/visuals/Custom.jsx` `start`, which stops a visual that tried to leave.
  - I49 The code gets its own rows and the labels of its fields, never the name of a table or any DAX, and never rows outside the roles of the reader. Enforced: `src/visuals/dataview.js` `dataViewOf`; `src/server/query.mjs`, as for every visual.
  - I50 A message of the code can only choose, filter, show a tooltip or a menu, scale the page, or ask to open a link. Every value in it is checked, and text is shown as text. Enforced: `src/visuals/Custom.jsx` `hear`; `src/visuals/dataview.js` `pointsFrom`, `choiceFrom`.
  - I51 A link opens only for http and https, after the reader has seen the whole address and agreed. Enforced: `src/visuals/Custom.jsx` `hear`.
  - I52 The code of a visual is given only to people who can open the report, as text that no page runs by itself. Enforced: `src/app/api/reports/[id]/visuals/[guid]/route.js`.
- sinks: the frame, choices sent to the server, opened links, the small picture of a report
- known limits:
  - `Connection-Allowlist` is a new header. It was measured in Edge 159 and Chrome 156. A browser that does not know it may look up the name of a website, and connect to it, while a visual tries to leave its frame. No request is sent, but the names can carry data. Firefox and Safari were not tried.
  - A reader who agrees to open a link also sends what stands in its address.
  - The browser itself keeps the frame closed. A fault in the browser is outside this model.

## Global invariants

- G1 Answers and logs do not reveal internal errors or row values to people without the right. Enforced: `src/server/session.js` `guarded`; `src/app/api/reports/[id]/query/route.js` `POST`.
- G2 A report that a person may not open looks the same as one that does not exist. Enforced: `src/server/library.mjs` `openFor`.
- G4 Every route stops reading a request at its size limit, also when the request states no size. Enforced: `src/server/body.mjs` `bodyOf`.
- G3 The website does not start without an administrator and a session secret. Enforced: `next.config.mjs`.
