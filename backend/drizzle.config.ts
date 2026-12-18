import 'dotenv/config';
import process from 'node:process';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
    schema: './src/db/schema.ts',
    out: './drizzle',
    dialect: 'postgresql',
    dbCredentials: {
        url: process.env.DATABASE_URL ?? 'postgresql://pulse:pulse@localhost:5432/pulse_digest',
    },
});