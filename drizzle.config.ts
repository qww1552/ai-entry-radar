import { defineConfig } from "drizzle-kit";

// D1(SQLite) 마이그레이션 SQL 을 drizzle/ 에 만든다. 적용은 `npm run db:migrate` (wrangler d1 migrations apply).
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "sqlite",
});
