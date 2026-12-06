import {useEffect, useRef, useState} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {flushSync} from 'react-dom';

interface Stop {number:string;stop_id?:string;stop_name?:string;match_status:string;network_fingerprint?:string}
interface Document {title?:string;filename?:string;url?:string;kind?:string;storage_path?:string;is_public?:boolean;size:number}
interface Site {site_id:string;version:number;is_published:boolean;removed_at?:string;updated_at?:string;profile:{name:string;status:string;phase?:string;jurisdiction?:string;location?:string;start_date?:string;finish_date?:string;date_certainty?:string;verified_date?:string;public_notes?:string;source_title?:string;source_url?:string;stops:Stop[];documents:Document[];improvements:{type:string;state:string;details?:string}[]}}
interface StaffData {notes:Record<string,string>;history:{changed_at:string;changed_by?:string;before_record?:Site;after_record:Site}[]}
interface Actions {
 filter(key:string,value:string):void;clear():void;refresh():void;select(id:string):void;tab(key:string):void;
 show(site:Site):void;copy(site:Site):void;edit(site:Site):void;remove(site:Site):void;restore(site:Site):void;
 plan(document:Document):Promise<string>;map(host:HTMLElement,site:Site):()=>void;field(host:HTMLElement,site:Site):()=>void;
 staff(site:Site):Promise<StaffData>;location(site:Site):{summary:string;stops:string[]};routes(stop:Stop):string[];http(url?:string):string;
}
interface View {
 filters:{search:string;status:string;jurisdiction:string};jurisdictions:string[];data:Site[];site?:Site;streetViews?:ReadonlyMap<string,string>;
 selected:string;tab:string;admin:boolean;removed:boolean;loading:boolean;loaded:boolean;failed:string;busy:boolean;
 stats:[number,string][];network:{fingerprint?:string;map_name?:string;verification_status?:string}|null;
 hiddenSelection:boolean;hasSites:boolean;boundaryVintage?:string;colors:Record<string,string>;actions:Actions;
}
function Tag({text,color}:{text:string;color?:string}){return <span className="sr2t-tag" style={color?{borderLeft:`4px solid ${color}`}:undefined}>{text}</span>}
function Note({children}:{children:React.ReactNode}){return <p className="land-note">{children}</p>}
function Button({children,onClick,disabled=false}:{children:React.ReactNode;onClick():void;disabled?:boolean}){return <button type="button" className="land-button" onClick={onClick} disabled={disabled}>{children}</button>}
function Filters({v}:{v:View}){return <>
 <label className="sr2t-label">Find a site, stop or jurisdiction<input id="sr2tSearch" type="search" placeholder="Site, stop, street, city or county" value={v.filters.search} onChange={e=>v.actions.filter('search',e.currentTarget.value)} disabled={v.busy}/></label>
 <label className="sr2t-label">Project status<select id="sr2tStatus" value={v.filters.status} onChange={e=>v.actions.filter('status',e.currentTarget.value)} disabled={v.busy}><option value="">All statuses</option>{['Planning','Construction','Complete','Unknown'].map(s=><option key={s}>{s}</option>)}</select></label>
 <label className="sr2t-label">Jurisdiction<select id="sr2tJurisdiction" value={v.filters.jurisdiction} onChange={e=>v.actions.filter('jurisdiction',e.currentTarget.value)} disabled={v.busy}><option value="">All jurisdictions</option>{v.jurisdictions.map(j=><option key={j}>{j}</option>)}</select></label>
 <Button onClick={v.actions.clear} disabled={v.busy||!Object.values(v.filters).some(Boolean)}>Clear filters</Button>
 <Button onClick={v.actions.refresh} disabled={v.loading||v.busy}>{v.loading?'Refreshing…':'Refresh sites'}</Button>
 </>}
function Stats({v}:{v:View}){return <>{v.stats.map(([value,title])=><div className="sr2t-stat" key={title}><strong>{v.loaded?value:'—'}</strong><span>{title}</span></div>)}</>}
function SiteList({v}:{v:View}){return <>
 <p id="sr2tListCount" className="sr2t-scope-note" role="status">{v.loading&&!v.loaded?'Loading sites…':`${v.data.length} sites shown${v.admin?' · includes drafts':''}`}</p>
 {v.failed?<div className="sr2t-notice" role="alert">Inventory could not refresh. {v.loaded?'The last loaded sites remain visible. ':''}<Button onClick={v.actions.refresh} disabled={v.loading}>Retry loading sites</Button></div>:null}
 <div id="sr2tList" className="sr2t-list" aria-label="SR2T sites" aria-busy={v.loading}>
 {v.data.map(s=><button type="button" className="sr2t-site" key={s.site_id} aria-pressed={v.selected===s.site_id} onClick={()=>v.actions.select(s.site_id)} disabled={v.busy}><strong>{s.profile.name}</strong><small>{s.site_id} · {v.actions.location(s).summary}</small><small>Stops {s.profile.stops.map(p=>p.number).join(', ')||'not linked'}</small><Tag text={s.profile.status} color={v.colors[s.profile.status]}/>{s.removed_at?<Tag text="Removed · staff only"/>:!s.is_published?<Tag text="Draft"/>:null}</button>)}
 {!v.data.length?<div className="sr2t-empty"><h3>{v.loading?'Loading SR2T sites':v.failed?'Inventory unavailable':v.hasSites?'No matching sites':v.removed?'No removed sites':'No active SR2T sites'}</h3><Note>{v.loading?'Fetching the current inventory.':v.failed?'Use Retry loading sites to try again.':v.hasSites?'Adjust the search or clear the filters.':v.removed?'Removed sites can be restored here as staff drafts.':'SR2T sites appear here when added. Local stops remain in the normal stop network.'}</Note></div>:null}
 </div></>}
function MapPreview({v,site}:{v:View;site:Site}){const ref=useRef<HTMLDivElement>(null);const mount=v.actions.map;useEffect(()=>{if(ref.current)return mount(ref.current,site)},[mount,site,v.network?.fingerprint]);return <div ref={ref} className="sr2t-map" aria-label="SR2T linked stop locations"/>}
function Adapter({v,site}:{v:View;site:Site}){const ref=useRef<HTMLDivElement>(null);const mount=v.actions.field;useEffect(()=>{if(ref.current)return mount(ref.current,site)},[mount,site]);return <div ref={ref}/>}
function Staff({v,site}:{v:View;site:Site}){
 const [result,setResult]=useState<StaffData|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);const fetch=v.actions.staff;
 useEffect(()=>{let active=true;setResult(null);setError('');fetch(site).then(value=>{if(active)setResult(value)}).catch(e=>{if(active)setError(e.message||'Staff details unavailable')});return()=>{active=false}},[fetch,site,retry]);
 return <div className="sr2t-private">{error?<><p role="alert">Staff details unavailable: {error}</p><Button onClick={()=>setRetry(n=>n+1)}>Retry staff details</Button></>:!result?<p role="status">Loading staff details…</p>:<><h4>Staff only</h4>{[['owner','MARTA coordination owner'],['next_action','Next action'],['notes','Internal notes']].map(([k,title])=><div key={k}><strong>{title}</strong><Note>{result.notes[k]||'Not recorded'}</Note></div>)}<h4>Site change history</h4>{result.history.length?result.history.map((h,i)=><Note key={`${h.changed_at}-${i}`}>{new Date(h.changed_at).toLocaleString()} · version {h.after_record.version} · {!h.before_record?'Created':!h.before_record.removed_at&&h.after_record.removed_at?'Removed from SR2T':h.before_record.removed_at&&!h.after_record.removed_at?'Restored as draft':'Updated'} · staff {String(h.changed_by||'unknown').slice(0,8)}</Note>):<Note>No site changes recorded.</Note>}</>}</div>
}
function Overview({v,site}:{v:View;site:Site}){const p=site.profile,geography=v.actions.location(site);const pairs=[['Stop numbers',p.stops.map(s=>s.number).join(', ')],['City and county',geography.summary],['Location',p.location],['Construction start',p.start_date||'Timing unknown'],['Construction finish',p.finish_date||'Timing unknown'],['Date certainty',p.date_certainty],['Last source verification',p.verified_date||'Not recorded'],['Record updated',site.updated_at?new Date(site.updated_at).toLocaleDateString():'Not recorded']];return <>
 <dl>{pairs.map(([title,value])=><div key={title}><dt>{title}</dt><dd>{value||'Not provided'}</dd></div>)}</dl>
 <MapPreview v={v} site={site}/>
 <h4>Stops served</h4>{v.boundaryVintage?<Note>Jurisdictions are based on mapped stop locations and U.S. Census boundaries from {v.boundaryVintage}.</Note>:null}
 {p.stops.map((s,i)=>{
  const stale=s.match_status==='matched'&&s.network_fingerprint!==v.network?.fingerprint;
  const names=v.actions.routes(s),streetView=v.streetViews?.get(s.number);
  return <div className="sr2t-review" key={`${s.number}-${i}`}>
   <strong>Stop {s.number}</strong> <Tag text={stale?'Needs review · network changed':s.match_status==='matched'?'Linked to current stop':s.match_status==='needs_review'?'Needs review':'Unmatched'}/>
   <Note>{s.stop_name||'Stop name pending confirmation'}</Note><Note>{geography.stops[i]}</Note>
   {names.length?<Note>Imported route associations: {names.join(' · ')}</Note>:null}
   {streetView?<a className="land-link" href={streetView} target="_blank" rel="noopener noreferrer" aria-label={`Open Street View for stop ${s.number}`}>Open Street View</a>:null}
  </div>
 })}
 {p.public_notes?<><h4>Additional information</h4><Note>{p.public_notes}</Note></>:null}<div className="sr2t-notice">A stop match identifies a linked network stop. Planned, delivered and field-verified improvements are separate states; this profile does not certify an entire walking connection as accessible.</div>
 </>}
function Plan({v,document:d}:{v:View;document:Document}){const [busy,setBusy]=useState(false),[error,setError]=useState(''),[fallback,setFallback]=useState('');async function open(){const viewer=window.open('about:blank','_blank');if(viewer)viewer.opener=null;setBusy(true);setError('');setFallback('');try{const url=await v.actions.plan(d);if(viewer)viewer.location.replace(url);else setFallback(url);}catch(e){viewer?.close();setError(e instanceof Error?e.message:'Plan unavailable');}finally{setBusy(false)}}return <div className="sr2t-plan-link"><Button onClick={open} disabled={busy}>{busy?'Opening PDF…':'Open PDF · '+(d.title||d.filename||'Site plan')}</Button><Note>{(d.size/1048576).toFixed(1)} MB · {d.is_public?'Available with the published site':'File access: staff only'}</Note>{error?<p role="alert">Could not open this plan: {error}</p>:null}{fallback?<a className="land-link" href={fallback} target="_blank" rel="noopener noreferrer">Open PDF ↗</a>:null}</div>}
function Evidence({v,site}:{v:View;site:Site}){const p=site.profile,docs=p.documents.filter(d=>!d.storage_path||v.admin||d.is_public),source=v.actions.http(p.source_url);return <>{p.source_title?<Note>{p.source_title}</Note>:null}{source?<a className="land-link" href={source} target="_blank" rel="noopener noreferrer">Open source record ↗</a>:null}<div className="sr2t-link-list">{docs.map((d,i)=>d.storage_path?<Plan key={d.storage_path} v={v} document={d}/>:v.actions.http(d.url)?<a key={`${d.url}-${i}`} className="land-link" href={v.actions.http(d.url)} target="_blank" rel="noopener noreferrer">{d.kind==='Photo'?'Photo: ':'Plan / document: '}{d.title||d.url}</a>:null)}</div>{!docs.length?<Note>No public site plans or photos have been added.</Note>:null}</>}
function Profile({v}:{v:View}){const s=v.site;if(!s)return <><div className="eyebrow">SR2T site profiles</div><h3>A clearer view of each improvement</h3><Note>Select a site to see its stop links, documented improvements, delivery dates and source plans.</Note><Note>A site can serve several stops. Site and stop totals are counted separately.</Note></>;
 const tabs=[['overview','Overview'],['improvements','Improvements'],['evidence','Plans & photos'],...(v.admin?[['field','Field visits'],['staff','Staff & history']]:[])],tab=tabs.some(([key])=>key===v.tab)?v.tab:'overview';
 return <><div className="eyebrow">Safe Routes to Transit · {s.site_id}</div><h3>{s.profile.name}</h3><Tag text={s.profile.status} color={v.colors[s.profile.status]}/>{s.profile.phase?<Tag text={s.profile.phase}/>:null}{s.removed_at?<Tag text="Removed · administrators only"/>:!s.is_published?<Tag text="Draft · administrators only"/>:null}
 {v.hiddenSelection?<div className="sr2t-notice">This selected site is outside your active filters. <Button onClick={v.actions.clear} disabled={v.busy}>Clear filters to show it in the list</Button></div>:null}
 {s.removed_at?<Note>Removed from SR2T. The underlying stops and routes are unchanged. Plans, notes and history are retained.</Note>:null}
 <div className="land-actions">{s.removed_at?v.admin?<Button onClick={()=>v.actions.restore(s)} disabled={v.busy}>Restore as draft</Button>:null:<><Button onClick={()=>v.actions.show(s)} disabled={v.busy}>Show on main map</Button><Button onClick={()=>v.actions.copy(s)}>Copy site link</Button>{v.admin?<><Button onClick={()=>v.actions.edit(s)} disabled={v.busy}>Edit site</Button><Button onClick={()=>v.actions.remove(s)} disabled={v.busy}>Remove SR2T site</Button></>:null}</>}</div>
 <div id="sr2tRemovalSlot"/>
 <div className="sr2t-tabs" role="group" aria-label="Site profile sections">{tabs.map(([key,title])=><button type="button" key={key} className="land-button" aria-pressed={tab===key} onClick={()=>v.actions.tab(key)} disabled={v.busy}>{title}</button>)}</div>
 {tab==='overview'?<Overview v={v} site={s}/>:tab==='improvements'?s.profile.improvements.length?s.profile.improvements.map((item,i)=><div className="sr2t-review" key={i}><strong>{item.type}</strong> <Tag text={item.state}/><Note>{item.details||'Details not supplied'}</Note></div>):<Note>Improvement scope has not been supplied.</Note>:tab==='evidence'?<Evidence v={v} site={s}/>:tab==='field'&&v.admin?<Adapter v={v} site={s}/>:tab==='staff'&&v.admin?<Staff v={v} site={s}/>:null}
 </>
}
const roots=new WeakMap<HTMLElement,Root>();
export function workspace(host:HTMLElement,part:'filters'|'stats'|'list'|'profile',view:View){let root=roots.get(host);if(!root){root=createRoot(host);roots.set(host,root)}flushSync(()=>root.render(part==='filters'?<Filters v={view}/>:part==='stats'?<Stats v={view}/>:part==='list'?<SiteList v={view}/>:<Profile key={`${view.selected}-${view.site?.version}`} v={view}/>));}
