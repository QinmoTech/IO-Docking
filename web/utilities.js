'use strict';
(() => {
  const {crc32, download} = dockTools;
  const toHex = bytes => Array.from(bytes,i2cHex).join('');
  const fromHex = hex => Uint8Array.from(hex.match(/../g) || [],pair => parseInt(pair,16));
  const spaced = hex => (hex.match(/../g) || []).join(' ');
  function checksum(bytes, algo) {
    if (algo === 2) return crc32(bytes).toUpperCase();
    if (algo === 4) return i2cHex(bytes.reduce((v,b) => v+b,0));
    if (algo === 5) return i2cHex(bytes.reduce((v,b) => v^b,0));
    let crc = algo === 3 ? 0 : 0xffff;
    for (const byte of bytes) {
      crc ^= algo === 1 ? byte << 8 : byte;
      for (let i = 0; i < 8; i++) {
        if (algo === 0) crc = (crc >>> 1) ^ (crc & 1 ? 0xa001 : 0);
        else if (algo === 1) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
        else crc = ((crc << 1) ^ (crc & 0x80 ? 7 : 0)) & 0xff;
      }
    }
    return algo === 3 ? i2cHex(crc) : i2cHex(crc >> 8)+i2cHex(crc);
  }
  const order = (code, algo) => algo === 0 ? code.slice(2)+code.slice(0,2) : code;
  function frame(n, hex) {
    const algo = [null,0,4,5][$(`u${n}crc`).selectedIndex];
    return algo === null ? hex : hex + order(checksum(fromHex(hex),algo),algo);
  }
  function calculate() {
    const source = $('kitBytes').value, algo = $('kitAlgo').selectedIndex;
    try {
      if (source.length > 65536) throw Error('最多输入 65,536 个字符');
      const bytes = $('kitInput').selectedIndex ? encoder.encode(source) : fromHex(hexBytes(source));
      const code = checksum(bytes,algo);
      $('kitResult').textContent = `${bytes.length} B · 0x${code}`;
      $('kitFrame').value = spaced(toHex(bytes)+order(code,algo));
    } catch (error) {
      $('kitResult').textContent = error.message;
      $('kitFrame').value = '';
    }
    $('kitUart1').disabled = $('kitUart2').disabled = !$('kitFrame').value;
  }
  $('kitInput').onchange = $('kitAlgo').onchange = $('kitBytes').oninput = calculate;
  calculate();

  const word = new DataView(new ArrayBuffer(4));
  const bits = [];
  function displayWord() {
    const unsigned = word.getUint32(0);
    $('wordHex').value = unsigned.toString(16).padStart(8,'0').toUpperCase();
    $('wordDec').value = unsigned;
    $('wordInt').value = word.getInt32(0);
    $('wordFloat').value = word.getFloat32(0);
    const bytes = new Uint8Array(word.buffer);
    $('wordOrder').textContent = `大端 ${spaced(toHex(bytes))} · 小端 ${spaced(toHex(bytes.slice().reverse()))}`;
    bits.forEach((button,i) => {
      const on = unsigned >>> i & 1;
      button.setAttribute('aria-pressed',!!on);
      button.innerHTML = `<small>${i}</small>${on}`;
    });
  }
  for (let i = 31; i >= 0; i--) {
    const btn = bits[i] = document.createElement('button');
    btn.dataset.local = '';
    btn.setAttribute('aria-label',`切换 bit ${i}`);
    btn.onclick = () => { word.setUint32(0,word.getUint32(0) ^ 1 << i); displayWord(); };
    $('bitGrid').append(btn);
  }
  for (const id of ['wordHex','wordDec','wordInt','wordFloat']) {
    $(id).onchange = () => {
      const s = $(id).value.trim(), n = Number(s);
      if (id === 'wordHex' && /^(0x)?[\da-f]{1,8}$/i.test(s)) word.setUint32(0,parseInt(s,16));
      else if (id === 'wordDec' && /^\d+$/.test(s) && n < 2**32) word.setUint32(0,n);
      else if (id === 'wordInt' && /^-?\d+$/.test(s) && n >= -(2**31) && n < 2**31) word.setInt32(0,n);
      else if (id === 'wordFloat' && s && (Number.isFinite(Math.fround(n)) || /^(NaN|[+-]?Infinity)$/.test(s))) word.setFloat32(0,n);
      else toast('请检查数值格式及 32 位范围','error');
      displayWord();
    };
  }
  $('wordSwap').onclick = () => {word.setUint32(0,word.getUint32(0,true));displayWord();};
  $('wordReset').onclick = () => {word.setUint32(0,0);displayWord();};
  $('wordHex').onchange();

  const timers = new Map();
  function cancel(n) {
    clearTimeout(timers.get(n)?.timer);
    timers.delete(n);
    const btn = $(`u${n}repeat`);
    btn.classList.remove('coral');
    btn.textContent = '定时发送';
    for (const key of ['tx','kind','ms','crc','end']) $(`u${n}${key}`).disabled = false;
  }
  function periodic(n) {
    if (timers.has(n)) return cancel(n);
    const ms = numberValue(`u${n}ms`), kind = $(`u${n}kind`).value;
    const run = {count:0};
    timers.set(n,run);
    const btn = $(`u${n}repeat`);
    btn.classList.add('coral');
    btn.textContent = '停止发送';
    for (const key of ['tx','kind','ms','crc','end']) $(`u${n}${key}`).disabled = true;
    async function send() {
      if (timers.get(n) !== run) return;
      try {
        const start = performance.now();
        await uartTx(n,kind);
        if (timers.get(n) !== run) return;
        btn.textContent = `停止 · ${++run.count}`;
        run.timer = setTimeout(send,Math.max(0,ms-(performance.now()-start)));
      } catch (e) {
        if (timers.get(n) === run) { cancel(n); toast(e.message,'error'); }
      }
    }
    void send();
  }
  function filter(id,row) {
    if (!/^u[12]log$/.test(id)) return;
    const query = $(id.slice(0,2)+'filter').value.trim().toLowerCase();
    row.hidden = !row.textContent.toLowerCase().includes(query);
  }
  for (const n of [1,2]) {
    const el = key => $(`u${n}${key}`), log = el('log');
    el('repeat').onclick = () => { if (el('ms').reportValidity()) periodic(n); };
    el('ms').required = true;
    el('filter').oninput = () => { for (const row of log.children) filter(log.id,row); };
    el('clear').onclick = () => log.replaceChildren();
    el('export').onclick = () => {
      const lines = Array.from(log.children).filter(row => !row.hidden && !row.classList.contains('dim')).map(row => row.textContent);
      if (lines.length) download(`USART${n}.txt`,lines.join('\r\n'));
      else toast('没有匹配的日志');
    };
    $('kitUart'+n).onclick = () => {
      if (timers.has(n)) return toast('请先停止定时发送','error');
      if (el('tx').value && !confirm(`替换 USART${n} 的发送内容？`)) return;
      el('tx').value = $('kitFrame').value;
      el('crc').selectedIndex = 0;
      el('kind').value = 'hex';
      $('serialPort').value = n;
      dockBench.go('uart');
      el('tx').focus();
      toast('已填入完整报文，点击「发送 HEX」发送');
    };
  }
  function cancelAll() { for (const n of timers.keys()) cancel(n); }
  $('tabs').addEventListener('click', () => { if (!$('tab-uart').classList.contains('active')) cancelAll(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAll(); });
  window.addEventListener('pagehide',cancelAll);

  const examples = new Map([
    ['ADC 与温度',$('pySource').value],
    ['UART 收发',`from iodock import UART
from time import sleep_ms

port = UART(1, 115200)
port.write('Hello IO Dock\\r\\n')
sleep_ms(100)
print(port.read(64))`],
    ['I²C 扫描',`from iodock import I2C

bus = I2C(100)
for address in bus.scan():
    print(hex(address))`],
    ['SPI 交换',`from iodock import SPI

bus = SPI(1000000, mode=0)
print(bus.transfer(b'\\x55\\xaa'))`],
    ['1 Hz 方波',`from iodock import PWM
from time import sleep

wave = PWM(1)
wave.start(1)
try:
    sleep(5)
finally:
    wave.stop()`]
  ]);
  const library = $('pyLibrary'), store = 'iodock.localScripts';
  let scripts = new Map();
  try { scripts = new Map(JSON.parse(lsGet(store,'[]'))); } catch { toast('本地脚本库读取失败','error'); }
  function listScripts(selected) {
    library.replaceChildren();
    for (const name of examples.keys()) library.add(new Option(`示例 · ${name}`,'demo:'+name));
    for (const name of scripts.keys()) library.add(new Option(`本地 · ${name}`,'user:'+name));
    if (selected) library.value = 'user:'+selected;
    library.onchange();
  }
  function save(next, selected) {
    if (!lsSet(store,JSON.stringify([...next]))) return toast('浏览器存储空间不足或未启用','error');
    scripts = next;
    listScripts(selected);
  }
  library.onchange = () => { $('pyRemoveLocal').disabled = !library.value.startsWith('user:'); };
  $('pyLoadLocal').onclick = () => {
    const local = library.value.startsWith('user:');
    const code = (local ? scripts : examples).get(library.value.slice(5));
    if ($('pySource').value === code || !confirm('用所选脚本替换当前编辑内容？')) return;
    $('pySource').value = code;
    $('pySource').dispatchEvent(new Event('input'));
    if (!local && /import (UART|I2C|SPI)/.test(code) && device && !device.py_bus) toast('总线示例需工具版 0.4 或更高版本');
  };
  $('pyStoreLocal').onclick = () => {
    const name = prompt('保存在当前浏览器，输入脚本名称',library.value.slice(5))?.trim();
    if (!name) return;
    if (scripts.has(name) && !confirm(`覆盖本地脚本 ${name}？`)) return;
    save(new Map(scripts).set(name,$('pySource').value),name);
  };
  $('pyRemoveLocal').onclick = () => {
    const name = library.value.slice(5);
    if (!confirm(`删除本地脚本 ${name}？`)) return;
    const next = new Map(scripts);
    next.delete(name);
    save(next);
  };
  listScripts();
  window.dockUtilities = {frame,filter,checksum,fromHex,spaced,order,connection:ready => { if (!ready) cancelAll(); }};
})();
