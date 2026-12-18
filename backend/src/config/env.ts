import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import 'dotenv/config'
import { z } from 'zod'

dotenv.config({
  path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env'),
})

const envSchema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(8080),
    DATABASE_URL: z.string().min(1),
    SESSION_SECRET: z.string().min(16),
    ALLOWED_EMAIL: z.string().email(),
    GOOGLE_CLIENT_ID: z.string().optional().default(''),
    GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
    GOOGLE_REDIRECT_URI: z.string().optional().default('http://localhost:8080/api/auth/google/callback'),
    GEMINI_API_KEY: z.string().optional().default(''),
    RESEND_API_KEY: z.string().optional().default(''),
    RESEND_FROM_EMAIL: z.string().optional().default('onboarding@resend.dev'),
})

export const env = envSchema.parse(process.env);
