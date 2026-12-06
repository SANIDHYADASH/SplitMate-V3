/** Brand colours as hex (ImageResponse/manifest can't read CSS variables). */
export const BRAND = {
  primary: '#4f4fd6',
  accent: '#a95fc4',
  ink: '#151a2d',
  paper: '#f7f8fa',
  night: '#0d1017',
} as const;

export const BRAND_GRADIENT = `linear-gradient(135deg, ${BRAND.primary} 0%, ${BRAND.accent} 100%)`;

/** A coin cut along its diagonal; the halves are drawn slightly apart (32×32 viewBox). */
export const COIN_HALVES = {
  upper: 'M9.99 22.01A8.5 8.5 0 0 1 22.01 9.99Z',
  lower: 'M22.01 9.99A8.5 8.5 0 0 1 9.99 22.01Z',
  gap: 0.9,
} as const;

/**
 * The mark for ImageResponse: gradient tile with the split coin. `coinScale` shrinks the coin
 * inside the tile (maskable icons keep it within the safe zone).
 */
export function BrandMark({
  size,
  radius = 0.28,
  coinScale = 1,
}: {
  size: number;
  radius?: number;
  coinScale?: number;
}) {
  const g = COIN_HALVES.gap;
  const coin = size * coinScale;
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: size * radius,
        background: BRAND_GRADIENT,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <svg width={coin} height={coin} viewBox="0 0 32 32">
        <path d={COIN_HALVES.upper} transform={`translate(-${g} -${g})`} fill="#ffffff" />
        <path d={COIN_HALVES.lower} transform={`translate(${g} ${g})`} fill="#ffffff" fillOpacity={0.7} />
      </svg>
    </div>
  );
}
