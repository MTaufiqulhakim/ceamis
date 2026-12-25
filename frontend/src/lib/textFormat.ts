export interface InlineTextSegment {
  text: string;
  bold: boolean;
}

/**
 * Splits simple **bold** markdown markers into safe render segments
 * without using dangerouslySetInnerHTML or leaving raw asterisks visible.
 */
export function parseInlineBold(input: string): InlineTextSegment[] {
  if (!input) return [];
  const cleaned = input.trim();
  const regex = /\*\*(.+?)\*\*/g;
  const segments: InlineTextSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: cleaned.slice(lastIndex, match.index), bold: false });
    }
    segments.push({ text: match[1], bold: true });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < cleaned.length) {
    segments.push({ text: cleaned.slice(lastIndex), bold: false });
  }

  return segments.length > 0 ? segments : [{ text: cleaned, bold: false }];
}

const GOAL_SLUG_LABELS: Record<string, string> = {
  tabungan: 'Tabungan',
  dana_darurat: 'Dana Darurat',
  investasi: 'Investasi',
  bayar_utang: 'Lunasi Utang',
  lunasi_utang: 'Lunasi Utang',
  beli_rumah: 'Beli Rumah',
  beli_kendaraan: 'Beli Kendaraan',
  liburan: 'Liburan',
  pendidikan: 'Dana Pendidikan',
  menikah: 'Dana Menikah',
  nikah: 'Dana Menikah',
  pensiun: 'Dana Pensiun',
  bisnis: 'Modal Bisnis',
};

/**
 * Maps raw onboarding goal slugs (e.g. "tabungan", "dana_darurat") to clean labels
 * while keeping custom target titles (e.g. "Dana Liburan Bali") intact.
 */
export function formatGoalLabel(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  const normalized = trimmed.toLowerCase();
  if (GOAL_SLUG_LABELS[normalized]) {
    return GOAL_SLUG_LABELS[normalized];
  }

  if (/^[a-z0-9_]+$/.test(trimmed)) {
    return trimmed
      .split('_')
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  }

  return trimmed;
}
