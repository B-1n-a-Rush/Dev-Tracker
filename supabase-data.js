(() => {
  const config = window.TRACKSIDE_SUPABASE_CONFIG;
  if (!config?.url || !config?.publishableKey) return;

  const sessionKey = 'trackside-supabase-session-v1';
  const publicRouteCheck = window.parent && window.parent !== window && /^[a-f0-9]{32}$/.test(new URL(window.location.href).searchParams.get('public-route-check') || '');
  const authUrl = `${config.url}/auth/v1`;
  const restUrl = `${config.url}/rest/v1`;
  const functionsUrl = `${config.url}/functions/v1`;
  const projectStatusColors = Object.freeze({
    Planning: '#7b61c7',
    Construction: '#f4a261',
    Complete: '#3d9bd1', Canceled: '#687481', Postponed: '#a77515'
  });
  const sessionIdleTimeoutMs = Math.max(Number(config.sessionIdleTimeoutMinutes) || 30, 5) * 60 * 1000;
  const sessionMaxLifetimeMs = Math.max(Number(config.sessionMaxLifetimeHours) || 8, 1) * 60 * 60 * 1000;
  const sessionStartedField = 'trackside_started_at';
  const sessionActivityField = 'trackside_last_activity_at';
  let sessionExpiryTimer = null;
  let lastActivityWrite = 0;
  let expiringSession = null;

  const readSession = () => {
    if (publicRouteCheck) return null;
    try {
      return JSON.parse(localStorage.getItem(sessionKey)) || null;
    } catch {
      return null;
    }
  };

  const writeSession = session => {
    if (session) localStorage.setItem(sessionKey, JSON.stringify(session));
    else localStorage.removeItem(sessionKey);
    scheduleSessionExpiry(session);
  };

  const withSessionMetadata = (session, previous = null, markActive = false) => {
    const now = Date.now();
    return {
      ...session,
      [sessionStartedField]: Number(previous?.[sessionStartedField]) || now,
      [sessionActivityField]: markActive
        ? now
        : Number(previous?.[sessionActivityField]) || now
    };
  };

  const sessionExpiration = (session, now = Date.now()) => {
    const startedAt = Number(session?.[sessionStartedField]) || now;
    const lastActivityAt = Number(session?.[sessionActivityField]) || startedAt;
    const maximumAt = startedAt + sessionMaxLifetimeMs;
    const inactivityAt = lastActivityAt + sessionIdleTimeoutMs;
    const expiresAt = Math.min(maximumAt, inactivityAt);
    return {
      expired: now >= expiresAt,
      expiresAt,
      reason: maximumAt <= inactivityAt ? 'maximum_lifetime' : 'inactivity'
    };
  };

  function scheduleSessionExpiry(session) {
    if (sessionExpiryTimer) clearTimeout(sessionExpiryTimer);
    sessionExpiryTimer = null;
    if (!session?.access_token) return;
    const expiration = sessionExpiration(session);
    const delay = Math.max(0, expiration.expiresAt - Date.now());
    sessionExpiryTimer = setTimeout(() => {
      const current = readSession();
      if (!current?.access_token) return;
      const currentExpiration = sessionExpiration(current);
      if (currentExpiration.expired) void expireSession(current, currentExpiration.reason);
      else scheduleSessionExpiry(current);
    }, Math.min(delay + 50, 2147483647));
  }

  async function expireSession(session, reason) {
    if (expiringSession) return expiringSession;
    expiringSession = (async () => {
      try {
        if (session?.access_token) {
          await request(`${authUrl}/logout`, {
            method: 'POST',
            headers: {
              apikey: config.publishableKey,
              Authorization: `Bearer ${session.access_token}`
            }
          });
        }
      } catch {
        // Local expiry still takes effect if the network is unavailable.
      } finally {
        writeSession(null);
        if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
          window.dispatchEvent(new window.CustomEvent('trackside:session-expired', {
            detail: { reason }
          }));
        }
      }
    })();
    try { await expiringSession; }
    finally { expiringSession = null; }
  }

  async function request(url, options = {}) {
    const response = await fetch(url, options);
    const text = await response.text();
    let body = null;
    if (text) {
      try { body = JSON.parse(text); }
      catch { body = text; }
    }
    if (!response.ok) {
      const message = body?.message || body?.msg || body?.error_description || body?.error || `Request failed (${response.status})`;
      const error = new Error(message);
      error.status = response.status;
      error.code = body?.code || null;
      throw error;
    }
    return options.method === 'HEAD' ? response.headers : body;
  }

  async function refreshSession(session) {
    if (!session?.refresh_token) return null;
    const refreshed = await request(`${authUrl}/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: config.publishableKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ refresh_token: session.refresh_token })
    });
    const refreshedWithMetadata = withSessionMetadata(refreshed, session);
    writeSession(refreshedWithMetadata);
    return refreshedWithMetadata;
  }

  async function getSession() {
    let session = readSession();
    if (!session?.access_token) return null;
    if (!session[sessionStartedField] || !session[sessionActivityField]) {
      session = withSessionMetadata(session, session);
      writeSession(session);
    }
    const expiration = sessionExpiration(session);
    if (expiration.expired) {
      await expireSession(session, expiration.reason);
      return null;
    }
    const expiresAt = Number(session.expires_at || 0);
    if (expiresAt && expiresAt <= Math.floor(Date.now() / 1000) + 60) {
      try { session = await refreshSession(session); }
      catch { writeSession(null); return null; }
    }
    return session;
  }

  async function signIn(email, password) {
    const session = await request(`${authUrl}/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: config.publishableKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ email, password })
    });
    const sessionWithMetadata = withSessionMetadata(session, null, true);
    writeSession(sessionWithMetadata);
    return sessionWithMetadata;
  }

  const decodeJwtPayload = token => {
    try {
      const encoded = String(token || '').split('.')[1];
      if (!encoded) return {};
      const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
      return JSON.parse(atob(padded));
    } catch {
      return {};
    }
  };

  async function consumeAuthRedirect() {
    if (publicRouteCheck) return null;
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const query = new URLSearchParams(window.location.search);
    const error = hash.get('error_description') || query.get('error_description');
    if (error) {
      window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
      return { error, type: hash.get('type') || query.get('type') || '' };
    }
    const accessToken = hash.get('access_token');
    if (!accessToken) return null;
    const payload = decodeJwtPayload(accessToken);
    const expiresIn = Number(hash.get('expires_in')) || 3600;
    const session = withSessionMetadata({
      access_token: accessToken,
      refresh_token: hash.get('refresh_token') || '',
      expires_in: expiresIn,
      expires_at: Number(hash.get('expires_at')) || Math.floor(Date.now() / 1000) + expiresIn,
      token_type: hash.get('token_type') || 'bearer',
      user: {
        id: payload.sub || '',
        email: payload.email || ''
      }
    }, null, true);
    writeSession(session);
    const callbackType = hash.get('type') || '';
    window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
    return { session, type: callbackType };
  }

  async function updatePassword(password) {
    const session = await getSession();
    if (!session?.access_token) throw new Error('The invitation session expired. Ask the owner to send a new invitation.');
    await request(`${authUrl}/user`, {
      method: 'PUT',
      headers: {
        apikey: config.publishableKey,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ password })
    });
    return getSession();
  }

  function recordActivity() {
    const session = readSession();
    if (!session?.access_token) return false;
    const expiration = sessionExpiration(session);
    if (expiration.expired) {
      void expireSession(session, expiration.reason);
      return false;
    }
    const now = Date.now();
    if (now - lastActivityWrite < 15000) return true;
    lastActivityWrite = now;
    session[sessionActivityField] = now;
    if (!session[sessionStartedField]) session[sessionStartedField] = now;
    writeSession(session);
    return true;
  }

  async function signOut() {
    const session = await getSession();
    try {
      if (session?.access_token) {
        await request(`${authUrl}/logout`, {
          method: 'POST',
          headers: {
            apikey: config.publishableKey,
            Authorization: `Bearer ${session.access_token}`
          }
        });
      }
    } finally {
      writeSession(null);
    }
  }

  async function dataRequest(path, options = {}, requireAuth = false) {
    const session = await getSession();
    if (requireAuth && !session?.access_token) throw new Error('Admin sign-in required.');
    const headers = {
      apikey: config.publishableKey,
      ...options.headers
    };
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
    try {
      return await request(`${restUrl}/${path}`, { ...options, headers, ...(publicRouteCheck ? {cache: 'no-store'} : {}) });
    } catch (error) {
      const authorizationEnded = requireAuth && (
        error?.status === 401 ||
        (error?.status === 403 && (
          error?.code === '42501' ||
          /row-level security|permission denied/i.test(String(error?.message || ''))
        ))
      );
      if (!authorizationEnded) throw error;
      await expireSession(session, 'server_session_ended');
      const sessionError = new Error('This browser’s admin session is no longer active. Sign in again, then save your changes.');
      sessionError.code = 'admin_session_inactive';
      throw sessionError;
    }
  }


  const adminReviewQueues = {
    adminProposals:'project_change_proposals?select=id&status=eq.pending',
    adminInfrastructureReview:'infrastructure_source_findings?select=id&decision=eq.pending',
    adminReports:'project_information_reports?select=id&status=eq.pending',
    adminNewsReview:'project_news_articles?select=id&review_status=eq.pending'
  };

  async function countAdminReviewQueue(section) {
    if (!Object.hasOwn(adminReviewQueues, section)) throw Error('Unknown review queue.');
    const headers = await dataRequest(adminReviewQueues[section] + '&limit=1', {
      method: 'HEAD', headers: {Prefer: 'count=exact'}, cache: 'no-store'
    }, true);
    const total = headers.get('content-range')?.match(/\/(\d+)$/)?.[1];
    const count = total === undefined ? null : Number(total);
    return Number.isSafeInteger(count) ? count : null;
  }

  function announceReviewChange(section, result) {
    if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('trackside:admin-review-changed', {detail:{section}}));
    }
    return result;
  }

  async function getAdminMembership() {
    const session = await getSession();
    const userId = session?.user?.id;
    if (!userId) return null;
    const rows = await dataRequest(`admin_users?select=user_id,role,created_at,invited_at&user_id=eq.${encodeURIComponent(userId)}`, {}, true);
    return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  }

  async function isAdmin() {
    return Boolean(await getAdminMembership());
  }

  async function teamAccessRequest(action, values = {}) {
    const session = await getSession();
    if (!session?.access_token) throw new Error('Owner sign-in is required.');
    return request(`${functionsUrl}/manage-tracker-admins`, {
      method: 'POST',
      headers: {
        apikey: config.publishableKey,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ action, ...values })
    });
  }

  function listAdminTeam() {
    return teamAccessRequest('list');
  }

  function inviteAdmin(email) {
    return teamAccessRequest('invite', { email });
  }

  function revokeAdmin(userId) {
    return teamAccessRequest('revoke', { userId });
  }

  const fromRow = row => ({
    id: row.id,
    name: row.name,
    area: row.area || 'REGIONAL DEVELOPMENT',
    location: row.location || 'MARTA service area',
    status: window.TracksideAreaCore.developmentStatus(row),
    projectType: row.project_type,
    subtypes: row.subtypes || [],
    dri: row.dri || '',
    program: row.metadata?.program || 'Details pending',
    residentialUnits: Number(row.residential_units) || 0,
    hotelUnits: Number(row.metadata?.hotel_units) || 0,
    retailSpaceSqFt: Number(row.metadata?.retail_space_sq_ft) || 0,
    commercialSpaceSqFt: Number(row.metadata?.commercial_space_sq_ft) || 0,
    medicalSpaceSqFt: Number(row.metadata?.medical_space_sq_ft) || 0,
    delivery: row.metadata?.delivery || 'Not provided',
    transit: row.transit || '',
    transitRouteOverrides: Array.isArray(row.transit_route_overrides)
      ? row.transit_route_overrides.slice(0, 2)
      : null,
    investment: row.investment || 'Not disclosed',
    lat: Number(row.latitude),
    lng: Number(row.longitude),
    parcels: row.parcels || [],
    color: projectStatusColors[window.TracksideAreaCore.developmentStatus(row)],
    sourceCopy: row.description || '',
    copy: row.description || '',
    sourceUrl: row.source_url || '',
    sourceStatus: row.source_status || '',
    metadata: row.metadata || {},
    lastVerifiedAt: row.metadata?.last_verified_at || row.updated_at || '',
    updatedAt: row.updated_at || '',
    events: row.events || [],
    sortOrder: Number(row.sort_order) || 0
  });

  const toRow = (project, sortOrder = 0) => ({
    id: project.id,
    name: project.name,
    area: project.area || null,
    location: project.location || null,
    status: window.TracksideAreaCore.developmentStatus(project),
    project_type: project.projectType || 'Commercial',
    subtypes: project.subtypes || [],
    dri: String(project.dri || '').trim() || null,
    residential_units: Number(project.residentialUnits) || 0,
    transit: project.transit || null,
    transit_route_overrides: Array.isArray(project.transitRouteOverrides)
      ? project.transitRouteOverrides.slice(0, 2)
      : null,
    investment: project.investment || null,
    latitude: Number(project.lat),
    longitude: Number(project.lng),
    parcels: project.parcels || [],
    events: project.events || [],
    description: String(project.sourceCopy || '').trim() || null,
    source_url: project.sourceUrl || null,
    source_status: project.sourceStatus || null,
    color: projectStatusColors[window.TracksideAreaCore.developmentStatus(project)],
    metadata: {
      ...(project.metadata || {}),
      program: project.program || null,
      delivery: project.delivery || null,
      source_copy: undefined,
      hotel_units: Number(project.hotelUnits) || 0,
      retail_space_sq_ft: Number(project.retailSpaceSqFt) || 0,
      commercial_space_sq_ft: Number(project.commercialSpaceSqFt) || 0,
      medical_space_sq_ft: Number(project.medicalSpaceSqFt) || 0,
      legacy_x: project.x ?? null,
      legacy_y: project.y ?? null
    },
    sort_order: sortOrder,
    is_published: true,
    updated_at: new Date().toISOString()
  });

  async function listProjects() {
    const rows = await dataRequest('projects?select=*&order=sort_order.asc,name.asc');
    return (rows || []).map(fromRow);
  }

  async function listPublishedProjects() {
    const rows = await dataRequest('projects?select=*&is_published=eq.true&order=sort_order.asc,name.asc');
    return (rows || []).map(fromRow);
  }

  async function listRouteSchedules() {
    return dataRequest('route_construction_schedules?select=*&order=route_id.asc');
  }
  async function listRouteScheduleHistory(routeId, offset=0) {
    if(!/^\d+$/.test(String(routeId))||!Number.isSafeInteger(Number(offset))||Number(offset)<0)throw new Error('Invalid schedule history request');
    return dataRequest('route_schedule_history?select=*&route_id=eq.'+encodeURIComponent(routeId)+'&order=recorded_at.desc,id.desc&limit=30&offset='+Number(offset),{},true);
  }
  async function listCoordinationScheduleCheckpoints() {
    const result=[];
    for(let offset=0;offset<10000;offset+=500){const rows=await dataRequest('infrastructure_coordination_reviews?select=route_key,route_id,infrastructure_id,project_name,status,reviewed_schedule_version,reviewed_infrastructure_schedule,updated_at&order=route_key.asc,infrastructure_id.asc&limit=500&offset='+offset,{},true);if(!Array.isArray(rows))throw new Error('Invalid coordination checkpoint response');result.push(...rows);if(rows.length<500)return result;}
    throw new Error('Coordination queue exceeds the retrieval limit; its totals are unavailable.');
  }
  async function saveCoordinationRecord(table, record, baseline, keys) {
    const suffix=keys.map(key=>encodeURIComponent(key)+'=eq.'+encodeURIComponent(record[key])).join('&');
    const existing=Boolean(baseline?.updated_at);
    const rows=await dataRequest(table+(existing?'?'+suffix+'&updated_at=eq.'+encodeURIComponent(baseline.updated_at):''),{
      method:existing?'PATCH':'POST',
      headers:{'Content-Type':'application/json',Prefer:'return=representation'},
      body:JSON.stringify(record)
    },true);
    if(!Array.isArray(rows)||rows.length!==1)throw new Error('Another administrator changed this record. Refresh the watchlist before saving again.');
    return rows[0];
  }
  // Opt in only after the activity migration. A local pilot never writes shared decisions.
  // Use the existing user session on both sites. Never try the local store after a shared request fails.
  const sharedReviewEnabled=!!config&&['b-1n-a-rush.github.io','127.0.0.1','localhost','[::1]'].includes(window.location?.hostname);
  async function sharedReview(queue,edit=null,signal){
    if(!sharedReviewEnabled||!['activity','discovery'].includes(queue))throw Error('Shared review is unavailable.');
    const discovery=queue==='discovery';
    const result=await dataRequest(discovery?'rpc/tracker_discovery_review':'rpc/tracker_activity_review',{
      method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',signal,
      body:JSON.stringify({p_edit:edit})
    },true);
    return window.TracksideActivity.mergeInbox(queue,result);
  }

  const publishedInfrastructure=()=>publicSnapshots('tracker_published_infrastructure');
  const publishedActivity=()=>publicSnapshots('tracker_published_activity');
  async function publicSnapshots(name){
    const projects=await request(restUrl+'/rpc/'+name,{
      headers:{apikey:config.publishableKey},cache:'no-store',signal:AbortSignal.timeout(15000)
    });
    if(!Array.isArray(projects))throw Error('Published infrastructure unavailable.');
    return projects;
  }

  const activityEnabled=config?.activityEnabled===true&&!['127.0.0.1','localhost','[::1]'].includes(window.location?.hostname);
  async function activityRecords(privateQueue){
    if(!activityEnabled)return [];
    const table=privateQueue?'infrastructure_activity_findings':'infrastructure_activity_segments',items=[];
    for(let i=0;;i+=200){
      const page=await dataRequest(table+'?select=*&order=id&limit=200&offset='+i,{cache:'no-store'},privateQueue);
      if(!Array.isArray(page))throw Error('Could not read construction activity.');
      items.push(...page);
      if(page.length<200)return items;
    }
  }
  async function importActivity(report){
    if(!activityEnabled)throw Error('Shared activity review is disabled.');
    const items=window.TracksideActivity.parseReport(report);
    if(items.length)await dataRequest('infrastructure_activity_findings?on_conflict=id',{
      method:'POST',headers:{'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify(items)
    },true);
  }
  async function saveActivityDecision(id,version,changes){
    if(!activityEnabled||!/^[a-f0-9]{64}$/.test(id)||!Number.isSafeInteger(version))throw Error('Invalid review.');
    const rows=await dataRequest('infrastructure_activity_findings?id=eq.'+id+'&review_version=eq.'+version,{
      method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify(changes)
    },true);
    if(rows?.length!==1)throw Error('This finding changed. Refresh and verify the latest decision.');
    return rows[0];
  }
  async function listInfrastructureSourceFindings() {
    const rows = [];
    for (let offset = 0; ; offset += 200) {
      const page = await dataRequest('infrastructure_source_findings?select=*&order=priority.desc,checked_at.desc,id.asc&limit=200&offset='+offset, {}, true);
      if (!Array.isArray(page)) throw Error('Invalid infrastructure findings response.');
      rows.push(...page);
      if (page.length < 200) return rows;
    }
  }

  async function saveInfrastructureSourceReview(id, version, decision, review_note) {
    if (!/^[a-f0-9]{64}$/.test(id) || !Number.isSafeInteger(version) || version < 0 ||
        !['keep_current','verified_update','agency_confirmation'].includes(decision) || typeof review_note !== 'string' || review_note.length > 1000) {
      throw Error('Choose a valid review decision and note.');
    }
    const rows = await dataRequest('infrastructure_source_findings?id=eq.'+id+'&review_version=eq.'+version, {
      method:'PATCH', headers:{'Content-Type':'application/json',Prefer:'return=representation'},
      body:JSON.stringify({decision,review_note})
    }, true);
    if (rows?.length !== 1) throw Error('Another administrator changed this finding. Refresh findings and verify the latest decision.');
    return announceReviewChange('adminInfrastructureReview',rows[0]);
  }

  async function publishInfrastructureSourceDates(id, version, note, schedule, baseline) {
    const result = await dataRequest('rpc/publish_infrastructure_source_dates',{
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({
        p_id:id, p_version:version, p_note:note, p_schedule:schedule,
        p_updated_at:baseline?.updated_at ?? null
      })
    },true);
    return announceReviewChange('adminInfrastructureReview',result);
  }

  async function listInfrastructureDates() {
    const rows = [];
    for (let offset = 0; ; offset += 500) {
      const page = await dataRequest('infrastructure_construction_dates?select=*&order=infrastructure_id.asc&limit=500&offset='+offset);
      if (!Array.isArray(page)) throw new Error('Invalid infrastructure date response.');
      rows.push(...page);
      if (page.length < 500) return rows;
    }
  }

  async function getInfrastructureDates(id) {
    const rows = await dataRequest('infrastructure_construction_dates?select=*&infrastructure_id=eq.'+encodeURIComponent(id));
    if (!Array.isArray(rows) || rows.length > 1) throw Error('Invalid infrastructure date response.');
    return rows[0] || null;
  }

  async function saveInfrastructureDates(record, baseline) {
    return saveCoordinationRecord('infrastructure_construction_dates',{
      ...record,
      start_source_url:record.source_url === baseline?.source_url && record.construction_start === baseline.construction_start ? baseline.start_source_url ?? null : null,
      finish_source_url:record.source_url === baseline?.source_url && record.construction_finish === baseline.construction_finish ? baseline.finish_source_url ?? null : null
    },baseline,['infrastructure_id']);
  }

  async function listInfrastructureDateHistory(id, offset = 0) {
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid date history page.');
    return dataRequest('infrastructure_construction_date_history?select=id,recorded_at,action,before_record,after_record&infrastructure_id=eq.'
      + encodeURIComponent(id) + '&order=recorded_at.desc,id.desc&limit=20&offset=' + offset, {}, true);
  }

  async function removeInfrastructureDates(id, baseline) {
    const hasPhase = Boolean(baseline.reviewed_phase);
    const options = {method:'DELETE', headers:{Prefer:'return=representation'}};
    if (hasPhase) {
      options.method = 'PATCH';
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify({
        construction_start:null, start_certainty:null, start_source_url:null, agency_start:null,
        construction_finish:null, finish_certainty:null, finish_source_url:null, agency_finish:null
      });
    }
    const rows = await dataRequest('infrastructure_construction_dates?infrastructure_id=eq.'+encodeURIComponent(id)+'&updated_at=eq.'+encodeURIComponent(baseline.updated_at),options,true);
    if (rows?.length !== 1) throw new Error('Another administrator changed these fields. Reopen the editor after refreshing sources.');
    return hasPhase ? rows[0] : null;
  }

  async function saveRouteSchedule(record, baseline) {
    const keys=['route_id','construction_start','start_label','construction_finish','finish_label','phase','source_url','source_title','source_published_at','checked_at','evidence','notes','additional_sources'];
    const clean=Object.fromEntries(keys.filter(key=>record[key]!==undefined).map(key=>[key,record[key]]));
    return saveCoordinationRecord('route_construction_schedules',clean,baseline,['route_id']);
  }
  async function listCoordinationReviews(routeKey,{summary=false}={}) {
    const fields = summary ? 'infrastructure_id,project_name' : '*';
    return dataRequest('infrastructure_coordination_reviews?select='+fields+'&route_key=eq.'+encodeURIComponent(routeKey)+'&order=updated_at.desc',{},true);
  }
  async function getCoordinationAlignmentChanges(routeId) {
    if(!/^\d+$/.test(String(routeId)))throw new Error('Choose a published route.');
    return dataRequest('rpc/coordination_alignment_changes',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({p_route_id:routeId})
    },true);
  }
  async function saveCoordinationReview(record, baseline) {
    const keys=['route_key','route_id','infrastructure_id','project_name','source_url','status','assigned_to','contact','next_action','due_date','notes','reviewed_schedule_version','reviewed_infrastructure_schedule','reviewed_route_match_at','reviewed_route_distance_m','bus_decision','bus_concerns','bus_resolution','reviewed_match_fingerprint','reviewed_network_fingerprint','bus_match_snapshot'];
    const clean=Object.fromEntries(keys.filter(key=>record[key]!==undefined).map(key=>[key,record[key]]));
    return saveCoordinationRecord('infrastructure_coordination_reviews',clean,baseline,['route_key','infrastructure_id']);
  }

  const networkMetadata=new Map();
  async function listLocalBusNetworks() {
    const rows=await dataRequest('local_bus_network_versions?select=fingerprint,network_key,map_name,source_filename,archive_sha256,imported_at,effective_date,verification_status,verification_note,counts,is_active,updated_at,mode_overrides&order=imported_at.desc&limit=100');networkMetadata.clear();for(const row of rows)networkMetadata.set(row.fingerprint,row);return rows;
  }
  async function getLocalBusNetwork(fingerprint) {
    if(!/^[0-9a-f]{64}$/.test(fingerprint))throw new Error('Invalid network version.');
    if(!networkMetadata.has(fingerprint))await listLocalBusNetworks();const metadata=networkMetadata.get(fingerprint);if(!metadata)throw new Error('Network version is unavailable.');
    const fetchData=async()=>{const rows=await dataRequest('local_bus_network_versions?select=fingerprint,data&fingerprint=eq.'+fingerprint);if(rows?.length!==1)throw new Error('Network version is unavailable.');return rows[0].data;};
    const cache=window.TracksideGeometryCache?.shared;const data=cache?await cache.get(config.url,fingerprint,fetchData):await fetchData();return {...metadata,data};
  }
  async function importLocalBusNetwork(bundle,onProgress) {
    const rpc=(name,body)=>dataRequest('rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},true);
    const id=await rpc('begin_local_bus_upload',{p_fingerprint:bundle.fingerprint,p_archive_sha256:bundle.archive_sha256,p_source_filename:bundle.source_filename});
    const payload=JSON.stringify(bundle.data),size=40000,total=Math.ceil(payload.length/size);
    try{
      for(let part=0;part<total;part++){await rpc('append_local_bus_upload',{p_upload_id:id,p_part:part,p_content:payload.slice(part*size,(part+1)*size)});onProgress?.(part+1,total);}
      return await rpc('finish_local_bus_upload',{p_upload_id:id,p_parts:total});
    }catch(error){try{await rpc('cancel_local_bus_upload',{p_upload_id:id});}catch{}throw error;}
  }
  async function updateLocalBusNetwork(record,baseline) {
    const keys=['effective_date','verification_status','verification_note','mode_overrides'];
    const rows=await dataRequest('local_bus_network_versions?fingerprint=eq.'+encodeURIComponent(record.fingerprint)+'&updated_at=eq.'+encodeURIComponent(baseline.updated_at),{method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({...Object.fromEntries(keys.filter(k=>record[k]!==undefined).map(k=>[k,record[k]])),updated_at:new Date().toISOString()})},true);
    if(rows?.length!==1)throw new Error('Network metadata changed. Reload before saving.');return rows[0];
  }
  async function syncLocalBusFindings(fingerprint,lineId,findings,complete=false) {
    return dataRequest('rpc/sync_local_bus_findings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({p_network_fingerprint:fingerprint,p_line_id:lineId,p_findings:findings,p_complete:complete})},true);
  }

  async function listTransitRoutes() {
    return dataRequest(
      'transit_routes?select=id,slug,name,mode,color,dash_array,geometry,miles,source_filename,sort_order,is_published,created_at,updated_at&order=sort_order.asc,name.asc'
    );
  }

  async function listBundledRouteVisibility() {
    return dataRequest('bundled_transit_route_visibility?select=route_name,is_published,updated_at');
  }

  async function listOwnerImpactProjects() {
    const projects = [];
    for (let offset = 0; ; offset += 500) {
      const rows = await dataRequest('projects?select=id,name,latitude,longitude,transit_route_overrides&is_published=eq.true&order=id.asc&limit=500&offset=' + offset);
      if (!Array.isArray(rows)) throw new Error('Invalid published project response.');
      projects.push(...rows.filter(row => row.latitude != null && row.longitude != null).map(row => ({
        id: row.id, name: row.name, lat: Number(row.latitude), lng: Number(row.longitude),
        transitRouteOverrides: row.transit_route_overrides
      })));
      if (rows.length < 500) return projects;
    }
  }

  async function listOwnerAutomationStatus() {
    const rpc=name=>dataRequest('rpc/tracker_automation_'+name, {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}, true);
    const status=await rpc('status');
    // Older installations still provide the last run while the history
    // migration is pending. Never substitute an empty history on failure.
    let history;
    try{ history=await rpc('history'); }
    catch(error){
      if(error.status===401||error.status===403)throw error;
      return status;
    }
    if(!Array.isArray(history))return status;
    const rows=status.map(run=>({...run,history:history.filter(r=>r.automation_id===run.automation_id)}));
    if(window.TracksideAutomationHealth?.pilotStatus)rows.push(window.TracksideAutomationHealth.pilotStatus(history));
    return rows;
  }

  async function listOwnerRouteChanges() {
    const fields = [
      'id', 'route_id', 'bundled_name', 'route_name', 'changed_at', 'geometry_changed', 'restores_change_id',
      'before_published:before_state->>is_published', 'after_published:after_state->>is_published',
      'before_miles:before_state->>miles', 'after_miles:after_state->>miles',
      'before_file:before_state->>source_filename', 'after_file:after_state->>source_filename',
      'after_updated_at:after_state->>updated_at'
    ];
    return dataRequest('owner_route_change_history?select=' + encodeURIComponent(fields.join(',')) + '&order=id.desc&limit=30', {}, true);
  }

  async function changeOwnerRoute(params) {
    return dataRequest('rpc/change_tracker_route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    }, true);
  }

  async function createTransitRoute(route) {
    const rows = await dataRequest('transit_routes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify({
        slug: route.slug,
        name: route.name,
        mode: route.mode,
        color: route.color,
        dash_array: route.dashArray || '10 7',
        geometry: route.geometry,
        miles: Number(route.miles),
        source_filename: route.sourceFilename || null,
        sort_order: Number(route.sortOrder) || 0,
        is_published: route.isPublished !== false,
        updated_at: new Date().toISOString()
      })
    }, true);
    return Array.isArray(rows) ? rows[0] : rows;
  }

  async function updateTransitRoute(id, route, version) {
    const rows = await dataRequest(`transit_routes?id=eq.${encodeURIComponent(id)}&updated_at=eq.${encodeURIComponent(version)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify({
        slug: route.slug,
        name: route.name,
        mode: route.mode,
        color: route.color,
        dash_array: route.dashArray || '10 7',
        geometry: route.geometry,
        miles: Number(route.miles),
        source_filename: route.sourceFilename || null,
        is_published: route.isPublished !== false,
        updated_at: new Date().toISOString()
      })
    }, true);
    if (!Array.isArray(rows) || rows.length !== 1) {
      throw new Error('Route was not updated. Reload the route before making changes.');
    }
    return rows[0];
  }

  async function deleteTransitRoute(id, version) {
    const rows = await dataRequest(`transit_routes?id=eq.${encodeURIComponent(id)}&updated_at=eq.${encodeURIComponent(version)}&select=id`, {
      method: 'DELETE',
      headers: { Prefer: 'return=representation' }
    }, true);
    if (!Array.isArray(rows) || rows.length !== 1) throw new Error('Route was not deleted. Reload the route and try again.');
  }

  async function upsertProject(project, sortOrder, baselineUpdatedAt = '') {
    const record = toRow(project, sortOrder);
    if (baselineUpdatedAt) {
      const filter = 'id=eq.' + encodeURIComponent(project.id) +
        '&updated_at=eq.' + encodeURIComponent(baselineUpdatedAt);
      const rows = await dataRequest('projects?' + filter, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify(record)
      }, true);
      if (!rows?.length) throw new Error('This project changed while you were editing. Refresh the tracker and reopen the record.');
      return fromRow(rows[0]);
    }
    const rows = await dataRequest('projects?on_conflict=id', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation'
      },
      body: JSON.stringify(record)
    }, true);
    return fromRow(rows[0]);
  }

  async function deleteProject(id) {
    await dataRequest(`projects?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=minimal' }
    }, true);
  }

  async function listProjectHistory(projectId = '', limit = 30) {
    const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
    const projectFilter = projectId
      ? `&project_id=eq.${encodeURIComponent(projectId)}`
      : '';
    const rows = await dataRequest(
      `project_change_history?select=id,project_id,action,changed_by,changed_by_email,changed_at,changed_fields,before_data,after_data,change_reason&order=changed_at.desc&limit=${safeLimit}${projectFilter}`,
      {},
      true
    );
    return rows || [];
  }

  async function listAllRows(path, pageSize = 500) {
    const safePageSize = Math.min(Math.max(Number(pageSize) || 500, 1), 1000);
    const rows = [];
    for (let offset = 0; ; offset += safePageSize) {
      const separator = path.includes('?') ? '&' : '?';
      const batch = await dataRequest(
        `${path}${separator}limit=${safePageSize}&offset=${offset}`,
        {},
        true
      );
      const page = Array.isArray(batch) ? batch : [];
      rows.push(...page);
      if (page.length < safePageSize) break;
    }
    return rows;
  }

  async function listAllProjectHistory() {
    return listAllRows(
      'project_change_history?select=id,project_id,action,changed_by,changed_by_email,changed_at,changed_fields,before_data,after_data,change_reason&order=changed_at.desc'
    );
  }

  async function reverseProjectChange(historyId) {
    return dataRequest('rpc/reverse_project_change', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        p_history_id: Number(historyId)
      })
    }, true);
  }

  async function listChangeProposals(status = 'pending', limit = 40, projectId = null) {
    const safeLimit = Math.min(Math.max(Number(limit) || 40, 1), 100);
    const statusFilter = status
      ? `&status=eq.${encodeURIComponent(status)}`
      : '';
    const rows = await dataRequest(
      `project_change_proposals?select=id,project_id,status,source_title,source_url,source_publisher,source_published_at,source_excerpt,analysis_summary,proposed_patch,changed_fields,confidence,baseline_updated_at,suggested_by,detected_at,reviewed_by,reviewed_at,review_note,approved_fields,rejected_fields&order=detected_at.desc&limit=${safeLimit}${statusFilter}${projectId?'&project_id=eq.'+encodeURIComponent(projectId):''}`,
      {},
      true
    );
    return rows || [];
  }

  async function listAllChangeProposals() {
    return listAllRows(
      'project_change_proposals?select=id,project_id,status,source_title,source_url,source_publisher,source_published_at,source_excerpt,analysis_summary,proposed_patch,changed_fields,confidence,baseline_updated_at,suggested_by,detected_at,reviewed_by,reviewed_at,review_note,approved_fields,rejected_fields&order=detected_at.desc'
    );
  }

  async function getMonitoringDashboard() {
    return dataRequest('rpc/get_project_monitoring_dashboard', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: '{}'
    }, true);
  }

  async function getProjectDataHealth(staleAfterDays = 30) {
    const safeDays = Math.min(Math.max(Number(staleAfterDays) || 30, 1), 365);
    return dataRequest('rpc/get_project_data_health', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        p_stale_after_days: safeDays
      })
    }, true);
  }

  async function requestProjectCheck(projectId) {
    const session = await getSession();
    const userId = session?.user?.id;
    if (!session?.access_token || !userId) throw new Error('Admin sign-in required.');
    const rows = await dataRequest('project_monitoring_requests?on_conflict=project_id', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation'
      },
      body: JSON.stringify({
        project_id: projectId,
        requested_by: userId,
        requested_at: new Date().toISOString(),
        status: 'queued'
      })
    }, true);
    return Array.isArray(rows) ? rows[0] : rows;
  }

  async function reviewChangeProposal(proposalId, decision, note = '') {
    const result = await dataRequest('rpc/review_project_change_proposal', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        p_proposal_id: Number(proposalId),
        p_decision: decision,
        p_note: note || null
      })
    }, true);
    return announceReviewChange('adminProposals',result);
  }

  async function reviewChangeProposalFields(proposalId, approvedFields, rejectedFields, note = '') {
    const result = await dataRequest('rpc/review_project_change_proposal_fields', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        p_proposal_id: Number(proposalId),
        p_approved_fields: approvedFields || [],
        p_rejected_fields: rejectedFields || [],
        p_note: note || null
      })
    }, true);
    return announceReviewChange('adminProposals',result);
  }

  async function reviewChangeProposalsBulk(proposalIds, note = '') {
    const result = await dataRequest('rpc/review_project_change_proposals_bulk', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        p_proposal_ids: (proposalIds || []).map(Number),
        p_note: note || null
      })
    }, true);
    return announceReviewChange('adminProposals',result);
  }

  async function submitProjectInformationReport(projectId, category, details, sourceUrl = '') {
    return dataRequest('rpc/submit_project_information_report', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        p_project_id: projectId,
        p_category: category,
        p_details: details,
        p_source_url: sourceUrl || null
      })
    });
  }

  async function submitPublicProjectSubmission(submission) {
    return dataRequest('rpc/submit_public_project_submission', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        p_submission_type: submission.submissionType,
        p_project_id: submission.projectId || null,
        p_project_name: submission.projectName || null,
        p_category: submission.category || null,
        p_corrected_value: submission.correctedValue || null,
        p_details: submission.details,
        p_source_url: submission.sourceUrl,
        p_website: submission.website || null
      })
    });
  }

  async function getProjectSubmissionStatus(trackingCode) {
    return dataRequest('rpc/get_project_submission_status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ p_tracking_code: trackingCode })
    });
  }

  async function listProjectSubmissions(status = 'pending') {
    return dataRequest('rpc/admin_list_project_submissions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ p_status: status })
    }, true);
  }

  async function saveProjectSubmissionDraft(report, draft) {
    return dataRequest('rpc/admin_save_project_submission_draft', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({p_report_id: report.id, p_baseline: report.status_updated_at, p_draft: draft})
    }, true);
  }

  async function publishProjectSubmission(report, project, sortOrder) {
    const row = await dataRequest('rpc/admin_publish_project_submission', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({p_report_id: report.id, p_baseline: report.status_updated_at, p_project: toRow(project, sortOrder)})
    }, true);
    if (!row?.id) throw new Error('The published project could not be found.');
    return announceReviewChange('adminReports',fromRow(row));
  }

  async function listAutomationReviewProjects() {
    return listAllRows('project_change_proposals?select=id,project_id&status=eq.pending&suggested_by=eq.scheduled-news-monitor&order=id.asc');
  }

  async function reviewProjectSubmission(reportId, status, resolutionNote = '') {
    const result = await dataRequest('rpc/admin_review_project_submission', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        p_report_id: Number(reportId),
        p_status: status,
        p_resolution_note: resolutionNote || null
      })
    }, true);
    return announceReviewChange('adminReports',result);
  }

  async function listProjectNews(projectId, limit = 5) {
    const safeLimit = Math.min(Math.max(Number(limit) || 5, 1), 20);
    const rows = await dataRequest(
      `project_news_articles?select=id,project_id,title,url,publisher,published_at,discovered_at,evidence_excerpt,match_confidence,review_status&project_id=eq.${encodeURIComponent(projectId)}&review_status=eq.approved&order=published_at.desc.nullslast,discovered_at.desc&limit=${safeLimit}`
    );
    return rows || [];
  }

  async function listApprovedNews(limit = 40) {
    const safeLimit = Math.min(Math.max(Number(limit) || 40, 1), 100);
    const rows = await dataRequest(
      `project_news_articles?select=id,project_id,title,url,publisher,published_at,discovered_at,evidence_excerpt,match_confidence,review_status&review_status=eq.approved&order=published_at.desc.nullslast,discovered_at.desc&limit=${safeLimit}`
    );
    return rows || [];
  }

  async function listNewsHistory(projectId = null) {
    const items = [], pageSize = 100;
    for (let offset = 0; offset < 10000; offset += pageSize) {
      const project = projectId === null ? '' : `&project_id=eq.${encodeURIComponent(projectId)}`;
      const rows = await dataRequest(`project_news_articles?select=id,project_id,title,url,publisher,published_at,reviewed_at&review_status=eq.approved${project}&order=id.asc&limit=${pageSize}&offset=${offset}`);
      if (!Array.isArray(rows)) throw Error('Approved coverage returned an invalid response.');
      items.push(...rows);
      if (rows.length < pageSize) return items;
    }
    throw Error('Approved coverage exceeds the current paging limit; no partial result was used.');
  }

  async function getProjectNewsStatus(projectId) {
    const rows = await dataRequest(
      `project_news_monitoring_status?select=project_id,last_checked_at&project_id=eq.${encodeURIComponent(projectId)}&limit=1`
    );
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function listNewsReviewQueue(status = 'pending', limit = 60) {
    const safeLimit = Math.min(Math.max(Number(limit) || 60, 1), 100);
    const statusFilter = status && status !== 'all'
      ? `&review_status=eq.${encodeURIComponent(status)}`
      : '';
    const rows = await dataRequest(
      `project_news_articles?select=id,project_id,title,url,publisher,published_at,discovered_at,source_query,evidence_excerpt,match_confidence,review_status,reviewed_at,review_note&order=discovered_at.desc&limit=${safeLimit}${statusFilter}`,
      {},
      true
    );
    return rows || [];
  }

  async function reviewProjectNewsArticle(articleId, decision, note = '') {
    const result = await dataRequest('rpc/review_project_news_article', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        p_article_id: Number(articleId),
        p_decision: decision,
        p_note: note || null
      })
    }, true);
    return announceReviewChange('adminNewsReview',result);
  }

  async function listSR2TSites(includeDrafts = false, includeRemoved = false) {
    if(includeRemoved&&!includeDrafts)throw new Error('Removed sites are available only in the administrator inventory.');
    const rows=[];
    for(let offset=0;offset<=5000;offset+=500){
      const page=await dataRequest('sr2t_sites?select=site_id,profile,is_published,version,updated_at,removed_at'+(includeDrafts?'':'&is_published=eq.true')+(includeRemoved?'':'&removed_at=is.null')+'&order=site_id&limit=500&offset='+offset,{},includeDrafts);
      rows.push(...(page||[]));
      if(rows.length>5000)throw new Error('SR2T inventory exceeds this workspace limit. Narrow the server query before continuing.');
      if(!page||page.length<500){
        const service = window.tracksideSupabase;
        if (!rows.length) return rows;
        const active = (await service.listLocalBusNetworks()).find(version => version.is_active);
        if (!active) throw new Error('Active stop inventory is unavailable.');
        const needsCheck = rows.some(row => !row.removed_at && row.profile.stops.some(stop =>
          stop.match_status === 'matched' && stop.network_fingerprint !== active.fingerprint));
        if (!needsCheck) return rows;
        const network = await service.getLocalBusNetwork(active.fingerprint);
        return window.TracksideSR2TCore.sitesForNetwork(rows, network);
      }
    }
    throw new Error('SR2T inventory is too large to display completely.');
  }
  async function saveSR2TSite(record, notes = null) {
    return dataRequest('rpc/save_sr2t_site',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({p_site_id:record.site_id,p_profile:record.profile,p_is_published:record.is_published,p_baseline_version:record.version??null,p_notes:notes})},true);
  }
  async function setSR2TSiteRemoved(siteId,version,removed){
    if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(siteId)||!Number.isInteger(version)||version<1||typeof removed!=='boolean')throw new Error('Invalid SR2T site action.');
    return dataRequest('rpc/set_sr2t_site_removed',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({p_site_id:siteId,p_baseline_version:version,p_removed:removed})},true);
  }
  const sr2tPlanBucket='sr2t-site-plans';
  function sr2tPlanPath(path){if(typeof path!=='string'||!window.TracksideSR2TCore?.planPath.test(path))throw new Error('Invalid SR2T plan path.');return path.split('/').map(encodeURIComponent).join('/');}
  async function sr2tStorage(path,options={},requireAuth=false){const session=await getSession();if(requireAuth&&!session?.access_token)throw new Error('Admin sign-in required.');const headers={apikey:config.publishableKey,...options.headers};if(session?.access_token)headers.Authorization=`Bearer ${session.access_token}`;return request(`${config.url}/storage/v1/${path}`,{...options,headers});}
  async function uploadSR2TPlan(siteId,file){
    if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(siteId))throw new Error('Enter a valid site ID before saving plans.');
    await window.TracksideSR2TCore.validatePlan(file);const session=await getSession();if(!session?.user?.id||!session.access_token)throw new Error('Admin sign-in required.');
    const storage_path=session.user.id+'/'+siteId+'/'+crypto.randomUUID()+'.pdf';
    await sr2tStorage('object/'+sr2tPlanBucket+'/'+sr2tPlanPath(storage_path),{method:'POST',headers:{'Content-Type':'application/pdf','x-upsert':'false','Cache-Control':'no-cache'},body:file},true);
    return{kind:'Document',title:file.name.slice(0,250),filename:file.name.slice(0,250),storage_path,size:file.size,content_type:'application/pdf',is_public:false};
  }
  async function getSR2TPlanUrl(path){
    const result=await sr2tStorage('object/sign/'+sr2tPlanBucket+'/'+sr2tPlanPath(path),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:300})});
    const value=result?.signedURL||result?.signedUrl;if(!value)throw new Error('No download link was returned.');const base=config.url+'/storage/v1',url=new URL(value.startsWith('/')&&!value.startsWith('/storage/v1/')?base+value:value,config.url);
    if(url.origin!==new URL(config.url).origin||!url.pathname.startsWith('/storage/v1/object/sign/'+sr2tPlanBucket+'/'))throw new Error('Invalid plan download link.');return url.href;
  }
  async function getSR2TNotes(siteId) {
    const rows=await dataRequest('sr2t_site_notes?select=notes&site_id=eq.'+encodeURIComponent(siteId),{},true);return rows?.[0]?.notes||{};
  }
  async function listSR2THistory(siteId) {
    return dataRequest('sr2t_site_history?select=changed_at,changed_by,before_record,after_record&site_id=eq.'+encodeURIComponent(siteId)+'&order=changed_at.desc&limit=30',{},true);
  }


  function fieldSite(id){if(!window.TracksideFieldCore?.siteId.test(id))throw new Error('Invalid SR2T site.');return encodeURIComponent(id);}
  function fieldPhotoPath(value){if(typeof value!=='string'||!window.TracksideFieldCore?.photoPath.test(value))throw new Error('Invalid field photo path.');return value.split('/').map(encodeURIComponent).join('/');}
  async function listSR2TFieldVisits(siteId,offset=0){if(!Number.isInteger(offset)||offset<0)throw new Error('Invalid visit page.');return dataRequest('sr2t_field_visits?select=visit_id,site_id,data,version,created_by,updated_by,created_at,updated_at&site_id=eq.'+fieldSite(siteId)+'&order=data->>visited_on.desc,visit_id&limit=50&offset='+offset,{},true);}
  async function saveSR2TFieldVisit(record){const data=window.TracksideFieldCore.normalize(record.data,record.site_id,record.visit_id);return dataRequest('rpc/save_sr2t_field_visit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({p_visit_id:record.visit_id,p_site_id:record.site_id,p_data:data,p_baseline_version:record.version??null})},true);}
  async function uploadSR2TFieldPhoto(siteId,visitId,file){fieldSite(siteId);if(!window.TracksideFieldCore.uuid.test(visitId))throw new Error('Invalid field visit.');await window.TracksideFieldCore.validatePhoto(file);const session=await getSession();if(!session?.user?.id||!session.access_token)throw new Error('Admin sign-in required.');const storage_path=session.user.id+'/'+siteId+'/'+visitId+'/'+crypto.randomUUID()+'.jpg';await sr2tStorage('object/sr2t-field-photos/'+fieldPhotoPath(storage_path),{method:'POST',headers:{'Content-Type':'image/jpeg','x-upsert':'false','Cache-Control':'no-cache'},body:file},true);return{storage_path,size:file.size,content_type:'image/jpeg'};}
  async function getSR2TFieldPhotoUrl(path){const result=await sr2tStorage('object/sign/sr2t-field-photos/'+fieldPhotoPath(path),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:300})},true);const value=result?.signedURL||result?.signedUrl;if(!value)throw new Error('No photo link was returned.');const url=new URL(value.startsWith('/')&&!value.startsWith('/storage/v1/')?config.url+'/storage/v1'+value:value,config.url);if(url.origin!==new URL(config.url).origin||!url.pathname.startsWith('/storage/v1/object/sign/sr2t-field-photos/'))throw new Error('Invalid photo download link.');return url.href;}
  async function listSR2TFieldHistory(visitId){if(!window.TracksideFieldCore?.uuid.test(visitId))throw new Error('Invalid field visit.');return dataRequest('sr2t_field_history?select=changed_at,changed_by,before_record,after_record&visit_id=eq.'+encodeURIComponent(visitId)+'&order=changed_at.desc,id.desc&limit=20',{},true);}

  // Keep the existing administrative paginator's authentication unchanged.
  async function listDigestRows(path) {
    const result=[];
    for(let offset=0;offset<10000;offset+=500){
      const rows=await dataRequest(path+'&limit=500&offset='+offset);
      if(!Array.isArray(rows))throw new Error('Invalid digest source response.');
      result.push(...rows);
      if(rows.length<500)return result;
    }
    throw new Error('Digest source exceeds the safe retrieval limit; its baseline was retained.');
  }
  // The digest always uses published canonical rows, even for signed-in administrators.
  async function listDigestProjects() {
    return listDigestRows('projects?select=id,name,status,source_status,project_type,subtypes,residential_units,latitude,longitude,source_url,metadata,created_at,updated_at&is_published=eq.true&order=id.asc').then(rows => rows.map(row => ({...row, status: window.TracksideAreaCore.developmentStatus(row)})));
  }
  async function listDigestRoutes() {
    return listDigestRows('transit_routes?select=id,name,slug,mode,geometry,color,updated_at&is_published=eq.true&order=id.asc');
  }
  async function listDigestSchedules(routeIds) {
    if(!Array.isArray(routeIds)||routeIds.length>200||routeIds.some(id=>!/^\d+$/.test(String(id))))throw new Error('Invalid published route selection.');
    if(!routeIds.length)return [];
    return listDigestRows('route_construction_schedules?select=route_id,construction_start,construction_finish,phase,source_url,checked_at,updated_at&route_id=in.('+routeIds.join(',')+')&order=route_id.asc');
  }

  async function listSavedIds() {
    const session = await getSession();
    const userId = session?.user?.id;
    if (!userId) return [];
    const rows = await dataRequest(`saved_projects?select=project_id&user_id=eq.${encodeURIComponent(userId)}`, {}, true);
    return (rows || []).map(row => row.project_id);
  }

  async function setSaved(projectId, saved) {
    const session = await getSession();
    const userId = session?.user?.id;
    if (!userId) throw new Error('Sign in to synchronize saved projects.');
    if (saved) {
      await dataRequest('saved_projects?on_conflict=user_id,project_id', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'resolution=ignore-duplicates,return=minimal'
        },
        body: JSON.stringify({ user_id: userId, project_id: projectId })
      }, true);
    } else {
      await dataRequest(`saved_projects?user_id=eq.${encodeURIComponent(userId)}&project_id=eq.${encodeURIComponent(projectId)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' }
      }, true);
    }
  }

  const storedSession = readSession();
  if (storedSession?.access_token) {
    if (!storedSession[sessionStartedField] || !storedSession[sessionActivityField]) {
      writeSession(withSessionMetadata(storedSession, storedSession));
    } else {
      scheduleSessionExpiry(storedSession);
    }
  }

  window.tracksideSupabase = Object.freeze({
    enabled: Boolean(config.syncEnabled),
    getSession,
    signIn,
    signOut,
    consumeAuthRedirect,
    updatePassword,
    recordActivity,
    sessionPolicy: Object.freeze({
      idleTimeoutMinutes: sessionIdleTimeoutMs / 60000,
      maximumLifetimeHours: sessionMaxLifetimeMs / 3600000
    }),
    isAdmin,
    getAdminMembership,
    listAdminTeam,
    inviteAdmin,
    revokeAdmin,
    listProjects,
    listPublishedProjects,
    listTransitRoutes,
    listBundledRouteVisibility,
    listOwnerRouteChanges,
    listOwnerImpactProjects,
    listOwnerAutomationStatus,
    changeOwnerRoute,
    listRouteSchedules,
    countAdminReviewQueue,
    sharedReviewEnabled,sharedReview,publishedInfrastructure,publishedActivity,
    activityEnabled,activityRecords,importActivity,saveActivityDecision,
    listInfrastructureSourceFindings,
    saveInfrastructureSourceReview,
    publishInfrastructureSourceDates,
    listInfrastructureDates,
    getInfrastructureDates,
    listInfrastructureDateHistory,
    saveInfrastructureDates,
    removeInfrastructureDates,
    listRouteScheduleHistory,
    listCoordinationScheduleCheckpoints,
    saveRouteSchedule,
    listCoordinationReviews,
    getCoordinationAlignmentChanges,
    saveCoordinationReview,
    listLocalBusNetworks,
    getLocalBusNetwork,
    importLocalBusNetwork,
    updateLocalBusNetwork,
    syncLocalBusFindings,
    createTransitRoute,
    updateTransitRoute,
    deleteTransitRoute,
    upsertProject,
    deleteProject,
    listProjectHistory,
    listAllProjectHistory,
    reverseProjectChange,
    listChangeProposals,
    listAllChangeProposals,
    getMonitoringDashboard,
    getProjectDataHealth,
    requestProjectCheck,
    reviewChangeProposal,
    reviewChangeProposalFields,
    reviewChangeProposalsBulk,
    submitProjectInformationReport,
    submitPublicProjectSubmission,
    getProjectSubmissionStatus,
    listProjectSubmissions,
    saveProjectSubmissionDraft,
    publishProjectSubmission,
    listAutomationReviewProjects,
    reviewProjectSubmission,
    listProjectNews,
    listApprovedNews,
    listApprovedNewsHistory: () => listNewsHistory(),
    listProjectNewsHistory: projectId => listNewsHistory(projectId),
    getProjectNewsStatus,
    listNewsReviewQueue,
    reviewProjectNewsArticle,
    listSR2TFieldVisits,
    saveSR2TFieldVisit,
    uploadSR2TFieldPhoto,
    getSR2TFieldPhotoUrl,
    listSR2TFieldHistory,
    listSR2TSites,
    saveSR2TSite,
    setSR2TSiteRemoved,
    uploadSR2TPlan,
    getSR2TPlanUrl,
    getSR2TNotes,
    listSR2THistory,
    listDigestProjects,
    listDigestRoutes,
    listDigestSchedules,
    listSavedIds,
    setSaved
  });
})();
