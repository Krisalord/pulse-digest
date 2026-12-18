import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { sql } from 'drizzle-orm'
import { db } from './db/index.js'
import { authRouter } from './auth/auth.routes.js'
import { requireAuth, type AuthenticatedRequest } from './auth/requireAuth.js'
import { settingsRouter } from './settings/settings.routes.js'
import { healthRouter } from './health/health.routes.js'
import { digestRouter } from './digest/digest.routes.js'

export function createApp() {
    const app = express()

    app.set('trust proxy', 1)
    app.use(cors({ origin: true, credentials: true }))
    app.use(express.json())
    app.use(cookieParser())

    app.use('/api/digests', digestRouter)

    app.get('/api/health', async (_req, res) => {
        try {
            await db.execute(sql`SELECT 1`)
            res.json({
                status: 'ok',
                database: 'connected',
                timestamp: new Date().toISOString(),
            })
        } catch {
            res.status(503).json({ status: 'error', database: 'unreachable' })
        }
    })

    app.use('/api/auth', authRouter)
    app.use('/api/settings', settingsRouter)
    app.use('/api/health-data', healthRouter)

    app.get('/api/protected-ping', requireAuth, (req: AuthenticatedRequest, res) => {
        res.json({ ok: true, user: req.userEmail })
    })

    const frontendDist = path.resolve(import.meta.dirname, '../../frontend/dist')
    if (fs.existsSync(frontendDist)) {
        app.use(express.static(frontendDist))
        app.get('/{*splat}', (_req, res) => {
            res.sendFile(path.join(frontendDist, 'index.html'))
        })
    }

    return app
}