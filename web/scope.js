'use strict';
(() => {
  const {setStatus, fields, duration, frequency, download, bytesFrom, wait} = dockTools;
  const status = (message,error) => setStatus('scopeStatus',message,error);
  let board = null, job = null, trace = null, spectrum = null, fft = false, auto = false;
  let start = 0, span = 0, cursors = [];
  const visible = () => $('tab-scope').classList.contains('active');
  const voltage = v => v.toFixed(3)+' V';
  const rawToVolt = v => v * 3.3 / 4095;
  const mode = () => $('scopeTrigger').value;
  const values = () => fft ? spectrum : trace?.volts;
  function controls() {
    const run = !!job, live = Number(board?.scope) > 0;
    $('scopeSingle').disabled = $('scopeLoop').disabled = run || !live || chart.busy || !!chart.channel;
    $('scopeStop').disabled = !run || job.stop;
    $('scopeImport').disabled = $('scopeDemo').disabled = run;
    for (const el of $('scopeConfig').querySelectorAll('select,input')) el.disabled = run;
    $('scopeLevel').disabled = $('scopePre').disabled = run || mode() === 'NOW';
    $('scopeLevel').parentElement.hidden = $('scopePre').parentElement.hidden = mode() === 'NOW';
    const period = duration($('scopeDepth').value / $('scopeRate').value);
    $('scopePlan').textContent = chart.channel ? '请先停止 ADC 连续采样' : `${period} / 窗口${mode() === 'NOW' ? '' : ' · 等待触发上限 10 s'}`;
    for (const id of ['timeView','fftView','scopeExport','scopeFit','scopeIn','scopeOut','scopePan','scopeScale']) $(id).disabled = !trace;
  }
  function connection(ready, device) {
    const next = ready ? device : null;
    if (next !== board) {
      board = next;
      job = null;
      status(!board ? '等待连接' : board.scope ? '就绪' : '实测需工具版 0.4 或更高版本');
    }
    controls();
  }
  function stop() {
    if (job) { job.stop = true; controls(); }
  }
  async function command(line, task) {
    if (task !== job) throw Error('已断开');
    const reply = await sendCommand('SCOPE ' + line, {quiet:true});
    if (task !== job) throw Error('已断开');
    return checkReply(reply);
  }
  async function capture(task) {
    const rate = Number($('scopeRate').value), n = Number($('scopeDepth').value);
    const ch = Number($('scopePin').value), trigger = mode();
    const level = trigger === 'NOW' ? 0 : numberValue('scopeLevel');
    const pre = trigger === 'NOW' ? 0 : Number($('scopePre').value);
    const {id} = fields(await command(`START ${ch} ${rate} ${n} ${trigger} ${level} ${pre} 10000`, task));
    task.running = true;
    let info;
    while (!task.stop) {
      info = fields(await command('STAT',task));
      if (info.id !== id) { task.running = false; throw Error('采集已被另一条命令替换'); }
      if (info.state === 'DONE') break;
      if (info.state === 'TIMEOUT') throw Error('等待超时，请检查阈值和信号');
      if (info.state === 'OVERRUN') throw Error('采样缓冲溢出，请降低采样率');
      if (!['RUN','WAIT'].includes(info.state)) throw Error('采集已终止');
      status(info.state === 'WAIT' ? '等待触发…' : '采样中…');
      await wait(55);
    }
    if (task.stop) return;
    task.running = false;
    if (!/^\d+$/.test(info.id) || +info.channel !== ch || +info.samples !== n || +info.rate !== rate || +info.trigger !== Math.floor(n * pre / 100)) throw Error('采集参数不匹配');
    const raw = new Uint16Array(n);
    for (let pos = 0; pos < n; pos += 96) {
      if (task.stop) return;
      const count = Math.min(96, n - pos);
      const reply = await command(`READ ${info.id} ${pos} ${count}`,task);
      const bytes = bytesFrom(reply, pos, count * 2);
      for (let i = 0; i < count; i++) {
        const v = bytes[2*i] + bytes[2*i+1] * 256;
        if (v > 4095) throw Error('ADC 读数超出范围');
        raw[pos+i] = v;
      }
      status(`读取 ${Math.round((pos+count)*100/n)}%`);
    }
    if (!task.stop) show({raw, rate, ch, index:trigger === 'NOW' ? -1 : +info.trigger}, `实测 · ${now()}`);
  }
  async function acquire(loop) {
    if (job || !board) return;
    const task = job = {stop:false, running:false};
    updateAdcControls();
    try {
      do {
        status('正在启动…');
        await capture(task);
        if (!loop || task.stop) break;
        await wait(120);
      } while (task === job && !task.stop && visible() && !document.hidden);
      if (task.stop && task === job) status('采集已停止');
    } catch (e) {
      if (task === job) { status(e.message,true); dockBench.record('错误',e.message); }
    } finally {
      if (task === job && task.running) {
        try { await command('STOP',task); } catch (e) { if (task === job) status(e.message,true); }
      }
      if (task === job) { job = null; updateAdcControls(); }
    }
  }

  // Remove DC and correct the coherent gain of a periodic Hann window.
  function transform(data, mean) {
    const n = 2 ** Math.ceil(Math.log2(data.length));
    const real = new Float64Array(n), imag = new Float64Array(n);
    for (let i = 0, j = 0; i < n; i++) {
      if (i < data.length) real[j] = (data[i]-mean) * (.5-.5*Math.cos(2*Math.PI*i/data.length));
      let bit = n >> 1;
      while (bit && (j & bit)) { j ^= bit; bit >>= 1; }
      j ^= bit;
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2;
      for (let j = 0; j < half; j++) {
        const angle = -2*Math.PI*j/size, c = Math.cos(angle), s = Math.sin(angle);
        for (let a = j; a < n; a += size) {
          const b = a + half, re = c*real[b]-s*imag[b], im = c*imag[b]+s*real[b];
          real[b] = real[a]-re; imag[b] = imag[a]-im;
          real[a] += re; imag[a] += im;
        }
      }
    }
    return Float64Array.from({length:n/2+1}, (_,i) => Math.hypot(real[i],imag[i]) * (i === 0 || i === n/2 ? 2 : 4)/data.length);
  }
  function stats() {
    const data = trace?.volts;
    const result = {};
    if (data) {
      const lo = Math.min(...data), hi = Math.max(...data), pp = hi-lo;
      const mean = data.reduce((a,b) => a + b, 0) / data.length;
      const rms = Math.sqrt(data.reduce((a,b) => a + b*b,0)/data.length);
      spectrum = transform(data, mean);
      const mid = (lo+hi)/2, edges = [];
      let armed = false;
      for (let i = 1; i < data.length; i++) {
        if (data[i-1] < mid-pp*.1) armed = true;
        if (armed && data[i] >= mid && data[i-1] < mid) {
          edges.push(i-1+(mid-data[i-1])/(data[i]-data[i-1]));
          armed = false;
        }
      }
      const hz = (edges.length - 1)*trace.rate / (edges.at(-1) - edges[0]);
      const peak = spectrum.indexOf(Math.max(...spectrum.subarray(1)), 1);
      Object.assign(result, {'峰峰值':voltage(pp),'平均值':voltage(mean),'有效值':voltage(rms),'交流 RMS':voltage(Math.sqrt(Math.max(0,rms*rms-mean*mean))),'最小值':voltage(lo),'最大值':voltage(hi),
        '频率估算':edges.length >= 2 && pp > .01 ? frequency(hz) : '—',
        '频谱峰值':pp > .01 ? frequency(xValueFFT(peak)) : '—'});
    }
    const names = ['峰峰值','平均值','有效值','交流 RMS','最小值','最大值',fft ? '频谱峰值' : '频率估算'];
    $('scopeStats').innerHTML = names.map(k => `<div>${k}<strong>${result[k] || '—'}</strong></div>`).join('');
  }
  function show(data, label) {
    if (!data) {
      trace = spectrum = null; cursors = []; fft = false;
      $('timeView').setAttribute('aria-pressed',true); $('fftView').setAttribute('aria-pressed',false);
      $('scopeSource').textContent = '0–3.3 V · 单通道';
      $('scopeCursors').textContent = $('scopeWindow').textContent = '';
      stats(); controls(); draw(); window.dockReview?.update('analog'); return;
    }
    const reset = !trace || trace.rate !== data.rate || trace.raw.length !== data.raw.length || !job;
    trace = {...data, label, volts:Float64Array.from(data.raw, v => dockReview.calibrate(rawToVolt(v)))};
    window.dockReview?.update('analog');
    const source = `${label} · ADC${data.ch} · ${data.rate/1000} kSPS · ${data.raw.length} 点`;
    $('scopeSource').textContent = source;
    dockBench.record('测量',source);
    status('已完成');
    stats(); controls();
    if (reset) { cursors = []; view(values().length,0); }
    else view(span,start);
  }
  const xValueFFT = index => index*trace.rate/(2*(spectrum.length-1));
  const xValue = index => fft ? xValueFFT(index) : index/trace.rate;
  const format = value => fft ? frequency(value) : duration(value);
  function draw() {
    const canvas = $('scopePlot');
    const {ctx,width,height} = chartCanvas(canvas,canvas.clientHeight || 320);
    const data = values(), w = width-68, h = height-47;
    const shown = data?.subarray(start,start+span);
    let lo = 0, hi = 3.3;
    if (shown && (auto || fft)) {
      const margin = Math.max(.001,(Math.max(...shown)-Math.min(...shown))*.1);
      lo = fft ? 0 : Math.min(...shown)-margin;
      hi = Math.max(...shown)+margin;
    }
    const y = value => 16 + h*(hi-value)/(hi-lo);
    const x = i => 52 + w*(i-start)/(span-1);
    ctx.font = '11px Consolas,monospace';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 6; i++) {
      const v = lo+(hi-lo)*i/6;
      ctx.fillStyle = '#2b384d'; ctx.fillRect(52,Math.round(y(v)),w,1);
      ctx.fillStyle = '#a6c5ce'; ctx.fillText(v.toFixed(3)+' V',46,y(v)+4);
    }
    const divisions = Math.max(2,Math.floor(w/98));
    for (let i = 0; i <= divisions; i++) {
      const pos = 52+w*i/divisions;
      ctx.fillStyle = '#2b384d'; ctx.fillRect(Math.round(pos),16,1,h);
      ctx.textAlign = i === 0 ? 'left' : i === divisions ? 'right' : 'center';
      ctx.fillStyle = '#a6c5ce';
      if (trace) ctx.fillText(format(xValue(start+(span-1)*i/divisions)),pos,height-10);
    }
    if (!shown) {
      ctx.textAlign = 'center';
      ctx.fillText('等待采集 · 可打开 CSV 或示例信号',52+w/2,height/2,w);
      return;
    }
    if (!fft) dockReview.drawAnalog(ctx,{start,span,x,y,w,h});
    ctx.strokeStyle = fft ? '#9acdff' : '#59e8c0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    shown.forEach((v,i) => ctx.lineTo(x(start+i),y(v)));
    ctx.stroke();
    function mark(i, label, color) {
      if (i < start || i >= start+span) return;
      ctx.fillStyle = color;
      ctx.fillRect(x(i),16,1,h);
      ctx.textAlign = i === start+span-1 ? 'right' : 'left';
      ctx.fillText(label,x(i),12);
    }
    if (!fft) mark(trace.index,'T','#ff9489');
    cursors.forEach((i,n) => mark(i,n ? 'B' : 'A',n ? '#fdcb71' : '#ffffff'));
  }
  function view(size,pos) {
    if (!trace) return;
    const n = values().length;
    span = Math.min(n, Math.max(8,Math.round(size)));
    start = Math.max(0,Math.min(n-span,Math.round(pos)));
    $('scopePan').max = n-span;
    $('scopePan').value = start;
    $('scopeIn').disabled = span <= 8;
    $('scopePan').disabled = $('scopeOut').disabled = span === n;
    $('scopeScale').disabled = fft;
    $('scopeWindow').textContent = fft ? `Hann 窗 · ${frequency(xValue(1))} / 格点` : `窗口 ${format(xValue(span))}`;
    const labels = cursors.map((i,n) => `${n ? 'B' : 'A'} ${format(xValue(i))} · ${voltage(values()[i])}`);
    if (cursors.length === 2) {
      const [a,b] = cursors;
      labels.push(`Δ${fft?'f':'t'} ${format(xValue(Math.abs(b-a)))} · ΔV ${voltage(values()[b]-values()[a])}`);
    }
    $('scopeCursors').textContent = labels.join('   /   ') || '单击波形放置 A / B 游标，滚轮缩放';
    draw();
  }
  function toggle(next) {
    if (!trace || fft === next) return;
    fft = next;
    cursors = [];
    $('timeView').setAttribute('aria-pressed',!fft);
    $('fftView').setAttribute('aria-pressed',fft);
    stats(); view(values().length,0);
  }
  const pointer = e => Math.max(0,Math.min(1,(e.offsetX-52)/($('scopePlot').clientWidth-68)));
  function zoom(factor,anchor=.5) {
    const n = Math.max(8,Math.min(values().length,span*factor));
    view(n,start+(span-n)*anchor);
  }
  $('scopePlot').onclick = e => {
    if (!trace) return;
    if (cursors.length === 2) cursors = [];
    cursors.push(start+Math.round(pointer(e)*(span-1)));
    view(span,start);
  };
  $('scopePlot').addEventListener('wheel',e => {
    if (!trace || e.ctrlKey) return;
    e.preventDefault(); zoom(e.deltaY > 0 ? 2 : .5,pointer(e));
  },{passive:false});
  $('scopeTrigger').onchange = () => { $('scopePre').value = mode() === 'NOW' ? 0 : 50; };
  $('scopeConfig').onchange = controls;
  $('scopeSingle').onclick = () => acquire(false);
  $('scopeLoop').onclick = () => acquire(true);
  $('scopeStop').onclick = stop;
  $('scopeIn').onclick = () => zoom(.5);
  $('scopeOut').onclick = () => zoom(2);
  $('scopePan').oninput = e => view(span,+e.target.value);
  $('scopeFit').onclick = () => view(values().length,0);
  $('scopeScale').onclick = () => { auto = !auto; $('scopeScale').textContent = auto ? '固定量程' : '自动量程'; draw(); };
  $('timeView').onclick = () => toggle(false);
  $('fftView').onclick = () => toggle(true);
  $('scopeDemo').onclick = () => {
    const raw = Uint16Array.from({length:2048}, (_,i) => dockTools.demoSample(i));
    show({raw,rate:64000,ch:0,index:-1},'示例信号 · 1 kHz');
  };
  $('scopeExport').onclick = () => exportTrace(trace);
  function exportTrace({raw,rate,ch,index}) {
    const rows = ['time_s,ADC'+ch+'_raw,voltage_v,trigger'];
    raw.forEach((v,i) => rows.push(`${(i/rate).toFixed(10)},${v},${rawToVolt(v).toFixed(6)},${+(i===index)}`));
    download('iodock-scope.csv',rows.join('\n')+'\n','text/csv');
  }
  $('scopeImport').onclick = () => $('scopeFile').click();
  $('scopeFile').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || job) return;
    try {
      if (file.size > 2500000) throw Error('文件过大');
      const rows = (await file.text()).trim().split(/\r?\n/);
      const header = rows.shift().match(/^time_s,ADC([012])_raw,voltage_v,trigger$/);
      if (!header || rows.length < 16 || rows.length > 50000) throw Error('请选择示波器导出的 CSV');
      const rate = Math.round((rows.length-1)/Number(rows.at(-1).split(',')[0]));
      if (!(rate >= 1000 && rate <= 500000)) throw Error('采样率无效');
      let index = -1;
      const raw = Uint16Array.from(rows,(line,i) => {
        const [t,v,m,trig] = line.split(',').map(Number);
        if (!/^\d+(\.\d+)?,\d+,\d+(\.\d+)?,[01]$/.test(line) || v > 4095 || Math.abs(t-i/rate) > 1e-10 || Math.abs(rawToVolt(v)-m) > .000001 || (trig && index !== -1)) throw Error(`CSV 第 ${i+2} 行异常`);
        if (trig) index = i;
        return v;
      });
      if (!job) show({raw,rate,ch:+header[1],index},'已导入');
    } catch (error) { toast(error.message,'error'); }
  };
  $('tabs').addEventListener('click', () => { if (!visible()) stop(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  new ResizeObserver(draw).observe($('scopePlot'));
  window.dockScope = {connection, controls, show, exportTrace, active:() => !!job, current:() => trace,
    view:(size,pos) => { toggle(false); view(size,pos); }, draw, sample:() => acquire(false), stop,
    calibrate() {
      if (!trace) return;
      trace.volts = Float64Array.from(trace.raw, v => dockReview.calibrate(rawToVolt(v)));
      stats(); view(span,start);
    }};
  stats(); controls();
})();
