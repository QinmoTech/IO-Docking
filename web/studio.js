'use strict';
(() => {
  const {fields,download,crc32,setStatus} = dockTools;
  const {hex,decodeName,readBytes,channel,editButtons,reorder} = dockOffline;
  let board, snapshot, voltages, files = [], limit = 0, slots = 0, working = false;
  const suffix = {script:'.py',project:'.iodock.json',plan:'.plan.json',dashboard:'.dash.json'};
  const decoder = new TextDecoder('utf-8',{fatal:true});
  const supported = () => +board?.fs>0;
  function fileControls() {
    const ready = supported() && !working;
    const selected = files[$('fileList').selectedIndex];
    $('fileSave').disabled = $('fileUpload').disabled = $('fileRefresh').disabled = !ready;
    $('fileKind').disabled = $('fileName').disabled = working;
    $('fileGet').disabled = $('fileDelete').disabled = $('fileList').disabled = !ready || !selected;
    $('fileOpen').disabled = !ready || !selected || !Object.values(suffix).some(ext=>selected.name.endsWith(ext));
    $('fileProgress').hidden = !working || !$('fileProgress').hasAttribute('value');
  }
  function operation(task) {
    return async () => {
      if (working || !supported()) return;
      const current = board;
      working = true;
      $('fileProgress').removeAttribute('value');
      fileControls();
      setStatus('fileStatus','正在读取…');
      try { await task(channel(current)); }
      catch (e) { if (current===board) setStatus('fileStatus',e.message,true); }
      finally { if (current===board) { working = false; fileControls(); } }
    };
  }
  async function list(send,preferred) {
    const stats = fields(await send('FS STAT'));
    const entries = [];
    if (+stats.slots!==+board.fs || +stats.max>65280 || !+stats.max) throw Error('文件目录信息无效');
    for (let i=1; i<=+stats.slots; i++) {
      if (!(stats.mask & 1<<(i-1))) continue;
      const f = fields(await send('FS INFO '+i));
      if (+f.slot!==i || +f.size>+stats.max) throw Error('文件长度或编号无效');
      entries.push({slot:i,gen:f.gen,name:decodeName(f.name),size:+f.size,crc:f.crc});
    }
    files = entries; limit = +stats.max; slots = +stats.slots;
    const picker = $('fileList');
    const selection = preferred || picker.value;
    picker.replaceChildren(...files.map(f => new Option(`${f.name} · ${f.size.toLocaleString()} B`,f.name)));
    if (!files.length) picker.add(new Option('暂无板载文件',''));
    else if (files.some(f=>f.name===selection)) picker.value = selection;
    $('fileSpace').textContent = `${files.length}/${slots} · 已用 ${(+stats.used/1024).toFixed(1)} KiB · 每个文件最多 ${limit.toLocaleString()} B`;
    setStatus('fileStatus','');
  }
  const refresh = operation(list);
  function progress(length) {
    const bar = $('fileProgress');
    bar.max = length || 1; bar.value = 0; bar.hidden = false;
    return n => { bar.value = n; };
  }
  function checkName(name) {
    if (!name.trim() || /[\\/:*?"<>|\x00-\x1f]/.test(name) || name==='.' || name==='..' || encoder.encode(name).length>72) throw Error('请使用有效文件名，含后缀最多 72 字节');
  }
  async function put(send,name,data) {
    checkName(name);
    await list(send);
    if (data.length>limit) throw Error(`文件共 ${data.length.toLocaleString()} B，超过单文件上限。可先导出波形，再保存不含波形的工程。`);
    const old = files.find(f=>f.name===name);
    if (old && !confirm('覆盖板载文件「'+name+'」？')) { setStatus('fileStatus','已取消'); return; }
    let slot = old?.slot || 1;
    if (!old) while (files.some(f=>f.slot===slot)) slot++;
    if (slot>slots) throw Error('板载文件位已满，请先下载并删除闲置文件');
    const crc = crc32(data);
    setStatus('fileStatus','正在写入 '+name);
    const update = progress(data.length);
    await send(`FS BEGIN ${slot} ${old?.gen||0} ${data.length} ${crc} ${hex(encoder.encode(name))}`);
    try {
      for (let i=0; i<data.length; i+=192) {
        const part = data.subarray(i,i+192);
        await send(`FS WRITE ${i} ${hex(part)}`);
        update(i+part.length);
      }
      await send('FS END');
    } catch (e) { await send('FS ABORT').catch(()=>{}); throw e; }
    await list(send,name);
    if (!files.some(f=>f.name===name && f.crc===crc && f.size===data.length)) throw Error('文件写入后校验失败');
    setStatus('fileStatus',`已保存 ${name} · ${data.length} B · CRC32 ${crc}`);
  }
  function pack(kind) {
    if (kind==='script') {
      const data = encoder.encode($('pySource').value);
      if (!data.length || data.length>+board.py || data.includes(0)) throw Error('脚本须为 1 至 16,384 字节的 UTF-8 文本');
      return data;
    }
    let obj;
    if (kind==='project') {
      obj = dockProjects.collect();
      if (encoder.encode(JSON.stringify(obj)).length>limit && [obj.digital,obj.analog,obj.digitalRef,obj.analogRef].some(Boolean)) {
        if (!confirm('工程含大波形，超过单文件上限。仅将参数、脚本、仪表盘和测试方案存到板卡？')) return;
        obj.digital = obj.analog = obj.digitalRef = obj.analogRef = null;
      }
    } else if (kind==='plan') {
      obj = {format:'io-dock/plan/1',...dockOffline.collect()};
      if (!obj.steps.length) throw Error('请先在自动检查页添加脱机步骤');
    } else obj = {format:'io-dock/dashboard/1',cards};
    return encoder.encode(JSON.stringify(obj));
  }
  function suggest() {
    const kind = $('fileKind').value;
    const base = (kind==='plan' && $('planName').value.trim()) || $('projectName').value.trim() || (kind==='script'?'main':'工程');
    $('fileName').value = base.replace(/[\\/:*?"<>|]/g,'_') + suffix[kind];
  }
  $('fileKind').onchange = suggest;
  $('fileSave').onclick = operation(async send => {
    const kind = $('fileKind').value;
    if (!$('fileName').value.trim()) suggest();
    let name = $('fileName').value.trim();
    if (!name.endsWith(suffix[kind])) name += suffix[kind];
    if (!limit) await list(send);
    const data = pack(kind);
    if (data) await put(send,name,data);
    else setStatus('fileStatus','已取消');
  });
  $('fileUpload').onclick = () => $('filePicker').click();
  $('filePicker').onchange = operation(async send => {
    const file = $('filePicker').files[0]; $('filePicker').value = '';
    if (!file) return;
    if (file.size>65280) throw Error('文件超过 65,280 字节');
    await put(send,file.name,new Uint8Array(await file.arrayBuffer()));
  });
  async function get(send,open) {
    const f = files[$('fileList').selectedIndex];
    const data = await readBytes(send,`FS READ ${f.slot} ${f.gen}`,f.size,f.crc,progress(f.size));
    setStatus('fileStatus','已校验 · '+f.name);
    if (!open) { download(f.name,data,'application/octet-stream'); return; }
    const text = decoder.decode(data);
    if (f.name.endsWith(suffix.script)) {
      if (data.length>+board.py || text.includes('\0') || !text) throw Error('脚本内容或长度无效');
      if (dockTools.busy() || $('pySource').readOnly) throw Error('请等待脚本操作完成');
      if (!confirm('将「'+f.name+'」载入编辑器并替换脚本草稿？')) return;
      $('pySource').value = text; dockTools.controls(); dockBench.go('py');
      return;
    }
    const obj = JSON.parse(text);
    if (f.name.endsWith(suffix.project)) {
      if (dockProjects.apply(obj)) dockBench.go('projects');
      return;
    }
    if (obj.format==='io-dock/plan/1' && f.name.endsWith(suffix.plan)) {
      const plan = dockOffline.validate(obj);
      if (!plan.repeat || !plan.steps.length) throw Error('未找到有效方案');
      if (dockReview.busy()) throw Error('请先结束当前检查');
      if (!confirm('替换页面上的脱机步骤和循环参数？')) return;
      dockOffline.restore(plan); dockBench.go('check');
      $('offlinePanel').scrollIntoView({block:'center'});
      return;
    }
    if (obj.format==='io-dock/dashboard/1' && f.name.endsWith(suffix.dashboard)) {
      const next = validate(obj.cards);
      if (confirm('将此仪表盘应用到当前浏览器？')) {
        restore(next);
        dockBench.go('home');
      }
      return;
    }
    throw Error('文件类型与内容不匹配');
  }
  $('fileOpen').onclick = operation(send => get(send,true));
  $('fileGet').onclick = operation(send => get(send,false));
  $('fileDelete').onclick = operation(async send => {
    const f = files[$('fileList').selectedIndex];
    if (!confirm('删除板载文件「'+f.name+'」？')) { setStatus('fileStatus',''); return; }
    await send(`FS DEL ${f.slot} ${f.gen}`); await list(send);
    setStatus('fileStatus','已删除 · '+f.name);
  });
  $('fileList').onchange = fileControls;
  $('fileRefresh').onclick = refresh;
  const filesVisible = () => $('tab-files').classList.contains('active');
  $('tabs').addEventListener('click',() => { if (filesVisible()) refresh(); });
  function library(kind) {
    $('fileKind').value = kind; suggest();
    dockBench.go('files');
  }
  $('planFiles').onclick = () => library('plan');
  $('pyFiles').onclick = () => library('script');

  const key = 'iodock.dashboard.v1';
  const types = {value:'数值',trend:'趋势图',lamp:'状态灯',toggle:'电平开关',run:'运行板上方案'};
  const sources = {};
  for (let i=0; i<3; i++) sources['ADC'+i] = ['trend','value'];
  for (let i=1; i<=6; i++) sources['IO'+i] = ['lamp','toggle','trend'];
  for (let i=1; i<=4; i++) sources['PWM'+i] = ['value','trend'];
  sources['脱机测试'] = ['run'];
  for (const name of Object.keys(sources)) $('cardSource').add(new Option(name));
  function choose() {
    $('cardType').replaceChildren(...sources[$('cardSource').value].map(id=>new Option(types[id],id)));
  }
  $('cardSource').onchange = choose;
  choose();
  let cards = [], views = [];
  function validate(items) {
    if (!Array.isArray(items) || items.length>12) throw Error('仪表盘最多支持 12 个控件');
    return items.map(item => {
      if (!item || typeof item.source!=='string' || !Object.hasOwn(sources,item.source) || !sources[item.source].includes(item.type) ||
          typeof item.name!=='string' || item.name.length>20) throw Error('仪表盘配置无效');
      return {source:item.source,type:item.type,name:item.name};
    });
  }
  function restore(items) {
    cards = items;
    if (!lsSet(key,JSON.stringify(items))) toast('浏览器存储不可用，可随工程导出仪表盘');
    render();
  }
  function render() {
    const editing = !$('cardEditor').hidden;
    $('dashboard').hidden = !editing && !cards.length;
    $('editCards').textContent = editing?'完成':cards.length?'编辑仪表盘':'自定义仪表盘';
    $('editCards').setAttribute('aria-expanded',String(editing));
    $('cardAdd').disabled = cards.length>=12;
    views = cards.map(({source,type,name},i) => {
      const node = document.createElement('article');
      const label = document.createElement('span');
      label.textContent = [name || dockProjects.alias(source),source].filter(Boolean).join(' · ');
      const output = document.createElement('strong');
      node.append(label,output);
      const view = {source,type,node,output,history:[]};
      if (type==='trend') {
        view.canvas = document.createElement('canvas');
        view.canvas.width = 440; view.canvas.height = 90;
        node.append(view.canvas);
      }
      if (type==='toggle' || type==='run') {
        view.button = document.createElement('button');
        view.button.className = 'btn sm';
        view.button.dataset.local = '';
        view.button.onclick = () => action(trigger(view));
        node.append(view.button);
      }
      if (editing) node.append(editButtons(i,cards.length,delta => { reorder(cards,i,delta); restore(cards); }));
      return view;
    });
    $('cardGrid').replaceChildren(...views.map(v=>v.node));
    update();
  }
  async function trigger(view) {
    const send = channel(board);
    view.pending = true; update();
    try {
      if (view.type==='run') {
        const s = fields(await send('TEST STAT'));
        if (!+s.steps) throw Error('请在自动检查页写入方案');
        if (!confirm('立即运行板上方案「'+decodeName(s.name)+'」？')) return;
        await send('TEST RUN '+Date.now()); dockBench.go('check');
      } else {
        await send('IO WRITE '+view.source+(view.output.textContent==='HIGH'?' LOW':' HIGH'));
        await send('IO READ '+view.source);
        snapshot = fields(await send('BENCH STAT'));
      }
    } finally { view.pending = false; update(); }
  }
  function trend(view,value,max) {
    const data = view.history;
    data.push(value);
    if (data.length>60) data.shift();
    const ctx = view.canvas.getContext('2d');
    ctx.clearRect(0,0,440,90);
    ctx.strokeStyle = '#0071e3'; ctx.lineWidth = 3; ctx.beginPath();
    ctx.moveTo(2,84-78*data[0]/max);
    data.forEach((v,i) => ctx.lineTo(data.length===1 ? 438 : 2+436*i/(data.length-1),84-78*v/max));
    ctx.stroke();
  }
  function update(changed) {
    for (const v of views) {
      const {source,type,output,button} = v;
      const index = +source.at(-1), bit = 1<<(index-1);
      const io = source.startsWith('IO'), adc = source.startsWith('ADC');
      const s = snapshot;
      if (type==='run') {
        output.textContent = !s?'—':s.owner==='TEST'?'测试中':'板上方案';
        button.textContent = '运行'; button.disabled = v.pending || !board?.test || s?.owner!=='IDLE' || !!+s?.seq;
        continue;
      }
      let value;
      if (s && adc) value = voltages?.[index];
      else if (s && io) value = Number(!!(s.levels & bit));
      else if (s && (s.gen & bit)) {
        const period = dockWork.period(index-1);
        if (period) value = 1e6/period;
      } else if (s) value = (s.pwm & bit) ? +s.hz.split(',')[index-1] : 0;
      output.textContent = value==null ? '—' : adc ? (value/1000).toFixed(3)+' V' : io ? value?'HIGH':'LOW' : dockTools.frequency(value);
      if (type==='lamp') output.dataset.level = value==null?'':String(value);
      if (button) {
        const input = s && (s.inputs & bit);
        button.textContent = input?'输入模式':value?'置低':'置高';
        button.disabled = v.pending || !s || !!input || s.owner!=='IDLE' || !!+s.seq || !!(s.pulses & bit);
      }
      if (type==='trend' && value!=null && changed===(adc?'adc':'bench')) trend(v,value,adc?3300:io?1:Math.max(1,value,...v.history));
    }
  }
  $('editCards').onclick = () => { $('cardEditor').hidden = !$('cardEditor').hidden; render(); };
  $('cardAdd').onclick = () => {
    const item = {source:$('cardSource').value,type:$('cardType').value,name:$('cardName').value.trim()};
    restore([...cards,item]); $('cardName').value = '';
  };
  function connection(ready,device) {
    const next = ready?device:null;
    if (board===next) return;
    board = next; snapshot = voltages = null; working = false; files = []; limit = 0;
    $('fileSpace').textContent = supported()?'':board?'需要工具版 1.3':'未连接';
    $('fileList').replaceChildren(new Option('暂无板载文件',''));
    setStatus('fileStatus',''); fileControls(); render();
    if (supported() && filesVisible()) refresh();
  }
  try { cards = validate(JSON.parse(lsGet(key,'[]'))); } catch (e) { toast(e.message,'error'); }
  window.dockStudio = {connection,validate,restore,cards:()=>cards,
    showsPwm:() => cards.some(c=>c.source.startsWith('PWM')),
    analog(mv) { voltages = mv; update('adc'); },
    snapshot(s) {
      snapshot = s;
      if (!s || +s.adc>=0 || s.owner==='PY' || +s.seq || chart.channel) voltages = null;
      if ($('tab-home').classList.contains('active')) update('bench');
    }};
  connection(conn&&!connecting,device);
})();
