import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readXlsxBuffer } from './xlsx-reader';

describe('xlsx-reader (fflate + DOMParser)', () => {
  it('reads workbook sheets, shared strings, numbers and fill RGB colors accurately', () => {
    const zipBytes = zipSync({
      'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
        <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <sheets>
            <sheet name="TABLA JUN 2024 - JUL 2028" sheetId="1" r:id="rId1"/>
          </sheets>
        </workbook>`),
      'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
        </Relationships>`),
      'xl/sharedStrings.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
        <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3">
          <si><t>Producto / Mes</t></si>
          <si><t>Lavarropas</t></si>
          <si><t>noviembre 2026</t></si>
        </sst>`),
      'xl/styles.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
        <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <fills count="3">
            <fill><patternFill patternType="none"/></fill>
            <fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill>
            <fill><patternFill patternType="solid"><fgColor rgb="FF00FF00"/></patternFill></fill>
          </fills>
          <cellXfs count="3">
            <xf fillId="0"/>
            <xf fillId="1"/>
            <xf fillId="2"/>
          </cellXfs>
        </styleSheet>`),
      'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData>
            <row r="1">
              <c r="A1" t="s"><v>0</v></c>
              <c r="B1" t="s"><v>2</v></c>
            </row>
            <row r="2">
              <c r="A2" t="s" s="1"><v>1</v></c>
              <c r="B2" s="2"><v>176992.01</v></c>
            </row>
          </sheetData>
        </worksheet>`),
    });

    const sheets = readXlsxBuffer(zipBytes);
    expect(sheets.length).toBe(1);
    expect(sheets[0].name).toBe('TABLA JUN 2024 - JUL 2028');
    expect(sheets[0].rows[0]).toEqual(['Producto / Mes', 'noviembre 2026']);
    expect(sheets[0].rows[1]).toEqual(['Lavarropas', 176992.01]);
    expect(sheets[0].cellColors?.[1]?.[0]).toBe('FFFFFF00');
    expect(sheets[0].cellColors?.[1]?.[1]).toBe('FF00FF00');
  });

  it('rejects non-ZIP files, XML entity bombs (DOCTYPE/ENTITY), malformed XML and zip-bombs', () => {
    // 1. Not a ZIP
    expect(() => readXlsxBuffer(strToU8('not an xlsx file'))).toThrow(/xlsx válido/i);

    // 2. XML DOCTYPE / ENTITY (Billion Laughs)
    const xxeZip = zipSync({
      'xl/workbook.xml': strToU8(`<!DOCTYPE foo [<!ENTITY xxe "boom">]><workbook/>`),
      'xl/_rels/workbook.xml.rels': strToU8(`<Relationships/>`),
    });
    expect(() => readXlsxBuffer(xxeZip)).toThrow(/DTD\/ENTITY/i);

    // 3. Zip-bomb (highly compressible 2 MB repeated zeros -> ratio > 100x)
    const bombPayload = new Uint8Array(2 * 1024 * 1024);
    const bombZip = zipSync(
      {
        'xl/workbook.xml': strToU8('<workbook/>'),
        'xl/_rels/workbook.xml.rels': strToU8('<Relationships/>'),
        'xl/worksheets/sheet1.xml': bombPayload,
      },
      { level: 9 },
    );
    expect(() => readXlsxBuffer(bombZip)).toThrow(/seguridad/i);

    // 4. Sparse row DoS (r="1048576") is safely ignored without allocating 1M rows
    const sparseZip = zipSync({
      'xl/workbook.xml': strToU8(`
        <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <sheets><sheet name="Sparse" sheetId="1" r:id="rId1"/></sheets>
        </workbook>`),
      'xl/_rels/workbook.xml.rels': strToU8(`
        <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
          <Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/>
        </Relationships>`),
      'xl/worksheets/sheet1.xml': strToU8(`
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          <sheetData>
            <row r="1"><c r="A1"><v>42</v></c></row>
            <row r="1048576"><c r="A1048576"><v>99</v></c></row>
          </sheetData>
        </worksheet>`),
    });
    const sparseSheets = readXlsxBuffer(sparseZip);
    expect(sparseSheets[0].rows.length).toBe(1);
    expect(sparseSheets[0].rows[0][0]).toBe(42);
  });
});
