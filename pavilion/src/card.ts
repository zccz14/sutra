import type { SutraDetail } from './store';

export type CardTheme = 'light' | 'dark';
export type CardLang = 'en' | 'zh';

export const CARD_RENDER_VERSION = 'v2';

interface CardPalette {
  bg: string;
  surface: string;
  border: string;
  divider: string;
  fg: string;
  fgSecondary: string;
  muted: string;
  subtle: string;
  badgeBg: string;
  badgeFg: string;
  pillBg: string;
  pillFg: string;
  axiomBar: string;
  concreteBar: string;
  quoteRule: string;
}

const PALETTES: Record<CardTheme, CardPalette> = {
  light: {
    bg: '#ffffff',
    surface: '#fafafa',
    border: '#e4e4e7',
    divider: '#ececef',
    fg: '#09090b',
    fgSecondary: '#27272a',
    muted: '#71717a',
    subtle: '#a1a1aa',
    badgeBg: '#09090b',
    badgeFg: '#fafafa',
    pillBg: '#f4f4f5',
    pillFg: '#27272a',
    axiomBar: '#09090b',
    concreteBar: '#d4d4d8',
    quoteRule: '#09090b',
  },
  dark: {
    bg: '#0d1117',
    surface: '#161b22',
    border: '#27272a',
    divider: '#21262d',
    fg: '#fafafa',
    fgSecondary: '#e4e4e7',
    muted: '#a1a1aa',
    subtle: '#71717a',
    badgeBg: '#fafafa',
    badgeFg: '#09090b',
    pillBg: '#1c2128',
    pillFg: '#d4d4d8',
    axiomBar: '#fafafa',
    concreteBar: '#3f3f46',
    quoteRule: '#fafafa',
  },
};

const SANS_FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Inter', 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', sans-serif";
const MONO_FONT =
  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

export function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isCjkOrWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x11ff) ||
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x2ffff)
  );
}

/** Estimate rendered width in `em` units for proportional sans-serif fonts. */
export function estimateTextWidth(text: string, fontSize: number, mono = false): number {
  let units = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (isCjkOrWide(code)) {
      units += 1.02;
    } else if (mono) {
      units += 0.61;
    } else if ('ilI1|!.,:;`\'" '.includes(ch)) {
      units += 0.31;
    } else if ('MW@#%&'.includes(ch)) {
      units += 0.84;
    } else if (code >= 65 && code <= 90) {
      units += 0.68;
    } else {
      units += 0.55;
    }
  }
  return units * fontSize;
}

export function truncateText(
  text: string,
  maxWidthPx: number,
  fontSize: number,
  mono = false,
): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (estimateTextWidth(normalized, fontSize, mono) <= maxWidthPx) {
    return normalized;
  }
  const ellipsisW = estimateTextWidth('…', fontSize, mono);
  const budget = Math.max(maxWidthPx - ellipsisW, 0);
  let out = '';
  let used = 0;
  for (const ch of normalized) {
    const w = estimateTextWidth(ch, fontSize, mono);
    if (used + w > budget) break;
    out += ch;
    used += w;
  }
  return `${out.trimEnd()}…`;
}

export function wrapText(
  text: string,
  maxWidthPx: number,
  fontSize: number,
  maxLines: number,
): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized || maxLines <= 0) return [];

  const chars = Array.from(normalized);
  const lines: string[] = [];
  let idx = 0;

  while (idx < chars.length && lines.length < maxLines) {
    while (idx < chars.length && chars[idx] === ' ') idx++;
    if (idx >= chars.length) break;

    const isLastLine = lines.length === maxLines - 1;
    let line = '';
    let width = 0;
    let lastBreakIdx = -1;
    let lastBreakLineLen = 0;
    let cursor = idx;

    while (cursor < chars.length) {
      const ch = chars[cursor];
      const cw = estimateTextWidth(ch, fontSize, false);
      if (width + cw > maxWidthPx) break;
      line += ch;
      width += cw;
      if (ch === ' ' || isCjkOrWide(ch.codePointAt(0) ?? 0) || '—–-/·,;、。，；：'.includes(ch)) {
        lastBreakIdx = cursor + 1;
        lastBreakLineLen = line.length;
      }
      cursor++;
    }

    if (cursor >= chars.length) {
      lines.push(line.trimEnd());
      idx = cursor;
      break;
    }

    if (isLastLine) {
      const ellipsisW = estimateTextWidth('…', fontSize, false);
      let trimmed = line.trimEnd();
      while (trimmed.length > 0 && estimateTextWidth(trimmed, fontSize, false) + ellipsisW > maxWidthPx) {
        trimmed = trimmed.slice(0, -1).trimEnd();
      }
      lines.push(`${trimmed}…`);
      break;
    }

    // Prefer breaking at a natural boundary (space, CJK char, or punctuation) if not too early.
    if (lastBreakIdx > idx && lastBreakLineLen >= Math.max(4, Math.floor(line.length * 0.45))) {
      lines.push(line.slice(0, lastBreakLineLen).trimEnd());
      idx = lastBreakIdx;
    } else {
      lines.push(line.trimEnd());
      idx = cursor;
    }
  }

  return lines;
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatIsoDate(unixSec: number): string {
  if (!unixSec) return '';
  return new Date(unixSec * 1000).toISOString().slice(0, 10);
}

interface StripCell {
  isAbstract: boolean;
}

function buildStructureStrip(sutra: SutraDetail): StripCell[] {
  if (sutra.entries.length > 0) {
    const maxCells = 72;
    if (sutra.entries.length <= maxCells) {
      return sutra.entries.map((e) => ({ isAbstract: e.sliceCount === 0 }));
    }
    const cells: StripCell[] = [];
    for (let i = 0; i < maxCells; i++) {
      const start = Math.floor((i * sutra.entries.length) / maxCells);
      const end = Math.max(start + 1, Math.floor(((i + 1) * sutra.entries.length) / maxCells));
      let abs = 0;
      for (let j = start; j < end; j++) {
        if (sutra.entries[j]?.sliceCount === 0) abs++;
      }
      cells.push({ isAbstract: abs > (end - start) / 2 });
    }
    return cells;
  }

  const total = Math.max(sutra.contractCount, 1);
  const count = Math.min(total, 48);
  const absCells = Math.round((sutra.abstractCount / total) * count);
  return Array.from({ length: count }, (_, i) => ({ isAbstract: i < absCells }));
}

function renderLogo(x: number, y: number, p: CardPalette): string {
  return `<g transform="translate(${x}, ${y})">
    <rect width="26" height="26" rx="6" fill="${p.badgeBg}" />
    <path d="M7.3 7.7h11.4M7.3 11.4h8.1M7.3 15.0h11.4M7.3 18.7h6.5" stroke="${p.badgeFg}" stroke-width="1.7" stroke-linecap="round" />
    <circle cx="18.3" cy="18.7" r="1.25" fill="${p.badgeFg}" />
  </g>`;
}

export interface RenderCardOptions {
  theme?: CardTheme;
  lang?: CardLang;
  publicOrigin?: string;
  stale?: boolean;
  axiomText?: string;
  translatedFrom?: CardLang;
}

export function renderSutraCardSvg(sutra: SutraDetail, options: RenderCardOptions = {}): string {
  const theme: CardTheme = options.theme === 'dark' ? 'dark' : 'light';
  const lang: CardLang = options.lang === 'zh' ? 'zh' : 'en';
  const originHost = (options.publicOrigin ?? 'https://sutra.ntnl.io')
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  const p = PALETTES[theme];

  const W = 800;
  const PX = 28;
  const INNER_W = W - PX * 2; // 744

  // --- Row 1: Right-side badges ---
  const pills: Array<{ text: string; bg: string; fg: string; bold?: boolean }> = [];
  if (sutra.stars > 0) {
    pills.push({ text: `★ ${formatCompact(sutra.stars)}`, bg: p.pillBg, fg: p.pillFg });
  }
  if (sutra.language) {
    pills.push({
      text: truncateText(sutra.language, 96, 11, false),
      bg: p.pillBg,
      fg: p.pillFg,
    });
  }
  pills.push({
    text: lang === 'zh' ? '藏经阁 · SUTRA' : 'SUTRA v1',
    bg: p.badgeBg,
    fg: p.badgeFg,
    bold: true,
  });

  let rightCursor = W - PX;
  const pillSvgParts: string[] = [];
  for (let i = pills.length - 1; i >= 0; i--) {
    const pill = pills[i];
    const textW = estimateTextWidth(pill.text, 10.5, true);
    const pillW = Math.ceil(textW + 18);
    const pillX = rightCursor - pillW;
    pillSvgParts.push(
      `<g>
        <rect x="${pillX}" y="26" width="${pillW}" height="22" rx="4" fill="${pill.bg}" />
        <text x="${pillX + pillW / 2}" y="40.5" text-anchor="middle" fill="${pill.fg}" font-family="${MONO_FONT}" font-size="10.5" font-weight="${pill.bold ? '700' : '600'}" letter-spacing="${pill.bold ? '0.5' : '0.2'}">${escapeXml(pill.text)}</text>
      </g>`,
    );
    rightCursor = pillX - 8;
  }

  // Repo title on the left, bounded so it never collides with pills
  const titleX = PX + 36;
  const maxTitleW = Math.max(rightCursor - titleX - 16, 160);
  const fullTitle = `${sutra.owner}/${sutra.repo}`;
  const fullTitleW = estimateTextWidth(fullTitle, 17, true);
  let titleSvg: string;
  if (fullTitleW <= maxTitleW) {
    titleSvg = `<text x="${titleX}" y="43" font-family="${MONO_FONT}" font-size="17" letter-spacing="-0.3">
      <tspan fill="${p.muted}" font-weight="500">${escapeXml(sutra.owner)}</tspan><tspan fill="${p.subtle}" font-weight="400"> / </tspan><tspan fill="${p.fg}" font-weight="700">${escapeXml(sutra.repo)}</tspan>
    </text>`;
  } else {
    const clipped = truncateText(fullTitle, maxTitleW, 17, true);
    titleSvg = `<text x="${titleX}" y="43" fill="${p.fg}" font-family="${MONO_FONT}" font-size="17" font-weight="700" letter-spacing="-0.3">${escapeXml(clipped)}</text>`;
  }

  // --- Row 2: Opening Axiom Quote ---
  const firstEntry = sutra.entries[0];
  const axiomSource = options.axiomText || firstEntry?.text || sutra.firstAxiom || sutra.description || '';
  const axiomLines = wrapText(axiomSource, INNER_W - 38, 13.5, 3);
  const safeAxiomLines =
    axiomLines.length > 0
      ? axiomLines
      : [lang === 'zh' ? '已收录全序契约经卷，点击进入藏经阁阅读全文。' : 'Total-order contract store indexed in Sutra Pavilion.'];

  const quoteTop = 66;
  const lineH = 21;
  const quoteHeight = 44 + (safeAxiomLines.length - 1) * lineH + 20;
  const quoteBottom = quoteTop + quoteHeight;

  const axiomLabel = lang === 'zh' ? '01 · 卷首公理' : '01 · OPENING AXIOM';
  const translationBadge =
    options.translatedFrom && options.translatedFrom !== lang
      ? ` · ${options.translatedFrom}→${lang}`
      : '';
  const axiomTag = firstEntry
    ? `[${firstEntry.id} · ${firstEntry.sliceCount === 0 ? (lang === 'zh' ? '公理' : 'abstract') : `${firstEntry.sliceCount} ${lang === 'zh' ? '切片' : 'slices'}`}${translationBadge}]`
    : translationBadge
      ? `[${options.translatedFrom}→${lang}]`
      : '';

  const axiomLinesSvg = safeAxiomLines
    .map(
      (line, idx) =>
        `<text x="${PX + 18}" y="${quoteTop + 44 + idx * lineH}" fill="${p.fgSecondary}" font-family="${SANS_FONT}" font-size="13.5" font-weight="400">${escapeXml(line)}</text>`,
    )
    .join('\n    ');

  // --- Row 3: Total-Order Structure Strip ---
  const stripLabelY = quoteBottom + 24;
  const stripY = stripLabelY + 9;
  const stripH = 10;
  const stripBottom = stripY + stripH;

  const cells = buildStructureStrip(sutra);
  const gap = cells.length > 48 ? 1 : 2;
  const totalGap = gap * Math.max(cells.length - 1, 0);
  const cellW = Math.max((INNER_W - totalGap) / Math.max(cells.length, 1), 2);
  const cellsSvg = cells
    .map((cell, idx) => {
      const cx = (PX + idx * (cellW + gap)).toFixed(2);
      const cw = Math.max(cellW, 1.5).toFixed(2);
      return `<rect x="${cx}" y="${stripY}" width="${cw}" height="${stripH}" rx="1.5" fill="${cell.isAbstract ? p.axiomBar : p.concreteBar}" />`;
    })
    .join('');

  const stripHeading = lang === 'zh' ? '全序契约结构' : 'TOTAL-ORDER STRUCTURE';
  const concreteLegend =
    lang === 'zh'
      ? `具象 (${sutra.concreteCount})`
      : `Concrete (${sutra.concreteCount})`;
  const axiomLegend =
    lang === 'zh'
      ? `公理 (${sutra.abstractCount})`
      : `Axioms (${sutra.abstractCount})`;

  const concreteTextW = estimateTextWidth(concreteLegend, 10.5, false);
  const concreteTextX = W - PX;
  const concreteBoxX = concreteTextX - concreteTextW - 13;
  const axiomTextX = concreteBoxX - 14;
  const axiomTextW = estimateTextWidth(axiomLegend, 10.5, false);
  const axiomBoxX = axiomTextX - axiomTextW - 13;

  // --- Row 4: 4-Column Structural Analysis Metrics ---
  const metricsTop = stripBottom + 20;
  const colW = INNER_W / 4; // 186

  const scopeLabel = sutra.scope.include.length > 0 ? sutra.scope.include.join(', ') : 'src/**';
  const limitSub = sutra.limits.max_slice_lines
    ? lang === 'zh'
      ? `切片 ≤ ${sutra.limits.max_slice_lines} 行`
      : `≤ ${sutra.limits.max_slice_lines}L / slice`
    : lang === 'zh'
      ? 'Sutra v1 契约'
      : 'Sutra v1 store';

  const metrics: Array<{ label: string; value: string; sub: string; smaller?: boolean }> = [
    {
      label: lang === 'zh' ? '契约条目' : 'CONTRACTS',
      value: String(sutra.contractCount),
      sub:
        lang === 'zh'
          ? `${sutra.abstractCount} 公理 · ${sutra.concreteCount} 具象`
          : `${sutra.abstractCount} axioms · ${sutra.concreteCount} concrete`,
    },
    {
      label: lang === 'zh' ? '源码切片' : 'SOURCE SLICES',
      value: String(sutra.sliceCount),
      sub:
        lang === 'zh'
          ? `${sutra.totalSliceLines.toLocaleString('en-US')} 行绑定源码`
          : `${sutra.totalSliceLines.toLocaleString('en-US')} bound lines`,
    },
    {
      label: lang === 'zh' ? '纳管范围' : 'SCOPE',
      value: truncateText(scopeLabel, colW - 22, 14, true),
      sub: truncateText(sutra.sutraPath, colW - 22, 11, true),
      smaller: true,
    },
    {
      label: lang === 'zh' ? '经卷体量' : 'STORE SIZE',
      value: formatBytes(sutra.rawBytes),
      sub: limitSub,
    },
  ];

  const metricsSvg = metrics
    .map((m, i) => {
      const colX = PX + i * colW;
      const textX = i === 0 ? colX : colX + 14;
      const divider =
        i > 0
          ? `<line x1="${colX}" y1="${metricsTop + 4}" x2="${colX}" y2="${metricsTop + 50}" stroke="${p.divider}" stroke-width="1" />`
          : '';
      return `<g>
        ${divider}
        <text x="${textX}" y="${metricsTop + 11}" fill="${p.muted}" font-family="${MONO_FONT}" font-size="10" font-weight="600" letter-spacing="0.6">${escapeXml(m.label)}</text>
        <text x="${textX}" y="${metricsTop + 34}" fill="${p.fg}" font-family="${MONO_FONT}" font-size="${m.smaller ? '14' : '19'}" font-weight="700">${escapeXml(m.value)}</text>
        <text x="${textX}" y="${metricsTop + 50}" fill="${p.muted}" font-family="${SANS_FONT}" font-size="11">${escapeXml(m.sub)}</text>
      </g>`;
    })
    .join('\n  ');

  const metricsBottom = metricsTop + 56;

  // --- Row 5: Honest Snapshot Footer ---
  const footerLineY = metricsBottom + 14;
  const footerTextY = footerLineY + 23;
  const H = footerLineY + 37;

  const branchRef = sutra.commitSha
    ? `${sutra.defaultBranch}@${sutra.commitSha.slice(0, 7)}`
    : sutra.defaultBranch;
  const syncDate = formatIsoDate(sutra.fetchedAt);
  const footerLeftParts = [branchRef];
  if (syncDate) {
    footerLeftParts.push(lang === 'zh' ? `快照 ${syncDate}` : `Snapshot ${syncDate}`);
  }
  if (options.stale) {
    footerLeftParts.push(lang === 'zh' ? '缓存回退' : 'Cached');
  }
  const footerLeft = truncateText(footerLeftParts.join(' · '), 460, 10.5, true);
  const footerRight =
    lang === 'zh' ? `在 ${originHost} 读全经 →` : `Read on ${originHost} →`;

  const ariaTitle = `${sutra.displayName} — Sutra Pavilion Card (${sutra.contractCount} contracts)`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" role="img" aria-label="${escapeXml(ariaTitle)}">
  <title>${escapeXml(ariaTitle)}</title>
  <defs>
    <clipPath id="axiom-clip">
      <rect x="${PX}" y="${quoteTop}" width="${INNER_W}" height="${quoteHeight}" rx="8" />
    </clipPath>
  </defs>

  <!-- Card frame -->
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="12" fill="${p.bg}" stroke="${p.border}" stroke-width="1" />

  <!-- Header -->
  ${renderLogo(PX, 24, p)}
  ${titleSvg}
  ${pillSvgParts.join('\n  ')}

  <!-- Opening Axiom -->
  <rect x="${PX}" y="${quoteTop}" width="${INNER_W}" height="${quoteHeight}" rx="8" fill="${p.surface}" stroke="${p.divider}" stroke-width="1" />
  <g clip-path="url(#axiom-clip)">
    <rect x="${PX}" y="${quoteTop}" width="3.5" height="${quoteHeight}" fill="${p.quoteRule}" />
  </g>
  <text x="${PX + 18}" y="${quoteTop + 21}" fill="${p.muted}" font-family="${MONO_FONT}" font-size="10" font-weight="600" letter-spacing="0.7">${escapeXml(axiomLabel)}</text>
  ${axiomTag ? `<text x="${W - PX - 16}" y="${quoteTop + 21}" text-anchor="end" fill="${p.subtle}" font-family="${MONO_FONT}" font-size="10">${escapeXml(axiomTag)}</text>` : ''}
  ${axiomLinesSvg}

  <!-- Total-Order Structure Strip -->
  <text x="${PX}" y="${stripLabelY}" fill="${p.muted}" font-family="${MONO_FONT}" font-size="10" font-weight="600" letter-spacing="0.7">${escapeXml(stripHeading)}</text>
  <rect x="${axiomBoxX.toFixed(1)}" y="${stripLabelY - 8}" width="8" height="8" rx="1.5" fill="${p.axiomBar}" />
  <text x="${axiomTextX.toFixed(1)}" y="${stripLabelY}" text-anchor="end" fill="${p.muted}" font-family="${SANS_FONT}" font-size="10.5">${escapeXml(axiomLegend)}</text>
  <rect x="${concreteBoxX.toFixed(1)}" y="${stripLabelY - 8}" width="8" height="8" rx="1.5" fill="${p.concreteBar}" />
  <text x="${concreteTextX}" y="${stripLabelY}" text-anchor="end" fill="${p.muted}" font-family="${SANS_FONT}" font-size="10.5">${escapeXml(concreteLegend)}</text>
  <g>${cellsSvg}</g>

  <!-- 4-Column Metrics -->
  ${metricsSvg}

  <!-- Honest Snapshot Footer -->
  <line x1="${PX}" y1="${footerLineY}" x2="${W - PX}" y2="${footerLineY}" stroke="${p.divider}" stroke-width="1" />
  <text x="${PX}" y="${footerTextY}" fill="${p.muted}" font-family="${MONO_FONT}" font-size="10.5">${escapeXml(footerLeft)}</text>
  <text x="${W - PX}" y="${footerTextY}" text-anchor="end" fill="${p.fg}" font-family="${MONO_FONT}" font-size="11" font-weight="600">${escapeXml(footerRight)}</text>
</svg>`;
}

export function renderStatusCardSvg(opts: {
  owner: string;
  repo: string;
  code: string;
  message: string;
  theme?: CardTheme;
  lang?: CardLang;
  publicOrigin?: string;
}): string {
  const theme: CardTheme = opts.theme === 'dark' ? 'dark' : 'light';
  const lang: CardLang = opts.lang === 'zh' ? 'zh' : 'en';
  const originHost = (opts.publicOrigin ?? 'https://sutra.ntnl.io')
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  const p = PALETTES[theme];

  const W = 800;
  const H = 156;
  const PX = 28;
  const INNER_W = W - PX * 2;

  const badgeText = lang === 'zh' ? '藏经阁 · 未收录' : 'SUTRA · UNAVAILABLE';
  const badgeW = Math.ceil(estimateTextWidth(badgeText, 10.5, true) + 18);
  const badgeX = W - PX - badgeW;

  const title = truncateText(`${opts.owner}/${opts.repo}`, badgeX - (PX + 36) - 16, 17, true);
  const msgLines = wrapText(opts.message, INNER_W - 28, 12.5, 2);
  const firstMsgY = msgLines.length <= 1 ? 94 : 85;
  const msgSvg = msgLines
    .map(
      (line, idx) =>
        `<text x="${PX + 14}" y="${firstMsgY + idx * 19}" fill="${p.muted}" font-family="${SANS_FONT}" font-size="12.5">${escapeXml(line)}</text>`,
    )
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" role="img" aria-label="${escapeXml(`${opts.owner}/${opts.repo} — ${opts.code}`)}">
  <title>${escapeXml(`${opts.owner}/${opts.repo} — ${opts.code}`)}</title>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="12" fill="${p.bg}" stroke="${p.border}" stroke-width="1" />
  ${renderLogo(PX, 24, p)}
  <text x="${PX + 36}" y="43" fill="${p.fg}" font-family="${MONO_FONT}" font-size="17" font-weight="700">${escapeXml(title)}</text>
  <rect x="${badgeX}" y="26" width="${badgeW}" height="22" rx="4" fill="${p.pillBg}" />
  <text x="${badgeX + badgeW / 2}" y="40.5" text-anchor="middle" fill="${p.pillFg}" font-family="${MONO_FONT}" font-size="10.5" font-weight="600">${escapeXml(badgeText)}</text>
  <rect x="${PX}" y="66" width="${INNER_W}" height="48" rx="8" fill="${p.surface}" stroke="${p.divider}" stroke-width="1" />
  ${msgSvg}
  <text x="${PX}" y="138" fill="${p.subtle}" font-family="${MONO_FONT}" font-size="10.5">${escapeXml(opts.code)}</text>
  <text x="${W - PX}" y="138" text-anchor="end" fill="${p.muted}" font-family="${MONO_FONT}" font-size="10.5">${escapeXml(originHost)}</text>
</svg>`;
}
