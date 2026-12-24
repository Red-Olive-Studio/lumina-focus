import test from 'node:test';
import assert from 'node:assert/strict';
import { hm, since, inWindow, nextPhase, fmt, parseAdd, parseWhen, streak, dayLabel, dur, until, calEvents, byDay, joinLink, icsUrl, hhmm, resizeMeals, allowedWin, pruneIcs, unzip, gcalLink, normTime, soon, newer } from '../web/logic.js';

test('day window wraps past midnight', () => {
  assert.equal(since(hm('00:10'), hm('23:30')), 40);
  assert.ok(inWindow(hm('12:00'), hm('07:00'), hm('23:30')));
  assert.ok(!inWindow(hm('23:45'), hm('07:00'), hm('23:30')));
  assert.ok(inWindow(hm('00:30'), hm('07:00'), hm('01:00')));
  assert.ok(inWindow(hm('05:00'), hm('21:00'), hm('07:00'))); // night tint
});

test('focus cycle, long breaks optional', () => {
  const off = { longEvery: 0 }, on = { longEvery: 2 };
  assert.deepEqual(nextPhase('focus', 9, off), ['short', 9]);
  assert.deepEqual(nextPhase('short', 9, off), ['focus', 10]);
  assert.deepEqual(nextPhase('focus', 1, on), ['short', 1]);
  assert.deepEqual(nextPhase('focus', 2, on), ['long', 2]);
  assert.deepEqual(nextPhase('long', 2, on), ['focus', 1]);
});

const TUE = new Date(2026, 10, 10, 12); // Tuesday 10 Nov 2026

test('parseWhen', () => {
  assert.deepEqual(parseWhen('14:30'), { time: '14:30' });
  assert.deepEqual(parseWhen('9am'), { time: '09:00' });
  assert.deepEqual(parseWhen('2.30 pm'), { time: '14:30' });
  assert.deepEqual(parseWhen('20m'), { min: 20 });
  assert.deepEqual(parseWhen('1.5h'), { min: 90 });
  assert.deepEqual(parseWhen('1h30'), { min: 90 });
  assert.deepEqual(parseWhen('90'), { min: 90 });
  assert.deepEqual(parseWhen('1430'), { time: '14:30' }); // four digits are a clock, not 23 hours of timer
  assert.deepEqual(parseWhen('0900'), { time: '09:00' });
  assert.deepEqual(parseWhen('180'), { min: 180 });
  assert.deepEqual(parseWhen('2599'), { min: 2599 });
  assert.equal(parseWhen('25:00'), null);
  assert.equal(parseWhen('0m'), null);
  assert.equal(parseWhen('soon'), null);
});

test('parseAdd', () => {
  const p = t => parseAdd(t, TUE);
  assert.deepEqual(p('14:30 Call mom'), { time: '14:30', title: 'Call mom', daily: false, days: 0 });
  assert.deepEqual(p('Lunch at 1pm'), { time: '13:00', title: 'Lunch', daily: false, days: 0 });
  assert.deepEqual(p('9am Vitamins daily'), { time: '09:00', title: 'Vitamins', daily: true, days: 0 });
  assert.deepEqual(p('20m tea'), { timer: true, min: 20, label: 'tea' });
  assert.deepEqual(p('20 pushups'), { time: '', title: '20 pushups', daily: false, days: 0 });
  assert.deepEqual(p('tomorrow 9am Dentist'), { time: '09:00', title: 'Dentist', daily: false, days: 1 });
  assert.deepEqual(p('Gym fri 6pm'), { time: '18:00', title: 'Gym', daily: false, days: 3 });
  assert.deepEqual(p('Feed monkey'), { time: '', title: 'Feed monkey', daily: false, days: 0 }); // not "mon"
  assert.equal(p('0m'), null);
});

test('labels', () => {
  assert.equal(dayLabel('2026-11-10', TUE), 'Today');
  assert.equal(dayLabel('2026-11-11', TUE), 'Tomorrow');
  assert.equal(dayLabel('2026-11-13', TUE), 'Friday');
  assert.equal(dayLabel('2026-11-20', TUE), 'Fri 20 Nov');
  assert.equal(dur(65 * 60), '1h 05m');
  assert.equal(until(+TUE + 10 * 60000, +TUE), 'in 10 min');
  assert.equal(until(+TUE + 125 * 60000, +TUE), 'in 2h 05m');
  assert.equal(fmt(3725), '1:02:05');
});

test('streak', () => {
  const done = { '2026-11-07': ['a'], '2026-11-08': ['a'], '2026-11-09': ['a'] };
  assert.equal(streak(done, 'a', new Date(2026, 10, 9, 12)), 3);
  assert.equal(streak(done, 'a', new Date(2026, 10, 10, 9)), 3); // today not ticked yet keeps the streak
  assert.equal(streak(done, 'a', new Date(2026, 10, 11, 9)), 0);
});

test('calendar feed', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT', 'UID:1', 'DTSTART:20261110T150000', 'DTEND:20261110T160000', 'SUMMARY:Design review\\, v2', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:2', 'DTSTART;VALUE=DATE:20261111', 'DTEND;VALUE=DATE:20261112', 'SUMMARY:Ana birthday', 'END:VEVENT',
    // weekly standup Mon/Wed 09:30, one moved, one cancelled
    'BEGIN:VEVENT', 'UID:3', 'DTSTART:20261102T093000', 'DTEND:20261102T094500', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE',
    'EXDATE:20261116T093000', 'SUMMARY:Standup', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:3', 'RECURRENCE-ID:20261111T093000', 'DTSTART:20261111T110000', 'DTEND:20261111T111500', 'SUMMARY:Standup (moved)', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:4', 'DTSTART:20261110T080000', 'SUMMARY:Gone', 'STATUS:CANCELLED', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:5', 'DTSTART:20261101T200000', 'RRULE:FREQ=DAILY;COUNT=3', 'SUMMARY:Old', 'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const from = +new Date(2026, 10, 10), to = +new Date(2026, 10, 19);
  const ev = calEvents(ics, from, to).map(e => [new Date(e.start).toString().slice(4, 21), e.title, e.allDay]);
  assert.deepEqual(ev, [
    ['Nov 10 2026 15:00', 'Design review, v2', false],
    ['Nov 11 2026 00:00', 'Ana birthday', true],
    ['Nov 11 2026 11:00', 'Standup (moved)', false],
    ['Nov 18 2026 09:30', 'Standup', false],
  ]);
});

test('history groups by day, newest day first, each day in time order', () => {
  const log = [{ at: 5, text: 'b' }, { at: 30, text: 'c' }, { at: 1, text: 'a' }];
  assert.deepEqual(byDay(log, at => (at < 10 ? 'd1' : 'd2')).map(([k, xs]) => [k, xs.map(x => x.text)]), [['d2', ['c']], ['d1', ['a', 'b']]]);
});

test('focus lock', async () => {
  const { allowedWin } = await import('../web/logic.js');
  const chrome = t => ({ name: 'chrome', title: t + ' - Google Chrome' });
  assert.ok(allowedWin(chrome('YouTube'), ['chrome'])); // whole app
  assert.ok(allowedWin(chrome('lumina · GitHub'), ['github']));
  assert.ok(!allowedWin(chrome('YouTube'), ['github', 'docs'])); // other tabs lock
  assert.ok(!allowedWin({ name: 'Discord', title: 'Discord' }, ['code']));
  assert.ok(allowedWin({ name: 'Code', title: 'app.js - lumina' }, ['code.exe']));
  assert.ok(allowedWin({ name: 'explorer', title: 'Task View' }, [])); // shell never locks
  assert.ok(allowedWin({ name: 'electron', title: 'Lumina', self: true }, []));
  assert.ok(!allowedWin({ name: 'notepad', title: 'x' }, ['', '  ']));
});

test('meals resize', async () => {
  const { resizeMeals } = await import('../web/logic.js');
  const three = resizeMeals([], 3);
  assert.deepEqual(three.map(m => m.title), ['Breakfast', 'Lunch', 'Dinner']);
  const five = resizeMeals(three, 5);
  assert.deepEqual(five.map(m => m.time), ['08:30', '12:30', '19:00', '10:30', '16:00']);
  const seven = resizeMeals(five, 7);
  assert.equal(seven.length, 7);
  assert.equal(new Set(seven.map(m => m.id)).size, 7);
  assert.ok(seven.slice(5).every(m => m.title === 'Snack' && /^\d\d:\d\d$/.test(m.time)));
  assert.equal(seven[5].time, '14:15'); // biggest gap: lunch 12:30 .. afternoon snack 16:00
  assert.deepEqual(resizeMeals(five, 2).map(m => m.id), ['breakfast', 'lunch']); // keeps custom names/times of the rest
  assert.equal(resizeMeals(five, 0).length, 0);
});

test('calendar: time zones and monthly rules', () => {
  const cal = (...evs) => ['BEGIN:VCALENDAR', ...evs.flatMap(e => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
  const from = new Date(2026, 0, 1).getTime(), to = new Date(2027, 0, 1).getTime();
  // a New York meeting is 14:00 UTC in winter, 13:00 UTC in summer, whatever zone this PC is in
  const ny = calEvents(cal(['UID:a', 'DTSTART;TZID=America/New_York:20261110T090000', 'SUMMARY:NY'], ['UID:b', 'DTSTART;TZID="America/New_York":20260701T090000', 'SUMMARY:NY2']), from, to);
  assert.equal(ny.find(e => e.title === 'NY').start, Date.UTC(2026, 10, 10, 14));
  assert.equal(ny.find(e => e.title === 'NY2').start, Date.UTC(2026, 6, 1, 13));
  // Outlook's Windows zone names aren't IANA: read as local time instead of failing
  assert.equal(calEvents(cal(['UID:c', 'DTSTART;TZID=W. Europe Standard Time:20261110T090000']), from, to)[0].start, new Date(2026, 10, 10, 9).getTime());
  const days = rule => calEvents(cal(['UID:m', 'DTSTART:20260113T100000', 'RRULE:' + rule, 'SUMMARY:M']), from, to).map(e => new Date(e.start).getDate());
  assert.deepEqual(days('FREQ=MONTHLY;BYDAY=2TU;COUNT=4'), [13, 10, 10, 14]); // 2nd Tuesday: Jan, Feb, Mar, Apr 2026
  assert.deepEqual(days('FREQ=MONTHLY;BYDAY=-1FR;COUNT=3'), [30, 27, 27]); // last Friday
  assert.deepEqual(days('FREQ=MONTHLY;BYMONTHDAY=1,15;COUNT=3'), [15, 1, 15]); // 1 Jan is before the start
  const d31 = calEvents(cal(['UID:x', 'DTSTART:20260131T100000', 'RRULE:FREQ=MONTHLY;COUNT=3']), from, to).map(e => new Date(e.start).getMonth());
  assert.deepEqual(d31, [0, 2, 4]); // the 31st: February and April are skipped, not moved to March
});

test('focus lock: File Explorer is an app, the taskbar is not', async () => {
  const { allowedWin } = await import('../web/logic.js');
  assert.ok(!allowedWin({ name: 'explorer', title: 'Downloads', cls: 'CabinetWClass' }, ['code']));
  assert.ok(allowedWin({ name: 'explorer', title: 'Downloads', cls: 'CabinetWClass' }, ['explorer']));
  assert.ok(allowedWin({ name: 'explorer', title: 'Program Manager', cls: 'Progman' }, ['code']));
});

test('calendar: join links, location, free time, pasted page links', () => {
  assert.equal(joinLink('Join: https://us02web.zoom.us/j/123?pwd=x). Thanks'), 'https://us02web.zoom.us/j/123?pwd=x');
  assert.equal(joinLink('https://evil.example/meet.google.com/x'), '');
  assert.equal(joinLink('http://meet.google.com/abc'), ''); // https only
  const ics = ['BEGIN:VEVENT', 'UID:a', 'DTSTART:20991113T100000Z', 'DTEND:20991113T110000Z', 'SUMMARY:Sync', 'LOCATION:Room 4\\, floor 2',
    'X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij', 'TRANSP:TRANSPARENT', 'END:VEVENT'].join('\r\n');
  const [e] = calEvents(ics, 0, Date.parse('2100-01-01'));
  assert.deepEqual([e.loc, e.join, e.free], ['Room 4, floor 2', 'https://meet.google.com/abc-defg-hij', true]);
  assert.equal(icsUrl('https://calendar.google.com/calendar/embed?src=abc%40group.calendar.google.com'), 'https://calendar.google.com/calendar/ical/abc%40group.calendar.google.com/public/basic.ics');
  assert.equal(icsUrl('https://outlook.office365.com/owa/calendar/a@b.com/x/calendar.html'), 'https://outlook.office365.com/owa/calendar/a@b.com/x/calendar.ics');
  assert.equal(icsUrl(' webcal://x.com/a.ics '), 'https://x.com/a.ics');
  assert.equal(icsUrl(' ceo@company.com '), 'https://calendar.google.com/calendar/ical/ceo%40company.com/public/basic.ics'); // public calendar by its ID
  assert.equal(icsUrl('https://x.com/a@b.ics'), 'https://x.com/a@b.ics'); // a link with @ stays a link
  assert.equal(icsUrl('https://calendar.google.com/calendar/u/0?cid=%%%'), 'https://calendar.google.com/calendar/u/0?cid=%%%'); // bad cid: left alone
});

test('calendar: skipping old repeats gives the same events, alarms and bad rules are safe', () => {
  const rules = ['FREQ=DAILY', 'FREQ=DAILY;INTERVAL=3', 'FREQ=WEEKLY', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR', 'FREQ=MONTHLY;BYDAY=-1FR', 'FREQ=MONTHLY;INTERVAL=5', 'FREQ=YEARLY'];
  const from = Date.UTC(2026, 10, 13), to = from + 40 * 864e5;
  for (const r of rules) {
    const ics = ['BEGIN:VEVENT', 'UID:a', 'DTSTART;TZID=Europe/Istanbul:20210305T093000', 'DTEND;TZID=Europe/Istanbul:20210305T103000', 'RRULE:' + r,
      'SUMMARY:Standup', 'BEGIN:VALARM', 'SUMMARY:Reminder', 'END:VALARM', 'END:VEVENT'].join('\r\n');
    const all = calEvents(ics, Date.UTC(2021, 0, 1), to).filter(e => e.end > from);
    assert.deepEqual(calEvents(ics, from, to), all, r);
    assert.ok(all.every(e => e.title === 'Standup'));
  }
  const bad = ['BEGIN:VEVENT', 'UID:b', 'DTSTART:20261113T090000Z', 'RRULE:FREQ=DAILY;INTERVAL=x', 'END:VEVENT'].join('\r\n');
  assert.ok(calEvents(bad, from, from + 2 * 864e5).every(e => Number.isFinite(e.start)));
});

test('calendar leftovers: date-only EXDATE, yearly BYMONTH, lowercase and CR-only feeds', () => {
  const ev = (...l) => ['BEGIN:VEVENT', 'UID:x', ...l, 'END:VEVENT'].join('\r\n');
  const from = Date.UTC(2026, 10, 9), to = from + 7 * 864e5;
  const ex = calEvents(ev('DTSTART:20261109T090000Z', 'RRULE:FREQ=DAILY;COUNT=3', 'EXDATE;VALUE=DATE:20261110'), from, to);
  assert.deepEqual(ex.map(e => new Date(e.start).getUTCDate()), [9, 11]);
  const may = calEvents(ev('DTSTART;VALUE=DATE:20200510', 'RRULE:FREQ=YEARLY;BYMONTH=5;BYDAY=2SU', 'SUMMARY:Mum'), Date.UTC(2027, 4, 1), Date.UTC(2027, 5, 1));
  assert.deepEqual(may.map(e => new Date(e.start).getDate()), [9]); // 2nd Sunday of May 2027
  const march = calEvents(ev('DTSTART:20260101T090000Z', 'RRULE:FREQ=YEARLY;BYMONTH=3'), Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1));
  assert.deepEqual(march.map(e => new Date(e.start).getUTCMonth()), [2]);
  assert.equal(calEvents('begin:vevent\rdtstart:20261110T090000Z\rsummary:Lower\rend:vevent', from, to)[0]?.title, 'Lower');
});

test('parser and helper edge cases', () => {
  assert.equal(parseAdd('9am'), null); // a time alone is not a name
  assert.equal(parseAdd('tues 9am'), null);
  assert.equal(parseWhen('99999999999'), null); // longer than a week
  assert.equal(hhmm(-30), '23:30');
  assert.ok(resizeMeals([], 7, 'bad', 'bad').every(m => /^\d\d:\d\d$/.test(m.time)));
  assert.equal(allowedWin({ title: 'x' }, ['chrome']), true); // no process name: shell-like, never locked
});

test('Turkish input', () => {
  assert.deepEqual(parseWhen('20dk'), { min: 20 });
  assert.deepEqual(parseWhen('1 sa'), { min: 60 });
  assert.deepEqual(parseAdd('yarın 9:00 Dişçi', TUE), { time: '09:00', title: 'Dişçi', daily: false, days: 1 });
  assert.deepEqual(parseAdd('Spor cuma 18:00', TUE), { time: '18:00', title: 'Spor', daily: false, days: 3 });
  assert.deepEqual(parseAdd('Vitamin 9:00 her gün', TUE), { time: '09:00', title: 'Vitamin', daily: true, days: 0 });
  assert.equal(parseAdd('20dk çay', TUE).min, 20);
  assert.equal(parseAdd('Salı toplantı', TUE).title, 'toplantı'); // salı = Tuesday = today
});

const ICS = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART:20200105T090000Z', 'DTEND:20200105T100000Z', 'SUMMARY:Old', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;TZID=Europe/Istanbul:20200106T090000', 'RRULE:FREQ=WEEKLY', 'SUMMARY:Weekly', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART:20261111T090000Z', 'DTEND:20261111T100000Z', 'SUMMARY:Soon', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');

test('pruneIcs keeps only what can still show up', () => {
  const out = pruneIcs(ICS, TUE);
  assert.ok(!out.includes('Old') && out.includes('Weekly') && out.includes('Soon'));
  assert.deepEqual(calEvents(out, +TUE, +TUE + 7 * 864e5).map(e => e.title), ['Soon', 'Weekly']);
});

test('unzip reads the .ics files of a calendar export', async () => {
  const { deflateRawSync } = await import('node:zlib');
  const files = [['me@example.com.ics', ICS, 8], ['readme.txt', 'x', 0], ['Team.ics', 'BEGIN:VCALENDAR', 0]];
  const local = [], central = [];
  let off = 0;
  for (const [name, text, method] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text), data = method ? deflateRawSync(raw) : raw;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(method, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(method, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    local.push(h, n, data); central.push(c, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  const got = await unzip(Buffer.concat([...local, cd, end]));
  assert.deepEqual(got.map(f => f.name), ['me@example.com.ics', 'Team.ics']);
  assert.equal(got[0].text, ICS);
  await assert.rejects(unzip(Buffer.from('not a zip at all, definitely not')));
});

test('Google Calendar link', () => {
  const u = new URL(gcalLink({ title: 'Call & mom', date: '2026-11-10', time: '14:30', daily: false }));
  const start = new Date(2026, 10, 10, 14, 30);
  assert.equal(u.searchParams.get('text'), 'Call & mom');
  assert.equal(u.searchParams.get('dates'), [start, new Date(+start + 30 * 60000)].map(d => d.toISOString().replace(/[-:]|\.\d{3}/g, '')).join('/'));
  const all = new URL(gcalLink({ title: 'Read', date: '2026-12-31', time: '', daily: true }));
  assert.equal(all.searchParams.get('dates'), '20261231/20270101');
  assert.equal(all.searchParams.get('recur'), 'RRULE:FREQ=DAILY');
});

test('normTime: what people type into a time box', () => {
  for (const [i, o] of [['7', '07:00'], ['730', '07:30'], ['0730', '07:30'], ['7:30', '07:30'], ['7.30', '07:30'], ['19 45', '19:45'], ['7pm', '19:00'], ['12am', '00:00'], [' 23:59 ', '23:59']]) assert.equal(normTime(i), o, i);
  for (const i of ['', '24', '7:60', '25:00', 'abc', '12345', '13pm']) assert.equal(normTime(i), null, i);
});

test('soon: the widget\'s short countdown', () => {
  assert.equal(soon(30e3), 'now');
  assert.equal(soon(13 * 6e4), '13m');
  assert.equal(soon(59 * 6e4), '59m');
  assert.equal(soon(100 * 6e4), '2h');
});

test('translate: emoji reminders, and names inside a sentence are only looked up', async () => {
  const { translate } = await import('../web/i18n.js');
  assert.equal(translate('💧 Drink water', 'tr'), '💧 Su iç');
  assert.equal(translate('Lunch is done', 'tr'), 'Öğle yemeği bitti');
  assert.equal(translate('Tea in 5m is done', 'tr'), 'Tea in 5 dk bitti'); // "in 5m" inside a name is not turned into "5 dk sonra"
  assert.equal(translate('Drink water', 'en'), 'Drink water');
});

test('newer: version compare for the update notice', () => {
  assert.equal(newer('0.10.0', '0.9.1'), true);
  assert.equal(newer('0.9.1', '0.9.1'), false);
  assert.equal(newer('0.8.1', '0.9.1'), false);
  assert.equal(newer('1.0', '0.9.9'), true);
});

test('parseAdd: weekdays that repeat, in English and Turkish; a plain "monday" stays one day', () => {
  const now = new Date(2027, 0, 11, 9), rep = s => parseAdd(s, now);
  for (const [s, title, time, days] of [['Invoices every monday 10:00', 'Invoices', '10:00', [1]], ['Gym every mon and thu at 6pm', 'Gym', '18:00', [1, 4]], ['Gym her salı 18:00', 'Gym', '18:00', [2]], ['Plan hafta içi 9:30', 'Plan', '09:30', [1, 2, 3, 4, 5]], ['Read weekends', 'Read', '', [0, 6]]])
    assert.deepEqual([rep(s).title, rep(s).time, rep(s).rep, rep(s).daily], [title, time, days, true], s);
  for (const s of ['Call mom monday 10:00', 'Fix the Monday report 9:30', 'Email every client 10:00']) assert.equal(rep(s).rep, undefined, s);
});
test('streak: only the days a habit is meant for count', () => {
  const mon = k => new Date(k + 'T12:00').getDay() === 1, done = { '2027-01-04': ['x'], '2027-01-11': ['x'] };
  assert.equal(streak(done, 'x', new Date(2027, 0, 13), mon), 2);
  assert.equal(streak(done, 'x', new Date(2027, 0, 18), mon), 2); // today's not ticked yet
  assert.equal(streak(done, 'x', new Date(2027, 0, 13), () => false), 0);
});

test('parseAdd: the ways people actually write a time, Turkish and English', () => {
  const p = s => parseAdd(s, TUE), task = (title, time, days = 0, daily = false) => ({ time, title, daily, days });
  for (const [s, want] of [
    ['saat 15:00 toplantı', task('toplantı', '15:00')], ['Dişçi yarın saat 9', task('Dişçi', '09:00', 1)], ['saat 9 dişçi', task('dişçi', '09:00')],
    ['Toplantı 15.00', task('Toplantı', '15:00')], ["15:00'te toplantı", task('toplantı', '15:00')], ["Toplantı saat 15.30'da", task('Toplantı', '15:30')],
    ['yarın 09.30 sunum', task('sunum', '09:30', 1)], ['Vitamin her gün 9da', task('Vitamin', '09:00', 0, true)], ['Vitamins daily 9am', task('Vitamins', '09:00', 0, true)],
    ['Yarın saat 14:00’te doktor', task('doktor', '14:00', 1)], ['her gün 9da vitamin', task('vitamin', '09:00', 0, true)], ['Toplantı 15.00.', task('Toplantı', '15:00')],
    ["öğleden sonra 3'te toplantı", task('toplantı', '15:00')], ['yarın öğleden sonra saat 2 spor', task('spor', '14:00', 1)],
    ['akşam saat 8 annemi ara', task('annemi ara', '20:00')], ["akşam 8'de annemi ara", task('annemi ara', '20:00')],
  ]) assert.deepEqual(p(s), want, s);
  // left exactly as typed: not a time, or a guess we won't make
  for (const s of ['Buy 2 milk', 'Room 1430 booking', 'Sürüm 2.10', 'Fiyat 12.50', 'Fatura 15.00 TL öde', '1 saat 15 dk çalış raporu', 'saat 3 gibi ara', 'Kol saati al', "5'te 1 indirim", 'Bölüm 3.14', 'call mom at 5', 'Rapor 24.12', 'akşam 12de ilaç al'])
    assert.equal(p(s)?.time ?? '', '', s);
  for (const [s, min, label] of [['20 dk sonra fırın', 20, 'fırın'], ['1 saat sonra ara', 60, 'ara'], ['in 20 minutes tea', 20, 'tea'], ['tea in 20 min', 20, 'tea'], ['yarım saat sonra çay', 30, 'çay'], ['fırın 20 dk sonra', 20, 'fırın'], ['1 saat 15 dk sonra fırın', 75, 'fırın'], ['1h 30m nap', 90, 'nap']])
    assert.deepEqual(p(s), { timer: true, min, label }, s);
});

test('parseAdd: ordinary words that only look like a time, a repeat or a timer stay as typed', () => {
  for (const s of ['Her gün daha iyi kitabını oku', 'Every day carry list', '12.00 TL öde', '10.00 km koşu', 'toplantıdan 20 dk sonra', 'dersten yarım saat sonra ara', 'toplantıdan yarım saat sonra'])
    assert.deepEqual(parseAdd(s, TUE), { time: '', title: s, daily: false, days: 0 }, s);
  assert.deepEqual(parseAdd('her gün saat 9 ilaç', TUE), { time: '09:00', title: 'ilaç', daily: true, days: 0 });
  assert.deepEqual(parseAdd('every day 9am pills', TUE), { time: '09:00', title: 'pills', daily: true, days: 0 });
});

test('parseAdd: a day and a time together, the everyday ways', () => {
  const thu = new Date(2026, 11, 24, 10), p = s => parseAdd(s, thu), task = (title, time, days) => ({ time, title, daily: false, days });
  for (const [s, want] of [['cuma günü saat 14:00 toplantı', task('toplantı', '14:00', 1)], ['Toplantı cuma günü 14:00', task('Toplantı', '14:00', 1)], ['salı günü rapor', task('rapor', '', 5)],
    ['pazartesi günü saat 9 dişçi', task('dişçi', '09:00', 4)], ['cuma saat 14 toplantı', task('toplantı', '14:00', 1)], ['saat 14:00 cuma toplantı', task('toplantı', '14:00', 1)],
    ['tomorrow at 9am dentist', task('dentist', '09:00', 1)], ['Lunch with Sam at noon', task('Lunch with Sam', '12:00', 0)], ['tomorrow at noon call', task('call', '12:00', 1)], ['on friday at 3pm review', task('review', '15:00', 1)]]) assert.deepEqual(p(s), want, s);
  for (const s of ['her pazartesi saat 10 rapor', 'every monday at 10am rapor']) assert.deepEqual([p(s).title, p(s).time, p(s).rep], ['rapor', '10:00', [1]], s);
  assert.equal(p('Watch High Noon').title, 'Watch High Noon');
  assert.equal(p('friday at 5 star hotel').title, 'at 5 star hotel');
  assert.equal(p('Kurban bayramının ilk günü').title, 'Kurban bayramının ilk günü');
  assert.equal(p('Semt pazar günü broşürü bas').title, 'Semt pazar günü broşürü bas');
});
