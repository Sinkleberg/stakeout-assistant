const SVG = 'http://www.w3.org/2000/svg';
const WIDTH = 720;
const HEIGHT = 360;
const PADDING = 48;

export function fitPlan(points) {
    if (!points.length) return null;
    let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
    for (const { e, n } of points) {
        west = Math.min(west, e);
        east = Math.max(east, e);
        south = Math.min(south, n);
        north = Math.max(north, n);
    }
    const halfEast = east / 2 - west / 2;
    const halfNorth = north / 2 - south / 2;
    return {
        east: west / 2 + east / 2,
        north: south / 2 + north / 2,
        // A zero span must not set the scale. Allow a finite scale for tiny distances.
        scale: halfEast || halfNorth
            ? Math.min(halfEast ? (WIDTH / 2 - PADDING) / halfEast : Infinity,
                halfNorth ? (HEIGHT / 2 - PADDING) / halfNorth : Infinity, 1e12)
            : 1
    };
}

export function planPosition(point, frame) {
    return {
        x: WIDTH / 2 + (point.e - frame.east) * frame.scale,
        y: HEIGHT / 2 - (point.n - frame.north) * frame.scale
    };
}

export function createSurveyPlan(svg, layer) {
    const axes = { ArrowLeft: [30, 0], ArrowRight: [-30, 0], ArrowUp: [0, 30], ArrowDown: [0, -30] };
    let markers = [];
    let zoom = 1, x = 0, y = 0;
    let drag = null;

    function create(tag, attrs) {
        const node = svg.ownerDocument.createElementNS(SVG, tag);
        for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
        return node;
    }
    function draw() {
        for (const marker of markers) {
            const px = WIDTH / 2 + (marker.x - WIDTH / 2) * zoom + x;
            const py = HEIGHT / 2 + (marker.y - HEIGHT / 2) * zoom + y;
            const labelOnLeft = px > WIDTH * 0.65;
            marker.label.setAttribute('x', labelOnLeft ? -9 : 9);
            marker.label.setAttribute('text-anchor', labelOnLeft ? 'end' : 'start');
            marker.group.setAttribute('transform', `translate(${px} ${py})`);
        }
    }
    function fit() {
        zoom = 1;
        x = y = 0;
        drag = null;
        draw();
    }
    function pan(dx, dy) {
        x += dx;
        y += dy;
        draw();
    }
    function setPoints(points, stations = new Set()) {
        const frame = fitPlan(points);
        const coincident = new Map();
        const fragment = svg.ownerDocument.createDocumentFragment();
        markers = points.map(point => {
            const station = stations.has(point.id) || /^(?:station|instrument(?: point)?)$/i.test(point.role ?? '');
            const group = create('g', { class: station ? 'survey-plan-station' : 'survey-plan-point' });
            const title = create('title', {});
            title.textContent = station ? `Station ${point.name}` : point.name;
            group.appendChild(title);
            group.appendChild(station
                ? create('rect', { x: -4, y: -4, width: 8, height: 8 })
                : create('circle', { r: 3.5 }));
            const position = planPosition(point, frame);
            const key = `${point.e},${point.n}`;
            const stack = coincident.get(key) ?? 0;
            coincident.set(key, stack + 1);
            const label = create('text', { y: -7 + stack * 30 });
            label.textContent = point.name;
            group.appendChild(label);
            fragment.appendChild(group);
            return { ...position, group, label };
        });
        layer.replaceChildren();
        layer.appendChild(fragment);
        fit();
    }
    svg.addEventListener('pointerdown', event => {
        if (!markers.length || event.button !== 0 || drag) return;
        const size = svg.getBoundingClientRect();
        const pixelsPerUnit = Math.min(size.width / WIDTH, size.height / HEIGHT);
        if (!(pixelsPerUnit > 0)) return;
        svg.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, pixelsPerUnit };
    });
    svg.addEventListener('pointermove', event => {
        if (drag?.id !== event.pointerId) return;
        pan((event.clientX - drag.x) / drag.pixelsPerUnit, (event.clientY - drag.y) / drag.pixelsPerUnit);
        drag.x = event.clientX;
        drag.y = event.clientY;
    });
    svg.addEventListener('lostpointercapture', event => {
        if (drag?.id === event.pointerId) drag = null;
    });
    svg.addEventListener('keydown', event => {
        if (!markers.length || !Object.hasOwn(axes, event.key)) return;
        event.preventDefault();
        pan(...axes[event.key]);
    });
    return { setPoints, fit, zoom(factor) {
        const next = Math.min(64, Math.max(1 / 8, zoom * factor));
        x *= next / zoom;
        y *= next / zoom;
        zoom = next;
        draw();
    } };
}
