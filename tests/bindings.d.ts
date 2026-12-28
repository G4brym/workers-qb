export type Env = Cloudflare.Env

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database
      TEST_DO: DurableObjectNamespace
      PG_URL: string
    }
  }
}
