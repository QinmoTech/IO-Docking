'use strict';
(() => {
  const {fields, download, duration, frequency} = dockTools;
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
  const lastTool = {home:'home',measure:'la',pins:'io',comm:'uart',auto:'check',dap:'dap',projects:'projects',files:'files'};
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
    camera:'M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    timing:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2', term:'M3 4h18v16H3zM7 9l3 3-3 3M13 15h4',
    kit:'M3 7h18v13H3zM8 7V4h8v3M3 12h18M10 12v2h4v-2',
    sys:'M9.6 3.8 10.3 2h3.4l.7 1.8 2.4 1.4 1.9-.3 1.8 3-1.3 1.5v3l1.3 1.6-1.8 3-2-.3-2.3 1.4-.7 2h-3.4l-.7-2-2.4-1.4-1.9.3-1.8-3 1.3-1.6v-3L3.5 8l1.8-3 2 .3zM15 11a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    projects:'M2.5 6a2 2 0 0 1 2-2h5l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2zM3 10h18',
    files:'M3 13l2.8-8h12.4l2.8 8v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 13h18M15 16.5h2.5',
    check:'M9 5H5v16h14V5h-4M9 3h6v4H9zM8 14l3 3 5-6',
    menu:'M3 6h18M3 12h18M3 18h18',close:'M6 6l12 12M6 18 18 6',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
    usb:'M9 3v5m6-5v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
    history:'M3 5v5h5M3 10a9 9 0 1 1 1.5 7M12 7v5l3 2'
  };
  function icon(name) {
    return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[name]}"/></svg>`;
  }
  const spaceIcons = {measure:'scope',comm:'uart',pins:'io',auto:'seq'};
  for (const el of document.querySelectorAll('[data-space], [data-go], [data-icon]')) {
    const {space,go:target,icon:name} = el.dataset;
    if (!el.matches('.link-button')) el.insertAdjacentHTML('afterbegin',icon(name || spaceIcons[space] || space || target));
    if (target) el.onclick = () => go(target);
  }
  const compact = matchMedia('(max-width: 900px)');
  function menu(open) {
    $('sidebar').classList.toggle('open',open);
    $('sidebar').inert = compact.matches && !open;
    for (const el of document.querySelectorAll('header, main, #tabs, #dockBar')) el.inert = open;
    $('scrim').hidden = !open;
    $('menu').setAttribute('aria-expanded',open);
    if (open) ($('sidebar').querySelector('.active') || $('rail').querySelector('button')).focus();
  }
  menu(false);
  compact.onchange = () => menu(false);
  $('menu').onclick = () => menu(true);
  $('scrim').onclick = $('menuClose').onclick = () => { menu(false); $('menu').focus(); };

  const finder = $('finder'), input = $('findInput'), results = $('findResults');
  const pages = Array.from($('tabs').children);
  const keywords = {
    home:'工作台 仪表盘 会话记录 引脚资源', la:'数字波形 触发 协议解码 UART Modbus RTU SPI I2C PWM NEC 1-Wire WS2812',
    scope:'模拟波形 电压 FFT 频谱', uart:'串口助手 UART UART1 UART2 USART1 USART2 Modbus 透传 绘图', i2c:'IIC 扫描 寄存器',
    kit:'校验 CRC 进制转换', io:'GPIO 电平 IO1 IO2 IO3 IO4 IO5 IO6 灯带 WS2812',
    pwm:'PWM1 PWM2 PWM3 PWM4 低频 1Hz 扫频 占空比', timing:'激光雷达与相机同步 雷达相机同步 雷达同步 相机触发 同步触发 外触发 LiDAR Fast-LIVO PPS NMEA GPRMC UTC 校时 典型应用',
    check:'在线检查 脱机方案 测试记录 报告', py:'脚本 Python main.py', seq:'序列脚本', dap:'CMSIS-DAP 探针',
    sys:'固件 烧录 配置 波特率 设备信息', projects:'本地 保存 导入 导出 引脚别名', files:'文件库 板载脚本 方案库 上传 下载'
  };
  const destinations = pages.map(({dataset,textContent}) => ({
    id:dataset.tab, name:dataset.tab === 'timing' ? '精准时序 · 雷达与相机同步' : textContent, group:document.querySelector('[data-space="'+dataset.group+'"]')?.textContent
  }));
  destinations.push({id:'adc',name:'ADC 连续采样与阈值',group:'测量'},
    {id:'meter',name:'六通道计量 · 频率与脉宽',group:'测量'},{id:'term',name:'命令终端'});
  const recent = lsGet('iodock.recent','').split(',').filter(id => destinations.some(item => item.id === id));
  const normalize = s => s.normalize('NFKC').toLowerCase().replace(/[\s-]/g,'');
  function search() {
    const q = normalize(input.value);
    results.replaceChildren();
    const matches = destinations.filter(({id,name,group}) =>
      [name,id,group,keywords[id]].some(text => text && normalize(text).includes(q)));
    const rank = item => {
      if (q) return normalize(item.name).includes(q) || item.id === q ? 0 : 1;
      return recent.includes(item.id) ? recent.indexOf(item.id) : recent.length;
    };
    for (const {id,name,group} of matches.sort((a,b) => rank(a)-rank(b))) {
      const button = document.createElement('button');
      const hint = !q && recent.includes(id) ? '最近使用' : group !== name ? group : '';
      button.innerHTML = icon(id);
      const detail = document.createElement('small');
      detail.textContent = hint || '';
      button.append(name,detail);
      button.onclick = () => {
        finder.close();
        if (id === 'uart' && /^us?art[12]$/.test(q)) $('serialPort').value = q.at(-1);
        if (id === 'term') terminal(true);
        else go(id);
      };
      results.append(button);
    }
    if (!matches.length) results.innerHTML = '<p>没有匹配的工具，试试「串口」或「ADC」</p>';
    results.scrollTop = 0;
  }
  function openFinder() {
    if (!$('scrim').hidden) { menu(false); $('menu').focus(); }
    input.value = '';
    search();
    finder.showModal();
    input.focus();
  }
  if (/Mac|iPhone|iPad/.test(navigator.platform)) $('toolSearch').querySelector('kbd').textContent = '⌘ K';
  for (const trigger of document.querySelectorAll('[data-search]')) trigger.onclick = openFinder;
  $('findClose').onclick = () => finder.close();
  finder.onclick = e => { if (e.target === finder) finder.close(); };
  input.oninput = search;
  finder.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && e.target === input) {
      e.preventDefault();
      results.querySelector('button')?.click();
      return;
    }
    if (!['ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const items = [input,...results.querySelectorAll('button')];
    const i = items.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1);
    items[(i+items.length)%items.length].focus();
  };
  document.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (!finder.open) openFinder();
      return;
    }
    if (finder.open || e.key !== 'Escape') return;
    if (!$('scrim').hidden) $('scrim').click();
    else if (visible('term')) terminal(false);
  });
  $('tabs').addEventListener('click', e => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    const {group,tab} = btn.dataset;
    lastTool[group] = tab;
    if (tab !== 'home' && recent[0] !== tab) {
      const index = recent.indexOf(tab);
      if (index >= 0) recent.splice(index,1);
      recent.unshift(tab);
      recent.splice(4);
      lsSet('iodock.recent',recent.join(','));
    }
    const active = document.querySelector('[data-space="'+group+'"]');
    for (const item of document.querySelectorAll('[data-space], #settings')) {
      const selected = item === (active || $('settings'));
      item.classList.toggle('active',selected);
      if (selected) item.setAttribute('aria-current','page');
      else item.removeAttribute('aria-current');
    }
    const single = pages.filter(item => item.dataset.group === group).length === 1;
    for (const tool of pages) {
      tool.hidden = single || tool.dataset.group !== group;
      tool.setAttribute('aria-pressed', tool === btn);
    }
    $('pageName').textContent = (active || btn).textContent;
    menu(false);
    window.scrollTo(0,0);
    if (!btn.matches(':focus')) $('pageName').focus({preventScroll:true});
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
    const empty = history.length === 0;
    list.hidden = $('logInfo').hidden = $('logExport').hidden = $('logFilter').hidden = $('logClear').hidden = empty;
    $('sessionEmpty').hidden = !empty;
    if (!rows.length && !empty) list.textContent = '没有匹配的记录';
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
  const traceColors = ['#0071e3','#9654da','#ce6800'];
  $('liveValues').innerHTML = channels.map(i =>
    '<div style="--trace:'+traceColors[i]+'">ADC'+i+'<strong>—</strong></div>').join('');
  $('openScope').onclick = () => {
    const demo = !board && !window.dockScope.current();
    go('scope');
    if (demo) $('scopeDemo').click();
  };
  function drawPreview() {
    if (!visible('home')) return;
    const live = !!board;
    $('previewDemo').hidden = live;
    $('liveValues').hidden = !live;
    $('openScope').textContent = live || window.dockScope?.current() ? '打开示波器' : '分析示例';
    const elapsed = samples.length ? samples.at(-1).time - samples[0].time : 0;
    const windowMs = Math.max(2000, Math.ceil(elapsed/1000)*1000);
    $('sampleSpan').textContent = samples.length ? '最近 '+windowMs/1000+' s' : '0–3.3 V';
    const canvas = $('preview');
    canvas.setAttribute('aria-label',live?'三个 ADC 通道的最近电压读数':'1 kHz 模拟示例信号');
    const {ctx,width,height} = chartCanvas(canvas,canvas.clientHeight);
    const y = mv => height - 7 - mv / 3300 * (height - 14);
    const left = live ? 32 : 0;
    ctx.font = '11px system-ui,sans-serif';
    for (let i=0; i<=4; i++) {
      ctx.fillStyle = '#e8ecf1';
      ctx.fillRect(left, Math.round(y(i * 825)), width-left, 1);
      if (live && i%2 === 0) {
        ctx.fillStyle = '#6e7480';
        ctx.fillText(String(i*.825),0,y(i*825)+4);
      }
    }
    if (!live) {
      // Preview five periods of the same offline sample used by the scope.
      ctx.beginPath();
      for (let i=0; i<=320; i++) ctx.lineTo(i*width/320,y(dockTools.demoSample(i)*3300/4095));
      ctx.strokeStyle = traceColors[0];
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.lineTo(width,height); ctx.lineTo(0,height);
      const fill = ctx.createLinearGradient(0,0,0,height);
      fill.addColorStop(0,'#178bff38'); fill.addColorStop(1,'#178bff02');
      ctx.fillStyle = fill;
      ctx.fill();
      return;
    }
    for (const i of channels) {
      $('liveValues').children[i].firstElementChild.textContent = samples.length ? (samples.at(-1).mv[i]/1000).toFixed(3)+' V' : '—';
      ctx.strokeStyle = ctx.fillStyle = traceColors[i];
      ctx.lineWidth = 2;
      ctx.beginPath();
      let previous = -Infinity;
      for (const s of samples) {
        const x = width - 4 - (samples.at(-1).time-s.time)/windowMs * (width - left - 4);
        if (s.time-previous > 2000) ctx.moveTo(x, y(s.mv[i]));
        else ctx.lineTo(x, y(s.mv[i]));
        previous = s.time;
      }
      ctx.stroke();
      if (samples.length) {
        ctx.beginPath();
        ctx.arc(width-4,y(samples.at(-1).mv[i]),3,0,2*Math.PI);
        ctx.fill();
      }
    }
  }
  drawPreview();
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
        btn.onclick = () => {
          if (tab === 'uart') $('serialPort').value = title.at(-1);
          go(tab);
        };
        groups.append(btn);
      }
      btn.classList.toggle('used', busy);
      btn.title = '打开' + title;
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
    add('pwm','PWM1–4',s?.hz?.split(',').map((v,i) => {
      if (s.timing & 1<<i) return '时序占用';
      if (s.gen & 1<<i) return '脉冲';
      return s.pwm & 1<<i ? frequency(+v) : '关';
    }).join(' · '),'GP7–10',s?.pwm > 0 || s?.gen > 0 || s?.timing > 0);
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
    $('sampleState').textContent = board ? board.bench ? '正在读取…' : '实时总览需工具版 0.4 或更高版本' : '连接后显示 3 路 ADC 实时电压';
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
