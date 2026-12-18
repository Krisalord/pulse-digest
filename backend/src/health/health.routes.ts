import { Router } from 'express'
import { desc, eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import { dailyMetrics } from '../db/schema.js'
import { requireAuth, type AuthenticatedRequest } from '../auth/requireAuth.js'
import { syncUserHealthMetrics } from './googleHealth.service.js'

export const healthRouter = Router()

healthRouter.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const email = req.userEmail!

    const rows = await db
        .select({
            metricDate: dailyMetrics.metricDate,
            steps: dailyMetrics.steps,
            restingHeartRate: dailyMetrics.restingHeartRate,
            sleepMinutes: dailyMetrics.sleepMinutes,
            syncedAt: dailyMetrics.syncedAt,
        })
        .from(dailyMetrics)
        .where(eq(dailyMetrics.userEmail, email))
        .orderBy(desc(dailyMetrics.metricDate))
        .limit(14)

    res.json({ metrics: rows })
})

healthRouter.post('/sync', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
        const result = await syncUserHealthMetrics(req.userEmail!, 7)
        res.json({ ok: true, ...result })
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Health sync failed'
        res.status(502).json({ error: message })
    }
})