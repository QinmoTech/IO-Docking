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
  function ppsPin() {
    for (const el of document.getElementsByName('timingPin')) {
      el.disabled = +el.value === (1 << (+$('ppsPin').value-1));
      if (el.disabled) el.checked = false;
    }
  }
  $('ppsPin').onchange = ppsPin;
  ppsPin();
  function configuration() {
    const mask = selectMask('timingPin');
    if (!mask) throw Error('请至少选择一路触发输出');
    const hz = numberValue('timingHz'), width = numberValue('timingWidth');
    if (width >= Math.floor(1e6/hz)) throw Error('触发宽度须小于触发周期');
    const baud = numberValue('nmeaBaud'), delay = numberValue('nmeaDelay');
    if (+$('nmeaPort').value && delay+Math.floor(1e9/baud) >= 1e6) throw Error('NMEA 报文无法在一秒内发完，请减小延迟或提高波特率');
    return [`TIMING CFG ${$('ppsPin').value} ${mask} ${hz} ${numberValue('ppsWidth')} ${width} ${+$('ppsInvert').checked}`,
      `TIMING NMEA ${$('nmeaPort').value} ${baud} ${delay}`];
  }
  async function timing(mode) {
    if (!board || timingBusy) return;
    timingBusy = true; controls();
    const active = board;
    try {
      const commands = [];
      if (mode === 'Save' && !confirm('替换动作序列、保存全局配置并启用开机时序？')) return;
      if (mode === 'Off' && !confirm('停止时序、关闭开机序列并保存当前配置？')) return;
      if (mode === 'Sync') {
        syncStop();
        checkReply(await sendCommand('SYNC',{stamp:'utc'}));
      }
      if (['Save','Start','Off','Stop'].includes(mode)) commands.push('TIMING STOP');
      if (mode === 'Off') commands.push('BOOT OFF','SAVE');
      if (mode === 'Save' || mode === 'Start') {
        commands.push(...configuration());
        if (mode === 'Save') commands.push('SEQ DEF timing_boot "TIMING START"','BOOT SEQ timing_boot','SAVE');
        commands.push('TIMING START');
      }
      const raw = [];
      for (const command of [...commands,'TIMING STAT','TIME','BOOT STAT']) {
        if (active !== board) return;
        const reply = await checkedCommand(command);
        if (!commands.includes(command)) raw.push(reply);
      }
      const s = fields(raw[0]);
      $('timingRaw').textContent = raw.join('\n');
      setStatus('timingState',`${+s.active?'运行中':'已停止'} · PPS PWM${s.pps} · ${s.hz} Hz · 开机序列 ${fields(raw[2]).name}${mode==='Sync'?' · 已校时':''}`);
    } catch (e) { if (active === board) setStatus('timingState',e.message+' · 请刷新确认板端状态',true); }
    finally { timingBusy = false; controls(); }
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
      $('timingState').textContent = '连接后读取板卡状态'; $('timingRaw').textContent = '';
      setStatus('dapTarget',!board?'等待连接':board.dap_test?'等待检测':'独立检测需工具版 1.0');
      if (ready && visible('timing')) timing('Refresh');
    }
    controls();
  }
  window.dockWork = {connection,probe,start,stop,pinOwner,mask:() => currentMask,period:i => +stats[i]?.period,running,status,snapshot,controls,busy:() => genBusy || timingBusy};
  connection(false);
})();
