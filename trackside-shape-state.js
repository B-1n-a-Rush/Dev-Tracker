/* Immutable UI state shared by the legacy export service and React view. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TracksideShapeState=api;})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
function create(descriptions,available,isAdmin,scopeFor=()=> 'published',listed=()=>true,hasFadedProjects=()=>false){
 const listeners=new Set(),defaults=['development_projects','high_capacity_routes','sr2t_stops'];let selected=new Set(),initialized=false,busy=false,includeDrafts=false,includeFadedProjects=true,text='Choose one or more layers.',error=false,snapshot,scope='published',toolLayer='',mapState=null,preview='';
 function emit(){const staff=isAdmin();if(!staff)includeDrafts=false;const layers=descriptions.filter(([id])=>toolLayer?id===toolLayer:listed(id,scope)).map(([id,title,help])=>{const enabled=!!available(id,scope);if(!enabled)selected.delete(id);return Object.freeze({id,title,help,available:enabled,checked:enabled&&selected.has(id)});});snapshot=Object.freeze({layers:Object.freeze(layers),busy,isAdmin:staff,includeDrafts,scope,toolLayer,includeFadedProjects,hasFadedProjects:scope==='view'&&hasFadedProjects(),message:text,error,preview});for(const notify of listeners)notify();}
 function refresh(){if(busy)return;emit();}
 function open(only){
  // Reopening the map or visiting a tool must preserve the user's view choice.
  if((mapState?.scope??scope)!=='view')includeFadedProjects=true;
  if(only&&scopeFor(only)==='analysis'){
   if(!toolLayer)mapState={scope,selected,initialized};
   toolLayer=only;
   scope='analysis';
   selected=new Set(available(only,scope)?[only]:[]);
   text=selected.size?'Download the current tool results.':'No tool results are available to export.';
  }else{
   if(toolLayer){
    ({scope,selected,initialized}=mapState);
    toolLayer='';
    mapState=null;
   }
   if(only){
    scope=scopeFor(only);
    selected=new Set(descriptions.filter(([id])=>id===only&&available(id,scope)).map(([id])=>id));
    initialized=true;
   }else if(!initialized){
    selected=new Set(defaults.filter(id=>available(id,scope)));
    initialized=true;
   }
   text='Choose layers to download.';
  }
  error=false;
  emit();
 }
 function toggleLayer(id,checked){if(busy||toolLayer||!descriptions.some(([key])=>key===id)||!available(id,scope))return;checked?selected.add(id):selected.delete(id);emit();}
 function selectAll(){if(busy||toolLayer)return;selected=new Set(descriptions.filter(([id])=>available(id,scope)).map(([id])=>id));emit();}
 function clearSelection(){if(busy||toolLayer)return;selected.clear();initialized=true;emit();}
 function setScope(value){if(busy||toolLayer||!['published','view'].includes(value))return;scope=value;selected=new Set([...selected].filter(id=>available(id,scope)));if(!selected.size)selected=new Set(descriptions.filter(([id])=>available(id,scope)).map(([id])=>id));emit();}
 function setIncludeFadedProjects(value){if(busy||scope!=='view')return;includeFadedProjects=!!value;emit();}
 function setIncludeDrafts(value){if(busy)return;includeDrafts=isAdmin()&&!!value;emit();}
 function setPreview(value){if(preview!==value){preview=value;emit();}}
 function setBusy(value){busy=!!value;emit();}
 function message(value,failed=false){text=String(value);error=!!failed;emit();}
 function authChanged(){if(!isAdmin())includeDrafts=false;emit();}
 emit();return Object.freeze({getSnapshot:()=>snapshot,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},open,refresh,toggleLayer,selectAll,clearSelection,setScope,setIncludeFadedProjects,setIncludeDrafts,setPreview,setBusy,message,authChanged,selected:()=>snapshot.layers.filter(l=>l.checked&&l.available).map(l=>l.id)});
}
return Object.freeze({create});
});
