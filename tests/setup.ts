import { reset } from 'cloudflare:test'
import { afterEach } from 'vitest'

// Storage is shared between the tests of a file, so clear D1 and Durable Objects after each one.
afterEach(async () => {
  await reset()
})
