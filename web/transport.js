'use strict';
// The firmware sets this attribute when it bundles the two pages into Flash.
// One WebSocket binary message carries one newline-terminated text command.
window.dockUsb = (() => {
  if (!document.documentElement.hasAttribute('data-usb-network')) return null;
  function commandFrame(data) {
    // Windows UsbNcm can hold a full-size OUT transfer until the next packet.
    // A single datagram has 28 B of NCM headers, 54 B of Ethernet/IP/TCP,
    // a masked WebSocket header, and four-byte alignment. A leading space is
    // ignored by the command parser, including for UART text and timed commands.
    const header = data.byteLength < 126 ? 6 : 8;
    const aligned = Math.ceil((28 + 54 + header + data.byteLength) / 4) * 4;
    if (aligned % 64 || data.byteLength + 4 > 512) return data;
    const padded = new Uint8Array(data.byteLength + 4);
    padded.fill(32, 0, 4);
    padded.set(data, 4);
    return padded;
  }
  async function requestPort() {
    let socket, input;
    return {
      async open() {
        socket = new WebSocket(`ws://${location.host}/io`);
        socket.binaryType = 'arraybuffer';
        await new Promise((resolve, reject) => {
          const fail = () => {
            clearTimeout(timer);
            socket.close();
            reject(new Error('USB 网卡连接失败，请关闭占用板卡的串口或其他控制页后重试'));
          };
          const timer = setTimeout(fail, 15000);
          socket.onerror = fail;
          socket.onopen = () => {
            clearTimeout(timer);
            socket.onerror = null;
            resolve();
          };
        });
        this.readable = new ReadableStream({
          start(controller) { input = controller; },
          cancel() { input = null; socket.close(); }
        });
        socket.onmessage = event => input?.enqueue(new Uint8Array(event.data));
        socket.onclose = () => { input?.close(); input = null; };
        this.writable = new WritableStream({
          write(data) {
            if (socket.readyState !== WebSocket.OPEN) throw new Error('USB 网卡连接已断开');
            socket.send(commandFrame(data));
          }
        });
      },
      close() { socket?.close(); }
    };
  }
  return {requestPort};
})();
