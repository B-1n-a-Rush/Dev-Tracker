import {memo,useMemo,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Timeline} from './Timeline';
import type {Bridge,Control,Snapshot,FindingRow} from './types';
const main=['busRoute','busDirection','busProjectType','busSchedule'];
const advanced=['busPattern','busNetworkVersion','busDistance','busDateStart','busDateFinish','busAgency','busJurisdiction','busReviewStatus','busDecisionFilter'];
function Field({c,bridge,busy}:{c?:Control;bridge:Bridge;busy:boolean}){if(!c||c.hidden)return null;return <label className="land-field" htmlFor={c.id}>{c.label}{c.select?<select id={c.id} value={c.value} disabled={busy} onFocus={()=>bridge.focus(c.id)} onChange={e=>void bridge.input(c.id,e.currentTarget.value)}>{c.options.map((o,i)=><option key={o.value+'-'+i} value={o.value}>{o.textContent}</option>)}</select>:<input id={c.id} className="bus-input" type={c.type} value={c.value} placeholder={c.placeholder} disabled={busy} onFocus={()=>bridge.focus(c.id)} onChange={e=>void bridge.input(c.id,e.currentTarget.value)}/>}</label>}
function Controls({state:s,bridge}:{state:Snapshot;bridge:Bridge}){return <>
 <p id="busMessage" className="land-message" role="status" aria-live="polite">{s.message}</p>{s.busy?<p className="bus-progress" role="status">Loading and screening construction data… Saved staff decisions are retained.</p>:null}
 <div className="bus-controls bus-primary-controls">{main.map(id=><Field key={id} c={s.controls[id]} bridge={bridge} busy={s.busy}/>)}</div>
 </>}
function Advanced({state:s,bridge}:{state:Snapshot;bridge:Bridge}){
 const distance=s.controls.busDistance;
 return <details id="busAdvancedFilters" className="bus-advanced">
   <summary>Advanced filters · {distance?.options.find(o=>o.value===distance.value)?.textContent||'250 feet'}</summary>
   <div className="bus-controls">{advanced.map(id=><Field key={id} c={s.controls[id]} bridge={bridge} busy={s.busy}/>)}</div>
   <p className="land-note">Custom dates accept YYYY, YYYY-MM or YYYY-MM-DD and include projects with unknown timing. The 90-day filter requires a sourced construction start.</p>
  </details>
}
function ActiveFilters({state:s,bridge}:{state:Snapshot;bridge:Bridge}){
 const active=['busDirection','busPattern','busProjectType','busSchedule','busDateStart','busDateFinish','busAgency','busJurisdiction','busReviewStatus','busDecisionFilter'].map(id=>s.controls[id]).filter(c=>c&&!c.hidden&&c.value);
 if(!active.length)return null;
 return <div className="bus-filter-chips" aria-label="Active bus impact filters">
   {active.map(c=><button type="button" className="bus-filter-chip" data-primary={main.includes(c.id)} key={c.id} disabled={s.busy} onClick={()=>void bridge.input(c.id,'')} aria-label={'Remove '+c.label+' filter'}>
    {c.options.find(o=>o.value===c.value)?.textContent||c.label+': '+c.value} ×
   </button>)}
   <button id="busClear" type="button" className="land-button" disabled={s.busy} onClick={bridge.clear}>Clear impact filters</button>
  </div>
}
function RouteSource({state:s,bridge}:{state:Snapshot;bridge:Bridge}){
 if(!s.route)return null;
 return <>
  <h3>{s.route.name}</h3>
  <p className="land-note">Route reference · {s.route.evidence}</p>
  <p className="land-note">{s.route.directions} selected alignments · Route color {s.route.color}. Headways and speeds do not establish an operating calendar.</p>
  <details>
   <summary>Original route direction / pattern attributes</summary>
   {s.route.attributes.map((a,i)=><section key={i}>
    <strong>{a.name}</strong>
    <dl className="bus-attributes">{a.fields.map(([key,value])=><div className="bus-attribute-row" key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    {bridge.http(a.url)?<a className="land-link" href={bridge.http(a.url)} target="_blank" rel="noopener noreferrer">Original Remix source</a>:null}
   </section>)}
  </details>
 </>
}
function Summary({state:s,bridge}:{state:Snapshot;bridge:Bridge}){if(!s.route)return null;return <>
 <div id="busRouteSummary" className="bus-route-header" style={{borderLeftColor:s.route.color}}><h3>{s.route.name}</h3></div>
 <div id="busStats" className="bus-summary-grid">{s.stats.map(([value,label])=><div key={label}><strong>{value}</strong><span>{label}</span></div>)}</div><details id="busWindowsSection"><summary id="busWindowsSummary">{s.windows.length} route-wide combined work window{s.windows.length===1?'':'s'}</summary><div id="busCombinedWindows" className="bus-windows" aria-label="Route-wide combined work windows">{s.windows.slice(0,50).map(w=><button key={w.key} type="button" className="bus-window" title={w.physical} disabled={s.busy} onClick={()=>bridge.window(w)}>{w.start} → {w.finish} · {w.count} findings · {w.certainty}<small>{w.physical}</small></button>)}{!s.windows.length?<p className="land-note">No overlapping work windows found with complete dates. Individual findings and unknown dates still need review.</p>:null}{s.windows.length>50?<p className="land-note">Showing the first 50 windows. Narrow the date range to inspect the rest.</p>:null}</div></details>
 </>}
const Finding=memo(function Finding({row:r,active,busy,select}:{row:FindingRow;active:boolean;busy:boolean;select(id:string):void}){return <article className="bus-finding-card"><button type="button" data-project-id={r.id} aria-pressed={active} disabled={busy} onClick={()=>select(r.id)}><strong>{r.name}</strong><small>{[r.agency,r.jurisdiction,r.category].filter(Boolean).join(' · ')}</small><span className="bus-timing-badge" data-timing={r.outlook.group}>{r.outlook.label}</span><small>{r.timing}</small>{r.combined?<small>Overlapping work windows</small>:null}<small className={r.low?'bus-low-confidence':''}>{r.location} · {r.stops} related stops in selected directions</small><small>{r.review}</small>{r.workflow?<small className="bus-review-summary">{r.workflow}{r.owner?' · Owner: '+r.owner:''}</small>:null}</button>{r.evidence?.length?<details><summary>Why flagged?</summary><ul>{r.evidence.map(fact=><li key={fact}>{fact}</li>)}</ul></details>:null}</article>});
function Results({state:s,bridge}:{state:Snapshot;bridge:Bridge}){const page=s.rows.slice(s.page*20,(s.page+1)*20);return <><div id="busFindingList" className="bus-list" aria-label="Potential construction impact results" aria-busy={s.busy}>{page.map(row=><Finding key={row.id} row={row} active={row.id===s.selected} busy={s.busy} select={bridge.select}/>)}{!s.rows.length?<p className="land-note">{s.error||(s.busy?'Loading network and construction screening…':!s.route?'No local bus routes are available in this network.':s.completed?'No mapped work matches these filters. This does not establish that no work affects the route.':'Screening has not completed.')}</p>:null}</div><div id="busPagination" className="land-actions bus-pagination"><button type="button" className="land-button" disabled={s.busy||s.page===0} onClick={()=>bridge.page(s.page-1)}>← Previous</button><p className="land-note" role="status">Showing {s.rows.length?s.page*20+1:0}–{Math.min((s.page+1)*20,s.rows.length)} of {s.rows.length}</p><button type="button" className="land-button" disabled={s.busy||(s.page+1)*20>=s.rows.length} onClick={()=>bridge.page(s.page+1)}>Next →</button></div></>}
function View({bridge,part}:{bridge:Bridge;part:string}){const state=useSyncExternalStore(bridge.subscribe,bridge.getSnapshot,bridge.getSnapshot),ids=useMemo(()=>state.rows.slice(state.page*20,(state.page+1)*20).map(r=>r.id),[state.rows,state.page]);if(part==='source')return <RouteSource state={state} bridge={bridge}/>;if(part==='active')return <ActiveFilters state={state} bridge={bridge}/>;if(part==='advanced')return <Advanced state={state} bridge={bridge}/>;if(part==='controls')return <Controls state={state} bridge={bridge}/>;if(part==='summary')return <Summary state={state} bridge={bridge}/>;if(part==='results')return <Results state={state} bridge={bridge}/>;return <Timeline data={state.timeline} ids={ids} selected={state.selected} select={bridge.select}/>}
export function bus(hosts:Record<string,HTMLElement>,bridge:Bridge){const roots=Object.entries(hosts).map(([part,host])=>{const root=createRoot(host);flushSync(()=>root.render(<View part={part} bridge={bridge}/>));return root});return{unmount:()=>roots.forEach(root=>root.unmount())}}
