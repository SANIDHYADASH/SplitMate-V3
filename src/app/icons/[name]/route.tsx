import { notFound } from 'next/navigation';
import { ImageResponse } from 'next/og';
import { BrandMark } from '@/lib/brand';

// PNG icons for the web app manifest; maskable keeps the coin inside the 80% safe zone.
const ICONS: Record<string, { size: number; radius: number; coinScale: number }> = {
  'icon-192.png': { size: 192, radius: 0.22, coinScale: 1 },
  'icon-512.png': { size: 512, radius: 0.22, coinScale: 1 },
  'maskable-512.png': { size: 512, radius: 0, coinScale: 0.78 },
};

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(ICONS).map((name) => ({ name }));
}

export async function GET(_request: Request, { params }: RouteContext<'/icons/[name]'>) {
  const icon = ICONS[(await params).name];
  if (!icon) notFound();
  return new ImageResponse(<BrandMark size={icon.size} radius={icon.radius} coinScale={icon.coinScale} />, {
    width: icon.size,
    height: icon.size,
  });
}
