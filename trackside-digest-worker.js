/* Public geometry comparison off the UI thread. No network or database writes. */
importScripts('./trackside-land-core.js?v=20261218-permits','./trackside-coordination-core.js?v=20261218-permits','./trackside-bus-core.js?v=20261218-permits','./trackside-bus-proximity.js?v=20261206','./trackside-digest-core.js?v=20261218-gdot-dates');
self.onmessage=async event=>{const{id,watch,data}=event.data||{};try{const result=await TracksideDigestCore.snapshot(watch,data);self.postMessage({id,result});}catch(error){self.postMessage({id,error:error.message});}};
