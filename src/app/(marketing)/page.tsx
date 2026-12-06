import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  FileSpreadsheet,
  HandCoins,
  KeyRound,
  ShieldCheck,
  Split,
  Target,
  UserPlus,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/brand/logo';
import { getCurrentUserId } from '@/lib/auth/session';

const features = [
  {
    icon: Split,
    title: 'Fair splits, to the paisa',
    body: 'Equal, exact, percentage, share-based or custom adjustments. Totals always match – no rounding leaks.',
  },
  {
    icon: UserPlus,
    title: 'Guests welcome',
    body: 'Add friends who never sign up. They take part in splits and balances without needing an account.',
  },
  {
    icon: HandCoins,
    title: 'Settle up simply',
    body: 'See who owes whom, get the fewest payments needed, and record full or partial settlements.',
  },
  {
    icon: Target,
    title: 'Budgets that warn early',
    body: 'Weekly, monthly, yearly or custom budgets with alerts at 50 %, 75 %, 90 % and 100 %.',
  },
  {
    icon: BarChart3,
    title: 'Clear analytics',
    body: 'Trends by month, category, person and payment method – all from your real transactions.',
  },
  {
    icon: FileSpreadsheet,
    title: 'Professional exports',
    body: 'Financial-statement-style PDF reports and fully formatted multi-sheet Excel workbooks.',
  },
];

const steps = [
  { icon: Users, title: 'Create a workspace', body: 'One for your trip, home, team or personal budget.' },
  {
    icon: KeyRound,
    title: 'Share the 4-character code',
    body: 'Members join instantly – or after your approval.',
  },
  { icon: HandCoins, title: 'Add expenses & settle up', body: 'Log who paid, split it, and clear balances.' },
];

export default async function LandingPage() {
  const user = await getCurrentUserId();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Logo />
          <nav className="flex items-center gap-2">
            {user ? (
              <Button asChild>
                <Link href="/dashboard">
                  Open dashboard <ArrowRight className="size-4" />
                </Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost">
                  <Link href="/login">Sign in</Link>
                </Button>
                <Button asChild>
                  <Link href="/register">Get started</Link>
                </Button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-x-0 -top-40 -z-10 mx-auto h-96 max-w-4xl rounded-full bg-primary/15 blur-3xl"
          />
          <div className="mx-auto max-w-6xl px-4 py-20 text-center sm:px-6 sm:py-28">
            <span className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
              <ShieldCheck className="size-3.5 text-success" /> Bank-grade data isolation per workspace
            </span>
            <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
              Shared expenses and budgets, <span className="text-primary">finally in sync.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground text-balance">
              SplitMate tracks who paid, who owes and how much is left in the budget – for trips, homes,
              offices and everything in between.
            </p>
            <div className="mt-10 flex flex-col justify-center gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href={user ? '/dashboard' : '/register'}>
                  {user ? 'Go to dashboard' : 'Create free account'} <ArrowRight className="size-4" />
                </Link>
              </Button>
              {!user && (
                <Button asChild size="lg" variant="outline">
                  <Link href="/login">I already have an account</Link>
                </Button>
              )}
            </div>
          </div>
        </section>

        <section className="border-y bg-card/50">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-20 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, body }) => (
              <div
                key={title}
                className="rounded-xl border bg-card p-6 shadow-elev-1 transition-shadow hover:shadow-elev-2"
              >
                <div className="mb-4 flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="size-5" />
                </div>
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="text-center text-3xl font-semibold tracking-tight">How it works</h2>
          <ol className="mt-12 grid gap-8 sm:grid-cols-3">
            {steps.map(({ icon: Icon, title, body }, i) => (
              <li key={title} className="text-center">
                <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Icon className="size-5" />
                </div>
                <p className="mt-4 text-xs font-semibold tracking-wider text-primary uppercase">
                  Step {i + 1}
                </p>
                <h3 className="mt-1 font-semibold">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <span>© {new Date().getFullYear()} SplitMate</span>
          <span>Built for friends, families and teams.</span>
        </div>
      </footer>
    </div>
  );
}
