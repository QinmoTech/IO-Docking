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
  function controls() {
    const locked = !!busy || isScriptRunning() || isProbeConnected();
    $('laStart').disabled = !supports('la') || locked;
    $('laStop').disabled = !supports('la') || busy !== 'la';
    for (const id of ['laRate','laDepth','laTrigger','laPin','laTimeout']) {
      $(id).disabled = busy === 'la' || (['laPin','laTimeout'].includes(id) && $('laTrigger').value === 'NOW');
    }
    const offline = supports('py') && (board.py_store === '1' || (board.py_store == null && board.flash_mib === '16'));
    const codeLength = encoder.encode($('pySource').value).length;
    const invalid = !codeLength || codeLength > Number(board?.py || 16384);
    text('pySize', `${codeLength.toLocaleString()} / 16,384 B`);
    $('pyRun').disabled = !supports('py') || locked || invalid;
    $('pyStop').disabled = !isScriptRunning() || !!busy;
    $('pySource').readOnly = busy === 'py';
    $('pyImport').disabled = busy === 'py';
    $('pySave').disabled = !offline || !py.state || locked || invalid;
    $('pyRead').disabled = !offline || !!busy || !(py.saved > 0);
    $('pyAuto').disabled = $('pyErase').disabled = !offline || locked || !(py.saved > 0);
    text('pyAuto', py.auto === '1' ? '关闭开机运行' : '启用开机运行');
    text('pyStored', py.saved > 0 ? `${py.saved} B · 开机运行${py.auto === '1' ? '已开启' : '已关闭'}` : '未保存脚本');
    text('pyHint', unsupported('py') || (!offline ? '当前板卡仅支持临时运行，请检查 Flash 容量。' : '保存后可启用开机运行。启用后，每次上电都会执行已保存的脚本。'));
    $('dapOff').disabled = !isProbeConnected() || !!busy;
    $('dapRefresh').disabled = !supports('dap') || !!busy;
    text('dapHint', unsupported('dap') || '调试器使用独立的 USB 接口。此处可查看会话状态。');
    if (!supports('la')) setStatus('laStatus', unsupported('la'));
    if (!supports('py')) setStatus('pyStatus', unsupported('py'));
    if (!supports('dap')) setStatus('dapStatus', unsupported('dap'));
  }
  async function command(line, token) {
    if (token !== generation) throw new Error('连接已更换');
    const reply = checkReply(await sendCommand(line, {quiet:true}));
    if (token !== generation) throw new Error('连接已更换');
    return reply;
  }
  async function readBlocks(group, size, token, progress) {
    const buffer = new Uint8Array(size);
    for (let pos = 0; pos < size; pos += 192) {
      if (group === 'LA' && stopCapture) return null;
      const count = Math.min(192, size - pos);
      const reply = await command(`${group} READ ${pos} ${count}`, token);
      buffer.set(bytesFrom(reply, pos, count), pos);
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
        setStatus(id + 'Status', error.message, true);
        toast(error.message, 'error');
      }
    } finally {
      if (token === generation) {
        busy = '';
        controls();
        schedule(350);
      }
    }
  }
  function updateHint() {
    const time = duration(Number($('laDepth').value) / Number($('laRate').value));
    text('laHint', `预计窗口 ${time} · IO1–IO6 同步输入，采集结束后恢复引脚。测 1 Hz 可选 10 kHz、65,536 点。`);
    controls();
  }
  function measure() {
    if (!capture) return;
    const {data, rate} = capture;
    const bit = 1 << $('laMeasure').selectedIndex;
    let rise = -1, fall = -1, total = 0, high = 0, periods = 0;
    for (let i = 1; i < data.length; i++) {
      if (!((data[i-1] ^ data[i]) & bit)) continue;
      if (data[i] & bit) {
        if (rise >= 0 && fall > rise) {
          periods++;
          total += i - rise;
          high += fall - rise;
        }
        rise = i;
      } else fall = i;
    }
    text('laMetrics', periods ? `${frequency(rate * periods / total)} · 高电平 ${duration(high / periods / rate)} · 占空比 ${(100 * high / total).toFixed(2)}%` : '完整周期不足，请扩大采集窗口');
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
    const lane = (h - 36) / 6;
    ctx.font = '12px Consolas, monospace';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= divisions; i++) {
      const x = left + width * i / divisions;
      ctx.fillStyle = '#2a4a57';
      ctx.fillRect(Math.round(x), 28, 1, h-40);
      ctx.fillStyle = '#b6d0d9';
      ctx.textAlign = i === divisions ? 'right' : i === 0 ? 'left' : 'center';
      if (capture) ctx.fillText(duration((start + span*i/divisions)/capture.rate), x, 16);
    }
    ctx.textAlign = 'left';
    colors.forEach((color, ch) => {
      const y = 28 + ch * lane;
      ctx.fillStyle = color;
      ctx.fillText(`IO${ch+1}`, 14, y+lane/2);
      ctx.fillStyle = '#254650';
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
    cursors.forEach((p, i) => {
      if (p < start || p >= start + span) return;
      const x = left + (p - start) * width / span;
      ctx.fillStyle = i ? '#ffce75' : '#f5ffff';
      ctx.fillRect(x, 28, 1, h-40);
      ctx.fillText(i ? 'B' : 'A', x+3, 36);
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
    text('laWindow', `${duration(span / capture.rate)} · ${frequency(capture.rate)}`);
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
  async function acquire(token) {
    stopCapture = false;
    const trigger = $('laTrigger').value, depth = Number($('laDepth').value);
    const timeout = trigger === 'NOW' ? 10000 : numberValue('laTimeout') * 1000;
    await command(`LA START ${$('laRate').value} ${depth} ${trigger} ${$('laPin').value} ${timeout}`, token);
    let info;
    do {
      if (stopCapture) break;
      info = fields(await command('LA STAT', token));
      if (info.state === 'DONE') break;
      if (info.state === 'TIMEOUT') throw new Error('触发或采集超时，请检查信号');
      if (!['RUN','WAIT'].includes(info.state)) throw new Error('采集已终止');
      setStatus('laStatus', info.state === 'WAIT' ? '等待触发…' : '正在采集…');
      await wait(90);
    } while (!stopCapture);
    let data;
    if (!stopCapture) {
      if (Number(info.samples) !== depth || !(Number(info.rate) > 0)) throw new Error('采样参数返回异常');
      data = await readBlocks('LA', depth, token, p => setStatus('laStatus', `读取波形 ${p}%`));
    }
    if (stopCapture) {
      await command('LA STOP', token);
      setStatus('laStatus', '采集已停止');
      return;
    }
    capture = {data, rate: Number(info.rate)};
    cursors = [];
    cursorText();
    measure();
    view(depth, 0);
    $('laCsv').disabled = $('laVcd').disabled = false;
    setStatus('laStatus', `已采集 ${depth.toLocaleString()} 点 · ${duration(depth/capture.rate)}`);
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
    setStatus('dapStatus', {IDLE:'等待调试器',SWD:'SWD 已连接',BUSY:'资源占用中'}[dap.state] || '状态未知');
    text('dapPackets', `已处理 ${dap.packets} 个调试请求`);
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
        if (supports('la')) setStatus('laStatus', capture ? '显示上次采集' : '就绪');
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
  for (const id of ['laTrigger','laDepth','laRate']) $(id).onchange = updateHint;
  $('laStart').onclick = () => operate('la', acquire);
  $('laStop').onclick = () => { stopCapture = true; };
  $('laMeasure').onchange = measure;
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
    if (local('tab-la')) draw();
    if (!busy) schedule(0);
  });
  new ResizeObserver(draw).observe($('traces'));
  window.dockTools = {connection};
  updateHint();
  connection(conn && !connecting, device);
})();
