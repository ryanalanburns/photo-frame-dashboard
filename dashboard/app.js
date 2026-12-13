// Frame dashboard. ES5 only (frame WebView is Chrome 44).
(function () {
  var C = window.CONFIG;
  var DAY = 86400000;
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function $(id) { return document.getElementById(id); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // ---- query options for testing: ?at=2026-12-03T20:30&scene=rain,wind ----
  var Q = {};
  (function () {
    var s = location.search.replace(/^\?/, '').split('&');
    for (var i = 0; i < s.length; i++) { var kv = s[i].split('='); if (kv[0]) { Q[kv[0]] = decodeURIComponent(kv[1] || ''); } }
  })();
  function parseLocal(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)).getTime() : Date.now();
  }
  var offset = Q.at ? parseLocal(Q.at) - Date.now() : 0;
  function now() { return new Date(Date.now() + offset); }
  function dayKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  function fmtTime(t, short) {
    var d = new Date(t), h = d.getHours(), m = d.getMinutes();
    var ap = h < 12 ? 'AM' : 'PM'; h = h % 12 || 12;
    if (short && m === 0) { return h + ' ' + ap; }
    return h + ':' + pad2(m) + ' ' + ap;
  }

  // ---- storage ----
  function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { } }
  function load(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }

  // ---- network ----
  // On the frame, the kiosk app downloads for the page (window.NativeHttp): it
  // trusts Let's Encrypt, which Android 6 does not, and has no CORS limits.
  // On the PC test server, sites without CORS go through its /proxy.
  var NEEDS_PROXY = /^https:\/\/(www\.republicservices\.com|calendar\.google\.com)\//;
  var nativeCbs = {}, nativeId = 1;
  window.__httpDone = function (id, err, body) {
    var cb = nativeCbs[id]; delete nativeCbs[id];
    if (cb) { if (err) { cb(new Error(err)); } else { cb(null, body); } }
  };
  function get(url, cb) {
    if (window.NativeHttp) {
      var id = nativeId++; nativeCbs[id] = cb;
      window.NativeHttp.get(url, id);
      return;
    }
    var direct = location.protocol === 'file:' || !NEEDS_PROXY.test(url);
    var x = new XMLHttpRequest();
    x.open('GET', direct ? url : C.proxyPath + encodeURIComponent(url), true);
    x.timeout = 30000;
    x.onreadystatechange = function () {
      if (x.readyState !== 4) { return; }
      if (x.status >= 200 && x.status < 300) { cb(null, x.responseText); } else { cb(new Error('HTTP ' + x.status + ' ' + url)); }
    };
    x.ontimeout = function () { cb(new Error('timeout ' + url)); };
    x.send();
  }
  function getJSON(url, cb) {
    get(url, function (err, txt) {
      if (err) { return cb(err); }
      var j; try { j = JSON.parse(txt); } catch (e) { return cb(e); }
      cb(null, j);
    });
  }

  // ---- fit the 1280x800 stage to the window ----
  function fit() {
    var s = Math.min(window.innerWidth / 1280, window.innerHeight / 800);
    var st = $('stage');
    var tf = s === 1 ? '' : 'scale(' + s + ')';
    st.style.webkitTransform = tf; st.style.transform = tf;
    st.style.left = Math.max(0, (window.innerWidth - 1280 * s) / 2) + 'px';
  }

  // ---- clock + greeting ----
  var lastDay = '';
  function tickClock() {
    var d = now(), h = d.getHours();
    $('clock-hm').textContent = (h % 12 || 12) + ':' + pad2(d.getMinutes());
    $('clock-ampm').textContent = h < 12 ? 'AM' : 'PM';
    $('hello').textContent = h < 12 ? 'Good morning' : (h < 17 ? 'Good afternoon' : 'Good evening');
    $('date').textContent = DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate();
    var k = dayKey(d);
    if (k !== lastDay) {
      lastDay = k;
      renderTrash(); renderCalendar(); renderWeather(); renderQuote();
    }
    // reload once a night to pick up page updates
    if (h === 3 && d.getMinutes() === 0 && d.getSeconds() < 2 && !Q.at) { location.reload(); }
  }

  // ---- weather (National Weather Service, api.weather.gov) ----
  // Kind of weather from an NWS icon URL like .../icons/land/day/rain_showers,40?size=small
  function nwsKind(iconUrl, text) {
    var m = /\/icons\/land\/(?:day|night)\/([a-z_]+)/.exec(iconUrl || '');
    var code = m ? m[1] : '';
    if (code.indexOf('wind_') === 0) { code = code.substr(5); }
    if (/tsra|tornado|hurricane|tropical/.test(code)) { return 'storm'; }
    if (/snow|sleet|blizzard/.test(code)) { return 'snow'; }
    if (/rain|fzra/.test(code)) { return 'rain'; }
    if (/fog|haze|smoke|dust/.test(code)) { return 'fog'; }
    if (code === 'sct') { return 'partly'; }
    if (code === 'bkn' || code === 'ovc') { return 'cloud'; }
    if (code === 'skc' || code === 'few' || code === 'hot' || code === 'cold') { return 'sun'; }
    text = (text || '').toLowerCase();
    if (/thunder/.test(text)) { return 'storm'; }
    if (/snow|sleet|flurr|blizzard/.test(text)) { return 'snow'; }
    if (/rain|drizzle|shower/.test(text)) { return 'rain'; }
    if (/fog|haze|smoke/.test(text)) { return 'fog'; }
    if (/partly|mostly sunny|mostly clear/.test(text)) { return 'partly'; }
    if (/cloud|overcast/.test(text)) { return 'cloud'; }
    return 'sun';
  }
  function isWindyIcon(iconUrl, text) {
    return /\/wind_/.test(iconUrl || '') || /breezy|windy|blustery/i.test(text || '');
  }
  function icon(kind, size, night) {
    var s = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 64 64">';
    var sun = '<circle cx="24" cy="24" r="11" fill="#f4b63e"/>';
    var rays = '';
    if (night && (kind === 'sun' || kind === 'partly')) {
      var moon = '<path d="M30,10 A15,15 0 1 0 44,30 A11,11 0 1 1 30,10 Z" fill="#e8d9a8"/>';
      if (kind === 'sun') { return s + '<g transform="translate(-4,4)">' + moon + '</g></svg>'; }
      return s + '<g transform="translate(-10,-2)">' + moon + '</g>' +
        '<g fill="#c9d0d8"><circle cx="26" cy="38" r="10"/><circle cx="38" cy="32" r="13"/><circle cx="49" cy="39" r="9"/><rect x="16" y="38" width="42" height="11" rx="5.5"/></g></svg>';
    }
    for (var i = 0; i < 8; i++) {
      var a = i * Math.PI / 4;
      rays += '<line x1="' + (24 + Math.cos(a) * 15) + '" y1="' + (24 + Math.sin(a) * 15) + '" x2="' + (24 + Math.cos(a) * 20) + '" y2="' + (24 + Math.sin(a) * 20) + '" stroke="#f2b33d" stroke-width="3" stroke-linecap="round"/>';
    }
    var cloud = function (fill) {
      return '<g fill="' + fill + '"><circle cx="26" cy="38" r="10"/><circle cx="38" cy="32" r="13"/><circle cx="49" cy="39" r="9"/><rect x="16" y="38" width="42" height="11" rx="5.5"/></g>';
    };
    if (kind === 'sun') { s += '<g transform="translate(8,8)">' + rays + sun + '</g>'; }
    else if (kind === 'partly') { s += rays + sun + cloud('#d9dee4'); }
    else if (kind === 'cloud') { s += cloud('#c3cad2'); }
    else if (kind === 'fog') { s += cloud('#c3cad2') + '<g stroke="#a7afb8" stroke-width="3" stroke-linecap="round"><line x1="14" y1="55" x2="50" y2="55"/><line x1="20" y1="61" x2="56" y2="61"/></g>'; }
    else if (kind === 'rain') { s += cloud('#aeb7c1') + '<g stroke="#3f7fc4" stroke-width="3" stroke-linecap="round"><line x1="26" y1="53" x2="23" y2="60"/><line x1="36" y1="53" x2="33" y2="60"/><line x1="46" y1="53" x2="43" y2="60"/></g>'; }
    else if (kind === 'snow') { s += cloud('#b9c1ca') + '<g fill="#7fa6cf"><circle cx="25" cy="57" r="3"/><circle cx="36" cy="60" r="3"/><circle cx="47" cy="57" r="3"/></g>'; }
    else if (kind === 'storm') { s += cloud('#9aa3ad') + '<polygon points="36,50 29,60 35,60 31,66 42,55 36,55 39,50" fill="#f2b33d"/>'; }
    return s + '</svg>';
  }

  function cToF(c) { return c * 9 / 5 + 32; }
  function kmhToMph(k) { return k / 1.609344; }
  function mphOf(s) { // "5 mph" or "5 to 10 mph" -> highest number
    var m = String(s || '').match(/\d+/g), best = 0;
    if (m) { for (var i = 0; i < m.length; i++) { best = Math.max(best, +m[i]); } }
    return best;
  }
  // "2026-12-01T12:00:00+00:00/PT3H" -> [start, end]
  function validRange(v) {
    var parts = v.split('/'), start = Date.parse(parts[0]);
    var m = /P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(parts[1] || '');
    var dur = m ? ((+m[1] || 0) * 24 + (+m[2] || 0)) * 3600000 + (+m[3] || 0) * 60000 : 3600000;
    return [start, start + dur];
  }
  // max (or sum) of grid values overlapping [from, to)
  function gridAgg(field, from, to, sum) {
    if (!field || !field.values) { return null; }
    var out = null;
    for (var i = 0; i < field.values.length; i++) {
      var v = field.values[i];
      if (v.value == null) { continue; }
      var r = validRange(v.validTime);
      if (r[1] <= from || r[0] >= to) { continue; }
      if (sum) { out = (out || 0) + v.value; } else { out = out == null ? v.value : Math.max(out, v.value); }
    }
    return out;
  }

  var wx = load('wx2');
  var point = load('nwsPoint');
  var NWS = 'https://api.weather.gov';

  function getPoint(cb) {
    if (point && point.lat === C.latitude && point.lon === C.longitude) { return cb(null, point); }
    getJSON(NWS + '/points/' + C.latitude.toFixed(4) + ',' + C.longitude.toFixed(4), function (err, j) {
      if (err || !j || !j.properties) { return cb(err || new Error('no point')); }
      var p = j.properties;
      getJSON(p.observationStations, function (e2, sj) {
        var station = null;
        if (!e2 && sj && sj.features && sj.features[0]) { station = sj.features[0].properties.stationIdentifier; }
        point = { lat: C.latitude, lon: C.longitude, forecast: p.forecast, hourly: p.forecastHourly, grid: p.forecastGridData, station: station };
        save('nwsPoint', point);
        cb(null, point);
      });
    });
  }

  function fetchWeather() {
    getPoint(function (err, pt) {
      if (err) { renderWeather(); return; }
      var res = {}, pending = 4;
      function done(key) {
        return function (e, j) {
          res[key] = e ? null : j;
          if (--pending === 0) { buildWeather(res); }
        };
      }
      getJSON(pt.hourly, done('hourly'));
      getJSON(pt.forecast, done('forecast'));
      getJSON(pt.grid, done('grid'));
      if (pt.station) { getJSON(NWS + '/stations/' + pt.station + '/observations/latest', done('obs')); } else { done('obs')(null, null); }
    });
  }

  function buildWeather(res) {
    if (!res.hourly || !res.hourly.properties || !res.forecast || !res.forecast.properties) {
      renderWeather(); return; // keep the last good data
    }
    var hp = res.hourly.properties.periods, fp = res.forecast.properties.periods;
    var hourly = [];
    for (var i = 0; i < hp.length && i < 48; i++) {
      var h = hp[i];
      hourly.push({
        t: Date.parse(h.startTime), temp: h.temperature,
        pop: (h.probabilityOfPrecipitation && h.probabilityOfPrecipitation.value) || 0,
        kind: nwsKind(h.icon, h.shortForecast), short: h.shortForecast, night: h.isDaytime === false,
        windMph: mphOf(h.windSpeed), windy: isWindyIcon(h.icon, h.shortForecast)
      });
    }
    var periods = [];
    for (i = 0; i < fp.length && i < 16; i++) {
      periods.push({ name: fp[i].name, isDaytime: fp[i].isDaytime, temp: fp[i].temperature, short: fp[i].shortForecast, detailed: fp[i].detailedForecast,
        t: Date.parse(fp[i].startTime), kind: nwsKind(fp[i].icon, fp[i].shortForecast),
        pop: (fp[i].probabilityOfPrecipitation && fp[i].probabilityOfPrecipitation.value) || 0 });
    }
    // current conditions: latest station observation, falling back to this hour's forecast
    var h0 = hourly[0] || {}, o = res.obs && res.obs.properties;
    var cur = { temp: h0.temp, feels: null, text: h0.short, kind: h0.kind, windMph: h0.windMph, gustMph: null, windy: h0.windy, station: null };
    if (o && o.temperature && o.temperature.value != null && Date.now() - Date.parse(o.timestamp) < 3 * 3600000) {
      cur.temp = cToF(o.temperature.value);
      if (o.textDescription) { cur.text = o.textDescription; cur.kind = nwsKind(o.icon, o.textDescription); }
      if (o.windSpeed && o.windSpeed.value != null) { cur.windMph = kmhToMph(o.windSpeed.value); }
      if (o.windGust && o.windGust.value != null) { cur.gustMph = kmhToMph(o.windGust.value); }
      var fl = (o.windChill && o.windChill.value != null) ? o.windChill.value : ((o.heatIndex && o.heatIndex.value != null) ? o.heatIndex.value : null);
      if (fl != null) { cur.feels = cToF(fl); }
      cur.station = o.stationName || (point && point.station);
      cur.obsAt = Date.parse(o.timestamp);
      if (o.relativeHumidity && o.relativeHumidity.value != null) { cur.humidity = o.relativeHumidity.value; }
      if (o.dewpoint && o.dewpoint.value != null) { cur.dew = cToF(o.dewpoint.value); }
      if (o.barometricPressure && o.barometricPressure.value != null) { cur.pressIn = o.barometricPressure.value / 3386.39; }
      if (o.visibility && o.visibility.value != null) { cur.visMi = o.visibility.value / 1609.34; }
      if (o.windDirection && o.windDirection.value != null) { cur.windDir = compassName(o.windDirection.value); }
      cur.windy = cur.windy || isWindyIcon(o.icon, o.textDescription);
    }
    // the rest of today, from the grid forecast
    var n = Date.now(), end = startOfDay(new Date()) + DAY;
    var g = res.grid && res.grid.properties;
    var today = { gustMph: null, snowIn: 0, popMax: 0, windMph: 0, windy: false, rain: false, snow: false };
    if (g) {
      var gust = gridAgg(g.windGust, n, end, false);
      if (gust != null) { today.gustMph = kmhToMph(gust); }
      var snow = gridAgg(g.snowfallAmount, n, end, true);
      if (snow != null) { today.snowIn = snow / 25.4; }
    }
    for (i = 0; i < hourly.length; i++) {
      if (hourly[i].t >= end) { break; }
      today.popMax = Math.max(today.popMax, hourly[i].pop);
      today.windMph = Math.max(today.windMph, hourly[i].windMph);
      if (hourly[i].windy) { today.windy = true; }
      if (hourly[i].kind === 'snow' && hourly[i].pop >= 30) { today.snow = true; }
      if ((hourly[i].kind === 'rain' || hourly[i].kind === 'storm') && hourly[i].pop >= 50) { today.rain = true; }
    }
    wx = { at: Date.now(), cur: cur, hourly: hourly, periods: periods, today: today };
    save('wx2', wx);
    renderWeather();
  }
  function compassName(deg) {
    return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round((((deg % 360) + 360) % 360) / 45) % 8];
  }

  function sceneFromWeather(w) {
    var c = w.cur, t = w.today;
    var snow = t.snowIn >= 0.1 || t.snow || c.kind === 'snow';
    var rain = !snow && (t.popMax >= 50 || t.rain || c.kind === 'rain' || c.kind === 'storm');
    var wind = (t.gustMph != null && t.gustMph >= 30) || (c.gustMph != null && c.gustMph >= 25) ||
      t.windMph >= 20 || c.windMph >= 20 || t.windy || c.windy;
    var cloudy = rain || snow || c.kind === 'partly' || c.kind === 'cloud' || c.kind === 'fog';
    return { rain: rain, snow: snow, wind: wind, cloudy: cloudy };
  }

  function renderWeather() {
    if (Q.scene) {
      var f = Q.scene.split(',');
      var o = { rain: false, snow: false, wind: false, cloudy: false };
      for (var q = 0; q < f.length; q++) { o[f[q]] = true; }
      if (o.rain || o.snow) { o.cloudy = true; }
      Scene.set(o);
    }
    if (!wx || !wx.cur) {
      $('now-cond').innerHTML = '<span class="err">Weather not loaded yet</span>';
      return;
    }
    var c = wx.cur, t = wx.today, p = wx.periods;
    if (!Q.scene) { Scene.set(sceneFromWeather(wx)); }

    $('now-temp').textContent = Math.round(c.temp) + '°';
    var st0 = sunTimes(now()), tn = now().getTime();
    $('now-icon').innerHTML = icon(c.kind, 110, tn < st0.rise || tn > st0.set);
    $('now-cond').textContent = c.text || '';
    var meta = [];
    if (c.feels != null && Math.abs(c.feels - c.temp) >= 2) { meta.push('Feels like ' + Math.round(c.feels) + '°'); }
    var hl = '';
    if (p[0] && p[0].isDaytime && p[1]) { hl = 'High ' + p[0].temp + '° · Low ' + p[1].temp + '°'; }
    else if (p[0]) { hl = 'Tonight low ' + p[0].temp + '°'; }
    meta.push(hl + ' · Wind ' + Math.round(c.windMph) + (c.gustMph != null ? '–' + Math.round(c.gustMph) : '') + ' mph');
    $('now-meta').innerHTML = meta.join('<br>');

    var summary = (p[0] ? p[0].short : '') + ' · Rain ' + t.popMax + '%';
    if (t.snowIn >= 0.1) { summary += ' · Snow ' + t.snowIn.toFixed(1) + ' in'; }
    if (t.gustMph != null) { summary += ' · Gusts ' + Math.round(t.gustMph) + ' mph'; }
    $('today-summary').textContent = summary;

    // 7-day forecast: each daytime period paired with the night after it.
    // If the forecast starts at night, the first tile is "Tonight" (low only).
    var SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var today0 = startOfDay(now()), html = '', count = 0;
    for (var i = 0; i < p.length && count < 7; i++) {
      var d = p[i];
      if (d.kind == null) { continue; } // old saved data without forecast details
      var label, hi = null, lo = null, pop = d.pop, night = !d.isDaytime, kind = d.kind;
      if (d.isDaytime) {
        var nx = p[i + 1];
        hi = d.temp;
        if (nx && !nx.isDaytime) {
          lo = nx.temp;
          // rain/snow that night shows on the day's tile if it is the bigger chance
          if ((nx.pop || 0) > pop && /rain|snow|storm/.test(nx.kind || '')) { kind = nx.kind; }
          pop = Math.max(pop, nx.pop || 0); i++;
        }
        label = startOfDay(new Date(d.t)) === today0 ? 'Today' : SHORT_DAYS[new Date(d.t).getDay()];
      } else if (count === 0) {
        lo = d.temp; label = 'Tonight';
      } else { continue; }
      html += '<div class="hr"><div class="hr-time">' + label + '</div>' +
        '<div class="hr-icon">' + icon(kind, 52, night) + '</div>' +
        '<div class="hr-temp">' + (hi != null ? hi + '°' : '') + '<span class="hr-lo">' + (lo != null ? (hi != null ? ' / ' : '') + lo + '°' : '') + '</span></div>' +
        '<div class="hr-rain' + (pop < 20 ? ' low' : '') + '">' + pop + '%</div></div>';
      count++;
    }
    $('hourly').innerHTML = html;
    if (!$('today-detail')) {
      var det = document.createElement('div'); det.id = 'today-detail'; $('hourly-card').appendChild(det);
    }
    $('today-detail').innerHTML = (p[0] ? '<b>' + esc(p[0].name) + ':</b> ' + esc(p[0].detailed) + '<br>' : '') +
      '<span class="upd">Updated ' + fmtTime(wx.at) + ' · National Weather Service</span>';
    refreshDetail('now'); refreshDetail('week');
  }

  // ---- trash + recycling (Republic Services) ----
  var trash = load('trash');
  function trashURL() { return 'https://www.republicservices.com/api/v1/publicPickup?siteAddressHash=' + C.republicAddressHash; }
  function lastThursdayCheckTime(d) {
    // most recent Thursday at trashCheckHour that is not in the future
    var t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), C.trashCheckHour, 0, 0);
    var back = (d.getDay() - C.trashCheckWeekday + 7) % 7;
    t.setDate(t.getDate() - back);
    if (t.getTime() > d.getTime()) { t.setDate(t.getDate() - 7); }
    return t.getTime();
  }
  function trashDue() {
    if (!trash || !trash.at || trash.recycleEvery === undefined) { return true; }
    var n = now().getTime();
    if (n - trash.at > 8 * DAY) { return true; }
    return trash.at < lastThursdayCheckTime(now());
  }
  var trashBusy = false;
  function checkTrash(force) {
    if (!C.republicAddressHash || trashBusy || (!force && !trashDue())) { return; }
    trashBusy = true;
    getJSON(trashURL(), function (err, j) {
      trashBusy = false;
      if (err || !j || !j.data) { return; }
      var res = j.data.residential || [], recycle = [], waste = [], weekly = [], recycleEvery = 0;
      for (var i = 0; i < res.length; i++) {
        var c = res[i], days = c.nextServiceDays || [];
        var isRec = /recycl/i.test(c.wasteTypeDescription || '');
        if (isRec) { recycle = recycle.concat(days); } else { waste = waste.concat(days); }
        if (isRec && c.numberOfPickupsPeriodUnit === 'W') { recycleEvery = +c.numberOfPickupsPeriodLength || 0; }
        if (!isRec && c.numberOfPickupsPeriodUnit === 'W' && +c.numberOfPickupsPeriodLength === 1) {
          var names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
          for (var w = 0; w < 7; w++) { if (c[names[w] + 'Pickups'] > 0) { weekly.push(w); } }
        }
      }
      recycle.sort();
      trash = { at: now().getTime(), recycle: recycle, trash: waste, weeklyTrash: weekly, recycleEvery: recycleEvery };
      save('trash', trash);
      renderTrash();
    });
  }
  function isTrashDay(d) {
    if (!trash) { return false; }
    var k = dayKey(d);
    if (trash.trash.indexOf(k) >= 0) { return true; }
    return trash.weeklyTrash && trash.weeklyTrash.indexOf(d.getDay()) >= 0;
  }
  // Republic's list leaves out the very next pickup, so count back from the
  // first listed recycling day by its cycle (every N weeks) to fill the gap.
  function isRecycleDay(d) {
    if (!trash || !trash.recycle) { return false; }
    if (trash.recycle.indexOf(dayKey(d)) >= 0) { return true; }
    if (!trash.recycleEvery || !trash.recycle.length) { return false; }
    var f = trash.recycle[0].split('-');
    var first = new Date(+f[0], +f[1] - 1, +f[2]).getTime();
    var diff = Math.round((first - startOfDay(d)) / DAY);
    return diff > 0 && diff % (7 * trash.recycleEvery) === 0;
  }
  function renderTrash() {
    var box = $('trash');
    if (!trash) { box.className = 'hidden'; return; }
    var today = now(), tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    // show on the day before pickup and on pickup day
    var day = null;
    var cands = [today, tomorrow];
    for (var i = 0; i < cands.length; i++) {
      var k = dayKey(cands[i]);
      if (isRecycleDay(cands[i]) || isTrashDay(cands[i])) { day = cands[i]; break; }
    }
    if (!day) { box.className = 'hidden'; return; }
    if (isRecycleDay(day)) {
      // recycling goes out with the trash: half blue, half green
      box.className = 'both';
      $('trash-label').innerHTML = '<span class="half blue">TRASH</span><span class="half green">RECYCLE</span>';
    } else {
      box.className = 'blue'; $('trash-label').textContent = 'TRASH';
    }
  }

  // ---- Google Calendar (secret iCal addresses) ----
  var cal = load('cal');
  function fetchCalendars() {
    var list = C.calendars || [];
    if (!list.length) { cal = null; renderCalendar(); return; }
    var pending = list.length, results = [], errors = 0;
    var from = startOfDay(now()), to = from + 2 * DAY;
    for (var i = 0; i < list.length; i++) {
      (function (c) {
        get(c.url, function (err, txt) {
          if (err) { errors++; } else {
            try {
              var t0 = Date.now();
              var inst = ICS.expand(ICS.parse(txt), from, to);
              if (window.console) { console.log('calendar ' + c.name + ': ' + inst.length + ' events in window, ' + (Date.now() - t0) + ' ms'); }
              for (var k = 0; k < inst.length; k++) { inst[k].color = c.color || '#3b78e7'; inst[k].cal = c.name; results.push(inst[k]); }
            } catch (e) { errors++; }
          }
          if (--pending === 0) {
            if (errors === list.length && cal) { renderCalendar(); return; } // keep old data
            results.sort(function (a, b) { return (a.allDay === b.allDay) ? a.start - b.start : (a.allDay ? -1 : 1); });
            cal = { at: Date.now(), from: from, events: results, errors: errors };
            save('cal', cal);
            renderCalendar(); refreshDetail('cal');
          }
        });
      })(list[i]);
    }
  }
  function renderCalendar() {
    var el = $('cal-list');
    if (!C.calendars || !C.calendars.length) {
      el.innerHTML = '<div class="cal-empty">No calendar connected yet. Add your Google Calendar\'s secret iCal address in config.js.</div>';
      return;
    }
    if (!cal) { el.innerHTML = '<div class="cal-empty">Loading calendar…</div>'; return; }
    var n = now().getTime(), today = startOfDay(now()), tomorrow = today + DAY, after = today + 2 * DAY;
    var sections = [['Today', today, tomorrow], ['Tomorrow', tomorrow, after]];
    var html = '', rows = 0, MAX = 6;
    function when(it, dayStart, dayEnd) {
      if (it.allDay || (it.start <= dayStart && it.end >= dayEnd)) { return 'All day'; }
      if (it.start < dayStart) { return 'Until ' + fmtTime(it.end, true); }
      return fmtTime(it.start, true);
    }
    for (var s = 0; s < sections.length; s++) {
      var items = [];
      for (var i = 0; i < cal.events.length; i++) {
        var e = cal.events[i];
        if (e.end > sections[s][1] && e.start < sections[s][2] && (s > 0 || e.allDay || e.end > n)) { items.push(e); }
      }
      if (s === 1 && rows >= MAX - 1) { break; }
      html += '<div class="cal-day">' + sections[s][0] + '</div>';
      rows++;
      if (!items.length) {
        html += '<div class="cal-row"><div class="cal-time"></div><div class="cal-title" style="color:#8a8375">' + (s === 0 ? 'Nothing else today' : 'Nothing scheduled') + '</div></div>';
        rows++;
      }
      for (var k = 0; k < items.length && rows < MAX; k++, rows++) {
        var it = items[k];
        html += '<div class="cal-row"><div class="cal-time">' + when(it, sections[s][1], sections[s][2]) + '</div>' +
          '<div class="cal-dot" style="background:' + esc(it.color) + '"></div>' +
          '<div class="cal-title">' + esc(it.title || '(no title)') + '</div></div>';
      }
    }
    el.innerHTML = html;
  }

  // ---- detail views: tap a card to see more, tap again to close ----
  // Each detail function returns [title, html, bodyClass].
  var detailKind = null, detailTimer = null;
  function openDetail(kind) {
    detailKind = kind;
    $('detail').className = 'card';
    renderDetail();
    clearTimeout(detailTimer);
    detailTimer = setTimeout(closeDetail, 2 * 60000); // back to the dashboard if left open
  }
  function closeDetail() {
    clearTimeout(detailTimer);
    detailKind = null;
    $('detail').className = 'card hidden';
  }
  function refreshDetail(kind) { if (detailKind === kind) { renderDetail(); } }
  function renderDetail() {
    var f = { cal: detailCal, now: detailNow, week: detailWeek, news: detailNews, quake: detailQuake }[detailKind];
    if (!f) { return; }
    var r = f();
    $('detail-title').textContent = r[0];
    $('detail-body').className = r[2] || '';
    $('detail-body').innerHTML = r[1];
  }
  function dtRow(k, v) {
    return (v == null || v === '') ? '' : '<div class="dt-row"><span class="dt-k">' + k + '</span><span class="dt-v">' + v + '</span></div>';
  }
  function longDate(d) { return DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate(); }

  // Calendar: every event today
  function detailCal() {
    if (!cal) { return ['Calendar', '<div class="cal-empty">Loading calendar…</div>']; }
    var d = now(), n = d.getTime(), today = startOfDay(d), end = today + DAY, items = [], html = '';
    for (var i = 0; i < cal.events.length; i++) {
      var e = cal.events[i];
      if (e.end > today && e.start < end) { items.push(e); }
    }
    if (!items.length) { html = '<div class="cal-empty">Nothing on the calendar today</div>'; }
    for (var k = 0; k < items.length; k++) {
      var it = items[k], t;
      if (it.allDay || (it.start <= today && it.end >= end)) { t = 'All day'; }
      else if (it.start < today) { t = 'Until ' + fmtTime(it.end, true); }
      else { t = fmtTime(it.start, true) + ' – ' + fmtTime(Math.min(it.end, end), true); }
      html += '<div class="cf-row' + (!it.allDay && it.end <= n ? ' past' : '') + '"><div class="cf-time">' + t + '</div>' +
        '<div class="cal-dot" style="background:' + esc(it.color) + '"></div>' +
        '<div class="cf-title">' + esc(it.title || '(no title)') + '</div>' +
        (it.cal ? '<div class="cf-cal">' + esc(it.cal) + '</div>' : '') + '</div>';
    }
    return ['Today · ' + longDate(d) + ' · ' + items.length + (items.length === 1 ? ' event' : ' events'), html, items.length > 9 ? 'cols' : ''];
  }

  // Right now: all current readings plus the next 12 hours
  function detailNow() {
    if (!wx || !wx.cur) { return ['Right now', '<div class="cal-empty">Weather not loaded yet</div>']; }
    var c = wx.cur, sky = updateSky(), html = '';
    var dayMin = Math.round((sky.sun.set - sky.sun.rise) / 60000);
    html += '<div class="dt-grid">' +
      dtRow('Temperature', Math.round(c.temp) + '°') +
      dtRow('Feels like', c.feels != null ? Math.round(c.feels) + '°' : null) +
      dtRow('Conditions', esc(c.text || '')) +
      dtRow('Humidity', c.humidity != null ? Math.round(c.humidity) + '%' : null) +
      dtRow('Dew point', c.dew != null ? Math.round(c.dew) + '°' : null) +
      dtRow('Wind', (c.windDir ? c.windDir + ' ' : '') + Math.round(c.windMph) + ' mph' + (c.gustMph != null ? ', gusts ' + Math.round(c.gustMph) + ' mph' : '')) +
      dtRow('Pressure', c.pressIn != null ? c.pressIn.toFixed(2) + ' in' : null) +
      dtRow('Visibility', c.visMi != null ? (c.visMi >= 10 ? '10+ mi' : c.visMi.toFixed(1) + ' mi') : null) +
      dtRow('Air quality', air && air.aqi != null ? Math.round(air.aqi) + ' · ' + aqiInfo(air.aqi)[0] + (air.pm25 != null ? ' · PM2.5 ' + Math.round(air.pm25) : '') : null) +
      dtRow('Sunrise · sunset', fmtTime(sky.sun.rise) + ' · ' + fmtTime(sky.sun.set)) +
      dtRow('Daylight', Math.floor(dayMin / 60) + ' hr ' + (dayMin % 60) + ' min') +
      dtRow('Moon', moonIcon(sky.phase, 16) + moonName(sky.phase)) +
      '</div>';
    var h = wx.hourly, n = now().getTime(), start = 0, tiles = '';
    for (var i = 0; i < h.length; i++) { if (h[i].t + 3600000 > n) { start = i; break; } }
    for (var k = 0, idx = start; k < 12 && idx < h.length; k++, idx++) {
      var hr = new Date(h[idx].t).getHours();
      tiles += '<div class="hr"><div class="hr-time">' + (k === 0 ? 'Now' : (hr % 12 || 12) + ' ' + (hr < 12 ? 'AM' : 'PM')) + '</div>' +
        '<div class="hr-icon">' + icon(h[idx].kind, 40, h[idx].night) + '</div>' +
        '<div class="hr-temp">' + Math.round(h[idx].temp) + '°</div>' +
        '<div class="hr-rain' + (h[idx].pop < 20 ? ' low' : '') + '">' + h[idx].pop + '%</div></div>';
    }
    html += '<div class="dt-sub">Next 12 hours</div><div class="dt-hours">' + tiles + '</div>';
    var title = 'Right now' + (c.station ? ' · ' + c.station : '') + (c.obsAt ? ' · measured ' + fmtTime(c.obsAt) : '');
    return [title, html];
  }

  // This week: the full written forecast for each day and night
  function detailWeek() {
    if (!wx || !wx.periods) { return ['This week', '<div class="cal-empty">Weather not loaded yet</div>']; }
    var p = wx.periods, html = '';
    for (var i = 0; i < p.length && i < 14; i++) {
      if (!p[i].detailed) { continue; }
      html += '<div class="dw-p"><b>' + esc(p[i].name) + ' · ' + p[i].temp + '°</b> ' + esc(p[i].detailed) + '</div>';
    }
    return ['This week · National Weather Service', html, 'cols'];
  }

  // Top stories: more headlines, each with its summary
  function detailNews() {
    if (!news || !news.list.length) { return ['Top stories', '<div class="cal-empty">Loading headlines…</div>']; }
    var html = '';
    for (var i = 0; i < news.list.length && i < 8; i++) {
      var n = news.list[i];
      html += '<div class="dn-s">' + (n.section ? '<div class="story"><span class="sec">' + esc(n.section) + '</span></div>' : '') +
        '<div class="dn-t">' + esc(n.title) + '</div>' + (n.abs ? '<div class="dn-a">' + esc(n.abs) + '</div>' : '') + '</div>';
    }
    return ['Top stories · The New York Times · updated ' + fmtTime(news.at), html, 'cols'];
  }

  // Earthquake of the day: big map, full details, and the next-largest quakes today
  function detailQuake() {
    if (!quake || quake.none) { return ['Earthquake of the Day', '<div class="cal-empty">' + (quake ? 'No earthquakes yet today' : 'Checking USGS…') + '</div>']; }
    var q = quake, t = new Date(q.time), map = '';
    if (q.map) { map = '<img class="shake" src="' + esc(q.map) + '" alt="">'; }
    else if (q.lat != null) { map = locMap(q.lat, q.lon, 4, 460, 450); }
    var info = dtRow('Magnitude', q.mag == null ? '?' : q.mag.toFixed(1)) +
      dtRow('Where', esc(q.place || '')) +
      dtRow('When', longDate(t) + ', ' + fmtTime(q.time) + ' · ' + ago(q.time)) +
      dtRow('Depth', Math.round(q.depth) + ' km (' + Math.round(q.depth * 0.621) + ' mi)') +
      dtRow('Location', q.lat != null ? Math.abs(q.lat).toFixed(2) + '°' + (q.lat >= 0 ? 'N' : 'S') + ', ' + Math.abs(q.lon).toFixed(2) + '°' + (q.lon >= 0 ? 'E' : 'W') : null) +
      dtRow('Felt reports', q.felt ? q.felt : null) +
      dtRow('Tsunami', q.tsunami ? 'Possible — check tsunami.gov' : null) +
      dtRow('Alert level', q.alert ? q.alert.charAt(0).toUpperCase() + q.alert.slice(1) : null);
    var others = '';
    if (q.others && q.others.length) {
      others = '<div class="dt-sub">Next largest today' + (q.count ? ' · ' + q.count + ' quakes in all' : '') + '</div>';
      for (var i = 0; i < q.others.length; i++) {
        var o = q.others[i];
        others += '<div class="dq-o"><b>' + o.mag.toFixed(1) + '</b>' + esc(o.place || '') + ' · ' + ago(o.time) + '</div>';
      }
    }
    return ['Earthquake of the Day · USGS · checked ' + fmtTime(q.checked),
      '<div class="dq"><div class="dq-map tilemap">' + map + '</div><div class="dq-info">' + info + others + '</div></div>'];
  }

  // ---- earthquake of the day (USGS), checked every 20 min ----
  // The biggest quake since local midnight. It only changes when a larger one happens.
  var quake = load('quake');
  function quakeInfo(f, today, count, checked) {
    var p = f.properties;
    return { id: f.id, day: today, mag: p.mag, place: p.title || p.place, time: p.time, depth: f.geometry.coordinates[2],
      lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], url: p.url, detail: p.detail, map: null, checked: checked,
      felt: p.felt, tsunami: p.tsunami, alert: p.alert, count: count, others: [] };
  }
  function fetchQuake() {
    getJSON('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson', function (err, j) {
      if (err || !j || !j.features) { renderQuake(); return; }
      var d = now(), today = dayKey(d), since = startOfDay(d);
      var todays = [];
      for (var i = 0; i < j.features.length; i++) {
        var fp = j.features[i].properties;
        if (fp.time >= since && fp.mag != null) { todays.push(j.features[i]); }
      }
      // biggest first; on a tie the earlier one stays on top
      todays.sort(function (a, b) { return (b.properties.mag - a.properties.mag) || (a.properties.time - b.properties.time); });
      if (!todays.length) {
        quake = { day: today, none: true, checked: Date.now() }; save('quake', quake); renderQuake(); return;
      }
      var top = todays[0], q;
      var keep = quake && !quake.none && quake.day === today && quake.mag >= top.properties.mag;
      if (keep) {
        q = quake;
        for (var k = 0; k < todays.length; k++) {
          if (todays[k].id === quake.id) { var upd = quakeInfo(todays[k], today, 0, 0); q.felt = upd.felt; q.tsunami = upd.tsunami; q.alert = upd.alert; }
        }
      } else {
        q = quakeInfo(top, today, 0, 0);
        if (quake && quake.id === q.id && quake.map) { q.map = quake.map; q.mapChecked = quake.mapChecked; }
      }
      q.checked = Date.now(); q.count = todays.length; q.others = [];
      for (var bi = 0; bi < todays.length && q.others.length < 8; bi++) {
        if (todays[bi].id === q.id) { continue; }
        q.others.push({ mag: todays[bi].properties.mag, place: todays[bi].properties.place || todays[bi].properties.title, time: todays[bi].properties.time });
      }
      quake = q; save('quake', quake); renderQuake();
      // look for a USGS map once per quake, and again hourly until one is published
      if (!q.detail || q.map || (q.mapChecked && Date.now() - q.mapChecked < 3600000)) { return; }
      getJSON(q.detail, function (e2, dj) {
        if (e2 || !dj || !dj.properties || !dj.properties.products || !quake || quake.id !== q.id) { return; }
        quake.map = findMap(dj.properties.products);
        quake.mapChecked = Date.now();
        save('quake', quake); renderQuake();
      });
    });
  }
  function findMap(products) {
    var sm = products.shakemap && products.shakemap[0];
    if (sm && sm.contents && sm.contents['download/intensity.jpg']) { return sm.contents['download/intensity.jpg'].url; }
    var dy = products.dyfi && products.dyfi[0];
    if (dy && dy.contents) {
      for (var k in dy.contents) {
        if (dy.contents.hasOwnProperty(k) && /_ciim(_geo)?\.jpg$/.test(k)) { return dy.contents[k].url; }
      }
    }
    return null;
  }
  function ago(t) {
    var m = Math.max(0, Math.round((now().getTime() - t) / 60000));
    if (m < 1) { return 'just now'; }
    if (m < 60) { return m + ' min ago'; }
    var h = Math.floor(m / 60);
    if (h < 24) { return h + ' hr ' + (m % 60) + ' min ago'; }
    return Math.floor(h / 24) + ' days ago';
  }
  function magColor(m) {
    if (m >= 6) { return '#b3261e'; }
    if (m >= 4.5) { return '#d9541e'; }
    if (m >= 3) { return '#e39b23'; }
    return '#6f8f72';
  }
  function renderQuake() {
    var body = $('quake-body'), img = $('quake-map');
    if (!quake || quake.none) {
      body.innerHTML = '<div class="cal-empty">' + (quake ? 'No earthquakes yet today' : 'Checking USGS…') + '</div>';
      body.className = ''; img.className = 'hidden'; $('quake-loc').className = 'tilemap hidden';
      refreshDetail('quake'); return;
    }
    var mag = quake.mag == null ? '?' : quake.mag.toFixed(1);
    body.innerHTML = '<div class="qk-top"><div class="qk-mag" style="background:' + magColor(quake.mag || 0) + '">' + mag + '</div>' +
      '<div class="qk-place">' + esc(quake.place || 'Unknown location') + '</div></div>' +
      '<div class="qk-meta">' + ago(quake.time) + ' · ' + fmtTime(quake.time) + '<br>Depth ' + Math.round(quake.depth) + ' km<br>' +
      'Checked ' + fmtTime(quake.checked) + ' · USGS</div>';
    var loc = $('quake-loc');
    if (quake.map) {
      if (img.getAttribute('src') !== quake.map) { img.setAttribute('src', quake.map); }
      img.className = ''; loc.className = 'tilemap hidden'; body.className = 'with-map';
    } else if (quake.lat != null) {
      // No USGS map published: show where it is on a small street map instead.
      var key = quake.lat + ',' + quake.lon;
      if (loc.getAttribute('data-at') !== key) { loc.setAttribute('data-at', key); loc.innerHTML = locMap(quake.lat, quake.lon, 3, 120, 120); }
      img.className = 'hidden'; loc.className = 'tilemap'; body.className = 'with-map';
    } else {
      img.className = 'hidden'; loc.className = 'tilemap hidden'; body.className = '';
    }
    refreshDetail('quake');
  }
  // W x H map centered on lat/lon from Esri World Street Map tiles at zoom Z
  // (3 = the state or country around it, 4 = a bit closer).
  function locMap(lat, lon, Z, W, H) {
    var n = Math.pow(2, Z);
    var r = lat * Math.PI / 180;
    var px = (lon + 180) / 360 * n * 256;
    var py = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n * 256;
    var left = px - W / 2, top = py - H / 2, html = '';
    for (var ty = Math.floor(top / 256); ty <= Math.floor((top + H) / 256); ty++) {
      if (ty < 0 || ty >= n) { continue; }
      for (var tx = Math.floor(left / 256); tx <= Math.floor((left + W) / 256); tx++) {
        var wx = ((tx % n) + n) % n;
        html += '<img src="https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/' + Z + '/' + ty + '/' + wx +
          '" style="left:' + Math.round(tx * 256 - left) + 'px;top:' + Math.round(ty * 256 - top) + 'px" alt="">';
      }
    }
    return html + '<div class="dot" style="left:' + (W / 2 - 9) + 'px;top:' + (H / 2 - 9) + 'px"></div><div class="credit">Esri</div>';
  }

  // ---- sun and moon (computed, no network) ----
  // Sunrise equation (NOAA/Wikipedia form); accurate to about a minute.
  function sunTimes(d) {
    var rad = Math.PI / 180;
    var jd = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY + 2440587.5; // 0h UTC of the local date
    var n = Math.ceil(jd - 2451545.0 + 0.0008);
    var js = n - C.longitude / 360;
    var M = (357.5291 + 0.98560028 * js) % 360;
    var Cc = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
    var L = (M + Cc + 180 + 102.9372) % 360;
    var jt = 2451545.0 + js + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * L * rad);
    var sinD = Math.sin(L * rad) * Math.sin(23.4397 * rad), cosD = Math.cos(Math.asin(sinD));
    var cosW = (Math.sin(-0.833 * rad) - Math.sin(C.latitude * rad) * sinD) / (Math.cos(C.latitude * rad) * cosD);
    var w = Math.acos(Math.max(-1, Math.min(1, cosW))) / rad;
    function toMs(j) { return (j - 2440587.5) * DAY; }
    return { rise: toMs(jt - w / 360), set: toMs(jt + w / 360) };
  }
  function moonPhase(t) { // 0 new, 0.5 full
    var syn = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14);
    var age = ((t - ref) / DAY) % syn; if (age < 0) { age += syn; }
    return age / syn;
  }
  function moonName(p) {
    var a = p * 29.530588853;
    if (a < 1.84) { return 'New moon'; }
    if (a < 5.53) { return 'Waxing crescent'; }
    if (a < 9.22) { return 'First quarter'; }
    if (a < 12.91) { return 'Waxing gibbous'; }
    if (a < 16.61) { return 'Full moon'; }
    if (a < 20.30) { return 'Waning gibbous'; }
    if (a < 23.99) { return 'Last quarter'; }
    if (a < 27.68) { return 'Waning crescent'; }
    return 'New moon';
  }
  function moonIcon(p, size) {
    var R = 8, c = 9, rx = Math.abs(Math.cos(2 * Math.PI * p)) * R, d;
    var top = c + ',' + (c - R), bot = c + ',' + (c + R);
    if (p < 0.5) { d = 'M' + top + ' A8,8 0 0 1 ' + bot + ' A' + rx.toFixed(2) + ',8 0 0 ' + (p < 0.25 ? 0 : 1) + ' ' + top + 'Z'; }
    else { d = 'M' + top + ' A8,8 0 0 0 ' + bot + ' A' + rx.toFixed(2) + ',8 0 0 ' + (p > 0.75 ? 1 : 0) + ' ' + top + 'Z'; }
    return '<svg class="moon-ic" width="' + size + '" height="' + size + '" viewBox="0 0 18 18"><circle cx="9" cy="9" r="8" fill="#55607a"/><path d="' + d + '" fill="#f1e7c4"/></svg>';
  }
  var lastNight = null;
  function updateSky() {
    var n = now(), st = sunTimes(n), t = n.getTime();
    var night = t < st.rise || t > st.set;
    if (Q.night) { night = Q.night === '1'; }
    var p = moonPhase(t);
    var key = night + ':' + p.toFixed(2);
    if (key !== lastNight) {
      lastNight = key;
      Scene.setNight(night, p);
      setClass('night', night);
    }
    return { sun: st, night: night, phase: p };
  }
  function setClass(name, on) {
    var st = $('stage'), cls = ' ' + st.className + ' ';
    var has = cls.indexOf(' ' + name + ' ') >= 0;
    if (on && !has) { st.className = (st.className + ' ' + name).trim(); }
    if (!on && has) { st.className = cls.replace(' ' + name + ' ', ' ').trim(); }
  }

  // ---- air quality (Open-Meteo, US AQI) ----
  var air = load('air');
  function fetchAir() {
    getJSON('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + C.latitude + '&longitude=' + C.longitude +
      '&current=us_aqi,pm2_5&timezone=' + encodeURIComponent(C.timezone), function (err, j) {
        if (err || !j || !j.current) { return; }
        air = { aqi: j.current.us_aqi, pm25: j.current.pm2_5, at: Date.now() };
        save('air', air); renderExtra();
      });
  }
  function aqiInfo(a) {
    if (a <= 50) { return ['Good', '#4c9a52']; }
    if (a <= 100) { return ['Moderate', '#d4a017']; }
    if (a <= 150) { return ['Unhealthy for sensitive groups', '#e07b24']; }
    if (a <= 200) { return ['Unhealthy', '#c8372d']; }
    if (a <= 300) { return ['Very unhealthy', '#7b3fa0']; }
    return ['Hazardous', '#7a1f2b'];
  }
  function renderExtra() {
    var sky = updateSky(), html = '';
    if (air && air.aqi != null) {
      var ai = aqiInfo(air.aqi);
      html += '<span class="aqi-dot" style="background:' + ai[1] + '"></span>Air quality ' + Math.round(air.aqi) + ' · ' + ai[0] +
        (air.pm25 != null && air.pm25 > 35 ? ' · Smoky' : '') + '<br>';
    }
    html += 'Sunrise ' + fmtTime(sky.sun.rise) + ' · Sunset ' + fmtTime(sky.sun.set) + '<br>' +
      moonIcon(sky.phase, 16) + moonName(sky.phase);
    $('now-extra').innerHTML = html;
  }

  // ---- weather alerts (NWS) ----
  var alerts = [];
  function fetchAlerts() {
    getJSON(NWS + '/alerts/active?point=' + C.latitude.toFixed(4) + ',' + C.longitude.toFixed(4), function (err, j) {
      if (err || !j || !j.features) { return; }
      alerts = [];
      for (var i = 0; i < j.features.length; i++) {
        var p = j.features[i].properties;
        if (p.status && p.status !== 'Actual') { continue; }
        alerts.push({ event: p.event, headline: p.headline || '', severity: p.severity || '', ends: p.ends || p.expires });
      }
      renderAlerts();
    });
  }
  function renderAlerts() {
    var box = $('alert');
    if (Q.alert) { alerts = [{ event: Q.alert, headline: 'Test alert from the address bar', severity: 'Severe' }]; }
    if (!alerts.length) { box.className = 'hidden'; return; }
    var rank = { Extreme: 3, Severe: 3, Moderate: 2, Minor: 1 }, top = 0, names = [];
    for (var i = 0; i < alerts.length; i++) {
      top = Math.max(top, rank[alerts[i].severity] || 1);
      if (names.indexOf(alerts[i].event) < 0) { names.push(alerts[i].event); }
    }
    box.className = top >= 3 ? 'severe' : (top === 2 ? 'moderate' : 'minor');
    box.innerHTML = '<b>' + esc(names.join(' · ')) + '</b>' + esc(alerts[0].headline.replace(/ by NWS .*$/, ''));
  }

  // ---- New York Times top stories (hourly, deduplicated) ----
  // Each story keeps its section and its people / organization / title tags.
  // pickNews keeps only stories on different subjects: no shared person,
  // organization or work, not 3+ shared subject tags, and at most 2 per section.
  var NEWS_MAX = 10, NEWS_CARD = 7;
  var news = load('news');
  function sectionOf(url) {
    var m = /nytimes\.com\/\d{4}\/\d{2}\/\d{2}\/([a-z-]+)\//.exec(url || '');
    return m ? m[1] : '';
  }
  function pickNews(all) {
    var out = [], used = {}, usedSubj = [], perSec = {};
    for (var i = 0; i < all.length && out.length < NEWS_MAX; i++) {
      var s = all[i], dup = false, k;
      for (k = 0; k < s.keys.length; k++) { if (used[s.keys[k]]) { dup = true; } }
      for (k = 0; k < usedSubj.length && !dup; k++) {
        var same = 0;
        for (var j = 0; j < s.subj.length; j++) { if (usedSubj[k][s.subj[j]]) { same++; } }
        if (same >= 3) { dup = true; }
      }
      if (s.section && (perSec[s.section] || 0) >= 2) { dup = true; }
      if (dup) { continue; }
      for (k = 0; k < s.keys.length; k++) { used[s.keys[k]] = 1; }
      var set = {};
      for (k = 0; k < s.subj.length; k++) { set[s.subj[k]] = 1; }
      usedSubj.push(set);
      perSec[s.section] = (perSec[s.section] || 0) + 1;
      out.push({ title: s.title, section: s.section.replace(/-/g, ' '), abs: s.abs || '' });
    }
    return out;
  }
  function gotNews(all) {
    var list = pickNews(all);
    if (list.length) { news = { at: Date.now(), list: list }; save('news', news); renderNews(); }
  }
  function fetchNews() {
    if (C.nytApiKey) {
      getJSON('https://api.nytimes.com/svc/topstories/v2/' + (C.nytSection || 'home') + '.json?api-key=' + encodeURIComponent(C.nytApiKey), function (err, j) {
        if (err || !j || !j.results) { return; }
        var all = [];
        for (var i = 0; i < j.results.length; i++) {
          var r = j.results[i];
          if (!r.title) { continue; }
          all.push({ title: r.title, section: r.section || sectionOf(r.url), abs: r.abstract || '',
            keys: [].concat(r.per_facet || [], r.org_facet || []), subj: r.des_facet || [] });
        }
        gotNews(all);
      });
      return;
    }
    get('https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml', function (err, text) {
      if (err || !text) { return; }
      var doc = new DOMParser().parseFromString(text, 'text/xml');
      var items = doc.getElementsByTagName('item'), all = [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i], t = it.getElementsByTagName('title')[0], l = it.getElementsByTagName('link')[0];
        var ds = it.getElementsByTagName('description')[0];
        if (!t || !t.textContent) { continue; }
        var cats = it.getElementsByTagName('category'), keys = [], subj = [];
        for (var c = 0; c < cats.length; c++) {
          var dom = cats[c].getAttribute('domain') || '', v = cats[c].textContent;
          if (/nyt_(per|org|ttl)$/.test(dom)) { keys.push(v); } else if (/\/des$/.test(dom)) { subj.push(v); }
        }
        all.push({ title: t.textContent, section: sectionOf(l ? l.textContent : ''), keys: keys, subj: subj, abs: ds ? ds.textContent : '' });
      }
      gotNews(all);
    });
  }
  function renderNews() {
    var el = $('news');
    if (!news || !news.list.length) { el.innerHTML = '<div class="none">Loading headlines…</div>'; return; }
    var html = '';
    for (var i = 0; i < news.list.length && i < NEWS_CARD; i++) {
      var n = news.list[i];
      html += '<div class="story">' + (n.section ? '<span class="sec">' + esc(n.section) + '</span>' : '') + esc(n.title) + '</div>';
    }
    el.innerHTML = html;
    refreshDetail('news');
  }

  // ---- daily Seinfeld line ----
  function renderQuote() {
    if (!window.QUOTES || !QUOTES.length) { return; }
    var d = now(), day = Math.floor((startOfDay(d) - new Date(2026, 0, 1).getTime()) / DAY);
    var q = QUOTES[((day % QUOTES.length) + QUOTES.length) % QUOTES.length];
    $('quote').innerHTML = '“' + esc(q[0]) + '” <span class="who">— ' + esc(q[1]) + '</span>';
  }

  // ---- screen schedule: dark mode, off, on ----
  function mins(hhmm) { var p = hhmm.split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
  function inRange(m, a, b) { return a <= b ? (m >= a && m < b) : (m >= a || m < b); }
  var mode = null;
  function applySchedule() {
    var d = now(), m = d.getHours() * 60 + d.getMinutes();
    var off = mins(C.screenOffAt), on = mins(C.screenOnAt), isDark;
    if (C.darkModeAt === 'sunset') {
      var st = sunTimes(d), t = d.getTime();
      isDark = t < st.rise || t >= st.set; // sun down: sunset until sunrise
    } else {
      isDark = inRange(m, mins(C.darkModeAt), off);
    }
    var next = inRange(m, off, on) ? 'off' : (isDark ? 'dark' : 'day');
    if (Q.mode) { next = Q.mode; }
    if (next === mode) { return; }
    mode = next;
    setClass('dark', mode === 'dark');
    $('blackout').className = mode === 'off' ? '' : 'hidden';
    if (window.NativeScreen) {
      window.NativeScreen.setBrightness(mode === 'off' ? 0 : (mode === 'dark' ? 0.15 : -1));
    }
  }

  // ---- start ----
  function start() {
    fit();
    window.addEventListener('resize', fit);
    $('location').textContent = C.locationName;
    Scene.init($('scene-svg'), $('scene-fx'));
    $('footer').textContent = 'Weather & alerts: National Weather Service · Air quality: Open-Meteo · News: The New York Times · Earthquakes: USGS · Pickup: Republic Services';

    if (window.NativeScreen) { window.NativeScreen.setSchedule(C.screenOffAt, C.screenOnAt); }
    var taps = { 'now-card': 'now', 'hourly-card': 'week', 'cal-card': 'cal', 'out-card': 'news', 'quake-card': 'quake' };
    for (var id in taps) {
      if (taps.hasOwnProperty(id)) { $(id).addEventListener('click', (function (k) { return function () { openDetail(k); }; })(taps[id])); }
    }
    $('detail').addEventListener('click', closeDetail);
    renderWeather(); renderTrash(); renderCalendar(); renderQuake();
    renderExtra(); renderAlerts(); renderNews(); renderQuote();
    applySchedule();
    tickClock();
    setInterval(tickClock, 1000);
    setInterval(function () { applySchedule(); renderExtra(); }, 30000);

    fetchAlerts();       setInterval(fetchAlerts, 5 * 60000);
    fetchAir();          setInterval(fetchAir, 30 * 60000);
    fetchNews();         setInterval(fetchNews, 60 * 60000);

    fetchWeather();      setInterval(fetchWeather, 15 * 60000);
    checkTrash(false);   setInterval(function () { checkTrash(false); }, 10 * 60000);
    fetchCalendars();    setInterval(fetchCalendars, 15 * 60000);
    fetchQuake();        setInterval(fetchQuake, 20 * 60000);
    setInterval(renderQuake, 60000); // keep "min ago" current
    setInterval(renderTrash, 60000);
  }
  start();
})();
