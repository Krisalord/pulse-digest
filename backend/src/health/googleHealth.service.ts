import { eq } from 'drizzle-orm'
import { env } from '../config/env.js'
import { db } from '../db/index.js'
import { dailyMetrics, oauthTokens } from '../db/schema.js'

const HEALTH_API_BASE = 'https://health.googleapis.com/v4/users/me'
const TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000

interface RefreshTokenResponse {
    access_token: string
    expires_in: number
    scope?: string
}

type HealthDataPoint = Record<string, unknown>

interface HealthListResponse {
    dataPoints?: HealthDataPoint[]
    nextPageToken?: string
}

interface DailyAccumulator {
    steps: number
    hasSteps: boolean
    activeMinutes: number | null
    caloriesBurned: number | null
    heartRates: number[]
    sleepMinutes: number
    hasSleep: boolean
    raw: Record<string, unknown[]>
}

function asRecord(val: unknown): Record<string, unknown> | null {
    return typeof val === 'object' && val !== null && !Array.isArray(val)
        ? (val as Record<string, unknown>)
        : null
}

function unwrapPoint(point: HealthDataPoint): Record<string, unknown> {
    return (
        asRecord(point.steps) ??
        asRecord(point.dailyRestingHeartRate) ??
        asRecord(point.restingHeartRate) ??
        asRecord(point.heartRate) ??
        asRecord(point.sleep) ??
        point
    )
}

export async function getValidGoogleAccessToken(email: string): Promise<string> {
    const [stored] = await db
        .select()
        .from(oauthTokens)
        .where(eq(oauthTokens.email, email))
        .limit(1)

    if (!stored) {
        throw new Error('No Google OAuth tokens found. Sign in with Google first.')
    }

    const isStillValid =
        stored.expiresAt.getTime() - TOKEN_REFRESH_BUFFER_MS > Date.now()

    if (isStillValid) {
        return stored.accessToken
    }

    if (!stored.refreshToken) {
        throw new Error('Missing Google refresh token. Re-authenticate with Google.')
    }

    const refreshRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: env.GOOGLE_CLIENT_ID,
            client_secret: env.GOOGLE_CLIENT_SECRET,
            refresh_token: stored.refreshToken,
            grant_type: 'refresh_token',
        }),
    })

    if (!refreshRes.ok) {
        const detail = await refreshRes.text()
        throw new Error(`Failed to refresh Google access token: ${detail}`)
    }

    const refreshed = (await refreshRes.json()) as RefreshTokenResponse
    const nextExpiresAt = new Date(Date.now() + refreshed.expires_in * 1000)

    await db
        .update(oauthTokens)
        .set({
            accessToken: refreshed.access_token,
            expiresAt: nextExpiresAt,
            ...(refreshed.scope ? { scope: refreshed.scope } : {}),
            updatedAt: new Date(),
        })
        .where(eq(oauthTokens.email, email))

    return refreshed.access_token
}

function parseDateValue(val: unknown): string | null {
    if (typeof val === 'string' && val.length >= 10) {
        return val.slice(0, 10)
    }

    const dateObj = asRecord(val)
    if (
        typeof dateObj?.year === 'number' &&
        typeof dateObj?.month === 'number' &&
        typeof dateObj?.day === 'number'
    ) {
        const y = String(dateObj.year).padStart(4, '0')
        const m = String(dateObj.month).padStart(2, '0')
        const d = String(dateObj.day).padStart(2, '0')
        return `${y}-${m}-${d}`
    }

    return null
}

function extractDateKey(point: HealthDataPoint): string | null {
    const inner = unwrapPoint(point)

    const directDate = parseDateValue(inner.date) ?? parseDateValue(point.date)
    if (directDate) {
        return directDate
    }

    const interval = asRecord(inner.interval) ?? asRecord(point.interval)
    const instant = asRecord(inner.instant) ?? asRecord(point.instant)

    const candidates = [
        interval?.startTime,
        interval?.endTime,
        inner.sampleTime,
        inner.startTime,
        inner.endTime,
        instant?.time,
        inner.observationTime,
        point.sampleTime,
        point.observationTime,
    ]

    for (const ts of candidates) {
        if (typeof ts === 'string' && ts.length >= 10) {
            return ts.slice(0, 10)
        }
    }
    return null
}

function extractNumericValue(point: HealthDataPoint): number | null {
    const inner = unwrapPoint(point)

    for (const rawVal of [
        inner.beatsPerMinute,
        inner.restingHeartRate,
        inner.count,
        inner.steps,
        point.beatsPerMinute,
        point.restingHeartRate,
        point.count,
    ]) {
        if (typeof rawVal === 'number' && Number.isFinite(rawVal)) return rawVal
        if (typeof rawVal === 'string' && rawVal.trim() !== '') {
            const parsed = Number(rawVal)
            if (Number.isFinite(parsed)) return parsed
        }
    }

    const val = asRecord(inner.value) ?? asRecord(point.value)
    if (!val) return null
    if (typeof val.fp64Value === 'number') return val.fp64Value
    const qty = asRecord(val.quantityValue)
    if (typeof qty?.value === 'number') return qty.value
    if (val.int64Value !== undefined) {
        const parsed = Number(val.int64Value)
        return Number.isFinite(parsed) ? parsed : null
    }
    return null
}

function extractSleepMinutes(point: HealthDataPoint): number | null {
    const inner = unwrapPoint(point)
    const durationStr = inner.totalSleepDuration ?? inner.duration ?? point.duration

    if (typeof durationStr === 'string' && durationStr.endsWith('s')) {
        const seconds = Number(durationStr.slice(0, -1))
        if (Number.isFinite(seconds)) return Math.round(seconds / 60)
    }

    const interval = asRecord(inner.interval) ?? asRecord(point.interval)
    if (
        typeof interval?.startTime === 'string' &&
        typeof interval?.endTime === 'string'
    ) {
        const startMs = Date.parse(interval.startTime)
        const endMs = Date.parse(interval.endTime)
        if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
            return Math.round((endMs - startMs) / 60000)
        }
    }

    return extractNumericValue(point)
}

async function fetchPages(
    accessToken: string,
    dataType: string,
    filter?: string,
    maxPages = 10
): Promise<HealthDataPoint[]> {
    const collected: HealthDataPoint[] = []
    let pageToken: string | undefined
    let pageCount = 0

    do {
        const url = new URL(
            `${HEALTH_API_BASE}/dataTypes/${encodeURIComponent(dataType)}/dataPoints`
        )
        url.searchParams.set('pageSize', '500')
        if (filter) {
            url.searchParams.set('filter', filter)
        }
        if (pageToken) {
            url.searchParams.set('pageToken', pageToken)
        }

        const res = await fetch(url, {
            headers: { Authorization: `Bearer ${accessToken}` },
        })

        if (!res.ok) {
            const detail = await res.text()
            throw new Error(`Google Health API error (${dataType}): ${res.status} ${detail}`)
        }

        const body = (await res.json()) as HealthListResponse
        if (body.dataPoints) {
            collected.push(...body.dataPoints)
        }
        pageToken = body.nextPageToken
        pageCount += 1
    } while (pageToken && pageCount < maxPages)

    return collected
}

async function safeListDataPoints(
    accessToken: string,
    dataType: string,
    filter: string
): Promise<HealthDataPoint[]> {
    try {
        const filtered = await fetchPages(accessToken, dataType, filter)
        if (filtered.length > 0) {
            console.log(`[health-sync] ${dataType} sample:`, JSON.stringify(filtered[0]))
        }
        return filtered
    } catch (err) {
        console.warn(
            `[health-sync] Filter fallback for ${dataType}:`,
            err instanceof Error ? err.message : err
        )
        try {
            const unfiltered = await fetchPages(accessToken, dataType)
            if (unfiltered.length > 0) {
                console.log(
                    `[health-sync] ${dataType} unfiltered sample:`,
                    JSON.stringify(unfiltered[0])
                )
            }
            return unfiltered
        } catch (fallbackErr) {
            console.warn(
                `[health-sync] Skipping ${dataType}:`,
                fallbackErr instanceof Error ? fallbackErr.message : fallbackErr
            )
            return []
        }
    }
}

export async function syncUserHealthMetrics(
    email: string,
    days = 7
): Promise<{
    syncedDays: number
    latestDate: string | null
    fetchedCounts: { steps: number; heartRate: number; sleep: number }
}> {
    const accessToken = await getValidGoogleAccessToken(email)

    const cutoff = new Date()
    cutoff.setUTCDate(cutoff.getUTCDate() - (days - 1))
    cutoff.setUTCHours(0, 0, 0, 0)
    const cutoffIso = cutoff.toISOString()
    const cutoffDate = cutoffIso.slice(0, 10)

    const [stepPoints, hrPoints, sleepPoints] = await Promise.all([
        safeListDataPoints(accessToken, 'steps', `interval.start_time >= "${cutoffIso}"`),
        safeListDataPoints(accessToken, 'daily-resting-heart-rate', `date >= "${cutoffDate}"`),
        safeListDataPoints(accessToken, 'sleep', `interval.start_time >= "${cutoffIso}"`),
    ])

    const byDate = new Map<string, DailyAccumulator>()

    const getBucket = (point: HealthDataPoint): DailyAccumulator | null => {
        const dateKey = extractDateKey(point)
        if (!dateKey || dateKey < cutoffDate) return null

        let bucket = byDate.get(dateKey)
        if (!bucket) {
            bucket = {
                steps: 0,
                hasSteps: false,
                activeMinutes: null,
                caloriesBurned: null,
                heartRates: [],
                sleepMinutes: 0,
                hasSleep: false,
                raw: {},
            }
            byDate.set(dateKey, bucket)
        }
        return bucket
    }

    for (const pt of stepPoints) {
        const bucket = getBucket(pt)
        if (!bucket) continue
        bucket.raw.steps = [...(bucket.raw.steps ?? []), pt]
        const num = extractNumericValue(pt)
        if (num !== null) {
            bucket.steps += Math.round(num)
            bucket.hasSteps = true
        }
    }

    for (const pt of hrPoints) {
        const bucket = getBucket(pt)
        if (!bucket) continue
        bucket.raw.restingHeartRate = [...(bucket.raw.restingHeartRate ?? []), pt]
        const num = extractNumericValue(pt)
        if (num !== null) {
            bucket.heartRates.push(num)
        }
    }

    for (const pt of sleepPoints) {
        const bucket = getBucket(pt)
        if (!bucket) continue
        bucket.raw.sleep = [...(bucket.raw.sleep ?? []), pt]
        const mins = extractSleepMinutes(pt)
        if (mins !== null) {
            bucket.sleepMinutes += Math.round(mins)
            bucket.hasSleep = true
        }
    }

    const sortedDates = [...byDate.keys()].sort()

    for (const metricDate of sortedDates) {
        const entry = byDate.get(metricDate)!
        const lowestHr =
            entry.heartRates.length > 0
                ? Math.round(Math.min(...entry.heartRates))
                : null

        await db
            .insert(dailyMetrics)
            .values({
                userEmail: email,
                metricDate,
                steps: entry.hasSteps ? entry.steps : null,
                activeMinutes: entry.activeMinutes,
                caloriesBurned: entry.caloriesBurned,
                restingHeartRate: lowestHr,
                sleepMinutes: entry.hasSleep ? entry.sleepMinutes : null,
                rawPayload: entry.raw,
                syncedAt: new Date(),
            })
            .onConflictDoUpdate({
                target: [dailyMetrics.userEmail, dailyMetrics.metricDate],
                set: {
                    steps: entry.hasSteps ? entry.steps : null,
                    restingHeartRate: lowestHr,
                    sleepMinutes: entry.hasSleep ? entry.sleepMinutes : null,
                    rawPayload: entry.raw,
                    syncedAt: new Date(),
                },
            })
    }

    return {
        syncedDays: sortedDates.length,
        latestDate: sortedDates.at(-1) ?? null,
        fetchedCounts: {
            steps: stepPoints.length,
            heartRate: hrPoints.length,
            sleep: sleepPoints.length,
        },
    }
}