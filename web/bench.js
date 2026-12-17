'use strict';
(() => {
  const {fields, download, duration, frequency, colors} = dockTools;
  const visible = tab => $('tab-' + tab).classList.contains('active');
  function go(name) {
    const target = {adc:'scope',meter:'la'}[name] || name;
    document.querySelector('#tabs [data-tab="' + target + '"]').click();
    if (name !== target) expand(name);
  }
  function expand(name) {
    const panel = $('tab-' + name);
    panel.open = true;
    panel.scrollIntoView({block:'start'});
  }
  $('jumpAdc').onclick = () => expand('adc');
  $('jumpMeter').onclick = () => expand('meter');
  $('tab-adc').ontoggle = drawChart;
  $('settings').onclick = () => go('sys');
  $('activity').onclick = () => { go('home'); $('pinGroups').scrollIntoView({block:'center'}); };
  const lastTool = {home:'home',measure:'la',pins:'io',comm:'uart',auto:'check',dap:'dap'};
  for (const btn of document.querySelectorAll('[data-space]')) {
    btn.onclick = () => go(lastTool[btn.dataset.space]);
  }
  function terminal(open) {
    $('tab-term').classList.toggle('active', open);
    $('terminal').setAttribute('aria-expanded', open);
    if (open) {
      $('termInput').focus();
      $('termLog').scrollTop = $('termLog').scrollHeight;
    } else $('terminal').focus();
  }
  $('terminal').onclick = () => terminal(!visible('term'));
  $('closeTerm').onclick = () => terminal(false);
  const icons = {
    home:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    scope:'M2 12h5l3-9 4 18 3-9h5', la:'M2 7h4V3h5v4h4V3h6M2 16h8v-4h6v4h5M2 21h19',
    meter:'M3 18a10 10 0 1 1 18 0H3ZM12 14l5-6M6 12h1M12 6v1M17 12h1',
    adc:'M4 3v17h17M8 15v-4M13 15V5M18 15V9', io:'M3 6h11m4 0h3M3 12h3m4 0h11M3 18h10m4 0h4M14 4h4v4h-4zM6 10h4v4H6zM13 16h4v4h-4z',
    pwm:'M2 18h3V6h6v12h5V6h6', uart:'M3 8h17l-4-4M21 16H4l4 4',
    i2c:'M2 7h20M2 17h20M6 7v10M18 7v10M11 3h3v4h-3zM11 17h3v4h-3z',
    spi:'M3 5h4v4H3zM17 15h4v4h-4zM7 7h10v4M17 17H7v-4M3 17h1M20 7h1',
    dap:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
    py:'M7 6l-5 6 5 6M17 6l5 6-5 6M14 3l-4 18', seq:'M3 3h6v6H3zM15 15h6v6h-6zM6 9v6q0 3 3 3h6M9 6h8l-2-2m2 2-2 2',
    timing:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2', term:'M3 4h18v16H3zM7 9l3 3-3 3M13 15h4',
    kit:'M3 7h18v13H3zM8 7V4h8v3M3 12h18M10 12v2h4v-2', sys:'M5 4h14v6H5zM5 14h14v6H5zM8 7h1M8 17h1'
  };
  for (const el of document.querySelectorAll('#rail .tab, [data-go]')) {
    const d = icons[({measure:'scope',comm:'uart',pins:'io',auto:'seq'})[el.dataset.space] || el.dataset.space || el.dataset.go];
    el.insertAdjacentHTML('afterbegin', `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></svg>`);
    if (el.dataset.go) el.onclick = () => go(el.dataset.go);
  }
  const compact = matchMedia('(max-width: 900px)');
  function menu(open) {
    $('rail').classList.toggle('open', open);
    $('rail').inert = compact.matches && !open;
    $('scrim').hidden = !open;
    $('menu').setAttribute('aria-expanded', open);
    if (open) ($('rail').querySelector('.active') || $('rail').querySelector('button')).focus();
  }
  menu(false);
  compact.onchange = () => menu(false);
  $('menu').onclick = () => menu(true);
  $('scrim').onclick = () => menu(false);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && visible('term')) terminal(false);
    if (e.key === 'Escape' && !$('scrim').hidden) { menu(false); $('menu').focus(); }
  });
  $('tabs').addEventListener('click', e => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    const group = btn.dataset.group;
    lastTool[group] = btn.dataset.tab;
    const active = document.querySelector('[data-space="' + group + '"]');
    for (const item of document.querySelectorAll('[data-space]')) item.classList.toggle('active', item === active);
    for (const tool of $('tabs').children) {
      tool.hidden = tool.dataset.group !== group || ['home','dap','sys'].includes(group);
      tool.setAttribute('aria-pressed', tool === btn);
    }
    $('pageName').textContent = (active || btn).textContent;
    menu(false);
    window.scrollTo(0, 0);
    if (visible('home')) { renderLog(); drawPreview(); }
    schedule(0);
  });

  const history = [];
  let logFrame, dropped = 0;
  function record(type, content) {
    history.push({time:new Date(), type, content:String(content).slice(0, 512)});
    if (history.length > 1000) { history.shift(); dropped++; }
    if (!logFrame && visible('home')) logFrame = requestAnimationFrame(renderLog);
  }
  function event(line) {
    record(line.includes('OVERRUN') ? '错误' : line.startsWith('EVT UART') ? '串口' : '事件', line.slice(4));
  }
  function reply({line, key, quiet, lines}) {
    if (connecting && !lines[0].startsWith('ERR')) return;
    if (/^(PY (WRITE|READ|LOG)|LA (PACK|READ)|SCOPE READ)$/.test(key)) return;
    if (lines[0].startsWith('ERR')) record('错误', `${line} → ${lines[0]}`);
    else if (!quiet || /^(LA|PY|SCOPE) (START|RUN|SAVE|STOP|AUTO|ERASE)$/.test(key)) {
      record(key.startsWith('UART') ? '串口' : '命令', `${line} → ${lines[0]}`);
    }
  }
  const filtered = () => history.filter(r => !$('logFilter').value || r.type === $('logFilter').value);
  function renderLog() {
    logFrame = 0;
    const rows = filtered(), list = $('sessionRows');
    list.replaceChildren();
    for (const item of rows.slice(-60).reverse()) {
      const el = document.createElement('div');
      const time = item.time.toLocaleTimeString('zh-CN',{hour12:false});
      el.innerHTML = `<time>${time}</time><b>${item.type}</b><span></span>`;
      el.lastChild.textContent = item.content;
      el.dataset.type = item.type;
      list.append(el);
    }
    if (!rows.length) list.textContent = history.length ? '没有匹配的记录' : '连接、操作和设备事件会在此显示';
    $('logInfo').textContent = `显示 ${Math.min(rows.length,60)} / ${rows.length} 条 · 导出当前筛选结果${dropped ? ` · 已滚动移除 ${dropped} 条` : ''}`;
    $('logExport').disabled = !rows.length;
  }
  $('logFilter').onchange = renderLog;
  $('logClear').onclick = () => { history.length = dropped = 0; renderLog(); };
  $('logMark').onclick = () => {
    const title = prompt('输入标记内容')?.trim();
    if (title) { $('logFilter').value = ''; record('标记', title); }
  };
  $('logFilter').add(new Option('标记'));
  $('logExport').onclick = () => {
    const quote = v => '"' + v.replace(/^([\s]*[=+@-])/, "'$1").replaceAll('"','""') + '"';
    const rows = filtered().map(row => [row.time.toISOString(),row.type,quote(row.content)].join(','));
    download('iodock-session.csv', '\ufeff时间 (UTC),类型,内容\r\n'+rows.join('\r\n'), 'text/csv');
  };

  const channels = [0,1,2], samples = [];
  let board = null, timer, polling = false, epoch = 0;
  const active = () => board?.bench === '1' && !document.hidden;
  $('liveValues').innerHTML = channels.map(i => `<div style="color:${colors[i]}">ADC${i} <strong>—</strong></div>`).join('');
  function drawPreview() {
    const {ctx,width,height} = chartCanvas($('preview'),114);
    const y = mv => height - 7 - mv / 3300 * (height - 14);
    ctx.font = '11px Consolas,monospace';
    for (let i = 0; i <= 4; i++) {
      ctx.fillStyle = '#274454';
      ctx.fillRect(32, Math.round(y(i * 825)), width - 32, 1);
      if (i % 2 === 0) {
        ctx.fillStyle = '#9fbac6';
        ctx.fillText(String(i * .825), 0, y(i * 825) + 4);
      }
    }
    for (let i = 0; i <= 10; i++) {
      ctx.fillStyle = '#233e4e';
      ctx.fillRect(32 + (width-33) * i/10, 7, 1, height-14);
    }
    for (const i of channels) {
      $('liveValues').children[i].firstElementChild.textContent = samples.length ? `${(samples.at(-1).mv[i]/1000).toFixed(3)} V` : '—';
      ctx.strokeStyle = colors[i];
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (const s of samples) {
        const x = width - 2 - (samples.at(-1).time-s.time)/30000 * (width - 34);
        ctx.lineTo(x, y(s.mv[i]));
      }
      ctx.stroke();
    }
    $('sampleSpan').textContent = samples.length ? '最近 30 s' : '0–3.3 V';
  }
  new ResizeObserver(drawPreview).observe($('preview'));
  function resources(s) {
    const groups = $('pinGroups');
    let row = 0;
    function add(tab, title, detail, pins, busy = false) {
      let btn = groups.children[row++];
      if (!btn) {
        btn = document.createElement('button');
        btn.dataset.local = '';
        btn.innerHTML = '<strong></strong><span></span><small></small>';
        btn.onclick = () => go(tab);
        groups.append(btn);
      }
      btn.classList.toggle('used', busy);
      btn.firstChild.textContent = title;
      btn.children[1].textContent = detail || '—';
      btn.lastChild.textContent = pins;
    }
    const jobs = {LA:'逻辑采集',SWD:'SWD 调试',PY:'脚本运行',TEST:'脱机测试'};
    const labels = [jobs[s?.owner],s?.seq === '1' && '动作序列',s?.scope === '1' && '示波器', +s?.gen > 0 && '脉冲发生器', +s?.timing > 0 && '精准时序', +s?.adc >= 0 && !+s.scope && 'ADC 采样', +s?.leds > 0 && '灯带', +s?.pwm > 0 && 'PWM', +s?.stream > 0 && '串口透传', +s?.events > 0 && 'IO 事件'];
    $('resourceStatus').textContent = s ? labels.filter(Boolean).join(' · ') || '可用' : !board ? '等待连接' : board.bench ? '等待读取' : '需工具版 0.4';
    $('activity').textContent = s ? labels.filter(Boolean).join(' · ') || '板卡空闲' : $('resourceStatus').textContent;
    window.dockWork?.snapshot(s);
    window.dockStudio?.snapshot(s);
    const pins = Array.from({length:6}, (_,i) => {
      const bit = 1 << i;
      if (s?.owner === 'LA') return '采集';
      if (s?.owner === 'SWD' && i >= 3) return ['RST','CLK','DIO'][i - 3];
      if (i === 0 && s?.leds > 0) return '灯带';
      if (s?.pulses & bit) return '脉冲';
      return `${s?.inputs & bit ? '入' : '出'}${s?.levels & bit ? '1' : '0'}${s?.events & bit ? '↑↓' : ''}`;
    });
    add('io','IO1–6','','GP20–25',!!(s?.events | s?.pulses | s?.leds));
    const levels = groups.firstChild.children[1];
    if (s) {
      levels.replaceChildren(...pins.map((value,i) => {
        const pin = document.createElement('span');
        pin.className = 'level' + (s.levels & 1<<i ? ' high' : '');
        pin.textContent = value;
        pin.title = `${window.dockProjects?.alias('IO'+(i+1)) || 'IO'+(i+1)} · GP${i+20} · ${s.inputs & 1<<i ? '输入' : '输出'} · ${s.levels & 1<<i ? '高电平' : '低电平'}`;
        return pin;
      }));
    }
    add('pwm','PWM1–4',s?.hz?.split(',').map((v,i) => (s.gen & 1<<i) ? '脉冲' : (s.pwm & 1<<i) ? frequency(+v) : '关').join(' · '),'GP7–10',s?.pwm > 0 || s?.gen > 0);
    for (let i = 0; i < 2; i++) {
      const mode = Number(s?.nmea) === i + 1 ? '时序' : s?.stream & 1<<i ? '透传' : '';
      add('uart',`USART${i+1}`,s && `${s.uart.split(',')[i]} bps · RX ${s.rx.split(',')[i]} B ${mode}`,i ? 'GP4 / 5' : 'GP0 / 1',!!mode);
    }
    add('i2c','I²C',s && `${s.i2c} kHz`,'GP12 / 13');
    add('spi','SPI',s && frequency(+s.spi),'GP19 / 16 / 18 / 6');
    add('adc','ADC0–2',s && (s.adc < 0 ? '空闲' : `ADC${s.adc} · ${s.scope === '1' ? '示波器' : '连续采样'}`),'GP26–28',s?.adc >= 0);
    $('resourceHint').textContent = s?.owner === 'SWD' ? 'IO4–6 用于 SWD，退出调试后可重新采集。' : s?.owner === 'PY' ? '脚本运行期间由板端控制总线。' : s?.leds > 0 || (s?.events | s?.pulses) ? '数字采集前请先释放事件、脉冲和灯带。' : 'PWM2 与 PWM3 共享频率，IO4–6 可复用为 SWD。';
  }
  function schedule(delay) {
    clearTimeout(timer);
    if (!polling && active()) timer = setTimeout(refresh, delay);
  }
  async function refresh() {
    if (polling || !active()) return;
    const token = epoch;
    polling = true;
    try {
      const s = fields(checkReply(await sendCommand('BENCH STAT',{quiet:true})));
      if (token !== epoch || !active()) return;
      const uptime = +s.uptime;
      $('boardUptime').textContent = [Math.floor(uptime/3600),Math.floor(uptime/60)%60,uptime%60].map(t => String(t).padStart(2,'0')).join(':');
      resources(s);
      if (!visible('home')) return;
      if (+s.adc >= 0 || s.owner === 'PY' || +s.seq || chart.channel) {
        $('sampleState').textContent = '采样资源占用 · 已暂停预览';
        return;
      }
      const lines = await sendCommand('ADC READALL',{quiet:true});
      if (token !== epoch || !active()) return;
      checkReply(lines);
      const mv = [];
      for (const m of lines.join(' ').matchAll(/\bADC([0-2]) \d+ (\d+)mV/g)) mv[+m[1]] = +m[2];
      if (!channels.every(i => Number.isFinite(mv[i]))) throw Error('读数不完整');
      const time = performance.now();
      while (samples.length && time - samples[0].time > 30000) samples.shift();
      samples.push({time,mv});
      window.dockStudio?.analog(mv);
      $('sampleState').textContent = `实时预览 · ${now()}`;
      drawPreview();
    } catch (e) {
      if (token === epoch) $('sampleState').textContent = '暂停 · ' + e.message;
    } finally { polling = false; schedule(visible('home') ? 650 : 1750); }
  }
  document.addEventListener('visibilitychange', () => schedule(0));
  function connection(ready, device) {
    const next = ready ? device : null;
    if (next === board) return;
    epoch++;
    board = next;
    samples.length = 0;
    const free = board && (board.flash_mib * 1024 - board.fw_kib - board.reserved_kib);
    $('boardFree').textContent = free > 0 ? (free/1024).toFixed(2)+' MiB' : '—';
    $('boardFW').textContent = board?.fw || '—';
    $('boardIdentity').textContent = board?.uid ? `UID · ${board.uid}` : 'USB-C · 3.3 V 逻辑电平';
    $('boardUptime').textContent = '—';
    $('sampleState').textContent = board ? board.bench ? '正在读取…' : '实时总览需工具版 0.4 或更高版本' : '连接后显示板卡读数';
    record('连接', board ? `已连接 ${board.board} · ${board.fw}` : '已断开连接');
    resources(null);
    drawPreview();
    schedule(0);
  }

  let digital = null, metrics = [], edges = [];
  for (let i = 1; i <= 6; i++) $('meterRef').add(new Option('IO'+i, i));
  function measureDigital() {
    const names = ['信号','频率','周期','占空比','高电平','低电平','周期抖动','上升延迟','周期数'];
    const {data, rate, trigger, channel, triggerIndex} = digital || {};
    edges = Array.from({length:6}, (_,i) => {
      const rises = [], falls = [], mask = 1<<i;
      if (!data) return {rises,falls};
      if (!triggerIndex && trigger === 'RISE' && channel === i+1 && data[0] & mask) rises.push(0);
      for (let j = 1; j < data.length; j++) {
        if ((data[j] ^ data[j-1]) & mask) (data[j] & mask ? rises : falls).push(j);
      }
      return {rises,falls};
    });
    const ref = edges[$('meterRef').selectedIndex].rises[0];
    metrics = edges.map(({rises,falls},i) => {
      const n = Math.max(0, rises.length-1);
      const delay = rises.find(t => t >= ref) - ref;
      let high = 0, min = Infinity, max = 0, f = 0;
      for (let j = 0; j < n; j++) {
        const p = rises[j+1] - rises[j];
        while (falls[f] < rises[j]) f++;
        high += falls[f] - rises[j];
        min = Math.min(min,p); max = Math.max(max,p);
      }
      const total = rises.at(-1) - rises[0];
      return [`IO${i+1}`,n ? rate*n/total : null,n ? total/n/rate : null,n ? high*100/total : null,
        n ? high/n/rate : null,n ? (total-high)/n/rate : null,n > 1 ? (max-min)/rate : null,
        Number.isFinite(delay) ? delay/rate : null,n];
    });
    $('meterRows').innerHTML = metrics.map(row => {
      const values = row.map((v,i) => v == null ? '—' : i === 1 ? frequency(v) : i === 3 ? v.toFixed(2)+'%' : i > 1 && i < 8 ? duration(v) : v);
      return '<div>' + values.map((v,i) => `<span><small>${names[i]}</small>${v}</span>`).join('') + '</div>';
    }).join('');
    $('meterSave').disabled = $('meterWave').disabled = !digital;
  }
  function wave(data, source) {
    digital = data;
    if (!data) { $('meterSource').textContent = '等待采集或导入波形'; measureDigital(); return; }
    const summary = `${source} ${data.data.length.toLocaleString()} 点 · ${frequency(data.rate)} · 分辨率 ${duration(1/data.rate)}`;
    $('meterSource').textContent = summary;
    record('测量', '数字波形 · '+summary);
    measureDigital();
  }
  $('meterRef').onchange = measureDigital;
  $('meterWave').onclick = () => go('la');
  $('meterSave').onclick = () => download('iodock-meter.csv', 'channel,frequency_hz,period_s,duty_pct,high_s,low_s,jitter_pp_s,delay_from_IO'+$('meterRef').value+'_s,cycles\n' + metrics.map(row => row.join(',')).join('\n'), 'text/csv');
  measureDigital();
  resources(null);
  renderLog();
  window.dockBench = {connection, record, reply, event, wave, go, resources, rises:i => edges[i].rises, metric:i => metrics[i]};
})();
