const FLIGHTS_LIMIT = 10;
const AIRCRAFT_LIMIT = 10;
const AIRLINES_LIMIT = 10;

// known airports dont need city name displayed
const knownAirports = new Set([
  "SJC",
  "SFO",
  "LAX",
  "DEN",
  "OAK",
  "DAL",
  "PDX",
  "SEA",
  "PAO",
  "SAN",
  "BOI",
  "PHX",
  "AUS",
  "DFW",
]);
// known aircraft aren't that exciting
const knownAircraft = new Set(["B737", "B738", "B739", "B38M", "B39M"]);

class RecentFlightsCard extends HTMLElement {
  constructor() {
    super();
    this._hass = null;
    this._initialized = false;
    this._entity = "sensor.flightradar24_current_in_area";
    this._header = "Recent Flights";
    this._lastEntityChanged = null;
    this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
    <style>
      :host { display:block; }

      .container {
        width:100%;
        display:flex;
        flex-direction:column;
        gap:16px;
        font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        color:#e5e7eb;
        padding:16px;
        box-sizing:border-box;
      }

      .header {
        font-size:14px;
        opacity:0.65;
        letter-spacing:0.13em;
        text-transform:uppercase;
        margin-bottom:4px;
      }

      .list {
        display:flex;
        flex-direction:column;
        gap:12px;
      }

      .flight-item {
        display:flex;
        flex-direction:column;
        gap:4px;
      }

      .root-row {
        display:flex;
        gap:12px;
        align-items:center;
        justify-content:space-between;
      }

      .time {
        font-variant-numeric: tabular-nums;
        width:56px;
        flex: 0 0 56px;
        font-size:15px;
      }

      .content {
        flex: 1 1 auto;
        min-width: 0;
      }

      .flight-line {
        font-size:15px;
        font-weight:600;
      }

      .meta {
        font-size:13px;
        opacity:0.75;
      }

      .empty {
        font-size:14px;
        opacity:0.8;
      }

      /* --- ANALYSIS SECTION (updated) --- */

      .analysis {
        margin-top: 12px;
        padding-top: 14px;
        border-top: 1px solid rgba(255,255,255,0.06);
        display:flex;
        flex-direction:column;
        gap:14px;
      }

      .analysis-title {
        font-size:14px;
        opacity:0.65;
        letter-spacing:0.11em;
        text-transform:uppercase;
        margin-bottom:6px;
      }

      .analysis-list {
        display:flex;
        flex-direction:column;
        gap:10px;
      }

      /* small separator between stacked analysis sections (e.g. Top aircraft → Top airlines) */
      .analysis-section + .analysis-section {
        border-top: 1px solid rgba(255,255,255,0.06);
        margin-top: 12px;
        padding-top: 12px;
      }

      /* Make rows allow multi-line names and keep the count aligned */
      .analysis-row {
        display:flex;
        align-items:flex-start;
        justify-content:space-between;
        gap:12px;
      }

      /* Allow wrapping for names (previously forced to single line) */
      .analysis-name {
        font-size:15px;
        font-weight:600;
        overflow-wrap:anywhere;
        white-space:normal;
        word-break:break-word;
        flex: 1 1 auto;
        min-width:0;
      }

      .analysis-count {
        font-size:14px;
        opacity:0.9;
        flex: 0 0 56px;
        text-align:right;
        margin-left:12px;
        font-weight:600;
      }

      .error {
        color:#f87171;
        font-size:14px;
      }

      /* --- SPECIAL LIVERIES STYLING (more prominent) --- */
      .special-section {
        background: linear-gradient(90deg, rgba(99,102,241,0.12), rgba(37,99,235,0.04));
        border-left: 6px solid rgba(99,102,241,0.95);
        padding:14px;
        border-radius:10px;
        margin-top:8px;
        box-shadow: 0 6px 18px rgba(15,23,42,0.35);
      }

      .special-section .analysis-title {
        color: #eef2ff;
        background: rgba(99,102,241,0.12);
        padding:6px 8px;
        border-radius:6px;
        display:inline-block;
        font-weight:700;
        opacity:1;
      }

      /* Livery emphasized with subtle badge, airline in parentheses subdued and wraps */
      .special-livery {
        font-weight:800;
        font-size:15px;
        color: #ffb152;
        padding:4px 8px;
        border-radius:8px;
        display:inline-block;
        vertical-align:middle;
      }

      .special-airline {
        font-size:13px;
        opacity:0.75;
        margin-left:8px;
        font-weight:600;
        display:inline-block;
        vertical-align:middle;
      }

      .special-row .analysis-count {
        font-weight:800;
        color: #34d399;
      }

      /* keep mobile-friendly spacing */
      @media (max-width:420px) {
        .analysis-count { flex: 0 0 44px; font-size:13px; }
        .time { width:48px; flex: 0 0 48px; font-size:13px; }
      }
    </style>
    <div id="root" class="container"><div id="loading">Loading…</div></div>
    `;
  }

  setConfig(config) {
    this._config = config || {};
    if (this._config.entity) this._entity = this._config.entity;
    if (this._config.header) this._header = this._config.header;
    // reset so next hass update triggers a fresh fetch for a new entity
    this._lastEntityChanged = null;
  }

  set hass(hass) {
    this._hass = hass;
    // detect entity state change and refetch if it changed
    if (this._entity && hass && hass.states) {
      const ent = hass.states[this._entity];
      const last = ent
        ? ent.last_changed ||
          ent.last_updated ||
          (ent.attributes && ent.attributes.last_updated)
        : null;
      if (last && last !== this._lastEntityChanged) {
        this._lastEntityChanged = last;
        // ensure initial config applied
        if (!this._initialized) {
          this._initialized = true;
        }
        this._doFetchAndRender();
      }
    }

    // initial fetch when hass first becomes available and not yet initialized
    if (!this._initialized && this._hass) {
      this._initialized = true;
      this._doFetchAndRender();
    }
  }

  connectedCallback() {
    if (this._hass && !this._initialized) {
      this._initialized = true;
    }
    if (this._hass) this._doFetchAndRender();
  }

  disconnectedCallback() {}

  getCardSize() {
    return 3;
  }

  async _doFetchAndRender() {
    const root = this.shadowRoot.getElementById("root");
    root.innerHTML = `<div>Loading…</div>`;

    try {
      const startDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const iso = startDate.toISOString();

      let data;
      if (this._hass && typeof this._hass.callApi === "function") {
        const path = `history/period?start=${encodeURIComponent(
          iso
        )}&filter_entity_id=${encodeURIComponent(this._entity)}`;
        data = await this._hass.callApi("GET", path);
      } else {
        const token =
          this._hass && this._hass.auth && this._hass.auth.token
            ? this._hass.auth.token
            : null;
        const url = `/api/history/period?start=${encodeURIComponent(
          iso
        )}&filter_entity_id=${encodeURIComponent(this._entity)}`;
        const res = await fetch(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
      }

      const changes = Array.isArray(data) && data.length > 0 ? data[0] : [];

      // - collectedDisplay: deduped by flight fid and limited to FLIGHTS_LIMIT for the UI
      // - uniqueAircraftsMap: built from ALL observed flights in the 24h window (no limit)
      // - specialLiveriesMap: unique special liveries observed (counts deduped by unique aircraft)
      const collectedDisplay = [];
      const seenIdsDisplay = new Set();

      const uniqueAircraftsMap = {}; // uniqueKey -> { aircraft: '', airline: '' }
      const specialLiveriesMap = {}; // key -> { airline_base: '', livery: '', imageUrl: '', count: 0 }

      function makeAircraftUniqueKey(f) {
        if (!f) return null;
        const reg =
          f.registration ||
          f.aircraft_registration ||
          f.tail_number ||
          f.tail ||
          null;
        const hex = f.hex || f.hex_addr || f.hex_code || null;
        const id = f.id || null;
        const fallback = `${f.airline_short || f.airline || ""}|${
          f.aircraft_model || f.aircraft_code || ""
        }|${f.flight_number || f.callsign || ""}`;
        const key = reg || hex || id || fallback;
        return key ? String(key) : fallback;
      }

      // Parse airline strings like "Alaska Airlines (Seattle Mariners Livery)"
      // Returns { base: 'Alaska Airlines', livery: 'Seattle Mariners Livery' } or null
      function parseSpecialLivery(airlineStr) {
        if (!airlineStr || typeof airlineStr !== "string") return null;
        const m = airlineStr.match(/^(.+?)\s*\(\s*([^)]+?\bLivery)\s*\)\s*$/i);
        if (!m) return null;
        return {
          base: m[1].trim(),
          livery: m[2].replace(/\bLivery\b/i, "").trim(),
        };
      }

      for (let i = changes.length - 1; i >= 0; i--) {
        const s = changes[i];
        if (!s || !s.attributes) continue;
        let flights = s.attributes.flights;
        if (!flights) continue;
        if (!Array.isArray(flights)) {
          if (typeof flights === "object") {
            const keys = Object.keys(flights);
            if (keys.length === 0) continue;
            flights = keys.map((k) => flights[k]);
          } else {
            continue;
          }
        }

        for (const f of flights) {
          if (!f) continue;
          if (!f.airport_origin_code_iata || !f.airport_destination_code_iata)
            continue;

          // Use aircraft_model first for readability
          const aircraftLabel = f.aircraft_model || f.aircraft_code || "";

          // Build uniqueAircraftsMap from ALL observed flights
          const aKey = makeAircraftUniqueKey(f);
          const rawAirline = f.airline || f.airline_short || "";
          if (aKey) {
            if (!uniqueAircraftsMap[aKey]) {
              uniqueAircraftsMap[aKey] = {
                aircraft: aircraftLabel,
                airline: rawAirline,
              };

              // detect special livery on the airline string for this unique aircraft
              const parsed = parseSpecialLivery(rawAirline);
              if (parsed) {
                const skey = `${parsed.base}||${parsed.livery}`;
                if (!specialLiveriesMap[skey]) {
                  specialLiveriesMap[skey] = {
                    airline_base: parsed.base,
                    livery: parsed.livery,
                    imageUrl: f.aircraft_photo_small || null,
                    count: 0,
                  };
                }
                specialLiveriesMap[skey].count++;
              }
            }
          }

          // Build display-limited list (deduped by flight fid)
          const fid =
            f.id ||
            `${f.flight_number || ""}_${f.airport_origin_code_iata || ""}_${
              f.airport_destination_code_iata || ""
            }`;
          if (
            !seenIdsDisplay.has(fid) &&
            collectedDisplay.length < FLIGHTS_LIMIT
          ) {
            seenIdsDisplay.add(fid);
            let ts = s.last_updated || s.last_changed || null;
            collectedDisplay.push({ id: fid, flight: f, seen_at: ts });
          }
        }
      }

      // Prepare UI list from collectedDisplay
      const flightsToShow = collectedDisplay.slice(0, FLIGHTS_LIMIT);
      const header = this._escapeHtml(this._header || "Recent Flights");
      let html = `<div class="grid"><div class="col"><div class="header">${header}</div>`;

      if (!flightsToShow.length) {
        html += `<div class="empty">No recent flights in the past 24 hours.</div>`;
      } else {
        html += `<div class="list">`;
        for (const item of flightsToShow) {
          const f = item.flight;
          // strict HH:MM (24-hour)
          let timeStr = "";
          if (item.seen_at) {
            try {
              const d = new Date(item.seen_at);
              timeStr = d.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              });
            } catch (e) {
              timeStr = "";
            }
          }

          const origin =
            f.airport_origin_code_iata ||
            f.airport_origin_city ||
            f.airport_origin_name ||
            "";
          const dest =
            f.airport_destination_code_iata ||
            f.airport_destination_city ||
            f.airport_destination_name ||
            "";
          const flightNumber = f.flight_number || f.callsign || "";
          const airline = (f.airline_short || f.airline || "")
            .replace(/air\s?line(s)?/gi, "")
            .replace(/\s{2,}/g, " ");
          const aircraft = f.aircraft_model || f.aircraft_code || "";

          const prettyOrigin = knownAirports.has(f.airport_origin_code_iata)
            ? origin
            : `${f.airport_origin_code_iata} (${
                f.airport_origin_city || f.airport_origin_name || ""
              })`;
          const prettyDest = knownAirports.has(f.airport_destination_code_iata)
            ? dest
            : `${f.airport_destination_code_iata} (${
                f.airport_destination_city || f.airport_destination_name || ""
              })`;

          const mainLine = `${this._escapeHtml(
            prettyOrigin
          )} → ${this._escapeHtml(prettyDest)}`.trim();
          const metaParts = [];
          if (airline) metaParts.push(this._escapeHtml(airline));
          if (aircraft) metaParts.push(this._escapeHtml(aircraft));
          if (flightNumber) metaParts.push(this._escapeHtml(flightNumber));
          const meta = metaParts.join(" · ");

          html += `
            <div class="flight-item">
              <div class="root-row">
                <div class="time">${this._escapeHtml(timeStr)}</div>
                <div class="content">
                  <div class="flight-line mainline-trunc">${this._escapeHtml(
                    mainLine
                  )}</div>
                  ${meta ? `<div class="meta">${meta}</div>` : ""}
                </div>
              </div>
            </div>
          `;
        }
        html += `</div>`;
      }

      // -----------------------
      // SPECIAL LIVERIES (ALL OBSERVED FLIGHTS, deduped by unique aircraft)
      // -----------------------
      const specialKeys = Object.keys(specialLiveriesMap || {});
      if (specialKeys.length) {
        html += `<div class="analysis special-section"><div class="analysis-title">Special liveries (Last 24h)</div>`;
        html += `<div class="analysis-list">`;
        // show sorted by count desc
        specialKeys
          .map((k) => ({ key: k, ...specialLiveriesMap[k] }))
          .sort((a, b) => b.count - a.count || a.livery.localeCompare(b.livery))
          .forEach((row) => {
            // show "Livery (Airline)" and remove "airline"/"air line" words from airline name
            const cleanedAirline = (row.airline_base || "")
              .replace(/air\s?line(s)?/gi, "")
              .replace(/\s{2,}/g, " ")
              .trim();
            const airlineDisplay =
              cleanedAirline || row.airline_base || "(unknown)";
            const title = `${row.livery} (${airlineDisplay})`;
            html += `<div class="analysis-row special-row"><div class="analysis-name" title="${this._escapeHtml(
              title
            )}"><span class="special-livery">${this._escapeHtml(
              row.livery
            )}</span><span class="special-airline">(${this._escapeHtml(
              airlineDisplay
            )})</span>`;

            if (row.imageUrl) {
              html += `<img src="${this._escapeHtml(
                row.imageUrl
              )}" alt="${this._escapeHtml(title)}" class="special-photo">`;
            }

            html += `</div><div class="analysis-count">${row.count}</div></div>`;
          });
        html += `</div></div>`;
      }

      // -----------------------
      // ANALYSIS (ALL OBSERVED FLIGHTS, limited to AIRCRAFT_LIMIT / AIRLINES_LIMIT)
      // -----------------------

      const aircraftCounts = {};
      for (const k of Object.keys(uniqueAircraftsMap)) {
        const ac = (uniqueAircraftsMap[k].aircraft || "").trim() || "(unknown)";
        aircraftCounts[ac] = (aircraftCounts[ac] || 0) + 1;
      }

      const airlineCounts = {};
      for (const k of Object.keys(uniqueAircraftsMap)) {
        const alRaw = uniqueAircraftsMap[k].airline || "";
        const al = alRaw.trim() || "(unknown)";
        if (String(al).toLowerCase() === "private owner") continue;
        airlineCounts[al] = (airlineCounts[al] || 0) + 1;
      }

      function topN(obj, n) {
        return Object.keys(obj)
          .map((k) => ({ key: k, count: obj[k] }))
          .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
          .slice(0, n);
      }

      const topAircraft = topN(aircraftCounts, AIRCRAFT_LIMIT);
      const topAirlines = topN(airlineCounts, AIRLINES_LIMIT);

      // render analysis HTML (styled to match flight items)
      html += `<div class="analysis">`;

      // Aircraft analysis
      html += `<div class="analysis-section"><div class="analysis-title">Top aircraft (Last 24h)</div>`;
      if (!topAircraft.length) {
        html += `<div class="empty">No aircraft data available.</div>`;
      } else {
        html += `<div class="analysis-list">`;
        for (const row of topAircraft) {
          html += `<div class="analysis-row"><div class="analysis-name" title="${this._escapeHtml(
            row.key
          )}">${this._escapeHtml(row.key)}</div><div class="analysis-count">${
            row.count
          }</div></div>`;
        }
        html += `</div>`;
      }
      html += `</div>`;

      // Airline analysis
      html += `<div class="analysis-section"><div class="analysis-title">Top airlines (Last 24h)</div>`;
      if (!topAirlines.length) {
        html += `<div class="empty">No airline data available.</div>`;
      } else {
        html += `<div class="analysis-list">`;
        for (const row of topAirlines) {
          html += `<div class="analysis-row"><div class="analysis-name" title="${this._escapeHtml(
            row.key
          )}">${this._escapeHtml(row.key)}</div><div class="analysis-count">${
            row.count
          }</div></div>`;
        }
        html += `</div>`;
      }
      html += `</div>`; // end analysis

      html += `</div></div>`;
      root.innerHTML = html;
    } catch (err) {
      root.innerHTML = `<div class="error">Error loading recent flights: ${this._escapeHtml(
        String(err)
      )}</div>`;
      console.error("RecentFlightsCard fetch error", err);
    }
  }

  _escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }
}

customElements.define("recent-flights-card", RecentFlightsCard);
