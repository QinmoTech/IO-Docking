'use strict';
// The time interval of every result is [start, end), in samples of the original capture.
globalThis.DockDecode = (() => {
  const hex = (value, width = 2) => '0x' + value.toString(16).toUpperCase().padStart(width, '0');
  const bit = (sample, pin) => (sample >> (pin - 1)) & 1;
  const row = (start, end, type, value, error = '') => ({start, end, type, value, error});
  const number = n => Number(n.toFixed(3));
  function uart({data, rate}, {pin, baud, bits, parity, stop, inverted}) {
    if (!Number.isInteger(baud) || baud < 1) throw Error('请填写有效的波特率');
    const period = rate / baud;
    if (period < 4) throw Error(`采样率过低，请至少使用 ${baud * 4} Hz，建议每位采 8 点以上`);
    const level = i => bit(data[i], pin) ^ inverted;
    const stopAt = 1 + bits + (parity !== 'N' ? 1 : 0);
    const frames = [];
    if (!data.some(sample => bit(sample, pin) ^ inverted)) throw Error('线路持续处于起始电平，请检查接线或反相设置');
    for (let i = 0; i < data.length; i++) {
      if (level(i) || (i && !level(i - 1))) continue;
      // The first sample after a transition is up to one sample late.
      const at = offset => i + Math.floor(period * offset);
      if (at(.5) < data.length && level(at(.5))) continue;
      if (at(stopAt + stop - .5) >= data.length) {
        frames.push(row(i, data.length, 'UART', '—', '帧不完整'));
        break;
      }
      let byte = 0, check = 0;
      for (let j = 0; j < bits; j++) {
        const b = level(at(1.5 + j));
        byte |= b << j;
        check ^= b;
      }
      const errors = [];
      if (parity !== 'N' && level(at(stopAt - .5)) !== (check ^ (parity === 'O'))) errors.push('校验位错误');
      for (let j = 0; j < stop; j++) {
        if (!level(at(stopAt + j + .5))) { errors.push('停止位错误'); break; }
      }
      const ascii = byte >= 32 && byte < 127 ? `  '${String.fromCharCode(byte)}'` : '';
      const frame = row(i, Math.min(data.length, at(stopAt + stop)), 'UART', hex(byte) + ascii, errors.join('、'));
      frame.byte = byte;
      frames.push(frame);
      i = at(stopAt + stop - .5);
    }
    return frames;
  }
  function modbus(capture, options) {
    const chars = uart(capture, {...options, bits:8});
    const {baud, parity, stop} = options;
    const charTime = (9 + stop + (parity !== 'N' ? 1 : 0)) / baud;
    const gap = (baud > 19200 ? .00175 : 3.5 * charTime) * capture.rate;
    const pause = (baud > 19200 ? .00075 : 1.5 * charTime) * capture.rate;
    const frames = [];
    for (let i = 0; i < chars.length;) {
      const start = chars[i].start, bytes = [], errors = new Set();
      let end;
      do {
        const c = chars[i++];
        if (c.start - end > pause + 1) errors.add('字节间隔过长');
        if (c.error) errors.add(c.error);
        if (c.byte !== undefined) bytes.push(c.byte);
        end = c.end;
      } while (i < chars.length && chars[i].start - end < gap - 1);
      let crc = 0xffff;
      for (const b of bytes) {
        crc ^= b;
        for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xa001 : 0);
      }
      if (bytes.length < 4 || bytes.length > 256) errors.add('帧长度错误');
      else if (crc) errors.add('CRC 错误');
      const head = bytes.length >= 2 ? `站号 ${bytes[0]} · 功能 ${hex(bytes[1])}` : 'RTU';
      const body = bytes.map(b => hex(b).slice(2)).join(' ');
      frames.push(row(start, end, head, body, [...errors].join('、')));
    }
    return frames;
  }
  function i2c({data, trigger, channel, triggerIndex}, {sda, scl}) {
    const frames = [];
    let active = false, address = false, first, count = 0, byte = 0, reading = false;
    let highAddress = -1, lastAddress = -1;
    function boundary(i, start) {
      if (highAddress >= 0) frames.at(-1).error = '缺少 10 位地址低字节';
      highAddress = -1;
      if (!start) lastAddress = -1;
      // Preparing STOP or Sr also raises SCL once after the last ACK.
      if (count > 1 || (count === 1 && address)) frames.push(row(first, i, 'I²C', `${count}/9 位`, '字节不完整'));
      if (address && !count) frames.push(row(i, i + 1, '地址', '—', '缺少地址'));
      frames.push(row(i, i + 1, '总线', start ? (active ? '重复 START' : 'START') : 'STOP'));
      active = address = start;
      byte = count = 0;
    }
    if (!bit(data[0], sda) && bit(data[0], scl)) {
      boundary(0, true);
      if (triggerIndex || trigger !== 'FALL' || channel !== sda) frames[0].error = '起始沿在窗口外，地址待确认';
    }
    for (let i = 1; i < data.length; i++) {
      const d = bit(data[i], sda), clock = bit(data[i], scl), last = bit(data[i - 1], scl);
      if (clock && last && d !== bit(data[i - 1], sda)) {
        if (!d || active) boundary(i, !d);
      } else if (active && clock && !last) {
        if (!count) first = i;
        if (++count <= 8) { byte = (byte << 1) | d; continue; }
        if (address) reading = !!(byte & 1);
        let label = address ? `地址 ${reading ? '读' : '写'}` : '数据';
        let value = hex(address ? byte >> 1 : byte);
        // A controller normally terminates a read by NACKing the final byte.
        let error = d && (address || !reading) ? '无应答' : '';
        if (address && (byte & 0xf8) === 0xf0) {
          const high = (byte & 6) << 7;
          value = hex(byte);
          if (!reading) {
            label = '10 位地址头';
            lastAddress = -1;
            if (!d) highAddress = high;
          } else {
            label = '10 位地址 读';
            if (lastAddress < 0 || (lastAddress & 0x300) !== high) error = '缺少匹配的写地址';
            else value = hex(lastAddress, 3);
          }
        } else if (highAddress >= 0) {
          label = '10 位地址 写';
          value = hex(highAddress | byte, 3);
          if (!d) lastAddress = highAddress | byte;
          highAddress = -1;
        } else if (address) lastAddress = -1;
        frames.push(row(first, i + 1, label, value + (d ? ' NACK' : ' ACK'), error));
        address = false;
        byte = count = 0;
      }
    }
    if (active) frames.push(row(count ? first : data.length - 1, data.length, 'I²C', count ? `${count}/9 位` : '—', count ? '字节不完整' : '缺少 STOP'));
    return frames;
  }
  function spi({data}, {sck, mosi, miso, cs, activeHigh, mode, lsb, width}) {
    const frames = [];
    const enabled = sample => !cs || bit(sample, cs) === activeHigh;
    const rising = mode === 0 || mode === 3;
    const digits = Math.ceil(width / 4);
    let count = 0, first, tx = 0, rx = 0;
    function flush(end) {
      if (!count) return;
      const value = [];
      if (mosi) value.push(`MOSI ${hex(tx, digits)}`);
      if (miso) value.push(`MISO ${hex(rx, digits)}`);
      frames.push(row(first, end, 'SPI', value.join(' · '), count === width ? '' : `字长不足 ${count}/${width} 位`));
      count = tx = rx = 0;
    }
    for (let i = 1; i < data.length; i++) {
      if (!enabled(data[i])) { flush(i); continue; }
      const clock = bit(data[i], sck);
      if (clock === bit(data[i - 1], sck) || !!clock !== rising) continue;
      if (!count) first = i;
      const shift = lsb ? count : width - 1 - count;
      if (mosi) tx |= bit(data[i], mosi) << shift;
      if (miso) rx |= bit(data[i], miso) << shift;
      if (++count === width) flush(i + 1);
    }
    flush(data.length);
    return frames;
  }
  // Return a pulse and the gap to the next one. Keep a clipped final pulse identifiable.
  function* pulses({data, rate}, pin, active) {
    let i = 0;
    while (i < data.length && bit(data[i], pin) !== active) i++;
    while (i < data.length) {
      const start = i;
      while (i < data.length && bit(data[i], pin) === active) i++;
      const end = i;
      while (i < data.length && bit(data[i], pin) !== active) i++;
      yield {start, end, next:i, us:(end - start) * 1e6 / rate, gap:(i - end) * 1e6 / rate};
    }
  }
  function pwm(capture, {pin}) {
    const frames = [];
    for (const p of pulses(capture, pin, 1)) {
      if ((!p.start && !(!capture.triggerIndex && capture.trigger === 'RISE' && capture.channel === pin)) || p.next === capture.data.length) continue;
      const period = p.next - p.start, high = p.end - p.start;
      const duty = number(100 * high / period);
      frames.push(row(p.start, p.next, `${duty}%`, `${number(capture.rate / period)} Hz · 高 ${number(p.us)} µs · 低 ${number(p.gap)} µs`));
    }
    return frames;
  }
  function oneWire(capture, {pin}) {
    const frames = [];
    let first, count = 0, byte = 0, reset;
    function partial(end) {
      if (count) frames.push(row(first, end, '1-Wire', `${count}/8 位`, '字节不完整'));
      count = byte = 0;
    }
    for (const p of pulses(capture, pin, 0)) {
      if (p.end === capture.data.length) { partial(p.start); frames.push(row(p.start, p.end, '1-Wire', '—', '脉冲不完整')); break; }
      if (reset) {
        const delay = (p.start - reset.end) * 1e6 / capture.rate;
        if (delay >= 12 && delay <= 65 && p.us >= 55 && p.us <= 250) {
          frames.push(row(p.start, p.end, '应答', 'PRESENCE'));
          reset = null;
          continue;
        }
        reset.error = '未检测到应答';
        reset = null;
      }
      if (p.us >= 460) {
        partial(p.start);
        reset = row(p.start, p.end, '复位', 'RESET');
        frames.push(reset);
      } else if (p.us < .75 || p.us > 125) {
        partial(p.start);
        frames.push(row(p.start, p.end, '1-Wire', `${number(p.us)} µs`, '脉宽异常'));
      } else {
        if (!count) first = p.start;
        if (p.us <= 15) byte |= 1 << count;
        if (++count === 8) {
          frames.push(row(first, p.end, '数据', hex(byte)));
          count = byte = 0;
        }
      }
    }
    if (reset) reset.error = (capture.data.length - reset.end) * 1e6 / capture.rate >= 310 ? '未检测到应答' : '应答窗口不完整';
    partial(capture.data.length);
    return frames;
  }
  function ws2812(capture, {pin}) {
    const frames = [];
    let count = 0, index = 0, first, grb = 0;
    for (const p of pulses(capture, pin, 1)) {
      if (!count) first = p.start;
      const last = p.next === capture.data.length, latch = p.gap >= 50;
      const period = p.us + p.gap;
      if (p.end === capture.data.length || p.us < .15 || p.us > 1.1 || (!last && !latch && (period < .85 || period > 1.65))) {
        frames.push(row(first, p.end, 'WS2812', `${number(p.us)} µs`, '脉宽或周期异常'));
        count = grb = 0;
      } else {
        grb = (grb << 1) | (p.us >= .56 ? 1 : 0);
        if (++count === 24) {
          const rgb = ((grb & 0xff00) << 8) | ((grb >> 16) << 8) | (grb & 255);
          frames.push(row(first, p.end, `灯珠 ${++index}`, '#' + hex(rgb, 6).slice(2)));
          count = grb = 0;
        }
      }
      if (latch || last) {
        if (count) frames.push(row(first, p.end, 'WS2812', `${count}/24 位`, '灯珠数据不完整'));
        count = index = grb = 0;
      }
    }
    return frames;
  }
  function nec(capture, {pin, inverted}) {
    const frames = [];
    const list = [...pulses(capture, pin, inverted)];
    const near = (n, target) => Math.abs(n - target) < target * .28;
    for (let i = 0; i < list.length; i++) {
      const lead = list[i];
      if (!near(lead.us, 9000)) continue;
      const repeat = near(lead.gap, 2250);
      const bytes = [0, 0, 0, 0];
      let end = lead.end, error = '';
      if (!repeat && !near(lead.gap, 4500)) error = '引导码异常';
      const length = repeat ? 0 : 32;
      for (let j = 0; !error && j <= length; j++) {
        const p = list[i + 1];
        if (!p || p.end === capture.data.length) { error = '帧不完整'; break; }
        if (!near(p.us, 562.5)) { error = '脉宽异常'; break; }
        end = p.end;
        i++;
        if (j === length) break;
        if (near(p.gap, 1687.5)) bytes[j >> 3] |= 1 << (j % 8);
        else if (!near(p.gap, 562.5)) error = '码间隔异常';
      }
      const [a, b, cmd, inverse] = bytes;
      const addr = (a ^ b) === 255 ? hex(a) : hex(a | (b << 8), 4);
      let value = repeat ? '重复码' : `地址 ${addr} · 命令 ${hex(cmd)}`;
      if (error) value = '—';
      else if (!repeat && (cmd ^ inverse) !== 255) error = '命令反码错误';
      frames.push(row(lead.start, end, 'NEC', value, error));
    }
    return frames;
  }
  const protocols = {uart, modbus, i2c, spi, pwm, oneWire, ws2812, nec};
  function analyse(capture, options) {
    const {protocol} = options;
    const pins = ['pin','sda','scl','sck','mosi','miso','cs'].map(key => options[key]).filter(Boolean);
    if (new Set(pins).size !== pins.length) throw Error('信号通道重复，请为每根信号线选择不同的 IO');
    if (protocol === 'spi' && !options.mosi && !options.miso) throw Error('请至少选择 MOSI 或 MISO 一路数据');
    if (!capture) return [];
    const minimum = {oneWire:1000000, ws2812:8000000, nec:10000}[protocol];
    if (capture.rate < minimum) throw Error(`采样率过低，请至少使用 ${minimum.toLocaleString()} Hz 重新采集`);
    return protocols[protocol](capture, options);
  }
  return {analyse};
})();
