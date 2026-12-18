import { GoogleGenAI } from '@google/genai'
import { and, desc, eq } from 'drizzle-orm'
import { Resend } from 'resend'
import { env } from '../config/env.js'
import { db } from '../db/index.js'
import { aiDigests, dailyMetrics, digestSettings } from '../db/schema.js'
import { syncUserHealthMetrics } from '../health/googleHealth.service.js'

const GEMINI_MODEL = 'gemini-3.5-flash-lite'
const MAX_GEMINI_ATTEMPTS = 3

export type DigestTrigger = 'scheduled' | 'manual'

interface MetricRow {
    metricDate: string
    steps: number | null
    restingHeartRate: number | null
    sleepMinutes: number | null
}

function sleepMs(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
}

function isRetryableError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err)
    return /\b(429|500|502|503|504)\b|fetch failed|ECONNRESET|ETIMEDOUT/i.test(msg)
}

async function generateWithRetry(
    ai: GoogleGenAI,
    prompt: string
): Promise<string> {
    let lastError: unknown

    for (let attempt = 0; attempt < MAX_GEMINI_ATTEMPTS; attempt += 1) {
        try {
            const response = await ai.models.generateContent({
                model: GEMINI_MODEL,
                contents: prompt,
            })

            const text = response.text?.trim()
            if (!text) {
                throw new Error('Gemini returned an empty digest response.')
            }
            return text
        } catch (err) {
            lastError = err
            if (attempt === MAX_GEMINI_ATTEMPTS - 1 || !isRetryableError(err)) {
                break
            }
            await sleepMs(1000 * 2 ** attempt)
        }
    }

    throw lastError instanceof Error
        ? lastError
        : new Error('Failed to generate Gemini digest.')
}

function formatMetricsTable(rows: MetricRow[]): string {
    const header = 'Date | Steps | Resting HR (bpm) | Sleep (hrs)'
    const lines = rows.map((r) => {
        const steps = r.steps !== null ? String(r.steps) : 'n/a'
        const rhr = r.restingHeartRate !== null ? String(r.restingHeartRate) : 'n/a'
        const sleep =
            r.sleepMinutes !== null ? (r.sleepMinutes / 60).toFixed(1) : 'n/a'
        return `${r.metricDate} | ${steps} | ${rhr} | ${sleep}`
    })
    return [header, ...lines].join('\n')
}

function buildPrompt(params: {
    cadence: string
    language: string
    customQuestion: string
    rows: MetricRow[]
}): string {
    const { cadence, language, customQuestion, rows } = params
    const focusInstruction = customQuestion.trim()
        ? `Specifically address this user question using the numbers below: "${customQuestion.trim()}"`
        : 'Highlight key trends across sleep consistency, daily step volume, and resting heart rate recovery.'

    return [
        `You are a concise personal health analyst writing a ${cadence} Fitbit brief in ${language}.`,
        'Ground every observation in the exact metrics below and keep the response under 220 words.',
        'Use clean Markdown with short bullet points and bold key figures. Do not diagnose medical conditions.',
        focusInstruction,
        '',
        'Recent Fitbit metrics (chronological):',
        formatMetricsTable(rows),
    ].join('\n')
}

function escapeHtml(raw: string): string {
    return raw
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
}

function renderEmailHtml(subject: string, markdown: string): string {
    const formatted = escapeHtml(markdown)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/^###\s+(.+)$/gm, '<h3 style="margin:16px 0 6px;font-size:15px;">$1</h3>')
        .replace(/^##\s+(.+)$/gm, '<h2 style="margin:18px 0 8px;font-size:17px;">$1</h2>')
        .replace(/^[-*]\s+(.+)$/gm, '<li style="margin:4px 0;">$1</li>')
        .replace(/\n{2,}/g, '</p><p style="margin:10px 0;">')
        .replace(/\n/g, '<br />')

    return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111827;line-height:1.55;">
      <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#6b7280;margin-bottom:6px;">Pulse Digest</div>
      <h1 style="font-size:20px;margin:0 0 16px;">${escapeHtml(subject)}</h1>
      <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:18px;font-size:14px;">
        <p style="margin:0 0 10px;">${formatted}</p>
      </div>
    </div>
  `.trim()
}

export async function getLatestDigest(email: string) {
    const [latest] = await db
        .select()
        .from(aiDigests)
        .where(eq(aiDigests.userEmail, email))
        .orderBy(desc(aiDigests.createdAt))
        .limit(1)

    return latest ?? null
}

export async function generateAndSendDigest(
    email: string,
    options: { trigger?: DigestTrigger } = {}
): Promise<{
    skipped: boolean
    reason?: string
    digest?: typeof aiDigests.$inferSelect
}> {
    const trigger: DigestTrigger = options.trigger ?? 'scheduled'
    const isManual = trigger === 'manual'

    const [settings] = await db
        .select()
        .from(digestSettings)
        .where(eq(digestSettings.email, email))
        .limit(1)

    const cadence = settings?.cadence === 'weekly' ? 'weekly' : 'daily'
    const language = settings?.language?.trim() || 'English'
    const customQuestion = settings?.customQuestion ?? ''
    const digestType = isManual ? 'manual' : cadence

    if (!isManual && cadence === 'weekly' && new Date().getUTCDay() !== 1) {
        return { skipped: true, reason: 'Weekly digest runs on Mondays.' }
    }

    await syncUserHealthMetrics(email, 7)

    const recentRows = await db
        .select({
            metricDate: dailyMetrics.metricDate,
            steps: dailyMetrics.steps,
            restingHeartRate: dailyMetrics.restingHeartRate,
            sleepMinutes: dailyMetrics.sleepMinutes,
        })
        .from(dailyMetrics)
        .where(eq(dailyMetrics.userEmail, email))
        .orderBy(desc(dailyMetrics.metricDate))
        .limit(7)

    if (recentRows.length === 0) {
        return { skipped: true, reason: 'No synced Fitbit metrics available yet.' }
    }

    const chronological = [...recentRows].reverse()
    const periodStart = chronological[0].metricDate
    const periodEnd = chronological[chronological.length - 1].metricDate

    if (!isManual) {
        const [existing] = await db
            .select()
            .from(aiDigests)
            .where(
                and(
                    eq(aiDigests.userEmail, email),
                    eq(aiDigests.digestType, cadence),
                    eq(aiDigests.periodStart, periodStart),
                    eq(aiDigests.periodEnd, periodEnd),
                    eq(aiDigests.emailSent, true)
                )
            )
            .limit(1)

        if (existing) {
            return {
                skipped: true,
                reason: `Scheduled ${cadence} digest for ${periodStart}..${periodEnd} already sent.`,
                digest: existing,
            }
        }
    }

    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY })
    const prompt = buildPrompt({
        cadence,
        language,
        customQuestion,
        rows: chronological,
    })
    const summaryMarkdown = await generateWithRetry(ai, prompt)

    const [inserted] = await db
        .insert(aiDigests)
        .values({
            userEmail: email,
            digestType,
            periodStart,
            periodEnd,
            summaryMarkdown,
            modelUsed: GEMINI_MODEL,
            emailSent: false,
        })
        .returning()

    const resend = new Resend(env.RESEND_API_KEY)
    const subject = isManual
        ? `Pulse Digest (${periodEnd})`
        : cadence === 'weekly'
            ? `Weekly Pulse Digest (${periodStart} to ${periodEnd})`
            : `Daily Pulse Digest (${periodEnd})`

    const { error } = await resend.emails.send({
        from: env.RESEND_FROM_EMAIL,
        to: email,
        subject,
        text: summaryMarkdown,
        html: renderEmailHtml(subject, summaryMarkdown),
    })

    if (error) {
        throw new Error(`Resend delivery failed: ${error.message}`)
    }

    const [updated] = await db
        .update(aiDigests)
        .set({ emailSent: true })
        .where(eq(aiDigests.id, inserted.id))
        .returning()

    return { skipped: false, digest: updated }
}