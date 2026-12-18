# Development

```sh
npm install && npm run build
npm test                             # the email state on a real database, against the core in node_modules
```

`@duckpage/famulus` is a peer dependency: at runtime it is always the running core. For the build it is a development
dependency from npm. To build against a core you are changing, install it from a built checkout instead:

```sh
npm install --no-save ../famulus     # the core's checkout, built with npm run build
npm run build
```

There is no `package-lock.json`: a module is a library, and the project that uses it pins the versions.

## The table

`processed_emails` is declared with [Drizzle](https://orm.drizzle.team) in `src/schema.ts`. A change of the schema
comes with its migration, in the same pull request:

```sh
npm run db:generate <name>           # writes drizzle/<number>_<name>.sql
```

`drizzle/` ships in the package and the `famulus` field of `package.json` names it (`"migrations": "drizzle"`): the
core applies the migrations when the database starts, before `imap`, and records them in
`__migrations__duckpage_famulus_email`. A migration that was released is never edited; the next change is a new one.
Queries go through `ctx.db`, the core's Drizzle instance.

To try it, load the build from a core build with `modules:` in the config (or a project's `famulus.modules`), and
check that it starts. Changes to the email pipeline are tested end to end against a real model server and a test
mailbox, never a customer's.

## Release

A GitHub release publishes the package: [.github/workflows/release.yml](../.github/workflows/release.yml) runs
when a release is **published**, takes the version from the tag (`v0.2.0` → `0.2.0`), builds against
`@duckpage/famulus` from npm and publishes `@duckpage/famulus-email` with provenance. A *pre-release* goes to the
npm tag `next`.

- To release: *Releases → Draft a new release*, a new tag `v0.2.0` on `main`, the title `v0.2.0`, *Publish release*.
- Versions follow the core's minor. A minor release (`0.4.0`) comes out for the core and every official module
  together, right after the core: `famulus init` writes the official modules at the core's minor version (core
  `0.4.3` → `^0.4.0`). Patches (`0.4.x`) are released when this module changes, without waiting for the core.
  Nothing has to change on `main` first.
- Release the core first when this version needs a newer one, and wait a few minutes for npm to serve it: the build
  installs the core from npm.
- One-time setup: the secret `NPM_TOKEN`, an npm token that can publish to the `@duckpage` scope (see the core's
  [release guide](https://github.com/duckpage/famulus/blob/main/docs/release.md)).
