import { Router } from 'express'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db/index.js'
import { digestSettings } from '../db/schema.js'
import { requireAuth, type AuthenticatedRequest } from '../auth/requireAuth.js'

const updateSettingsSchema = z.object({
    cadence: z.enum(['daily', 'weekly']),
    language: z.string().min(1).max(40),
    customQuestion: z.string().max(1000).default(''),
})

export const settingsRouter = Router()

settingsRouter.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const email = req.userEmail!

    const [row] = await db
        .select()
        .from(digestSettings)
        .where(eq(digestSettings.email, email))
        .limit(1)

    res.json({
        cadence: row?.cadence === 'weekly' ? 'weekly' : 'daily',
        language: row?.language ?? 'English',
        customQuestion: row?.customQuestion ?? '',
        updatedAt: row?.updatedAt ?? null,
    })
})

settingsRouter.put('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = updateSettingsSchema.safeParse(req.body)
    if (!parsed.success) {
        res.status(400).json({ error: 'Invalid settings payload', issues: parsed.error.issues })
        return
    }

    const email = req.userEmail!
    const { cadence, language, customQuestion } = parsed.data

    const [saved] = await db
        .insert(digestSettings)
        .values({
            email,
            cadence,
            language,
            customQuestion,
            updatedAt: new Date(),
        })
        .onConflictDoUpdate({
            target: digestSettings.email,
            set: {
                cadence,
                language,
                customQuestion,
                updatedAt: new Date(),
            },
        })
        .returning()

    res.json({
        cadence: saved.cadence,
        language: saved.language,
        customQuestion: saved.customQuestion,
        updatedAt: saved.updatedAt,
    })
})