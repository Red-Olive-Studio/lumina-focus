// Lumina on the phone: the same app as the web build (hosted on GitHub Pages), in a WebView.
// The native side only does what a web page can't: read calendar feeds (no CORS here) and
// schedule notifications that fire while Lumina is closed.
import { useEffect, useRef } from 'react';
import { AppState, Linking, Platform, StyleSheet, useColorScheme } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { WebView } from 'react-native-webview';
import * as Notifications from 'expo-notifications';

const SITE = 'https://red-olive-studio.github.io/lumina-focus/';

// While Lumina is open it shows its own alerts, so system banners only appear when it's in the background.
Notifications.setNotificationHandler({
  handleNotification: async () => {
    const away = AppState.currentState !== 'active';
    return { shouldShowBanner: away, shouldShowList: away, shouldPlaySound: away, shouldSetBadge: false };
  },
});

// One at a time: a second list arriving mid-way would otherwise cancel half of the first and duplicate the rest.
let queue = Promise.resolve();
const schedule = items => (queue = queue.then(() => scheduleNow(items)).catch(() => {}));
async function scheduleNow(items) {
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const { at, body, kind, done } of items.slice(0, 60)) { // iOS keeps at most 64
    if (!(at > Date.now()) || typeof body !== 'string') continue;
    const alarm = kind === 'alarm', quiet = kind === 'quiet';
    await Notifications.scheduleNotificationAsync({
      content: { title: 'Lumina', body: body.slice(0, 200), sound: !quiet, ...(done && { categoryIdentifier: 'task', data: { id: done.id, key: done.key, text: body } }) },
      // alarmClock is on time even in deep sleep; without the exact-alarm permission Android falls back to about on time
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: alarm ? 'alarm' : quiet ? 'quiet' : 'lumina', ...(alarm && { delivery: 'alarmClock' }) },
    }).catch(() => {}); // one that can't be scheduled must not stop the rest
  }
}

// Android: three kinds, so each can be tuned or muted in the phone's settings. (A channel's sound can't be changed later.)
async function setup() {
  const tr = String(Intl.DateTimeFormat().resolvedOptions().locale).startsWith('tr'), { AndroidImportance: I, AndroidAudioUsage: U, AndroidAudioContentType: C } = Notifications;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('lumina', { name: tr ? 'Görevler, öğünler, takvim' : 'Tasks, meals, calendar', importance: I.HIGH });
    await Notifications.setNotificationChannelAsync('alarm', { name: tr ? 'Alarmlar ve zamanlayıcılar' : 'Alarms and timers', importance: I.MAX, sound: 'default', vibrationPattern: [0, 600, 300, 600, 300, 600],
      audioAttributes: { usage: U.ALARM, contentType: C.SONIFICATION, flags: { enforceAudibility: false, requestHardwareAudioVideoSynchronization: false } } });
    await Notifications.setNotificationChannelAsync('quiet', { name: tr ? 'Su, duruş, yürüyüş' : 'Water, posture, walks', importance: I.LOW, sound: null });
  }
  await Notifications.requestPermissionsAsync();
  await Notifications.setNotificationCategoryAsync('task', [
    { identifier: 'done', buttonTitle: tr ? 'Yapıldı' : 'Done', options: { opensAppToForeground: true } },
    { identifier: 'later', buttonTitle: tr ? '10 dk sonra' : 'In 10 min', options: { opensAppToForeground: true } },
  ]);
}

async function ics(url) {
  url = String(url).trim().replace(/^webcal:/i, 'https:');
  if (!/^https?:\/\//i.test(url)) throw new Error('Not a web link');
  // Calendars live on the internet; never let a page use the phone to reach its home network.
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  if (/^(localhost$|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1$|f[cd][0-9a-f]{2}:|fe80:)|\.local$/i.test(host)) throw new Error('Not a web link');
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
  const r = await fetch(url, { signal: ctl.signal }).finally(() => clearTimeout(timer));
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return (await r.text()).slice(0, 5e6);
}

export default function App() {
  const web = useRef(null);
  const dark = useColorScheme() === 'dark';

  const send = m => web.current?.injectJavaScript(`window.onNative && window.onNative(${JSON.stringify(m)});true;`);
  const reply = (id, ok, value) => send({ id, ok, value });

  // A button tapped on a notification waits here until the page is up, then goes to it once.
  const ready = useRef(false), taps = useRef([]), handled = useRef(new Set());
  const pass = () => { if (ready.current) for (const m of taps.current.splice(0)) send(m); };
  function onTap(r) {
    const act = r?.actionIdentifier, d = r?.notification?.request?.content?.data, k = r?.notification?.request?.identifier + '/' + act;
    if (!['done', 'later'].includes(act) || typeof d?.id !== 'string' || handled.current.has(k)) return;
    handled.current.add(k);
    taps.current.push({ type: 'act', act, id: d.id, key: String(d.key), text: String(d.text) });
    pass();
  }
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(r => { onTap(r); Notifications.clearLastNotificationResponseAsync().catch(() => {}); });
    // the tap that started the app
    Notifications.getLastNotificationResponseAsync().then(r => { if (r) { onTap(r); return Notifications.clearLastNotificationResponseAsync(); } }).catch(() => {});
    queue = setup().catch(() => {}); // channels exist before anything is scheduled on them
    return () => sub.remove();
  }, []);

  function onMessage(e) {
    if (!String(e.nativeEvent.url).startsWith(SITE)) return; // only Lumina itself may ask
    let m;
    try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.type === 'ready') { ready.current = true; pass(); }
    if (m.type === 'schedule' && Array.isArray(m.items)) schedule(m.items);
    if (m.type === 'ics') ics(m.url).then(v => reply(m.id, true, v), err => reply(m.id, false, String(err?.message || err)));
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.root, { backgroundColor: dark ? '#151412' : '#F7F5F0' }]} edges={['top', 'bottom']}>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <WebView
          ref={web}
          source={{ uri: SITE }}
          style={styles.web}
          onMessage={onMessage}
          onLoadStart={() => { ready.current = false; }}
          originWhitelist={['https://*']}
          // links to other sites open in the phone's browser, not inside Lumina
          onShouldStartLoadWithRequest={r => { if (r.url.startsWith(SITE)) return true; Linking.openURL(r.url).catch(() => {}); return false; }}
          domStorageEnabled
          cacheEnabled
          pullToRefreshEnabled
          setSupportMultipleWindows={false}
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 }, web: { backgroundColor: 'transparent' } });
