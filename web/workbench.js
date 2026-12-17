'use strict';
(() => {
  const {fields,frequency,setStatus} = dockTools;
  const visible = page => $('tab-'+page).classList.contains('active');
  const selectMask = name => Array.from(document.getElementsByName(name)).reduce((m,el) => el.checked ? m | +el.value : m,0);
  let board, currentMask = 0, genBusy = false, timingBusy = false, probing = false, ide = false;
  const stats = Array(4).fill(null);
  let owner;
  function pinOwner(i) {
    if (owner === 'SWD' && i >= 3) return ['RESET','SWCLK','SWDIO'][i-3];
    return {LA:'采集中',PY:'脚本',TEST:'脱机测试'}[owner];
  }
  const running = i => !!(currentMask & (1<<i));
  function status(i) {
    const s = stats[i];
    return s?.period > 0 ? `脉冲 · ${frequency(1e6/+s.period)} · ${(s.width*100/s.period).toFixed(2)}%${+s.invert?' · 反相':''}` : '脉冲运行中';
  }
  function controls() {
    $('genStart').disabled = $('genStop').disabled = $('genAll').disabled = !board?.gen || genBusy || pwmBusy;
    for (const id of ['timingSync','timingStart','timingStop','timingSave','timingOff','timingRefresh']) $(id).disabled = !board || timingBusy;
    $('timingInputs').inert = timingBusy;
    $('timingExample').disabled = timingBusy;
    syncControls();
    $('dapTest').disabled = $('dapReset').disabled = !board?.dap_test || ide || probing;
  }
  function showStats() {
    $('genReadings').replaceChildren();
    stats.forEach((s,i) => {
      if (!s || !+s.period) return;
      const line = document.createElement('div');
      line.textContent = `PWM${i+1} · ${running(i)?status(i):'停止'} · ${s.sent}/${+s.count?s.count:'∞'} · 最大迟到 ${s.late} µs${+s.missed?' · 错过边沿，已停机':''}`;
      line.toggleAttribute('data-error',!!+s.missed);
      $('genReadings').append(line);
    });
    updatePwmControls();
  }
  async function read(mask) {
    const previous = board;
    for (let i = 0; i < 4; i++) {
      if (!(mask & (1<<i)) || previous !== board) continue;
      const s = fields(checkReply(await sendCommand(`GEN STAT ${i+1}`,{quiet:true})));
      if (previous !== board) return;
      currentMask = +s.mask;
      stats[i] = s;
    }
    showStats();
  }
  function snapshot(s) {
    if (owner !== s?.owner) {
      owner = s?.owner;
      for (let i=0; i<6; i++) {
        updateIoControls(i);
        if (!pinOwner(i)) setIoLevel(i,s ? (s.levels & (1<<i) ? 'HIGH' : 'LOW') : '');
      }
    }
    if (s) for (let i=1; i<=2; i++) window.dockComm?.stream(i,s.stream & (1<<(i-1)));
    if (s && visible('timing') && (+s.timing || timingOwned)) monitorTiming();
    if (!s || !board?.gen || genBusy || pwmBusy) return;
    const mask = +s.gen || 0, changed = mask ^ currentMask;
    currentMask = mask;
    const query = changed | (visible('pwm') || (visible('home') && window.dockStudio?.showsPwm()) ? mask : 0);
    if (query) action(read(query));
  }
  async function start(mask,period,width,count,delay,invert,last) {
    if (!mask) throw Error('请选择输出通道');
    if (width < 100 || width+100 > Math.min(period,last)) throw Error('每个周期的高、低电平都要至少 100 µs');
    if (last !== period && count < 2) throw Error('扫频至少需要 2 个周期');
    if (mask & currentMask) throw Error('请先停止选中的脉冲输出');
    await checkedCommand(`GEN START ${mask} ${period} ${width} ${count} ${delay} ${invert} ${last}`);
    currentMask |= mask;
    await read(mask);
  }
  async function stop(mask) {
    if (!mask) throw Error('请选择要停止的通道');
    await checkedCommand(`GEN STOP ${mask}`);
    currentMask &= ~mask;
    await read(mask);
  }
  async function generate(mode) {
    if (genBusy || pwmBusy) return;
    genBusy = true; controls(); updatePwmControls();
    try {
      const mask = selectMask('genPin');
      if (mode !== 'start') await stop(mode === 'all' ? 15 : mask);
      else {
        const first = Math.round(1e6/numberValue('genHz'));
        const last = $('genEnd').value ? Math.round(1e6/numberValue('genEnd')) : first;
        await start(mask,first,numberValue('genWidth'),numberValue('genCount'),numberValue('genDelay'),$('genInvert').checked?mask:0,last);
      }
      setStatus('genStatus',mode === 'start'?'已下发脉冲':'已停止');
    } catch (e) {
      setStatus('genStatus',e.message.includes('E_BUSY')?'请先停止对应 PWM、共享计数器、时序或脚本':e.message,true);
    } finally { genBusy = false; controls(); updatePwmControls(); }
  }
  $('genStart').onclick = () => generate('start');
  $('genStop').onclick = () => generate('stop');
  $('genAll').onclick = () => generate('all');
  function probe(state) {
    ide = state.state !== 'IDLE';
    if (ide && board?.dap_test) setStatus('dapTarget',state.state==='SWD'?'IDE 正在使用探针，请查看传输状态':'调试引脚被占用');
    else if (!probing && /使用探针|被占用/.test($('dapTarget').textContent)) setStatus('dapTarget','等待检测');
    controls();
  }
  async function test(reset) {
    if (reset && !confirm('通过 IO4 对已连接的目标板发出硬件复位脉冲？')) return;
    probing = true; controls();
    try {
      if (reset) {
        await checkedCommand('DAP RESET');
        setStatus('dapTarget','已发送复位脉冲，请重新检测应答');
      } else {
        const result = fields(await checkedCommand('DAP TEST'));
        const ok = result.valid === '1';
        const reason = {2:'目标忙碌',4:'目标返回故障',7:'未收到应答'}[result.ack] || '无有效 ID';
        const detail = ok ? `已应答 · DPIDR ${result.id} · ${frequency(+result.hz)}` : `${reason} · ACK ${result.ack} · 检查目标供电、共地、SWCLK 和 SWDIO`;
        setStatus('dapTarget',detail,!ok);
        dockBench.record('测量',detail);
      }
    } catch (e) { setStatus('dapTarget',e.message,true); }
    finally { probing = false; controls(); }
  }
  $('dapTest').onclick = () => test(false);
  $('dapReset').onclick = () => test(true);
  const triggerPins = [...document.getElementsByName('timingPin')];
  const plot = $('timingPlot');
  const channels = mask => [1,2,3,4].filter(n => mask & 1<<(n-1));
  const pinLabel = n => `PWM${n} · GP${6+n}`;
  function ppsPin() {
    for (const el of triggerPins) {
      el.disabled = +el.value === (1 << (+$('ppsPin').value-1));
      if (el.disabled) el.checked = false;
    }
    previewTiming();
  }
  function previewTiming() {
    const pps = +$('ppsPin').value, uart = +$('nmeaPort').value;
    const mask = selectMask('timingPin');
    const pins = channels(mask);
    $('ppsWire').textContent = pinLabel(pps);
    $('triggerWire').textContent = pins.map(pinLabel).join(' / ') || '请选择触发输出';
    $('nmeaWire').textContent = uart ? `USART${uart} TX · GP${uart===1?0:4}` : 'GPRMC 已关闭';
    $('timingStart').textContent = $('timingUtc').checked ? '校时并启动' : '应用并启动';
    $('timingSync').hidden = $('timingUtc').checked;
    const w = plot.clientWidth, h = plot.clientHeight;
    let values;
    try { values = timingValues(); }
    catch (e) {
      plot.getContext('2d').clearRect(0,0,w,h);
      setStatus('timingHint',e.message,true);
      return;
    }
    const {hz,width,ppsWidth,delay} = values;
    const edge = $('ppsInvert').checked ? '下降沿' : '上升沿';
    const summary = `每路 ${hz} Hz · ${edge}` + (uart ? ` · PPS 后 ${delay/1000} ms 发送 GPRMC` : ' · 串口授时关闭');
    setStatus('timingHint',summary);
    if (!w || !h) return;
    const scale = devicePixelRatio || 1;
    plot.width = w*scale; plot.height = h*scale;
    const ctx = plot.getContext('2d');
    ctx.scale(scale,scale);
    const left = 61, area = w-left-15;
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let i=0; i<=10; i++) {
      const x = left+area*i/10;
      ctx.fillStyle = '#e6e9ef';
      ctx.fillRect(Math.round(x),4,1,h-27);
      ctx.fillStyle = '#686870';
      if (i%5===0) ctx.fillText(['0','0.5 s','1 s'][i/5],x,h-5);
    }
    ctx.textAlign = 'left';
    ctx.lineWidth = 1.7;
    const inverted = $('ppsInvert').checked;
    function pulses(y,name,color,count,us) {
      ctx.fillStyle = ctx.strokeStyle = color;
      ctx.fillText(name,0,y+4);
      const start = y+(inverted?-8:8), end = 2*y-start;
      const step = area/count;
      // Widen subpixel pulses so each trigger edge stays visible in this one-second preview.
      const length = Math.min(step*.95,Math.max(Math.min(3,step/3),area*us/1e6));
      ctx.beginPath(); ctx.moveTo(left-5,start);
      for (let n=0; n<count; n++) {
        const x = left+n*step;
        ctx.lineTo(x,start); ctx.lineTo(x,end);
        ctx.lineTo(x+length,end); ctx.lineTo(x+length,start);
      }
      ctx.lineTo(left+area,start); ctx.stroke();
    }
    pulses(16,'PPS','#0668d5',1,ppsWidth);
    pulses(50,'触发','#078464',hz,width);
    ctx.fillStyle = uart ? '#8051c6' : '#85858f';
    ctx.fillText('GPRMC',0,88);
    if (uart) {
      const x = left+area*delay/1e6;
      ctx.fillRect(x-1.5,75,3,18);
      ctx.textAlign = x>left+area/2 ? 'right' : 'left';
      ctx.fillText(`+${delay/1000} ms`,x+(ctx.textAlign==='right'?-6:6),88);
    } else ctx.fillText('关闭',left+8,88);
  }
  $('timingInputs').oninput = () => {
    $('timingDraft').textContent = '参数已编辑，待应用';
    ppsPin();
  };
  function fillTiming(config) {
    $('ppsPin').value = config.pps;
    triggerPins.forEach(el => el.checked = !!(config.trigger_mask & +el.value));
    $('ppsWidth').value = config.pps_width_us;
    $('timingHz').value = config.hz;
    $('timingWidth').value = config.trigger_width_us;
    $('ppsInvert').checked = !!+config.invert;
    $('nmeaPort').value = config.uart;
    $('nmeaBaud').value = config.baud;
    $('nmeaDelay').value = config.delay_us;
    ppsPin();
  }
  $('timingExample').onclick = () => {
    $('timingUtc').checked = true;
    fillTiming({pps:1,trigger_mask:2,pps_width_us:10000,hz:10,trigger_width_us:1000,invert:0,
      uart:1,baud:9600,delay_us:100000});
    $('timingDraft').textContent = '已载入单相机示例，待应用';
  };
  new ResizeObserver(previewTiming).observe(plot);
  ppsPin();
  function timingValues() {
    const mask = selectMask('timingPin');
    if (!mask) throw Error('请至少选择一路触发输出');
    for (const el of $('timingInputs').querySelectorAll('input[type=number]')) {
      if (!el.value || !el.validity.valid) throw Error(`请检查${el.labels[0].textContent}的取值`);
    }
    const hz = +$('timingHz').value, width = +$('timingWidth').value;
    if (width >= Math.floor(1e6/hz)) throw Error('触发宽度须小于触发周期');
    const baud = +$('nmeaBaud').value, delay = +$('nmeaDelay').value, uart = +$('nmeaPort').value;
    if (uart && delay+Math.floor(1e9/baud) >= 1e6) throw Error('GPRMC 报文无法在一秒内发完，请减小延迟或提高波特率');
    return {mask,hz,width,uart,baud,delay,ppsWidth:+$('ppsWidth').value};
  }
  function configuration() {
    const {mask,hz,width,uart,baud,delay,ppsWidth} = timingValues();
    return [`TIMING CFG ${$('ppsPin').value} ${mask} ${hz} ${ppsWidth} ${width} ${+$('ppsInvert').checked}`,
      `TIMING NMEA ${uart} ${baud} ${delay}`];
  }
  let timingOwned = false, timingEpoch = 0, observing = false;
  function showTiming(raw,mode) {
    const [s,clock,boot] = raw.map(fields);
    const active = s.active==='1', failed = +s.error>0 && s.owned==='1';
    if (active && !timingOwned && !$('timingDraft').textContent) fillTiming(s);
    timingOwned = active || s.owned==='1';
    syncControls();
    const pins = channels(s.trigger_mask).map(n => 'PWM'+n);
    const output = `PPS PWM${s.pps} · ${pins.join(' / ')} ${s.hz} Hz · ` + (+s.uart ? `USART${s.uart} ${s.baud} bps` : 'GPRMC 关闭');
    const state = failed ? `异常停机 ${s.error}，请点停止释放引脚` : active ? '运行中' : '已停止';
    $('timingRaw').textContent = raw.join('\n');
    $('timingReadings').hidden = false;
    $('timingSource').textContent = {HOST:'电脑 UTC',BUILD:'编译时间',HOST_MONO:'单调时钟'}[clock.source] || '未知';
    $('timingSeconds').textContent = s.seconds;
    $('timingTriggers').textContent = s.triggers;
    $('timingSent').textContent = +s.uart ? s.nmea_sent : '关闭';
    setStatus('timingDropped',+s.uart ? s.nmea_dropped : '—',+s.uart && +s.nmea_dropped>0);
    $('timingLate').textContent = s.max_late_us+' µs';
    let advice = active ? '板卡持续供电时，断开网页后继续输出。计数来自板卡，请在接收端核对时间戳。' : '计数保留至下次启动。';
    if (+s.uart && clock.source!=='HOST') advice = active ? '请勾选启动前校时并重新启动，让 GPRMC 使用电脑 UTC。' : '发送 GPRMC 前请用电脑 UTC 校时。';
    if (+s.uart && +s.nmea_dropped) advice = '有时间报文丢弃，请检查串口参数和当前负载。';
    setStatus('timingAdvice',advice,active && +s.uart && (clock.source!=='HOST' || +s.nmea_dropped>0));
    if (mode!=='Monitor' || failed || !$('timingState').hasAttribute('data-error')) {
      const bootInfo = boot.name==='OFF' ? '' : ` · 开机序列 ${boot.name}`;
      setStatus('timingState',`板卡${state} · ${output}${bootInfo}${mode==='Sync'?' · 已校时':''}`,!!failed);
    }
  }
  async function readTiming(mode,epoch) {
    const raw = [];
    for (const command of ['TIMING STAT','TIME','BOOT STAT']) {
      raw.push(checkReply(await sendCommand(command,{quiet:mode==='Monitor'})));
      if (epoch!==timingEpoch || !board) return;
    }
    showTiming(raw,mode);
  }
  async function monitorTiming() {
    if (observing || timingBusy || !board) return;
    const epoch = timingEpoch;
    observing = true;
    try { await readTiming('Monitor',epoch); }
    catch (e) { if (epoch===timingEpoch) setStatus('timingAdvice',e.message,true); }
    finally { observing = false; }
  }
  async function timing(mode) {
    if (!board || timingBusy) return;
    const epoch = ++timingEpoch;
    timingBusy = true; controls();
    try {
      const apply = mode==='Save' || mode==='Start';
      const commands = apply ? configuration() : [];
      if (mode==='Save' && !confirm('替换动作序列、保存全局配置并启用开机时序？')) return;
      if (mode==='Off' && !confirm('停止时序、关闭开机序列并保存当前配置？')) return;
      if (apply) syncStop();
      if (apply || mode==='Stop' || mode==='Off') commands.unshift('TIMING STOP');
      if (mode==='Off') commands.push('BOOT OFF','SAVE');
      if (mode==='Save') commands.push('SEQ DEF timing_boot "TIMING START"','BOOT SEQ timing_boot','SAVE');
      if (mode==='Sync' || (apply && $('timingUtc').checked)) commands.push('SYNC');
      if (apply) commands.push('TIMING START');
      for (const command of commands) {
        if (command==='SYNC') {
          syncStop();
          checkReply(await sendCommand('SYNC',{stamp:'utc'}));
        } else await checkedCommand(command);
        if (epoch!==timingEpoch) return;
      }
      if (apply) $('timingDraft').textContent = '';
      await readTiming(mode,epoch);
    } catch (e) {
      if (epoch!==timingEpoch) return;
      setStatus('timingState',e.message+' · 请刷新确认板端状态',true);
      await readTiming('Monitor',epoch).catch(()=>{});
    } finally {
      if (epoch===timingEpoch) { timingBusy = false; controls(); }
    }
  }
  for (const mode of ['Sync','Start','Stop','Save','Off','Refresh']) $('timing'+mode).onclick = () => timing(mode);
  $('tabs').addEventListener('click', () => {
    if (visible('timing')) timing('Refresh');
    if (visible('pwm') && board?.gen) action(read(15));
  });
  function connection(ready,device) {
    const next = ready ? device : null;
    if (board !== next) {
      board = next; currentMask = 0; stats.fill(null); ide = false;
      $('genReadings').replaceChildren();
      $('genStatus').textContent = !board ? '等待连接' : board.gen ? '' : '需工具版 1.0';
      $('railLink').textContent = !board ? '离线工作台' : window.dockUsb ? 'USB 网络' : 'USB 串口';
      timingEpoch++;
      timingOwned = timingBusy = false;
      $('timingReadings').hidden = true;
      $('timingRaw').textContent = '';
      setStatus('timingState','连接后读取板卡状态');
      setStatus('dapTarget',!board?'等待连接':board.dap_test?'等待检测':'独立检测需工具版 1.0');
      if (ready && visible('timing')) timing('Refresh');
    }
    controls();
  }
  window.dockWork = {connection,probe,start,stop,pinOwner,mask:() => currentMask,period:i => +stats[i]?.period,running,status,snapshot,controls,
    timingInUse:() => timingOwned || timingBusy, busy:() => genBusy || timingBusy};
  connection(false);
})();
