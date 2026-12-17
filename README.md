<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/"><img src="assets/io-dock.webp" width="100%" alt="IO Dock，在浏览器里调试硬件。USB-C 直连电脑，无需安装软件。"></a>
</p>

<p align="center">
  <a href="https://qinmotech.github.io/IO-Docking/"><img src="assets/open-console.png" width="132" alt="打开控制台"></a> &nbsp;
  <a href="https://qinmotech.github.io/IO-Docking/media/io-dock.mp4"><img src="assets/watch-demo.png" width="143" alt="观看 27 秒演示"></a>
</p>

### 快速上手

**IO Dock v1.3.2**　用示波器看波形，用六通道逻辑分析仪解码信号，还能让板卡脱机运行 MicroPython 脚本。

**板载工作台**　用 USB-C 数据线将板卡接到电脑，打开 [iodock.local](http://iodock.local/)（[备用地址](http://192.168.77.1/)）即可自动连接，离线可用。

**在线工作台**　用 Chrome 或 Edge [打开控制台](https://qinmotech.github.io/IO-Docking/)，点击「分析示例」体验示波器，或点击「连接板卡」选择串口。

[下载 v1.3.2 固件](https://raw.githubusercontent.com/QinmoTech/IO-Docking/main/firmware/io_dock-tools-1.3.2.uf2) · [安装说明](Doc/Guide.md#烧录固件) · [工作台指南](Doc/Guide.md#嵌入式调试工作台)

### 八种用法　<sub>[查看操作步骤 →](Doc/Guide.md#八种用法)</sub>

<p align="center">
  <a href="Doc/Guide.md#八种用法">
    <picture>
      <source media="(max-width: 600px)" srcset="assets/applications-mobile.jpg">
      <img src="assets/applications.jpg" width="100%" alt="查看八种用法的操作步骤，包括陀螺仪曲线、旋钮测压、按键检测、呼吸灯渐变、灯带配色、双串口收发、读取芯片 ID、雷达与相机同步。">
    </picture>
  </a>
</p>

**雷达与相机同步**　给激光雷达授时，同时每秒触发相机 10 次。 [查看接线](Doc/fast_livo_guide.md) · [打开同步示例](https://qinmotech.github.io/IO-Docking/#timing)

<details>
<summary>开发资料、外壳模型与历史版本</summary>

| 资源 | 用途 |
| --- | --- |
| [板卡实物](assets/io-dock-board.png) · [引脚定义](Doc/RP2040_IO.md) | 对照板卡接线。 |
| [Python](sdk/python/README.md) · [C++](sdk/cpp/README.md) · [AI 控制](skills/iodock/README.md) · [通信协议](Doc/Host_Protocol.md) | 编写上位机程序和自动化测试脚本。 |
| [电路板装配模型](enclosure/io-dock-pcb.step) | STEP 模型，含 USB-C 接口和 2×20 排针。PCB 板体约 54 × 35 × 1.6 mm。 |
| [外壳底座](enclosure/io-dock-base.stl) · [亚克力上盖](enclosure/io-dock-acrylic-cover.stl) | STL 模型，底座 61 × 41 × 12 mm，上盖 62 × 41 × 3 mm。 |
| [工具版 UF2](firmware/io_dock-tools-1.3.2.uf2) · [所有固件](firmware/) | 下载 UF2 文件。 |
| [标准版 v0.2.1](https://github.com/QinmoTech/IO-Docking/tree/standard-v0.2.1) · [使用指南](https://github.com/QinmoTech/IO-Docking/blob/standard-v0.2.1/Doc/Guide.md) | 查看原版控制台、固件和说明。 |

</details>
