export type TimeZoneOption = { value: string; label: string; offset: string };

// ICU still lists some zones under their pre-rename names; offer the current IANA ones.
const RENAMED: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv',
  'America/Godthab': 'America/Nuuk',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Truk': 'Pacific/Chuuk',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
};

export function canonicalTimeZone(zone: string): string {
  return RENAMED[zone] ?? zone;
}

function offsetOf(timeZone: string, at: Date): { text: string; minutes: number } {
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')?.value;
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(part ?? '');
  if (!match) return { text: 'UTC±00:00', minutes: 0 };
  const sign = match[1] === '-' ? -1 : 1;
  return {
    text: `UTC${match[1]}${match[2]}:${match[3]}`,
    minutes: sign * (Number(match[2]) * 60 + Number(match[3])),
  };
}

/** IANA zones known to the runtime, sorted by current UTC offset; `include` is kept even if unknown. */
export function timeZoneOptions(include?: string): TimeZoneOption[] {
  const now = new Date();
  const zones = new Set<string>(Intl.supportedValuesOf('timeZone').map(canonicalTimeZone));
  zones.add('UTC');
  if (include) zones.add(include);
  return [...zones]
    .map((zone) => {
      let offset = { text: '', minutes: 0 };
      try {
        offset = offsetOf(zone, now);
      } catch {
        // Unknown to this runtime – listed without an offset.
      }
      return { zone, offset };
    })
    .sort((a, b) => a.offset.minutes - b.offset.minutes || a.zone.localeCompare(b.zone))
    .map(({ zone, offset }) => ({
      value: zone,
      label: zone.replaceAll('_', ' '),
      offset: offset.text,
    }));
}
