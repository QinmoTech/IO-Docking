'use strict';
(() => {
  const colors = ['#52e1bd', '#8dc4ff', '#ffce75', '#c8a8ff', '#ff9d9a', '#80dcee'];
  const local = id => $(id).classList.contains('active');
  const fields = line => Object.fromEntries([...line.matchAll(/(\w+)=(\S*)/g)].map(m => [m[1], m[2]]));
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const text = (id, value) => { $(id).textContent = value; };
  const setStatus = (id, value, error = false) => {
    text(id, value);
    $(id).toggleAttribute('data-error', error);
  };
  function download(name, body, type = 'text/plain') {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([body], {type}));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  function bytesFrom(reply, offset, size) {
    const {hex, offset: start} = fields(reply);
    if (hex === undefined || !/^(?:[0-9a-f]{2})*$/i.test(hex) || hex.length > 384 ||
        (offset !== undefined && (Number(start) !== offset || hex.length !== 2 * size))) {
      throw new Error('分段数据长度或偏移错误，请重新读取');
    }
    return Uint8Array.from(hex.match(/../g) || [], b => parseInt(b, 16));
  }
  function crc32(data) {
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return ((~crc) >>> 0).toString(16).padStart(8, '0');
  }
  function duration(s) {
    const [factor, unit] = s >= 1 ? [1, 's'] : s >= .001 ? [1e3, 'ms'] : s >= .000001 ? [1e6, 'µs'] : [1e9, 'ns'];
    return `${Number((s * factor).toFixed(3))} ${unit}`;
  }
  function frequency(hz) {
    const [factor, unit] = hz >= 1e6 ? [1e6, 'MHz'] : hz >= 1e3 ? [1e3, 'kHz'] : [1, 'Hz'];
    return `${Number((hz / factor).toFixed(4))} ${unit}`;
  }
  let board = null, generation = 0, pollTimer, busy = '', stopCapture = false;
  let py = {}, dap = {}, capture = null, start = 0, span = 0, cursors = [];
  let decoder = new TextDecoder(), lastLog = -1;
  const isScriptRunning = () => py.state === 'RUN';
  const isProbeConnected = () => dap.state === 'SWD';
  const supports = tool => Number(board?.[tool]) > 0;
  function unsupported(tool) {
    if (!board) return '请连接 IO Dock';
    return supports(tool) ? '' : `固件 ${board.fw} 需升级到工具版 0.3.0 或更高版本`;
  }
  function triggerControls() {
    const advanced = !board || supports('la_pre');
    for (const opt of $('laTrigger').options) {
      if (['SHORT_H','SHORT_L','MATCH'].includes(opt.value)) opt.disabled = !advanced;
    }
    if ($('laTrigger').selectedOptions[0].disabled) $('laTrigger').value = 'NOW';
    const kind = $('laTrigger').value;
    if (!advanced || kind === 'NOW') $('laPre').value = '0';
    const pulse = kind.startsWith('SHORT_'), pattern = kind === 'MATCH';
    $('laWidth').parentElement.hidden = !pulse;
    $('laPattern').parentElement.hidden = !pattern;
    $('laPin').parentElement.hidden = pattern || kind === 'NOW';
    $('laTimeout').parentElement.hidden = kind === 'NOW';
    $('laPre').parentElement.hidden = !advanced || kind === 'NOW';
    const history = pulse || pattern || Number($('laPre').value) > 0;
    for (const [id, limit] of [['laRate',1000000],['laDepth',16384]]) {
      for (const opt of $(id).options) opt.disabled = history && Number(opt.value) > limit;
      if (history && Number($(id).value) > limit) $(id).value = limit;
    }
    $('laWidth').max = $('laDepth').value;
    const delay = Number($('laDepth').value) / Number($('laRate').value);
    const extra = pattern ? ' · 1 高、0 低、x 忽略' : pulse ? ` · 脉宽上限 ${duration(Number($('laWidth').value)/Number($('laRate').value))}` : '';
    text('laHint', `下次采集 ${duration(delay)}${extra} · ${history ? '高级触发最高 1 MHz / 16,384 点' : '信号接 IO1–IO6 并共地，采集结束后恢复引脚。'}`);
    $('laPre').disabled = busy === 'la' || !advanced || kind === 'NOW';
    $('laWidth').disabled = $('laPattern').disabled = $('laBaud').disabled = busy === 'la';
  }
  function controls() {
    triggerControls();
    const locked = !!busy || isScriptRunning() || isProbeConnected();
    $('laStart').disabled = !supports('la') || locked;
    $('meterStart').disabled = $('meterLoop').disabled = $('laStart').disabled;
    $('meterRange').disabled = $('meterOpen').disabled = busy === 'la';
    $('meterStop').disabled = busy !== 'la';
    $('pyLoadLocal').disabled = busy === 'py';
    $('laFitPeriods').disabled = $('laImport').disabled = $('laPreset').disabled = $('laProtocol').disabled = busy === 'la';
    $('decodeFields').inert = busy === 'la';
    $('laStop').disabled = !supports('la') || busy !== 'la';
    for (const id of ['laRate','laDepth','laTrigger','laPin','laTimeout']) {
      $(id).disabled = busy === 'la' || (['laPin','laTimeout'].includes(id) && $('laTrigger').value === 'NOW');
    }
    const offline = supports('py') && (board.py_store === '1' || (board.py_store == null && board.flash_mib === '16'));
    const codeLength = encoder.encode($('pySource').value).length;
    const invalid = !codeLength || codeLength > Number(board?.py || 16384);
    text('pySize', `${codeLength.toLocaleString()} / ${Number(board?.py || 16384).toLocaleString()} B`);
    $('pySize').toggleAttribute('data-error', invalid);
    $('pyRun').disabled = !supports('py') || locked || invalid;
    $('pyStop').disabled = !isScriptRunning() || !!busy;
    $('pySource').readOnly = busy === 'py';
    $('pyImport').disabled = busy === 'py';
    $('pySave').disabled = !offline || !py.state || locked || invalid;
    $('pyRead').disabled = !offline || !!busy || !(py.saved > 0);
    $('pyAuto').disabled = $('pyErase').disabled = !offline || locked || !(py.saved > 0);
    text('pyAuto', py.auto === '1' ? '关闭开机运行' : '启用开机运行');
    text('pyStored', !py.state ? '—' : py.saved > 0 ? `${py.saved} B · 开机运行${py.auto === '1' ? '已开启' : '已关闭'}` : '未保存脚本');
    const pyHint = !offline ? '当前板卡仅支持临时运行，请检查 Flash 容量。'
      : py.auto === '1' ? '每次上电都会执行已保存的脚本。'
      : py.saved > 0 ? '点击「启用开机运行」后，板卡上电时会自动执行已保存的脚本。'
      : '先将脚本保存到板卡，再启用开机运行。';
    text('pyHint', unsupported('py') || pyHint);
    $('dapOff').disabled = !isProbeConnected() || !!busy;
    $('dapRefresh').disabled = !supports('dap') || !!busy;
    text('dapHint', unsupported('dap') || '调试器使用独立的 USB 接口。此处可查看会话状态。');
    if (!supports('la')) setStatus('laStatus', unsupported('la'));
    else if (!busy && (isScriptRunning() || isProbeConnected())) {
      setStatus('laStatus', isScriptRunning() ? '请先停止 MicroPython 脚本' : '请先结束 SWD 调试');
    } else if (!busy && !$('laStatus').hasAttribute('data-error') && $('laStatus').textContent.startsWith('请先')) {
      setStatus('laStatus', '就绪');
    }
    if (!busy && (!supports('la') || locked)) setStatus('meterStatus', $('laStatus').textContent);
    else if (!busy && $('meterStatus').textContent.startsWith('请')) setStatus('meterStatus', '就绪');
    if (!supports('py')) setStatus('pyStatus', unsupported('py'));
    if (!supports('dap')) setStatus('dapStatus', unsupported('dap'));
  }
  async function command(line, token) {
    if (token !== generation) throw new Error('连接已更换');
    const reply = checkReply(await sendCommand(line, {quiet:true}));
    if (token !== generation) throw new Error('连接已更换');
    return reply;
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function unpack(reply, offset, count, id) {
    const block = fields(reply);
    if (block.id !== id || Number(block.offset) !== offset || block.data?.length !== count ||
        !/^[a-zA-Z0-9+/]+$/.test(block.data) || crc32(encoder.encode(block.data)) !== block.crc?.toLowerCase()) {
      throw Error('波形分段校验失败，请重新采集');
    }
    return Uint8Array.from(block.data, ch => alphabet.indexOf(ch));
  }
  async function readBlocks(group, size, token, progress, info) {
    const buffer = new Uint8Array(size);
    const packed = group === 'LA' && info?.pack === '1024' && /^\d+$/.test(info.id);
    const step = packed ? 1024 : 192;
    for (let pos = 0; pos < size; pos += step) {
      if (group === 'LA' && stopCapture) return null;
      const count = Math.min(step, size - pos);
      const reply = await command(`${group} ${packed ? 'PACK' : 'READ'} ${pos} ${count}`, token);
      buffer.set(packed ? unpack(reply, pos, count, info.id) : bytesFrom(reply, pos, count), pos);
      progress(Math.round((pos + count) * 100 / size));
    }
    return buffer;
  }
  async function operate(kind, task) {
    if (busy || !board) return;
    const token = generation;
    busy = kind;
    controls();
    try { await task(token); }
    catch (error) {
      if (token === generation) {
        const id = kind === 'stop' ? 'py' : kind;
        const message = kind === 'la' && error.message.includes('E_BUSY')
          ? '请先停止占用 IO 的事件、脉冲、灯带、脚本、序列或调试（E_BUSY）' : error.message;
        setStatus(id + 'Status', message, true);
        if (kind === 'la') setStatus('meterStatus', message, true);
        window.dockBench?.record('错误', message);
        toast(message, 'error');
      }
    } finally {
      if (token === generation) {
        busy = '';
        controls();
        schedule(350);
      }
    }
  }
  const protocol = $('laProtocol');
  const pageSize = 12;
  let frames = [], matches = [], page = 0, selected = null;
  let presetLinked = false, signalNames = [];
  const presets = {
    uart:    [2000000, 16384, 'FALL', 'pin', '接 TX 或 RX，按发送端格式设置串口。'],
    modbus:  [100000, 65536, 'FALL', 'pin', '接收发器逻辑侧，按帧间隔分组并校验 CRC。'],
    i2c:     [5000000, 32768, 'FALL', 'sda', '自动识别 7 位和 10 位地址。读操作最后一个 NACK 表示主机结束读取。'],
    spi:     [10000000, 65536, 'FALL', 'cs', '按外设设置模式和字长。无片选时从首个采样沿分组。'],
    oneWire: [2000000, 65536, 'FALL', 'pin', '标准速率，建议从复位脉冲开始采集。'],
    ws2812:  [24000000, 65536, 'RISE', 'pin', '800 kHz，按 GRB 顺序接收并显示 RGB 色值。'],
    nec:     [100000, 16384, 'FALL', 'pin', '接红外接收头的解调输出，支持扩展地址和重复码。'],
    pwm:     [1000000, 65536, 'NOW', 'pin', '测 1 Hz 请选择 10 kHz、65,536 点。']
  };
  const pinNames = ['pin','sda','scl','sck','mosi','miso','cs'];
  function options() {
    const result = {protocol:protocol.value};
    for (const input of $('decodeFields').querySelectorAll('select,input')) {
      result[input.name] = input.name === 'parity' ? input.value : Number(input.value);
    }
    return result;
  }
  function applyPreset() {
    const o = options();
    if (!o.protocol || busy === 'la') return;
    presetLinked = true;
    let [rate, depth, trigger, signal] = presets[o.protocol];
    if (o.baud) {
      const rates = Array.from($('laRate').options, opt => Number(opt.value));
      rate = rates.find(r => r >= o.baud * 10) || rates.at(-1);
    }
    if (o.inverted || o.activeHigh) trigger = 'RISE';
    if (!o[signal]) trigger = 'NOW';
    $('laPre').value = '0';
    $('laRate').value = rate;
    $('laDepth').value = depth;
    $('laTrigger').value = trigger;
    $('laPin').value = o[signal] || 1;
    controls();
  }
  function configureProtocol() {
    const name = protocol.value, fields = $('decodeFields');
    fields.replaceChildren();
    $('laPreset').hidden = !name;
    $('laBaud').hidden = !['uart','modbus'].includes(name);
    function field(key, title, choices, value) {
      const label = document.createElement('label');
      const input = document.createElement(choices ? 'select' : 'input');
      if (choices) {
        for (const item of choices) {
          const [v, text] = Array.isArray(item) ? item : [item, item];
          input.add(new Option(text, v));
        }
      } else {
        input.type = 'number';
        input.setAttribute('list', 'baudOptions');
        input.min = 1;
        input.max = 6000000;
      }
      input.name = key;
      input.value = value;
      label.append(title, input);
      fields.append(label);
    }
    const pins = colors.map((_, i) => [i + 1, `IO${i + 1}`]);
    const optional = [[0, '无'], ...pins];
    if (name === 'i2c') {
      field('sda','SDA', pins, 1);
      field('scl','SCL', pins, 2);
    } else if (name === 'spi') {
      field('sck','SCLK', pins, 1);
      field('mosi','MOSI', optional, 2);
      field('miso','MISO', optional, 3);
      field('cs','CS', optional, 4);
      field('activeHigh','CS 有效', [[0,'低电平'],[1,'高电平']], 0);
      field('mode','模式', [0,1,2,3], 0);
      field('lsb','位序', [[0,'MSB'],[1,'LSB']], 0);
      field('width','字长', Array.from({length:13}, (_, i) => i + 4), 8);
    } else if (name) field('pin','数据通道', pins, 1);
    if (name === 'uart' || name === 'modbus') {
      field('baud','波特率', null, name === 'uart' ? 115200 : 9600);
      if (name === 'uart') field('bits','数据位', [5,6,7,8], 8);
      field('parity','校验', [['N','无'],['O','奇'],['E','偶']], name === 'uart' ? 'N' : 'E');
      field('stop','停止位', [1,2], 1);
    }
    if (['uart','modbus','nec'].includes(name)) field('inverted','极性', [[0,'正常'],[1,'反相']], 0);
    if (name) applyPreset();
    else presetLinked = false;
    decode(true);
  }
  function decode(syncChannel = false) {
    const o = options();
    frames = [];
    selected = null;
    signalNames = [];
    for (const key of pinNames) {
      if (o[key]) signalNames[o[key] - 1] = key === 'pin' ? 'DATA' : key === 'sck' ? 'SCLK' : key.toUpperCase();
    }
    if (o.protocol === 'spi') $('decodeFields').querySelector('[name=activeHigh]').disabled = !o.cs;
    $('decodeErrors').checked = false;
    $('decodeSearch').value = '';
    setStatus('decodeHint', '');
    if (o.protocol) {
      if (syncChannel) $('laMeasure').value = o.pin || o.scl || o.sck;
      measure();
      try {
        if ('baud' in o && (!Number.isInteger(o.baud) || o.baud <= 0 || o.baud > 6000000)) throw Error('波特率范围为 1–6,000,000');
        frames = DockDecode.analyse(capture, o);
        if (!capture) text('decodeHint', presets[o.protocol][4]);
        else if (!frames.length) setStatus('decodeHint', '未找到完整信号，请检查接线、通道和采样窗口。' + presets[o.protocol][4], true);
        else text('decodeHint', '点击下方结果定位波形，修改解码参数可重新分析本次采集。');
      } catch (error) { setStatus('decodeHint', error.message, true); }
    }
    window.dockReview?.update('digital');
    if (o.protocol === 'pwm' && window.dockReview?.checking(o.pin)) {
      const errors = dockReview.periodErrors();
      for (const frame of frames) if (errors.has(frame.start)) frame.error = '周期超差';
    }
    $('decodePanel').hidden = !frames.length;
    filterResults();
    draw();
  }
  function filterResults() {
    const query = $('decodeSearch').value.trim().toLowerCase();
    const errors = $('decodeErrors').checked;
    matches = frames.filter(f => (!errors || f.error) && (!query || `${f.type} ${f.value} ${f.error || '正常'}`.toLowerCase().includes(query)));
    const count = frames.reduce((n, f) => n + Number(!!f.error), 0);
    text('decodeCount', `${matches.length} / ${frames.length} 条 · ${count} 条异常`);
    $('decodeCsv').disabled = !matches.length;
    showPage(0);
  }
  function showPage(index) {
    page = index;
    const total = Math.ceil(matches.length / pageSize);
    $('decodePages').hidden = total < 2;
    $('decodePrev').disabled = page === 0;
    $('decodeNext').disabled = page + 1 >= total;
    text('decodePage', `${page + 1} / ${total}`);
    const rows = $('decodeRows');
    rows.replaceChildren();
    if (!matches.length) rows.textContent = '没有符合筛选条件的记录';
    for (const f of matches.slice(page * pageSize, (page + 1) * pageSize)) {
      const button = document.createElement('button');
      button.className = 'decode-row' + (f.error ? ' warning' : '');
      button.dataset.local = '';
      button.setAttribute('aria-pressed', f === selected);
      for (const value of [duration(f.start / capture.rate), f.type, f.value, f.error || '正常']) {
        const cell = document.createElement('span');
        cell.textContent = value;
        button.append(cell);
      }
      button.onclick = () => {
        selected = f;
        rows.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', false);
        button.setAttribute('aria-pressed', true);
        const size = Math.max(32, (f.end - f.start) * 2.5);
        view(size, (f.start + f.end - size) / 2);
        $('traces').scrollIntoView({block:'nearest'});
      };
      rows.append(button);
    }
  }
  function exportResults() {
    const csv = ['protocol,start_sample,end_exclusive,start_s,end_s,type,value,error'];
    for (const f of matches) {
      const values = [protocol.value, f.start, f.end, (f.start / capture.rate).toFixed(10), (f.end / capture.rate).toFixed(10), f.type, f.value, f.error];
      csv.push(values.map(v => `"${String(v).replaceAll('"','""')}"`).join(','));
    }
    download(`iodock-${protocol.value}.csv`, '\ufeff' + csv.join('\r\n') + '\r\n', 'text/csv;charset=utf-8');
  }
  function drawFrames(ctx, left, width, height) {
    const x = sample => Math.max(left, Math.min(left + width, left + (sample - start) * width / span));
    if (selected) {
      ctx.fillStyle = '#72dfcd23';
      ctx.fillRect(x(selected.start), 28, x(selected.end) - x(selected.start), height - 40);
    }
    ctx.fillStyle = '#cde3e9';
    ctx.fillText('解码', 14, 40);
    let painted = -1;
    for (const f of frames) {
      if (f.start >= start + span) break;
      if (f.end <= start) continue;
      const a = Math.floor(x(f.start)), b = Math.ceil(x(f.end));
      if (painted === a && !f.error) continue;
      painted = a;
      ctx.fillStyle = f.error ? '#ffaaa5' : f === selected ? '#ffffff' : '#7be5cd';
      ctx.fillRect(a, 30, Math.max(1, b - a - 2), 20);
      if (b - a < 27) continue;
      const label = f.error || f.value;
      ctx.fillStyle = '#151d2b';
      const chars = Math.floor((b - a - 8) / 7.3);
      const short = label.length > chars ? label.slice(0, chars - 1) + '…' : label;
      ctx.fillText(short, a + 4, 40, b - a - 8);
    }
  }
  function showWave(wave, source) {
    capture = wave;
    window.dockBench?.wave(wave, source);
    cursors = [];
    cursorText();
    measure();
    if (!wave) {
      text('laMetrics','等待波形'); text('laSource',''); text('laWindow','');
      for (const id of ['zoomIn','zoomOut','zoomFit','laCsv','laVcd','laPan']) $(id).disabled = true;
      decode(); return;
    }
    view(wave.data.length, 0);
    decode();
    $('laCsv').disabled = $('laVcd').disabled = false;
    text('laSource', `${source} ${wave.data.length.toLocaleString()} 点`);
  }
  async function importWave(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || busy === 'la') return;
    try {
      if (file.size > 3 * 1024 * 1024) throw Error('波形文件过大');
      const lines = (await file.text()).trim().split(/\r?\n/);
      if (lines.shift() !== 'time_s,IO1,IO2,IO3,IO4,IO5,IO6' || lines.length < 4 || lines.length > 65536) throw Error('请选择 IO Dock 导出的六通道波形 CSV');
      const data = new Uint8Array(lines.length);
      const interval = Number(lines.at(-1).split(',')[0]) / (data.length - 1);
      const rate = Math.round(1 / interval);
      if (!(rate >= 9999 && rate <= 24000000)) throw Error('CSV 采样率超出范围');
      lines.forEach((line, i) => {
        const fields = line.split(',');
        if (!/^\d+(?:\.\d+)?(?:,[01]){6}$/.test(line) || Math.abs(Number(fields[0]) - i * interval) > 1.1e-10) throw Error(`CSV 第 ${i + 2} 行数据或时间间隔有误`);
        for (let j = 1; j <= 6; j++) data[i] |= Number(fields[j]) << (j - 1);
      });
      if (busy === 'la') return;
      showWave({data, rate}, '已导入');
      if (supports('la')) setStatus('laStatus', '就绪');
    } catch (error) { toast(error.message, 'error'); }
  }
  protocol.onchange = configureProtocol;
  $('decodeFields').onchange = e => {
    if (presetLinked && [...pinNames, 'inverted', 'activeHigh', 'baud'].includes(e.target.name)) applyPreset();
    decode(pinNames.includes(e.target.name));
  };
  $('laPreset').onclick = applyPreset;
  $('decodeErrors').onchange = $('decodeSearch').oninput = filterResults;
  $('decodeNext').onclick = () => showPage(page + 1);
  $('decodePrev').onclick = () => showPage(page - 1);
  $('decodeCsv').onclick = exportResults;
  $('laImport').onclick = () => $('laFile').click();
  $('laFile').onchange = importWave;

  function measure() {
    if (!capture) return;
    const [,hz,,duty,high,,,,periods] = dockBench.metric($('laMeasure').selectedIndex);
    text('laMetrics', periods ? `平均 ${frequency(hz)} · 高电平 ${duration(high)} · 占空比 ${duty.toFixed(2)}%` : '完整周期不足，请扩大采集窗口');
  }
  function draw() {
    const canvas = $('traces'), w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    const left = 56, width = w - left - 18, divisions = Math.max(2, Math.floor(width / 100));
    const top = frames.length ? 56 : 28;
    const lane = (h - top - 8) / 6;
    ctx.font = '12px Consolas, monospace';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= divisions; i++) {
      const x = left + width * i / divisions;
      ctx.fillStyle = '#2b384d';
      ctx.fillRect(Math.round(x), 28, 1, h-40);
      ctx.fillStyle = '#b6d0d9';
      ctx.textAlign = i === divisions ? 'right' : i === 0 ? 'left' : 'center';
      if (capture) ctx.fillText(duration((start + span*i/divisions)/capture.rate), x, 16);
    }
    ctx.textAlign = 'left';
    if (frames.length) drawFrames(ctx, left, width, h);
    colors.forEach((color, ch) => {
      const y = top + ch * lane;
      ctx.fillStyle = color;
      const signal = signalNames[ch] || window.dockProjects?.alias('IO'+(ch+1));
      ctx.fillText(`IO${ch+1}`, 14, y + lane/2 - (signal ? 7 : 0));
      if (signal) ctx.fillText(signal, 9, y + lane/2 + 8, 43);
      ctx.fillStyle = '#2b384d';
      ctx.fillRect(left, y, width, 1);
      if (!capture) return;
      const {data} = capture;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let x = 0; x < width; x++) {
        const from = start + Math.floor(x * span / width);
        const to = start + Math.floor((x+1) * span / width);
        const level = (data[from] >> ch) & 1;
        const v = y + lane * (level ? .23 : .77);
        if (!x) ctx.moveTo(left, v);
        ctx.lineTo(left+x, v);
        for (let i = from + 1; i < to; i++) {
          if (((data[i] >> ch) & 1) !== level) {
            ctx.lineTo(left + x, y + lane * (level ? .77 : .23));
            break;
          }
        }
        ctx.lineTo(left+x+1, y + lane * ((data[Math.max(from,to-1)] >> ch) & 1 ? .23 : .77));
      }
      ctx.stroke();
    });
    if (!capture) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#b6d0d9';
      ctx.fillText('等待采集', left + width / 2, h/2);
      return;
    }
    window.dockReview?.drawDigital(ctx,{start,span,left,width,lane,top});
    const trigger = capture.triggerIndex;
    if (capture.trigger && capture.trigger !== 'NOW' && trigger >= start && trigger < start + span) {
      const x = left + (trigger - start) * width / span;
      ctx.fillStyle = '#ffb665';
      ctx.fillRect(x, 28, 1.5, h-40);
      ctx.fillText('T', x + 3, h - 17);
    }
    cursors.forEach((p, i) => {
      if (p < start || p >= start + span) return;
      const x = left + (p - start) * width / span;
      ctx.fillStyle = i ? '#ffce75' : '#f5ffff';
      ctx.fillRect(x, 28, 1, h-40);
      ctx.fillText(i ? 'B' : 'A', x+3, top+8);
    });
  }
  function view(size, pos) {
    if (!capture) return;
    span = Math.max(Math.min(16, capture.data.length), Math.min(capture.data.length, Math.round(size)));
    start = Math.max(0, Math.min(capture.data.length - span, Math.round(pos)));
    $('laPan').max = capture.data.length - span;
    $('laPan').value = start;
    $('laPan').disabled = span === capture.data.length;
    $('zoomIn').disabled = span <= 16;
    $('zoomFit').disabled = $('zoomOut').disabled = span === capture.data.length;
    text('laWindow', `视窗 ${duration(span / capture.rate)} · ${frequency(capture.rate)}`);
    draw();
  }
  const pointer = e => Math.max(0, Math.min(1, (e.offsetX - 56) / ($('traces').clientWidth-74)));
  function zoom(factor, anchor = .5) {
    view(span * factor, start + (1 - factor) * span * anchor);
  }
  function cursorText() {
    const parts = cursors.map((p,i) => `${i ? 'B' : 'A'} = ${duration(p / capture.rate)}`);
    if (parts.length === 2) {
      const delta = Math.abs(cursors[1] - cursors[0]);
      parts.push(`Δt = ${duration(delta / capture.rate)}`);
      if (delta) parts.push(`1/Δt = ${frequency(capture.rate / delta)}`);
    }
    text('laCursors', parts.join(' · ') || '在波形上依次单击，测量 A、B 两点的时间差。滚轮可缩放。');
  }
  function exportWave(vcd) {
    const {data, rate} = capture;
    const rows = [];
    if (vcd) {
      rows.push('$timescale 1 ns $end', '$scope module iodock $end');
      colors.forEach((_, c) => rows.push(`$var wire 1 ${c} IO${c+1} $end`));
      rows.push('$upscope $end', '$enddefinitions $end');
      data.forEach((value, i) => {
        const changed = i ? value ^ data[i-1] : 63;
        if (!changed) return;
        rows.push('#' + Math.round(i * 1e9 / rate));
        for (let c = 0; c < 6; c++) if (changed & (1 << c)) rows.push(`${(value >> c) & 1}${c}`);
      });
      rows.push('#' + Math.round(data.length * 1e9 / rate));
    } else {
      rows.push('time_s,IO1,IO2,IO3,IO4,IO5,IO6');
      data.forEach((value, i) => rows.push([(i/rate).toFixed(10), ...colors.map((_, c) => (value >> c) & 1)].join(',')));
    }
    download('iodock.' + (vcd ? 'vcd' : 'csv'), rows.join('\n') + '\n');
  }
  function acquisitionStatus(message) {
    setStatus('laStatus', message);
    setStatus('meterStatus', message);
  }
  async function acquire(token, meter = false) {
    const trigger = meter ? 'NOW' : $('laTrigger').value;
    const depth = meter ? 65536 : Number($('laDepth').value);
    const rate = $(meter ? 'meterRange' : 'laRate').value;
    const channel = meter ? 1 : Number($('laPin').value);
    const timeout = trigger === 'NOW' ? 10000 : numberValue('laTimeout') * 1000;
    const pre = meter ? 0 : Number($('laPre').value);
    let extension = pre ? ` ${pre}` : '';
    if (trigger.startsWith('SHORT_')) extension = ` ${pre} ${numberValue('laWidth')}`;
    if (trigger === 'MATCH') {
      const pattern = $('laPattern').value.toLowerCase();
      if (!/^[10x]{6}$/.test(pattern) || !/[10]/.test(pattern)) throw Error('请按 IO1 至 IO6 输入六位 0、1 或 x，至少指定一路');
      extension = ` ${pre} ${pattern}`;
    }
    acquisitionStatus('正在启动…');
    await command(`LA START ${rate} ${depth} ${trigger} ${channel} ${timeout}${extension}`, token);
    let info;
    do {
      if (stopCapture) break;
      info = fields(await command('LA STAT', token));
      if (info.state === 'DONE') break;
      if (info.state === 'OVERRUN') throw new Error('采样中断，请降低采样率后重试');
      if (info.state === 'TIMEOUT') throw new Error('触发或采集超时，请检查信号');
      if (!['RUN','WAIT'].includes(info.state)) throw new Error('采集已终止');
      acquisitionStatus(info.state === 'WAIT' ? '等待触发…' : '正在采集…');
      await wait(90);
    } while (!stopCapture);
    let data;
    if (!stopCapture) {
      if (Number(info.samples) !== depth || !(Number(info.rate) > 0) || Number(info.trigger || 0) !== Math.floor(depth*pre/100)) throw new Error('采样参数返回异常');
      data = await readBlocks('LA', depth, token, p => acquisitionStatus(`读取波形 ${p}%`), info);
    }
    if (stopCapture) {
      await command('LA STOP', token);
      acquisitionStatus('采集已停止');
      return;
    }
    showWave({data, rate:Number(info.rate), trigger, channel, triggerIndex:Number(info.trigger || 0)}, '已采集');
    acquisitionStatus(`已采集 ${depth.toLocaleString()} 点 · ${duration(depth / capture.rate)}`);
  }

  let meterRepeating = false;
  function captureDigital(meter, repeat) {
    return operate('la', async token => {
      stopCapture = false;
      meterRepeating = repeat;
      do {
        await acquire(token, meter);
        if (!repeat || stopCapture) break;
        await wait(160);
      } while (token === generation && !stopCapture && local('tab-la') && !document.hidden);
    });
  }
  function estimateBaud() {
    if (!capture) return toast('请先采集或导入串口波形', 'error');
    const {data, rate} = capture, mask = 1 << (options().pin - 1);
    const widths = [];
    let last = -1;
    for (let i = 1; i < data.length; i++) {
      if (!((data[i] ^ data[i - 1]) & mask)) continue;
      if (last >= 0) widths.push(i - last);
      last = i;
    }
    if (widths.length < 6) return toast('可用边沿过少，请加长采样窗口', 'error');
    const rates = Array.from($('baudOptions').options, o => Number(o.value));
    const matches = rates.filter(baud => {
      const bit = rate / baud, tolerance = Math.max(1.1, bit * .08);
      if (bit < 4 || !widths.some(w => Math.abs(w - bit) <= tolerance)) return false;
      return widths.filter(w => w >= bit - tolerance && Math.abs(w - Math.round(w/bit)*bit) <= tolerance).length >= widths.length * .85;
    });
    if (matches.length !== 1) return toast('无法确定常用波特率，请提高采样率或手动设置', 'error');
    $('decodeFields').querySelector('[name=baud]').value = matches[0];
    decode();
    toast(`按 ${matches[0]} bps 试解码，请核对帧内容`);
  }

  function resetLog() {
    decoder = new TextDecoder();
    lastLog = -1;
    text('pyLog', '');
    text('pyLoss', '');
  }
  function appendLog(chunk) {
    const log = $('pyLog');
    const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 12;
    log.textContent = (log.textContent + chunk).slice(-65536);
    if (follow) log.scrollTop = log.scrollHeight;
  }
  async function readScriptStatus(token) {
    const next = fields(await command('PY STAT', token));
    const labels = {IDLE:'就绪', READY:'已上传', UPLOAD:'接收中', RUN:'运行中', DONE:'执行完成', STOPPED:'已停止', ERROR:'执行出错', INVALID:'校验失败'};
    if (!(next.state in labels)) throw new Error('脚本状态异常');
    py = next;
    setStatus('pyStatus', labels[py.state], ['ERROR','INVALID'].includes(py.state));
    text('pyLoss', Number(py.dropped) ? `输出缓冲已满，丢弃 ${py.dropped} B` : '');
    controls();
  }
  async function drainLog(token) {
    const count = Math.min(8, Math.ceil(Number(py.log) / 192));
    for (let i = 0; i < count; i++) {
      if (busy) return;
      const reply = await command('PY LOG', token);
      const offset = Number(fields(reply).offset);
      const chunk = bytesFrom(reply);
      if (!chunk.length) break;
      if (lastLog !== -1 && lastLog !== offset) {
        decoder = new TextDecoder();
        appendLog('\n…\n');
      }
      lastLog = offset + chunk.length;
      appendLog(decoder.decode(chunk, {stream:true}));
      py.log -= chunk.length;
    }
    if (py.log <= 0 && !isScriptRunning()) appendLog(decoder.decode());
  }
  async function upload(token, save) {
    const data = encoder.encode($('pySource').value);
    if (data.includes(0)) throw new Error('脚本中包含空字符');
    if (save) await readScriptStatus(token);
    if (save && py.saved > 0 && !confirm(`覆盖已保存的脚本？${py.auto === '1' ? '新脚本将在下次上电时自动运行。' : ''}`)) return;
    await command(`PY BEGIN ${data.length} ${crc32(data)}`, token);
    for (let pos = 0; pos < data.length; pos += 192) {
      const chunk = data.subarray(pos, pos+192);
      const hex = Array.from(chunk, b => b.toString(16).padStart(2,'0')).join('');
      await command(`PY WRITE ${pos} ${hex}`, token);
      setStatus('pyStatus', `上传 ${Math.round((pos + chunk.length)*100/data.length)}%`);
    }
    if (save) {
      await command(`PY SAVE ${py.auto === '1' ? 1 : 0}`, token);
      toast('脚本已保存到板卡', 'success');
    } else {
      resetLog();
      await command('PY RUN', token);
    }
    await readScriptStatus(token);
  }
  async function readProbe(token) {
    dap = fields(await command('DAP STAT', token));
    setStatus('dapStatus', {IDLE:'等待调试器',SWD:'IDE 已打开探针',BUSY:'资源占用中'}[dap.state] || '状态未知');
    window.dockWork?.probe(dap);
    const transfer = {1:'传输成功',2:'目标等待',4:'目标故障',7:'未应答'}[dap.transfer];
    text('dapPackets', 'USB 请求 ' + dap.packets + ' 次' + (dap.state === 'SWD' ? ' · 最近一次传输 ' + (transfer || (+dap.transfer ? '异常 '+dap.transfer : '尚无结果')) : ''));
    controls();
  }
  function schedule(delay) {
    clearTimeout(pollTimer);
    if (!supports('py') && !supports('dap')) return;
    const token = generation;
    pollTimer = setTimeout(async () => {
      if (token !== generation || busy) return;
      const visible = local('tab-py') || local('tab-dap') || local('tab-la');
      try {
        if (supports('py') && (visible || !py.state || isScriptRunning() || py.log > 0)) {
          await readScriptStatus(token);
          if (py.log > 0) await drainLog(token);
        }
        if (!busy && supports('dap') && (visible || !dap.state || isProbeConnected())) await readProbe(token);
      } catch (error) {
        if (token === generation) toast(error.message, 'error');
      } finally {
        if (token === generation && !busy) schedule(py.log > 0 ? 40 : isScriptRunning() ? 180 : 1200);
      }
    }, delay);
  }
  function connection(ready, device) {
    const next = ready ? device : null;
    if (board !== next) {
      generation++;
      clearTimeout(pollTimer);
      board = next;
      py = {};
      dap = {};
      busy = '';
      text('dapPackets', '');
      if (board) {
        resetLog();
        if (supports('la')) acquisitionStatus(capture ? '显示上次采集' : '就绪');
        if (supports('py')) setStatus('pyStatus', '读取中…');
        if (supports('dap')) setStatus('dapStatus', '读取中…');
        schedule(0);
      }
    }
    controls();
  }
  for (const id of ['laPin','laMeasure']) {
    for (let i = 1; i <= 6; i++) $(id).add(new Option('IO'+i, String(i)));
  }
  for (const id of ['zoomIn','zoomOut','zoomFit','laCsv','laVcd','laPan']) $(id).disabled = true;
  for (const id of ['laTrigger','laDepth','laRate','laPin','laPre','laWidth']) $(id).onchange = () => {
    presetLinked = false;
    controls();
  };
  $('laStart').onclick = () => captureDigital(false, false);
  $('laBaud').onclick = estimateBaud;
  $('meterStart').onclick = () => captureDigital(true, false);
  $('meterLoop').onclick = () => captureDigital(true, true);
  $('meterOpen').onclick = () => $('laFile').click();
  $('meterStop').onclick = $('laStop').onclick = () => { stopCapture = true; };
  $('laMeasure').onchange = () => { measure(); decode(); };
  $('zoomFit').onclick = () => view(capture.data.length, 0);
  $('zoomIn').onclick = () => zoom(.5);
  $('zoomOut').onclick = () => zoom(2);
  $('laPan').oninput = e => view(span, Number(e.target.value));
  $('traces').onclick = e => {
    if (!capture) return;
    if (cursors.length === 2) cursors = [];
    cursors.push(start + Math.min(span-1, Math.floor(pointer(e) * span)));
    cursorText();
    draw();
  };
  $('traces').addEventListener('wheel', e => {
    if (!capture || e.ctrlKey) return;
    e.preventDefault();
    zoom(e.deltaY > 0 ? 2 : .5, pointer(e));
  }, {passive:false});
  $('laCsv').onclick = () => exportWave(false);
  $('laVcd').onclick = () => exportWave(true);
  $('pySource').oninput = controls;
  $('pySource').onkeydown = e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (!e.repeat) $('pyRun').click();
      return;
    }
    if (e.key !== 'Tab' || e.shiftKey || e.target.readOnly) return;
    e.preventDefault();
    e.target.setRangeText('    ', e.target.selectionStart, e.target.selectionEnd, 'end');
    controls();
  };
  $('pyClean').onclick = resetLog;
  $('pyExport').onclick = () => download('main.py', $('pySource').value);
  $('pyImport').onclick = () => $('pyFile').click();
  $('pyFile').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 16384) return toast('脚本超过 16 KiB', 'error');
    try {
      const code = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer());
      if (!confirm('用文件内容替换编辑器中的脚本？')) return;
      $('pySource').value = code;
      controls();
    } catch { toast('请选择 UTF-8 编码的脚本', 'error'); }
  };
  $('pyRun').onclick = () => operate('py', token => upload(token, false));
  $('pyStop').onclick = () => operate('stop', async token => {
    await command('PY STOP', token);
    await readScriptStatus(token);
  });
  $('pySave').onclick = () => operate('py', token => upload(token, true));
  $('pyRead').onclick = () => operate('py', async token => {
    if (!confirm('用板卡上保存的脚本替换编辑器内容？')) return;
    await readScriptStatus(token);
    const size = Number(py.saved);
    if (!Number.isInteger(size) || size <= 0 || size > 16384) throw new Error('板卡未保存有效脚本');
    const data = await readBlocks('PY', size, token, p => setStatus('pyStatus', `读取 ${p}%`));
    $('pySource').value = new TextDecoder('utf-8', {fatal:true}).decode(data);
    setStatus('pyStatus', '已读回');
  });
  $('pyAuto').onclick = () => operate('py', async token => {
    const enable = py.auto !== '1';
    if (enable && !confirm('确认每次上电自动执行板卡中已保存的脚本？')) return;
    try { await command(`PY AUTO ${enable ? 1 : 0}`, token); }
    catch (error) {
      if (enable && error.message.includes('E_CFG')) throw new Error('请先关闭 SEQ 开机运行并保存配置');
      throw error;
    }
    await readScriptStatus(token);
  });
  $('pyErase').onclick = () => operate('py', async token => {
    if (!confirm('删除板卡上保存的脚本并关闭开机运行？')) return;
    await command('PY CLEAR', token);
    await readScriptStatus(token);
  });
  $('dapRefresh').onclick = () => operate('dap', readProbe);
  $('dapOff').onclick = () => operate('dap', async token => {
    if (!confirm('确认已退出调试软件并释放 IO4–IO6？')) return;
    await command('DAP OFF', token);
    await readProbe(token);
  });
  $('tabs').addEventListener('click', () => {
    if (busy === 'la' && meterRepeating && !local('tab-la')) stopCapture = true;
    if (local('tab-la')) draw();
    if (!busy) schedule(0);
  });
  $('tab-meter').ontoggle = () => {
    if (!$('tab-meter').open && meterRepeating && busy === 'la') stopCapture = true;
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && busy === 'la' && meterRepeating) stopCapture = true;
  });
  new ResizeObserver(draw).observe($('traces'));
  const demoSample = i => Math.round(2048+1200*Math.sin(i*Math.PI/32)+220*Math.sin(i*Math.PI*3/32));
  window.dockTools = {demoSample, connection, fields, download, bytesFrom, crc32, duration, frequency, wait, setStatus, colors,
    showWave, view, draw, decode, options, controls, current:() => capture, busy:() => busy,
    sample:() => captureDigital(false,false), stop:() => { stopCapture = true; }};
  connection(conn && !connecting, device);
})();
