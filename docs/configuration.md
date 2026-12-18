# Configuration

```yaml
mail:
  host: "imap.example.com"
  port: 993
  username: "agent@example.com"
  password: ""                 # better: MAIL_PASSWORD
  folder: "INBOX"
  ssl_verify: true
  ignore_senders: []           # addresses, "@domain" or "user@" prefixes (or MAIL_IGNORE_SENDERS)
  smtp_host: ""                # empty: no replies
  smtp_port: 587
  smtp_secure: false
  approve_replies: false       # true: a reply goes out only once the owner approves it

email_assistant:
  enabled: true
```

Environment overrides: `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_IGNORE_SENDERS`,
`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`.

Both sections are described with JSON Schema (`configSection`): the CLI and the app edit them through the core's
API (`PUT /api/v1/config/mail`), validated, with the password masked. The action `check` (`POST
/api/v1/modules/imap/actions/check`) logs in to IMAP and SMTP with the saved section and counts the folder's
messages.

With `approve_replies: true` every reply waits for the owner's approval before it goes out: the request carries the
recipient, the text and the attachments' names, and is answered from the chat, `famulus requests answer` or the app.
A rejected (or skipped) reply is not sent and the email is marked `skipped` with the reason. Unanswered, a reply
waits for the core's `runs.approval_timeout_minutes` (0: until answered).

The module stays off while `mail.host` is empty. The email state lives in the agent's database
(`processed_emails`, in `DATA_DIR/famulus.db`): nothing to configure.

## Network

The module opens only the connections of its section, while `mail.host` is set: IMAP to `mail.host` to read the
mailbox, and SMTP to `mail.smtp_host` to reply (none when `smtp_host` is empty).
