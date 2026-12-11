(() => {
  let map, markerLayer, locations = [], currentTickets = [], mapReady = false;
  const $ = id => document.getElementById(id);
  const norm = value => String(value || "").trim().toUpperCase();
  function dpKey(value) {
    const s = norm(value).replace(/\\s+/g, "");
    const m = s.match(/^([A-Z0-9]+)-([A-Z0-9]+)-(\\d+)-([A-Z]?)(\\d+)$/);
    return m ? `${m[1]}-${m[2]}-${m[3]}-${m[5]}` : s;
  }
  function parseCsv(url, type) {
    return fetch(url, {cache:"no-store"}).then(r => { if(!r.ok) throw new Error("Unable to load "+url); return r.text(); })
      .then(text => Papa.parse(text,{header:true,skipEmptyLines:true}).data.map(row => ({
        type, code:norm(row["DP Code"]), key:dpKey(row["DP Code"]),
        lat:Number(row.Latitude), lon:Number(row.Longitude),
        free:Number(row["Free Loops"]||0), used:Number(row["Used Loops"]||0)
      })).filter(x => x.code && x.code !== "DELETED" && Number.isFinite(x.lat) && Number.isFinite(x.lon) && Math.abs(x.lat)<=90 && Math.abs(x.lon)<=180));
  }
  function ensureMap() {
    if(mapReady || !window.L || !$("dpFaultMap")) return;
    map=L.map("dpFaultMap").setView([6.05,80.25],10);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(map);
    markerLayer=L.layerGroup().addTo(map); mapReady=true;
    setTimeout(()=>map.invalidateSize(),150);
  }
  function renderDpFaultMap(tickets) {
    currentTickets=Array.isArray(tickets)?tickets:[];
    const panel=$("dpFaultMapPanel");
    if(panel && !panel.hidden && locations.length) draw();
  }
  function draw() {
    ensureMap(); if(!mapReady) return;
    markerLayer.clearLayers();
    const layer=$("dpMapLayer")?.value || "both", area=$("dpMapArea")?.value || "all", search=norm($("dpMapSearch")?.value);
    const counts=new Map(), matched=new Set(), unmatched=[];
    currentTickets.forEach(row=>{
      const status=norm(row.Status);
      if(typeof isTicketPending==="function" && !isTicketPending(status)) return;
      // SA_DP_LOOP contains "DP code / loop number"; locations CSVs contain only the DP code.
      // Match using the part before the slash, regardless of spaces around the separator.
      const raw=norm(row.SA_DP_LOOP);
      const dpCode=raw.split("/")[0].trim();
      const key=dpKey(dpCode);
      if(!key || key.split("-").length !== 4){unmatched.push(row);return;}
      counts.set(key,(counts.get(key)||0)+1);
    });
    // Only display DPs that have at least one pending ticket.
    const shown=locations.filter(loc=>
      (layer==="both"||loc.type===layer) &&
      (area==="all"||loc.code.startsWith(area+"-")) &&
      (!search||loc.code.includes(search)) &&
      (counts.get(loc.key)||0)>0
    );
    let faultTotal=0;
    shown.forEach(loc=>{
      const count=counts.get(loc.key)||0;
      matched.add(loc.key);
      faultTotal+=count;
      const color=count>=3?"red":count>0?"yellow":"green";
      const marker=L.marker([loc.lat,loc.lon],{icon:L.divIcon({className:"",html:`<div class="dp-marker ${color}"></div>`,iconSize:[19,19],iconAnchor:[9,9]})});
      marker.bindPopup(`<div class="dp-popup"><h3>${loc.code} · ${loc.type.toUpperCase()}</h3><p><b>${count}</b> pending fault(s)</p><p>Used loops: ${loc.used} · Free loops: ${loc.free}</p></div>`);
      marker.addTo(markerLayer);
    });
    $("dpMapTotalDps").textContent=shown.length.toLocaleString();
    $("dpMapFaults").textContent=faultTotal.toLocaleString();
    $("dpMapUnmatched").textContent=unmatched.length.toLocaleString();
    $("dpMapUnmatchedList").textContent=unmatched.length ? "Some pending tickets have an unrecognised DP-loop format and are not plotted.": "All pending tickets have a recognised DP-loop format.";
    if(shown.length && !map._hasInitialBounds){map.fitBounds(L.latLngBounds(shown.map(x=>[x.lat,x.lon])),{padding:[20,20]});map._hasInitialBounds=true;}
    setTimeout(()=>map.invalidateSize(),100);
  }
  function openMap(){
    const panel=$("dpFaultMapPanel"), grid=document.querySelector(".dashboard-grid"), table=document.querySelector(".table-panel"), trend=$("workload-trend-card");
    panel.hidden=false; if(grid)grid.hidden=true;if(table)table.hidden=true;if(trend)trend.hidden=true;
    ensureMap(); draw(); $("dpFaultMapToggle").textContent="Close DP Map";
    setTimeout(()=>map&&map.invalidateSize(),180);
  }
  function closeMap(){
    $("dpFaultMapPanel").hidden=true;
    const grid=document.querySelector(".dashboard-grid"),table=document.querySelector(".table-panel");
    if(grid)grid.hidden=false;if(table)table.hidden=false;
    $("dpFaultMapToggle").textContent="DP Fault Map";
  }
  document.addEventListener("DOMContentLoaded",async()=>{
    try { locations=(await Promise.all([parseCsv("/fiber_dp_locations.csv","fiber"),parseCsv("/copper_dp_locations.csv","copper")])).flat(); }
    catch(e){console.error("DP map location load failed:",e);$("dpMapUnmatchedList").textContent="Unable to load DP location CSV files. Check that both files are deployed in the public folder.";}
    $("dpFaultMapToggle")?.addEventListener("click",()=> $("dpFaultMapPanel").hidden ? openMap():closeMap());
    $("dpMapBack")?.addEventListener("click",closeMap);
    ["dpMapLayer","dpMapArea","dpMapSearch"].forEach(id=>$(id)?.addEventListener(id==="dpMapSearch"?"input":"change",draw));
  });
  window.renderDpFaultMap=renderDpFaultMap;
})();