import { createProject, importSurveyProject, defaultPointHeight, appendStakeout, removeFieldbookEntry, validateConfigurationNumber } from './src/model.mjs';
import { kilometresToMetres, radiansToGon } from './src/core/units.mjs';
import { fieldbookToCsv, CsvValidationError } from './src/io/csv.mjs';
import { createSurveyPlan } from './src/plan-view.mjs';

const element = id => document.getElementById(id);
const fixed = (value, digits = 3) => value.toFixed(digits);
let project = createProject();
let readSequence = 0;
let pendingFileRead = null;
let inputFileName = '';
const importModes = {
    csv: {
        label: 'CSV',
        instructions: 'Use Name,X,Y,Z,h or named Easting and Northing columns. Height h is optional.',
        extensions: 'CSV or TXT',
        accept: '.csv,.txt',
        placeholder: 'Name,Easting,Northing,Z,h'
    },
    landxml: {
        label: 'LandXML 1.1',
        instructions: 'Use LandXML 1.1. Exported coordinates keep the axes declared in the file.',
        extensions: 'XML, LandXML or TXT',
        accept: '.xml,.landxml,.txt',
        placeholder: '<LandXML version="1.1" …>'
    }
};
const currentMode = () => element('importMode').value;
const plan = createSurveyPlan(element('surveyPlan'), element('surveyPlanMarks'));

function textCell(row, value) {
    const cell = row.insertCell();
    cell.textContent = value;
    return cell;
}
function showFileWarning(message) {
    const warning = element('fileWarning');
    warning.textContent = message;
    warning.style.whiteSpace = 'pre-line';
    warning.classList.remove('hidden');
}
function clearFileWarning() {
    const warning = element('fileWarning');
    warning.textContent = '';
    warning.classList.add('hidden');
}
function reportError(error, prefix = '') {
    const detail = error instanceof CsvValidationError
        ? error.issues.slice(0, 8).map(issue => `Row ${issue.line}: ${issue.message}`).join('\n')
            + (error.issues.length > 8 ? `\n${error.issues.length - 8} additional issues.` : '')
        : error.message;
    showFileWarning(prefix + detail);
}
function invalidatePoints() {
    element('calculatePolar').disabled = true;
    element('polarResult').replaceChildren();
}
function requirePointLoad(message) {
    invalidatePoints();
    showFileWarning(message);
}
function renderImportInput(status) {
    const mode = importModes[currentMode()];
    const input = element('pointInput');
    element('selectedFile').hidden = !inputFileName;
    element('selectedFileName').textContent = inputFileName;
    element('selectedFileFormat').textContent = mode.label;
    element('csvSettings').hidden = currentMode() !== 'csv';
    element('importFormatInstructions').textContent = mode.instructions;
    element('importExtensions').textContent = mode.extensions + ' · up to 10 MB';
    element('fileInput').setAttribute('accept', mode.accept);
    element('pointInputLabel').textContent = mode.label + ' data';
    input.setAttribute('placeholder', mode.placeholder);
    element('loadPoints').disabled = !input.value.trim();
    element('importStatus').textContent = status;
}
function renderPlan() {
    const points = project.sourcePoints;
    const stations = new Set(project.setups.filter(setup => setup.kind === 'survey').map(setup => setup.pointId));
    plan.setPoints(points, stations);
    for (const id of ['surveyPlan', 'surveyPlanControls', 'surveyPlanHint']) {
        if (points.length) element(id).removeAttribute('hidden');
        else element(id).setAttribute('hidden', '');
    }
    const count = points.length;
    element('surveyPlanStatus').textContent = count
        ? `${count} coordinated ${count === 1 ? 'point' : 'points'} from ${project.sourceFiles[0].name}.`
        : 'The plan requires coordinated points. Raw observations are retained with this survey.';
}
function renderPoints() {
    const body = element('pointsTable').tBodies[0];
    body.replaceChildren();
    for (const point of project.sourcePoints) {
        const row = body.insertRow();
        textCell(row, point.name);
        for (const axis of ['e', 'n', 'z']) textCell(row, fixed(point[axis]));
        const role = project.setups.some(setup => setup.kind === 'survey' && setup.pointId === point.id) ? 'instrument' : 'target';
        const key = role === 'instrument' ? 'instrumentHeight' : 'targetHeight';
        const cell = textCell(row, project.pointDefaults[point.id]?.[key + 'Ambiguous'] ? 'varies' : fixed(defaultPointHeight(project, point.id, role)));
        cell.title = `${role} height default; raw observation heights are preserved separately.`;
    }
    const ids = project.sourcePoints.map(point => point.id);
    for (const id of ['stationPoint', 'orientPoint', 'targetPoint']) {
        const select = element(id);
        select.replaceChildren();
        for (const point of project.sourcePoints) select.add(new Option(point.name, point.id));
    }
    if (ids.length) {
        element('stationPoint').value = ids[0];
        element('orientPoint').value = ids[1] || ids[0];
        element('targetPoint').value = ids[2] || ids[1] || ids[0];
    }
}
function renderSurveyReduction() {
    const section = element('calculatedSurveySection');
    const result = project.surveyReduction;
    section.classList.toggle('hidden', !project.observations.length);
    if (!result) return;
    const { summary, profile } = result;
    element('surveyReductionSummary').textContent = `${summary.points} survey points; ${summary.computedShots} observation${summary.computedShots === 1 ? '' : 's'} reduced across ${summary.resolvedStations} resolved station${summary.resolvedStations === 1 ? '' : 's'}; ${summary.unresolvedStations} unresolved station${summary.unresolvedStations === 1 ? '' : 's'}. Unless a source correction reference is present, curvature/refraction uses R = ${profile.referenceRadius} m and k = ${profile.refractionCoefficient}. Atmospheric ppm and prism constants are not reapplied.`;
    const body = element('surveyReductionTable').tBodies[0];
    body.replaceChildren();
    for (const shot of result.shots) {
        const row = body.insertRow();
        textCell(row, shot.setupName || shot.setupId || '—');
        textCell(row, shot.name || '—');
        textCell(row, shot.purpose || '—');
        for (const value of [shot.e, shot.n, shot.z]) textCell(row, Number.isFinite(value) ? fixed(value) : '—');
        textCell(row, Number.isFinite(shot.residual3d) ? fixed(shot.residual3d) : '—');
        const status = textCell(row, shot.status);
        status.title = shot.correctionStatus
            ? `${shot.correctionStatus}\nReference radius: ${shot.referenceRadius} m; refraction coefficient: ${shot.refractionCoefficient}.`
            : shot.warnings?.join('\n') || '';
        if (shot.status === 'computed' && shot.residual3d != null) {
            status.title += `\n3D residual: ${shot.residual3d} m; ΔE ${shot.residual.e} m; ΔN ${shot.residual.n} m; ΔZ ${shot.residual.z} m`;
        }
    }
}
function renderFieldbook() {
    const body = element('Field-book-Table').tBodies[0];
    body.replaceChildren();
    for (const [index, entry] of project.fieldbook.entries()) {
        const row = body.insertRow();
        const stale = entry.sourceRevision !== project.revision;
        row.dataset.sourceRevision = String(entry.sourceRevision);
        row.title = `Source revision ${entry.sourceRevision}${stale ? ' — previous source; original coordinates and heights retained' : ''}`;
        const removeCell = row.insertCell();
        const remove = document.createElement('button');
        remove.textContent = '-';
        remove.setAttribute('aria-label', `Remove fieldbook row ${index + 1}`);
        remove.addEventListener('click', () => {
            project = removeFieldbookEntry(project, entry.id);
            renderFieldbook();
        });
        removeCell.append(remove);
        textCell(row, entry.station.name);
        const targetCell = textCell(row, entry.target.name + (stale ? ' *' : ''));
        targetCell.title = row.title;
        textCell(row, fixed(radiansToGon(entry.result.relativeAzimuth), 4));
        textCell(row, fixed(radiansToGon(entry.result.zenithAngle), 4));
        textCell(row, fixed(entry.result.slopeDistance));
        textCell(row, fixed(entry.result.targetHeight));
    }
}
function loadInput(text = element('pointInput').value) {
    element('calculatePolar').disabled = true;
    project = importSurveyProject(project, text, inputFileName || 'Manual points', {
        format: currentMode(),
        csvAxisOrder: element('csvAxisOrder').value,
        csvXYConvention: element('csvXYConvention').value
    });
    renderPoints();
    renderPlan();
    renderFieldbook();
    renderSurveyReduction();
    element('polarResult').replaceChildren();
    const notices = [];
    if (project.importSummary) {
        const summary = project.importSummary;
        notices.push(`LandXML 1.1: ${summary.documents} documents, ${summary.points} exported points, ${summary.setups} setups, ${summary.observations} raw observations (${summary.directionOnly} direction-only).`);
        notices.push(...new Set(project.diagnostics.map(item => item.message)));
        const reduction = project.surveyReduction;
        if (reduction) {
            notices.push(`Polar reduction: ${reduction.summary.computedShots} observations computed at ${reduction.summary.resolvedStations}/${reduction.summary.stations} stations; ${reduction.summary.unresolvedStations} unresolved.`);
            notices.push(...new Set(reduction.diagnostics.map(item => item.message)));
        }
    }
    if (project.fieldbook.length) notices.push('Rows marked * retain coordinates and heights from a previous source revision.');
    if (notices.length) showFileWarning(notices.join('\n')); else clearFileWarning();
    element('calculatePolar').disabled = project.sourcePoints.length === 0;
    const count = project.sourcePoints.length;
    renderImportInput(`${count} ${count === 1 ? 'point' : 'points'} loaded`);
}
function appendLine(parent, text = '', strong = false) {
    const node = document.createElement(strong ? 'strong' : 'span');
    node.textContent = text;
    parent.append(node, document.createElement('br'));
}
function renderResult(entry) {
    const result = entry.result;
    const container = element('polarResult');
    container.replaceChildren();
    appendLine(container, 'Results:', true);
    appendLine(container);
    appendLine(container, `Station: ${entry.station.name}`);
    appendLine(container, `Orient: ${entry.orientation.name}`);
    appendLine(container, `Target: ${entry.target.name}`);
    appendLine(container);
    appendLine(container, 'Distances:', true);
    appendLine(container, `Measured Horizontal Distance: ${fixed(result.horizontalDistance)} meters`);
    appendLine(container, `Sea Level Horizontal Distance: ${fixed(result.seaLevelHorizontalDistance)} meters`);
    appendLine(container, `Total Spatial Distance: ${fixed(result.slopeDistance)} meters`);
    appendLine(container, `Scale Factor: ${fixed(result.seaLevelScaleFactor, 6)}`);
    appendLine(container);
    appendLine(container, 'Angles:', true);
    appendLine(container, `Orientation Azimuth with North: ${fixed(radiansToGon(result.orientationAzimuth), 4)}ᵍ`);
    appendLine(container, `Target Azimuth with North: ${fixed(radiansToGon(result.targetAzimuth), 4)}ᵍ`);
    appendLine(container, `Relative Azimuth: ${fixed(radiansToGon(result.relativeAzimuth), 4)}ᵍ`);
    appendLine(container, `Zenith Angle: ${fixed(radiansToGon(result.zenithAngle), 4)}ᵍ`);
    appendLine(container);
    appendLine(container, 'Heights:', true);
    appendLine(container, `Station Ground Height: ${fixed(result.stationGroundElevation)} meters`);
    appendLine(container, `Station Instrument Height: ${fixed(result.instrumentHeight)} meters`);
    appendLine(container, `Target Ground Height: ${fixed(result.targetGroundElevation)} meters`);
    appendLine(container, `Target Prism Height: ${fixed(result.targetHeight)} meters`);
    appendLine(container, `Mean Ground Height: ${fixed(result.meanGroundHeight)} meters`);
}
function calculate() {
    if (element('calculatePolar').disabled) return;
    try {
        const stationId = element('stationPoint').value;
        const targetId = element('targetPoint').value;
        const radius = element('earthRadius');
        radius.removeAttribute('aria-invalid');
        let earthRadius;
        try {
            earthRadius = kilometresToMetres(validateConfigurationNumber(radius.value, 'Earth radius', { positive: true }));
        } catch (error) {
            radius.setAttribute('aria-invalid', 'true');
            throw error;
        }
        // The original CSV h column supplies role-specific defaults. The numerical API
        // still accepts independent heights for each setup and target observation.
        const added = appendStakeout(project, {
            stationId,
            orientationId: element('orientPoint').value,
            targetId,
            instrumentHeight: defaultPointHeight(project, stationId, 'instrument'),
            targetHeight: defaultPointHeight(project, targetId, 'target'),
            earthRadius
        });
        project = added.project;
        clearFileWarning();
        renderResult(added.entry);
        renderFieldbook();
    } catch (error) {
        reportError(error, 'Fieldbook row not added. ');
    }
}
element('loadPoints').addEventListener('click', async () => {
    const sequence = readSequence;
    if (pendingFileRead) await pendingFileRead;
    if (sequence !== readSequence || !element('pointInput').value.trim()) return;
    try {
        loadInput();
    } catch (error) {
        renderImportInput('Points not loaded');
        reportError(error, 'Import cancelled; the loaded points and fieldbook are unchanged.\n');
    }
});
element('importMode').addEventListener('change', () => {
    readSequence++;
    if (pendingFileRead) {
        pendingFileRead = null;
        inputFileName = '';
    }
    clearFileWarning();
    renderImportInput(element('pointInput').value.trim() ? 'Data ready to load in the selected format' : 'No file selected');
});
element('planZoomIn').addEventListener('click', () => plan.zoom(1.25));
element('planZoomOut').addEventListener('click', () => plan.zoom(0.8));
element('planFit').addEventListener('click', () => plan.fit());
renderImportInput('No file selected');

element('pointInput').addEventListener('input', () => {
    readSequence++;
    // Editing the textarea takes precedence over an in-flight file selection.
    pendingFileRead = null;
    inputFileName = '';
    element('fileInput').value = '';
    invalidatePoints();
    clearFileWarning();
    renderImportInput(element('pointInput').value.trim() ? 'Pasted data ready to load' : 'No file selected');
});
for (const [id, label] of [['csvAxisOrder', 'coordinate order'], ['csvXYConvention', 'X/Y convention']]) {
    element(id).addEventListener('change', () => {
        if (pendingFileRead || currentMode() !== 'csv' || !element('pointInput').value.trim()) return;
        if (element('calculatePolar').disabled) {
            clearFileWarning();
        } else {
            requirePointLoad(`CSV ${label} changed. Load the points before calculating.`);
            renderImportInput('Ready to reload');
        }
    });
}
function selectFile(files) {
    if (!files.length) return;
    if (files.length !== 1) {
        showFileWarning('Select one survey file at a time.');
        return;
    }
    const file = files[0];
    const mode = importModes[currentMode()];
    if (!mode.accept.split(',').some(extension => file.name.toLowerCase().endsWith(extension))) {
        showFileWarning(`This file does not match ${mode.label} mode. Choose ${mode.extensions}, or switch format.`);
        return;
    }
    if (file.size > 10 * 1024 * 1024) {
        showFileWarning('Maximum input size: 10 MB.');
        return;
    }

    const sequence = ++readSequence;
    inputFileName = file.name;
    element('pointInput').value = '';
    element('manualInput').open = false;
    invalidatePoints();
    clearFileWarning();
    renderImportInput('Reading file…');
    const pending = (async () => {
        await Promise.resolve();
        try {
            const text = await file.text();
            if (sequence !== readSequence) return;
            if (!text.trim()) throw new Error('The selected file is empty.');
            element('pointInput').value = text;
            renderImportInput('File ready to load');
        } catch (error) {
            if (sequence !== readSequence) return;
            renderImportInput('File could not be read');
            reportError(error);
        } finally {
            if (pendingFileRead === pending) pendingFileRead = null;
        }
    })();
    pendingFileRead = pending;
}
element('chooseFile').addEventListener('click', () => element('fileInput').click());
element('fileInput').addEventListener('change', event => {
    selectFile(event.target.files);
    event.target.value = '';
});
element('removeFile').addEventListener('click', () => {
    element('pointInput').value = '';
    readSequence++;
    pendingFileRead = null;
    inputFileName = '';
    invalidatePoints();
    clearFileWarning();
    renderImportInput('No file selected');
    element('chooseFile').focus();
});
const fileDrop = element('fileDrop');
fileDrop.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    fileDrop.classList.add('is-dragging');
});
fileDrop.addEventListener('dragleave', event => {
    if (!fileDrop.contains(event.relatedTarget)) fileDrop.classList.remove('is-dragging');
});
fileDrop.addEventListener('drop', event => {
    event.preventDefault();
    fileDrop.classList.remove('is-dragging');
    selectFile(event.dataTransfer.files);
});
for (const id of ['stationPoint', 'orientPoint', 'targetPoint']) {
    element(id).addEventListener('change', () => element('polarResult').replaceChildren());
}
element('earthRadius').addEventListener('input', () => {
    element('earthRadius').removeAttribute('aria-invalid');
    element('polarResult').replaceChildren();
});
element('calculatePolar').addEventListener('click', calculate);
element('downloadFieldbookCSV').addEventListener('click', () => {
    try {
        const url = URL.createObjectURL(new Blob([fieldbookToCsv(project.fieldbook, project.revision)], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'fieldbook.csv';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch (error) { reportError(error); }
});
