import { useEffect, useState, type FormEvent } from 'react'
import { Activity, Check, LogOut, Moon, RefreshCw, Send, Sun } from 'lucide-react'

type Cadence = 'weekly' | 'daily'

interface DigestRecord {
    id: number
    digestType: string
    periodStart: string
    periodEnd: string
    summaryMarkdown: string
    modelUsed: string
    emailSent: boolean
    createdAt: string
}

const LANGUAGES = [
    'English',
    'Finnish',
    'Swedish',
    'German',
    'Spanish',
    'Russian',
]

export default function App() {
    const [darkMode, setDarkMode] = useState(true)
    const [loading, setLoading] = useState(true)
    const [email, setEmail] = useState<string | null>(null)
    const [cadence, setCadence] = useState<Cadence>('daily')
    const [language, setLanguage] = useState('English')
    const [customQuestion, setCustomQuestion] = useState('')
    const [saving, setSaving] = useState(false)
    const [saved, setSaved] = useState(false)
    const [syncing, setSyncing] = useState(false)
    const [sendingDigest, setSendingDigest] = useState(false)
    const [latestDigest, setLatestDigest] = useState<DigestRecord | null>(null)
    const [statusMessage, setStatusMessage] = useState<string | null>(null)

    useEffect(() => {
        document.documentElement.classList.toggle('dark', darkMode)
    }, [darkMode])

    useEffect(() => {
        async function init() {
            try {
                const authRes = await fetch('/api/auth/me', { credentials: 'include' })
                const authData = await authRes.json()
                if (!authData?.authenticated) {
                    setLoading(false)
                    return
                }
                setEmail(authData.email)

                const [settingsRes, digestRes] = await Promise.all([
                    fetch('/api/settings', { credentials: 'include' }),
                    fetch('/api/digests/latest', { credentials: 'include' }),
                ])

                if (settingsRes.ok) {
                    const settings = await settingsRes.json()
                    setCadence(settings.cadence === 'weekly' ? 'weekly' : 'daily')
                    setLanguage(settings.language ?? 'English')
                    setCustomQuestion(settings.customQuestion ?? '')
                }

                if (digestRes.ok) {
                    const digestData = await digestRes.json()
                    setLatestDigest(digestData.digest ?? null)
                }
            } finally {
                setLoading(false)
            }
        }
        void init()
    }, [])

    async function handleSignOut() {
        await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
        setEmail(null)
        setLatestDigest(null)
    }

    async function handleSave(e: FormEvent) {
        e.preventDefault()
        setSaving(true)
        setStatusMessage(null)
        try {
            const res = await fetch('/api/settings', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ cadence, language, customQuestion }),
            })
            if (!res.ok) throw new Error('Failed to save settings')
            setSaved(true)
            setTimeout(() => setSaved(false), 2000)
        } catch (err) {
            setStatusMessage(err instanceof Error ? err.message : 'Save failed')
        } finally {
            setSaving(false)
        }
    }

    async function handleSyncNow() {
        setSyncing(true)
        setStatusMessage(null)
        try {
            const res = await fetch('/api/health-data/sync', {
                method: 'POST',
                credentials: 'include',
            })
            const data = await res.json()
            if (!res.ok) throw new Error(data.error ?? 'Sync failed')
            setStatusMessage(
                `Synced ${data.syncedDays} day(s)${data.latestDate ? ` through ${data.latestDate}` : ''}.`
            )
        } catch (err) {
            setStatusMessage(err instanceof Error ? err.message : 'Sync failed')
        } finally {
            setSyncing(false)
        }
    }

    async function handleSendDigestNow() {
        setSendingDigest(true)
        setStatusMessage(null)
        try {
            const res = await fetch('/api/digests/send-now', {
                method: 'POST',
                credentials: 'include',
            })
            const data = await res.json()
            if (!res.ok) throw new Error(data.error ?? 'Failed to send digest')
            if (data.digest) {
                setLatestDigest(data.digest)
            }
            setStatusMessage(
                data.skipped
                    ? (data.reason ?? 'Digest skipped.')
                    : `Digest generated and emailed to ${email}.`
            )
        } catch (err) {
            setStatusMessage(
                err instanceof Error ? err.message : 'Digest delivery failed'
            )
        } finally {
            setSendingDigest(false)
        }
    }

    const busy = syncing || sendingDigest

    return (
        <div className="mx-auto flex min-h-screen max-w-2xl flex-col px-4 py-6">
            <header className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-500">
                        <Activity className="h-5 w-5" />
                    </div>
                    <span className="text-base font-bold tracking-tight">
                        Pulse Digest
                    </span>
                </div>

                <button
                    type="button"
                    onClick={() => setDarkMode((prev) => !prev)}
                    aria-label="Toggle dark or light theme"
                    className="relative inline-flex h-8 w-14 items-center rounded-full border border-slate-300 bg-slate-200 p-1 transition-colors dark:border-slate-700 dark:bg-slate-800"
                >
                    <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full bg-white text-slate-800 shadow-xs transition-transform dark:bg-slate-950 dark:text-sky-400 ${
                            darkMode ? 'translate-x-6' : 'translate-x-0'
                        }`}
                    >
                        {darkMode ? (
                            <Moon className="h-3.5 w-3.5" />
                        ) : (
                            <Sun className="h-3.5 w-3.5" />
                        )}
                    </span>
                </button>
            </header>

            <main className="mx-auto mt-8 w-full max-w-md space-y-6">
                {loading ? (
                    <p className="py-12 text-center text-sm text-slate-400">
                        Checking session...
                    </p>
                ) : !email ? (
                    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                        <h1 className="text-lg font-bold">Personal Health Insights</h1>
                        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                            Sign in with your authorized Google account to configure your
                            automated Fitbit Air summaries.
                        </p>
                        <a
                            href="/api/auth/google"
                            className="mt-5 block w-full rounded-xl bg-sky-500 px-4 py-2.5 text-center text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
                        >
                            Sign in with Google
                        </a>
                    </div>
                ) : (
                    <>
                        <form
                            onSubmit={handleSave}
                            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                        >
                            <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                                <div className="min-w-0">
                                    <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                                        Authenticated as
                                    </p>
                                    <p className="truncate text-sm font-semibold">{email}</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleSignOut}
                                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                    <LogOut className="h-3.5 w-3.5" />
                                    Sign out
                                </button>
                            </div>

                            <div className="mt-6 space-y-6">
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                                        Frequency
                                    </span>
                                    <div className="flex items-center gap-3">
                                        <span
                                            className={`text-sm font-medium ${
                                                cadence === 'weekly'
                                                    ? 'text-sky-500'
                                                    : 'text-slate-400'
                                            }`}
                                        >
                                            weekly
                                        </span>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={cadence === 'daily'}
                                            onClick={() =>
                                                setCadence((prev) =>
                                                    prev === 'daily' ? 'weekly' : 'daily'
                                                )
                                            }
                                            className="relative inline-flex h-7 w-13 items-center rounded-full bg-sky-500/20 p-1 transition-colors"
                                        >
                                            <span
                                                className={`h-5 w-5 rounded-full bg-sky-500 shadow-xs transition-transform ${
                                                    cadence === 'daily'
                                                        ? 'translate-x-6'
                                                        : 'translate-x-0'
                                                }`}
                                            />
                                        </button>
                                        <span
                                            className={`text-sm font-medium ${
                                                cadence === 'daily'
                                                    ? 'text-sky-500'
                                                    : 'text-slate-400'
                                            }`}
                                        >
                                            daily
                                        </span>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between gap-4">
                                    <label
                                        htmlFor="language"
                                        className="text-sm font-medium text-slate-600 dark:text-slate-300"
                                    >
                                        Language
                                    </label>
                                    <select
                                        id="language"
                                        value={language}
                                        onChange={(e) => setLanguage(e.target.value)}
                                        className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-medium outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950"
                                    >
                                        {LANGUAGES.map((lang) => (
                                            <option key={lang} value={lang}>
                                                {lang}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label
                                        htmlFor="custom-question"
                                        className="block text-sm font-medium text-slate-600 dark:text-slate-300"
                                    >
                                        Custom question
                                    </label>
                                    <textarea
                                        id="custom-question"
                                        rows={3}
                                        value={customQuestion}
                                        onChange={(e) => setCustomQuestion(e.target.value)}
                                        placeholder="e.g. How is my sleep trending compared to my daily steps?"
                                        className="mt-2 w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm outline-none placeholder:text-slate-400 focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:placeholder:text-slate-600"
                                    />
                                </div>

                                <div className="space-y-2.5">
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-60"
                                    >
                                        {saved ? (
                                            <>
                                                <Check className="h-4 w-4" />
                                                Saved
                                            </>
                                        ) : saving ? (
                                            'Saving...'
                                        ) : (
                                            'Save settings'
                                        )}
                                    </button>

                                    <div className="grid grid-cols-2 gap-2.5">
                                        <button
                                            type="button"
                                            onClick={handleSyncNow}
                                            disabled={busy}
                                            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                        >
                                            <RefreshCw
                                                className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
                                            />
                                            {syncing ? 'Syncing...' : 'Sync Fitbit now'}
                                        </button>

                                        <button
                                            type="button"
                                            onClick={handleSendDigestNow}
                                            disabled={busy}
                                            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                        >
                                            <Send
                                                className={`h-3.5 w-3.5 ${sendingDigest ? 'animate-pulse' : ''}`}
                                            />
                                            {sendingDigest ? 'Sending...' : 'Send digest now'}
                                        </button>
                                    </div>
                                </div>

                                {statusMessage && (
                                    <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                                        {statusMessage}
                                    </p>
                                )}
                            </div>
                        </form>

                        {latestDigest && (
                            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                                <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                                    <div>
                                        <h2 className="text-sm font-semibold">Latest Digest</h2>
                                        <p className="text-xs text-slate-400">
                                            {latestDigest.periodStart} to {latestDigest.periodEnd}
                                        </p>
                                    </div>
                                    <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-500">
                                        {latestDigest.digestType}
                                    </span>
                                </div>

                                <div className="mt-4 whitespace-pre-wrap text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                                    {latestDigest.summaryMarkdown}
                                </div>
                            </section>
                        )}
                    </>
                )}
            </main>
        </div>
    )
}