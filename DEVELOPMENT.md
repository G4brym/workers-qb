# Development

### Set up tools and environment

You need to have [Node.js](https://nodejs.org/en/download/) installed. Node includes npm as its default package manager.

Formatting and linting use [Biome](https://biomejs.dev/), which has [editor extensions](https://biomejs.dev/guides/editors/first-party-extensions/).

### Install dependencies

Install dependencies with npm:

```bash
npm i
```

### Write your code

Write your code in the **src** folder, and tests in the **tests** folder. Check the format and lint rules, fixing what can be fixed automatically, with:

```bash
npm run lint
```

### Test

Tests run with [Vitest](https://vitest.dev/) inside the Workers runtime, with local D1 databases and Durable Objects:

```bash
npm run test
```

The PostgreSQL tests are skipped unless `PG_URL` points to a database:

```bash
docker run -d --rm --name workers-qb-pg -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:5432:5432 postgres:18-alpine
PG_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm run test
```

### Build

Build the production files in the **dist** folder:

```bash
npm run build
```

It generates the ES module (**index.mjs**) and CommonJS (**index.cjs**) versions, each with its TypeScript declarations.

### Describe your change

Add a [changeset](https://changesets.dev/) with the release type and a description for the changelog:

```bash
npx changeset
```

### Try it before publishing

Run:

```bash
npm link
```

[npm link](https://docs.npmjs.com/cli/v6/commands/npm-link) will create a symlink in the global folder, which may be **{prefix}/lib/node_modules/workers-qb** or **C:\Users\<username>\AppData\Roaming\npm\node_modules\workers-qb**.

Create an empty folder elsewhere, you don't even need to `npm init` (to generate **package.json**). Open the folder with VS Code, open a terminal and just run:

```bash
npm link workers-qb
```

This will create a symbolic link from globally-installed workers-qb to **node_modules/** of the current folder.

You can then create a, for example, **testsql.ts** file with the content:

```ts
import { D1QB } from 'workers-qb'
const qb = new D1QB(env.DB)

console.log('Creating table...')
const created = await qb.createTable({
  tableName: 'testTable',
  schema: `
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL
    `,
  ifNotExists: true,
})
console.log(created)

console.log('Inserting rows...')
const inserted = await qb.insert({
  tableName: 'testTable',
  data: {
    name: 'my name',
  },
  returning: '*',
})
console.log(inserted)

console.log('Selecting rows...')
const selected = await qb.fetchAll({
  tableName: 'testTable',
})
console.log(selected)
```

If you don't see any linting errors in VS Code, if you put your mouse cursor over `D1QB` and see its type, then it's all good.

Whenever you want to uninstall the globally-installed workers-qb and remove the symlink in the global folder, run:

```bash
npm uninstall workers-qb -g
```
