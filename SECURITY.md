# Security

Please do not open a public issue for a security problem. Use **Report a vulnerability** on the Security tab of this repository. Say which version you use and how to repeat the problem.

Only the newest version gets fixes.

When you run OpenPBI:

- Do not make port 3000 reachable from other computers. Use the included Nginx with a real certificate.
- Set sign-up to invited people only when the server can be reached from the internet.
- Give data refresh a database account that can only read.
- For GitHub, use a fine-grained token that can read one repository, and protect the branch. Whoever can push to it can change what people see. A commit waits for an administrator when it changes row-level security, or a table or calculated column in a report that has it, or when it brings a new query for a saved connection. Changed rows in a data file do not wait, also not in a table that the roles use.
- Put exactly one proxy in front that sets `X-Forwarded-For` to the address of the visitor, as the included Nginx does. The limits on sign-in count for each address.
- Custom visuals in a report bring their own JavaScript. OpenPBI runs it in a closed frame without access to the website or the network, but nobody checks what it draws. Keep the browsers up to date: Edge and Chrome were tested, Firefox and Safari were not.
- The data volume and its backups hold the reports, the accounts and the key for saved passwords.
- The SQL Server connection is encrypted, but the certificate of the server is not checked.
