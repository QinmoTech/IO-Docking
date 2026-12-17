'use strict';
(() => {
  const {setStatus, fields, bytesFrom, crc32, download} = dockTools;
  const utf8 = new TextDecoder('utf-8',{fatal:true});
  const hex = data => Array.from(data,b => b.toString(16).padStart(2,'0')).join('');
  const decodeName = value => {
    const bytes = bytesFrom('hex='+value);
    try { return utf8.decode(bytes); }
    catch { return 'HEX-'+value; }
  };
  const states = {EMPTY:'未写入方案',READY:'已就绪',RUN:'测试中',DONE:'通过',FAIL:'未通过',STOPPED:'已停止',ERROR:'启动或保存结果失败'};
  const errors = ['E_BADCMD','E_PARAM','E_NOTFOUND','E_RANGE','E_CFG','E_BUSY','E_TIMEOUT','E_NACK','E_OVERRUN','E_IO','E_LONG','E_DENIED'];
  let board, status, busy = false, timer, reading, steps = [];
  const integer = (v,lo,hi) => Number.isInteger(v) && v>=lo && v<=hi;
  const active = () => $('tab-check').classList.contains('active') && !document.hidden;
  const supported = () => board?.test === '1';
  function channel(device) {
    return async (line,options={}) => {
      if (!device || device!==board) throw Error('连接已更改，请重新操作');
      const reply = checkReply(await sendCommand(line,{quiet:true,...options}));
      if (device!==board) throw Error('连接已更改，请重新操作');
      return reply;
    };
  }
  async function readBytes(send, prefix, size, crc, progress) {
    const data = new Uint8Array(size);
    for (let i=0; i<size; i+=192) {
      const n = Math.min(192,size-i);
      data.set(bytesFrom(await send(`${prefix} ${i} ${n}`),i,n),i);
      progress?.(i+n);
    }
    if (crc32(data)!==crc.toLowerCase()) throw Error('CRC 校验失败，请重新读取');
    return data;
  }
  function title(s) {
    if (s.kind==='io') return `IO${s.ch} = ${s.expected?'HIGH':'LOW'}`;
    if (s.kind==='adc') return `ADC${s.ch} · ${s.low/1e6} 至 ${s.high/1e6} V` +
      (s.gain!==1000000 || s.offset ? ` · 增益 ${s.gain/1e6}，偏移 ${s.offset/1000} mV` : '');
    return `I²C 0x${i2cHex(s.ch)} · 寄存器 0x${i2cHex(s.reg)} = 0x${i2cHex(s.expected)}`;
  }
  function cleanStep(s) {
    if (s?.kind==='io' && integer(s.ch,1,6) && integer(s.expected,0,1)) return {kind:'io',ch:s.ch,expected:s.expected};
    if (s?.kind==='i2c' && integer(s.ch,8,119) && integer(s.reg,0,255) && integer(s.expected,0,255)) {
      return {kind:'i2c',ch:s.ch,reg:s.reg,expected:s.expected};
    }
    if (s?.kind==='adc' && integer(s.ch,0,2) && integer(s.low,-20000000,20000000) && integer(s.high,s.low,20000000) &&
        integer(s.gain,10000,5000000) && integer(s.offset,-3300000,3300000)) {
      return {kind:'adc',ch:s.ch,low:s.low,high:s.high,gain:s.gain,offset:s.offset};
    }
    throw Error('脱机步骤无效，请检查通道、地址或测量范围');
  }
  function validate(p) {
    if (!p || typeof p.name!=='string' || p.name.length>48 || !Array.isArray(p.steps) || p.steps.length>16) throw Error('脱机方案格式无效');
    const plan = {name:p.name,steps:p.steps.map(cleanStep)};
    if (p.repeat!==undefined) {
      if (!integer(p.repeat,1,1000) || !integer(p.delay,0,60000) || ![100,400,1000].includes(p.rate) || typeof p.stop!=='boolean') throw Error('脱机循环参数无效');
      Object.assign(plan,{repeat:p.repeat,delay:p.delay,rate:p.rate,stop:p.stop});
    }
    return plan;
  }
  function collect() {
    return validate({name:$('planName').value.trim(),steps,repeat:+$('checkRepeat').value,delay:+$('checkDelay').value,
      rate:+$('i2cRate').value,stop:$('checkFail').checked});
  }
  function restore(plan) {
    $('planName').value = plan.name;
    steps = plan.steps.slice();
    if (plan.repeat!==undefined) {
      $('checkRepeat').value = plan.repeat;
      $('checkDelay').value = plan.delay;
      $('checkFail').checked = plan.stop;
      $('i2cRate').value = plan.rate;
    }
    renderSteps();
  }
  function controls() {
    const total = steps.length * +$('checkRepeat').value;
    const running = status?.state==='RUN';
    $('offlinePanel').classList.toggle('stored',+status?.steps>0);
    const locked = busy || running || !supported() || !status || dockReview.busy();
    const invalid = !steps.length || !integer(total,1,1000);
    $('planSummary').textContent = steps.length ? `${steps.length} 步 × ${$('checkRepeat').value} 轮 · ${total} 次读数${total>1000?'，最多 1000 次':''}` : '从上方选择引脚电平、ADC 单点或 I²C 寄存器，加入方案。';
    $('planSummary').toggleAttribute('data-error',total>1000);
    $('planRun').disabled = $('planSave').disabled = locked || invalid;
    $('planLoad').disabled = $('planStart').disabled = $('planBoot').disabled = $('planClear').disabled = locked || !+status?.steps;
    $('planBoot').textContent = +status?.auto ? '关闭开机运行' : '启用开机运行';
    $('planStop').disabled = !running || busy;
    $('planAdd').disabled = busy || dockReview.busy() || steps.length===16;
    $('planSteps').inert = busy;
    $('planName').disabled = busy;
    $('runRefresh').disabled = busy || !supported();
    $('runOpen').disabled = busy || !supported() || !$('runList').value;
    $('runErase').disabled = locked || !$('runList').value;
    $('runList').disabled = busy || !$('runList').value;
    if (running || busy) $('checkRun').disabled = true;
    else if (!dockReview.busy() && board) {
      const kind = $('checkKind').value;
      $('checkRun').disabled = (kind==='digital' && !+board.la) || (kind==='analog' && !+board.scope);
    }
  }
  function editButtons(index, count, change) {
    const group = document.createElement('span');
    group.className = 'order-buttons';
    for (const [label,delta] of [['上移',-1],['下移',1],['删除',0]]) {
      const button = document.createElement('button');
      button.className = 'btn sm ghost'; button.dataset.local = '';
      button.textContent = label;
      button.disabled = index+delta<0 || index+delta>=count;
      button.onclick = () => change(delta);
      group.append(button);
    }
    return group;
  }
  function reorder(items,index,delta) {
    const [item] = items.splice(index,1);
    if (delta) items.splice(index+delta,0,item);
  }
  function renderSteps() {
    $('planSteps').replaceChildren(...steps.map((s,i) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = `${i+1}. ${title(s)}`;
      li.append(name,editButtons(i,steps.length,delta => { reorder(steps,i,delta); renderSteps(); }));
      return li;
    }));
    controls();
  }
  $('planAdd').onclick = () => {
    try {
      const p = dockReview.plan();
      const step = p.kind==='adc' ? {kind:p.kind,ch:p.ch,low:Math.round(p.min*1e6),high:Math.round(p.max*1e6),
        gain:Math.round(+$('voltGain').value*1e6),offset:Math.round(+$('voltOffset').value*1000)} : {...p,ch:p.addr??p.ch};
      steps.push(cleanStep(step));
      renderSteps();
      setStatus('planNotice','已添加 · '+title(step));
    } catch (e) { setStatus('planNotice',e.message,true); }
  };
  $('checkRepeat').addEventListener('input',controls);
  function showStatus(s) {
    status = s;
    const name = s.name ? '「'+decodeName(s.name)+'」' : '';
    const outcome = +s.done ? ` · 已测 ${s.done}/${s.total} · 通过 ${s.passed} · 失败 ${s.done-s.passed}` : '';
    setStatus('planStatus',`板卡 · ${name}${states[s.state]}${outcome}${+s.auto?' · 开机运行已启用':''}`,['FAIL','ERROR'].includes(s.state));
    $('planProgress').hidden = s.state!=='RUN';
    $('planProgress').max = +s.total || 1;
    $('planProgress').value = +s.done;
    controls();
  }
  function schedule() {
    clearTimeout(timer);
    if (supported() && (active() || status?.state==='RUN')) timer = setTimeout(() => refresh(),status?.state==='RUN'?600:3000);
  }
  async function refresh(force=false) {
    if (busy || !supported()) return;
    const current = board;
    const send = channel(current);
    try {
      const previous = status?.latest;
      const s = fields(await send('TEST STAT'));
      if (busy || current!==board) return;
      showStatus(s);
      if (force || previous!==s.latest || (+s.latest && !$('runList').value)) {
        const list = fields(await send('TEST LIST')).ids.split(',').filter(Boolean);
        if (busy || current!==board) return;
        $('runList').replaceChildren(...list.map((id,i) => new Option('记录 #'+id+(i?'':' · 最近一次'),id)));
        if (!list.length) {
          $('runList').add(new Option('暂无测试记录',''));
          reading = null; $('runDetail').hidden = true;
        }
        controls();
        if (list.length && active() && (force || reading?.id!==list[0])) await perform(openRecord,true);
      }
    } catch (e) { if (current===board) setStatus('planStatus',e.message,true); }
    finally { schedule(); }
  }
  async function perform(task,keepNotice=false) {
    if (busy || !supported()) return;
    busy = true; clearTimeout(timer); controls();
    const current = board;
    if (!keepNotice) setStatus('planNotice','');
    try { await task(channel(current)); }
    catch (e) { if (current===board) setStatus('planNotice',e.message,true); }
    finally {
      if (current===board) { busy = false; controls(); schedule(); }
    }
  }
  async function readPlan(send,id) {
    const info = fields(await send('TEST INFO '+id));
    const list = [];
    if (!integer(+info.steps,1,16)) throw Error('方案步骤数异常');
    for (let i=1; i<=+info.steps; i++) {
      const s = fields(await send(`TEST STEP ${id} ${i}`));
      list.push({kind:s.kind,ch:+s.ch,reg:+s.reg,expected:+s.expected,low:+s.low,high:+s.high,gain:+s.gain,offset:+s.offset});
    }
    const plan = validate({name:decodeName(info.name),steps:list,repeat:+info.repeat,delay:+info.delay,rate:+info.rate,stop:!!+info.stop});
    return {info,plan};
  }
  async function writePlan(send,start) {
    const p = collect();
    const project = $('projectName').value.trim();
    const name = p.name || (encoder.encode(project).length<=72 && project) || '脱机检查';
    if (encoder.encode(name).length>72) throw Error('方案名请控制在 72 字节以内');
    if (!p.steps.length || p.steps.length*p.repeat>1000) throw Error('每次测试可包含 1 至 1000 次读数');
    if (+status.steps && !confirm(`替换板上方案「${decodeName(status.name)}」？${+status.auto?'新方案默认关闭开机运行。':''}`)) return;
    await send(`TEST BEGIN ${p.repeat} ${p.delay} ${+p.stop} ${p.rate} ${hex(encoder.encode(name))}${project?' '+hex(encoder.encode(project)):''}`);
    for (const s of p.steps) {
      const args = s.kind==='io' ? [s.ch,s.expected] : s.kind==='adc' ? [s.ch,s.low,s.high,s.gain,s.offset] : [s.ch,s.reg,s.expected];
      await send(`TEST ADD ${s.kind.toUpperCase()} ${args.join(' ')}`);
    }
    await send('TEST SAVE 0');
    if (start) await send('TEST RUN '+Date.now());
    setStatus('planNotice',start?'板卡已接管测试，保持供电即可关闭网页。':'已写入。需要上电执行时，点击「启用开机运行」。');
  }
  function commandButton(id,task) {
    $(id).onclick = async () => { await perform(task); await refresh(id==='runErase'); };
  }
  commandButton('planSave',send => writePlan(send,false));
  commandButton('planRun',send => writePlan(send,true));
  commandButton('planStart',async send => {
    if (confirm('运行板上方案「'+decodeName(status.name)+'」？')) await send('TEST RUN '+Date.now());
  });
  commandButton('planStop',send => send('TEST STOP'));
  commandButton('planBoot',async send => {
    const enable = !+status.auto;
    if (enable && !confirm(`每次上电运行板上方案「${decodeName(status.name)}」？`)) return;
    try { await send('TEST AUTO '+Number(enable)); }
    catch (e) {
      if (e.message.includes('E_CFG')) throw Error('请先关闭 main.py 和动作序列的开机运行，并保存配置');
      throw e;
    }
  });
  commandButton('planClear',async send => { if (confirm('清除板上的执行方案及开机运行设置？')) await send('TEST CLEAR'); });
  commandButton('runErase',async send => { if (confirm('永久删除板卡上的所有测试记录？')) await send('TEST ERASE'); });
  $('planLoad').onclick = () => perform(async send => {
    const {plan} = await readPlan(send,0);
    if (!steps.length || confirm('用板上方案替换当前步骤和循环参数？')) restore(plan);
  });
  $('runRefresh').onclick = () => refresh(true);
  $('runOpen').onclick = () => perform(openRecord);
  $('runList').onchange = () => perform(openRecord);
  function detail(s,word) {
    const v = word & 0x3fff;
    if (word & 0x4000) return (errors[v]||'读取错误')+(v===7?' · 设备无应答':'');
    const value = s.kind==='io' ? (v?'HIGH':'LOW') : s.kind==='i2c' ? '0x'+i2cHex(v) :
      ((v*3.3/4095*s.gain+s.offset)/1e6).toFixed(6)+' V · RAW '+v;
    return value + (word & 0x8000 ? '' : s.kind==='adc' ? ' · 电压超限' : ' · 与预期不符');
  }
  async function openRecord(send) {
    const id = $('runList').value;
    if (!id) return;
    $('runDetail').hidden = true;
    const {info,plan} = await readPlan(send,id);
    if (!integer(+info.done,0,1000)) throw Error('记录长度异常');
    const data = await readBytes(send,'TEST READ '+id,+info.done*2,info.crc);
    const view = new DataView(data.buffer);
    const start = +info.utc ? new Date(+info.utc).toISOString() : `开机后 ${(+info.uptime/1000).toFixed(3)} s`;
    const source = '板载测试 #'+id;
    const rules = plan.steps.map(title);
    const rows = Array.from({length:+info.done},(_,i) => {
      const step = i%rules.length, word = view.getUint16(i*2,true);
      return [start,source,`${Math.floor(i/rules.length)+1}.${step+1}`,rules[step],word & 0x8000?'通过':'失败',detail(plan.steps[step],word)];
    });
    if (rows.filter(r=>r[4]==='通过').length!==+info.passed) throw Error('测试摘要与明细不一致');
    reading = {...plan,id,source,start,rows,rules,project:info.project ? decodeName(info.project) : '',board:{...board,fw:info.fw},total:rules.length*plan.repeat,
      cancelled:info.state==='STOPPED',elapsed:+info.elapsed};
    $('runList').selectedOptions[0].textContent = `#${id} · ${plan.name} · ${states[info.state]}`;
    $('runVerdict').textContent = `${plan.name} · ${states[info.state]} · ${summary(reading)}`;
    $('runVerdict').toggleAttribute('data-error',info.state!=='DONE');
    $('runSummary').textContent = `${source} · ${start} · 耗时 ${info.elapsed} ms · ${plan.repeat} 轮 · 每轮 ${rules.length} 步`;
    $('runDetail').hidden = false;
    renderRows();
  }
  function renderRows() {
    if (!reading) return;
    const rows = reading.rows.filter(r=>!$('failuresOnly').checked || r[4]==='失败');
    $('runRows').replaceChildren(...rows.map(r => {
      const row = document.createElement('div');
      row.textContent = `${r[2]} · ${r[4]} · ${r[3]} → ${r[5]}`;
      row.toggleAttribute('data-error',r[4]==='失败');
      return row;
    }));
    if (!rows.length) $('runRows').textContent = reading.rows.length?'没有失败项':'停止前尚无读数';
  }
  $('failuresOnly').onchange = renderRows;
  $('runCsv').onclick = () => {
    const lines = reading.rows.map(row => row.map(v => '"'+String(v).replace(/^(\s*[=+@-])/,"'$1").replaceAll('"','""')+'"').join(','));
    download('iodock-run-'+reading.id+'.csv','\ufeff开始时间,来源,轮次.步骤,检查条件,结果,读数及原因\r\n'+lines.join('\r\n'),'text/csv');
  };
  $('runReport').onclick = () => report(reading);
  function summary(r) {
    const count = r.rows.length, passed = r.rows.filter(row => row[4]==='通过').length;
    return `已测 ${count}/${r.total} · 通过 ${passed} · 失败 ${count-passed} · 通过率 ${count?(100*passed/count).toFixed(1)+'%':'—'}`;
  }
  function report(r) {
    const esc = v => String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
    const result = r.cancelled?'已停止':r.rows.length===r.total && r.rows.every(row=>row[4]==='通过')?'通过':'未通过';
    const meta = [r.source,r.project && '工程 '+r.project,r.board?.uid && 'UID '+r.board.uid,r.board?.fw && '固件 '+r.board.fw,r.start,'耗时 '+r.elapsed+' ms'].filter(Boolean);
    const body = r.rows.map(row => `<tr class="${row[4]==='失败'?'bad':''}">${[row[2],row[3],row[4],row[5]].map(v=>'<td>'+esc(v)+'</td>').join('')}</tr>`).join('');
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>IO Dock 测试报告 · ${esc(r.name)}</title><style>
body{max-width:1040px;margin:4vw auto;padding:0 20px;color:#17354a;font:15px/1.65 system-ui,sans-serif;overflow-wrap:anywhere}
header{border-top:5px solid #087f75;padding-top:16px}h1{margin:4px 0}h2{font-size:18px;margin:26px 0 10px}p{color:#476177}
strong{display:block;background:#edf7f6;padding:14px;color:#076859}.bad{color:#a4331a;background:#fff1eb}
table{border-collapse:collapse;width:100%;text-align:left}th,td{padding:9px;border-bottom:1px solid #d9e3ea}th{background:#edf1f4}tr{break-inside:avoid}
@media print{body{margin:0;font-size:11px}thead{display:table-header-group}}</style>
<header>IO Dock · 测试报告<h1>${esc(r.name)}</h1><p>${meta.map(esc).join(' · ')}</p></header>
<strong class="${result==='通过'?'':'bad'}">${result} · ${summary(r)}</strong>
<h2>检查方案</h2><p>${r.repeat} 轮 · 间隔 ${r.delay} ms · ${r.stop?'失败即停':'继续执行'}${r.steps?.some(s=>s.kind==='i2c')?' · I²C '+r.rate+' kHz':''}</p>
<ol>${r.rules.map(v=>'<li>'+esc(v)+'</li>').join('')}</ol><h2>测试明细</h2>
<table><thead><tr><th>${r.id?'轮次.步骤':'序号'}</th><th>条件</th><th>结果</th><th>读数与原因</th></tr></thead><tbody>${body}</tbody></table></html>`;
    download('iodock-report-'+(r.id||'local')+'.html',html,'text/html;charset=utf-8');
  }
  function connection(ready,device) {
    const next = ready?device:null;
    if (board===next) return;
    board = next; busy = false; status = reading = null;
    clearTimeout(timer);
    $('runList').replaceChildren(new Option('暂无测试记录',''));
    $('runDetail').hidden = $('planProgress').hidden = true;
    setStatus('planStatus',supported()?'正在读取板卡…':board?'板载执行需要工具版 1.3 或更高版本':'连接板卡后可写入方案并查看记录');
    setStatus('planNotice','');
    controls();
    if (supported()) refresh(true);
  }
  const resume = () => { if (active()) refresh(true); else schedule(); };
  $('tabs').addEventListener('click',resume);
  document.addEventListener('visibilitychange',resume);
  window.dockOffline = {connection,controls,collect,restore,validate,report,hex,decodeName,readBytes,channel,editButtons,reorder};
  connection(conn&&!connecting,device);
})();
