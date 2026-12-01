const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const runtime=fs.existsSync(path.join(__dirname,'../outputs/index.html'))?'../outputs': '..';
const file=name=>path.join(__dirname,runtime,name);
const city=require(file('trackside-city-limits.js')),land=require(file('trackside-land-core.js')),share=require(file('trackside-map-view-core.js'));
const sandbox={window:{}};
for(const name of ['trackside-city-limits-data.js','trackside-city-view-scopes.js'])vm.runInNewContext(fs.readFileSync(file(name),'utf8'),sandbox);
const catalog=sandbox.window.TracksideCityLimitsData,scopes=sandbox.window.TracksideCityViewScopes;
const id=name=>catalog.cities.find(item=>item.name===name).id;
const polygon=(x,y,X,Y)=>[[x,y],[X,y],[X,Y],[x,Y],[x,y]];
test('Cross-county city screening uses the actual county portion and supports unincorporated areas',()=>{
 const atl=id('Atlanta');
 const inside=land.prepareIntersector(city.scopeRegions(catalog,scopes,atl,'DeKalb County')[0]);
 const point=coordinates=>({type:'Point',coordinates});
 assert.equal(inside(point([-84.34,33.745])),true);
 assert.equal(inside(point([-84.39,33.75])),false);
 assert.equal(city.scopeRegions(catalog,scopes,id('Decatur'),'Clayton County').length,0);
 const county=land.prepareIntersector(city.scopeRegions(catalog,scopes,'unincorporated','DeKalb County')[0]);
 assert.equal(county(point([-84.26,33.68])),true);
 assert.equal(county(point([-84.2969,33.7748])),false);
});
test('Infrastructure screening finds sparse crossings and respects holes',()=>{
 const area={bounds:[0,0,2,2],geometry:{type:'Polygon',coordinates:[polygon(0,0,2,2),polygon(.5,.5,1.5,1.5)]}};
 const intersects=land.prepareIntersector(area);
 assert.ok(intersects({type:'LineString',coordinates:[[-1,.1],[3,.1]]}));
 assert.ok(intersects({type:'Polygon',coordinates:[polygon(-1,-1,3,3)]}));
 assert.ok(intersects({type:'GeometryCollection',geometries:[{type:'LineString',coordinates:[[-1,.1],[3,.1]]}]}));
 assert.equal(intersects({type:'LineString',coordinates:[[.6,.8],[1.4,.8]]}),false);
 assert.equal(intersects(null),false);
});
test('City and county survive a shared link and old links still open',()=>{
 const map={v:1,map:[33.75,-84.39,12],filters:{city:id('Atlanta'),county:'DeKalb County'}};
 assert.equal(share.readUrl(share.buildUrl('https://example.test/',map)).filters.city,id('Atlanta'));
 assert.equal(share.readUrl(share.buildUrl('https://example.test/',map)).filters.county,'DeKalb County');
 assert.equal(share.normalize({...map,filters:{}}).filters.city,'all');
 assert.equal(share.normalize({...map,filters:{city:'<malformed>'}}).filters.city,'all');
});
