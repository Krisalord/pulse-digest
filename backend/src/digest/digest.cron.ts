import cron from 'node-cron'
import { env } from '../config/env.js'
import { generateAndSendDigest } from './digest.service.js'

export function startDigestCron(): void {
    cron.schedule(
        '46 21 * * *',
        async () => {
            try {
                const result = await generateAndSendDigest(env.ALLOWED_EMAIL, {
                    trigger: 'scheduled',
                })
                console.log('[digest-cron] Run completed:', {
                    skipped: result.skipped,
                    reason: result.reason ?? null,
                    digestId: result.digest?.id ?? null,
                })
            } catch (err) {
                console.error('[digest-cron] Failed:', err)
            }
        },
        { timezone: 'Europe/Helsinki' }
    )
}