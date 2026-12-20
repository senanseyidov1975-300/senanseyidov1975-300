// Minecraft AFK bot (mineflayer) - yüngül və stabil
// İşə salmaq: node --max-old-space-size=128 bot.js

const mineflayer = require('mineflayer')

// ==================== AYARLAR ====================
const CONFIG = {
  server: {
    // 'ip' və ya 'ip:port'. Port yazmasan 25565 olur.
    address: 'kenanLogaming.aternos.me:26505',
    version: '1.21.4',          // sunucunun gerçek sürümü
  },
  account: {
    username: 'AFK_Bot',        // 3-16 simvol: hərf, rəqəm, _
    auth: 'offline',            // premium hesab üçün: 'microsoft'
    password: undefined,        // yalnız premium üçün
  },
  // Server /register və /login istəyirsə (AuthMe) true et
  authme: {
    enabled: false,
    password: 'Bot12345Parol',
  },
  // Chat komandaları (!status, !say, !stop) yalnız bu oyunçudan qəbul olunur.
  // Boş qoysan komandalar söndürülür.
  owner: '',
  antiAfk: {
    lookEveryMs: 25000,         // baxış + qol yelləmə
    jumpEveryMs: 180000,        // tullanma
    walkEnabled: true,          // ara-sıra təhlükəsiz bir addım gəzir
    walkEveryMs: 30000,
    walkRadius: 4,              // başlanğıc nöqtədən maksimum uzaqlıq (blok)
  },
  autoEat: true,                // aclıq azalanda envanterdəki yeməyi yeyir
  reconnect: {
    baseMs: 3000,               // 3s, 6s, 12s ... maksimuma qədər
    maxMs: 30000,
  },
  connectTimeoutMs: 30000,      // bu müddətdə serverə girə bilməsə bağlayıb yenidən cəhd edir
  watchdogMs: 120000,           // bu müddət serverdən heç nə gəlməsə yenidən qoşulur
  maxRssMb: 300,                // RAM bundan çox olsa proses bağlanır (panel yenidən başladar)
  statusEveryMs: 600000,        // 10 dəqiqədən bir status log
  http: {
    enabled: true,              // Render/hostinq port tələb edir
    port: process.env.PORT || 3000,
  },
}
// =================================================

let bot = null
let retry = 0
let timers = []
let connTimer = null
let reconnecting = false
let stopping = false
let online = false
let eating = false
let lastAuthAt = 0
let lastChatAt = 0
let lastServerSignal = Date.now()
let pendingWait = 0 // kick səbəbindən gələn əlavə gözləmə
const startedAt = Date.now()

const log = (...a) => console.log(new Date().toISOString(), ...a)

// ---------- köməkçi funksiyalar ----------

function clearTimers() {
  timers.forEach(clearInterval)
  timers = []
}

function clearConnTimer() {
  if (connTimer) clearTimeout(connTimer)
  connTimer = null
}

// Hər timer xəta versə də botu çökdürmür
function every(ms, fn, needEntity = true) {
  timers.push(
    setInterval(() => {
      try {
        if (bot && (!needEntity || bot.entity)) fn()
      } catch (e) {
        log('timer xəta:', e.message)
      }
    }, ms)
  )
}

// Chat spam olmasın, uzun mesaj kəsilsin
function say(msg) {
  const now = Date.now()
  if (!bot || now - lastChatAt < 1500) return
  lastChatAt = now
  try {
    bot.chat(String(msg).slice(0, 250))
  } catch (e) {
    log('chat xəta:', e.message)
  }
}

// Kick səbəbinə görə nə etməli
function classifyKick(text) {
  if (/banned/i.test(text)) return { fatal: true, hint: 'Bot bu serverdən banlanıb, yenidən qoşulmayacaq.' }
  if (/throttl|too fast|rapid|too many/i.test(text)) return { wait: 60000, hint: 'Çox tez qoşulduğuna görə gözləyir.' }
  if (/already|duplicate|another location/i.test(text)) return { wait: 30000, hint: 'Eyni adlı oyunçu artıq daxildədir.' }
  if (/white-?list/i.test(text)) return { wait: 120000, hint: 'Botun adı whitelist-ə əlavə olunmalıdır.' }
  if (/online.?mode|authenticat|premium|verify|session/i.test(text)) {
    return { wait: 120000, hint: 'Server cracked (offline) girişə icazə vermir. Aternos Options-da Cracked aç.' }
  }
  if (/offline|starting|not started|loading|queue|maintenance/i.test(text)) {
    return { wait: 20000, hint: 'Server hələ oflayn/açılır.' }
  }
  return {}
}

function scheduleReconnect() {
  if (reconnecting || stopping) return
  reconnecting = true
  online = false
  clearTimers()
  clearConnTimer()
  const backoff = Math.min(CONFIG.reconnect.baseMs * 2 ** retry, CONFIG.reconnect.maxMs)
  const delay = Math.max(backoff, pendingWait)
  pendingWait = 0
  retry++
  log(`Yenidən qoşulma ${(delay / 1000).toFixed(0)}s sonra... (cəhd ${retry})`)
  setTimeout(() => {
    reconnecting = false
    start()
  }, delay)
}

// ---------- bot davranışları ----------

async function eatIfNeeded() {
  if (!CONFIG.autoEat || eating || !bot || !bot.entity || bot.food > 14) return
  const food = bot.inventory.items().find((i) => bot.registry.foods[i.type])
  if (!food) return
  eating = true
  try {
    await bot.equip(food, 'hand')
    await bot.consume()
  } catch (e) {
    log('yemək xətası:', e.message)
  } finally {
    eating = false
  }
}

function handleAuthMe(msg) {
  if (!CONFIG.authme.enabled) return
  const now = Date.now()
  if (now - lastAuthAt < 4000) return
  const pw = CONFIG.authme.password
  if (/\/register/i.test(msg)) {
    lastAuthAt = now
    say(`/register ${pw} ${pw}`)
    log('AuthMe: register göndərildi')
  } else if (/\/login/i.test(msg)) {
    lastAuthAt = now
    say(`/login ${pw}`)
    log('AuthMe: login göndərildi')
  }
}

function handleOwnerCommand(username, message) {
  if (!CONFIG.owner || username !== CONFIG.owner) return
  if (!message.startsWith('!')) return
  const [cmd, ...rest] = message.slice(1).split(' ')
  if (cmd === 'status') {
    const p = bot.entity ? bot.entity.position : null
    const pos = p ? `${p.x.toFixed(0)} ${p.y.toFixed(0)} ${p.z.toFixed(0)}` : '?'
    say(`HP ${bot.health | 0}, aclıq ${bot.food | 0}, yer: ${pos}`)
  } else if (cmd === 'say' && rest.length) {
    say(rest.join(' '))
  } else if (cmd === 'stop') {
    shutdown('owner komandası')
  }
}

const DANGER = /lava|water|fire|magma|cactus|web|powder_snow|berry|campfire|bubble/

// Ayaq altı bərk və təhlükəsiz olmalıdır
const isSafeFloor = (b) => b && b.boundingBox === 'block' && !DANGER.test(b.name)
// Ayaq və baş yeri boş olmalıdır (su, lava, tor yox)
const isFree = (b) => b && b.boundingBox === 'empty' && !DANGER.test(b.name)

// Təhlükəsizdirsə, qısa bir addım atır; deyilsə bu dəfə getmir
function safeStep(home) {
  const p = bot.entity.position
  let yaw = Math.random() * Math.PI * 2

  // Başlanğıc nöqtədən çox uzaqlaşıbsa, geri dönür
  const hx = home.x - p.x
  const hz = home.z - p.z
  if (Math.hypot(hx, hz) > CONFIG.antiAfk.walkRadius) yaw = Math.atan2(-hx, -hz)

  const ahead = p.offset(-Math.sin(yaw) * 1.2, 0, -Math.cos(yaw) * 1.2).floored()
  const floor = bot.blockAt(ahead.offset(0, -1, 0))
  const feet = bot.blockAt(ahead)
  const head = bot.blockAt(ahead.offset(0, 1, 0))
  if (!isSafeFloor(floor) || !isFree(feet) || !isFree(head)) return

  bot.look(yaw, 0, true)
  bot.setControlState('forward', true)
  setTimeout(() => {
    if (bot) bot.setControlState('forward', false)
  }, 700)
}

// ---------- qoşulma ----------

function start() {
  if (stopping) return
  log('Qoşulur...', `${CONFIG.server.host}:${CONFIG.server.port}`)

  const me = mineflayer.createBot({
    host: CONFIG.server.host,
    port: CONFIG.server.port,
    version: CONFIG.server.version,
    username: CONFIG.account.username,
    auth: CONFIG.account.auth,
    password: CONFIG.account.password,
    viewDistance: 'tiny',        // RAM/CPU qənaəti
    checkTimeoutInterval: 60000, // zəif CPU-da yalançı timeout olmasın
    hideErrors: true,
  })
  bot = me
  lastServerSignal = Date.now()

  // Köhnə botun gec gələn hadisələri yeni botu qarışdırmasın
  const on = (ev, fn) => me.on(ev, (...a) => bot === me && fn(...a))

  // Serverə girə bilməsə (donub qalsa) bağlayıb yenidən cəhd edir
  clearConnTimer()
  connTimer = setTimeout(() => {
    if (bot === me && !online) {
      log('Qoşulma vaxtı bitdi, yenidən cəhd edilir.')
      try {
        me.end('connect timeout')
      } catch (_) {}
    }
  }, CONFIG.connectTimeoutMs)

  on('spawn', () => {
    retry = 0
    online = true
    lastServerSignal = Date.now()
    clearConnTimer()
    clearTimers() // ölüb dirilmədə və ya dünya dəyişəndə timerlər təkrarlanmasın
    log('Serverdə spawn oldu.')

    every(CONFIG.antiAfk.lookEveryMs, () => {
      bot.look(Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.6, true)
      bot.swingArm('right')
    })

    every(CONFIG.antiAfk.jumpEveryMs, () => {
      bot.setControlState('jump', true)
      setTimeout(() => bot && bot.setControlState('jump', false), 300)
    })

    if (CONFIG.antiAfk.walkEnabled) {
      const home = bot.entity.position.clone()
      every(CONFIG.antiAfk.walkEveryMs, () => safeStep(home))
    }

    // Server uzun müddət heç nə göndərmirsə, bağlantı ölüdür
    every(
      30000,
      () => {
        if (Date.now() - lastServerSignal > CONFIG.watchdogMs) {
          log('Serverdən siqnal gəlmir, yenidən qoşulur.')
          bot.end('watchdog')
        }
      },
      false
    )

    every(
      CONFIG.statusEveryMs,
      () => {
        const rssMb = process.memoryUsage().rss / 1048576
        log(`Status: HP ${bot.health | 0}, aclıq ${bot.food | 0}, RAM ${rssMb.toFixed(0)}MB`)
        if (rssMb > CONFIG.maxRssMb) {
          log('RAM limiti aşıldı, proses yenidən başladılır.')
          process.exit(1)
        }
      },
      false
    )
  })

  on('time', () => {
    lastServerSignal = Date.now()
  })
  on('health', () => {
    lastServerSignal = Date.now()
    eatIfNeeded()
  })
  on('death', () => log('Öldü, avtomatik dirilir.'))
  on('messagestr', (msg) => handleAuthMe(msg))
  on('chat', (username, message) => handleOwnerCommand(username, message))

  on('kicked', (reason) => {
    const text = typeof reason === 'string' ? reason : JSON.stringify(reason)
    log('Kick:', text)
    const k = classifyKick(text)
    if (k.hint) log('İpucu:', k.hint)
    if (k.fatal) {
      stopping = true
      clearTimers()
      clearConnTimer()
      return
    }
    if (k.wait) pendingWait = k.wait
  })

  on('error', (err) => log('Xəta:', err.code || err.message))

  me.once('end', (reason) => {
    if (bot !== me) return
    log('Bağlantı kəsildi:', reason)
    scheduleReconnect()
  })
}

function shutdown(why) {
  if (stopping && !bot) return
  stopping = true
  log('Bağlanır:', why)
  clearTimers()
  clearConnTimer()
  try {
    if (bot) bot.quit()
  } catch (_) {}
  setTimeout(() => process.exit(0), 500)
}

// ---------- başlanğıc ----------

// 'ip' və ya 'ip:port' -> { host, port }
function parseAddress(addr) {
  const m = String(addr).trim().match(/^(.+?)(?::(\d{1,5}))?$/)
  return { host: m[1], port: m[2] ? Number(m[2]) : 25565 }
}

function askAddress() {
  return new Promise((resolve) => {
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout })
    rl.question('Server IP (ip və ya ip:port): ', (a) => {
      rl.close()
      resolve(a)
    })
  })
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 18) {
    log('Node.js 18 və ya daha yeni versiya lazımdır. Hazırkı:', process.versions.node)
    process.exit(1)
  }
  if (!/^[A-Za-z0-9_]{3,16}$/.test(CONFIG.account.username)) {
    log('Bot adı yanlışdır (3-16 simvol: hərf, rəqəm, _):', CONFIG.account.username)
    process.exit(1)
  }

  let addr = process.env.MC_ADDRESS || CONFIG.server.address
  if (!addr || addr === 'BURAYA_IP_YAZ') {
    if (!process.stdin.isTTY) {
      log('IP yazılmayıb. bot.js içində server.address yerini doldur.')
      process.exit(1)
    }
    addr = await askAddress()
  }
  Object.assign(CONFIG.server, parseAddress(addr))
  if (process.env.MC_VERSION) CONFIG.server.version = process.env.MC_VERSION

  if (CONFIG.http.enabled) {
    require('http')
      .createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ online, retry, uptimeSec: Math.floor((Date.now() - startedAt) / 1000) }))
      })
      .listen(CONFIG.http.port, '0.0.0.0', () => log('HTTP port açıq:', CONFIG.http.port))
  }

  start()
}

// Heç bir gözlənilməz xəta botu söndürməsin
process.on('uncaughtException', (e) => log('uncaught:', e.message))
process.on('unhandledRejection', (e) => log('unhandled:', e && e.message))
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

main()
