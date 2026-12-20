(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./trackside-bus-core.js'));
  else root.TracksideBusProximity = factory(root.TracksideBusCore);
})(globalThis, function (bus) {
  'use strict';

  const radiusMeters = 402.336;

  function projectPoint(longitude, latitude) {
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude) ||
        longitude < -90 || longitude > -80 || latitude < 30 || latitude > 37) return null;
    return bus.project([longitude, latitude]);
  }

  function fromImportedNetwork(network, reference) {
    const { data } = network;
    const routes = bus.routes(data, reference, network.mode_overrides).filter(route => route.mode === 'local_bus');
    const byRoute = new Map(routes.map(route => [route.line_id, { id: route.line_id, name: route.line_name, number: route.number,
      color: route.line_color, alignments: [], stops: new Set() }]));
    const byDirection = new Map();
    for (const direction of data.directions) {
      const route = byRoute.get(direction.line_id);
      if (!route) continue;
      byDirection.set(direction.dir_id, route);
      route.alignments.push(direction.geometry);
    }
    const stops = new Map(data.stops.filter(stop => stop.geometry?.type === 'Point').map(stop => {
      const [longitude, latitude] = stop.geometry.coordinates;
      return [stop.stop_id, { id: stop.stop_id, name: stop.stop_name, latitude, longitude, point: projectPoint(longitude, latitude) }];
    }));
    for (const relation of data.relationships) {
      const stop = stops.get(relation.stop_id);
      if (stop?.point) byDirection.get(relation.dir_id)?.stops.add(stop);
    }
    return routes.map(route => byRoute.get(route.line_id)).filter(route => route.stops.size)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  function nearestStop(point, stops, limit = radiusMeters) {
    if (!point) return null;
    let match = null;
    for (const stop of stops) {
      if (!stop.point) continue;
      const dx = point[0] - stop.point[0], dy = point[1] - stop.point[1];
      if (Math.abs(dx) > limit || Math.abs(dy) > limit) continue;
      const distanceMeters = Math.hypot(dx, dy);
      if (distanceMeters > limit || (match && distanceMeters >= match.distanceMeters)) continue;
      match = { stop, distanceMeters };
    }
    return match;
  }

  function routeDevelopments(rows, stops) {
    return rows.map(row => {
      const { lng, lat } = row.project;
      const nearest = nearestStop(projectPoint(lng, lat), stops);
      return { ...row, stop: nearest?.stop, distanceMeters: nearest?.distanceMeters };
    }).sort((a,b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity) ||
      a.project.name.localeCompare(b.project.name, 'en', { numeric: true }));
  }

  function feetLabel(meters) {
    if (!Number.isFinite(meters)) return 'Distance unavailable';
    const feet = Math.round(meters / 3.048) * 10;
    return feet ? feet.toLocaleString('en-US') + ' ft' : 'Under 10 ft';
  }

  function stopLabel(stop) {
    const name = String(stop.name || '').trim();
    if (!name) return 'Stop '+stop.id;
    if (name !== name.toUpperCase()) return name;
    return name.replace(/\b[A-Z]+\b/g, word => /^(NE|NW|SE|SW|MARTA|SR|US|MLK|BRT|ART|GSU|CDC|VA|GA|I)$/.test(word)
      ? word : word[0]+word.slice(1).toLowerCase());
  }

  return { radiusMeters, projectPoint, fromImportedNetwork, nearestStop, routeDevelopments, feetLabel, stopLabel };
});
