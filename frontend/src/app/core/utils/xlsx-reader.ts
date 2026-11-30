import { strFromU8, unzipSync } from 'fflate';
import { type RawSheetData } from './excel-import';

/**
 * Lector minimalista, seguro y sin vulnerabilidades de archivos .xlsx (OOXML).
 * Usa fflate (unzip puro, 0 dependencias) + DOMParser nativo del navegador.
 * Extrae tanto los valores de celda como los colores de relleno (fgColor/bgColor RGB).
 */
export function readXlsxBuffer(buffer: ArrayBuffer | Uint8Array): RawSheetData[] {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const files = unzipSync(bytes);
  const parser = new DOMParser();

  const readXml = (path: string): Document | null => {
    const normalized = path.replace(/^\/+/, '');
    const entry = files[normalized] ?? files[`xl/${normalized.replace(/^xl\//, '')}`];
    if (!entry) return null;
    return parser.parseFromString(strFromU8(entry), 'application/xml');
  };

  // 1. Shared Strings
  const sharedStrings: string[] = [];
  const ssDoc = readXml('xl/sharedStrings.xml');
  if (ssDoc) {
    const sis = ssDoc.getElementsByTagName('si');
    for (let i = 0; i < sis.length; i++) {
      const tNodes = sis[i].getElementsByTagName('t');
      let text = '';
      for (let j = 0; j < tNodes.length; j++) {
        text += tNodes[j].textContent ?? '';
      }
      sharedStrings.push(text);
    }
  }

  // 2. Styles: mapear cellXf index (atributo s="..." de la celda) -> color RGB hex
  const styleIndexToRgb: (string | null)[] = [];
  const stylesDoc = readXml('xl/styles.xml');
  if (stylesDoc) {
    const fillColors: (string | null)[] = [];
    const fillsContainer = stylesDoc.getElementsByTagName('fills')[0];
    if (fillsContainer) {
      const fills = fillsContainer.getElementsByTagName('fill');
      for (let i = 0; i < fills.length; i++) {
        const patternFill = fills[i].getElementsByTagName('patternFill')[0];
        const fg = patternFill?.getElementsByTagName('fgColor')[0];
        const bg = patternFill?.getElementsByTagName('bgColor')[0];
        const rgb = fg?.getAttribute('rgb') ?? bg?.getAttribute('rgb') ?? null;
        fillColors.push(rgb);
      }
    }

    const cellXfsContainer = stylesDoc.getElementsByTagName('cellXfs')[0];
    if (cellXfsContainer) {
      const xfs = cellXfsContainer.getElementsByTagName('xf');
      for (let i = 0; i < xfs.length; i++) {
        const fillIdRaw = xfs[i].getAttribute('fillId');
        const fillId = fillIdRaw != null ? Number(fillIdRaw) : -1;
        styleIndexToRgb.push(fillId >= 0 ? (fillColors[fillId] ?? null) : null);
      }
    }
  }

  // 3. Workbook + Relationships -> lista de hojas
  const wbDoc = readXml('xl/workbook.xml');
  const relsDoc = readXml('xl/_rels/workbook.xml.rels');
  if (!wbDoc || !relsDoc) {
    throw new Error('Archivo .xlsx inválido (falta workbook.xml).');
  }

  const relTargets = new Map<string, string>();
  const relNodes = relsDoc.getElementsByTagName('Relationship');
  for (let i = 0; i < relNodes.length; i++) {
    const id = relNodes[i].getAttribute('Id');
    const target = relNodes[i].getAttribute('Target');
    if (id && target) {
      relTargets.set(id, target);
    }
  }

  const sheetNodes = wbDoc.getElementsByTagName('sheet');
  const result: RawSheetData[] = [];

  for (let i = 0; i < sheetNodes.length; i++) {
    const sNode = sheetNodes[i];
    const name = sNode.getAttribute('name') ?? `Hoja ${i + 1}`;
    const rId =
      sNode.getAttribute('r:id') ??
      sNode.getAttributeNS(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
        'id',
      );
    if (!rId) continue;

    const target = relTargets.get(rId);
    if (!target) continue;

    const sheetPath = target.startsWith('/')
      ? target.slice(1)
      : target.startsWith('xl/')
        ? target
        : `xl/${target}`;

    const sheetDoc = readXml(sheetPath);
    if (!sheetDoc) continue;

    const { rows, cellColors } = parseWorksheetXml(sheetDoc, sharedStrings, styleIndexToRgb);
    result.push({ name, rows, cellColors });
  }

  return result;
}

function parseWorksheetXml(
  doc: Document,
  sharedStrings: string[],
  styleIndexToRgb: (string | null)[],
): { rows: unknown[][]; cellColors: (string | null)[][] } {
  const rowNodes = doc.getElementsByTagName('row');
  const rows: unknown[][] = [];
  const cellColors: (string | null)[][] = [];

  for (let i = 0; i < rowNodes.length; i++) {
    const rowEl = rowNodes[i];
    const rAttr = rowEl.getAttribute('r');
    const rowIdx = rAttr ? Number(rAttr) - 1 : i;
    if (!Number.isFinite(rowIdx) || rowIdx < 0) continue;

    while (rows.length <= rowIdx) {
      rows.push([]);
      cellColors.push([]);
    }

    const rowVals = rows[rowIdx];
    const rowCols = cellColors[rowIdx];

    const cells = rowEl.getElementsByTagName('c');
    for (let j = 0; j < cells.length; j++) {
      const cEl = cells[j];
      const ref = cEl.getAttribute('r') ?? '';
      const colIdx = ref ? colLettersToIndex(ref) : j;
      if (colIdx < 0 || colIdx > 200) continue;

      while (rowVals.length <= colIdx) rowVals.push(null);
      while (rowCols.length <= colIdx) rowCols.push(null);

      const styleAttr = cEl.getAttribute('s');
      if (styleAttr != null) {
        const sIdx = Number(styleAttr);
        if (Number.isFinite(sIdx) && sIdx >= 0) {
          rowCols[colIdx] = styleIndexToRgb[sIdx] ?? null;
        }
      }

      const cellType = cEl.getAttribute('t');
      if (cellType === 'inlineStr') {
        const tNodes = cEl.getElementsByTagName('t');
        let text = '';
        for (let k = 0; k < tNodes.length; k++) {
          text += tNodes[k].textContent ?? '';
        }
        rowVals[colIdx] = text;
        continue;
      }

      const vEl = cEl.getElementsByTagName('v')[0];
      if (!vEl || vEl.textContent == null) continue;
      const rawText = vEl.textContent;

      if (cellType === 's') {
        const ssIdx = Number(rawText);
        rowVals[colIdx] = sharedStrings[ssIdx] ?? '';
      } else if (cellType === 'b') {
        rowVals[colIdx] = rawText === '1';
      } else if (cellType === 'str' || cellType === 'e') {
        rowVals[colIdx] = rawText;
      } else {
        const num = Number(rawText);
        rowVals[colIdx] = Number.isFinite(num) ? num : rawText;
      }
    }
  }

  return { rows, cellColors };
}

function colLettersToIndex(cellRef: string): number {
  let idx = 0;
  for (let i = 0; i < cellRef.length; i++) {
    const code = cellRef.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      idx = idx * 26 + (code - 64);
    } else if (code >= 97 && code <= 122) {
      idx = idx * 26 + (code - 96);
    } else {
      break;
    }
  }
  return idx - 1;
}
