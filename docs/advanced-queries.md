# Advanced Queries

This section delves into advanced query building features of `workers-qb`, allowing you to construct complex and efficient database interactions.

## SQL Identifiers and Expressions

Table names, column names, aliases, index names, CTE names, join types, and ordering directions are validated before SQL is generated. Never pass request-controlled values directly into these structural options; map them to an allowlist of known identifiers.

Plain `groupBy`, `distinct`, and `returning` strings must be identifiers. Plain `orderBy` strings must be identifiers with an optional `ASC` or `DESC` direction, and join conditions must use simple identifier or numeric comparisons joined by `AND` or `OR`. Wrap more complex, trusted expressions in `Raw`.

For backward compatibility, `fields` accepts SQL expressions as strings and inserts them directly into the query. Field expressions must therefore be trusted, application-authored SQL. Use placeholders for dynamic values; passing `Raw` as a `WHERE` or `HAVING` parameter explicitly inlines trusted SQL instead:

```typescript
import { Raw } from 'workers-qb';

qb.select('orders')
  .fields(['customer_id', 'COUNT(*) AS order_count'])
  .where('created_at < ? AND status = ?', [new Raw('CURRENT_TIMESTAMP'), status])
  .groupBy('customer_id'); // status is bound; CURRENT_TIMESTAMP is inlined
```

`Raw` bypasses parameter binding and structural validation and must only contain trusted, application-authored SQL.

## Joins

`workers-qb` supports various types of SQL JOIN clauses to combine data from multiple tables.

### INNER JOIN

An INNER JOIN returns rows only when there is a match in both tables based on the join condition.

```typescript
import { D1QB } from 'workers-qb';

// Define your database schema
type Schema = {
  users: {
    id: number;
    name: string;
    role_id: number;
  };
  roles: {
    id: number;
    name: string;
  };
};

const qb = new D1QB<Schema>(env.DB);

// For JOIN queries with custom field aliases, use explicit generic type
type UserWithRole = {
  userName: string;
  roleName: string;
};

const usersWithRoles = await qb.fetchAll<UserWithRole>({
  tableName: 'users',
  fields: ['users.name AS userName', 'roles.name AS roleName'],
  join: {
    type: 'INNER',
    table: 'roles',
    on: 'users.role_id = roles.id',
  },
}).execute();

console.log('Users with roles:', usersWithRoles.results);
```

### LEFT JOIN

A LEFT JOIN (or LEFT OUTER JOIN) returns all rows from the left table and the matching rows from the right table. If there's no match in the right table, columns from the right table will contain `NULL` values.

```typescript
import { D1QB } from 'workers-qb';

type Schema = {
  users: { id: number; name: string; role_id: number };
  roles: { id: number; name: string };
};

const qb = new D1QB<Schema>(env.DB);

type UserWithOptionalRole = {
  userName: string;
  roleName: string | null; // Role can be null if no match
};

const usersWithOptionalRoles = await qb.fetchAll<UserWithOptionalRole>({
  tableName: 'users',
  fields: ['users.name AS userName', 'roles.name AS roleName'],
  join: {
    type: 'LEFT',
    table: 'roles',
    on: 'users.role_id = roles.id',
  },
}).execute();

console.log('Users with optional roles:', usersWithOptionalRoles.results);
```

### CROSS JOIN

A CROSS JOIN returns the Cartesian product of rows from the tables in the join. It combines each row from the first table with each row from the second table. **Use CROSS JOIN with caution, as it can result in very large result sets.**

```typescript
import { D1QB } from 'workers-qb';

type Schema = {
  users: { id: number; name: string };
  products: { id: number; name: string };
};

const qb = new D1QB<Schema>(env.DB);

type UserAndProduct = {
  userName: string;
  productName: string;
};

const userProductCombinations = await qb.fetchAll<UserAndProduct>({
  tableName: 'users',
  fields: ['users.name AS userName', 'products.name AS productName'],
  join: {
    type: 'CROSS',
    table: 'products',
    on: '1=1', // Condition is usually '1=1' for CROSS JOIN
  },
}).execute();

console.log('User and product combinations:', userProductCombinations.results);
```

## Subqueries

`workers-qb` supports using subqueries within your `WHERE`, `HAVING` and `JOIN` clauses, allowing for more complex and powerful queries.

### `IN` with a Subquery

Use a subquery to filter results based on a dynamic set of values.

#### Using a `SelectBuilder` instance

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

// Subquery: Get IDs of all active projects
const activeProjectsSubquery = qb
  .select('projects')
  .fields('id')
  .where('status = ?', 'active');

// Main query: Get tasks that belong to active projects
const tasksInActiveProjects = await qb
  .select('tasks')
  .where('project_id IN ?', activeProjectsSubquery)
  .execute();

console.log(tasksInActiveProjects.results);
// SQL: SELECT * FROM tasks WHERE project_id IN (SELECT id FROM projects WHERE status = 'active')
```

### `EXISTS` with a Subquery

Check for the existence of rows in a subquery. This is useful for conditional filtering.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

// Subquery: Check if a user has the 'edit' permission for a document
const hasEditPermissionSubquery = qb
  .select('permissions')
  .where('user_id = ?', 100)
  .where('action = ?', 'edit');

// Main query: Select documents where the user has 'edit' permission
const editableDocuments = await qb
  .select('documents')
  .where('EXISTS ?', hasEditPermissionSubquery)
  .execute();

console.log(editableDocuments.results);
// SQL: SELECT * FROM documents WHERE EXISTS (SELECT * FROM permissions WHERE user_id = 100 AND action = 'edit')
```

### Scalar Subquery

Use a subquery that returns a single value (a scalar) to compare against a column.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

// Subquery: Get the default role ID from a settings table
const defaultRoleSubquery = qb
  .select('settings')
  .fields('value')
  .where('key = ?', 'default_role')
  .limit(1);

// Main query: Find all users who have the default role
const usersWithDefaultRole = await qb
  .select('users')
  .where('role_id = ?', defaultRoleSubquery)
  .execute();

console.log(usersWithDefaultRole.results);
// SQL: SELECT * FROM users WHERE role_id = (SELECT value FROM settings WHERE key = 'default_role' LIMIT 1)
```

### Subqueries in `HAVING` Clauses

You can also use subqueries within a `HAVING` clause to filter grouped results.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

// Subquery: Get IDs of customers with total order value over 1000
const highValueCustomersSubquery = qb
  .select('orders')
  .fields('customer_id')
  .groupBy('customer_id')
  .having('SUM(total) > ?', 1000);

// Main query: Get customer details for high-value customers
const customerDetails = await qb
  .select('customers')
  .fields(['id', 'name'])
  .having('id IN ?', highValueCustomersSubquery)
  .execute();

console.log(customerDetails.results);
// SQL: SELECT id, name FROM customers HAVING id IN (SELECT customer_id FROM orders GROUP BY customer_id HAVING SUM(total) > 1000)
```

### Subqueries in `JOIN` Clauses

You can use a subquery as a derived table in a `JOIN` clause. This is useful for complex aggregations or when you need to join against a pre-filtered or pre-aggregated set of data.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

// Main query: Get customer details along with their total order count
const customerOrderCounts = await qb
  .select('customers')
  .fields(['customers.name', 'oc.order_count'])
  .join({
    table: (qb) =>
      qb
        .select('orders')
        .fields(['customer_id', 'COUNT(id) as order_count'])
        .groupBy('customer_id'),
    alias: 'oc',
    on: 'customers.id = oc.customer_id',
  })
  .execute();

console.log(customerOrderCounts.results);
// SQL: SELECT customers.name, oc.order_count FROM customers JOIN (SELECT customer_id, COUNT(id) as order_count FROM orders GROUP BY customer_id) AS oc ON customers.id = oc.customer_id
```

## Modular Select Queries

`workers-qb` provides a modular `select()` builder for constructing SELECT queries in a chainable and readable manner.

### Introduction to SelectBuilder

The `select()` method initiates a `SelectBuilder` instance, allowing you to progressively build your SELECT query by chaining methods.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

const selectBuilder = qb.select('users'); // Start building a select query on 'users' table
```

### Chaining Methods

You can chain various methods on the `SelectBuilder` to define different parts of your query:

*   `.fields()`: Specify the columns to select.
*   `.where()`: Add WHERE conditions.
*   `.join()`: Add JOIN clauses.
*   `.groupBy()`: Add GROUP BY clause.
*   `.having()`: Add HAVING clause.
*   `.orderBy()`: Add ORDER BY clause.
*   `.limit()`: Add LIMIT clause.
*   `.offset()`: Add OFFSET clause.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

type UserInfo = {
  name: string;
  email: string;
  roleName: string;
};

const usersInfo = await qb.select<UserInfo>('users')
  .fields(['users.name', 'users.email', 'roles.name AS roleName'])
  .join({
    type: 'LEFT',
    table: 'roles',
    on: 'users.role_id = roles.id',
  })
  .where('users.is_active = ?', true)
  .orderBy('users.name ASC')
  .limit(10)
  .execute();

console.log('Users info:', usersInfo.results);
```

### Executing Queries

The `SelectBuilder` provides methods to execute the built query and retrieve results:

*   `.execute()`: Executes the query and returns `ArrayResult` or `OneResult` based on the nature of the constructed query (e.g., if `.limit(1)` is used, it might behave like `fetchOne`).
*   `.all()`: Explicitly executes as `fetchAll` and returns `ArrayResult`.
*   `.one()`: Explicitly executes as `fetchOne` and returns `OneResult`.
*   `.count()`: Counts the rows that the query returns, ignoring limit, offset and orderBy, and returns `CountResult`. With `groupBy`, `distinct`, set operations or expressions in `fields`, it counts the resulting rows, so an aggregate without `groupBy` counts as one.
*   `.getQueryAll()`: Returns the `Query` object for the SELECT query (useful for batch operations).
*   `.getQueryOne()`: Returns the `Query` object for a single-row SELECT query.
*   `.getOptions()`: Returns the current query builder options object.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

const activeUserCount = await qb.select('users')
  .where('is_active = ?', true)
  .count(); // Executes COUNT(*) query

console.log('Active user count:', activeUserCount.results?.total);

const firstActiveUser = await qb.select<UserInfo>('users')
  .where('is_active = ?', true)
  .orderBy('name ASC')
  .limit(1)
  .one(); // Executes fetchOne query

console.log('First active user:', firstActiveUser.results);
```

## Where Clauses

`workers-qb` provides flexible ways to define WHERE conditions.

### String Conditions

You can use a simple string to define your WHERE clause. Use `?` placeholders for parameterized queries to prevent SQL injection.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

const usersByName = await qb.fetchAll({
  tableName: 'users',
  where: 'name LIKE ?', // String condition
  params: 'J%',
}).execute();

console.log('Users starting with "J":', usersByName.results);
```

### Object Conditions

For more structured conditions, you can use an object with `conditions` and `params` properties. `conditions` can be a string or an array of strings (joined by `AND`).

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

const usersByRoleAndActive = await qb.fetchAll({
  tableName: 'users',
  where: {
    conditions: [
      'role_id = ?',
      'is_active = ?',
    ], // Array of conditions, joined by AND
    params: [2, true], // Parameters for each condition
  },
}).execute();

console.log('Active users in role 2:', usersByRoleAndActive.results);
```

### Numbered Parameters

Use `?1`, `?2`... to repeat a value. The numbers are shared by all the `.where()` calls of a query, so each one takes a parameter only the first time it's used:

```typescript
const user = await qb.select('users')
  .where('created_by = ?1 OR updated_by = ?1', userId)
  .where('approved_by <> ?1')
  .execute();
```

In a list of parameters, `?1` is the first one, `?2` the second, and so on, regardless of where they appear. If you mix them with `?`, each `?` takes the parameter at its position, and the numbers share the remaining ones in ascending order.

### `whereIn` Clause

The `whereIn` method provides a convenient way to filter records based on a set of values for a specific column or columns.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

const usersInSpecificRoles = await qb.select('users')
  .whereIn('role_id', [1, 2, 3]) // Filter users with role_id in [1, 2, 3]
  .execute();

console.log('Users in roles 1, 2, or 3:', usersInSpecificRoles.results);

const usersInSpecificRolesMultipleColumns = await qb.select('users')
  .whereIn(['role_id', 'department_id'], [[1, 101], [2, 102]]) // Filter users with (role_id, department_id) in [(1, 101), (2, 102)]
  .execute();

console.log('Users in specific role and department combinations:', usersInSpecificRolesMultipleColumns.results);
```

An empty list of values matches no rows. To skip the filter instead, use `.when(roleIds.length, (q) => q.whereIn('role_id', roleIds))`.

## WHERE Convenience Methods

The `SelectBuilder` provides convenience methods for common WHERE clause patterns, wrapping the underlying `.where()` method for a cleaner API.

### Conditional Queries with `.when()`

The `.when()` method conditionally applies a callback to the builder only if the condition is truthy. This keeps your fluent chain intact without breaking into if/else blocks.

```typescript
const nameFilter = request.query.name // might be undefined
const roleFilter = request.query.role

const users = await qb.select('users')
  .where('active = ?', true)
  .when(nameFilter, q => q.whereLike('name', `%${nameFilter}%`))
  .when(roleFilter, q => q.where('role = ?', roleFilter))
  .execute()
```

An optional third argument `otherwise` is applied when the condition is falsy, enabling inline if/else logic within the chain:

```typescript
const inStock = request.query.inStock === 'true'

const products = await qb.select('products')
  .when(
    inStock,
    q => q.where('stock > ?', 0),   // truthy branch
    q => q.where('stock = ?', 0)    // falsy branch
  )
  .execute()
```

### NULL Checks: `.whereNull()` / `.whereNotNull()`

```typescript
// Find soft-deleted records
const deleted = await qb.select('users')
  .whereNotNull('deleted_at')
  .execute()

// Find records without a value
const unverified = await qb.select('users')
  .whereNull('email_verified_at')
  .execute()
```

### Range Queries: `.whereBetween()` / `.whereNotBetween()`

```typescript
// Products in a price range
const products = await qb.select('products')
  .whereBetween('price', [10, 100])
  .execute()

// Exclude a date range
const users = await qb.select('users')
  .whereNotBetween('created_at', ['2024-01-01', '2024-06-30'])
  .execute()
```

### Pattern Matching: `.whereLike()` / `.whereNotLike()`

The pattern is passed as a parameterized value (not interpolated), preventing SQL injection.

```typescript
// Search by name pattern
const users = await qb.select('users')
  .whereLike('name', '%john%')
  .execute()

// Exclude spam emails
const users = await qb.select('users')
  .whereNotLike('email', '%@spam.com')
  .execute()
```

### Exclusion Lists: `.whereNotIn()`

The inverse of `.whereIn()`, filtering out rows where a column matches any value in the list.

```typescript
// Exclude specific statuses
const users = await qb.select('users')
  .whereNotIn('status', ['banned', 'suspended'])
  .execute()

// Multi-column NOT IN
const users = await qb.select('users')
  .whereNotIn(['role', 'department'], [['admin', 'IT'], ['manager', 'HR']])
  .execute()
```

An empty list of values excludes no rows.

### OR Conditions: `.orWhere()`

The `.orWhere()` method adds an OR condition to your query. When called after one or more `.where()` calls, all previous conditions are grouped together and ORed with the new condition. When called with no prior where conditions, it behaves identically to `.where()`.

```typescript
// Simple OR condition
const users = await qb.select('users')
  .where('status = ?', 'active')
  .orWhere('status = ?', 'pending')
  .execute()
// SQL: SELECT * FROM users WHERE (status = ?) OR (status = ?)

// Multiple prior where conditions are grouped before ORing
const users = await qb.select('users')
  .where('tenant_id = ?', 1)
  .where('status = ?', 'active')
  .orWhere('role = ?', 'superadmin')
  .execute()
// SQL: SELECT * FROM users WHERE ((tenant_id = ?) AND (status = ?)) OR (role = ?)

// A .where() after .orWhere() is ANDed as an independent condition
const users = await qb.select('users')
  .where('status = ?', 'active')
  .orWhere('status = ?', 'pending')
  .where('tenant_id = ?', 42)
  .execute()
// SQL: SELECT * FROM users WHERE ((status = ?) OR (status = ?)) AND (tenant_id = ?)
```

Subquery placeholders and parameter validation (`ParameterMismatchError`) are fully supported in `.orWhere()`, matching the behaviour of `.where()`.

### OR NULL Checks: `.orWhereNull()` / `.orWhereNotNull()`

The OR companions to `.whereNull()` and `.whereNotNull()`. When called after existing conditions, the result is ORed with the accumulated WHERE clause. When called with no prior conditions, they behave identically to `.whereNull()` / `.whereNotNull()`.

```typescript
// OR with a prior condition
const users = await qb.select('users')
  .where('active = ?', true)
  .orWhereNull('deleted_at')
  .execute()
// SQL: SELECT * FROM users WHERE (active = ?) OR (deleted_at IS NULL)

// Combining NULL checks with OR
const users = await qb.select('users')
  .whereNull('deleted_at')
  .orWhereNotNull('verified_at')
  .execute()
// SQL: SELECT * FROM users WHERE (deleted_at IS NULL) OR (verified_at IS NOT NULL)

// No prior where — behaves like whereNull
const users = await qb.select('users')
  .orWhereNull('deleted_at')
  .execute()
// SQL: SELECT * FROM users WHERE deleted_at IS NULL
```

### OR Range Queries: `.orWhereBetween()` / `.orWhereNotBetween()`

The OR companions to `.whereBetween()` and `.whereNotBetween()`. Parameters are fully parameterized, preventing SQL injection.

```typescript
// Featured products OR products in a price range
const products = await qb.select('products')
  .where('featured = ?', true)
  .orWhereBetween('price', [10, 100])
  .execute()
// SQL: SELECT * FROM products WHERE (featured = ?) OR (price BETWEEN ? AND ?)

// Active products OR products outside a price range
const products = await qb.select('products')
  .where('active = ?', true)
  .orWhereNotBetween('price', [10, 100])
  .execute()
// SQL: SELECT * FROM products WHERE (active = ?) OR (price NOT BETWEEN ? AND ?)

// No prior where — behaves like whereBetween
const products = await qb.select('products')
  .orWhereBetween('price', [10, 100])
  .execute()
// SQL: SELECT * FROM products WHERE price BETWEEN ? AND ?
```

### OR Pattern Matching: `.orWhereLike()` / `.orWhereNotLike()`

The OR companions to `.whereLike()` and `.whereNotLike()`. The pattern is passed as a parameterized value (not interpolated), preventing SQL injection.

```typescript
// Match name or email with a pattern
const users = await qb.select('users')
  .whereLike('name', '%john%')
  .orWhereLike('email', '%john%')
  .execute()
// SQL: SELECT * FROM users WHERE (name LIKE ?) OR (email LIKE ?)

// Active users or users without spam emails
const users = await qb.select('users')
  .where('active = ?', true)
  .orWhereNotLike('email', '%@spam.com')
  .execute()
// SQL: SELECT * FROM users WHERE (active = ?) OR (email NOT LIKE ?)

// No prior where — behaves like whereLike
const users = await qb.select('users')
  .orWhereLike('name', '%alice%')
  .execute()
// SQL: SELECT * FROM users WHERE name LIKE ?
```

## Group By and Having

### Group By Clause

Use the `groupBy` method to group rows with the same values in one or more columns into summary rows.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

type RoleUserCount = {
  roleName: string;
  userCount: number;
};

const userCountsByRole = await qb.fetchAll<RoleUserCount>({
  tableName: 'users',
  fields: ['roles.name AS roleName', 'COUNT(users.id) AS userCount'],
  join: {
    type: 'INNER',
    table: 'roles',
    on: 'users.role_id = roles.id',
  },
  groupBy: 'roles.name', // Group by role name
}).execute();

console.log('User counts by role:', userCountsByRole.results);
```

### Having Clause

The `having` method filters groups based on aggregate functions, similar to WHERE but for grouped rows.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

type RoleUserCount = {
  roleName: string;
  userCount: number;
};

const rolesWithMoreThan5Users = await qb.fetchAll<RoleUserCount>({
  tableName: 'users',
  fields: ['roles.name AS roleName', 'COUNT(users.id) AS userCount'],
  join: {
    type: 'INNER',
    table: 'roles',
    on: 'users.role_id = roles.id',
  },
  groupBy: 'roles.name',
  having: 'COUNT(users.id) > 5', // Filter groups with user count greater than 5
}).execute();

console.log('Roles with more than 5 users:', rolesWithMoreThan5Users.results);
```

## Order By

`orderBy` is SQL structure and cannot be represented by a bound value. `workers-qb` validates plain strings as a column identifier with an optional `ASC` or `DESC` direction before inserting them into the query. Use an application allowlist when selecting a sort column from request input.

### Simple Order By

Use the `orderBy` method to sort the result set by one or more columns. By default, it sorts in ascending order (ASC).

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

type User = {
  id: number;
  name: string;
  email: string;
};

const usersOrderedByName = await qb.fetchAll<User>({
  tableName: 'users',
  orderBy: 'name', // Order by name in ascending order
}).execute();

console.log('Users ordered by name:', usersOrderedByName.results);
```

### Order By with Direction (ASC/DESC)

Specify the sorting direction (ASC for ascending, DESC for descending) for each column.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

const usersOrderedByNameDesc = await qb.fetchAll<User>({
  tableName: 'users',
  orderBy: { name: 'DESC' }, // Order by name in descending order
}).execute();

console.log('Users ordered by name (descending):', usersOrderedByNameDesc.results);
```

### Multiple Order By

Order by multiple columns by providing an array or an object to `orderBy`.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

const usersOrderedByRoleNameAndName = await qb.fetchAll<User>({
  tableName: 'users',
  orderBy: [
    { role_id: 'ASC' }, // Order by role_id ascending first
    'name DESC',      // Then by name descending
  ],
}).execute();

console.log('Users ordered by role and name:', usersOrderedByRoleNameAndName.results);
```

For a trusted SQL ordering expression, use `Raw` explicitly:

```typescript
import { Raw } from 'workers-qb';

const randomUser = await qb.fetchOne<User>({
  tableName: 'users',
  orderBy: new Raw('RANDOM()'),
}).execute();
```

Never construct `Raw` from request-controlled input.

## Limit and Offset

### Limit Clause

Use the `limit` method to restrict the number of rows returned by the query.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

type User = {
  id: number;
  name: string;
  email: string;
};

const first5Users = await qb.fetchAll<User>({
  tableName: 'users',
  limit: 5, // Limit results to 5 rows
}).execute();

console.log('First 5 users:', first5Users.results);
```

### Offset Clause

Use the `offset` method to skip a certain number of rows before starting to return the result set. Useful for pagination.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

type User = {
  id: number;
  name: string;
  email: string;
};

const usersPage2 = await qb.fetchAll<User>({
  tableName: 'users',
  limit: 10, // Page size of 10
  offset: 10, // Skip first 10 rows to get page 2
}).execute();

console.log('Users page 2:', usersPage2.results);
```

## Lazy Execution

Lazy execution allows you to iterate over query results one row at a time without loading the entire dataset into memory. This is particularly useful when working with large datasets or when you need to process results incrementally.

### Enabling Lazy Execution

To enable lazy execution, set `lazy: true` in your `fetchAll` call:

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

type User = {
  id: number;
  name: string;
  email: string;
};

// Async database (D1, PostgreSQL) - returns AsyncIterable
const lazyResult = await qb.fetchAll<User>({
  tableName: 'users',
  lazy: true,
}).execute();

// Iterate over results one at a time
if (lazyResult.results) {
  for await (const user of lazyResult.results) {
    console.log('Processing user:', user.name);
    // Process each user without loading all into memory
  }
}
```

### Lazy Execution with SelectBuilder

You can also enable lazy execution when using the SelectBuilder by passing `{ lazy: true }` to `.execute()`:

```typescript
const lazyUsers = await qb.select<User>('users')
  .where('is_active = ?', true)
  .execute({ lazy: true });

if (lazyUsers.results) {
  for await (const user of lazyUsers.results) {
    console.log('Active user:', user.name);
  }
}
```

### Async vs Sync Lazy Execution

The return type of lazy execution depends on the database type:

| Database | Return Type | Iteration |
|----------|-------------|-----------|
| D1QB (Cloudflare D1) | `AsyncIterable<T>` | `for await...of` |
| PGQB (PostgreSQL) | `AsyncIterable<T>` | `for await...of` |
| DOQB (Durable Objects) | `Iterable<T>` | `for...of` (synchronous) |

**Example for Durable Objects (synchronous):**

```typescript
import { DOQB } from 'workers-qb';

// Inside a Durable Object class
const lazyResult = this.qb.fetchAll<User>({
  tableName: 'users',
  lazy: true,
}).execute(); // No await - DOQB is synchronous

if (lazyResult.results) {
  for (const user of lazyResult.results) { // Regular for...of, not for await
    console.log('Processing user:', user.name);
  }
}
```

## Raw Queries

For scenarios where you need to execute highly specific or complex SQL queries that are not easily constructed using the builder methods, `workers-qb` allows you to execute raw SQL queries.

### Executing Raw SQL Queries

Use the `raw` method to execute a raw SQL query string. You can provide parameterized arguments as an array.

```typescript
import { D1QB } from 'workers-qb';

// ... (D1QB initialization) ...

const tableName = 'users';
const columnName = 'email';

const rawQueryResults = await qb.raw({
  query: `SELECT COUNT(*) AS userCount FROM ${tableName} WHERE LENGTH(${columnName}) > ?`,
  args: [10], // Parameter for minimum email length
}).execute();

console.log('Raw query results:', rawQueryResults.results);
```

### Fetching Results from Raw Queries

When using `raw`, you can specify the `fetchType` to indicate whether you expect to fetch one row or multiple rows. If you don't specify `fetchType`, the query will be executed without fetching results (useful for `INSERT`, `UPDATE`, `DELETE` raw queries).

**FetchType Options:**

| Value | Description |
|-------|-------------|
| `'ALL'` | Fetch multiple rows (returns an array) |
| `'ONE'` | Fetch a single row (returns an object or null) |
| (omitted) | Execute without fetching (for INSERT/UPDATE/DELETE) |

You can use either string literals (`'ALL'`, `'ONE'`) or import the `FetchTypes` enum for type safety:

```typescript
import { D1QB, FetchTypes } from 'workers-qb';

// ... (D1QB initialization) ...

type User = {
  id: number;
  name: string;
  email: string;
};

// Using string literal
const rawUsers = await qb.raw<User>({
  query: 'SELECT id, name, email FROM users WHERE is_active = ?',
  args: [true],
  fetchType: 'ALL', // String literal works
}).execute();

console.log('Raw users:', rawUsers.results);

// Using FetchTypes enum (recommended for type safety)
const rawSingleUser = await qb.raw<User>({
  query: 'SELECT id, name, email FROM users WHERE email = ?',
  args: ['john.doe@example.com'],
  fetchType: FetchTypes.ONE, // Enum value
}).execute();

console.log('Raw single user:', rawSingleUser.results);
```

## DISTINCT Selection

Use the `distinct()` method to remove duplicate rows from your query results.

### Simple DISTINCT

```typescript
import { D1QB } from 'workers-qb';

const qb = new D1QB(env.DB);

// SELECT DISTINCT * FROM users
const uniqueUsers = await qb.select('users')
  .distinct()
  .execute();

// SELECT DISTINCT name, email FROM users
const uniqueUserInfo = await qb.select('users')
  .distinct()
  .fields(['name', 'email'])
  .execute();
```

### DISTINCT ON (PostgreSQL)

PostgreSQL supports `DISTINCT ON` to select distinct rows based on specific columns:

```typescript
import { PGQB } from 'workers-qb';

const qb = new PGQB(client);

// SELECT DISTINCT ON (department) department, name FROM users ORDER BY department
const firstUserPerDept = await qb.select('users')
  .distinct(['department'])
  .fields(['department', 'name'])
  .orderBy('department')
  .execute();
```

## Additional JOIN Types

In addition to INNER, LEFT, and CROSS joins, `workers-qb` supports RIGHT, FULL, and NATURAL joins.

### RIGHT JOIN

A RIGHT JOIN returns all rows from the right table and matching rows from the left table:

```typescript
const result = await qb.select('orders')
  .rightJoin({ table: 'users', on: 'orders.user_id = users.id' })
  .execute();
```

### FULL OUTER JOIN

A FULL JOIN returns all rows when there's a match in either table:

```typescript
const result = await qb.select('users')
  .fullJoin({ table: 'profiles', on: 'users.id = profiles.user_id' })
  .execute();
```

### NATURAL JOIN

A NATURAL JOIN automatically joins tables based on columns with the same name:

```typescript
const result = await qb.select('users')
  .naturalJoin('profiles')
  .execute();
```

## Set Operations (UNION, INTERSECT, EXCEPT)

Combine results from multiple queries using set operations.

### UNION

Combine results from two queries, removing duplicates:

```typescript
const result = await qb.select('active_users')
  .fields(['id', 'name'])
  .union(qb.select('archived_users').fields(['id', 'name']))
  .execute();
```

### UNION ALL

Combine results while keeping duplicates:

```typescript
const result = await qb.select('table1')
  .fields(['id'])
  .unionAll(qb.select('table2').fields(['id']))
  .execute();
```

### INTERSECT

Return only rows that appear in both queries:

```typescript
const result = await qb.select('users')
  .fields(['id'])
  .intersect(qb.select('admins').fields(['user_id']))
  .execute();
```

### EXCEPT

Return rows from the first query that don't appear in the second:

```typescript
const result = await qb.select('all_users')
  .fields(['id'])
  .except(qb.select('blocked_users').fields(['user_id']))
  .execute();
```

### Chaining Set Operations

You can chain multiple set operations and add ORDER BY to the final result:

```typescript
const result = await qb.select('table1')
  .fields(['id', 'name'])
  .union(qb.select('table2').fields(['id', 'name']))
  .union(qb.select('table3').fields(['id', 'name']))
  .orderBy({ name: 'ASC' })
  .execute();
```

## Common Table Expressions (CTEs)

CTEs allow you to define named temporary result sets using the `WITH` clause.

### Simple CTE

```typescript
const result = await qb.select('orders')
  .with('active_users', qb.select('users').where('status = ?', 'active'))
  .join({ table: 'active_users', on: 'orders.user_id = active_users.id' })
  .execute();

// SQL: WITH active_users AS (SELECT * FROM users WHERE status = 'active')
//      SELECT * FROM orders JOIN active_users ON orders.user_id = active_users.id
```

### Multiple CTEs

```typescript
const result = await qb.select('combined')
  .with('recent_orders', qb.select('orders').where('created_at > ?', lastWeek))
  .with('active_users', qb.select('users').where('status = ?', 'active'))
  .execute();
```

### CTE with Column Names

```typescript
const result = await qb.select('results')
  .with(
    'user_stats',
    qb.select('users').fields(['id', 'COUNT(*) as cnt']).groupBy('id'),
    ['user_id', 'count'] // Column names for the CTE
  )
  .execute();

// SQL: WITH user_stats(user_id, count) AS (SELECT id, COUNT(*) as cnt FROM users GROUP BY id)
```

## Query Inspection (toSQL / toDebugSQL)

Inspect generated SQL without executing the query.

### toSQL()

Get the SQL query and parameters without executing:

```typescript
const { sql, params } = qb.select('users')
  .where('status = ?', 'active')
  .where('age > ?', 18)
  .toSQL();

console.log(sql);    // "SELECT * FROM users WHERE (status = ?) AND (age > ?)"
console.log(params); // ['active', 18]
```

### toDebugSQL()

Get the SQL with parameters interpolated (for debugging only):

```typescript
const debugSql = qb.select('users')
  .where('id = ?', 1)
  .where('name = ?', "O'Brien")
  .toDebugSQL();

console.log(debugSql);
// "SELECT * FROM users WHERE (id = 1) AND (name = 'O''Brien')"
```

**Warning:** Never use `toDebugSQL()` output to execute queries as it bypasses parameterization.

## Pagination

The `paginate()` method provides convenient pagination with metadata.

```typescript
const result = await qb.select('users')
  .where('active = ?', true)
  .orderBy({ created_at: 'DESC' })
  .paginate({ page: 2, perPage: 20 });

console.log(result.results);     // Array of users for page 2
console.log(result.pagination);  // Pagination metadata

// result.pagination = {
//   page: 2,
//   perPage: 20,
//   total: 150,
//   totalPages: 8,
//   hasNext: true,
//   hasPrev: true
// }
```

## Query Plan Analysis (EXPLAIN)

Use `explain()` to get the query execution plan for debugging performance:

```typescript
const plan = await qb.select('users')
  .where('email = ?', 'test@example.com')
  .explain();

console.log(plan.results);
// Shows SQLite's EXPLAIN QUERY PLAN output
```

## Forcing an Index (INDEXED BY / NOT INDEXED)

SQLite (D1 and Durable Objects) can be told which index to use for a table with `INDEXED BY`, or to use no index with `NOT INDEXED`. Use `.indexedBy()` / `.notIndexed()` on the select builder, or the `indexedBy` option (an index name, or `false` for `NOT INDEXED`) in `fetchAll`, `fetchOne`, joins, `update`, and `delete`:

```typescript
// SELECT * FROM users INDEXED BY idx_users_email WHERE email = ?
const user = await qb.select('users')
  .indexedBy('idx_users_email')
  .where('email = ?', 'john@example.com')
  .execute();

// SELECT * FROM users NOT INDEXED WHERE status = ?
const users = await qb.select('users')
  .notIndexed()
  .where('status = ?', 'active')
  .execute();

// SELECT * FROM users INNER JOIN orders AS o INDEXED BY idx_orders_user_id ON o.user_id = users.id
const orders = await qb.select('users')
  .innerJoin({ table: 'orders', alias: 'o', indexedBy: 'idx_orders_user_id', on: 'o.user_id = users.id' })
  .execute();

// UPDATE users INDEXED BY idx_users_email SET status = ?2 WHERE email = ?1
await qb.update({
  tableName: 'users',
  indexedBy: 'idx_users_email',
  data: { status: 'verified' },
  where: { conditions: 'email = ?1', params: ['john@example.com'] },
}).execute();

// DELETE FROM sessions NOT INDEXED WHERE expires_at < CURRENT_TIMESTAMP
await qb.delete({
  tableName: 'sessions',
  indexedBy: false,
  where: 'expires_at < CURRENT_TIMESTAMP',
}).execute();
```

`INDEXED BY` is a requirement, not a hint. SQLite rejects the query if the index doesn't exist, belongs to a different table, or can't be used at all (for example, a partial index whose condition the query doesn't match). When the `WHERE` clause doesn't constrain the indexed columns, SQLite still uses the index by scanning all of it, which can be slower than the plan it would otherwise choose. SQLite recommends `INDEXED BY` for locking down known-good query plans rather than for tuning, so check plans with `explain()` first.

The clause is only allowed on tables referenced by name: `indexedBy` on a joined subquery or `Raw` table throws an error, so set it on the subquery's own builder instead. `INSERT` doesn't support it, and PostgreSQL has no equivalent and rejects these queries.

## Transactions

Execute multiple queries atomically.

### D1 Transactions

D1 uses batching for atomic operations:

```typescript
import { D1QB } from 'workers-qb';

const qb = new D1QB(env.DB);

const results = await qb.transaction(async (tx) => {
  return [
    tx.insert({ tableName: 'orders', data: { user_id: 1, total: 100 } }),
    tx.update({
      tableName: 'inventory',
      data: { stock: 9 },
      where: { conditions: 'product_id = ?', params: [1] }
    }),
  ];
});
```

### Durable Objects Transactions

DOQB runs the callback inside `ctx.storage.transactionSync()`. It needs access to the whole storage, so create the query builder with `ctx.storage` instead of `ctx.storage.sql`:

```typescript
import { DOQB } from 'workers-qb';

// Inside a Durable Object
const qb = new DOQB(this.ctx.storage);

qb.transaction((tx) => {
  tx.insert({ tableName: 'orders', data: { user_id: 1, total: 100 } }).execute();
  tx.update({
    tableName: 'inventory',
    data: { stock: 9 },
    where: { conditions: 'product_id = ?', params: [1] }
  }).execute();
});
```

All changes are rolled back when the callback throws. 
**Never pass an `async` callback.** It throws and rolls back the queries that already ran, but the ones after its first `await` can't be stopped: they run outside of the transaction, and their changes are saved.

## Query Hooks

Register hooks to intercept queries before or after execution.

### beforeQuery Hook

Inspect, modify or cancel queries before execution:

```typescript
qb.beforeQuery((query, type) => {
  // Refuse to run deletes that would affect the whole table
  if (type === 'DELETE' && !query.query.includes('WHERE')) {
    throw new Error('DELETE without WHERE is not allowed');
  }
});
```

The hook runs for every query, including the ones in batches, D1 transactions and lazy queries. Return a query object to replace the original one. Throwing cancels the query, or the whole batch.

**Don't isolate tenants by editing the SQL text in a hook.** A replacement such as `WHERE` → `WHERE tenant_id = 1 AND` does nothing in queries without a `WHERE`, and lets other tenants through in queries with an `OR`. Start from a filtered builder instead:

```typescript
const usersOfTenant = (tenantId: string) => qb.select('users').where('tenant_id = ?', tenantId);

const admins = await usersOfTenant('tenant-123').where('role = ?', 'admin').all();
```

`.orWhere()` groups all the previous conditions, including the tenant one, so pass alternatives in a single `.where('a = ? OR b = ?', [...])` when using this pattern.

### afterQuery Hook

Process results or record metrics after execution. The hook must return the result. It doesn't run for lazy queries, whose rows are only read while iterating, and queries in a batch get the duration of the whole batch:

```typescript
qb.afterQuery((result, query, duration) => {
  console.log(`Query took ${duration}ms:`, query.query);
  metrics.record('query_duration', duration);
  return result;
});
```
