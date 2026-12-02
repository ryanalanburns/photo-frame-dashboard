// Settings for the frame dashboard. Plain ES5: the frame's WebView is Chrome 44.
var CONFIG = {
  locationName: 'Your Town, ST',
  latitude: 0.0,
  longitude: 0.0,
  timezone: 'America/New_York',

  // Republic Services address id (look it up on republicservices.com/schedule:
  // the browser's network tab shows siteAddressHash=...). Leave '' to hide pickup days.
  republicAddressHash: '',
  // Re-check the pickup schedule every Thursday at this hour (24h clock).
  trashCheckWeekday: 4, // 0 = Sunday ... 4 = Thursday
  trashCheckHour: 20,

  // Google Calendar: in Google Calendar on a computer, open Settings,
  // pick the calendar, and copy "Secret address in iCal format".
  // Add one entry per calendar.
  calendars: [
    { name: 'Personal', url: 'https://calendar.google.com/calendar/ical/YOUR_ID/private-YOUR_KEY/basic.ics', color: '#3b78e7' }
  ],

  // Screen schedule (24h clock): dark mode, fully off, back on.
  // darkModeAt 'sunset' = dark from sunset until sunrise (or a time like '22:00').
  darkModeAt: 'sunset',
  screenOffAt: '23:00',
  screenOnAt: '06:00',

  // New York Times Top Stories. Put a free key from developer.nytimes.com here;
  // while it is empty, the NYT "Top Stories" RSS feed is used instead (no key needed).
  nytApiKey: '',
  nytSection: 'home',


  // Used only when the page is served over http (PC test server).
  proxyPath: '/proxy?url='
};
