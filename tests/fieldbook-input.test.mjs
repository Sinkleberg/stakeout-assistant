import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { DOMParser } from '@xmldom/xmldom';

// Exercise the offline entry point against its own markup without a browser dependency.
function openFieldbook() {
    const html = fs.readFileSync(new URL('../dist/stakeout-assistant.html', import.meta.url), 'utf8');
    const document = new DOMParser().parseFromString(html, 'text/html');
    const control = id => document.getElementById(id);
    function addBrowserMethods(node) {
        const handlers = new Map();
        node.addEventListener = (name, handler) => handlers.set(name, handler);
        node.fire = (name, event = {}) => handlers.get(name)({ target: node, ...event });
        node.append = (...children) => children.forEach(child => node.appendChild(child));
        node.dataset = {};
        node.style = {};
        node.classList = { add() {}, remove() {}, toggle() {} };
        node.replaceChildren = () => { node.textContent = ''; };
        return node;
    }
    const create = document.createElement.bind(document);
    document.createElement = tag => addBrowserMethods(create(tag));
    for (const node of Array.from(document.getElementsByTagName('*'))) {
        if (!node.hasAttribute('id')) continue;
        addBrowserMethods(node);
        node.value = node.getAttribute('value') ?? '';
        node.disabled = node.hasAttribute('disabled');
        if (node.tagName === 'select') {
            node.value = node.getElementsByTagName('option')[0]?.getAttribute('value') ?? '';
            node.add = () => {};
        }
        if (node.tagName === 'table') {
            const body = node.getElementsByTagName('tbody')[0];
            node.tBodies = [body];
            body.replaceChildren = () => { body.textContent = ''; };
            body.insertRow = () => {
                const row = body.appendChild(document.createElement('tr'));
                row.insertCell = () => row.appendChild(document.createElement('td'));
                return row;
            };
        }
    }
    vm.runInNewContext(document.getElementsByTagName('script')[0].textContent, { document, DOMParser, Option: class {} });
    return control;
}

test('Offline Calculate stays disabled after an edit or rejected load until the new points load', async () => {
    const control = openFieldbook();
    const input = control('pointInput'), calculate = control('calculatePolar'), order = control('csvAxisOrder');
    const rows = control('Field-book-Table').tBodies[0].getElementsByTagName('tr');
    const load = () => control('loadPoints').fire('click');
    assert.equal(calculate.disabled, true);
    input.value = 'S,0,0,2\nR,0,10,2\nT,10,0,2';
    order.value = 'EN';
    await load();
    assert.equal(calculate.disabled, false);

    input.value = input.value.replace('T,10', 'T,20');
    input.fire('input');
    assert.equal(calculate.disabled, true);
    calculate.fire('click');
    assert.equal(rows.length, 0);
    order.value = 'header';
    order.fire('change');
    await load();
    assert.equal(calculate.disabled, true);
    calculate.fire('click');
    assert.match(control('fileWarning').textContent, /without a header/);
    assert.equal(rows.length, 0);

    order.value = 'EN';
    order.fire('change');
    await load();
    assert.equal(calculate.disabled, false);
    calculate.fire('click');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].getElementsByTagName('td')[5].textContent, '20.000');
    order.value = 'NE';
    order.fire('change');
    assert.equal(calculate.disabled, true);
});

test('A late file read cannot enable Calculate or replace newer input', async () => {
    const control = openFieldbook();
    const file = control('fileInput'), input = control('pointInput'), calculate = control('calculatePolar');
    const oldText = 'Name,E,N,Z\nS,0,0,2\nR,0,10,2\nT,10,0,2';
    const newText = oldText.replace('T,10', 'T,20');
    input.value = oldText;
    await control('loadPoints').fire('click');
    assert.equal(calculate.disabled, false);
    const read = Promise.withResolvers();
    file.files = [{ name: 'points.txt', size: oldText.length, text: () => read.promise }];
    file.fire('change');
    assert.equal(calculate.disabled, true);
    const loaded = control('loadPoints').fire('click');
    input.value = newText;
    input.fire('input');
    read.resolve(oldText);
    await loaded;
    assert.equal(input.value, newText);
    assert.equal(calculate.disabled, true);
});

test('An uploaded CSV with a conflicting header can be retried with the correct order', async () => {
    const control = openFieldbook();
    const file = control('fileInput'), order = control('csvAxisOrder'), calculate = control('calculatePolar');
    const text = 'Name,North,East,Z\nS,0,0,2\nR,10,0,2\nT,0,20,2';
    order.value = 'EN';
    file.files = [{ name: 'points.txt', size: text.length, text: async () => text }];
    file.fire('change');
    await control('loadPoints').fire('click');
    assert.equal(calculate.disabled, true);
    assert.equal(control('pointInput').value, text);
    assert.match(control('fileWarning').textContent, /header specifies North, East/);
    order.value = 'header';
    order.fire('change');
    await control('loadPoints').fire('click');
    assert.equal(calculate.disabled, false);
    calculate.fire('click');
    const cells = control('Field-book-Table').tBodies[0].getElementsByTagName('td');
    assert.equal(cells[3].textContent, '100.0000');
    assert.equal(cells[5].textContent, '20.000');
});

test('Changing the X/Y convention requires a reload and preserves historical fieldbook rows', async () => {
    const control = openFieldbook();
    const convention = control('csvXYConvention'), calculate = control('calculatePolar');
    const rows = control('Field-book-Table').tBodies[0].getElementsByTagName('tr');
    control('pointInput').value = 'Name,X,Y,Z,h\nS,20,50,10,1.5\nR,30,50,10,1.5\nT,20,60,10,1.5';
    assert.equal(convention.value, 'EN');
    await control('loadPoints').fire('click');
    calculate.fire('click');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].getElementsByTagName('td')[3].textContent, '300.0000');
    assert.equal(rows[0].getElementsByTagName('td')[5].textContent, '10.000');

    convention.value = 'NE';
    convention.fire('change');
    assert.equal(calculate.disabled, true);
    assert.match(control('fileWarning').textContent, /X\/Y convention changed/);
    calculate.fire('click');
    assert.equal(rows.length, 1);
    await control('loadPoints').fire('click');
    assert.equal(calculate.disabled, false);
    const stationCells = control('pointsTable').tBodies[0].getElementsByTagName('tr')[0].getElementsByTagName('td');
    assert.equal(stationCells[1].textContent, '50.000');
    assert.equal(stationCells[2].textContent, '20.000');
    calculate.fire('click');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].getElementsByTagName('td')[3].textContent, '300.0000');
    assert.match(rows[0].getElementsByTagName('td')[2].textContent, /\*/);
    assert.equal(rows[1].getElementsByTagName('td')[3].textContent, '100.0000');
    assert.equal(rows[1].getElementsByTagName('td')[5].textContent, '10.000');
});

test('An uploaded X/Y CSV uses the selected PREGEO convention', async () => {
    const control = openFieldbook();
    const text = 'Name,X,Y,Z,h\nS,20,50,10,1.5\nR,30,50,10,1.5\nT,20,60,10,1.5';
    control('csvXYConvention').value = 'NE';
    const file = control('fileInput');
    file.files = [{ name: 'pregeo-points.csv', size: text.length, text: async () => text }];
    file.fire('change');
    await control('loadPoints').fire('click');
    assert.equal(control('calculatePolar').disabled, false);
    control('calculatePolar').fire('click');
    const cells = control('Field-book-Table').tBodies[0].getElementsByTagName('td');
    assert.equal(cells[3].textContent, '100.0000');
    assert.equal(cells[5].textContent, '10.000');
});

test('Selecting a headerless CSV exposes its settings before importing any points', async () => {
    const control = openFieldbook();
    const file = control('fileInput');
    const text = 'S,0,0,2\nR,10,0,2\nT,0,20,2';
    file.files = [{ name: 'survey.csv', size: text.length, text: async () => text }];
    file.fire('change');
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(control('selectedFileName').textContent, 'survey.csv');
    assert.equal(control('csvSettings').hidden, false);
    assert.match(control('importFormatInstructions').textContent, /Name,X,Y,Z,h/);
    assert.equal(control('calculatePolar').disabled, true);
    assert.equal(control('pointsTable').tBodies[0].getElementsByTagName('tr').length, 0);

    control('csvAxisOrder').value = 'NE';
    await control('loadPoints').fire('click');
    assert.equal(control('calculatePolar').disabled, false);
    assert.equal(control('importStatus').textContent, '3 points loaded');
});

test('LandXML mode accepts XML in a TXT file and hides CSV settings', async () => {
    const control = openFieldbook();
    control('importMode').value = 'landxml';
    control('importMode').fire('change');
    const text = fs.readFileSync(new URL('./fixtures/leica-minimal.land.xml', import.meta.url), 'utf8');
    const files = [{ name: 'leica.txt', size: text.length, text: async () => text }];
    let prevented = false;
    control('fileDrop').fire('drop', { dataTransfer: { files }, preventDefault: () => { prevented = true; } });
    await control('loadPoints').fire('click');
    assert.equal(prevented, true);
    assert.equal(control('selectedFileName').textContent, 'leica.txt');
    assert.equal(control('selectedFileFormat').textContent, 'LandXML 1.1');
    assert.equal(control('csvSettings').hidden, true);
    assert.match(control('importFormatInstructions').textContent, /axes declared/);
    assert.equal(control('calculatePolar').disabled, false);
});

test('Mode changes and rejected imports keep the points, plan and fieldbook', async () => {
    const control = openFieldbook();
    const input = control('pointInput'), mode = control('importMode');
    const load = () => control('loadPoints').fire('click');
    const view = () => ['pointsTable', 'surveyPlanMarks', 'Field-book-Table'].map(id => control(id).toString());
    const csv = 'Name,E,N,Z\nA,900,2000,0\nB,900,2030,0\nC,940,2000,0';
    input.value = csv;
    await load();
    control('calculatePolar').fire('click');
    const original = view();

    mode.value = 'landxml';
    mode.fire('change');
    assert.deepEqual(view(), original);
    assert.equal(control('calculatePolar').disabled, false);
    await load();
    assert.match(control('fileWarning').textContent, /input is not XML/);
    assert.deepEqual(view(), original);

    input.value = '<LandXML>';
    input.fire('input');
    await load();
    assert.match(control('fileWarning').textContent, /Malformed XML/);
    assert.deepEqual(view(), original);
});

test('A raw-only LandXML import hides an old plan and reports retained observations', async () => {
    const control = openFieldbook();
    const input = control('pointInput'), mode = control('importMode');
    const load = () => control('loadPoints').fire('click');
    input.value = 'Name,E,N,Z\nA,900,2000,0';
    await load();
    assert.equal(control('surveyPlan').hasAttribute('hidden'), false);

    mode.value = 'landxml';
    mode.fire('change');
    const raw = fs.readFileSync(new URL('./fixtures/leica-minimal.land.xml', import.meta.url), 'utf8')
        .replace(/<CgPoints>[\s\S]*?<\/CgPoints>/, '')
        .replace('>2004 1003 101.2</TargetPoint>', '></TargetPoint>');
    input.value = raw;
    input.fire('input');
    await load();
    assert.equal(control('surveyPlan').hasAttribute('hidden'), true);
    assert.equal(control('surveyPlanMarks').childNodes.length, 0);
    assert.match(control('surveyPlanStatus').textContent, /requires coordinated points/);
    assert.match(control('fileWarning').textContent, /2 raw observations \(1 direction-only\)/);
});

test('Changing format cancels a pending read without replacing the active survey', async () => {
    const control = openFieldbook();
    const input = control('pointInput'), mode = control('importMode'), file = control('fileInput');
    input.value = 'Name,E,N,Z\nA,900,2000,0';
    await control('loadPoints').fire('click');
    const plot = control('surveyPlanMarks').toString();
    const delayed = Promise.withResolvers();
    file.files = [{ name: 'points.csv', size: 30, text: () => delayed.promise }];
    file.fire('change');
    const request = control('loadPoints').fire('click');
    mode.value = 'landxml';
    mode.fire('change');
    delayed.resolve('Name,E,N,Z\nB,940,2030,0');
    await request;
    assert.equal(input.value, '');
    assert.equal(control('surveyPlanMarks').toString(), plot);
});
