import { env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { createApp } from './app.js';
import { startDigestCron } from './digest/digest.cron.js'

async function bootstrap() {
    await runMigrations()
    const app = createApp()

    startDigestCron()

    app.listen(env.PORT, () => {
        console.log(`Server running on http://localhost:${env.PORT}`)
    })
}

bootstrap().catch((err) => {
    console.error('Failed to start server:', err)
    process.exit(1)
})