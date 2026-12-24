// Turkish UI. The app is written in English; tr() turns a finished English string into Turkish just before it's shown:
// an exact match first, then a pattern for strings with names, times and numbers in them (names inside get translated too).
let pick = 'auto';
try { pick = localStorage.getItem('lumina:lang') || 'auto'; } catch {}
export const LANG = pick === 'tr' || (pick === 'auto' && /^tr\b/i.test(globalThis.navigator?.language || '')) ? 'tr' : 'en';
export const LOC = LANG === 'tr' ? 'tr-TR' : 'en-GB';
export const tr = s => translate(s, LANG);

// "1h 05m" -> "1 sa 05 dk", "20m" -> "20 dk"
const units = s => s.replace(/\b(\d+)h (\d\d)m\b/g, '$1 sa $2 dk').replace(/\b(\d+)h\b/g, '$1 sa').replace(/\b(\d+)m\b/g, '$1 dk');
const word = k => WORDS[k] ?? WORDS[k[0]?.toUpperCase() + k.slice(1)]?.toLocaleLowerCase('tr') ?? k;
export function translate(s, lang) {
  if (lang !== 'tr' || typeof s !== 'string' || !s.trim()) return s;
  const k = s.trim(), em = k.match(/^(\p{Extended_Pictographic}️?\s+)(.+)$/u); // a reminder's emoji in front
  if (em) return s.replace(k, () => em[1] + translate(em[2], lang));
  let out = WORDS[k] ?? WORDS[k[0].toUpperCase() + k.slice(1)]?.toLocaleLowerCase('tr'); // "lunch" inside "Cook or order lunch"
  if (out === undefined) for (const [re, to] of PATTERNS) {
    const m = k.match(re);
    if (m) { out = to.replace(/\$(\d)/g, (_, i) => word(m[+i] ?? '')); break; } // a filled-in part (a name, a title) is only looked up, never rewritten
  }
  return units(out === undefined ? s : s.replace(k, () => out));
}

// Static pages: text, placeholders, titles and labels; blocks written in both languages (lang="en" / lang="tr") show one.
export function trDom(root = document) {
  document.documentElement.lang = LANG;
  for (const b of root.querySelectorAll('body [lang]')) b.hidden = b.lang !== LANG;
  if (LANG === 'en') return;
  const w = document.createTreeWalker(root.body || root, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) if (!n.parentElement.closest('body [lang], script, style')) n.nodeValue = tr(n.nodeValue);
  for (const e of root.querySelectorAll('[placeholder], [title], [aria-label]'))
    for (const a of ['placeholder', 'title', 'aria-label']) if (e.hasAttribute(a)) e.setAttribute(a, tr(e.getAttribute(a)));
}

const WORDS = {
  // header, focus, timeline
  'Test': 'Test', 'Pause reminders for 1 hour': 'Hatırlatmaları 1 saat duraklat', 'Start sleep timer': 'Uyku zamanlayıcısını başlat',
  'Settings': 'Ayarlar', 'Shrink to corner widget': 'Köşe widget\'ına küçült', 'Quit': 'Çık', 'Dismiss': 'Kapat',
  'Focus': 'Odak', 'Break': 'Mola', 'Long break': 'Uzun mola', 'Ready to focus': 'Odağa hazır', 'paused': 'duraklatıldı',
  'Start or pause focus': 'Odağı başlat ya da duraklat', 'Start focus': 'Odağı başlat', 'Pause focus': 'Odağı duraklat',
  'Take a break now': 'Şimdi mola ver', 'End the break and focus': 'Molayı bitir ve odaklan',
  'Your week: focus and habits': 'Haftanız: odak ve alışkanlıklar', 'No focus yet today': 'Bugün henüz odak yok',
  'Your day, now and upcoming': 'Gününüz: şimdi ve sırada', 'History': 'Geçmiş', 'Hide history': 'Geçmişi gizle',
  'What you did today, and when you focused or took a break': 'Bugün ne yaptığınız, ne zaman odaklanıp mola verdiğiniz',
  'Back': 'Geri', 'Now': 'Şimdi', 'now': 'şimdi', 'Today': 'Bugün', 'Tomorrow': 'Yarın', 'Yesterday': 'Dün', 'All day': 'Tüm gün',
  'Nothing else today. Press + to add something.': 'Bugün başka bir şey yok. Eklemek için + düğmesine basın.',
  'Nothing yet today.': 'Bugün henüz bir şey yok.', 'Hide done': 'Yapılanları gizle', 'missed': 'kaçırıldı', 'calendar': 'takvim',
  'focus ends': 'odak biter', 'break ends': 'mola biter', 'timer': 'zamanlayıcı', 'Timer': 'Zamanlayıcı', 'every day': 'her gün', 'alarm': 'alarm',
  'then the PC sleeps': 'sonra bilgisayar uyur', 'then the PC shuts down': 'sonra bilgisayar kapanır', 'then the PC locks': 'sonra bilgisayar kilitlenir',
  'Undo': 'Geri al', 'Mark done': 'Yapıldı olarak işaretle', 'Done, start counting again': 'Yapıldı, yeniden saymaya başla',
  'Join': 'Katıl', 'Join the call': 'Görüşmeye katıl', 'Back to focus': 'Odağa dönüş', 'Warm night light': 'Sıcak gece ışığı',
  'Bedtime': 'Yatma saati', 'PC shuts down': 'Bilgisayar kapanır', 'Meal': 'Öğün', 'All clear': 'Her şey yolunda', 'heads-up': 'ön uyarı',
  // alerts and history
  'Done': 'Yapıldı', 'In 10 min': '10 dk sonra', 'Cancel': 'Vazgeç', 'Continue': 'Devam et', 'Start': 'Başlat', 'Stop timer': 'Zamanlayıcıyı durdur',
  'Focus done. Long break.': 'Odak bitti. Uzun mola.', 'Focus done. Short break.': 'Odak bitti. Kısa mola.',
  'Break over. Back to focus.': 'Mola bitti. Odaklan.', 'Start break': 'Molayı başlat', 'Welcome back. Focus paused.': 'Hoş geldin. Odak durdu.',
  // account and sync
  'Account and sync': 'Hesap ve eşitleme', 'the same day on all your devices': 'tüm cihazlarınızda aynı gün', 'Email': 'E-posta', 'Password': 'Şifre', 'New password': 'Yeni şifre',
  'Sign in': 'Giriş yap', 'Create account': 'Hesap oluştur', 'Sign out': 'Çıkış yap', 'Sync now': 'Şimdi eşitle', 'Change password': 'Şifreyi değiştir', 'Delete account': 'Hesabı sil',
  'Sign in on your PC and phone, and they share one day: tasks, habits, meals, calendars, notes and the focus timer.': 'Bilgisayarınızda ve telefonunuzda giriş yapın, aynı günü paylaşsınlar: görevler, alışkanlıklar, öğünler, takvimler, notlar ve odak zamanlayıcısı.',
  "Your day is encrypted before it leaves this device, so nobody else can read it. That also means a forgotten password can't be reset by email: set a new one on a device that is still signed in.": 'Gününüz bu cihazdan çıkmadan şifrelenir, başka kimse okuyamaz. Bu yüzden unutulan şifre e-postayla sıfırlanamaz: girişi açık bir cihazdan yenisini belirleyin.',
  'Removes everything from the sync server. What is on this device stays.': 'Eşitleme sunucusundaki her şeyi siler. Bu cihazdakiler kalır.',
  'Offline. Your changes are kept and sent later.': 'Çevrimdışı. Değişiklikleriniz saklanıyor, sonra gönderilecek.', 'Please sign in again.': 'Lütfen yeniden giriş yapın.',
  'Too much to sync. Remove some old meeting notes.': 'Eşitlenecek veri çok büyük. Eski toplantı notlarından bazılarını silin.', 'One moment…': 'Bir saniye…',
  'Wrong email or password.': 'E-posta ya da şifre yanlış.', 'There is already an account with this email. Sign in instead.': 'Bu e-postayla bir hesap zaten var. Giriş yapın.',
  'Too many tries. Wait a few minutes.': 'Çok fazla deneme. Birkaç dakika bekleyin.', 'Could not reach the sync server. Try again in a moment.': 'Eşitleme sunucusuna ulaşılamadı. Birazdan yeniden deneyin.',
  'Use at least 10 characters. A few words are easy to remember.': 'En az 10 karakter kullanın. Birkaç kelime akılda kolay kalır.',
  'Sign out? Your day stays on this device, but stops syncing.': 'Çıkış yapılsın mı? Gününüz bu cihazda kalır ama eşitleme durur.',
  'Password changed. Your other devices need to sign in again.': 'Şifre değişti. Diğer cihazlarınızda yeniden giriş yapın.', 'Account deleted. Your day is still on this device.': 'Hesap silindi. Gününüz hâlâ bu cihazda.',
  'Repeat': 'Tekrarla', 'Replace': 'Değiştir', 'Repeat on': 'Tekrar günleri', 'Save': 'Kaydet', 'Edit': 'Düzenle', 'Pick at least one day': 'En az bir gün seçin', 'Use a time like 14:30': '14:30 gibi bir saat yazın',
  'Tap a task and switch on Repeat to make it a habit.': "Bir göreve dokunup Tekrarla'yı açın, alışkanlık olsun.",
  'Help me start and stop work': 'İşe başlamama ve bitirmeme yardım et', 'Work starts': 'İş başlangıcı', 'Work ends': 'İş bitişi', 'Workdays': 'İş günleri',
  "On workdays: a push if you haven't started, and a look back at the end with what's done and what's left.": 'İş günlerinde: başlamadıysanız küçük bir hatırlatma, gün sonunda da yapılanlar ve kalanlar.',
  'Ready to start? Pick one thing and begin.': 'Başlamaya hazır mısın? Bir şey seç ve başla.', 'Workday over. Look back, and plan tomorrow.': 'İş günü bitti. Günü gözden geçir, yarını planla.', 'Move to tomorrow': 'Yarına taşı',
  'Focus paused.': 'Odak duraklatıldı.', 'Focus paused. Open Lumina to go on.': "Odak duraklatıldı. Sürdürmek için Lumina'yı açın.",
  'Open Lumina so your reminders keep coming.': "Hatırlatmaların sürmesi için Lumina'yı açın.",
  'While Lumina is closed': 'Lumina kapalıyken', 'At most every 30 min': "En fazla 30 dk'da bir", 'At most every hour': 'En fazla saatte bir',
  'At most every 2 hours': 'En fazla 2 saatte bir', 'Not on this phone': 'Bu telefonda gösterme',
  'Reminders that come close together arrive as one quiet notification.': 'Birbirine yakın hatırlatmalar tek, sessiz bir bildirimde gelir.',
  'Warm night light on': 'Gece ışığı açık', 'Turn on Night light': 'Gece ışığını aç', 'Past bedtime. Time to sleep.': 'Yatma saati geçti. Uyku vakti.', 'Sleep timer stopped': 'Uyku zamanlayıcısı durdu',
  'Reminders back on': 'Hatırlatmalar yeniden açık', 'Reminders paused for 1 hour': 'Hatırlatmalar 1 saat duraklatıldı',
  'Away from the PC': 'Bilgisayardan uzakta', 'Away from the screen': 'Ekrandan uzakta', 'Focus lock paused for 5 min': 'Odak kilidi 5 dk duraklatıldı',
  'goes to sleep': 'uyku moduna geçecek', 'shuts down': 'kapanacak', 'locks': 'kilitlenecek',
  'the PC sleeps': 'bilgisayar uyur', 'the PC shuts down': 'bilgisayar kapanır', 'the PC locks': 'bilgisayar kilitlenir', 'you get a reminder': 'bir hatırlatma alırsınız',
  // adder
  'Add a task, alarm or timer': 'Görev, alarm ya da zamanlayıcı ekle', 'Add (N)': 'Ekle (N)', 'Add something': 'Bir şey ekle',
  'What? e.g. Call mom': 'Ne? ör. Annemi ara', 'What': 'Ne', '14:30 or 20m': '14:30 ya da 20dk', 'Phone notifications are off: nothing will ring while Lumina is closed.': 'Telefon bildirimleri kapalı: Lumina kapalıyken hiçbir şey çalmaz.', 'Open settings': 'Ayarları aç', 'No time set: use the time box.': 'Saat ayarlanmadı: saat kutusunu kullanın.', 'Time (14:30) or timer length (20m)': 'Saat (14:30) ya da süre (20dk)',
  'Quick timers': 'Hızlı zamanlayıcılar', 'Day': 'Gün', 'Pick a day': 'Gün seçin', 'Every day': 'Her gün', 'Alarm sound': 'Alarm sesi', 'Add': 'Ekle',
  'Use a time like 14:30 or a length like 20m': '14:30 gibi bir saat ya da 20dk gibi bir süre yazın', 'Give it a name': 'Bir ad verin',
  'Name it, then add a time (14:30) or a timer length (20m).': 'Bir ad verin, sonra saat (14:30) ya da süre (20dk) ekleyin.',
  'with alarm': 'alarmlı', 'already passed': 'saati geçti', 'Heads-up before tasks': 'Görevlerden önce ön uyarı',
  'At the time': 'Tam saatinde', 'No heads-up': 'Ön uyarı yok', 'When it starts': 'Başladığında', '1 h before': '1 sa önce',
  // week
  'focus': 'odak', 'sessions': 'seans', 'breaks': 'mola', 'Focus this week': 'Bu hafta odak', 'Habits': 'Alışkanlıklar', 'last 7 days': 'son 7 gün',
  'done': 'yapıldı', 'not done': 'yapılmadı', 
  // settings
  'minutes': 'dakika', 'min': 'dk', 'Long break every (0 = never)': 'Kaç seansta bir uzun mola (0 = hiç)',
  'Long break every N sessions, 0 for never': 'Kaç seansta bir uzun mola, hiç için 0',
  'Keep going: start the next focus or break on its own': 'Devam et: sıradaki odak ya da mola kendiliğinden başlasın',
  'My day': 'Günüm', 'Wake up': 'Uyanış', 'Meals': 'Öğünler', 'Meals a day (0 = none)': 'Günde öğün (0 = yok)',
  'Cook-or-order nudge, min before (0 = off)': 'Yemek yap ya da sipariş ver hatırlatması, kaç dk önce (0 = kapalı)',
  'Each meal gets its own reminder. Rename them, change the time, or remove one with ×.': 'Her öğünün kendi hatırlatması var. Adını ve saatini değiştirin ya da × ile kaldırın.',
  'Reminders': 'Hatırlatmalar', 'tick the ones you want': 'istediklerinizi işaretleyin', 'New reminder': 'Yeni hatırlatma',
  'Reminder text': 'Hatırlatma metni', 'Every N minutes': 'Kaç dakikada bir', 'Add reminder': 'Hatırlatma ekle', 'Delete reminder': 'Hatırlatmayı sil', 'Meal name': 'Öğün adı',
  'Focus lock': 'Odak kilidi', 'Cover everything else during focus': 'Odak sırasında diğer her şeyin üstünü kapat', 'Not during calendar meetings': 'Takvim toplantılarında değil',
  'Add at least one app or tab below; until then nothing is locked.': 'Aşağıya en az bir uygulama ya da sekme ekleyin; o zamana kadar hiçbir şey kilitlenmez.',
  'App or tab, e.g. chrome, code, github': 'Uygulama ya da sekme, ör. chrome, code, github', 'App name or word from a tab title': 'Uygulama adı ya da sekme başlığından bir kelime',
  'Allow it': 'İzin ver', 'Pick from open windows': 'Açık pencerelerden seç', '+ app': '+ uygulama', '+ tab': '+ sekme', 'No open windows found.': 'Açık pencere bulunamadı.',
  'An app name (chrome, code) allows the whole app. A word from a tab\'s title (github, docs) allows only those tabs, so other Chrome tabs get covered. The taskbar and Start never lock, and the cover always lets you pause.':
    'Bir uygulama adı (chrome, code) uygulamanın tamamına izin verir. Sekme başlığından bir kelime (github, docs) yalnızca o sekmelere izin verir, diğer Chrome sekmeleri kapanır. Görev çubuğu ve Başlat hiç kilitlenmez, kapak her zaman duraklatmanıza izin verir.',
  'Calendars': 'Takvimler', 'Name (optional), e.g. Work': 'Ad (isteğe bağlı), ör. İş', 'Calendar': 'Takvim', 'Calendar name': 'Takvim adı', 'Calendar link, or email for a public one': 'Takvim bağlantısı ya da herkese açıksa e-postası',
  'Calendar link': 'Takvim bağlantısı', 'Add calendar': 'Takvim ekle', 'Sync now': 'Şimdi eşitle', 'Import a file (.ics or .zip)': 'Dosya içe aktar (.ics ya da .zip)',
  'Name': 'Ad', 'Heads-up': 'Ön uyarı', 'Show on the timeline': 'Zaman çizelgesinde göster', 'Hidden from the timeline': 'Zaman çizelgesinde gizli',
  'Sample calendar': 'Örnek takvim', 'Imported file': 'İçe aktarılan dosya', 'Not synced yet': 'Henüz eşitlenmedi', 'No calendars yet': 'Henüz takvim yok', 'Syncing…': 'Eşitleniyor…',
  'Bring back the events you removed from Lumina': "Lumina'dan kaldırdığınız etkinlikleri geri getir",
  'Could not load. Check the link or your connection.': 'Yüklenemedi. Bağlantıyı ya da internetinizi kontrol edin.',
  'This link opens a web page, not a calendar. Copy the iCal address instead.': 'Bu bağlantı takvim değil, bir web sayfası açıyor. Bunun yerine iCal adresini kopyalayın.',
  'This link no longer works. It may have been reset or made private; copy it again.': 'Bu bağlantı artık çalışmıyor. Sıfırlanmış ya da gizlenmiş olabilir; yeniden kopyalayın.',
  "This calendar isn't public. Use its secret iCal address, or import an export file.": 'Bu takvim herkese açık değil. Gizli iCal adresini kullanın ya da dışa aktarma dosyasını içe aktarın.',
  'This is not a web link.': 'Bu bir web bağlantısı değil.', 'Could not load. Check your connection.': 'Yüklenemedi. İnternetinizi kontrol edin.',
  'Calendar links sync in the desktop and phone apps. In a browser, import a file instead.': 'Takvim bağlantıları masaüstü ve telefon uygulamasında eşitlenir. Tarayıcıda bunun yerine dosya içe aktarın.',
  'Not saved: storage is full. Remove an imported calendar or old meeting notes.': 'Kaydedilemedi: depo dolu. İçe aktarılan bir takvimi ya da eski toplantı notlarını silin.',
  'Save a copy of your data': 'Verilerinin yedeğini indir', 'Restore from a copy': 'Yedekten geri yükle',
  'That is not a Lumina copy. Nothing was changed.': 'Bu bir Lumina yedeği değil. Hiçbir şey değişmedi.',
  'Replace everything here with the copy? If you sync, your other devices get it too.': 'Buradaki her şey yedekle değiştirilsin mi? Eşitleme açıksa diğer cihazların da güncellenir.',
  'Larger text': 'Daha büyük yazı',
  'That is not a web link. Paste the iCal address that starts with https://': 'Bu bir web bağlantısı değil. https:// ile başlayan iCal adresini yapıştırın.',
  'No calendar found in that file.': 'Bu dosyada takvim bulunamadı.', 'That file is too big to keep. Export one calendar at a time.': 'Bu dosya saklamak için çok büyük. Takvimleri tek tek dışa aktarın.',
  'Evening': 'Akşam', 'Screen-time nudge after': 'Ekran süresi uyarısı, şu kadar sonra', 'Screen-time nudge after, minutes': 'Ekran süresi uyarısı, dakika',
  'Warm night light from': 'Sıcak gece ışığı, başlangıç', 'Night light time': 'Gece ışığı saati', 'Night light uses': 'Gece ışığı için',
  "Lumina's warm tint": "Lumina'nın sıcak tonu", 'Windows Night light': 'Windows Gece ışığı', 'Both': 'İkisi de',
  'Shut down PC at': 'Bilgisayarı kapat, saat', 'Shutdown time': 'Kapanma saati', 'Nudge me to sleep after bedtime': 'Yatma saatinden sonra uyumamı hatırlat',
  'Sleep timer': 'Uyku zamanlayıcısı', 'the moon button': 'ay düğmesi', 'After': 'Süre', 'Sleep timer length, minutes': 'Uyku zamanlayıcısı süresi, dakika', 'Then': 'Sonra',
  'Sleep the PC': 'Bilgisayarı uyut', 'Shut down the PC': 'Bilgisayarı kapat', 'Lock the PC': 'Bilgisayarı kilitle', 'Only remind me': 'Sadece hatırlat',
  'App': 'Uygulama', 'Alerts': 'Uyarılar', 'Pop-up + sound': 'Açılır uyarı + ses', 'Sound only': 'Sadece ses', 'Sounds': 'Sesler', 'Volume': 'Ses düzeyi',
  'Sound volume': 'Ses düzeyi', 'Theme': 'Tema', 'Light': 'Açık', 'Dark': 'Koyu', 'Start with Windows': 'Windows ile başlat',
  'About Lumina': 'Lumina hakkında', 'Updates': 'Güncellemeler', 'Developer': 'Geliştirici', 'Download': 'İndir',
  'Lumina on GitHub': "GitHub'da Lumina", 'All versions and what changed': 'Tüm sürümler ve değişiklikler', 'Red Olive Studio on GitHub': "GitHub'da Red Olive Studio", 'Language': 'Dil', 'Automatic': 'Otomatik', 'Start my day': 'Günüme başla',
  // settings sections, short labels and the "i" explanations
  'timer lengths': 'süreler', 'wake-up, bedtime, task heads-up': 'uyanış, yatma saati, görev ön uyarısı', 'how many, when': 'kaç tane, ne zaman',
  'water, posture, eyes, a walk': 'su, duruş, göz, yürüyüş', 'only your work apps during focus': 'odak sırasında sadece iş uygulamalarınız',
  'Google, Outlook, or a file': 'Google, Outlook ya da dosya', 'night light, screen time, bedtime': 'gece ışığı, ekran süresi, yatma saati',
  'where the small pill sits': 'küçük hap nerede dursun', 'alerts, sound, theme, language': 'uyarılar, ses, tema, dil',
  'Focus, minutes': 'Odak, dakika', 'Break, minutes': 'Mola, dakika', 'Long break, minutes': 'Uzun mola, dakika',
  'Long break every': 'Uzun mola sıklığı', 'Keep going': 'Kendiliğinden devam et', 'Meals a day': 'Günde öğün', 'Cook-or-order': 'Yemek ya da sipariş',
  "Turn on the ones you want and set how often. They pause while you're away from the screen.": 'İstediklerinizi açın ve sıklığını seçin. Ekrandan uzaktayken duraklarlar.',
  '15 min earlier': '15 dk erken', '15 min later': '15 dk geç', 'Color': 'Renk', 'Violet': 'Mor', 'Teal': 'Camgöbeği', 'Rose': 'Gül', 'Blue': 'Mavi', 'Amber': 'Kehribar', 'Green': 'Yeşil',
  'Where do I find the link?': 'Bağlantıyı nerede bulurum?', 'Warmth': 'Sıcaklık', 'Night light warmth': 'Gece ışığı sıcaklığı', 'Dim': 'Karartma', 'Dim the screen': 'Ekranı karart',
  'Screen-time nudge': 'Ekran süresi uyarısı', 'Corner widget': 'Köşe widget\'ı', 'Corner widget position': 'Köşe widget\'ının yeri',
  'Top left': 'Sol üst', 'Top middle': 'Orta üst', 'Top right': 'Sağ üst', 'Bottom left': 'Sol alt', 'Bottom middle': 'Orta alt', 'Bottom right': 'Sağ alt', 'Taskbar': 'Görev çubuğu',
  "Minimize Lumina and a small pill shows the timer and what's next. Pick a spot, or put it on the taskbar so it never covers your work. Dragged, it snaps to these spots; pushed against the left or right edge it shrinks to a small square with the minutes.":
    'Lumina\'yı küçültünce küçük bir hap zamanlayıcıyı ve sıradakini gösterir. Bir yer seçin ya da işinizin üstünü hiç kapatmasın diye görev çubuğuna koyun. Sürükleyince bu noktalara mıknatıs gibi yapışır; sol ya da sağ kenara itince dakikaları gösteren küçük bir kareye dönüşür.',
  'Google Calendar': 'Google Takvim', 'Also add it to Google Calendar': 'Google Takvim\'e de ekle',
  'After this many focus sessions you get a long break instead of a short one. 0 keeps only short breaks.': 'Bu kadar odak seansından sonra kısa mola yerine uzun mola gelir. 0 yalnızca kısa molalar demektir.',
  'When a focus or a break ends, the next one starts by itself, so the timer runs all day.': 'Bir odak ya da mola bitince sıradaki kendiliğinden başlar, zamanlayıcı gün boyu döner.',
  'Your day runs from wake-up to the next wake-up, so 00:30 still counts as tonight. Body reminders only come between wake-up and bedtime.': 'Gününüz uyanıştan bir sonraki uyanışa kadar sürer, yani 00:30 hâlâ bu gece sayılır. Beden hatırlatmaları yalnızca uyanış ile yatma saati arasında gelir.',
  'A short alert this long before a task, besides the alert at its time. You can also pick it for each task when you add it.': 'Görevin saatindeki uyarıya ek olarak bu kadar önce kısa bir uyarı. Görev eklerken her görev için ayrıca seçebilirsiniz.',
  'A nudge this many minutes before each meal, to start cooking or order in time. 0 turns it off.': 'Yemeğe zamanında başlamanız ya da sipariş vermeniz için her öğünden bu kadar dakika önce bir hatırlatma. 0 kapatır.',
  "While focus runs, any app or tab that isn't on your list gets covered until you switch back. The taskbar and Start never lock, and the cover always lets you pause.": 'Odak sürerken listenizde olmayan her uygulama ya da sekmenin üstü, geri dönene kadar kapanır. Görev çubuğu ve Başlat hiç kilitlenmez, kapak her zaman duraklatmanıza izin verir.',
  "An app name (chrome, code) allows the whole app. A word from a tab's title (github, docs) allows only those tabs, so other Chrome tabs get covered.": 'Bir uygulama adı (chrome, code) uygulamanın tamamına izin verir. Sekme başlığından bir kelime (github, docs) yalnızca o sekmelere izin verir, diğer Chrome sekmelerinin üstü kapanır.',
  "Lumina's tint lays a warm layer over every screen and can also dim it. Windows Night light changes the display colors itself.": "Lumina'nın tonu her ekranın üstüne sıcak bir katman koyar ve ekranı karartabilir de. Windows Gece ışığı ekran renklerini doğrudan değiştirir.",
  'Darkens the screen beyond its lowest brightness. While you move the slider you see it for a few seconds.': 'Ekranı en düşük parlaklığının da altına karartır. Kaydırıcıyı oynatınca birkaç saniye görürsünüz.',
  'After this long at the screen without a break, a nudge to look away.': 'Mola vermeden bu kadar süre ekran başında kalınca uzağa bakmanız için bir uyarı.',
  'The moon button at the top starts it, for example for a movie. You get a warning 5 minutes and 1 minute before, each with Cancel.': 'Üstteki ay düğmesi başlatır, örneğin film için. 5 dakika ve 1 dakika önce Vazgeç düğmeli bir uyarı gelir.',
  'A warning 5 minutes and 1 minute before, each with Cancel. Apps with unsaved work still ask to save first.': '5 dakika ve 1 dakika önce Vazgeç düğmeli bir uyarı gelir. Kaydedilmemiş işi olan uygulamalar yine önce kaydetmeyi sorar.',
  // meeting notes
  'Notes': 'Notlar', 'Close': 'Kapat', 'Meeting notes': 'Toplantı notları', 'Hide notes': 'Notları gizle', 'Copy': 'Kopyala', 'Copied': 'Kopyalandı', 'Delete': 'Sil',
  'Write your notes here.': 'Notlarınızı buraya yazın.', 'I already have an account': 'Zaten hesabım var', 'not planned': 'planlı değil', 'Alert': 'Uyarı',
  // focus lock cover and corner widget
  'Back to your focus': 'Odağınıza dönün', 'Switch to an allowed app from the taskbar and this goes away.': 'Görev çubuğundan izin verilen bir uygulamaya geçin, bu ekran kaybolur.',
  'Allow 5 min': '5 dk izin ver', 'Switch between focus and break': 'Odak ile mola arasında geç', 'Start or pause': 'Başlat ya da duraklat',
  'Open Lumina': "Lumina'yı aç", 'Pause': 'Duraklat',
  // default data: reminders, meals, the sample habit
  'Drink water': 'Su iç', 'Sit tall': 'Dik otur', 'Stand and walk': 'Kalk, biraz yürü', 'Look far for 20 s': '20 sn uzağa bak',
  'Stretch neck and wrists': 'Boyun ve bilek esnet', 'Three slow breaths': 'Üç yavaş nefes', 'Fresh air': 'Temiz hava al',
  'Save and commit': 'Kaydet, commit et', 'Check messages': 'Mesajlara bak', 'Vitamins and pills': 'Vitamin ve ilaç',
  'Breakfast': 'Kahvaltı', 'Lunch': 'Öğle yemeği', 'Dinner': 'Akşam yemeği', 'Morning snack': 'Kuşluk atıştırması', 'Afternoon snack': 'İkindi atıştırması', 'Snack': 'Atıştırma',
};

const PATTERNS = [
  [/^This device has the day of (.+)\. Replace it with the day of (.+)\?$/, 'Bu cihazda $1 hesabının günü var. $2 hesabının günüyle değiştirilsin mi?'],
  [/^Ready to start\? First up: (.+)$/, 'Başlamaya hazır mısın? İlk sırada: $1'], [/^Workday over: (.+) focus, (\d+) done, (\d+) left\.$/, 'İş günü bitti: $1 odak, $2 yapıldı, $3 kaldı.'],
  [/^Moved to tomorrow: (\d+)$/, 'Yarına taşındı: $1'], [/^Changed: (.+)$/, 'Değiştirildi: $1'], [/^Edit (.+)$/, 'Düzenle: $1'], [/^Focus on (.+)$/, 'Odaklan: $1'], [/^Focus: (.+)$/, 'Odak: $1'],
  [/^since (.+)$/, '$1 gününden beri'], [/^(\d+) in a row$/, 'üst üste $1'], [/^(.+) focus$/, '$1 odak'],
  [/^Synced (\d\d:\d\d)$/, '$1 eşitlendi'],
  [/^Done: (.+)$/, 'Yapıldı: $1'], [/^Not done: (.+)$/, 'Yapılmadı: $1'], [/^Removed: (.+)$/, 'Kaldırıldı: $1'], [/^Restored: (.+)$/, 'Geri getirildi: $1'],
  [/^Added: (.+)$/, 'Eklendi: $1'], [/^Timer ended: (.+)$/, 'Zamanlayıcı bitti: $1'], [/^Timer cancelled: (.+)$/, 'Zamanlayıcı iptal edildi: $1'],
  [/^Timer: (.+), (\S+)$/, 'Zamanlayıcı: $1, $2'], [/^Turned off: (.+)$/, 'Kapatıldı: $1'], [/^Locked: (.+)$/, 'Kilitlendi: $1'],
  [/^Always allowed: (.+)$/, 'Her zaman izinli: $1'], [/^Notes: (.+)$/, 'Notlar: $1'],
  [/^Sleep timer: in (\S+(?: \d\dm)?) (.+)$/, 'Uyku zamanlayıcısı: $1 sonra $2'], [/^Sleep timer: (.+) left$/, 'Uyku zamanlayıcısı: $1 kaldı'],
  [/^Sleep timer: (.+)$/, 'Uyku zamanlayıcısı: $1'],
  [/^Stop the sleep timer\? (.+) left\.$/, 'Uyku zamanlayıcısı durdurulsun mu? $1 kaldı.'],
  [/^Start the sleep timer\? In (\S+(?: \d\dm)?) (.+)\.$/, 'Uyku zamanlayıcısı başlasın mı? $1 sonra $2.'],
  [/^(.+)\. PC (goes to sleep|shuts down|locks) in (\d+) min\.$/, '$1. Bilgisayar $3 dk sonra $2.'],
  [/^(.+) ended$/, '$1 bitti'], [/^(.+) is done$/, '$1 bitti'],
  [/^Cook or order (.+)$/, 'Yemek yap ya da sipariş ver: $1'],
  [/^(.+) starts now$/, '$1 şimdi başlıyor'], [/^(.+) at (\d\d:\d\d)$/, 'Saat $2: $1'],
  [/^(.+) on screen\. Look away\.$/, '$1 ekrandasın. Uzağa bak.'],
  [/^(\d+)m$/, '$1dk'], [/^(\d+)h$/, '$1sa'], [/^in (\d+) min$/, '$1 dk sonra'], [/^in (.+)$/, '$1 sonra'],
  [/^happening now, until (.+)$/, 'şu an sürüyor · bitiş $1'], [/^until (\d\d:\d\d)$/, 'bitiş $1'], [/^until (\d\d:\d\d) · (.+)$/, 'bitiş $1 · $2'],
  [/^now · (.+) so far$/, 'şimdi · şu ana kadar $1'], [/^every (\d+) min$/, "$1 dk'da bir"],
  [/^(\d+) min before$/, '$1 dk önce'], [/^(\d+) min before (.+)$/, '$1 dk önce · $2'], [/^(\d+) min heads-up$/, '$1 dk ön uyarı'],
  [/^(.+) left$/, '$1 kaldı'], [/^(\d+)-day streak$/, '$1 günlük seri'], [/^(\d+) days$/, '$1 gün'],
  [/^Done, start counting again: (.+)$/, 'Yapıldı, yeniden saymaya başla: $1'],
  [/^Repeats every day\. Click to stop: (.+)$/, 'Her gün tekrarlanır. Durdurmak için tıklayın: $1'], [/^Repeat every day: (.+)$/, 'Her gün tekrarla: $1'],
  [/^Remove from Lumina \(stays in your calendar\): (.+)$/, "Lumina'dan kaldır (takviminizde kalır): $1"],
  [/^Turn off \(back on in Settings\): (.+)$/, "Kapat (Ayarlar'dan yeniden açılır): $1"], [/^Cancel timer: (.+)$/, 'Zamanlayıcıyı iptal et: $1'],
  [/^Skip today: (.+)$/, 'Bugün atla: $1'], [/^Remove (.+)$/, 'Kaldır: $1'], [/^Join (.+)$/, 'Katıl: $1'],
  [/^(\d+) done today$/, 'Bugün $1 yapıldı'], [/^Restore (\d+) removed$/, 'Kaldırılan $1 etkinliği geri getir'],
  [/^Restored (\d+) events? from (.+)$/, '$2: $1 etkinlik geri getirildi'], [/^Heads-up for (.+)$/, 'Ön uyarı: $1'],
  [/^Color of (.+)$/, 'Renk: $1'], [/^Name of (.+)$/, 'Ad: $1'], [/^Time of (.+)$/, 'Saat: $1'],
  [/^Synced (\d\d:\d\d) · (\d+) events this week$/, '$1 eşitlendi · bu hafta $2 etkinlik'], [/^(.+) · (\d+) events? this week$/, '$1 · bu hafta $2 etkinlik'],
  [/^Lumina (\S+) is out$/, 'Lumina $1 çıktı'], [/^Imported (\d+) calendars?$/, '$1 takvim içe aktarıldı'],
  [/^Reminders paused until (\d\d:\d\d)\. Click to resume$/, 'Hatırlatmalar duraklatıldı (bitiş $1). Sürdürmek için tıklayın'],
  [/^(\d+) min · Lumina(.*)$/, '$1 dk · Lumina$2'], [/^(.+) focus · (\d+) sessions? · (\d+) breaks?$/, '$1 odak · $2 seans · $3 mola'],
  [/^(.+): (\S+(?: \d\dm)?) timer, ends (\d\d:\d\d)(.*)$/, '$1: $2 zamanlayıcı, bitiş $3$4'], [/^\(for (\d+) o'clock, type (.+)\)$/, '(saat $1 için $2 yazın)'],
  [/^Allow all of (.+)$/, 'Tümüne izin ver: $1'], [/^Allow only: (.+)$/, 'Sadece buna izin ver: $1'], [/^Always allow (.+)$/, 'Her zaman izin ver: $1'],
  [/^(.+): (done|not done)$/, '$1: $2'], [/^(.+): (.+) focus$/, '$1: $2 odak'], [/^(Today|Tomorrow|Yesterday)(:| ·) (.+)$/, '$1$2 $3'],
];
