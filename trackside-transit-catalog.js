/* Display/analysis classification. Saved source modes, IDs and geometry stay unchanged. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.TracksideTransitCatalog=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
// Route 18 is the existing Atlanta Streetcar in this tracker. Route 19 is its
// separately uploaded east extension and remains a planned LRT alignment.
function existing(route){return String(route?.remoteId??route?.id??'')==='18'||String(route?.slug||'').toLowerCase()==='atlanta-streetcar'||String(route?.name||'').trim().toLowerCase()==='atlanta streetcar';}
function mode(route){return existing(route)?'Streetcar':String(route?.mode||(/\bLRT\b/i.test(route?.name||'')?'LRT':/\bART\b/i.test(route?.name||'')?'ART':'BRT'));}
function project(route){return !existing(route)&&route?.isPublished!==false&&route?.is_published!==false;}
// Stable IDs for uploaded replacements of the routes shipped with the tracker.
const bundledNameByRouteId=new Map([
 ['2','MARTA Rapid Campbellton'],['3','MARTA Rapid B-Line (Southlake)'],['4','Buford ART'],
 ['5','North Ave BRT'],['6','Metropolitan ART'],['7','GA-400 BRT'],['8','Cleveland Ave ART'],
 ['10','SR54 BRT'],['11','Peachtree ART'],['13','Summerhill BRT'],['14','Roosevelt Hwy ART'],
 ['15','South Fulton Parkway BRT'],['16','Northside Drive BRT'],['26','Clifton BRT'],['30','I-285 BRT']
]);
function legacyName(route){return bundledNameByRouteId.get(String(route?.remoteId??route?.id??''))??null;}
function matchesName(route,name){
  if(typeof name!=='string')return false;
  const key=name.toLowerCase();
  return route?.name?.toLowerCase()===key||legacyName(route)?.toLowerCase()===key;
}
function category(route){return existing(route)?'Existing transit service':'Planned high-capacity transit';}
function nameKey(route){return String(route.name).toLowerCase();}
function publishedRoutes(bundled,uploaded,visibility){
  const published=uploaded.filter(route=>route.isPublished);
  const uploadedNames=new Set(published.flatMap(route=>[nameKey(route),legacyName(route)?.toLowerCase()].filter(Boolean)));
  const fallbacks=bundled.filter(route=>visibility.get(route.name)?.is_published!==false&&!uploadedNames.has(nameKey(route)));
  return fallbacks.concat(published);
}
// Cache exact geometry screening by route object and project location. Replacing
// a route object on refresh/replacement naturally invalidates its WeakMap entry.
function distanceMemo(calculate){const cache=new WeakMap();return function(point,route){if(!point||!route)return Infinity;const lat=Number(point.lat),lng=Number(point.lng);if(!Number.isFinite(lat)||!Number.isFinite(lng))return Infinity;let entry=cache.get(route);const geometry=route.geometry||route.lines||route.points;if(!entry||entry.geometry!==geometry){entry={geometry,points:new Map()};cache.set(route,entry);}const key=lat+','+lng;if(entry.points.has(key))return entry.points.get(key);const value=calculate(point,route);if(entry.points.size>=2048)entry.points.clear();entry.points.set(key,value);return value;};}
return Object.freeze({existing,mode,project,category,legacyName,matchesName,distanceMemo,nameKey,publishedRoutes});
});
