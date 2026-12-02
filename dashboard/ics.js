// Minimal iCalendar (.ics) reader for Google Calendar's secret iCal address.
// ES5 only. Handles all-day/timed events, TZID time zones, RRULE
// (DAILY/WEEKLY/MONTHLY/YEARLY with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY,
// BYMONTH), EXDATE, and moved or cancelled occurrences (RECURRENCE-ID).
var ICS = (function () {
  var DAY = 86400000;
  var WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

  // ---- time zones (Intl with IANA names) ----
  var tzFmt = {};
  function zoneOffset(tz, t) { // wall time in tz minus UTC, in ms; null if unknown zone
    var f = tzFmt[tz];
    if (f === undefined) {
      try {
        f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      } catch (e) { f = null; }
      tzFmt[tz] = f;
    }
    if (!f) { return null; }
    var m = /(\d+)\/(\d+)\/(\d+),?\s+(\d+):(\d+):(\d+)/.exec(f.format(new Date(t)));
    if (!m) { return null; }
    return Date.UTC(+m[3], +m[1] - 1, +m[2], +m[4] % 24, +m[5], +m[6]) - t;
  }
  // absolute time for a wall-clock time in a zone ('UTC', an IANA name, or null = frame local)
  function toAbs(y, mo, d, h, mi, s, tz) {
    if (tz === 'UTC') { return Date.UTC(y, mo, d, h, mi, s); }
    if (tz) {
      var guess = Date.UTC(y, mo, d, h, mi, s);
      var o1 = zoneOffset(tz, guess);
      if (o1 !== null) {
        var t = guess - o1, o2 = zoneOffset(tz, t);
        return o2 !== null && o2 !== o1 ? guess - o2 : t;
      }
    }
    return new Date(y, mo, d, h, mi, s).getTime();
  }

  function unescapeText(s) {
    return s.replace(/\\n/gi, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
  }

  function parseLine(line) {
    var colon = -1, inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === '"') { inQ = !inQ; } else if (ch === ':' && !inQ) { colon = i; break; }
    }
    if (colon < 0) { return null; }
    var parts = line.substring(0, colon).split(';');
    var params = {};
    for (var j = 1; j < parts.length; j++) {
      var eq = parts[j].indexOf('=');
      if (eq > 0) { params[parts[j].substring(0, eq).toUpperCase()] = parts[j].substring(eq + 1).replace(/"/g, ''); }
    }
    return { name: parts[0].toUpperCase(), params: params, value: line.substring(colon + 1) };
  }

  // -> { t: absolute ms, allDay, tz, parts: [y, mo, d, h, mi, s] (wall clock in tz) }
  function parseDate(value, params) {
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
    if (!m) { return null; }
    var y = +m[1], mo = +m[2] - 1, d = +m[3];
    if (!m[4] || (params && params.VALUE === 'DATE')) {
      return { t: new Date(y, mo, d).getTime(), allDay: true, tz: null, parts: [y, mo, d, 0, 0, 0] };
    }
    var h = +m[4], mi = +m[5], s = +m[6];
    var tz = m[7] ? 'UTC' : ((params && params.TZID) || null);
    return { t: toAbs(y, mo, d, h, mi, s, tz), allDay: false, tz: tz, parts: [y, mo, d, h, mi, s] };
  }

  function parseDuration(v) {
    var m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
    if (!m) { return 0; }
    var ms = ((+m[2] || 0) * 7 + (+m[3] || 0)) * DAY + ((+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + (+m[6] || 0)) * 1000;
    return m[1] === '-' ? -ms : ms;
  }

  function parseRule(v) {
    var r = {}, parts = v.split(';');
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split('=');
      if (kv.length === 2) { r[kv[0].toUpperCase()] = kv[1]; }
    }
    return r;
  }

  function parse(text) {
    text = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
    var lines = text.split(/\r?\n/), events = [], cur = null, depth = 0;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line === 'BEGIN:VEVENT') { cur = { exdates: [], recurrenceId: null, summary: '' }; depth = 0; continue; }
      if (!cur) { continue; }
      if (line.indexOf('BEGIN:') === 0) { depth++; continue; }      // e.g. VALARM
      if (line.indexOf('END:') === 0 && line !== 'END:VEVENT') { depth--; continue; }
      if (line === 'END:VEVENT') {
        if (cur.start != null) {
          if (cur.end == null) { cur.end = cur.start + (cur.duration != null ? cur.duration : (cur.allDay ? DAY : 0)); }
          events.push(cur);
        }
        cur = null; continue;
      }
      if (depth > 0) { continue; }
      var p = parseLine(line);
      if (!p) { continue; }
      var d;
      switch (p.name) {
        case 'UID': cur.uid = p.value; break;
        case 'SUMMARY': cur.summary = unescapeText(p.value); break;
        case 'STATUS': cur.status = p.value.toUpperCase(); break;
        case 'DTSTART': d = parseDate(p.value, p.params); if (d) { cur.start = d.t; cur.allDay = d.allDay; cur.tz = d.tz; cur.parts = d.parts; } break;
        case 'DTEND': d = parseDate(p.value, p.params); if (d) { cur.end = d.t; } break;
        case 'DURATION': cur.duration = parseDuration(p.value); break;
        case 'RRULE': cur.rrule = parseRule(p.value); break;
        case 'EXDATE':
          var list = p.value.split(',');
          for (var j = 0; j < list.length; j++) { d = parseDate(list[j], p.params); if (d) { cur.exdates.push(d.t); } }
          break;
        case 'RECURRENCE-ID': d = parseDate(p.value, p.params); if (d) { cur.recurrenceId = d.t; } break;
      }
    }
    return events;
  }

  function ymd(t) { var d = new Date(t); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
  function daysInMonth(y, m) { return new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); }
  function weekday(y, m, d) { return new Date(Date.UTC(y, m, d)).getUTCDay(); }

  // BYDAY tokens like "MO", "2TU", "-1FR" -> [{wd, n}]
  function parseByDay(s) {
    if (!s) { return null; }
    var out = [], parts = s.split(',');
    for (var i = 0; i < parts.length; i++) {
      var m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(parts[i]);
      if (m) { out.push({ n: m[1] ? +m[1] : 0, wd: WD[m[2]] }); }
    }
    return out;
  }
  function nums(s) {
    if (!s) { return null; }
    var out = [], parts = s.split(',');
    for (var i = 0; i < parts.length; i++) { out.push(+parts[i]); }
    return out;
  }

  // Day-of-month numbers in (y, m) matching BYDAY/BYMONTHDAY, or the start's day.
  function monthDays(y, m, byday, bymd, baseDay) {
    var dim = daysInMonth(y, m), out = [], i, d;
    if (bymd) {
      for (i = 0; i < bymd.length; i++) { d = bymd[i] < 0 ? dim + 1 + bymd[i] : bymd[i]; if (d >= 1 && d <= dim) { out.push(d); } }
    } else if (byday) {
      for (i = 0; i < byday.length; i++) {
        var all = [];
        for (d = 1; d <= dim; d++) { if (weekday(y, m, d) === byday[i].wd) { all.push(d); } }
        if (byday[i].n === 0) { out = out.concat(all); } else {
          var idx = byday[i].n > 0 ? byday[i].n - 1 : all.length + byday[i].n;
          if (idx >= 0 && idx < all.length) { out.push(all[idx]); }
        }
      }
    } else if (baseDay <= dim) { out.push(baseDay); }
    out.sort(function (a, b) { return a - b; });
    return out;
  }

  // Occurrence start times (absolute ms) of a recurring event near [from, to].
  // Dates are stepped in the event's own wall-clock time ("w" = wall time as if UTC),
  // and only candidates near the window get the exact time-zone conversion.
  function occurrences(ev, from, to) {
    var r = ev.rrule, freq = r.FREQ, interval = +(r.INTERVAL || 1);
    var count = r.COUNT ? +r.COUNT : null;
    var until = null;
    if (r.UNTIL) { var u = parseDate(r.UNTIL, ev.tz && ev.tz !== 'UTC' ? { TZID: ev.tz } : {}); if (u) { until = u.allDay ? u.t + DAY - 1 : u.t; } }
    var P = ev.parts || [new Date(ev.start).getFullYear(), new Date(ev.start).getMonth(), new Date(ev.start).getDate(), 0, 0, 0];
    var by = P[0], bm = P[1], bd = P[2], hh = P[3], mi = P[4], ss = P[5];
    var startW = Date.UTC(by, bm, bd, hh, mi, ss);
    var byday = parseByDay(r.BYDAY), bymd = nums(r.BYMONTHDAY), bymonth = nums(r.BYMONTH);
    var out = [], n = 0, guard = 0, i, k;
    var MARGIN = 2 * DAY;

    function wall(y, m, d) { return Date.UTC(y, m, d, hh, mi, ss); }
    function exact(w) {
      var dt = new Date(w);
      return toAbs(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate(), hh, mi, ss, ev.allDay ? null : ev.tz);
    }
    // returns false to stop
    function emit(w) {
      if (w < startW) { return true; }
      if (w > to + MARGIN) { return false; }
      if (until !== null && w > until + MARGIN) { return false; }
      var near = w >= from - MARGIN, nearUntil = until !== null && w >= until - MARGIN;
      var t = (near || nearUntil) ? exact(w) : null;
      if (t !== null && until !== null && t > until) { return false; }
      n++;
      if (count !== null && n > count) { return false; }
      if (t !== null && t <= to) { out.push(t); }
      return true;
    }

    if (freq === 'DAILY') {
      var i0 = 0;
      if (count === null) { i0 = Math.max(0, Math.floor((from - ev.start) / DAY / interval) - 1) * interval; }
      for (i = i0; guard++ < 5000; i += interval) {
        var w = wall(by, bm, bd + i);
        if (byday) {
          var ok = false, wd = new Date(w).getUTCDay();
          for (k = 0; k < byday.length; k++) { if (byday[k].wd === wd) { ok = true; } }
          if (!ok) { if (w > to + MARGIN) { break; } continue; }
        }
        if (!emit(w)) { break; }
      }
    } else if (freq === 'WEEKLY') {
      var wkst = r.WKST ? WD[r.WKST] : 1;
      var days = [];
      if (byday) { for (k = 0; k < byday.length; k++) { days.push(byday[k].wd); } } else { days.push(weekday(by, bm, bd)); }
      days.sort(function (a, b) { return ((a - wkst + 7) % 7) - ((b - wkst + 7) % 7); });
      var weekStartOff = -((weekday(by, bm, bd) - wkst + 7) % 7);
      var w0 = 0;
      if (count === null) { w0 = Math.max(0, Math.floor((from - ev.start) / (7 * DAY) / interval) - 1) * interval; }
      var stop = false;
      for (var wk = w0; !stop && guard++ < 5000; wk += interval) {
        for (k = 0; k < days.length; k++) {
          if (!emit(wall(by, bm, bd + weekStartOff + wk * 7 + ((days[k] - wkst + 7) % 7)))) { stop = true; break; }
        }
      }
    } else if (freq === 'MONTHLY') {
      var stopM = false;
      for (var mo = 0; !stopM && guard++ < 5000; mo += interval) {
        var y = by + Math.floor((bm + mo) / 12), m = (bm + mo) % 12;
        if (wall(y, m, 1) > to + MARGIN) { break; }
        var ds = monthDays(y, m, byday, bymd, bd);
        for (k = 0; k < ds.length; k++) { if (!emit(wall(y, m, ds[k]))) { stopM = true; break; } }
      }
    } else if (freq === 'YEARLY') {
      var stopY = false;
      var months = bymonth ? bymonth.map(function (x) { return x - 1; }) : [bm];
      months.sort(function (a, b) { return a - b; });
      for (var yr = by; !stopY && guard++ < 500; yr += interval) {
        if (wall(yr, 0, 1) > to + MARGIN) { break; }
        for (var q = 0; q < months.length && !stopY; q++) {
          var dsY = monthDays(yr, months[q], byday, bymd, bd);
          for (k = 0; k < dsY.length; k++) { if (!emit(wall(yr, months[q], dsY[k]))) { stopY = true; break; } }
        }
      }
    }
    return out;
  }

  // Expand events into concrete instances overlapping [from, to).
  function expand(events, from, to) {
    var overrides = {}, out = [], i, j;
    for (i = 0; i < events.length; i++) {
      var e = events[i];
      if (e.recurrenceId !== null && e.uid) {
        overrides[e.uid] = overrides[e.uid] || {};
        overrides[e.uid][e.recurrenceId] = true;
      }
    }
    for (i = 0; i < events.length; i++) {
      var ev = events[i];
      if (ev.status === 'CANCELLED') { continue; }
      var dur = ev.end - ev.start;
      if (!ev.rrule || ev.recurrenceId !== null) {
        if (ev.end > from && ev.start < to) { out.push({ title: ev.summary, start: ev.start, end: ev.end, allDay: ev.allDay }); }
        continue;
      }
      if (ev.start >= to) { continue; }
      var occ = occurrences(ev, from - dur, to);
      var ov = (ev.uid && overrides[ev.uid]) || {};
      for (j = 0; j < occ.length; j++) {
        var s = occ[j];
        if (ov[s]) { continue; }
        var skip = false;
        for (var x = 0; x < ev.exdates.length; x++) {
          if (ev.exdates[x] === s || (ev.allDay && ymd(ev.exdates[x]) === ymd(s))) { skip = true; break; }
        }
        if (skip) { continue; }
        if (s + dur > from && s < to) { out.push({ title: ev.summary, start: s, end: s + dur, allDay: ev.allDay }); }
      }
    }
    out.sort(function (a, b) { return (a.allDay === b.allDay) ? a.start - b.start : (a.allDay ? -1 : 1); });
    return out;
  }

  return { parse: parse, expand: expand, toAbs: toAbs };
})();
