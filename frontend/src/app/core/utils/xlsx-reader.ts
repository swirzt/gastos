import { strFromU8, unzipSync } from 'fflate';
import { type RawSheetData } from './excel-import';

export const XLSX_LIMITS = {
  /** Máximo 15 MB para el archivo .xlsx comprimido. */
  maxCompressedBytes: 15 * 1024 * 1024,
  /** Máximo 10 MB descomprimidos por archivo XML interno. */
  maxSingleEntryBytes: 10 * 1024 * 1024,
  /** Máximo 30 MB descomprimidos en total entre todos los XML leídos. */
  maxTotalUncompressedBytes: 30 * 1024 * 1024,
  /** Ratio de compresión máximo permitido para entradas grandes (anti zip-bomb). */
  maxCompressionRatio: 100,
  /** Máximo de hojas y filas/columnas procesadas (evita sparse-row DoS como r="1048576"). */
  maxSheets: 60,
  maxRowsPerSheet: 20_000,
  maxColsPerRow: 120,
  maxSharedStrings: 100_000,
} as const;

const ALLOWED_XML_PATHS = new Set([
  'xl/workbook.xml',
  'xl/_rels/workbook.xml.rels',
  'xl/sharedStrings.xml',
  'xl/styles.xml',
]);

function isAllowedEntryPath(rawPath: string): boolean {
  const normalized = rawPath.replace(/^\/+/, '');
  // Bloquear path traversal y caracteres inválidos
  if (normalized.includes('..') || normalized.includes('\\') || normalized.includes('\0')) {
    return false;
  }
  if (ALLOWED_XML_PATHS.has(normalized)) return true;
  return /^xl\/worksheets\/[a-zA-Z0-9_-]+\.xml$/.test(normalized);
}

/**
 * Lector minimalista y endurecido de archivos .xlsx (OOXML).
 * Usa fflate (unzip puro, 0 dependencias) + DOMParser nativo del navegador.
 * Incluye defensas contra zip-bombs, path traversal, XML entity expansion (Billion Laughs),
 * XML malformado y ataques de filas dispersas (sparse row DoS).
 */
export function readXlsxBuffer(buffer: ArrayBuffer | Uint8Array): RawSheetData[] {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  if (bytes.byteLength < 4) {
    throw new Error('El archivo está vacío o corrupto.');
  }
  if (bytes.byteLength > XLSX_LIMITS.maxCompressedBytes) {
    throw new Error('El archivo supera el límite máximo permitido de 15 MB.');
  }
  // Validar firma mágica ZIP (PK\x03\x04)
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
    throw new Error('Formato no soportado: subí un archivo .xlsx válido (Office Open XML).');
  }

  let declaredTotalBytes = 0;
  let allowedCount = 0;
  let zipBombDetected = false;

  const files = unzipSync(bytes, {
    filter(file) {
      if (!isAllowedEntryPath(file.name)) {
        return false;
      }
      allowedCount++;
      if (allowedCount > XLSX_LIMITS.maxSheets + 10) {
        zipBombDetected = true;
        return false;
      }
      // En fflate UnzipFileInfo: file.originalSize = tamaño descomprimido, file.size = tamaño comprimido
      const uncompressedSize = file.originalSize;
      const compressedSize = file.size;

      if (uncompressedSize > XLSX_LIMITS.maxSingleEntryBytes) {
        zipBombDetected = true;
        return false;
      }
      // Chequeo anti zip-bomb por ratio de compresión para entradas > 512 KB descomprimidos
      if (
        uncompressedSize > 512 * 1024 &&
        compressedSize > 0 &&
        uncompressedSize / compressedSize > XLSX_LIMITS.maxCompressionRatio
      ) {
        zipBombDetected = true;
        return false;
      }
      declaredTotalBytes += uncompressedSize;
      if (declaredTotalBytes > XLSX_LIMITS.maxTotalUncompressedBytes) {
        zipBombDetected = true;
        return false;
      }
      return true;
    },
  });

  if (zipBombDetected) {
    throw new Error(
      'Archivo rechazado por seguridad: excede los límites de tamaño o ratio de compresión permitidos.',
    );
  }

  // Doble verificación sobre bytes reales descomprimidos (por si los headers ZIP fueron falsificados)
  let actualTotalBytes = 0;
  for (const [name, content] of Object.entries(files)) {
    if (content.byteLength > XLSX_LIMITS.maxSingleEntryBytes) {
      throw new Error(`La entrada "${name}" excede el tamaño máximo permitido.`);
    }
    actualTotalBytes += content.byteLength;
    if (actualTotalBytes > XLSX_LIMITS.maxTotalUncompressedBytes) {
      throw new Error('El contenido descomprimido del Excel excede el límite permitido (30 MB).');
    }
  }

  const parser = new DOMParser();

  const readXml = (path: string, required = false): Document | null => {
    const normalized = path.replace(/^\/+/, '');
    if (!isAllowedEntryPath(normalized)) {
      if (required) throw new Error(`Ruta XML no permitida: ${path}`);
      return null;
    }
    const entry = files[normalized];
    if (!entry) {
      if (required) throw new Error(`Archivo .xlsx inválido: falta ${normalized}.`);
      return null;
    }

    const xmlText = strFromU8(entry);
    // Defensa contra XML Entity Expansion (Billion Laughs / XXE)
    if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xmlText)) {
      throw new Error('Archivo rechazado por seguridad: contiene declaraciones DTD/ENTITY no permitidas.');
    }

    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) {
      throw new Error(`No se pudo parsear el XML interno (${normalized}).`);
    }
    return doc;
  };

  // 1. Shared Strings
  const sharedStrings: string[] = [];
  const ssDoc = readXml('xl/sharedStrings.xml');
  if (ssDoc) {
    const sis = ssDoc.getElementsByTagName('si');
    const maxSi = Math.min(sis.length, XLSX_LIMITS.maxSharedStrings);
    for (let i = 0; i < maxSi; i++) {
      const tNodes = sis[i].getElementsByTagName('t');
      let text = '';
      for (let j = 0; j < tNodes.length; j++) {
        text += tNodes[j].textContent ?? '';
      }
      sharedStrings.push(text);
    }
  }

  // 2. Styles: mapear cellXf index (atributo s="...") -> color RGB hex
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
  const wbDoc = readXml('xl/workbook.xml', true)!;
  const relsDoc = readXml('xl/_rels/workbook.xml.rels', true)!;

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
  const maxSheets = Math.min(sheetNodes.length, XLSX_LIMITS.maxSheets);
  const result: RawSheetData[] = [];

  for (let i = 0; i < maxSheets; i++) {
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

  const maxRowNodes = Math.min(rowNodes.length, XLSX_LIMITS.maxRowsPerSheet);
  for (let i = 0; i < maxRowNodes; i++) {
    const rowEl = rowNodes[i];
    const rAttr = rowEl.getAttribute('r');
    const rowIdx = rAttr ? Number(rAttr) - 1 : i;
    if (!Number.isFinite(rowIdx) || rowIdx < 0 || rowIdx >= XLSX_LIMITS.maxRowsPerSheet) {
      continue;
    }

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
      if (colIdx < 0 || colIdx >= XLSX_LIMITS.maxColsPerRow) continue;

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
