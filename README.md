<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/"><img src="assets/io-dock.webp" width="100%" alt="IO Dock，在浏览器里调试硬件。USB-C 直连电脑，无需安装软件。"></a>
</p>

<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/"><img src="assets/open-console.png" width="132" alt="打开控制台"></a> &nbsp;
  <a href="https://qinmotech.github.io/IO-Docking/media/io-dock.mp4"><img src="assets/watch-demo.png" width="143" alt="观看 27 秒演示"></a>
</p>

### 快速上手

用 USB-C 数据线把 IO Dock 接到电脑。

**标准版**　用 Chrome 或 Edge [打开控制台](https://qinmotech.github.io/IO-Docking/)，点击「连接板卡」并选择串口。点「ADC → 温度」查看芯片温度。

**工具版**　打开 [iodock.local](http://iodock.local/)（[备用地址](http://192.168.77.1/)）即可自动连接，离线也能看波形、解析协议和运行脚本。

### 八种用法　<sub>[查看操作步骤 →](Doc/Guide.md#八种用法)</sub>

<p align="center">
  <a href="Doc/Guide.md#八种用法">
    <picture>
      <source media="(max-width: 600px)" srcset="assets/applications-mobile.jpg">
      <img src="assets/applications.jpg" width="100%" alt="查看八种用法的操作步骤，包括陀螺仪曲线、旋钮测压、按键检测、呼吸灯渐变、灯带配色、双串口收发、读取芯片 ID、雷达与相机同步。">
    </picture>
  </a>
</p>

**雷达与相机同步**　给激光雷达授时，同时每秒触发相机 10 次。 [查看接线](Doc/fast_livo_guide.md) · [打开时序页](https://qinmotech.github.io/IO-Docking/timing.html)

<details>
<summary>使用指南、固件与开发资料</summary>

- [标准版指南](Doc/Guide.md) · [标准版固件](Doc/Guide.md#烧录固件) · [工具版指南](https://github.com/QinmoTech/IO-Docking/tree/feature/iodock-16m-tools#快速上手) · [工具版固件](https://github.com/QinmoTech/IO-Docking/tree/feature/iodock-16m-tools#烧录固件)
- [板卡实物](assets/io-dock-board.png) · [引脚定义](Doc/RP2040_IO.md) · [外壳模型](enclosure/)
- [Python](sdk/python/README.md) · [C++](sdk/cpp/README.md) · [AI 控制](skills/iodock/README.md) · [通信协议](Doc/Host_Protocol.md)

</details>
