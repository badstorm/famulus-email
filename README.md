# @duckpage/famulus-email

Email for [Famulus](https://github.com/duckpage/famulus) agents: a mailbox the agent reads, a run of the agent for
each email (in a workspace per sender, with the thread as a conversation), a reply from the same mailbox.

## Install

In a Famulus project:

```sh
npx famulus add @duckpage/famulus-email
```

Then fill the `mail:` section of the config and restart:

```yaml
mail:
  host: "imap.example.com"
  username: "agent@example.com"
  password: ""                 # better: MAIL_PASSWORD
  smtp_host: ""                # empty: no replies
```

It keeps the state of each email in a table of the agent's database, created by its own migration: nothing to
configure. It needs `@duckpage/famulus` 0.3.0 or later.

## Documentation

| | |
|---|---|
| [Usage](docs/usage.md) | what it adds, the default assistant, the `email.received` pipeline |
| [Configuration](docs/configuration.md) | every key and environment variable |
| [Development](docs/development.md) | build and try it from a core build |

## License

Apache-2.0 ([LICENSE](LICENSE)).
