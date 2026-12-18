import path from 'node:path'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { db } from './index.js'

export async function runMigrations(): Promise<void> {
    const migrationsFolder = path.resolve(import.meta.dirname, '../../drizzle')
    await migrate(db, { migrationsFolder })
}