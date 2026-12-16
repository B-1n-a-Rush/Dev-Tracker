/* Standard 2D ESRI shapefile / dBASE III / ZIP writer. No remote service or dependency. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TracksideShapefile=api;
if(typeof WorkerGlobalScope!=='undefined'&&root instanceof WorkerGlobalScope)root.onmessage=e=>{try{if(e.data.summaryOnly){root.postMessage({ok:true,summary:api.summarize(e.data.layers)});return;}const r=api.build(e.data.layers,e.data.options);root.postMessage({ok:true,...r},[r.zip]);}catch(error){root.postMessage({ok:false,error:error.message});}};
})(typeof self!=='undefined'?self:globalThis,()=>{
'use strict';
const enc=new TextEncoder(),prj='GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
const family={Point:1,MultiPoint:8,LineString:3,MultiLineString:3,Polygon:5,MultiPolygon:5},suffix={1:'points',8:'multipoints',3:'lines',5:'polygons'};
const plain=v=>v==null?'':typeof v==='object'?JSON.stringify(v):String(v);
const csvCell=v=>{let s=plain(v);if(typeof v==='string'&&/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
const csv=(keys,rows)=>'\uFEFF'+[keys,...rows.map(r=>keys.map(k=>r[k]))].map(r=>r.map(csvCell).join(',')).join('\r\n');
function xy(p){if(!Array.isArray(p)||p.length<2||!p.slice(0,2).every(Number.isFinite)||Math.abs(p[0])>180||Math.abs(p[1])>90)throw Error('Invalid WGS84 longitude/latitude');return p.slice(0,2);}
function line(points,min=2){if(!Array.isArray(points)||points.length<min)throw Error('Insufficient geometry vertices');return points.map(xy);}
function ring(points,outer){let r=line(points,3);if(r[0][0]!==r.at(-1)[0]||r[0][1]!==r.at(-1)[1])r.push([...r[0]]);if(r.length<4)throw Error('Invalid polygon ring');let area=0;for(let i=1;i<r.length;i++)area+=r[i-1][0]*r[i][1]-r[i][0]*r[i-1][1];if(!area)throw Error('Zero-area polygon');if((area<0)!==outer)r.reverse();return r;}
function shape(g,type){if(!g)return null;
if(type===1)return{points:[xy(g.coordinates)],parts:[]};
if(type===8)return{points:line(g.coordinates,1),parts:[]};
let parts;if(type===3)parts=(g.type==='LineString'?[g.coordinates]:g.coordinates).map(p=>line(p));
else parts=(g.type==='Polygon'?[g.coordinates]:g.coordinates).flatMap(poly=>{if(!Array.isArray(poly)||!poly.length)throw Error('Empty polygon');return poly.map((r,i)=>ring(r,i===0));});
if(!parts.length)throw Error('Empty geometry');let offset=0;const indexes=parts.map(p=>{const n=offset;offset+=p.length;return n;});return{points:parts.flat(),parts:indexes};}
function bounds(shapes){let box=[Infinity,Infinity,-Infinity,-Infinity];for(const s of shapes)for(const p of s?.points||[])box=[Math.min(box[0],p[0]),Math.min(box[1],p[1]),Math.max(box[2],p[0]),Math.max(box[3],p[1])];return Number.isFinite(box[0])?box:[0,0,0,0];}
function boxWrite(v,offset,box){box.forEach((n,i)=>v.setFloat64(offset+i*8,n,true));}
function header(bytes,type,box){const b=new Uint8Array(bytes),v=new DataView(b.buffer);v.setInt32(0,9994);v.setInt32(24,bytes/2);v.setInt32(28,1000,true);v.setInt32(32,type,true);boxWrite(v,36,box);return b;}
function shp(shapes,type){const lengths=shapes.map(s=>!s?4:type===1?20:type===8?40+s.points.length*16:44+s.parts.length*4+s.points.length*16),total=100+lengths.reduce((s,n)=>s+8+n,0);if(total>200*1024*1024)throw Error('Layer too large; export fewer layers at once.');
const box=bounds(shapes),main=header(total,type,box),index=header(100+shapes.length*8,type,box),v=new DataView(main.buffer),ix=new DataView(index.buffer);let at=100;
shapes.forEach((s,i)=>{const len=lengths[i];ix.setInt32(100+i*8,at/2);ix.setInt32(104+i*8,len/2);v.setInt32(at,i+1);v.setInt32(at+4,len/2);at+=8;v.setInt32(at,s?type:0,true);
if(s){if(type===1){v.setFloat64(at+4,s.points[0][0],true);v.setFloat64(at+12,s.points[0][1],true);}else{boxWrite(v,at+4,bounds([s]));let pos;if(type===8){v.setInt32(at+36,s.points.length,true);pos=at+40;}else{v.setInt32(at+36,s.parts.length,true);v.setInt32(at+40,s.points.length,true);s.parts.forEach((n,j)=>v.setInt32(at+44+j*4,n,true));pos=at+44+s.parts.length*4;}s.points.forEach(p=>{v.setFloat64(pos,p[0],true);v.setFloat64(pos+8,p[1],true);pos+=16;});}}at+=len;});
return{main,index};}
function bytePrefix(value,max){const bytes=enc.encode(plain(value).replaceAll('\0',''));if(bytes.length<=max)return bytes;let n=max;while(n>0&&(bytes[n]&192)===128)n--;return bytes.slice(0,n);}
function dbf(rows,stamp){const preferred=['site_id','site_name','stop_number','stop_id','stop_name','id','name','status','geometry_state','source_url','line_id','line_name','line_color','color'],keys=[...new Set(['geometry_state',...rows.flatMap(r=>Object.keys(r))])].sort((a,b)=>{const ai=preferred.indexOf(a),bi=preferred.indexOf(b);return(ai<0?999:ai)-(bi<0?999:bi)||a.localeCompare(b);}),used=new Set(),fields=[],mapping=[];let record=1;
for(const key of keys){const vals=rows.map(r=>r[key]).filter(v=>v!=null&&v!==''),numeric=vals.length&&vals.every(v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e14),integer=numeric&&vals.every(Number.isInteger),logical=vals.length&&vals.every(v=>typeof v==='boolean');
let type=numeric?'N':logical?'L':'C',dec=numeric&&!integer?6:0,len=numeric?20:logical?1:rows.reduce((width,r)=>Math.max(width,Math.min(254,enc.encode(plain(r[key])).length)),1);
let name=key.toUpperCase().replace(/[^A-Z0-9_]/g,'_').replace(/^[^A-Z_]/,'_').slice(0,10)||'FIELD';const stem=name;for(let n=2;used.has(name);n++)name=stem.slice(0,10-String(n).length)+n;
if(fields.length>=255||record+len>4000){mapping.push({original_key:key,dbf_field:'',type:'CSV only',width:0,decimals:0});continue;}
used.add(name);fields.push({key,name,type,len,dec});mapping.push({original_key:key,dbf_field:name,type,width:len,decimals:dec});record+=len;}
const hlen=33+32*fields.length,b=new Uint8Array(hlen+record*rows.length+1),v=new DataView(b.buffer);b.fill(32);b.fill(0,0,hlen);b[0]=3;b[1]=stamp.getUTCFullYear()-1900;b[2]=stamp.getUTCMonth()+1;b[3]=stamp.getUTCDate();v.setUint32(4,rows.length,true);v.setUint16(8,hlen,true);v.setUint16(10,record,true);
fields.forEach((f,i)=>{const o=32+32*i;b.set(enc.encode(f.name),o);b[o+11]=f.type.charCodeAt(0);b[o+16]=f.len;b[o+17]=f.dec;});b[hlen-1]=13;let clipped=0;
rows.forEach((r,i)=>{let at=hlen+i*record;b[at++]=32;for(const f of fields){const value=r[f.key];let out;if(f.type==='N'){const s=typeof value==='number'&&Number.isFinite(value)?value.toFixed(f.dec):'';out=enc.encode(s.length<=f.len?s.padStart(f.len,' '):'*'.repeat(f.len));}else if(f.type==='L')out=enc.encode(value===true?'T':value===false?'F':'?');else{if(enc.encode(plain(value)).length>f.len)clipped++;out=bytePrefix(value,f.len);}b.set(out,at);at+=f.len;}});b[b.length-1]=26;return{bytes:b,mapping,clipped,omitted:keys.length-fields.length,keys};}
const table=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc(bytes){let c=0xffffffff;for(const n of bytes)c=table[(c^n)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
function zip(files,stamp){const entries=files.map(f=>({name:enc.encode(f.name),data:typeof f.data==='string'?enc.encode(f.data):f.data}));let size=22;for(const e of entries)size+=30+46+e.name.length*2+e.data.length;if(size>256*1024*1024)throw Error('Export exceeds 256 MB. Select fewer layers.');const out=new Uint8Array(size),v=new DataView(out.buffer);let at=0;const date=((Math.min(2107,Math.max(1980,stamp.getUTCFullYear()))-1980)<<9)|((stamp.getUTCMonth()+1)<<5)|stamp.getUTCDate(),time=(stamp.getUTCHours()<<11)|(stamp.getUTCMinutes()<<5)|(stamp.getUTCSeconds()>>1);
for(const e of entries){e.offset=at;e.crc=crc(e.data);v.setUint32(at,0x04034b50,true);v.setUint16(at+4,20,true);v.setUint16(at+6,0x800,true);v.setUint16(at+10,time,true);v.setUint16(at+12,date,true);v.setUint32(at+14,e.crc,true);v.setUint32(at+18,e.data.length,true);v.setUint32(at+22,e.data.length,true);v.setUint16(at+26,e.name.length,true);out.set(e.name,at+30);out.set(e.data,at+30+e.name.length);at+=30+e.name.length+e.data.length;}
const start=at;for(const e of entries){v.setUint32(at,0x02014b50,true);v.setUint16(at+4,20,true);v.setUint16(at+6,20,true);v.setUint16(at+8,0x800,true);v.setUint16(at+12,time,true);v.setUint16(at+14,date,true);v.setUint32(at+16,e.crc,true);v.setUint32(at+20,e.data.length,true);v.setUint32(at+24,e.data.length,true);v.setUint16(at+28,e.name.length,true);v.setUint32(at+42,e.offset,true);out.set(e.name,at+46);at+=46+e.name.length;}v.setUint32(at,0x06054b50,true);v.setUint16(at+8,entries.length,true);v.setUint16(at+10,entries.length,true);v.setUint32(at+12,at-start,true);v.setUint32(at+16,start,true);return out.buffer;}
function exportStyle(name,kind){
 const route=/^(high_capacity_routes|existing_streetcar|rail_reference|local_bus_routes)(_|$)/.test(name);
 if(kind===1||kind===8)return {type:'point',fill:route?'#174a83':'#a44e1c',stroke:'#fffdf7',size:8,width:1.4,opacity:1};
 if(kind===5)return {type:'polygon',fill:'#a6c8d5',stroke:'#28586c',width:1.3,opacity:.25};
 return {type:'line',stroke:route?'#39698b':'#832e60',width:route?1.7:2.4,opacity:route?.52:1};
}
const arcgisToolbox=`# ArcGIS Pro Python toolbox. Adds exported data to the active map.
import json
from pathlib import Path

import arcpy


def rgba(hex_color, opacity=1):
    value = hex_color.lstrip("#")
    return {"RGB": [int(value[index:index + 2], 16) for index in (0, 2, 4)]
                   + [round(100 * opacity)]}


def format_symbol(symbol, style, color=None):
    kind = style["type"]
    if kind == "line":
        # For line symbols ArcPy exposes the stroke via color and size.
        symbol.color = rgba(color or style["stroke"], style["opacity"])
        symbol.size = style["width"]
        return
    symbol.color = rgba(color or style["fill"], style["opacity"])
    symbol.outlineColor = rgba(style["stroke"])
    symbol.outlineWidth = style["width"]
    if kind == "point":
        symbol.size = style["size"]


def format_layer(layer, specification):
    style = specification["style"]
    renderer_info = specification.get("classifications")
    symbology = layer.symbology
    if renderer_info:
        symbology.updateRenderer("UniqueValueRenderer")
        renderer = symbology.renderer
        fields = {field.name.casefold(): field.name for field in arcpy.ListFields(layer)}
        format_symbol(renderer.defaultSymbol, style)
        renderer.fields = [fields.get(renderer_info["field"].casefold(), renderer_info["field"])]
        classes = {str(row["value"]): row for row in renderer_info["values"]}
        for group in renderer.groups:
            for item in group.items:
                match = classes.get(str(item.values[0][0]))
                format_symbol(item.symbol, style, match["color"] if match else None)
                if match:
                    item.label = match["label"]
    else:
        symbology.updateRenderer("SimpleRenderer")
        format_symbol(symbology.renderer.symbol, style)
    layer.symbology = symbology


class Toolbox:
    def __init__(self):
        self.label = "Development Tracker"
        self.alias = "development_tracker"
        self.tools = [AddTrackerLayers]


class AddTrackerLayers:
    def __init__(self):
        self.label = "Add Styled Tracker Layers"
        self.description = "Adds shapefiles from one extracted Tracker export using its saved colors."

    def getParameterInfo(self):
        folder = arcpy.Parameter(
            displayName="Extracted Tracker export folder",
            name="export_folder",
            datatype="DEFolder",
            parameterType="Required",
            direction="Input",
        )
        folder.value = str(Path(__file__).resolve().parent)
        return [folder]

    def execute(self, parameters, messages):
        folder = Path(parameters[0].valueAsText).resolve()
        manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
        active_map = arcpy.mp.ArcGISProject("CURRENT").activeMap
        if active_map is None:
            raise RuntimeError("Open a map view in ArcGIS Pro before running this tool.")
        # Later layers go on top: areas, route lines, other line work, then points.
        def draw_order(row):
            if row["shape_type"] == 5:
                return 0
            if row["shape_type"] == 3:
                return 1 if row["style"]["opacity"] < 1 else 2
            return 3

        for row in sorted(manifest["layers"], key=draw_order):
            if not row["mapped"]:
                messages.addWarningMessage(row["title"] + ": no mapped features.")
                continue
            filename = (folder / (Path(row["layer"]).name + ".shp")).resolve()
            if not filename.is_file():
                messages.addWarningMessage(row["title"] + ": missing shapefile.")
                continue
            existing = next((layer for layer in active_map.listLayers()
                             if layer.supports("DATASOURCE")
                             and Path(layer.dataSource).resolve() == filename), None)
            layer = existing or active_map.addDataFromPath(str(filename))
            format_layer(layer, row)
            layer.visible = True
            first = active_map.listLayers()[0]
            if layer.URI != first.URI and layer.name == layer.longName:
                active_map.moveLayer(first, layer, "BEFORE")
            messages.addMessage("Styled " + layer.name)
`;
const statusColors={Planning:'#7b61c7',Construction:'#f4a261',Complete:'#3d9bd1',Postponed:'#a77515',Canceled:'#687481'};
const hexColor=value=>/^#?[a-f0-9]{6}$/i.test(value||'')?'#'+value.replace(/^#/,'').toLowerCase():null;
function classify(name,rows,mapping){
 const development=name==='development_projects';
 const [key,label,color]=development?['status','status','']:
  name==='local_bus_routes'?['line_id','line_name','line_color']:
  name==='rail_reference'?['name','name','color']:
  ['high_capacity_routes','existing_streetcar'].includes(name)?['id','name','color']:[];
 const field=mapping.find(item=>item.original_key===key)?.dbf_field;
 if(!field)return null;
 const values=new Map();
 for(const row of rows){
  const value=String(row[key]??'');
  const paint=development?(Object.hasOwn(statusColors,value)?statusColors[value]:null):hexColor(row[color]);
  if(value&&paint&&!values.has(value))values.set(value,{value,label:String(row[label]||value),color:paint});
 }
 return values.size?{field,values:[...values.values()]}:null;
}
const xml=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function styleFile(name,style,classifications){
 const css=(key,value)=>'<CssParameter name="'+key+'">'+value+'</CssParameter>';
 const stroke=(color,opacity=1)=>'<Stroke>'+css('stroke',color)+css('stroke-width',style.width)+css('stroke-opacity',opacity)+'</Stroke>';
 const fill=color=>'<Fill>'+css('fill',color)+css('fill-opacity',style.opacity)+'</Fill>';
 const symbol=c=>style.type==='point'?'<PointSymbolizer><Graphic><Mark><WellKnownName>circle</WellKnownName>'+fill(c||style.fill)+stroke(style.stroke)+'</Mark><Size>'+style.size+'</Size></Graphic></PointSymbolizer>':
  style.type==='polygon'?'<PolygonSymbolizer>'+fill(style.fill)+stroke(style.stroke)+'</PolygonSymbolizer>':'<LineSymbolizer>'+stroke(c||style.stroke,style.opacity)+'</LineSymbolizer>';
 const rules=(classifications?.values||[]).map(({value,label,color})=>'<Rule><Title>'+xml(label)+'</Title><ogc:Filter><ogc:PropertyIsEqualTo><ogc:PropertyName>'+xml(classifications.field)+'</ogc:PropertyName><ogc:Literal>'+xml(value)+'</ogc:Literal></ogc:PropertyIsEqualTo></ogc:Filter>'+symbol(color)+'</Rule>');
 rules.push('<Rule>'+(classifications?'<ElseFilter/>':'')+symbol()+'</Rule>');
 return '<?xml version="1.0" encoding="UTF-8"?>\n<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc"><NamedLayer><Name>'+name+'</Name><UserStyle><Title>Development Tracker</Title><FeatureTypeStyle>'+rules.join('')+'</FeatureTypeStyle></UserStyle></NamedLayer></StyledLayerDescriptor>\n';
}
function stylePreview(){
 const route=exportStyle('local_bus_routes',3),line=exportStyle('public_infrastructure',3),dot=exportStyle('development_projects',1),area=exportStyle('development_parcels',5);
 return '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="230" viewBox="0 0 500 230"><rect width="500" height="230" fill="#fffdf7"/>'+
  '<path d="M100 47H335V168H100Z" fill="'+area.fill+'" fill-opacity="'+area.opacity+'" stroke="'+area.stroke+'" stroke-width="'+area.width+'"/>'+
  '<path d="M26 130L175 83L474 116" fill="none" stroke="'+route.stroke+'" stroke-opacity="'+route.opacity+'" stroke-width="'+route.width+'"/>'+
  '<path d="M20 125L260 100L440 185" fill="none" stroke="'+line.stroke+'" stroke-width="'+line.width+'"/>'+
  [ [113,115],[232,103],[337,107] ].map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="'+dot.size/2+'" fill="'+dot.fill+'" stroke="'+dot.stroke+'" stroke-width="'+dot.width+'"/>').join('')+
  '<text x="20" y="210" font-family="sans-serif" font-size="14" fill="#172944">GIS style preview · route, linear work, site polygon and project points</text></svg>';
}
function prepareLayers(layers){
 if(!Array.isArray(layers)||!layers.length)throw Error('Choose at least one layer.');
 const prepared=[],names=new Set(),projects=new Set();
 let totalRows=0,mapped=0,includesProjects=false;
for(const layer of layers){const name=String(layer.id||'layer').toLowerCase().replace(/[^a-z0-9_]/g,'_').slice(0,50);if(names.has(name))throw Error('Duplicate export layer name');names.add(name);const groups=new Map(),nulls=[];let expanded=0;
function add(f,g,part){if(g?.type==='GeometryCollection'){if(!g.geometries?.length)add(f,null,part);else for(const[at,child]of g.geometries.entries())add(f,child,at+1);return;}const kind=family[g?.type];const props={...(f.properties||{})};if(f.id!=null&&!Object.hasOwn(props,'feature_id'))props.feature_id=f.id;if(part)props.collection_part=part;let geometry=null,state=g?'Invalid / unsupported':'Unmapped';if(kind)try{geometry=shape(g,kind);state='Mapped';}catch{}const row={...props,geometry_state:state};const entry={geometry,row};if(geometry)mapped++;if(kind){if(!groups.has(kind))groups.set(kind,[]);groups.get(kind).push(entry);}else nulls.push(entry);expanded++;}
const projectType=['development_projects','development_parcels'].includes(name)?'development':['public_infrastructure','bus_impacts'].includes(name)?'infrastructure':null;
if(projectType)includesProjects=true;
for(const f of layer.features||[]){const id=f.properties?.project_id??f.properties?.id;if(projectType&&id!=null&&id!=='')projects.add(projectType+'|'+id);add(f,f.geometry,0);}
if(!groups.size)groups.set(family[layer.geometryType]||1,[]);groups.values().next().value.push(...nulls);
if((totalRows+=expanded)>100000)throw Error('Export exceeds 100,000 records. Select fewer layers.');
prepared.push({layer,name,groups});
}
return {prepared,summary:{projects:includesProjects?projects.size:null,gis_features:mapped,unmapped:totalRows-mapped}};
}
function summarize(layers){return prepareLayers(layers).summary;}
function build(layers,options={}){
 const stamp=new Date(options.exportedAt||Date.now());
 if(!Number.isFinite(+stamp)||stamp.getUTCFullYear()<1980||stamp.getUTCFullYear()>2107)throw Error('Invalid export timestamp.');
 const {prepared,summary}=prepareLayers(layers),files=[],manifest=[];
 for(const {layer,name,groups} of prepared){
for(const[kind,entries]of groups){const base=name+(groups.size>1?'_'+suffix[kind]:''),rows=entries.map(e=>e.row),shapes=entries.map(e=>e.geometry),s=shp(shapes,kind),d=dbf(rows,stamp);for(const[ext,data]of [['shp',s.main],['shx',s.index],['dbf',d.bytes],['prj',prj],['cpg','UTF-8'],['csv',csv(d.keys,rows)],['fields.csv',csv(['original_key','dbf_field','type','width','decimals'],d.mapping)]])files.push({name:base+'.'+ext,data});
const style=exportStyle(base,kind),classifications=classify(name,rows,d.mapping);
files.push({name:base+'.sld',data:styleFile(base,style,classifications)});
manifest.push({layer:base,style,classifications,title:layer.title||layer.id,shape_type:kind,records:rows.length,mapped:shapes.filter(Boolean).length,unmapped:shapes.filter(s=>!s).length,clipped_dbf_values:d.clipped,csv_only_fields:d.omitted,scope:layer.scope||'',source:layer.source||'',metadata:layer.metadata||{}});}
for(const extra of layer.tables||[])files.push({name:name+'_'+extra.name.replace(/[^a-z0-9_.-]/gi,'_'),data:csv(extra.keys,extra.rows)});}
files.push({name:'GIS-style-preview.svg',data:stylePreview()});
files.push({name:'Trackside_ArcGIS.pyt',data:arcgisToolbox});
files.push({name:'manifest.json',data:JSON.stringify({exported_at:stamp.toISOString(),coordinate_system:'WGS 84 / EPSG:4326, longitude latitude',summary,layers:manifest},null,2)});
files.push({name:'README.txt',data:'Metro Atlanta Transit & Development Tracker - standard shapefile export\r\nExported '+stamp.toISOString()+'\r\n\r\nUnzip the download, then open each .shp in ArcGIS Pro, QGIS or other GIS software. Keep each .shp, .shx, .dbf, .prj and .cpg together with matching names. Geometry is WGS84 longitude/latitude (EPSG:4326), in 2D. Geometry is not simplified. Separate geometry types have separate shapefiles. Shapefiles keep color attributes. ArcGIS Pro: connect the extracted folder in Catalog, expand Trackside_ArcGIS.pyt and run Add Styled Tracker Layers with a map open. It adds the exported layers and applies the Tracker route colors and development status colors. The tool does not edit the source shapefiles. To apply the included style in QGIS, load the same-named .sld from Layer Properties > Symbology > Style > Load Style. Order project points on top, linear work below them, then routes, then polygons. GIS-style-preview.svg illustrates the combined order.\r\n\r\nRecords without current valid geometry are Null Shapes, not points at 0,0. They remain in attribute tables and CSV. geometry_state identifies these. Source dates are copied as supplied; blank dates are unknown. Dates and partial dates can be character attributes, not inferred calendar dates. No service calendar, operational approval, accessibility compliance, closure or detour is implied.\r\n\r\nDBF field names are limited to 10 characters. Each .fields.csv maps original names to DBF names. Text is UTF-8 (.cpg). DBF text can contain at most 254 bytes; wide tables may also hit the 4000-byte/255-field limits. Each accompanying .csv preserves the complete exported public attributes and original key names, including long text; see manifest for clipped values and CSV-only fields. CSV neutralizes spreadsheet formulas; negative numeric values are stored normally in numeric DBF fields. IDs and stop numbers are text and retain leading zeros in DBF.\r\n\r\nPublic records are exports of the tracker/source snapshot, not a live connection. Draft and removed SR2T sites, private coordination notes, staff details, audit history, uploaded plan paths and signed download links are excluded. Basemap imagery is not a shapefile layer. Parcel and infrastructure exports cover only loaded source data; partial or failed feeds are not a complete jurisdiction inventory. Read each layer scope and source in manifest.json.\r\n\r\nOpenStreetMap walking data: copyright OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright . Derived walking geometry retains this attribution and license. County/city GIS and US Census boundary data retain their source attribution in the manifest.\r\n\r\n'+manifest.map(m=>m.title+': '+m.records+' records, '+m.mapped+' mapped, '+m.unmapped+' unmapped. '+m.scope+' '+m.source).join('\r\n')});
return{zip:zip(files,stamp),manifest,summary};}
return{build,summarize,csv,prj};
});
