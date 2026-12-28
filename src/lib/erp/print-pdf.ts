import "server-only";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

/**
 * A printed document (P428): the blank Excel template drawn as a PDF, its
 * `[placeholder]`s filled. The template is read at every print, so a change made
 * in Excel is a change of the printout, with no code.
 *
 * The row holding `[line_no]` repeats per line; what is above it repeats on every
 * page and what is below it stays together on the last.
 */

export type PrintImage = { mime: string; data: Uint8Array };
export type PrintData = {
  /** The template's file name without ` (Template).xlsx`. */
  template: string;
  values: Record<string, string>;
  lines: Record<string, string>[];
  /** A cell holding only one of these placeholders is a picture; null leaves it empty. */
  images: Record<string, PrintImage | null>;
};

export const templatePath = (name: string) =>
  join(process.cwd(), "Contoh Dokumen Transaksi", "Untuk sistem", "Template Kosong", `${name} (Template).xlsx`);

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = { x: 40, y: 24 };
/** The scale the templates are set to print at. */
const SCALE = 0.95;
const PAD = 2;
const LINE_HEIGHT = 1.17;
const DEFAULT_ROW = 14.5;
const PLACEHOLDER = /\[([a-z_]+)\]/g;

type Border = { width: number; side: "top" | "bottom" | "left" | "right" };
type Box = { r: number; c: number; r2: number; c2: number; cell: ExcelJS.Cell };
type Template = {
  rows: number;
  cols: number;
  height: (r: number) => number;
  /** Left edge of each column, and the right edge of the last one. */
  x: number[];
  boxes: Box[];
  borders: Map<string, Border[]>;
  lineRow: number;
  /** The empty rows under the line row, kept while the lines are fewer. */
  blankRows: number;
};

const textOf = (cell: ExcelJS.Cell): string => {
  const v = cell.value;
  if (v && typeof v === "object" && "richText" in v) return v.richText.map((t) => t.text).join("");
  return v == null ? "" : String(v);
};

async function readTemplate(name: string): Promise<Template> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(templatePath(name));
  const sheet = book.worksheets[0];
  const cols = sheet.columnCount;
  const widths = Array.from({ length: cols }, (_, i) => sheet.getColumn(i + 1).width ?? 9);
  const perChar = (PAGE.width - 2 * MARGIN.x) / widths.reduce((a, w) => a + w, 0);
  const x = [MARGIN.x];
  for (const w of widths) x.push(x.at(-1)! + w * perChar);

  const merged = new Map<string, { r2: number; c2: number }>();
  const covered = new Set<string>();
  let rows = 0;
  for (const range of sheet.model.merges) {
    const [from, to] = range.split(":").map((a) => sheet.getCell(a).fullAddress);
    merged.set(`${from.row}:${from.col}`, { r2: to.row, c2: to.col });
    for (let r = from.row; r <= to.row; r++)
      for (let c = from.col; c <= to.col; c++) if (r !== from.row || c !== from.col) covered.add(`${r}:${c}`);
    rows = Math.max(rows, to.row);
  }

  const boxes: Box[] = [];
  const borders = new Map<string, Border[]>();
  for (let r = 1; r <= rows; r++)
    for (let c = 1; c <= cols; c++) {
      const cell = sheet.getCell(r, c);
      const key = `${r}:${c}`;
      const list = (["top", "bottom", "left", "right"] as const).flatMap((side) => {
        const style = cell.border?.[side]?.style;
        return style ? [{ side, width: style === "thick" ? 2 : style === "medium" ? 1.4 : 0.6 }] : [];
      });
      if (list.length) borders.set(key, list);
      if (!covered.has(key)) boxes.push({ r, c, r2: merged.get(key)?.r2 ?? r, c2: merged.get(key)?.c2 ?? c, cell });
    }

  const lineRow = boxes.find((b) => textOf(b.cell) === "[line_no]")?.r;
  if (!lineRow) throw new Error(`Template ${name} tidak memuat baris [line_no].`);
  const emptyLine = (r: number) => borders.has(`${r}:1`) && boxes.every((b) => b.r !== r || !textOf(b.cell));
  let blankRows = 0;
  while (emptyLine(lineRow + blankRows + 1)) blankRows++;
  return { rows, cols, height: (r) => (sheet.getRow(r).height ?? DEFAULT_ROW) * SCALE, x, boxes, borders, lineRow, blankRows };
}

/** Every placeholder a template names, for the test that each one is given. */
export async function placeholdersOf(name: string): Promise<string[]> {
  const t = await readTemplate(name);
  return [...new Set(t.boxes.flatMap((b) => [...textOf(b.cell).matchAll(PLACEHOLDER)].map((m) => m[1])))];
}

/** The text broken into lines no wider than `width`; a word longer than a line is cut. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width;
  return text.split("\n").flatMap((paragraph) => {
    const out: string[] = [];
    let line = "";
    for (let word of paragraph.split(" ")) {
      const joined = line ? `${line} ${word}` : word;
      if (fits(joined)) {
        line = joined;
        continue;
      }
      if (line) out.push(line);
      while (word.length > 1 && !fits(word)) {
        let n = word.length - 1;
        while (n > 1 && !fits(word.slice(0, n))) n--;
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    return [...out, line];
  });
}

const colour = (argb: string | undefined) => {
  const hex = /^[0-9A-F]{8}$/i.test(argb ?? "") ? argb!.slice(2) : "000000";
  const part = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  return rgb(part(0), part(2), part(4));
};

export async function printPdf(data: PrintData): Promise<Uint8Array> {
  const t = await readTemplate(data.template);
  const pdf = await PDFDocument.create();
  const [regular, bold, italic, boldItalic] = await Promise.all(
    [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique].map((f) => pdf.embedFont(f))
  );
  const known = new Set(regular.getCharacterSet());
  // The standard fonts hold Western characters only; one they lack prints as "?".
  const printable = (s: string) => [...s.replace(/\r\n?/g, "\n").replace(/\t/g, " ")].map((ch) => (ch === "\n" || known.has(ch.codePointAt(0)!) ? ch : "?")).join("");
  const images = new Map<string, PDFImage | null>();
  for (const [key, image] of Object.entries(data.images))
    images.set(key, image ? await (image.mime === "image/png" ? pdf.embedPng(image.data) : pdf.embedJpg(image.data)) : null);

  type Placed = { box: Box; image?: PDFImage | null; lines: string[]; font: PDFFont; size: number };
  type Section = { rows: number[]; heights: number[]; height: number; cells: Placed[] };

  /** Rows of the template with their text set; a row too low for its text grows. */
  const layout = (rows: number[], values: Record<string, string>): Section => {
    const heights = rows.map(t.height);
    const cells = t.boxes
      .filter((b) => rows.includes(b.r))
      .map((box): Placed => {
        const raw = textOf(box.cell);
        const { font: f, alignment: a } = box.cell;
        const font = f?.bold ? (f.italic ? boldItalic : bold) : f?.italic ? italic : regular;
        let size = (f?.size ?? 10) * SCALE;
        const alone = /^\[([a-z_]+)\]$/.exec(raw)?.[1];
        if (alone && images.has(alone)) return { box, image: images.get(alone), lines: [], font, size };
        const text = printable(raw.replace(PLACEHOLDER, (_, key: string) => values[key] ?? "").replace(/^, /, "")); // no city set: the date stands alone
        const width = t.x[box.c2] - t.x[box.c - 1] - 2 * PAD;
        if (a?.shrinkToFit) {
          const wide = Math.max(...text.split("\n").map((l) => font.widthOfTextAtSize(l, size)));
          if (wide > width) size *= width / wide;
        }
        const lines = !text ? [] : a?.wrapText ? wrap(text, font, size, width) : text.split("\n");
        const span = rows.map((r, i) => (r >= box.r && r <= box.r2 ? i : -1)).filter((i) => i >= 0);
        const missing = lines.length * size * LINE_HEIGHT + 2 * PAD - span.reduce((s, i) => s + heights[i], 0);
        if (missing > 0 && lines.length > 1) heights[span.at(-1)!] += missing;
        return { box, lines, font, size };
      });
    return { rows, heights, height: heights.reduce((s, h) => s + h, 0), cells };
  };

  const draw = (page: PDFPage, s: Section, top: number) => {
    const edge = [top];
    for (const h of s.heights) edge.push(edge.at(-1)! - h);
    const at = (r: number) => s.rows.indexOf(r);
    for (const { box, image, lines, font, size } of s.cells) {
      const x = t.x[box.c - 1];
      const width = t.x[box.c2] - x;
      const yTop = edge[at(box.r)];
      const yBottom = edge[at(box.r2) + 1];
      const height = yTop - yBottom;
      const fill = box.cell.fill;
      if (fill?.type === "pattern" && fill.pattern === "solid")
        page.drawRectangle({ x, y: yBottom, width, height, color: colour(fill.fgColor?.argb) });
      if (image) {
        const fit = image.scaleToFit(width - 2 * PAD, height - 2 * PAD);
        page.drawImage(image, { ...fit, x: x + (width - fit.width) / 2, y: yBottom + (height - fit.height) / 2 });
      }
      const { horizontal, vertical } = box.cell.alignment ?? {};
      const step = size * LINE_HEIGHT;
      const free = height - lines.length * step;
      let y = yTop - size - (vertical === "top" ? PAD : vertical === "middle" ? free / 2 : free - PAD);
      for (const line of lines) {
        const rest = width - font.widthOfTextAtSize(line, size);
        page.drawText(line, {
          x: x + (horizontal === "right" ? rest - PAD : horizontal === "center" ? rest / 2 : PAD),
          y,
          size,
          font,
          color: colour(box.cell.font?.color?.argb),
        });
        y -= step;
      }
    }
    s.rows.forEach((r, i) => {
      for (let c = 1; c <= t.cols; c++)
        for (const { side, width } of t.borders.get(`${r}:${c}`) ?? []) {
          const [left, right, up, down] = [t.x[c - 1], t.x[c], edge[i], edge[i + 1]];
          const y = side === "bottom" ? down : up;
          const x = side === "right" ? right : left;
          page.drawLine(
            side === "top" || side === "bottom"
              ? { start: { x: left, y }, end: { x: right, y }, thickness: width }
              : { start: { x, y: up }, end: { x, y: down }, thickness: width }
          );
        }
    });
  };

  const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const head = layout(range(1, t.lineRow - 1), data.values);
  const headOnly = layout(range(1, t.lineRow - 2), data.values);
  const tail = layout(range(t.lineRow + t.blankRows + 1, t.rows), data.values);
  const blank = layout([t.lineRow], {});
  const bottom = MARGIN.y + 10;

  let page!: PDFPage;
  let y = 0;
  const open = (s: Section) => {
    page = pdf.addPage([PAGE.width, PAGE.height]);
    draw(page, s, PAGE.height - MARGIN.y);
    y = PAGE.height - MARGIN.y - s.height;
  };
  const place = (s: Section) => {
    draw(page, s, y);
    y -= s.height;
  };

  open(head);
  for (const values of data.lines) {
    const line = layout([t.lineRow], { ...data.values, ...values });
    if (y - line.height < bottom) open(head);
    place(line);
  }
  // The template's empty rows fill what its own number of lines would, while the foot still fits.
  const spare = pdf.getPageCount() === 1 ? t.blankRows + 1 - data.lines.length : 0;
  for (let i = 0; i < spare && y - blank.height - tail.height >= bottom; i++) place(blank);
  if (y - tail.height < bottom) open(headOnly);
  place(tail);

  const pages = pdf.getPages();
  if (pages.length > 1)
    pages.forEach((p, i) => {
      const text = `Halaman ${i + 1} / ${pages.length}`;
      p.drawText(text, { x: PAGE.width - MARGIN.x - regular.widthOfTextAtSize(text, 7), y: MARGIN.y - 8, size: 7, font: regular });
    });
  pdf.setTitle(data.values.doc_title ?? data.template);
  return pdf.save();
}
