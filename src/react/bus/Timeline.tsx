import {memo, useLayoutEffect, useRef} from 'react';
import type {Timeline as TimelineData} from './types';

export const Timeline = memo(function Timeline({data, ids, selected, select}:{
  data: TimelineData|null;
  ids: string[];
  selected: string|null;
  select(id:string):void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const axis = useRef<HTMLDivElement>(null);
  const today = data?.today;
  // Start at the relevant part of long schedules. Selecting a project should
  // leave the user's horizontal scroll position alone.
  useLayoutEffect(() => {
    if (today == null || !scroll.current || !axis.current) return;
    const track = axis.current;
    const visibleWidth = scroll.current.clientWidth - track.offsetLeft;
    scroll.current.scrollLeft = track.offsetWidth * today / 100 - visibleWidth / 2;
  }, [today, data?.width]);
  if (!data) return null;
  const shown = new Set(ids);
  const rows = data.rows.filter(r => shown.has(r.id));
  const todayMark = today == null ? null :
    <i className="coord-time-today" style={{left:today+'%'}} title="Today"/>;
  return <>
    <h3>Route-focused construction timeline</h3>
    <p className="land-note">Showing this page of results. Striped bars show estimates. Purple bars show permit windows. Work can be underway even when the finish date is an estimate.</p>
    <div ref={scroll} className="coord-timeline-scroll" tabIndex={0} role="region" aria-label="Bus construction timeline. Scroll horizontally to inspect dates.">
      <div className="coord-time-canvas" style={{minWidth:data.width}}>
        <div className="coord-time-axis">
          <div className="coord-time-label">Project or permit / agency</div>
          <div ref={axis} className="coord-time-axis-track">
            {data.ticks.map((tick,i)=><span key={i} className="coord-time-tick" style={{left:tick.left+'%',width:tick.width+'%'}}>{tick.label}</span>)}
            {todayMark}
          </div>
        </div>
        {rows.map(r=><button type="button" key={r.key} className={'coord-time-row coord-time-project'+(selected===r.id?' selected':'')}
          data-project-id={r.id} aria-pressed={selected===r.id} aria-label={r.label} title={r.label} onClick={()=>select(r.id)}>
          <span className="coord-time-label">
            <strong>{r.name}</strong>
            <small>{r.agency}</small>
            <span className="bus-timing-badge" data-timing={r.outlook.group}>{r.outlook.label}</span>
            <small>{r.phase} · {r.timing}</small>
          </span>
          <span className="coord-time-track">
            {todayMark}
            {r.bands.map((band,i)=><i key={i} className="coord-time-reference" style={{left:band.left+'%',width:band.width+'%'}} title="Route-wide combined work window"/>)}
            {['complete','start-only','finish-only'].includes(r.kind)?<>
              <span className={'coord-time-bar'+(!r.confirmed&&!r.outlook.group.startsWith('permit-')?' approximate':'')+(r.kind!=='complete'?' endpoint':'')}
                style={{left:r.left+'%',width:r.width+'%',backgroundColor:r.outlook.group.startsWith('permit-')?'#80459c':r.outlook.group==='under-construction'?'#126652':r.outlook.group==='estimated-current'?'#ae6300':'#667d9b'}}/>
              {r.kind!=='complete'?<small className="coord-time-incomplete">{r.kind==='start-only'?'Finish unknown':'Start unknown'}</small>:null}
            </>:<span className="coord-time-empty">{r.kind==='invalid'?'Dates need review':'Construction dates unavailable'}</span>}
          </span>
        </button>)}
      </div>
    </div>
    <p className="land-note">Shaded bands mark overlapping dates anywhere on this route. Verify the work limits and stop access with the agency. The map, totals and combined windows use all filtered findings.</p>
  </>;
});
