// 닌텐도 스위치 2 조이콘(Joy-Con 2)을 Web Bluetooth로 연결해 게임 iframe에 넘긴다.
// 스위치 2 조이콘은 표준 블루투스 게임패드가 아니라 맥과 크롬이 스스로 인식하지 못한다.
// 통신 규칙 참고: github.com/ndeadly/switch2_controller_research,
//   github.com/Matheusnugas/Joy2Cloud (MIT), github.com/OZORDI/JoyCon2Mac (MIT, 진동 패킷)
// 게임으로 보내는 메시지: { type: 'joycon2', pad: { id, axes, buttons } | null } (Gamepad API 표준 배열)
// 게임에서 받는 메시지: { type: 'joycon2-rumble', ms, k }
(() => {
  const SERVICE = 'ab7de9be-89fe-49ad-828f-118f09df7fd0', INPUT = 'ab7de9be-89fe-49ad-828f-118f09df7fd2';
  const COMMAND = '649d4ac9-8eb7-4e6c-af44-1ea54fe5f005', RESPONSE = 'c765a961-d9d8-4d36-a20a-5315b111836a';
  const ONLY_L = 'cc1bbbb5-7354-4d32-a716-a81cb241a32a', ONLY_R = 'd5a9e01e-2ffc-4cca-b20c-8b67142bf442';   // 왼쪽·오른쪽에만 있는 특성
  const RUMBLE = { L: '289326cb-a471-485d-a8f4-240c14f18241', R: 'fa19b0fb-cd1f-46a7-84a1-bbb09e00c149' };
  const STICK_CAL = 0x130a8, DEFAULT_CAL = { cx: 2048, cy: 2048, px: 1450, py: 1450, nx: 1450, ny: 1450 };
  // 입력 보고서 4~7바이트의 버튼 비트
  const B = { Y: 0, X: 1, B: 2, A: 3, SR_R: 4, SL_R: 5, R: 6, ZR: 7, MINUS: 8, PLUS: 9, RS: 10, LS: 11, DOWN: 16, UP: 17, RIGHT: 18, LEFT: 19, SR_L: 20, SL_L: 21, L: 22, ZL: 23 };

  const $ = (id) => document.getElementById(id), sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const frame = $('game-iframe'), modal = $('joycon-modal'), logEl = $('joycon-log'), NAME = { L: '왼쪽', R: '오른쪽' };
  const isMac = /Mac/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform);
  const con = { L: null, R: null };
  let pairing = false, paused = false;   // paused: 사용자가 직접 끊으면 자동 연결을 쉰다

  // 응답 없는 기기에서 영원히 기다리지 않도록 단계마다 시간을 제한한다
  const within = (p, ms, step) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(Object.assign(new Error(step), { name: 'TimeoutError' })), ms); })]).finally(() => clearTimeout(t)); };
  const u12 = (b, o) => [b[o] | (b[o + 1] & 15) << 8, b[o + 1] >> 4 | b[o + 2] << 4];
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  const log = (t, bad) => { logEl.textContent = t; logEl.classList.toggle('bad', !!bad); };

  function render() {
    for (const s of ['L', 'R']) {
      const c = con[s], el = $('joycon-' + s);
      el.className = 'joycon-side' + (c ? c.on ? ' on' : ' wait' : ''); el.querySelector('b').textContent = c ? c.on ? '연결됨' : '다시 연결 중…' : '없음';
    }
    const n = ['L', 'R'].filter(s => con[s] && con[s].on).length;
    $('joycon-btn').classList.toggle('on', n > 0); $('joycon-pair').textContent = pairing ? '연결 중…' : n === 1 ? '나머지 한 개 연결' : '조이콘 연결';
    $('joycon-pair').classList.toggle('hidden', n === 2); $('joycon-pair').disabled = pairing; $('joycon-off').classList.toggle('hidden', !con.L && !con.R);
  }

  // 두 조이콘의 상태를 게임패드 하나로 합친다
  function makePad() {
    const l = con.L && con.L.on ? con.L : null, r = con.R && con.R.on ? con.R : null; if (!l && !r) return null;
    const on = (c, k) => !!c && !!(c.bits >>> B[k] & 1);
    if (l && r) {
      const list = [[r, 'B'], [r, 'A'], [r, 'Y'], [r, 'X'], [l, 'L'], [r, 'R'], [l, 'ZL'], [r, 'ZR'], [l, 'MINUS'], [r, 'PLUS'], [l, 'LS'], [r, 'RS'], [l, 'UP'], [l, 'DOWN'], [l, 'LEFT'], [l, 'RIGHT']];
      return { id: 'Joy-Con 2 (L+R)', axes: [l.x, l.y, r.x, r.y], buttons: list.map(([c, k]) => on(c, k)) };
    }
    // 한 개만 있으면 SL·SR이 위로 가게 가로로 잡은 것으로 본다 (순서: 아래, 오른쪽, 왼쪽, 위, SL, SR)
    const c = l || r, keys = l ? ['LEFT', 'DOWN', 'UP', 'RIGHT', 'SL_L', 'SR_L'] : ['A', 'X', 'B', 'Y', 'SL_R', 'SR_R'], b = keys.map(k => on(c, k));
    b[6] = b[7] = b[8] = false; b[9] = on(c, l ? 'MINUS' : 'PLUS');
    return { id: `Joy-Con 2 (${l ? 'L' : 'R'})`, axes: l ? [c.y, -c.x] : [-c.y, c.x], buttons: b };
  }
  function send() { if (frame.contentWindow && frame.getAttribute('src')) frame.contentWindow.postMessage({ type: 'joycon2', pad: makePad() }, '*'); }

  function onInput(c, dv) {
    if (con[c.side] !== c || dv.byteLength < 16) return;
    const b = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength), [x, y] = u12(b, c.side === 'L' ? 10 : 13), k = c.cal;
    const before = c.bits; c.bits = dv.getUint32(4, true);
    if (x || y) {
      const dx = x - k.cx, dy = y - k.cy; c.x = clamp(dx / (dx > 0 ? k.px : k.nx) / 0.93); c.y = clamp(-dy / (dy > 0 ? k.py : k.ny) / 0.93);   // 조이콘은 위가 +, Gamepad API는 아래가 +
    }
    if (!modal.classList.contains('hidden')) { $('joycon-' + c.side).querySelector('i').style.transform = `translate(${c.x * 14}px, ${c.y * 14}px)`; if (c.bits !== before) $('joycon-' + c.side).classList.toggle('press', (c.bits & 0xffffff) !== 0); }
    tickRumble(c); send();
  }
  async function write(c, ch, bytes) {
    if (!ch || c.busy) return; c.busy = true;
    try { if (ch.writeValueWithoutResponse) await ch.writeValueWithoutResponse(bytes); else await ch.writeValue(bytes); } catch (_) { /* 불빛·진동은 실패해도 계속 */ } finally { c.busy = false; }
  }
  // 공장에서 저장한 스틱 중심과 끝 값을 읽는다
  async function readCal(c) {
    const got = new Promise(r => { c.onFlash = r; setTimeout(() => r(null), 1500); });
    await write(c, c.cmd, new Uint8Array([2, 0x91, 1, 4, 0, 8, 0, 0, 9, 0x7e, 0, 0, STICK_CAL & 255, STICK_CAL >> 8 & 255, STICK_CAL >> 16 & 255, 0]));
    const d = await got; if (!d) return; const [cx, cy] = u12(d, 0), [px, py] = u12(d, 3), [nx, ny] = u12(d, 6);
    if ([cx, cy].every(v => v > 1400 && v < 2700) && [px, py, nx, ny].every(v => v > 700 && v < 2048)) c.cal = { cx, cy, px, py, nx, ny };
  }
  function rumblePacket(k, n) {
    const p = new Uint8Array(42); if (k <= 0) return p;
    const amp = BigInt(Math.round(64 + Math.pow(Math.min(1, k), 0.6) * 704)), v = amp << 30n | 512n << 20n | amp << 10n | 512n;
    for (const o of [1, 17]) { p[o] = 0x50 | n & 15; for (let i = 0; i < 5; i++) p[o + 1 + i] = Number(v >> BigInt(8 * i) & 255n); }
    return p;
  }
  function tickRumble(c) {
    const now = performance.now(), active = now < c.shakeUntil; if (!c.rumble || c.busy || (!active && !c.shaking) || now - c.shakeAt < 30) return;
    c.shakeAt = now; c.shaking = active; write(c, c.rumble, rumblePacket(active ? c.shakePower : 0, c.shakeNo++));
  }

  async function setup(device, old, wait = 12000) {
    const c = old || { device, side: null, on: false, bits: 0, x: 0, y: 0, cal: DEFAULT_CAL, busy: false, shakeUntil: 0, shakePower: 0, shakeAt: 0, shakeNo: 0, shaking: false };
    const server = await within(device.gatt.connect(), wait, '1단계: 기기 접속'), service = await within(server.getPrimaryService(SERVICE), 8000, '2단계: 조이콘 확인'), char = (id) => within(service.getCharacteristic(id), 5000, '').catch(() => null);
    if (!c.side) c.side = await char(ONLY_L) ? 'L' : await char(ONLY_R) ? 'R' : con.L ? 'R' : 'L';
    const input = await within(service.getCharacteristic(INPUT), 5000, '3단계: 입력 찾기'), response = await char(RESPONSE); c.cmd = await char(COMMAND); c.rumble = await char(RUMBLE[c.side]);
    if (con[c.side] && con[c.side] !== c) drop(con[c.side]);
    con[c.side] = c;
    input.addEventListener('characteristicvaluechanged', c.inputFn || (c.inputFn = (e) => onInput(c, e.target.value)));
    if (response) {
      response.addEventListener('characteristicvaluechanged', c.respFn || (c.respFn = (e) => { const v = e.target.value, u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength); if (u[0] === 2 && u[3] === 4 && u.length >= 25 && c.onFlash) c.onFlash(u.slice(16)); }));
      await within(response.startNotifications(), 5000, '').catch(() => {});
    }
    if (!c.goneFn) device.addEventListener('gattserverdisconnected', c.goneFn = () => onGone(c));
    await within(input.startNotifications(), 8000, '4단계: 입력 받기'); c.on = true; render();
    await sleep(120); await readCal(c);
    await write(c, c.cmd, new Uint8Array([9, 0x91, 1, 7, 0, 8, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]));   // 첫 번째 불 켜기
    await sleep(60); await write(c, c.cmd, new Uint8Array([10, 0x91, 1, 2, 0, 4, 0, 0, 3, 0, 0, 0]));   // 연결 진동
    return c;
  }
  async function onGone(c) {
    if (con[c.side] !== c) return;
    c.on = false; c.bits = c.x = c.y = 0; render(); send(); if (c.retrying) return; c.retrying = true;
    for (let i = 0; i < 30 && con[c.side] === c && !c.on; i++) { await sleep(3000); if (con[c.side] !== c) break; try { await setup(c.device, c); } catch (_) { /* 잠든 조이콘이 깨어나길 기다린다 */ } }
    c.retrying = false; if (!c.on && con[c.side] === c) { con[c.side] = null; render(); send(); }
  }
  function drop(c) { if (con[c.side] === c) con[c.side] = null; c.on = false; try { c.device.gatt.disconnect(); } catch (_) { /* 이미 끊김 */ } }

  async function pair() {
    if (pairing) return;
    if (!navigator.bluetooth) { log('이 브라우저는 조이콘 2를 연결할 수 없어요. 구글 크롬에서 열어 주세요.', true); return; }
    let device;
    try {
      // 맥 크롬은 제조사 정보를 주지 않아 닌텐도 기기만 거를 수 없다. 그래서 전부 보여 준다.
      device = await navigator.bluetooth.requestDevice(isMac ? { acceptAllDevices: true, optionalServices: [SERVICE] } : { filters: [{ manufacturerData: [{ companyIdentifier: 0x0553 }] }], optionalServices: [SERVICE] });
    } catch (e) {
      if (e.name === 'NotFoundError' && /cancel/i.test(e.message)) log('연결을 취소했어요.'); else log(`블루투스를 쓸 수 없어요. 맥 설정에서 블루투스와 크롬의 블루투스 권한을 확인해 주세요. (${e.message})`, true);
      return;
    }
    while (busy.has(device.id)) await sleep(200);   // 마침 저절로 연결하던 중이면 끝날 때까지 기다린다
    if (['L', 'R'].some(s => con[s] && con[s].on && con[s].device.id === device.id)) { log('이미 연결된 조이콘이에요.'); return; }
    pairing = true; paused = false; render(); log('연결하고 있어요…');
    try {
      const c = await setup(device, ['L', 'R'].map(s => con[s]).find(x => x && x.device.id === device.id));
      log(con.L && con.R ? '둘 다 연결됐어요! 표창 시뮬레이터를 켜 보세요.' : `${NAME[c.side]} 조이콘이 연결됐어요. 이제 ${NAME[c.side === 'L' ? 'R' : 'L']} 조이콘도 연결해 주세요.`);
    } catch (e) {
      const other = e.name === 'NotFoundError'; log(e.name === 'TimeoutError' ? `고른 기기가 대답하지 않아요 (${e.message}). 조이콘이 아닌 기기일 수 있어요. 조이콘 불이 깜빡이는지 보고 다른 줄을 골라 보세요.` : other ? '고른 기기는 조이콘 2가 아니에요. 목록에서 다른 것을 골라 보세요.' : `연결하지 못했어요. 동그란 버튼을 다시 길게 누르고 해 보세요. (${e.message})`, true);
      giveUp(device);
    }
    pairing = false; render(); send(); remember();
  }
  // 연결하다 만 기기를 정리한다
  function giveUp(device) {
    for (const s of ['L', 'R']) if (con[s] && con[s].device === device && !con[s].on) con[s] = null;
    if (!['L', 'R'].some(s => con[s] && con[s].device === device)) try { device.gatt.disconnect(); } catch (_) { /* 이미 끊김 */ }
  }

  // 자동 연결: 전에 허락한 조이콘이 신호를 보내면 목록 없이 바로 연결한다.
  // 크롬 설정(chrome://flags/#enable-web-bluetooth-new-permissions-backend)을 켜야 getDevices가 생긴다.
  const known = new Map(), skip = new Map(), busy = new Set(), canAuto = !!(navigator.bluetooth && navigator.bluetooth.getDevices);
  async function remember() {
    if (!canAuto) return;
    try { for (const d of await navigator.bluetooth.getDevices()) if (!known.has(d.id) && d.watchAdvertisements) { known.set(d.id, d); d.addEventListener('advertisementreceived', () => { heardAt = performance.now(); autoConnect(d); }); } } catch (_) { /* 권한 없음 */ }
    watch(); autoHelp();
  }
  // 창이 가려지거나 포커스를 잃으면 크롬이 감시를 멈추므로 주기적으로 다시 건다
  // 감시 중이라고 나오면서도 신호를 못 받는 일이 있어, 한동안 조용하면 껐다가 다시 켠다
  let heardAt = 0, watchAt = 0, stop = null;
  function watch(fresh) {
    const now = performance.now(), idle = [...known.values()].filter(d => !(d.gatt && d.gatt.connected));
    if (paused || pairing || busy.size || !idle.length || !document.hasFocus()) return;
    if (stop && (fresh || now - Math.max(heardAt, watchAt) > 8000)) { stop.abort(); stop = null; setTimeout(watch, 300); return; }
    if (!stop) { stop = new AbortController(); watchAt = now; }
    for (const d of idle) if (!d.watchingAdvertisements) d.watchAdvertisements({ signal: stop.signal }).catch(() => {});
  }
  async function autoConnect(d) {
    if (pairing || paused || busy.has(d.id) || performance.now() < (skip.get(d.id) || 0) || ['L', 'R'].some(s => con[s] && con[s].device.id === d.id)) return;
    busy.add(d.id); log('저장된 조이콘을 찾았어요. 연결하고 있어요…');   // 한쪽이 멈춰도 다른 쪽은 연결되게 따로 잠근다
    try { const c = await setup(d, null, 5000); log(con.L && con.R ? '둘 다 연결됐어요!' : `${NAME[c.side]} 조이콘이 저절로 연결됐어요.`); } catch (e) {
      skip.set(d.id, e.name === 'NotFoundError' ? Infinity : performance.now() + 500); giveUp(d); log(`아직 연결하지 못했어요. 계속 찾고 있으니 동그란 버튼을 다시 길게 눌러 보세요. (${e.message})`, true);   // 조이콘이 아닌 기기는 다시 시도하지 않는다
    }
    busy.delete(d.id); render(); send();
  }
  function autoHelp() {
    $('joycon-auto').innerHTML = !navigator.bluetooth ? '' : !canAuto ? '<b>다음부터 저절로 연결하려면:</b> 크롬 주소창에 <code>chrome://flags/#enable-web-bluetooth-new-permissions-backend</code> 를 붙여 넣고 <b>Enabled</b>로 바꾼 뒤 크롬을 다시 시작하세요.'
      : known.size ? `<b>자동 연결 켜짐</b> · 기억한 기기 ${known.size}개. 조이콘의 동그란 버튼만 길게 누르면 저절로 연결돼요. 두 개를 같이 눌러도 돼요.` : '<b>자동 연결 켜짐</b> · 이번 한 번만 목록에서 고르면 다음부터는 저절로 연결돼요.';
  }
  if (canAuto) { setInterval(() => watch(), 2000); addEventListener('focus', () => watch(true)); }

  $('joycon-btn').addEventListener('click', () => { $('joycon-btn').blur(); modal.classList.remove('hidden'); render(); if (!navigator.bluetooth) log('이 브라우저는 조이콘 2를 연결할 수 없어요. 구글 크롬에서 열어 주세요.', true); });
  $('joycon-close').addEventListener('click', () => modal.classList.add('hidden'));
  $('joycon-pair').addEventListener('click', pair);
  $('joycon-off').addEventListener('click', () => { paused = true; ['L', 'R'].forEach(s => con[s] && drop(con[s])); render(); send(); log('연결을 끊었어요.'); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') modal.classList.add('hidden'); });
  addEventListener('message', (e) => { if (e.source === frame.contentWindow && e.data && e.data.type === 'joycon2-rumble') for (const s of ['L', 'R']) if (con[s] && con[s].on) { con[s].shakeUntil = performance.now() + Math.min(2000, +e.data.ms || 0); con[s].shakePower = +e.data.k || 0; } });
  render(); autoHelp(); remember();

  // 크롬 목록에 이름 대신 주소만 나올 때를 위해, 이 컴퓨터에 적어 둔 조이콘 주소를 안내한다.
  // joycon-local.json: { "L": "주소", "R": "주소" } (컴퓨터마다 달라서 git에는 올리지 않는다)
  fetch('joycon-local.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(a => {
    if (!a || (!a.L && !a.R)) return;
    for (const s of ['L', 'R']) if (a[s]) $('joycon-' + s).querySelector('em').textContent = a[s];
    $('joycon-pick').textContent = '아래 버튼을 누르고, 목록에서 아래 칸에 적힌 주소와 같은 줄을 고르세요. "Joy-Con 2"라는 이름으로 나올 수도 있어요.';
  }).catch(() => { /* 저장된 주소 없음 */ });
})();
