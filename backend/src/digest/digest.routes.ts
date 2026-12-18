import { Router, type Request } from 'express'
import { requireAuth } from '../auth/requireAuth.js'
import { env } from '../config/env.js'
import { generateAndSendDigest, getLatestDigest } from './digest.service.js'

export const digestRouter = Router()

function getAuthenticatedEmail(req: Request): string {
    const userEmail = (req as { user?: { email?: string } }).user?.email
    return userEmail ?? env.ALLOWED_EMAIL
}

digestRouter.get('/latest', requireAuth, async (req, res) => {
    try {
        const email = getAuthenticatedEmail(req)
        const digest = await getLatestDigest(email)
        res.json({ digest })
    } catch (err) {
        console.error('[digest] GET /latest failed:', err)
        res.status(500).json({
            error: err instanceof Error ? err.message : 'Failed to load latest digest',
        })
    }
})

digestRouter.post('/send-now', requireAuth, async (req, res) => {
    try {
        const email = getAuthenticatedEmail(req)
        const result = await generateAndSendDigest(email, { trigger: 'manual' })
        res.json(result)
    } catch (err) {
        console.error('[digest] POST /send-now failed:', err)
        res.status(500).json({
            error: err instanceof Error ? err.message : 'Failed to send digest',
        })
    }
})