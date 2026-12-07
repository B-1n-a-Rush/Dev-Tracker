const test=require('node:test'),assert=require('node:assert/strict');
const L=require('../trackside-land-core'),D=require('../trackside-shape-data'),S=require('../trackside-shapefile'),P=require('../trackside-place-search-core');
const f=(id,type,coordinates)=>D.feature({type,coordinates},{id});
test('Current map view applies selection and extent while keeping intersecting geometry whole',()=>{
 const crossing=f('crossing','LineString',[[-85,33.7],[-83,33.7]]);
 const outside=f('outside','Point',[-85,33.7]),filtered=f('filtered','Point',[-84,33.7]),visible=f('visible','Point',[-84,33.71]);
 const [result]=D.mapView([{id:'sample',features:[crossing,outside,filtered,visible],tables:[{name:'supplement.csv'}]}],[-84.1,33.6,-83.9,33.8],L.prepareIntersector,(_id,p)=>p.id!=='filtered');
 assert.deepEqual(result.features,[crossing,visible]);
 assert.equal(result.metadata.geometry_policy,'whole_intersections');
 assert.equal(result.tables,undefined);
});
test('Infrastructure coverage does not interpret missing sources as zero work',()=>{
 assert.equal(L.coverageState([{ok:true}]),'covered');
 assert.equal(L.coverageState([{ok:true},{ok:false}]),'partial');
 assert.equal(L.coverageState([{ok:true,truncated:true}]),'partial');
 assert.equal(L.coverageState([{ok:false}]),'failed');
 assert.equal(L.coverageState([{ok:true}],{outside:true}),'outside');
});
test('Tracker search matches numeric route tokens and retains distinct result types',()=>{
 const route={kind:'route',id:'78',title:'78 Cleveland Avenue',keywords:'Route'};
 const infra={kind:'infrastructure',id:'78',title:'78 Cleveland Avenue',keywords:'Municipal project'};
 const other={kind:'route',id:'178',title:'178 Cleveland Avenue',keywords:'Route'};
 assert.deepEqual(P.trackerMatches('Route 78',[route,infra,other]),[route]);
 assert.deepEqual(P.trackerMatches('Cleveland',[route,infra,route,other]),[other,route,infra]);
});
test('ZIP includes portable point, line and polygon styles and an overlap preview',()=>{
 const point=f('p','Point',[-84,33.7]),line=f('l','LineString',[[-84,33.7],[-83.99,33.701]]),
 area=f('a','Polygon',[[[-84,33.7],[-83.99,33.7],[-83.99,33.701],[-84,33.7]]]);
 const {zip,manifest}=S.build([{id:'local_bus_routes',features:[line]},{id:'development_projects',features:[point]},{id:'development_parcels',features:[area]}]);
 const text=Buffer.from(zip).toString();
 assert.deepEqual(manifest.map(m=>m.shape_type),[3,1,5]);
 for(const symbol of ['PointSymbolizer','LineSymbolizer','PolygonSymbolizer','GIS-style-preview.svg'])assert.ok(text.includes(symbol));
 assert.ok(text.includes('name="stroke-opacity">0.52'));
});
