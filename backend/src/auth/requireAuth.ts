import crypto from 'node:crypto'
import type { Request, Response, NextFunction } from 'express'
import { env } from '../config/env.js'

export const SESSION_COOKIE_NAME = 'pd_session'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

interface SessionPayload {
    email: string
    exp: number
}

export interface AuthenticatedRequest extends Request {
    userEmail?: string
}

function signPayload(encodedPayload: string): string {
    return crypto
        .createHmac('sha256', env.SESSION_SECRET)
        .update(encodedPayload)
        .digest('base64url')
}

export function createSessionToken(email: string): string {
    const payload: SessionPayload = {
        email,
        exp: Date.now() + SESSION_TTL_MS,
    }
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
    const signature = signPayload(encoded)
    return `${encoded}.${signature}`
}

export function verifySessionToken(token: string): SessionPayload | null {
    const parts = token.split('.')
    if (parts.length !== 2) return null

    const [encoded, signature] = parts
    if (!encoded || !signature) return null

    const expectedSig = signPayload(encoded)
    const sigBuffer = Buffer.from(signature)
    const expectedBuffer = Buffer.from(expectedSig)

    if (sigBuffer.length !== expectedBuffer.length) return null
    if (!crypto.timingSafeEqual(sigBuffer, expectedBuffer)) return null

    try {
        const parsed = JSON.parse(
            Buffer.from(encoded, 'base64url').toString('utf8')
        ) as SessionPayload
        if (!parsed.email || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
            return null
        }
        if (parsed.email.toLowerCase() !== env.ALLOWED_EMAIL.toLowerCase()) {
            return null
        }
        return parsed
    } catch {
        return null
    }
}

export function requireAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
): void {
    const token = req.cookies?.[SESSION_COOKIE_NAME]
    if (typeof token !== 'string') {
        res.status(401).json({ error: 'Authentication required' })
        return
    }

    const session = verifySessionToken(token)
    if (!session) {
        res.clearCookie(SESSION_COOKIE_NAME)
        res.status(401).json({ error: 'Authentication required' })
        return
    }

    req.userEmail = session.email
    next()
}