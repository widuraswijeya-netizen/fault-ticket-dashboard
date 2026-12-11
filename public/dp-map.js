(() => {
  let map, markerLayer, locations = [], currentTickets = [], mapReady = false, alertDpFilter = null, alertModeTickets = null;
  const $ = id => document.getElementById(id);
  const norm = value => String(value || "").trim().toUpperCase();
  function dpKey(value) {
    // Ticket values look like "HAR-LMR-0555-014 / 6".
    // Remove the loop suffix after "/", then remove ALL spaces before matching
    // the DP Code column from the location CSV.
    const s = norm(value).split("/")[0].replace(/\s+/g, "");
    const m = s.match(/^([A-Z0-9]+)-([A-Z0-9]+)-(\d+)-(\d+)$/);
    return m ? `${m[1]}-${m[2]}-${m[3]}-${m[4]}` : s;
  }
  function parseCsv(url, type) {
    return fetch(url, {cache:"no-store"}).then(r => { if(!r.ok) throw new Error("Unable to load "+url); return r.text(); })
      .then(text => Papa.parse(text,{header:true,skipEmptyLines:true}).data.map(row => ({
        type, code:norm(row["DP Code"]), key:dpKey(row["DP Code"]),
        lat:Number(row.Latitude), lon:Number(row.Longitude),
      })).filter(x => x.code && x.code !== "DELETED" && Number.isFinite(x.lat) && Number.isFinite(x.lon) && x.lat >= 5.8 && x.lat <= 10.1 && x.lon >= 79.4 && x.lon <= 82.1));
  }
  function escapeHtml(value) { return String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;"); }
  function ensureMap() {
    if(mapReady) return true;
    if(!$("dpFaultMap")) return false;
    if (!window.L) {
      const message=$("dpMapUnmatchedList");
      if(message) message.textContent="Map library did not load. Please refresh the dashboard; if this continues, the network may be blocking the map CDN.";
      console.error("DP map cannot initialise: Leaflet (window.L) is unavailable.");
      return false;
    }
    map=L.map("dpFaultMap").setView([6.05,80.25],10);
    // Use the reliable OSM tile source and retain the dark map presentation with CSS.
    const baseTiles=L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(map);
    baseTiles.on("tileerror",()=>console.warn("DP map base tile failed to load."));
    markerLayer=L.layerGroup().addTo(map); mapReady=true;
    setTimeout(()=>map.invalidateSize(),150);
    return true;
  }
  function renderDpFaultMap(tickets) {
    currentTickets=Array.isArray(tickets)?tickets:[];
    const panel=$("dpFaultMapPanel");
    if(panel && !panel.hidden && locations.length) draw();
    else if(panel && !panel.hidden){
      const message=$("dpMapUnmatchedList");
      if(message) message.textContent="Loading DP location data…";
    }
  }
  function draw() {
    if(!ensureMap() || !mapReady) return;
    markerLayer.clearLayers();
    const layer=$("dpMapLayer")?.value || "both", area=$("dpMapArea")?.value || "all", search=norm($("dpMapSearch")?.value);
    const counts=new Map(), ticketsByDp=new Map(), unmatched=[];
    (alertModeTickets || currentTickets).forEach(row=>{
      const status=norm(row.Status);
      if(typeof isTicketPending==="function" && !isTicketPending(status)) return;
      const serviceType=norm(row.SA_SERVICE_TYPE);
      // Only Fiber/FTTH and Copper tickets belong on this map; LTE/4G is excluded.
      const type=/COPPER/.test(serviceType) ? "copper" : (/(FIBER|FTTH)/.test(serviceType) ? "fiber" : "");
      if(!type) return;
      const dpCode=row.SA_DP_LOOP;
      const key=dpKey(dpCode);
      if(!key || key.split("-").length!==4){unmatched.push(row);return;}
      const mapKey=type+"|"+key;
      counts.set(mapKey,(counts.get(mapKey)||0)+1);
      if(!ticketsByDp.has(mapKey)) ticketsByDp.set(mapKey,[]);
      ticketsByDp.get(mapKey).push(row);
    });
    // Show only locations with matching pending Fiber or Copper tickets.
    const shown=locations.filter(loc=>(layer==="both"||loc.type===layer) && (area==="all"||loc.code.startsWith(area+"-")) && (!search||loc.code.includes(search)) && (counts.get(loc.type+"|"+loc.key)||0)>0 && (!alertDpFilter || alertDpFilter.has(loc.key)));
    let faultTotal=0;
    shown.forEach(loc=>{
      const mapKey=loc.type+"|"+loc.key;
      const rows=ticketsByDp.get(mapKey)||[];
      const count=rows.length;
      faultTotal+=count;
      const typeLabel=loc.type==="fiber"?"FIBER":"COPPER";
      const circuits=[...new Set(rows.map(row=>String(row["Circuit Display Name"]||"").trim()).filter(Boolean))];
      const circuitHtml=circuits.length ? circuits.map(circuit=>`<div class="dp-tooltip-phone">${escapeHtml(circuit)}</div>`).join("") : '<div class="dp-tooltip-phone">No circuit display name recorded</div>';
      const tooltipHtml=`<div class="dp-hover-card ${loc.type}"><div class="dp-hover-type">${typeLabel}</div><strong>${escapeHtml(loc.code)}</strong><div class="dp-hover-count">${count} pending fault(s)</div><div class="dp-hover-phones"><b>Circuit Display Name(s)</b>${circuitHtml}</div></div>`;
      const marker=L.marker([loc.lat,loc.lon],{icon:L.divIcon({className:"",html:`<div class="dp-marker ${loc.type}${count > 1 ? " dp-marker-multiple" : ""}"></div>`,iconSize:[21,21],iconAnchor:[10,10]})});
      marker.bindTooltip(tooltipHtml,{direction:"top",offset:[0,-10],opacity:1,sticky:false});
      marker.addTo(markerLayer);
    });
    $("dpMapTotalDps").textContent=shown.length.toLocaleString();
    $("dpMapFaults").textContent=faultTotal.toLocaleString();
    $("dpMapUnmatched").textContent=unmatched.length.toLocaleString();
    $("dpMapUnmatchedList").textContent=unmatched.length ? "Some Fiber/Copper tickets have an unrecognised DP-loop format and are not plotted.": "LTE/4G tickets are excluded from this map.";
    if(shown.length && !map._hasInitialBounds){map.fitBounds(L.latLngBounds(shown.map(x=>[x.lat,x.lon])),{padding:[20,20]});map._hasInitialBounds=true;}
    setTimeout(()=>map.invalidateSize(),100);
  }
  function openMap(){
    const panel=$("dpFaultMapPanel"); panel.hidden=false;
    if (!ensureMap()) return; draw(); setTimeout(()=>map&&map.invalidateSize(),180);
  }
  function closeMap(){
    $("dpFaultMapPanel").hidden=false;
  }
  function openExpandedMap(){
    const modal=$("dpAlertsModal");
    if(!modal || modal.style.display==="none") return;
    const expanded=modal.classList.toggle("dp-map-expanded");
    const button=$("dpMapExpand");
    if(button) button.textContent=expanded ? "Return to alerts ↙" : "Expand Map ↗";
    setTimeout(()=>{if(mapReady) map.invalidateSize();},250);
  }
  async function initDpMapControls(){
    try {
      if (!window.Papa) throw new Error("CSV parser is unavailable");
      locations=(await Promise.all([parseCsv("/fiber_dp_locations.csv","fiber"),parseCsv("/copper_dp_locations.csv","copper")])).flat();
      console.info("DP map locations loaded:", locations.length);
      const message=$("dpMapUnmatchedList");
      if(message) message.textContent=locations.length ? "DP locations loaded. Matching current pending tickets…" : "DP location files loaded, but no valid coordinates were found.";
      // Dashboard rendering can happen before this module finishes loading.
      // Recover the latest ticket array after the location files are ready.
      if(Array.isArray(window.__glDashboardTableRows)){
        renderDpFaultMap(window.__glDashboardTableRows);
      }
      if(currentTickets.length) draw();
      else {
        const message=$("dpMapUnmatchedList");
        if(message) message.textContent="DP locations are ready. Waiting for the current ticket list…";
      }
    } catch(e) {
      console.error("DP map location load failed:",e);
      const message=$("dpMapUnmatchedList");
      if(message) message.textContent="Unable to load DP location data. Check the deployed Fiber/Copper CSV files and refresh.";
    }
    $("dpFaultMapToggle")?.addEventListener("click",openExpandedMap);
    $("dpMapExpand")?.addEventListener("click",openExpandedMap);
    if(location.hash==="#dp-map"){document.body.classList.add("dp-map-expanded");$("dpFaultMapPanel").hidden=false;setTimeout(()=>{if(ensureMap())draw();},250);}
    ["dpMapLayer","dpMapArea","dpMapSearch"].forEach(id=>$(id)?.addEventListener(id==="dpMapSearch"?"input":"change",draw));
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",initDpMapControls,{once:true});
  else initDpMapControls();
  window.renderDpFaultMap=renderDpFaultMap;
  window.setDpFaultMapAlertDps=(keys,tickets)=>{alertDpFilter=Array.isArray(keys)?new Set(keys.map(dpKey)):null;alertModeTickets=Array.isArray(tickets)?tickets:null;if(mapReady)draw();};
  window.refreshDpFaultMapSize=()=>{if(mapReady)setTimeout(()=>map.invalidateSize(),120);};
})();