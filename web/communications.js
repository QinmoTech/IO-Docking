'use strict';
(() => {
  const {fields,download,setStatus} = dockTools;
  const {spaced,fromHex,order,checksum} = dockUtilities;
  const crc = bytes => order(checksum(bytes,0),0);
  const hex = bytes => Array.from(bytes,i2cHex).join('');
  const ports = [null,1,2].map(() => ({buffer:[],rows:[],values:[],dropped:0,stream:false}));
  const port = () => ports[+$('serialPort').value];
  const mode = () => $('serialMode').value;
  let board, paint, reading = false;
  function script(code) {
    if ($('pySource').readOnly) throw Error('请等待上传完成');
    if ($('pySource').value.trim() && !confirm('用生成的代码替换编辑器草稿？')) return;
    $('pySource').value = code;
    $('pySource').dispatchEvent(new Event('input'));
    dockBench.go('py');
  }
  function frame(p,bytes,description,error=false) {
    const row = {time:new Date().toISOString(),hex:spaced(hex(bytes)),description,error};
    if (p.rows.length === 500) { p.rows.shift(); p.dropped++; }
    p.rows.push(row);
  }
  function modbus(p) {
    const b = p.buffer;
    while (b.length >= 3) {
      const fn = b[1], len = b[2];
      const exception = fn === 131 || fn === 132;
      if (!b[0] || b[0]>247 || (!exception && (![3,4].includes(fn) || !len || len>250 || len%2))) {
        b.shift(); p.dropped++; continue;
      }
      const n = exception ? 5 : len+5;
      if (b.length < n) break;
      const bytes = b.splice(0,n);
      if (crc(bytes.slice(0,-2)) !== hex(bytes.slice(-2))) {
        frame(p,bytes,'CRC 错误',true);
        continue;
      }
      const registers = [];
      for (let i=3; i<n-2; i+=2) registers.push(bytes[i]*256+bytes[i+1]);
      const result = exception ? `异常码 ${len}` : `寄存器 ${registers.join(', ')}`;
      frame(p,bytes,`站 ${bytes[0]} · ${i2cHex(fn)} · ${result}`,exception);
    }
  }
  function receive(n,data) {
    const p = ports[n];
    if (!p || !data) return;
    p.buffer.push(...fromHex(data));
    if (mode() === 'line') {
      let end;
      while ((end = p.buffer.indexOf(10)) >= 0) {
        const bytes = p.buffer.splice(0,end+1);
        const line = new TextDecoder().decode(new Uint8Array(bytes)).trim();
        if (!line) continue;
        frame(p,bytes,line);
        const values = line.split(/[,;\s]+/).map(Number);
        if (values.length <= 6 && values.every(Number.isFinite)) {
          p.values.push(values);
          if (p.values.length > 300) p.values.shift();
        }
      }
    } else if (mode() === 'fixed') {
      const length = +$('serialLength').value;
      if (Number.isInteger(length) && length >= 1 && length <= 256) {
        while (p.buffer.length >= length) frame(p,p.buffer.splice(0,length),`${length} B`);
      }
    } else modbus(p);
    if (p.buffer.length > 4096) { p.buffer.length = 0; p.dropped++; }
    if (!paint && $('tab-uart').classList.contains('active')) paint = requestAnimationFrame(render);
  }
  function draw() {
    const values = port().values, canvas = $('serialPlot');
    canvas.hidden = !values.length || mode() !== 'line';
    if (canvas.hidden) return;
    const {ctx,width,height} = chartCanvas(canvas,150);
    const data = values.flat(), lo = Math.min(...data), hi = Math.max(...data);
    ctx.font = '12px Consolas,monospace'; ctx.fillStyle = '#c6e1eb';
    ctx.fillText(String(hi),8,16,60); ctx.fillText(String(lo),8,height-6,60);
    dockTools.colors.forEach((color,j) => {
      let gap = true;
      ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 1.6;
      values.forEach((row,i) => {
        if (row[j] === undefined) { gap = true; return; }
        const x = 68 + i*(width-80)/Math.max(1,values.length-1);
        const y = hi===lo ? height/2 : height-12-(height-24)*(row[j]-lo)/(hi-lo);
        if (gap) ctx.moveTo(x,y);
        ctx.lineTo(x+.5,y); gap = false;
      });
      ctx.stroke();
    });
  }
  function showPorts() {
    for (const n of [1,2]) {
      const hide = !$('bothPorts').checked && n !== +$('serialPort').value;
      $('uart'+n).classList.toggle('inactive-port',hide);
    }
  }
  function render() {
    showPorts();
    paint = 0;
    const p = port();
    $('serialStream').textContent = p.stream ? '关闭透传' : '打开透传';
    $('serialCsv').disabled = !p.rows.length;
    $('serialLengthLabel').hidden = mode()!=='fixed'; $('modbusControls').hidden = mode()!=='modbus';
    const hint = {line:'按 LF 分帧，最多 6 列数字，用逗号或空格分隔',fixed:'按字节数分帧',modbus:'解析 03 / 04 响应与异常帧，校验 CRC'}[mode()];
    $('serialHint').textContent = `${hint} · 保留 ${p.rows.length} 帧 · 待拼接 ${p.buffer.length} B${p.dropped?' · 移除或跳过 '+p.dropped+' 项':''}`;
    const list = $('serialRows');
    list.replaceChildren();
    for (const row of p.rows.slice(-30).reverse()) {
      const el = document.createElement('div');
      el.textContent = `${new Date(row.time).toLocaleTimeString()}   ${row.description}   ${row.hex}`;
      el.toggleAttribute('data-error',row.error);
      list.append(el);
    }
    draw();
  }
  function clear(p) { p.buffer.length = p.rows.length = p.values.length = p.dropped = 0; }
  $('serialMode').onchange = $('serialLength').onchange = () => { ports.forEach(clear); render(); };
  $('serialPort').onchange = render;
  $('bothPorts').onchange = showPorts;
  $('serialClear').onclick = () => { clear(port()); render(); };
  $('serialCsv').onclick = () => {
    const rows = port().rows.map(row => [row.time,row.hex,row.description].map(s => '"'+s.replace(/^(\s*[=+@-])/,"'$1").replaceAll('"','""')+'"').join(','));
    download('USART'+$('serialPort').value+'.csv','\ufefftime_utc,hex,frame\r\n'+rows.join('\r\n'),'text/csv');
  };
  $('serialStream').onclick = () => action(uartStream(+$('serialPort').value,!port().stream));
  $('mbFill').onclick = () => {
    if (!['mbAddress','mbStart','mbCount'].every(id => $(id).reportValidity())) return;
    const address = +$('mbAddress').value, first = +$('mbStart').value, count = +$('mbCount').value;
    if (first+count > 65536) return toast('寄存器范围超过 65535','error');
    const bytes = Uint8Array.of(address,+$('mbFunction').value,first>>8,first,count>>8,count);
    const n = $('serialPort').value;
    if ($('u'+n+'tx').disabled) return toast('请先停止定时发送','error');
    $('u'+n+'tx').value = spaced(hex(bytes)+crc(bytes));
    $('u'+n+'kind').value = 'hex';
    $('u'+n+'crc').value = $('u'+n+'end').value = '';
    $('u'+n+'tx').focus();
    toast('已填入含 CRC 的报文，使用 HEX 发送');
  };
  const ids = {
    0x68:[0x75,{0x68:'MPU6050',0x70:'MPU6500',0x71:'MPU9250'}],
    0x76:[0xd0,{0x58:'BMP280',0x60:'BME280'}],
    0x53:[0x00,{0xe5:'ADXL345'}],0x1d:[0x00,{0xe5:'ADXL345'}]
  };
  ids[0x69] = ids[0x68]; ids[0x77] = ids[0x76];
  async function diagnose(recover) {
    if (reading) return;
    reading = true;
    try {
      if (i2c.running) throw Error('请先停止 I²C 轮询');
      if (recover) {
        const {pulses} = fields(await checkedCommand('I2C RECOVER'));
        setStatus('i2cDiag',`总线已释放 · 恢复时钟 ${pulses} 次`);
      } else {
        const addr = i2cTargetAddr();
        if (!ids[addr]) throw Error('该地址没有内置 ID 规则，请使用手动读寄存器');
        const [reg,parts] = ids[addr], [id] = await i2cReadRaw(addr,reg,1);
        setStatus('i2cDiag',`0x${i2cHex(addr)} · 寄存器 0x${i2cHex(reg)} = 0x${i2cHex(id)} · ${parts[id]?'可能为 '+parts[id]:'未知型号'}`);
      }
    } catch (e) { setStatus('i2cDiag',e.message,true); }
    finally { reading = false; }
  }
  $('i2cRecover').onclick = () => diagnose(true);
  $('i2cIdentify').onclick = () => diagnose(false);
  $('i2cPython').onclick = () => action((async () => {
    const addr = i2cTargetAddr(), reg = hexByte($('i2cReg').value), n = numberValue('i2cLen');
    if (n > 128) throw Error('脚本单次读取上限 128 B');
    script(`from iodock import I2C\nbus = I2C(${$('i2cRate').value})\nprint(bus.read(0x${i2cHex(addr)}, ${n}, reg=0x${i2cHex(reg)}))\n`);
  })());
  $('spiPython').onclick = () => action((async () => {
    const data = hexBytes($('spiTx').value);
    if (data.length > 256 || +$('spiBits').value !== 8) throw Error('脚本支持 8 位字长，每次最多 128 B');
    const literal = data.match(/../g).map(v => '\\x'+v).join('');
    script(`from iodock import SPI\nspi = SPI(${$('spiSpeed').value}, mode=${$('spiMode').value}, msb=${$('spiOrder').value==='MSB'?'True':'False'})\nprint(spi.transfer(b'${literal}'))\n`);
  })());
  function stream(n,on) {
    ports[n].stream = !!on;
    if (+$('serialPort').value === +n) $('serialStream').textContent = on?'关闭透传':'打开透传';
  }
  function connection(ready,device) {
    const next = ready ? device : null;
    if (board !== next) {
      board = next;
      for (const p of ports) { p.buffer.length = 0; p.stream = false; }
      $('i2cDiag').textContent = '';
      render();
    }
    $('i2cRecover').disabled = !board?.i2c_recover;
  }
  $('tabs').addEventListener('click',() => { if ($('tab-uart').classList.contains('active')) render(); });
  new ResizeObserver(draw).observe($('serialPlot'));
  function gap(n) {
    if (ports[n]?.buffer.length) {
      ports[n].buffer.length = 0;
      ports[n].dropped++;
      render();
    }
  }
  window.dockComm = {receive,script,connection,stream,gap};
  connection(false);
})();
