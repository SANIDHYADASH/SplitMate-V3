import path from 'node:path';
import { Document, Font, Page, renderToBuffer, StyleSheet, Text, View } from '@react-pdf/renderer';
import { formatMoneyCompact } from '@/lib/domain/money';
import { generatedLabel } from '@/lib/reports/build';
import {
  columnWidth,
  formatCell,
  tableTotals,
  type ReportChart,
  type ReportColumn,
  type ReportDocument,
  type ReportRow,
  type ReportTable,
} from '@/lib/reports/model';

const FONT = 'Geist';
const BRAND = '#0f766e';
const BRAND_SOFT = '#e6f2f1';
const INK = '#0b1220';
const MUTED = '#374151';
const LINE = '#d1d5db';

let fontsReady = false;

/** Geist covers ₹ € £ ¥, which the built-in PDF fonts (WinAnsi) cannot draw. */
function registerFonts() {
  if (fontsReady) return;
  const file = (cut: string) => path.join(process.cwd(), 'src', 'lib', 'export', 'fonts', `Geist-${cut}.ttf`);
  Font.register({
    family: FONT,
    fonts: [
      { src: file('Regular'), fontWeight: 400 },
      { src: file('Medium'), fontWeight: 500 },
      { src: file('SemiBold'), fontWeight: 600 },
      { src: file('Bold'), fontWeight: 700 },
    ],
  });
  // Keep words whole – automatic hyphenation splits names and amounts.
  Font.registerHyphenationCallback((word) => [word]);
  fontsReady = true;
}

const styles = StyleSheet.create({
  page: {
    fontFamily: FONT,
    fontWeight: 500,
    fontSize: 9,
    color: INK,
    paddingTop: 54,
    paddingBottom: 48,
    paddingHorizontal: 36,
  },
  header: {
    position: 'absolute',
    top: 20,
    left: 36,
    right: 36,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: BRAND,
  },
  brand: { fontSize: 11, fontWeight: 700, color: BRAND },
  headerText: { fontSize: 8, color: MUTED },
  footer: {
    position: 'absolute',
    bottom: 20,
    left: 36,
    right: 36,
    flexDirection: 'row',
    justifyContent: 'space-between',
    fontSize: 7.5,
    color: MUTED,
  },
  title: { fontSize: 18, fontWeight: 700, marginBottom: 2 },
  subtitle: { fontSize: 10, color: MUTED, marginBottom: 8 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
  chip: {
    fontSize: 7.5,
    color: INK,
    backgroundColor: '#f3f4f6',
    borderRadius: 3,
    paddingVertical: 2,
    paddingHorizontal: 5,
    marginRight: 4,
    marginBottom: 4,
  },
  section: { marginTop: 10 },
  sectionTitle: { fontSize: 11, fontWeight: 600, color: BRAND, marginBottom: 6 },
  // Tables
  row: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: LINE },
  headRow: {
    flexDirection: 'row',
    backgroundColor: BRAND_SOFT,
    borderBottomWidth: 1,
    borderBottomColor: BRAND,
  },
  totalRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: BRAND,
    backgroundColor: '#f3f4f6',
    fontWeight: 700,
  },
  cell: { paddingVertical: 3.5, paddingHorizontal: 4 },
  headCell: { fontSize: 7.5, fontWeight: 600, color: INK },
  empty: { fontSize: 8.5, color: MUTED, paddingVertical: 8 },
  notes: { marginTop: 12 },
  note: { fontSize: 7.5, color: MUTED, marginBottom: 2 },
  // Charts
  chartBox: { borderWidth: 1, borderColor: LINE, borderRadius: 4, padding: 8 },
  columns: { flexDirection: 'row', alignItems: 'flex-end', height: 110 },
  column: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%', marginHorizontal: 1 },
  columnLabel: { fontSize: 6, color: MUTED, marginTop: 3, height: 8 },
  barRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  barLabel: { width: '28%', fontSize: 8, paddingRight: 6 },
  barTrack: { flex: 1, height: 7, backgroundColor: '#f3f4f6', borderRadius: 3 },
  barValue: { width: '22%', fontSize: 8, textAlign: 'right' },
});

const isNumeric = (column: ReportColumn) =>
  column.type === 'money' || column.type === 'count' || column.type === 'percent';

function TableView({
  table,
  doc,
  rows = table.rows,
  continued = false,
  last = true,
}: {
  table: ReportTable;
  doc: ReportDocument;
  /** Slice of the table's rows shown here (long tables are split across pages). */
  rows?: ReportTable['rows'];
  continued?: boolean;
  /** Whether this slice ends the table (the totals row goes there). */
  last?: boolean;
}) {
  const totals = table.totals && last ? tableTotals(table) : null;
  const flex = (column: ReportColumn) => ({ flex: columnWidth(column) });
  const align = (column: ReportColumn) => ({
    textAlign: isNumeric(column) ? ('right' as const) : ('left' as const),
  });
  return (
    <View style={continued ? undefined : styles.section}>
      <Text style={styles.sectionTitle} minPresenceAhead={40}>
        {continued ? `${table.title} (continued)` : table.title}
      </Text>
      <View style={styles.headRow} wrap={false}>
        {table.columns.map((column) => (
          <Text key={column.key} style={[styles.cell, styles.headCell, flex(column), align(column)]}>
            {column.label}
          </Text>
        ))}
      </View>
      {table.rows.length === 0 ? (
        <Text style={styles.empty}>{table.emptyMessage}</Text>
      ) : (
        rows.map((row, i) => (
          <View key={i} style={styles.row} wrap={false}>
            {table.columns.map((column) => (
              <Text key={column.key} style={[styles.cell, flex(column), align(column)]}>
                {formatCell(row.cells[column.key] ?? null, column.type, doc, column.signed)}
              </Text>
            ))}
          </View>
        ))
      )}
      {totals && table.rows.length > 0 && (
        <View style={styles.totalRow} wrap={false}>
          {table.columns.map((column, i) => (
            <Text key={column.key} style={[styles.cell, flex(column), align(column)]}>
              {i === 0
                ? 'Total'
                : totals[column.key] === null
                  ? ''
                  : formatCell(totals[column.key]!, column.type, doc, column.signed)}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

const MAX_BARS = 12;

function ChartView({ chart, doc }: { chart: ReportChart; doc: ReportDocument }) {
  if (chart.kind === 'columns') {
    const max = Math.max(0, ...chart.points.map((p) => p.valueMinor));
    // Label at most ~16 columns so the axis stays readable.
    const every = Math.max(1, Math.ceil(chart.points.length / 16));
    return (
      <View style={styles.section} wrap={false}>
        <Text style={styles.sectionTitle}>{chart.title}</Text>
        <View style={styles.chartBox}>
          <Text style={{ fontSize: 7, color: MUTED, marginBottom: 4 }}>
            Highest: {formatCell(max, 'money', doc)}
          </Text>
          <View style={styles.columns}>
            {chart.points.map((p, i) => (
              <View key={p.key} style={styles.column}>
                <View
                  style={{
                    width: '80%',
                    height: max > 0 ? `${(p.valueMinor / max) * 100}%` : 0,
                    minHeight: p.valueMinor > 0 ? 1 : 0,
                    backgroundColor: i === chart.points.length - 1 ? BRAND : '#99c7c2',
                    borderTopLeftRadius: 2,
                    borderTopRightRadius: 2,
                  }}
                />
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row' }}>
            {chart.points.map((p, i) => (
              <Text key={p.key} style={[styles.columnLabel, { flex: 1, textAlign: 'center' }]}>
                {i % every === 0 ? p.label : ''}
              </Text>
            ))}
          </View>
        </View>
      </View>
    );
  }

  const items = chart.items.slice(0, MAX_BARS);
  const max = Math.max(0, ...items.map((i) => i.valueMinor));
  return (
    <View style={styles.section} wrap={false}>
      <Text style={styles.sectionTitle}>{chart.title}</Text>
      <View style={styles.chartBox}>
        {items.length === 0 ? (
          <Text style={styles.empty}>Nothing to show for this period.</Text>
        ) : (
          items.map((item) => (
            <View key={item.key} style={styles.barRow}>
              <Text style={styles.barLabel}>{item.label}</Text>
              <View style={styles.barTrack}>
                <View
                  style={{
                    width: max > 0 ? `${(Math.max(0, item.valueMinor) / max) * 100}%` : 0,
                    height: '100%',
                    borderRadius: 3,
                    backgroundColor: item.color ?? BRAND,
                  }}
                />
              </View>
              <Text style={styles.barValue}>{formatMoneyCompact(item.valueMinor, doc.currency)}</Text>
            </View>
          ))
        )}
        {chart.items.length > MAX_BARS && (
          <Text style={styles.note}>
            Showing the top {MAX_BARS} of {chart.items.length}; the full list is in the table below.
          </Text>
        )}
      </View>
    </View>
  );
}

/**
 * Long tables are split into explicit pages: react-pdf re-lays out everything left over at each automatic
 * page break, so a long table in one flow grows quadratically (1,000 rows ≈ 26 s) while explicit pages stay
 * linear. Rows are packed by an estimate of their wrapped height (cell text width ÷ column width); the pages
 * keep `wrap` as a fallback should the estimate come up short.
 */
const PAGE = {
  portrait: { width: 595 - 72, height: 842 - 54 - 48 },
  landscape: { width: 842 - 72, height: 595 - 54 - 48 },
} as const;
type Orientation = keyof typeof PAGE;
/** Section title plus a header row that may wrap to two lines. */
const TABLE_CHROME_HEIGHT = 56;
const LINE_HEIGHT = 11.5;
const ROW_PADDING = 8;
/** Upper bound of Geist Medium's average glyph width at 9 pt (digits and lowercase are narrower). */
const CHAR_WIDTH = 5.3;

function rowHeight(row: ReportRow, table: ReportTable, doc: ReportDocument, width: number): number {
  const units = table.columns.reduce((sum, c) => sum + columnWidth(c), 0);
  let lines = 1;
  for (const column of table.columns) {
    const text = formatCell(row.cells[column.key] ?? null, column.type, doc, column.signed);
    const cellWidth = (width * columnWidth(column)) / units - 8;
    lines = Math.max(lines, Math.ceil((text.length * CHAR_WIDTH) / cellWidth));
  }
  return lines * LINE_HEIGHT + ROW_PADDING;
}

/** Splits a table's rows into page-sized groups (the last group leaves room for the totals row). */
export function paginateRows(
  table: ReportTable,
  doc: ReportDocument,
  orientation: Orientation,
): ReportRow[][] {
  const { width, height } = PAGE[orientation];
  const budget = height - TABLE_CHROME_HEIGHT;
  const pages: ReportRow[][] = [[]];
  let used = 0;
  for (const row of table.rows) {
    const h = rowHeight(row, table, doc, width);
    if (used + h > budget && pages.at(-1)!.length > 0) {
      pages.push([]);
      used = 0;
    }
    pages.at(-1)!.push(row);
    used += h;
  }
  if (table.totals && used + LINE_HEIGHT + ROW_PADDING > budget && pages.at(-1)!.length > 1) {
    pages.push([pages.at(-1)!.pop()!]);
  }
  return pages;
}

function PageChrome({ doc }: { doc: ReportDocument }) {
  return (
    <>
      <View style={styles.header} fixed>
        <Text style={styles.brand}>SplitMate</Text>
        <Text style={styles.headerText}>
          {doc.title} · {doc.subtitle}
        </Text>
      </View>
      <View style={styles.footer} fixed>
        <Text>{generatedLabel(doc)}</Text>
        <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
      </View>
    </>
  );
}

/** Tables up to this many rows flow on the first page; longer ones get their own pages. */
const INLINE_ROWS = 20;

export function pdfOrientation(doc: ReportDocument): Orientation {
  return doc.tables.some((t) => t.columns.length > 6) ? 'landscape' : 'portrait';
}

export function ReportPdf({ doc }: { doc: ReportDocument }) {
  const orientation = pdfOrientation(doc);
  const inline = doc.tables.filter((t) => t.rows.length <= INLINE_ROWS);
  const paged = doc.tables.filter((t) => t.rows.length > INLINE_ROWS);
  return (
    <Document
      title={`${doc.title} – ${doc.subtitle}`}
      author="SplitMate"
      creator="SplitMate"
      producer="SplitMate"
    >
      <Page size="A4" orientation={orientation} style={styles.page} wrap>
        <PageChrome doc={doc} />

        <Text style={styles.title}>{doc.title}</Text>
        <Text style={styles.subtitle}>
          {doc.subtitle} · {doc.period}
        </Text>
        {doc.filters.length > 0 && (
          <View style={styles.filters}>
            {doc.filters.map((f) => (
              <Text key={f.label} style={styles.chip}>
                {f.label}: {f.value}
              </Text>
            ))}
          </View>
        )}

        {doc.charts.map((chart) => (
          <ChartView key={chart.id} chart={chart} doc={doc} />
        ))}
        {inline.map((table) => (
          <TableView key={table.id} table={table} doc={doc} />
        ))}

        {doc.notes.length > 0 && (
          <View style={styles.notes} wrap={false}>
            {doc.notes.map((note) => (
              <Text key={note} style={styles.note}>
                {note}
              </Text>
            ))}
          </View>
        )}
      </Page>

      {paged.flatMap((table) => {
        const pages = paginateRows(table, doc, orientation);
        return pages.map((rows, i) => (
          <Page key={`${table.id}-${i}`} size="A4" orientation={orientation} style={styles.page} wrap>
            <PageChrome doc={doc} />
            <TableView table={table} doc={doc} rows={rows} continued={i > 0} last={i === pages.length - 1} />
          </Page>
        ));
      })}
    </Document>
  );
}

export async function renderReportPdf(doc: ReportDocument): Promise<Uint8Array> {
  registerFonts();
  const buffer = await renderToBuffer(<ReportPdf doc={doc} />);
  return new Uint8Array(buffer);
}
