import { CheckCircle2 } from 'lucide-react';
import { Logo } from '@/components/brand/logo';

const highlights = [
  'Split bills equally, by exact amounts, percentages or shares',
  'Include friends who never sign up as guest participants',
  'See who owes whom and settle up in the fewest payments',
  'Plan budgets and export polished PDF & Excel reports',
];

const sample = [
  { name: 'Aarav', share: 40, amount: '₹4,960' },
  { name: 'Meera', share: 25, amount: '₹3,100' },
  { name: 'Kabir', share: 20, amount: '₹2,480' },
  { name: 'Guest · Zoya', share: 15, amount: '₹1,860' },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-[oklch(0.2_0.03_268)] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(oklch(1_0_0/0.07)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"
        />
        <div
          aria-hidden="true"
          className="absolute -top-40 -right-40 size-[28rem] rounded-full bg-[oklch(0.55_0.2_270/0.45)] blur-3xl"
        />
        <Logo className="relative text-white" />
        <div className="relative max-w-md space-y-8">
          <h2 className="text-3xl leading-tight font-semibold tracking-tight">
            Shared money, without the awkward conversations.
          </h2>
          <div
            aria-hidden="true"
            className="rounded-2xl border border-white/10 bg-white/[0.06] p-5 shadow-2xl backdrop-blur-sm"
          >
            <div className="flex items-baseline justify-between">
              <div>
                <p className="text-xs tracking-wide text-white/55 uppercase">Weekend in Goa</p>
                <p className="money mt-1 text-2xl font-semibold">₹12,400</p>
              </div>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-white/75">
                By percentage
              </span>
            </div>
            <ul className="mt-5 space-y-3">
              {sample.map((s) => (
                <li key={s.name} className="space-y-1.5">
                  <div className="flex justify-between text-sm">
                    <span className="text-white/80">{s.name}</span>
                    <span className="money text-white">{s.amount}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-[oklch(0.72_0.15_272)]"
                      style={{ width: `${s.share}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <ul className="space-y-3 text-sm text-white/75">
            {highlights.map((h) => (
              <li key={h} className="flex gap-3">
                <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-[oklch(0.78_0.13_272)]" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-white/50">© {new Date().getFullYear()} SplitMate</p>
      </aside>
      <main className="flex flex-col items-center justify-center px-4 py-10 sm:px-8">
        <Logo className="mb-10 lg:hidden" />
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
