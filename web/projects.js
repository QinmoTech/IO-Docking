'use strict';
(() => {
  const {download,setStatus} = dockTools;
  const key = 'iodock.projects.v1';
  const pins = ['IO1','IO2','IO3','IO4','IO5','IO6','PWM1','PWM2','PWM3','PWM4','ADC0','ADC1','ADC2'];
  const ids = [
    'laProtocol','laRate','laDepth','laTrigger','laPin','laPre','laWidth','laPattern','laTimeout','laMeasure','meterRef','meterRange',
    'scopePin','scopeRate','scopeDepth','scopeTrigger','scopeLevel','scopePre','voltGain','voltOffset','voltMin','voltMax',
    'digitalEnable','periodMs','toleranceMs','analogEnable','checkKind','checkChannel','checkRepeat','checkDelay','checkFail','checkValue',
    'i2cAddr','i2cReg','i2cLen','i2cRate','i2cInterval','spiMode','spiSpeed','spiOrder','spiBits','spiTx',
    'serialPort','serialMode','serialLength','mbAddress','mbFunction','mbStart','mbCount',
    ...[1,2].flatMap(i => ['baud','par','db','sb','tx','crc','end'].map(field => 'u'+i+field)),
    'genHz','genWidth','genCount','genDelay','genEnd','genInvert',
    'ppsPin','ppsWidth','ppsInvert','timingUtc','timingHz','timingWidth','nmeaPort','nmeaBaud','nmeaDelay','pySource'
  ];
  function alias(name) { return $('alias'+name)?.value.trim() || ''; }
  function applyAliases() {
    for (const name of pins) {
      const caption = alias(name) ? `${name} · ${alias(name)}` : name;
      for (const id of ['laPin','laMeasure','meterRef','scopePin']) {
        const input = $(id);
        if (name.startsWith(id==='scopePin'?'ADC':'IO')) {
          const opt = [...input.options].find(o => +o.value === +name.at(-1));
          opt.textContent = id==='scopePin' && !alias(name) ? name+' · GP'+(26+ +name.at(-1)) : caption;
        }
      }
      const panel = name.startsWith('IO') ? 'ioGrid' : name.startsWith('PWM') ? 'pwmGrid' : '';
      if (panel) $(panel).children[+name.at(-1)-1].querySelector('h3').firstChild.textContent = caption+' ';
    }
    dockTools.draw();
  }
  for (const name of pins) {
    const label = document.createElement('label'), input = document.createElement('input');
    input.id = 'alias'+name; input.type = 'text'; input.maxLength = 16;
    ids.push(input.id); label.append(name,input); $('aliases').append(label);
  }
  $('aliases').oninput = applyAliases;
  function serialize(wave) {
    if (!wave) return null;
    const {data,raw,rate,trigger,channel,triggerIndex,ch,index} = wave;
    return {rate,trigger,channel,triggerIndex,ch,index,values:Array.from(data || raw)};
  }
  function restoreWave(kind,record) {
    if (record === null) return null;
    const {rate,values,trigger,channel,triggerIndex,ch,index} = record;
    const digital = kind === 'digital';
    if (!Number.isFinite(rate) || rate < 1 || rate > (digital?24000000:500000) || !Array.isArray(values) ||
        values.length < (digital?4:16) || values.length > (digital?65536:50000) ||
        !values.every(v => Number.isInteger(v) && v>=0 && v<=(digital?63:4095))) throw Error('工程波形数据无效');
    const valid = (v,min,max) => Number.isInteger(v) && v>=min && v<=max;
    if (digital) {
      if (trigger != null && (!['NOW','RISE','FALL','HIGH','LOW','MATCH','SHORT_H','SHORT_L'].includes(trigger) ||
          !valid(channel,1,6) || !valid(triggerIndex,0,values.length-1))) throw Error('触发参数无效');
      return {rate,data:Uint8Array.from(values),trigger,channel,triggerIndex};
    }
    if (!valid(ch,0,2) || !valid(index,-1,values.length-1)) throw Error('模拟通道或触发点无效');
    return {rate,ch,index,raw:Uint16Array.from(values)};
  }
  function value(el) { return el.type==='checkbox' ? el.checked : el.value; }
  function collect() {
    const name = $('projectName').value.trim() || '未命名工程';
    const inputs = Object.fromEntries(ids.map(id => [id,value($(id))]));
    const masks = Object.fromEntries(['genPin','timingPin'].map(k => [k,Array.from(document.getElementsByName(k),el=>el.checked)]));
    const {digital,analog} = dockReview.references;
    return {format:'io-dock/1',name,inputs,masks,decoder:dockTools.options(),digital:serialize(dockTools.current()),
      analog:serialize(dockScope.current()),digitalRef:serialize(digital),analogRef:serialize(analog),dashboard:dockStudio.cards(),offline:dockOffline.collect()};
  }
  function list() {
    const entries = JSON.parse(lsGet(key,'[]'));
    if (!Array.isArray(entries)) throw Error('本机工程索引异常');
    return entries;
  }
  function refresh() {
    const picker = $('projectList'); picker.replaceChildren();
    try {
      for (const item of list()) picker.add(new Option(item.name));
    } catch (e) { setStatus('projectStatus',e.message,true); }
    const empty = !picker.length;
    if (empty) picker.add(new Option('暂无本机工程'));
    $('projectLoad').disabled = $('projectDelete').disabled = picker.disabled = empty;
  }
  function store(entries) {
    if (!lsSet(key,JSON.stringify(entries))) throw Error('本机存储不可用或已满，请导出工程文件');
    refresh();
  }
  function apply(data) {
    if (dockScope.active() || dockTools.busy() || dockReview.busy() || i2c.running || chart.channel || dockWork.busy()) throw Error('请先停止采集、检查或轮询');
    if (data?.format!=='io-dock/1' || typeof data.name!=='string' || data.name.length>48 || !data.inputs || !data.decoder) throw Error('请选择 IO Dock 工程文件');
    const inputs = {timingUtc:false,...data.inputs};
    const cards = dockStudio.validate(data.dashboard ?? []);
    const offline = dockOffline.validate(data.offline ?? {name:'',steps:[]});
    const digital = restoreWave('digital',data.digital), analog = restoreWave('analog',data.analog);
    const refs = {digital:restoreWave('digital',data.digitalRef),analog:restoreWave('analog',data.analogRef)};
    const valid = (el,v) => {
      if (el.type==='checkbox') return typeof v==='boolean';
      if (typeof v!=='string' || v.length>65536 || (el.maxLength>0 && v.length>el.maxLength)) return false;
      if (el.tagName==='SELECT') return [...el.options].some(o => o.value===v);
      if (el.type!=='number' || (el.id==='genEnd' && !v)) return true;
      const copy = el.cloneNode(); copy.disabled=false; copy.required=true; copy.value=v;
      return copy.validity.valid;
    };
    for (const id of ids) {
      const v = inputs[id];
      if (id==='checkChannel') {
        const io = inputs.checkKind==='io';
        if (!(io?/^[1-6]$/:/^[0-2]$/).test(v)) throw Error('无效的检查通道');
      } else if (!valid($(id),v)) throw Error('请检查工程参数 '+id);
    }
    for (const name of ['genPin','timingPin']) {
      const bits = data.masks?.[name];
      if (!Array.isArray(bits) || bits.length!==4 || !bits.every(b => typeof b==='boolean')) throw Error('引脚选择无效');
    }
    if (!confirm(`打开「${data.name}」并替换页面参数、波形和脚本草稿？`)) return;
    $('projectName').value = data.name;
    for (const id of ids) {
      const el = $(id);
      if (el.type==='checkbox') el.checked = inputs[id];
      else el.value = inputs[id];
      if (id==='laProtocol') el.onchange();
      if (id==='checkKind') dockReview.channelOptions();
    }
    for (const input of $('decodeFields').querySelectorAll('select,input')) {
      const v = String(data.decoder[input.name]);
      if (valid(input,v)) input.value = v;
    }
    for (const name of ['genPin','timingPin']) document.getElementsByName(name).forEach((el,i) => el.checked=data.masks[name][i]);
    $('timingInputs').dispatchEvent(new Event('input'));
    $('serialMode').onchange();
    Object.assign(dockReview.references,refs);
    dockReview.calibration();
    dockTools.controls();
    dockTools.showWave(digital,'工程回放');
    dockScope.show(analog,'工程回放');
    applyAliases();
    dockStudio.restore(cards);
    dockOffline.restore(offline);
    dockReview.controls();
    setStatus('projectStatus','已打开 · '+data.name+' · 参数尚未下发');
    return true;
  }
  function handle(task) {
    return async () => {
      try { await task(); } catch (e) { setStatus('projectStatus',e.message,true); }
    };
  }
  $('projectSave').onclick = handle(() => {
    const data = collect(), entries = list();
    if (entries.some(item => item.name===data.name) && !confirm('覆盖同名本机工程？')) return;
    store([data,...entries.filter(item => item.name!==data.name)]);
    $('projectName').value = data.name;
    setStatus('projectStatus','已保存到此浏览器 · '+data.name);
  });
  $('projectLoad').onclick = handle(() => apply(list()[$('projectList').selectedIndex]));
  $('projectDelete').onclick = handle(() => {
    const entries = list(), index = $('projectList').selectedIndex;
    if (!confirm(`删除本机工程「${entries[index].name}」？`)) return;
    entries.splice(index,1); store(entries); setStatus('projectStatus','已删除');
  });
  $('projectExport').onclick = handle(() => {
    const data = collect(); download(data.name+'.iodock.json',JSON.stringify(data),'application/json');
  });
  $('projectImport').onclick = () => $('projectFile').click();
  $('projectFile').onchange = handle(async () => {
    const file = $('projectFile').files[0]; $('projectFile').value = '';
    if (!file) return;
    if (file.size>2500000) throw Error('工程文件过大');
    apply(JSON.parse(await file.text()));
  });
  refresh();
  window.dockProjects = {alias,collect,apply};
})();
