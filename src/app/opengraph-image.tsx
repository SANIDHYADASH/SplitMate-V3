import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import { BRAND, BRAND_GRADIENT, BrandMark } from '@/lib/brand';

export const alt = 'SplitMate – shared expenses and budgets, finally in sync';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const font = (cut: string) =>
  readFile(path.join(process.cwd(), 'src', 'lib', 'export', 'fonts', `Geist-${cut}.ttf`));

const CHIPS = ['Split bills', 'Settle up', 'Budgets', 'Reports'];

const ROWS = [
  { name: 'Aarav', note: 'gets back', amount: '₹2,450', tone: '#059669', initial: 'A', color: '#6366f1' },
  { name: 'Meera', note: 'owes', amount: '₹1,180', tone: '#e11d48', initial: 'M', color: '#c026d3' },
  { name: 'Kabir', note: 'owes', amount: '₹1,270', tone: '#e11d48', initial: 'K', color: '#0ea5e9' },
];

/** Link preview shown when a SplitMate URL is shared (WhatsApp, Slack, X, iMessage…). */
export default async function OpengraphImage() {
  const [regular, semibold, bold] = await Promise.all([font('Regular'), font('SemiBold'), font('Bold')]);
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        position: 'relative',
        background: '#0c0f1f',
        color: '#fff',
        fontFamily: 'Geist',
        padding: '64px 72px',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: -220,
          left: -160,
          width: 720,
          height: 720,
          borderRadius: 720,
          background: `radial-gradient(circle, ${BRAND.primary}88 0%, transparent 65%)`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          bottom: -260,
          right: -120,
          width: 760,
          height: 760,
          borderRadius: 760,
          background: `radial-gradient(circle, ${BRAND.accent}77 0%, transparent 65%)`,
        }}
      />

      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <BrandMark size={76} />
          <div style={{ display: 'flex', fontSize: 46, fontWeight: 700, letterSpacing: -1.5 }}>
            <span>Split</span>
            <span style={{ color: '#c4b5fd' }}>Mate</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 22, maxWidth: 600 }}>
          <div style={{ fontSize: 62, fontWeight: 700, lineHeight: 1.06, letterSpacing: -2.2 }}>
            Shared expenses & budgets, finally in sync.
          </div>
          <div style={{ fontSize: 26, color: '#c7cbe0', lineHeight: 1.35 }}>
            Split bills fairly, settle up in fewer payments and stay on budget – together.
          </div>
        </div>

        <div style={{ display: 'flex', gap: 12 }}>
          {CHIPS.map((chip) => (
            <div
              key={chip}
              style={{
                display: 'flex',
                padding: '10px 20px',
                borderRadius: 999,
                border: '1px solid rgba(255,255,255,0.18)',
                background: 'rgba(255,255,255,0.07)',
                fontSize: 21,
                fontWeight: 600,
                color: '#e6e8f5',
              }}
            >
              {chip}
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', marginLeft: 40 }}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            width: 380,
            borderRadius: 32,
            background: '#ffffff',
            color: BRAND.ink,
            padding: 30,
            gap: 18,
            boxShadow: '0 40px 80px -20px rgba(0,0,0,0.55)',
            transform: 'rotate(-2deg)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: 16, fontWeight: 600, color: '#6b7090', letterSpacing: 1.5 }}>
                GOA TRIP
              </span>
              <span style={{ fontSize: 34, fontWeight: 700, letterSpacing: -1 }}>₹48,920</span>
            </div>
            <div
              style={{
                display: 'flex',
                padding: '8px 14px',
                borderRadius: 999,
                background: BRAND_GRADIENT,
                color: '#fff',
                fontSize: 16,
                fontWeight: 600,
              }}
            >
              Settled 2/3
            </div>
          </div>
          <div
            style={{
              display: 'flex',
              height: 10,
              borderRadius: 10,
              background: '#eceef6',
              overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', width: '72%', background: BRAND_GRADIENT, borderRadius: 10 }} />
          </div>
          {ROWS.map((row) => (
            <div key={row.name} style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 44,
                  height: 44,
                  borderRadius: 44,
                  background: row.color,
                  color: '#fff',
                  fontSize: 20,
                  fontWeight: 700,
                }}
              >
                {row.initial}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                <span style={{ fontSize: 21, fontWeight: 600 }}>{row.name}</span>
                <span style={{ fontSize: 16, color: '#6b7090' }}>{row.note}</span>
              </div>
              <span style={{ fontSize: 22, fontWeight: 700, color: row.tone }}>{row.amount}</span>
            </div>
          ))}
        </div>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: 'Geist', data: regular, weight: 400, style: 'normal' },
        { name: 'Geist', data: semibold, weight: 600, style: 'normal' },
        { name: 'Geist', data: bold, weight: 700, style: 'normal' },
      ],
    },
  );
}
