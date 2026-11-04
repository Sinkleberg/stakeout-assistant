import { requireFinite, radiansToGon } from '../core/units.mjs';

export class CsvValidationError extends Error {
    constructor(issues) {
        super(issues.map(issue => `Row ${issue.line}: ${issue.message}`).join('\n'));
        this.name = 'CsvValidationError';
        this.issues = issues;
    }
}
/** Small RFC-style reader: comma delimiter, escaped quotes, CRLF and quoted newlines. */
function readCsvRecords(text) {
    const rows = [];
    let fields = [], field = '', state = 'start', line = 1, startLine = 1;
    function endField() { fields.push(field); field = ''; state = 'start'; }
    function endRow() { endField(); if (fields.length > 1 || fields.some(value => value.trim() !== '')) rows.push({ fields, line: startLine }); fields = []; }
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        const newline = char === '\n' || char === '\r';
        if (state === 'quoted') {
            if (char === '"') {
                if (text[i + 1] === '"') { field += '"'; i++; }
                else state = 'afterQuote';
            } else if (newline) {
                field += '\n'; if (char === '\r' && text[i + 1] === '\n') i++; line++;
            } else field += char;
            continue;
        }
        if (char === ',') { endField(); continue; }
        if (newline) { endRow(); if (char === '\r' && text[i + 1] === '\n') i++; line++; startLine = line; continue; }
        if (state === 'afterQuote') {
            if (!/\s/.test(char)) throw new CsvValidationError([{ line, message: 'Unexpected characters after a closing quote.' }]);
            continue;
        }
        if (char === '"') {
            if (state === 'start' || field.trim() === '') { field = ''; state = 'quoted'; }
            else throw new CsvValidationError([{ line, message: 'Invalid quotes in CSV field.' }]);
        } else { field += char; if (!/\s/.test(char)) state = 'unquoted'; }
    }
    if (state === 'quoted') throw new CsvValidationError([{ line: startLine, message: 'Unclosed quoted field.' }]);
    endRow();
    return rows;
}
function headerAxisOrder(fields, csvXYConvention) {
    const names = fields.map(value => value.trim().toLowerCase());
    // Some field lists join the name and first axis labels, e.g. "nome NORD, EST, Quota, href".
    const joined = names[0].match(/^(\S+)\s+(\S+)$/);
    if (joined) names.splice(0, 1, joined[1], joined[2]);
    if (![4, 5].includes(names.length) || !['name', 'pointname', 'nome', 'punto'].includes(names[0]) ||
        !['z', 'elevation', 'quota'].includes(names[3])) return null;
    const [eastAxis, northAxis] = csvXYConvention === 'NE' ? ['y', 'x'] : ['x', 'y'];
    const east = [eastAxis, 'e', 'east', 'easting', 'est'];
    const north = [northAxis, 'n', 'north', 'northing', 'nord'];
    if (east.includes(names[1]) && north.includes(names[2])) return 'EN';
    if (north.includes(names[1]) && east.includes(names[2])) return 'NE';
    return null;
}
function csvNumber(value, label, line, issues, optional = false) {
    if (value === undefined || value.trim() === '') {
        if (optional) return 0;
        issues.push({ line, message: `${label} is missing.` }); return NaN;
    }
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) {
        issues.push({ line, message: `${label} is not numeric: use a decimal point.` }); return NaN;
    }
    const number = Number(value);
    if (!Number.isFinite(number)) issues.push({ line, message: `${label} must be a finite number.` });
    return number;
}
/** Headerless CSV and X/Y headers retain their legacy defaults unless explicitly configured. */
export function parsePointsCsv(text, { csvAxisOrder, csvXYConvention = 'EN' } = {}) {
    if (typeof text !== 'string') throw new TypeError('CSV input must be text.');
    if (csvAxisOrder !== undefined && !['header', 'EN', 'NE'].includes(csvAxisOrder)) throw new RangeError('Unknown CSV coordinate order.');
    if (!['EN', 'NE'].includes(csvXYConvention)) throw new RangeError('Unknown CSV X/Y convention.');
    if (text.length > 10 * 1024 * 1024) throw new CsvValidationError([{ line: 1, message: 'Maximum CSV size: 10 MB.' }]);
    const clean = text.replace(/^\uFEFF/, '');
    if (/^\s*(?:<\?xml|<(?:\w+:)?LandXML\b)/i.test(clean)) {
        throw new CsvValidationError([{ line: 1, message: 'LandXML requires the XML importer, not the CSV parser.' }]);
    }
    const records = readCsvRecords(clean), issues = [], points = [], defaults = {}, names = new Set();
    const firstRecord = records[0];
    const header = firstRecord && headerAxisOrder(firstRecord.fields, csvXYConvention);
    if (header) records.shift();
    if (!records.length) throw new CsvValidationError([{ line: 1, message: 'No points found in CSV input.' }]);
    if (csvAxisOrder === 'header' && !header) {
        throw new CsvValidationError([{ line: firstRecord.line, message: 'No coordinate header recognized. For rows without a header, select East, North or North, East and load the points again.' }]);
    }
    if (header && csvAxisOrder && csvAxisOrder !== 'header' && csvAxisOrder !== header) {
        const order = header === 'EN' ? 'East, North' : 'North, East';
        throw new CsvValidationError([{ line: firstRecord.line, message: `The CSV header specifies ${order}. Select that order or use the file header.` }]);
    }
    const axisOrder = header || csvAxisOrder || 'EN';
    for (const record of records) {
        const fields = record.fields.map(value => value.trim()), line = record.line;
        if (fields.length !== 4 && fields.length !== 5) {
            issues.push({ line, message: `Expected a point name, two coordinates, elevation and optional height; found ${fields.length} fields.` }); continue;
        }
        const [name, first, second, z, height] = fields;
        const [east, north] = axisOrder === 'NE' ? [second, first] : [first, second];
        if (!name) issues.push({ line, message: 'Point name is missing.' });
        else if (names.has(name)) issues.push({ line, message: `Duplicate point name: ${name}.` });
        names.add(name);
        const point = { id: `point-${points.length + 1}`, name,
            e: csvNumber(east, 'Easting', line, issues), n: csvNumber(north, 'Northing', line, issues), z: csvNumber(z, 'Z / Elevation', line, issues) };
        const h = csvNumber(height, 'Default h', line, issues, true);
        if (h < 0) issues.push({ line, message: 'Default h must not be negative.' });
        points.push(point);
        defaults[point.id] = { instrumentHeight: h, targetHeight: h };
    }
    if (issues.length) throw new CsvValidationError(issues);
    return { points, pointDefaults: defaults, source: { format: 'csv', axisOrder: axisOrder === 'NE' ? 'NEZ->ENZ' : 'XYZ=ENZ', csvXYConvention, text: clean } };
}
function encodeCsvCell(value, protectFormula = false) {
    let text = String(value ?? '');
    if (protectFormula && /^[=+\-@\t\r\n]/.test(text)) text = "'" + text;
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}
/** Export full-precision numbers from model records, never from rendered table cells. */
export function fieldbookToCsv(records, currentRevision) {
    const rows = [['Station', 'Point', 'Azimuth', 'Zenith', 'Distance', 'Target Height', 'Instrument Height', 'Orientation', 'Source Revision', 'Status']];
    for (const entry of records) {
        const result = entry.result;
        const row = [entry.station.name, entry.target.name,
            radiansToGon(result.relativeAzimuth), radiansToGon(result.zenithAngle), result.slopeDistance,
            result.targetHeight, result.instrumentHeight, entry.orientation.name,
            entry.sourceRevision, entry.sourceRevision === currentRevision ? 'current' : 'previous-source'];
        for (const i of [2, 3, 4, 5, 6, 8]) requireFinite(row[i], 'Fieldbook value');
        rows.push(row);
    }
    return '\uFEFF' + rows.map(row => row.map((value, index) => encodeCsvCell(value, [0, 1, 7].includes(index))).join(',')).join('\r\n');
}
