import {
    pgTable,
    serial,
    text,
    integer,
    real,
    boolean,
    date,
    timestamp,
    jsonb,
    uniqueIndex,
} from 'drizzle-orm/pg-core';

export const oauthTokens = pgTable('oauth_tokens', {
    id: serial('id').primaryKey(),
    email: text('email').notNull().unique(),
    accessToken: text('access_token').notNull(),
    refreshToken: text('refresh_token').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    scope: text('scope').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const dailyMetrics = pgTable(
    'daily_metrics',
    {
        id: serial('id').primaryKey(),
        userEmail: text('user_email').notNull(),
        metricDate: date('metric_date', { mode: 'string' }).notNull(),
        steps: integer('steps'),
        activeMinutes: integer('active_minutes'),
        caloriesBurned: integer('calories_burned'),
        restingHeartRate: integer('resting_heart_rate'),
        hrvRmssd: real('hrv_rmssd'),
        sleepMinutes: integer('sleep_minutes'),
        deepSleepMinutes: integer('deep_sleep_minutes'),
        remSleepMinutes: integer('rem_sleep_minutes'),
        lightSleepMinutes: integer('light_sleep_minutes'),
        rawPayload: jsonb('raw_payload'),
        syncedAt: timestamp('synced_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => [uniqueIndex('daily_metrics_user_date_idx').on(table.userEmail, table.metricDate)]
)

export const aiDigests = pgTable('ai_digests', {
    id: serial('id').primaryKey(),
    userEmail: text('user_email').notNull(),
    digestType: text('digest_type').notNull(),
    periodStart: date('period_start', { mode: 'string' }).notNull(),
    periodEnd: date('period_end', { mode: 'string' }).notNull(),
    summaryMarkdown: text('summary_markdown').notNull(),
    modelUsed: text('model_used').notNull(),
    emailSent: boolean('email_sent').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const digestSettings = pgTable('digest_settings', {
    id: serial('id').primaryKey(),
    email: text('email').notNull().unique(),
    cadence: text('cadence').notNull().default('daily'),
    language: text('language').notNull().default('English'),
    customQuestion: text('custom_question').notNull().default(''),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})