import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createProject, importCsvProject, appendStakeout, defaultPointHeight } from '../src/model.mjs';
import { fieldbookToCsv } from '../src/io/csv.mjs';
import { gonToRadians } from '../src/core/units.mjs';

function readFieldbook(fileName) {
    return fs.readFileSync(new URL(`./fixtures/${fileName}`, import.meta.url), 'utf8').trim().split(/\r?\n/).map(line => {
        const [type, name, direction, zenith, distance, targetHeight] = line.split('|');
        assert.equal(type, '2');
        return { name, direction: Number(direction), zenith: Number(zenith), distance: Number(distance), targetHeight: Number(targetHeight) };
    });
}

// Preserve both supplied files verbatim. Their names do not describe their roles:
// fieldbook_pregeo is the 16-row stakeout export, and fieldbook_output_pregeo
// contains the 22 measured observations, starting with 17 from station 100.
const exported = readFieldbook('fieldbook_pregeo.txt');
const measured = readFieldbook('fieldbook_output_pregeo.txt').slice(0, 17);
const orientationReading = measured.find(row => row.name === '200').direction;
const mod400 = angle => ((angle % 400) + 400) % 400;
const angleDifference = (a, b) => mod400(a - b + 200) - 200;
const close = (actual, expected, tolerance = 1e-8) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);

// The original coordinate CSV was not supplied. Reconstruct a local frame from
// the rounded stakeout rows, with its orientation along legacy North and its
// station at the origin. This exercises import -> model -> fieldbook export;
// it does not reproduce the original absolute coordinates or a PREGEO adjustment.
function reconstructedCsv() {
    const rows = ['Name,X,Y,Z,h', '100,0,0,0,1.53', '200,0,10,0,1.53'];
    for (const shot of exported) {
        const horizontal = shot.distance * Math.sin(gonToRadians(shot.zenith));
        const x = horizontal * Math.sin(gonToRadians(shot.direction));
        const y = horizontal * Math.cos(gonToRadians(shot.direction));
        const z = shot.distance * Math.cos(gonToRadians(shot.zenith)) + 1.53 - shot.targetHeight;
        rows.push([shot.name, x, y, z, shot.targetHeight].join(','));
    }
    return rows.join('\n');
}

function computeFieldbook(csvXYConvention) {
    let project = importCsvProject(createProject(), reconstructedCsv(), 'reconstructed-pregeo.csv', { csvXYConvention });
    for (const shot of exported) {
        const target = project.sourcePoints.find(point => point.name === shot.name);
        ({ project } = appendStakeout(project, {
            stationId: 'point-1', orientationId: 'point-2', targetId: target.id,
            instrumentHeight: defaultPointHeight(project, 'point-1', 'instrument'),
            targetHeight: defaultPointHeight(project, target.id, 'target')
        }));
    }
    return fieldbookToCsv(project.fieldbook, project.revision).slice(1).split('\r\n').slice(1).map(line => {
        const [station, name, direction, zenith, distance, targetHeight, instrumentHeight, orientation, revision, status] = line.split(',');
        assert.equal(station, '100');
        assert.equal(orientation, '200');
        assert.equal(status, 'current');
        return { name, direction: Number(direction), zenith: Number(zenith), distance: Number(distance), targetHeight: Number(targetHeight), instrumentHeight: Number(instrumentHeight) };
    });
}

test('The legacy X/Y convention reproduces all 16 supplied stakeout rows in the reconstructed frame', () => {
    const actual = computeFieldbook('EN');
    assert.equal(actual.length, 16);
    for (const [index, shot] of actual.entries()) {
        const expected = exported[index];
        assert.equal(shot.name, expected.name);
        close(angleDifference(shot.direction, expected.direction), 0);
        close(shot.zenith, expected.zenith);
        close(shot.distance, expected.distance);
        close(shot.targetHeight, expected.targetHeight);
        close(shot.instrumentHeight, 1.53);
    }
});

test('The PREGEO X/Y convention matches all 14 measured detail directions within 0.0001 gon', () => {
    const actual = computeFieldbook('NE').filter(shot => /^1\d\d$/.test(shot.name));
    assert.equal(actual.length, 14);
    for (const shot of actual) {
        const expected = measured.find(row => row.name === shot.name);
        close(angleDifference(shot.direction, mod400(expected.direction - orientationReading)), 0, 0.0001);
        close(shot.zenith, expected.zenith, 0.00005);
        close(shot.distance, expected.distance);
        close(shot.targetHeight, expected.targetHeight);
    }
    close(actual.find(shot => shot.name === '101').direction, 41.496838);
});

test('Changing the X/Y convention preserves every distance and the independent PF discrepancies', () => {
    const legacy = computeFieldbook('EN'), pregeo = computeFieldbook('NE');
    for (const [index, shot] of pregeo.entries()) {
        close(shot.distance, legacy[index].distance);
        close(shot.zenith, legacy[index].zenith);
    }
    for (const [name, discrepancy] of [['PF07', -0.613], ['PF08', -0.690]]) {
        const shot = pregeo.find(row => row.name === name);
        const expected = measured.find(row => row.name === name);
        close(shot.distance - expected.distance, discrepancy);
    }
});
