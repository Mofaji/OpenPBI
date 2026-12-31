# Third-party notices

OpenPBI is licensed under the GNU Affero General Public License, version 3 or later. See [LICENSE](LICENSE). This file names the work of others that is part of this repository.

The packages that `npm ci`, `pip install` and the Docker build download keep their own licences. They come with each package.

DuckDB downloads its connectors for databases, Excel files and web addresses the first time they are used. They come from the makers of DuckDB, under the MIT licence. Only the one for SQL Server, [mssql](https://github.com/hugr-lab/mssql-extension), is made by other people, also under the MIT licence.

## Power BI base themes

`src/server/base-theme.json` and `src/server/base-theme-classic.json` hold default formatting for reports whose project does not bring its own base theme. They are shortened and changed copies of `Fluent2-CY26SU08.json` and `CY25SU12.json` from [microsoft/fabric-toolbox](https://github.com/microsoft/fabric-toolbox). The changed values were measured in Power BI Desktop. This does not mean that Microsoft endorses OpenPBI.

```
MIT License

Copyright (c) Microsoft Corporation.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE

```
