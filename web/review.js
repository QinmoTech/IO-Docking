'use strict';
(() => {
  const {duration, download, setStatus} = dockTools;
  const instruments = {digital:dockTools, analog:dockScope};
  const selected = () => +$('laMeasure').value;
  const references = {digital:null, analog:null};
  const results = {};
  let gain = 1, offset = 0, board, job;
  const calibrate = v => gain * v + offset;
  const number = id => {
    const el = $(id);
    if (!el.value || !el.validity.valid) throw Error('请检查' + el.parentElement.firstChild.textContent);
    return el.valueAsNumber;
  };
  const samples = wave => wave.data || wave.raw;
  const origin = wave => Math.max(0, wave.triggerIndex ?? wave.index ?? 0);
  function rule(kind) {
    if (kind === 'digital') {
      const ms = number('periodMs'), tol = number('toleranceMs');
      if (tol >= ms) throw Error('容差必须小于周期');
      return {ms,tol,channel:selected(),title:`IO${selected()} · ${ms} ± ${tol} ms`};
    }
    const min = number('voltMin'), max = number('voltMax');
    if (min > max) throw Error('下限不能高于上限');
    return {min,max,title:`ADC${$('scopePin').value} · ${min} 至 ${max} V`};
  }
  function periods(wave, {channel,ms,tol}) {
    const rises = dockBench.rises(channel-1), errors = [];
    const goal = ms * wave.rate / 1000;
    if (goal < 2) throw Error('采样率不足，请提高采样率');
    if (rises.length < 2) throw Error('无完整周期，请延长采样窗口或检查接线');
    for (let i = 1; i < rises.length; i++) {
      const start = rises[i-1], end = rises[i], delta = end-start;
      if (Math.abs(delta-goal) <= tol*wave.rate/1000 + 1e-8) continue;
      const late = delta > goal, point = late ? start+goal : end;
      const reason = late ? '预期上升沿缺失或迟到' : '上升沿提前';
      errors.push({start,end,point,detail:`第 ${i} 周期 · ${duration(start/wave.rate)} – ${duration(end/wave.rate)} · ${duration(point/wave.rate)} ${reason}`});
    }
    return {errors, total:rises.length-1, unit:'周期'};
  }
  function voltage(wave, {min,max}) {
    const errors = [];
    let bad = 0, active;
    wave.volts.forEach((v,i) => {
      if (v >= min && v <= max) { active = null; return; }
      bad++;
      if (active) { active.end = i+1; return; }
      active = {start:i,end:i+1,point:i,detail:`${duration(i/wave.rate)} · ${v.toFixed(4)} V`};
      errors.push(active);
    });
    return {errors,total:wave.raw.length,unit:'点',bad};
  }
  function compare(kind) {
    const wave = instruments[kind].current(), ref = references[kind];
    $(kind+'Ref').disabled = !wave;
    $(kind+'Clear').hidden = !ref;
    const info = $(kind+'Compare');
    if (!ref) { info.textContent = '保存当前波形，可与下一次采集叠加对比'; return; }
    info.textContent = `虚线参考 · ${ref.data ? 'IO1–6' : 'ADC'+ref.ch} · ${samples(ref).length} 点 · ${duration(1/ref.rate)} / 点`;
    if (!wave) return;
    let sum = 0, count = 0;
    const bit = 1 << (selected()-1);
    samples(wave).forEach((v,i) => {
      const j = Math.round((i-origin(wave))*ref.rate/wave.rate+origin(ref));
      if (j < 0 || j >= samples(ref).length) return;
      sum += wave.data ? Number(!!((ref.data[j]^v) & bit)) : (wave.volts[i]-calibrate(ref.raw[j]*3.3/4095))**2;
      count++;
    });
    if (count) info.textContent += wave.data ? ` · IO${selected()} 电平差异 ${(100*sum/count).toFixed(2)}%` : ` · 均方根误差 ${Math.sqrt(sum/count).toFixed(4)} V`;
  }
  function update(kind) {
    compare(kind);
    const enabled = $(kind+'Enable').checked, wave = instruments[kind].current();
    let summary = '', errors = [], pass = false;
    if (enabled) {
      try {
        if (!wave) throw Error('等待采集或导入波形');
        const result = kind === 'digital' ? periods(wave,rule(kind)) : voltage(wave,rule(kind));
        errors = result.errors;
        pass = !errors.length;
        const source = wave.data ? 'IO'+selected() : 'ADC'+wave.ch;
        summary = `${source} · ${pass ? '通过' : '未通过'} · ${result.bad ?? errors.length} / ${result.total} ${result.unit}异常`;
      } catch (e) { summary = e.message; }
    }
    results[kind] = {errors,summary,pass,index:0};
    $(kind+'Next').hidden = !errors.length;
    $(kind+'Next').textContent = '定位异常';
    $(kind+'Prev').hidden = errors.length < 2;
    render(kind);
  }
  function render(kind) {
    const {errors,index,pass,summary} = results[kind];
    const detail = errors.length ? ` · ${index+1}/${errors.length} · ${errors[index].detail}` : '';
    setStatus(kind+'Result',summary+detail,!pass && !!summary);
  }
  function locate(kind,step) {
    const result = results[kind], n = result.errors.length;
    if (!n) return;
    result.index = (result.index+step+n)%n;
    render(kind);
    const {start,end} = result.errors[result.index];
    const size = Math.max(40,(end-start)*1.4);
    instruments[kind].view(size,(start+end-size)/2);
    $(kind==='digital'?'traces':'scopePlot').scrollIntoView({block:'center'});
    $(kind+'Next').textContent = n > 1 ? '下一个' : '定位异常';
  }
  function shade(ctx, kind, x, top, height) {
    const result = results[kind];
    if (!result?.errors.length) return;
    ctx.fillStyle = '#ff76501f';
    for (const {start,end} of result.errors) ctx.fillRect(x(start),top,Math.max(1,x(end)-x(start)),height);
    const {point} = result.errors[result.index];
    ctx.fillStyle = '#ff966f';
    ctx.fillRect(x(point),top,2,height);
  }
  // Align trigger timestamps when available. Untriggered records start at t = 0.
  function overlay(ctx, kind, x, y, from, to) {
    const ref = references[kind];
    if (!ref) return;
    const wave = instruments[kind].current();
    const scale = wave.rate/ref.rate, shift = origin(wave)-origin(ref)*scale;
    const first = Math.max(0, Math.floor((from-shift)/scale));
    const last = Math.min(samples(ref).length, Math.ceil((to-shift)/scale)+1);
    if (first >= last) return;
    ctx.setLineDash([5,4]);
    ctx.lineWidth = 1.35; ctx.strokeStyle = '#ffe2aecc'; ctx.beginPath();
    let prev;
    for (let i = first; i < last; i++) {
      const px = x(i*scale+shift), py = y(samples(ref)[i]);
      if (ref.data && prev === py && i+1 !== last) continue;
      if (ref.data && prev != null) ctx.lineTo(px,prev);
      ctx.lineTo(px,py); prev = py;
    }
    ctx.stroke(); ctx.setLineDash([]);
  }
  function drawDigital(ctx,{start,span,left,width,lane,top}) {
    const x = i => left+(i-start)*width/span;
    ctx.save(); ctx.beginPath(); ctx.rect(left,top,width,lane*6); ctx.clip();
    shade(ctx,'digital',x,top+(selected()-1)*lane,lane);
    if (references.digital) {
      for (let ch = 0; ch < 6; ch++) {
        overlay(ctx,'digital',x,v => top+(ch+((v>>ch)&1 ? .23 : .77))*lane,start,start+span);
      }
    }
    ctx.restore();
  }
  function drawAnalog(ctx,{start,span,x,y,w,h}) {
    ctx.save(); ctx.beginPath(); ctx.rect(52,16,w,h); ctx.clip();
    shade(ctx,'analog',x,16,h);
    overlay(ctx,'analog',x,v => y(calibrate(v*3.3/4095)),start,start+span);
    ctx.restore();
  }
  function refresh(kind) {
    if (kind === 'digital') {
      dockTools.decode();
    } else { update(kind); dockScope.draw(); }
  }
  function calibration() {
    try {
      const next = number('voltGain'), mv = number('voltOffset');
      gain = next; offset = mv/1000;
      dockScope.calibrate(); refresh('analog');
    } catch (e) {
      $('voltGain').value = gain; $('voltOffset').value = offset*1000;
      toast(e.message,'error');
    }
  }
  for (const id of ['voltGain','voltOffset']) $(id).onchange = calibration;
  for (const [kind,tool] of Object.entries(instruments)) {
    $(kind+'Ref').onclick = () => { references[kind] = tool.current(); refresh(kind); };
    $(kind+'Clear').onclick = () => { references[kind] = null; refresh(kind); };
    $(kind+'Check').onclick = () => { $(kind+'Enable').checked = true; refresh(kind); };
    for (const id of [kind+'Enable',...(kind==='digital'?['periodMs','toleranceMs']:['voltMin','voltMax'])]) {
      $(id).onchange = () => { if (id !== kind+'Enable') $(kind+'Enable').checked = true; refresh(kind); };
    }
    $(kind+'Next').onclick = e => locate(kind,+(e.target.textContent==='下一个'));
    $(kind+'Prev').onclick = () => locate(kind,-1);
    $(kind+'Auto').onclick = () => {
      $(kind+'Check').click(); $('checkKind').value = kind; dockBench.go('check');
    };
    update(kind);
  }

  $('laFitPeriods').onclick = () => {
    try {
      const period = rule('digital').ms / 1000;
      const rates = Array.from($('laRate').options, o => +o.value);
      const rate = rates.filter(r => period*r*3 <= 65536 && period*r >= 2).at(-1);
      if (!rate) throw Error('当前采样范围无法容纳三个完整周期');
      $('laTrigger').value = 'NOW'; $('laPre').value = 0;
      $('laDepth').value = 65536; $('laRate').value = rate;
      $('laRate').onchange();
      $('laStart').scrollIntoView({block:'center'});
      toast('已匹配 '+dockTools.frequency(rate)+' · '+duration(65536/rate));
    } catch (e) { toast(e.message,'error'); }
  };

  const rows = [];
  let report;
  function plan() {
    const kind = $('checkKind').value, ch = +$('checkChannel').value;
    if (instruments[kind]) return {...rule(kind),kind};
    const value = $('checkValue').value.trim();
    if (kind === 'io') {
      if (!/^[01]$/.test(value)) throw Error('电平请输入 0 或 1');
      return {kind,ch,expected:+value,title:`IO${ch} = ${value}`};
    }
    if (kind === 'adc') return {...rule('analog'),kind,ch,title:`ADC${ch} · ${number('voltMin')} 至 ${number('voltMax')} V`};
    const addr = i2cTargetAddr(), reg = hexByte($('i2cReg').value), expected = hexByte(value);
    return {kind,addr,reg,expected,title:`I²C 0x${i2cHex(addr)} · 寄存器 0x${i2cHex(reg)} = 0x${i2cHex(expected)}`};
  }
  function controls() {
    const kind = $('checkKind').value, wave = !!instruments[kind];
    $('checkInput').hidden = !['adc','io'].includes(kind);
    $('checkLimit').hidden = wave || kind === 'adc';
    $('checkLimit').firstChild.textContent = kind === 'i2c' ? '预期字节 (HEX)' : '预期电平 (0/1)';
    $('checkEdit').hidden = kind === 'io';
    $('checkReplay').hidden = !wave;
    $('checkPython').hidden = wave;
    $('checkConfig').inert = !!job;
    for (const id of ['checkReplay','checkEdit','checkPython','checkFail']) $(id).disabled = !!job;
    $('checkReplay').disabled = !!job || !instruments[kind]?.current();
    $('checkRun').disabled = !!job || !board || (wave && !+board[kind==='analog'?'scope':'la']);
    $('checkStop').disabled = !job; $('checkCsv').disabled = !rows.length;
    $('checkReport').disabled = !!job || !rows.length;
    $('planAdd').hidden = wave;
    $('planAdd').disabled = !!job;
    window.dockOffline?.controls();
    try { $('checkPlan').textContent = plan().title; }
    catch (e) { $('checkPlan').textContent = e.message; }
  }
  function channelOptions() {
    const io = $('checkKind').value === 'io';
    $('checkChannel').replaceChildren();
    for (let i = 0; i < (io ? 6 : 3); i++) $('checkChannel').add(new Option(io?'IO'+(i+1):'ADC'+i,io?i+1:i));
    controls();
  }
  async function measure(p, replay, task) {
    const instrument = instruments[p.kind];
    if (instrument) {
      $(p.kind+'Enable').checked = true;
      const previous = instrument.current();
      if (!replay) {
        if (dockScope.active() || dockTools.busy() || chart.channel) throw Error('请先停止其他采集');
        task.instrument = instrument;
        await instrument.sample();
        task.instrument = null;
        if (!instrument.current() || previous === instrument.current()) throw Error($(p.kind==='digital'?'laStatus':'scopeStatus').textContent || '未取得新波形');
      }
      refresh(p.kind);
      const r = results[p.kind];
      return {pass:r.pass,detail:r.summary+(r.errors.length?' · '+r.errors[0].detail:'')};
    }
    if (p.kind === 'io') {
      const value = (await checkedCommand(`IO READ IO${p.ch}`)).match(/ (HIGH|LOW)$/);
      if (!value) throw Error('电平响应无效');
      return {pass:Number(value[1]==='HIGH')===p.expected, detail:value[1]};
    }
    if (p.kind === 'adc') {
      const raw = (await checkedCommand(`ADC READ ADC${p.ch}`)).match(/ (\d+) \d+mV$/);
      if (!raw) throw Error('ADC 响应无效');
      const v = calibrate(+raw[1]*3.3/4095);
      return {pass:v >= p.min && v <= p.max, detail:v.toFixed(4)+' V'};
    }
    const [value] = await i2cReadRaw(p.addr,p.reg,1);
    return {pass:value===p.expected,detail:'0x'+i2cHex(value)};
  }
  function cancel() {
    if (!job) return;
    job.cancel = true;
    job.instrument?.stop();
    job.wake?.();
  }
  async function run(replay) {
    if (job) return;
    const p = plan(), count = replay ? 1 : number('checkRepeat'), delay = replay ? 0 : number('checkDelay');
    if (replay && p.kind==='analog' && dockScope.current()) p.title = 'ADC'+dockScope.current().ch+' · '+p.min+' 至 '+p.max+' V';
    const task = job = {cancel:false};
    let passed = 0;
    const source = replay ? '离线回放' : '板卡实测';
    report = {name:$('projectName').value.trim() || '未命名工程', source, board:replay?null:board, total:count, start:new Date().toISOString(),
      rules:[p.title], delay, repeat:count, stop:$('checkFail').checked, rows};
    rows.length = 0; $('checkRows').replaceChildren(); controls();
    try {
      for (let i = 1; i <= count && !task.cancel; i++) {
        setStatus('checkResult',`${source} · 第 ${i} / ${count} 次，已通过 ${passed} 次`);
        let r;
        try { r = await measure(p,replay,task); }
        catch (e) { r = {pass:false,detail:e.message}; }
        if (task.cancel) break;
        if (r.pass) passed++;
        const state = r.pass ? '通过' : '失败';
        rows.push([new Date().toISOString(),source,i,p.title,state,r.detail]);
        const row = document.createElement('div');
        row.textContent = `${i} · ${state} · ${r.detail}`;
        row.toggleAttribute('data-error',!r.pass);
        $('checkRows').prepend(row);
        if (!r.pass && $('checkFail').checked) break;
        if (i < count) await new Promise(resolve => {
          const timer = setTimeout(resolve,delay);
          task.wake = () => { clearTimeout(timer); resolve(); };
        });
      }
      const message = `${source} · ${task.cancel?'已取消':'已结束'} · 通过 ${passed} · 失败 ${rows.length-passed} · 已执行 ${rows.length}/${count}`;
      setStatus('checkResult',message,passed!==rows.length || task.cancel);
      report.cancelled = task.cancel;
      report.elapsed = Date.now() - Date.parse(report.start);
      dockBench.record('测量',message);
    } finally { job = null; controls(); }
  }
  $('checkKind').onchange = channelOptions;
  $('checkChannel').onchange = $('checkValue').oninput = controls;
  $('checkRun').onclick = () => action(run(false));
  $('checkReplay').onclick = () => action(run(true));
  $('checkStop').onclick = cancel;
  $('checkEdit').onclick = () => {
    const kind = $('checkKind').value;
    dockBench.go(kind==='digital'?'la':kind==='i2c'?'i2c':'scope');
    if (kind==='i2c') $('registerPanel').open = true;
    $(kind==='i2c'?'registerPanel':kind==='digital'?'digitalReview':'analogReview').scrollIntoView({block:'center'});
  };
  $('checkPython').onclick = () => action((async () => {
    const p = plan(), count = number('checkRepeat'), delay = number('checkDelay');
    let setup, test;
    if (p.kind === 'io') {
      setup = `from iodock import IO\nsensor = IO(${p.ch}, IO.IN)`;
      test = `sensor.read() == ${p.expected}`;
    } else if (p.kind === 'adc') {
      setup = `from iodock import ADC\nsensor = ADC(${p.ch})`;
      test = `${p.min} <= sensor.read() * 3.3 / 4095 * ${gain} + (${offset}) <= ${p.max}`;
    } else {
      setup = `from iodock import I2C\nbus = I2C(${$('i2cRate').value})`;
      test = `bus.read(${p.addr}, 1, reg=${p.reg})[0] == ${p.expected}`;
    }
    dockComm.script(`from time import sleep_ms\n${setup}\nfor i in range(${count}):\n    ok = ${test}\n    print(i + 1, ok)\n${$('checkFail').checked?'    if not ok:\n        break\n':''}    sleep_ms(${delay})\n`);
  })());
  $('checkReport').onclick = () => dockOffline.report(report);
  $('checkCsv').onclick = () => {
    const lines = rows.map(r => r.map(v => '"'+String(v).replace(/^(\s*[=+@-])/,"'$1").replaceAll('"','""')+'"').join(','));
    download('iodock-checks.csv','\ufeff时间 (UTC),来源,序号,检查条件,结果,读数\r\n'+lines.join('\r\n'),'text/csv');
  };
  $('tabs').addEventListener('click', () => {
    if (!$('tab-check').classList.contains('active')) cancel();
    controls();
  });
  function connection(ready,device) {
    board = ready ? device : null;
    if (!board) cancel();
    controls();
  }
  channelOptions();
  window.dockReview = {connection,update,drawAnalog,drawDigital,calibrate,calibration,references,channelOptions,plan,controls,
    busy:() => !!job,
    checking:pin => $('digitalEnable').checked && pin === selected(),
    periodErrors:() => new Set(results.digital.errors.map(e => e.start))};
})();
