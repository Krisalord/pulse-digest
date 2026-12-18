import crypto from 'node:crypto'
import { Router } from 'express'
import { eq } from 'drizzle-orm'
import { env } from '../config/env.js'
import { db } from '../db/index.js'
import { oauthTokens } from '../db/schema.js'
import {
    SESSION_COOKIE_NAME,
    createSessionToken,
    verifySessionToken,
} from './requireAuth.js'

const OAUTH_STATE_COOKIE = 'pd_oauth_state'

const GOOGLE_HEALTH_SCOPES = [
    'openid',
    'email',
    'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly',
    'https://www.googleapis.com/auth/googlehealth.sleep.readonly',
    'https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly',
]

interface GoogleTokenResponse {
    access_token: string
    expires_in: number
    refresh_token?: string
    scope: string
    token_type: string
}

interface GoogleUserInfo {
    email: string
    email_verified: boolean
}

export const authRouter = Router()

authRouter.get('/google', (_req, res) => {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
        res.status(500).json({ error: 'Google OAuth credentials are not configured in .env' })
        return
    }

    const state = crypto.randomBytes(24).toString('hex')
    res.cookie(OAUTH_STATE_COOKIE, state, {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.NODE_ENV === 'production',
        maxAge: 10 * 60 * 1000,
    })

    const params = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        redirect_uri: env.GOOGLE_REDIRECT_URI,
        response_type: 'code',
        scope: GOOGLE_HEALTH_SCOPES.join(' '),
        access_type: 'offline',
        prompt: 'consent',
        state,
    })

    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`)
})

authRouter.get('/google/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : ''
    const state = typeof req.query.state === 'string' ? req.query.state : ''
    const savedState = req.cookies?.[OAUTH_STATE_COOKIE]

    res.clearCookie(OAUTH_STATE_COOKIE)

    if (!code || !state || state !== savedState) {
        res.status(400).json({ error: 'Invalid OAuth state or missing authorization code' })
        return
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            code,
            client_id: env.GOOGLE_CLIENT_ID,
            client_secret: env.GOOGLE_CLIENT_SECRET,
            redirect_uri: env.GOOGLE_REDIRECT_URI,
            grant_type: 'authorization_code',
        }),
    })

    if (!tokenRes.ok) {
        const detail = await tokenRes.text()
        res.status(502).json({ error: 'Failed to exchange authorization code', detail })
        return
    }

    const tokens = (await tokenRes.json()) as GoogleTokenResponse

    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
    })

    if (!userRes.ok) {
        res.status(502).json({ error: 'Failed to fetch Google user profile' })
        return
    }

    const userInfo = (await userRes.json()) as GoogleUserInfo
    if (
        !userInfo.email_verified ||
        userInfo.email.toLowerCase() !== env.ALLOWED_EMAIL.toLowerCase()
    ) {
        res.status(403).json({ error: 'This Google account is not authorized' })
        return
    }

    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000)

    await db
        .insert(oauthTokens)
        .values({
            email: userInfo.email,
            accessToken: tokens.access_token,
            refreshToken: tokens.refresh_token ?? '',
            expiresAt,
            scope: tokens.scope,
            updatedAt: new Date(),
        })
        .onConflictDoUpdate({
            target: oauthTokens.email,
            set: {
                accessToken: tokens.access_token,
                ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
                expiresAt,
                scope: tokens.scope,
                updatedAt: new Date(),
            },
        })

    res.cookie(SESSION_COOKIE_NAME, createSessionToken(userInfo.email), {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.NODE_ENV === 'production',
        maxAge: 30 * 24 * 60 * 60 * 1000,
    })

    const redirectTarget =
        env.NODE_ENV === 'production' ? '/' : 'http://localhost:5173'
    res.redirect(redirectTarget)
})

authRouter.get('/me', async (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE_NAME]
    if (typeof token !== 'string') {
        res.json({ authenticated: false })
        return
    }

    const session = verifySessionToken(token)
    if (!session) {
        res.clearCookie(SESSION_COOKIE_NAME)
        res.json({ authenticated: false })
        return
    }

    const [storedToken] = await db
        .select()
        .from(oauthTokens)
        .where(eq(oauthTokens.email, session.email))
        .limit(1)

    res.json({
        authenticated: true,
        email: session.email,
        googleConnected: Boolean(storedToken?.refreshToken),
    })
})

authRouter.post('/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME)
    res.json({ ok: true })
})